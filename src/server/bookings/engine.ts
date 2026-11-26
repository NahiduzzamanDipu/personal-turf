import { Prisma } from "@prisma/client";
import { db, type Tx } from "@/lib/db";
import { AppError, badRequest, conflict, notFound } from "@/lib/errors";
import { humanCode, randomToken } from "@/lib/crypto";
import { addDays, addMinutes, isValidLocalDate, todayLocal, utcToLocal } from "@/lib/time";
import { percentOf } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { loadPriceRules, loadResource, loadSessions, loadSpecialDates } from "./resources";
import { classifySession, generateGrid, overlaps, slotLabel, validateSelection, type GridSlot } from "./slots";
import { evaluateCoupon, priceSlot } from "./pricing";
import { ACTIVE_STATUSES, PENDING_STATUSES, RELEASING_STATUSES, canTransition, type BookingStatus } from "./status";
import { resourceKey, type ResourceConfig, type ResourceType, type Slot } from "./types";
import { notify } from "@/server/notifications";
import { logCustomerActivity, upsertCustomer } from "@/server/customers";

// ───────────────────────── Availability ─────────────────────────

export async function getAvailability(type: ResourceType, id: string, localDate: string, opts: { holdToken?: string; now?: Date; includePast?: boolean } = {}) {
  if (!isValidLocalDate(localDate)) throw badRequest("Invalid date");
  const now = opts.now ?? new Date();
  const cfg = await loadResource(type, id);
  const [sessions, rules] = await Promise.all([loadSessions(), loadPriceRules(type, id)]);
  const grid = generateGrid(cfg, localDate);
  const key = resourceKey(type, id);

  const windowStart = grid[0]?.startsAt ?? new Date();
  const windowEnd = grid[grid.length - 1]?.endsAt ?? new Date();
  const [occupancy, maintenance, special] = await Promise.all([
    db.slotOccupancy.findMany({
      where: { resourceKey: key, startsAt: { lt: windowEnd }, endsAt: { gt: windowStart } },
      include: { booking: { select: { status: true } } },
    }),
    db.maintenanceWindow.findMany({
      where: { resourceType: type, resourceId: id, startsAt: { lt: windowEnd }, endsAt: { gt: windowStart } },
    }),
    loadSpecialDates([localDate, addDays(localDate, 1)], type, id),
  ]);

  const maxDate = addDays(todayLocal(now), cfg.advanceDays);
  const beyondAdvance = localDate > maxDate;
  const blackout = special.some((s) => s.type === "BLACKOUT" && s.date === localDate);

  const slots: Slot[] = grid.map((g) => {
    const calDate = utcToLocal(g.startsAt).date;
    const price = priceSlot(g.startsAt, cfg.slotMinutes, cfg.basePricePerHour, rules, special.filter((s) => s.date === calDate));
    const session = classifySession(g.startMinute, sessions);
    let status: Slot["status"] = "AVAILABLE";
    let heldByMe = false;
    if (!cfg.isActive || blackout || beyondAdvance || (!opts.includePast && g.startsAt <= now)) status = "UNAVAILABLE";
    if (cfg.underMaintenance || maintenance.some((m) => overlaps(g.startsAt, g.endsAt, m.startsAt, m.endsAt))) status = "MAINTENANCE";
    if (status === "AVAILABLE") {
      for (const o of occupancy) {
        if (!overlaps(g.startsAt, g.endsAt, o.startsAt, o.endsAt)) continue;
        if (o.kind === "HOLD") {
          if (o.expiresAt && o.expiresAt <= now) continue; // expired lock
          if (opts.holdToken && o.holdToken === opts.holdToken) {
            heldByMe = true;
            continue;
          }
          status = "PENDING";
        } else if (o.kind === "MAINTENANCE") status = "MAINTENANCE";
        else status = o.booking && PENDING_STATUSES.includes(o.booking.status as BookingStatus) ? "PENDING" : "BOOKED";
        break;
      }
    }
    return {
      startsAt: g.startsAt.toISOString(),
      endsAt: g.endsAt.toISOString(),
      startMinute: g.startMinute,
      label: slotLabel(g.startMinute),
      sessionKey: session?.key ?? null,
      status,
      pricePerHour: price.pricePerHour,
      price: price.amount,
      priceLabel: price.label,
      heldByMe,
    };
  });

  return {
    resource: { type, id, name: cfg.name, slotMinutes: cfg.slotMinutes, minSlots: cfg.minSlots, maxSlots: cfg.maxSlots, depositPercent: cfg.depositPercent, basePricePerHour: cfg.basePricePerHour },
    date: localDate,
    sessions: sessions.map((s) => ({ key: s.key, name: s.name, nameBn: s.nameBn, startMinute: s.startMinute, endMinute: s.endMinute })),
    blackout: blackout ? special.find((s) => s.type === "BLACKOUT")?.name ?? "Closed" : null,
    maxDate,
    slots,
  };
}

// ───────────────────────── Quotes ─────────────────────────

export type Quote = {
  cfg: ResourceConfig;
  slots: GridSlot[];
  items: { startsAt: Date; endsAt: Date; sessionKey: string | null; priceLabel: string; unitPrice: number; amount: number }[];
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  subtotal: number;
  discount: number;
  total: number;
  depositRequired: number;
  coupon: { id: string; code: string } | null;
  couponError?: string;
};

export async function quote(
  input: { type: ResourceType; resourceId: string; date: string; slotStarts: string[]; couponCode?: string | null; customerPhone?: string | null; gameId?: string | null },
  tx: Tx = db,
): Promise<Quote> {
  if (!isValidLocalDate(input.date)) throw badRequest("Invalid date");
  const cfg = await loadResource(input.type, input.resourceId, tx);
  if (input.type === "GAMING" && input.gameId) {
    const link = await tx.gameOnSetup.findUnique({ where: { gameId_setupId: { gameId: input.gameId, setupId: input.resourceId } }, include: { game: true } });
    if (!link || !link.game.isActive) throw badRequest("This game is not available on the selected setup");
    if (link.game.hourlyRate) cfg.basePricePerHour = link.game.hourlyRate;
  }
  const grid = generateGrid(cfg, input.date);
  const sel = validateSelection(grid, input.slotStarts, cfg);
  if (!sel.ok) throw badRequest(sel.error);
  const [sessions, rules, special] = await Promise.all([
    loadSessions(tx),
    loadPriceRules(input.type, input.resourceId, tx),
    loadSpecialDates([input.date, addDays(input.date, 1)], input.type, input.resourceId, tx),
  ]);
  const items = sel.slots.map((g) => {
    const cal = utcToLocal(g.startsAt).date;
    const p = priceSlot(g.startsAt, cfg.slotMinutes, cfg.basePricePerHour, rules, special.filter((s) => s.date === cal));
    return { startsAt: g.startsAt, endsAt: g.endsAt, sessionKey: classifySession(g.startMinute, sessions)?.key ?? null, priceLabel: p.label, unitPrice: p.pricePerHour, amount: p.amount };
  });
  const subtotal = items.reduce((s, i) => s + i.amount, 0);
  let discount = 0;
  let coupon: Quote["coupon"] = null;
  let couponError: string | undefined;
  if (input.couponCode) {
    const c = await tx.coupon.findUnique({ where: { code: input.couponCode.trim().toUpperCase() } });
    if (!c) couponError = "Coupon not found";
    else {
      let tags: string[] = [];
      let perCustomerExceeded = false;
      if (input.customerPhone) {
        const cust = await tx.customer.findUnique({ where: { phone: input.customerPhone } });
        tags = cust?.tags.split(",").map((t) => t.trim()).filter(Boolean) ?? [];
        if (cust?.status === "VIP") tags.push("VIP");
        if (cust && c.perCustomerLimit != null) {
          const used = await tx.booking.count({ where: { couponId: c.id, customerId: cust.id, status: { notIn: RELEASING_STATUSES } } });
          perCustomerExceeded = used >= c.perCustomerLimit;
        }
      }
      const r = perCustomerExceeded ? { error: "You have already used this coupon" } : evaluateCoupon(c, { subtotal, resourceType: input.type, resourceId: input.resourceId, customerTags: tags });
      if ("error" in r) couponError = r.error;
      else {
        discount = r.discount;
        coupon = { id: c.id, code: c.code };
      }
    }
  }
  const total = subtotal - discount;
  const startsAt = sel.slots[0].startsAt;
  const endsAt = sel.slots[sel.slots.length - 1].endsAt;
  return {
    cfg,
    slots: sel.slots,
    items,
    startsAt,
    endsAt,
    durationMinutes: Math.round((endsAt.getTime() - startsAt.getTime()) / 60000),
    subtotal,
    discount,
    total,
    depositRequired: percentOf(total, cfg.depositPercent),
    coupon,
    couponError,
  };
}

// ───────────────────────── Slot locking ─────────────────────────

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/**
 * Inserts occupancy rows for the slots inside the given transaction.
 * Safety comes from two layers:
 *  1. the unique index (resourceKey, startsAt) — concurrent inserts of the same slot fail;
 *  2. an overlap check inside the same transaction — protects against grid changes
 *     (e.g. slot length edited) where start times would differ.
 */
async function occupy(
  tx: Tx,
  key: string,
  slots: { startsAt: Date; endsAt: Date }[],
  data: { kind: "HOLD" | "BOOKING"; holdToken?: string; expiresAt?: Date; bookingId?: string },
  opts: { reuseHoldToken?: string; ignoreBookingId?: string; now?: Date } = {},
) {
  const now = opts.now ?? new Date();
  const start = slots[0].startsAt;
  const end = slots[slots.length - 1].endsAt;
  // Release expired holds in range so they don't block.
  await tx.slotOccupancy.deleteMany({ where: { resourceKey: key, kind: "HOLD", expiresAt: { lte: now }, startsAt: { lt: end }, endsAt: { gt: start } } });
  if (opts.reuseHoldToken) await tx.slotOccupancy.deleteMany({ where: { resourceKey: key, holdToken: opts.reuseHoldToken } });
  const clash = await tx.slotOccupancy.findFirst({
    where: {
      resourceKey: key,
      startsAt: { lt: end },
      endsAt: { gt: start },
      ...(opts.ignoreBookingId ? { NOT: { bookingId: opts.ignoreBookingId } } : {}),
    },
  });
  if (clash) throw conflict("Sorry, one or more of these slots was just taken. Please pick another time.");
  try {
    for (const s of slots) {
      await tx.slotOccupancy.create({ data: { resourceKey: key, startsAt: s.startsAt, endsAt: s.endsAt, ...data } });
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("Sorry, one or more of these slots was just taken. Please pick another time.");
    throw e;
  }
}

async function assertBookable(cfg: ResourceConfig, startsAt: Date, endsAt: Date, localDate: string, tx: Tx, now = new Date(), staffOverride = false) {
  if (!cfg.isActive) throw badRequest(`${cfg.name} is not accepting bookings`);
  if (cfg.underMaintenance) throw badRequest(`${cfg.name} is under maintenance`);
  if (!staffOverride && startsAt <= now) throw badRequest("You cannot book a time in the past");
  if (!staffOverride && localDate > addDays(todayLocal(now), cfg.advanceDays)) throw badRequest(`Bookings open ${cfg.advanceDays} days in advance`);
  const maint = await tx.maintenanceWindow.findFirst({ where: { resourceType: cfg.type, resourceId: cfg.id, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
  if (maint) throw badRequest(`${cfg.name} is under maintenance during this time`);
  const blackout = await tx.specialDate.findFirst({ where: { date: localDate, type: "BLACKOUT", OR: [{ resourceType: null }, { resourceType: cfg.type, resourceId: null }, { resourceType: cfg.type, resourceId: cfg.id }] } });
  if (blackout) throw badRequest(`Closed on this date: ${blackout.name}`);
}

/** Temporarily locks slots during checkout. Returns a hold token the client sends back on confirm. */
export async function createHold(input: { type: ResourceType; resourceId: string; date: string; slotStarts: string[]; previousToken?: string | null }) {
  const holdMinutes = await getSetting("booking.holdMinutes");
  const token = input.previousToken && /^[\w-]{20,64}$/.test(input.previousToken) ? input.previousToken : randomToken(18);
  const expiresAt = addMinutes(new Date(), holdMinutes);
  return db.$transaction(async (tx) => {
    const q = await quote({ ...input, couponCode: null }, tx);
    await assertBookable(q.cfg, q.startsAt, q.endsAt, input.date, tx);
    await occupy(tx, resourceKey(input.type, input.resourceId), q.slots, { kind: "HOLD", holdToken: token, expiresAt }, { reuseHoldToken: token });
    return { holdToken: token, expiresAt: expiresAt.toISOString(), holdMinutes };
  });
}

export async function releaseHold(token: string) {
  await db.slotOccupancy.deleteMany({ where: { kind: "HOLD", holdToken: token } });
}

export async function purgeExpiredHolds(now = new Date()) {
  const r = await db.slotOccupancy.deleteMany({ where: { kind: "HOLD", expiresAt: { lte: now } } });
  return r.count;
}

// ───────────────────────── Create booking ─────────────────────────

export type CreateBookingInput = {
  type: ResourceType;
  resourceId: string;
  date: string;
  slotStarts: string[];
  gameId?: string | null;
  players?: number | null;
  couponCode?: string | null;
  customer: { name: string; phone: string; email?: string | null; userId?: string | null };
  paymentMethod: string;
  paymentReference?: string | null;
  customerNote?: string | null;
  holdToken?: string | null;
  source?: string;
  actorId?: string | null; // staff creating manually
  initialStatus?: BookingStatus;
  staffOverride?: boolean;
};

export async function createBooking(input: CreateBookingInput) {
  const allowed = await getSetting("booking.allowedMethods");
  if (!input.actorId && !allowed.includes(input.paymentMethod)) throw badRequest("This payment method is not available");
  const autoConfirmCash = await getSetting("booking.autoConfirmCash");

  const booking = await db.$transaction(async (tx) => {
    const customer = await upsertCustomer(tx, input.customer);
    if (customer.status === "BLOCKED") throw new AppError("BLOCKED", "This phone number cannot make online bookings. Please contact us.", 403);
    const q = await quote({ ...input, customerPhone: customer.phone }, tx);
    if (input.couponCode && q.couponError) throw badRequest(q.couponError);
    await assertBookable(q.cfg, q.startsAt, q.endsAt, input.date, tx, new Date(), !!input.staffOverride);

    let gameName: string | null = null;
    if (input.type === "GAMING" && input.gameId) gameName = (await tx.game.findUnique({ where: { id: input.gameId } }))?.name ?? null;

    let status: BookingStatus = input.initialStatus ?? "PENDING";
    if (!input.initialStatus) {
      if (q.depositRequired === 0 && input.paymentMethod === "CASH" && autoConfirmCash) status = "CONFIRMED";
      else if (input.paymentMethod !== "CASH") status = "AWAITING_PAYMENT";
    }

    let code = humanCode(input.type === "TURF" ? "TF" : "GM");
    for (let i = 0; i < 3 && (await tx.booking.findUnique({ where: { code } })); i++) code = humanCode(input.type === "TURF" ? "TF" : "GM", 7);

    const b = await tx.booking.create({
      data: {
        code,
        type: input.type,
        resourceId: input.resourceId,
        resourceName: q.cfg.name,
        gameId: input.gameId ?? null,
        gameName,
        customerId: customer.id,
        localDate: input.date,
        startsAt: q.startsAt,
        endsAt: q.endsAt,
        durationMinutes: q.durationMinutes,
        status,
        source: input.source ?? "WEB",
        players: input.players ?? null,
        subtotal: q.subtotal,
        discount: q.discount,
        total: q.total,
        depositRequired: q.depositRequired,
        couponId: q.coupon?.id ?? null,
        customerNote: input.customerNote ?? null,
        createdById: input.actorId ?? null,
        items: { create: q.items },
        history: { create: { toStatus: status, actorId: input.actorId ?? null, note: "Booking created" } },
      },
    });
    await occupy(tx, resourceKey(input.type, input.resourceId), q.slots, { kind: "BOOKING", bookingId: b.id }, { reuseHoldToken: input.holdToken ?? undefined });
    if (q.coupon) await tx.coupon.update({ where: { id: q.coupon.id }, data: { usedCount: { increment: 1 } } });
    if (input.paymentReference && input.paymentMethod !== "CASH") {
      await tx.payment.create({
        data: {
          bookingId: b.id,
          customerId: customer.id,
          amount: q.depositRequired || q.total,
          method: input.paymentMethod,
          status: "PENDING_VERIFICATION",
          transactionId: input.paymentReference.slice(0, 64),
          receiptNo: humanCode("RC", 8),
          note: "Submitted by customer at checkout",
        },
      });
    }
    await logCustomerActivity(tx, customer.id, "BOOKING_CREATED", `Booked ${q.cfg.name} (${code})`, b.id);
    if (input.actorId) await audit(input.actorId, "booking.create", "Booking", b.id, { code, source: input.source }, tx);
    return b;
  });

  await notify(booking.type === "GAMING" && booking.status === "CONFIRMED" ? "gaming.confirmed" : booking.status === "CONFIRMED" ? "booking.confirmed" : "booking.received", { bookingId: booking.id });
  await notify("admin.new_booking", { bookingId: booking.id });
  await scheduleReminder(booking.id);
  return booking;
}

// ───────────────────────── Status & lifecycle ─────────────────────────

const STATUS_EVENT: Partial<Record<BookingStatus, string>> = {
  CONFIRMED: "booking.confirmed",
  REJECTED: "booking.rejected",
  CANCELLED: "booking.cancelled",
  REFUNDED: "refund.completed",
};

export async function changeStatus(bookingId: string, to: BookingStatus, actorId: string | null, note?: string) {
  const b = await db.booking.findUnique({ where: { id: bookingId } });
  if (!b) throw notFound("Booking");
  if (b.status === to) return b;
  if (!canTransition(b.status, to)) throw badRequest(`Cannot change status from ${b.status} to ${to}`);
  const now = new Date();
  const updated = await db.$transaction(async (tx) => {
    const u = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: to,
        checkedInAt: to === "CHECKED_IN" ? now : undefined,
        completedAt: to === "COMPLETED" ? now : undefined,
        cancelledAt: to === "CANCELLED" || to === "REJECTED" ? now : undefined,
        cancelReason: to === "CANCELLED" || to === "REJECTED" ? note ?? null : undefined,
        paymentStatus: to === "REFUNDED" ? "REFUNDED" : to === "REFUND_PENDING" ? "REFUND_PENDING" : undefined,
      },
    });
    if (RELEASING_STATUSES.includes(to)) {
      await tx.slotOccupancy.deleteMany({ where: { bookingId } });
      if (b.couponId) await tx.coupon.update({ where: { id: b.couponId }, data: { usedCount: { decrement: 1 } } });
    }
    await tx.bookingStatusHistory.create({ data: { bookingId, fromStatus: b.status, toStatus: to, actorId, note } });
    await logCustomerActivity(tx, b.customerId, `BOOKING_${to}`, `${b.code} → ${to.replace(/_/g, " ").toLowerCase()}`, b.id);
    if (actorId) await audit(actorId, "booking.status", "Booking", bookingId, { from: b.status, to, note }, tx);
    return u;
  });
  const ev = updated.type === "GAMING" && to === "CONFIRMED" ? "gaming.confirmed" : STATUS_EVENT[to];
  if (ev) await notify(ev, { bookingId });
  if (to === "CONFIRMED") await scheduleReminder(bookingId);
  return updated;
}

/** Customer self-cancel, enforcing the cancellation deadline. */
export async function customerCancel(bookingId: string, customerId: string, reason?: string) {
  const b = await db.booking.findUnique({ where: { id: bookingId } });
  if (!b || b.customerId !== customerId) throw notFound("Booking");
  const cfg = await loadResource(b.type as ResourceType, b.resourceId).catch(() => null);
  const hours = cfg?.cancelHoursBefore ?? 12;
  if (b.startsAt.getTime() - Date.now() < hours * 3600_000) throw badRequest(`Bookings can only be cancelled up to ${hours} hours before the start time. Please call us.`);
  if (!canTransition(b.status, "CANCELLED")) throw badRequest("This booking can no longer be cancelled");
  const r = await changeStatus(bookingId, "CANCELLED", null, reason ?? "Cancelled by customer");
  if (b.amountPaid > 0) await changeStatus(bookingId, "REFUND_PENDING", null, "Auto: paid booking cancelled");
  return r;
}

/** Move a booking to new slots (same or different resource of the same type). */
export async function reschedule(bookingId: string, input: { resourceId?: string; date: string; slotStarts: string[] }, actor: { userId?: string | null; customerId?: string | null }) {
  const b = await db.booking.findUnique({ where: { id: bookingId } });
  if (!b) throw notFound("Booking");
  if (actor.customerId && b.customerId !== actor.customerId) throw notFound("Booking");
  if (!["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED"].includes(b.status)) throw badRequest("This booking cannot be rescheduled");
  const type = b.type as ResourceType;
  const resourceId = input.resourceId ?? b.resourceId;
  if (actor.customerId) {
    const cfg = await loadResource(type, b.resourceId);
    if (b.startsAt.getTime() - Date.now() < cfg.cancelHoursBefore * 3600_000) throw badRequest(`Rescheduling closes ${cfg.cancelHoursBefore} hours before start`);
  }
  const updated = await db.$transaction(async (tx) => {
    const q = await quote({ type, resourceId, date: input.date, slotStarts: input.slotStarts, gameId: b.gameId }, tx);
    await assertBookable(q.cfg, q.startsAt, q.endsAt, input.date, tx, new Date(), !!actor.userId);
    await tx.slotOccupancy.deleteMany({ where: { bookingId } });
    await occupy(tx, resourceKey(type, resourceId), q.slots, { kind: "BOOKING", bookingId });
    await tx.bookingItem.deleteMany({ where: { bookingId } });
    // Keep the originally agreed discount (capped) so a reschedule never surprises the customer.
    const discount = Math.min(b.discount, q.subtotal);
    const total = q.subtotal - discount;
    const u = await tx.booking.update({
      where: { id: bookingId },
      data: {
        resourceId,
        resourceName: q.cfg.name,
        localDate: input.date,
        startsAt: q.startsAt,
        endsAt: q.endsAt,
        durationMinutes: q.durationMinutes,
        subtotal: q.subtotal,
        discount,
        total,
        depositRequired: percentOf(total, q.cfg.depositPercent),
        paymentStatus: paymentStatusFor(total, b.amountPaid, b.amountRefunded),
        items: { create: q.items },
      },
    });
    await tx.bookingStatusHistory.create({ data: { bookingId, fromStatus: b.status, toStatus: b.status, actorId: actor.userId ?? null, note: `Rescheduled from ${b.startsAt.toISOString()}` } });
    await logCustomerActivity(tx, b.customerId, "BOOKING_RESCHEDULED", `${b.code} rescheduled`, b.id);
    if (actor.userId) await audit(actor.userId, "booking.reschedule", "Booking", bookingId, { from: b.startsAt, to: q.startsAt }, tx);
    return u;
  });
  await notify("booking.rescheduled", { bookingId });
  await scheduleReminder(bookingId);
  return updated;
}

export function paymentStatusFor(total: number, paid: number, refunded: number) {
  if (refunded > 0 && refunded >= paid) return "REFUNDED";
  const net = paid - refunded;
  if (net <= 0) return "UNPAID";
  if (net >= total) return "PAID";
  return "PARTIAL";
}

async function scheduleReminder(bookingId: string) {
  const { enqueueJob } = await import("@/jobs/queue");
  const b = await db.booking.findUnique({ where: { id: bookingId } });
  if (!b || !ACTIVE_STATUSES.includes(b.status as BookingStatus)) return;
  const hours = await getSetting("booking.reminderHoursBefore");
  const runAt = new Date(b.startsAt.getTime() - hours * 3600_000);
  if (runAt <= new Date()) return;
  // uniqueKey includes start time, so a reschedule creates a fresh reminder and the old one no-ops.
  await enqueueJob("booking.reminder", { bookingId, startsAt: b.startsAt.toISOString() }, { runAt, uniqueKey: `reminder:${bookingId}:${b.startsAt.getTime()}` });
}

export async function getBookingDetail(id: string) {
  return db.booking.findUnique({
    where: { id },
    include: {
      customer: true,
      items: { orderBy: { startsAt: "asc" } },
      history: { orderBy: { createdAt: "desc" } },
      payments: { orderBy: { createdAt: "desc" } },
      refunds: { orderBy: { createdAt: "desc" } },
      footageRequests: { orderBy: { createdAt: "desc" }, include: { files: true } },
      coupon: true,
    },
  });
}
