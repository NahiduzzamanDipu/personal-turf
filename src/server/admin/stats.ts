import { db } from "@/lib/db";
import { addDays, localToUtc, todayLocal, utcToLocal } from "@/lib/time";

const LIVE = { notIn: ["CANCELLED", "REJECTED"] };

export type Range = { from: string; to: string }; // local dates inclusive

export function rangeToUtc(r: Range) {
  return { gte: localToUtc(r.from, 0), lt: localToUtc(addDays(r.to, 1), 0) };
}

/** Revenue = completed payments minus completed refunds, by payment date. */
async function revenueBetween(gte: Date, lt: Date, type?: "TURF" | "GAMING") {
  const [p, r] = await Promise.all([
    db.payment.aggregate({ where: { status: "COMPLETED", createdAt: { gte, lt }, ...(type ? { booking: { type } } : {}) }, _sum: { amount: true } }),
    db.refund.aggregate({ where: { status: "COMPLETED", processedAt: { gte, lt }, ...(type ? { booking: { type } } : {}) }, _sum: { amount: true } }),
  ]);
  return (p._sum.amount ?? 0) - (r._sum.amount ?? 0);
}

export async function dashboardStats() {
  const today = todayLocal();
  const t0 = localToUtc(today, 0);
  const t1 = localToUtc(addDays(today, 1), 0);
  const now = new Date();
  const weekStart = localToUtc(addDays(today, -6), 0);
  const monthStart = localToUtc(`${today.slice(0, 8)}01`, 0);

  const [todays, revenueToday, revenueWeek, revenueMonth, active, upcoming, turfs, setups, pendingPay, footage, smsFailed, smsSent, integrations, pendingVerify] = await Promise.all([
    db.booking.findMany({ where: { localDate: today, status: LIVE }, select: { type: true, status: true, total: true } }),
    revenueBetween(t0, t1),
    revenueBetween(weekStart, t1),
    revenueBetween(monthStart, t1),
    db.booking.findMany({ where: { startsAt: { lte: now }, endsAt: { gt: now }, status: { in: ["CONFIRMED", "RESERVED", "CHECKED_IN", "IN_PROGRESS"] } }, select: { type: true, resourceId: true, resourceName: true, customer: { select: { name: true } }, endsAt: true, id: true, code: true, status: true } }),
    db.booking.findMany({ where: { startsAt: { gt: now, lt: new Date(now.getTime() + 6 * 3600_000) }, status: { in: ["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED"] } }, orderBy: { startsAt: "asc" }, take: 8, include: { customer: { select: { name: true, phone: true } } } }),
    db.facility.findMany({ where: { isBookable: true, isActive: true }, select: { id: true, name: true } }),
    db.gamingSetup.findMany({ where: { status: { not: "INACTIVE" } }, select: { id: true, name: true, status: true } }),
    db.booking.aggregate({ where: { status: { in: ["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"] }, paymentStatus: { in: ["UNPAID", "PARTIAL"] }, endsAt: { gt: new Date(now.getTime() - 30 * 86400_000) } }, _count: true, _sum: { total: true, amountPaid: true } }),
    db.footageRequest.count({ where: { status: { in: ["REQUESTED", "PENDING_REVIEW", "FAILED"] } } }),
    db.notificationLog.count({ where: { channel: "SMS", status: "FAILED", createdAt: { gte: weekStart } } }),
    db.notificationLog.count({ where: { channel: "SMS", status: "SENT", createdAt: { gte: weekStart } } }),
    db.integration.findMany({ select: { key: true, name: true, status: true, isEnabled: true } }),
    db.payment.count({ where: { status: "PENDING_VERIFICATION" } }),
  ]);

  const occupiedTurfs = new Set(active.filter((a) => a.type === "TURF").map((a) => a.resourceId));
  const busySetups = new Set(active.filter((a) => a.type === "GAMING").map((a) => a.resourceId));

  return {
    today: { bookings: todays.length, turf: todays.filter((b) => b.type === "TURF").length, gaming: todays.filter((b) => b.type === "GAMING").length, revenue: revenueToday },
    revenueWeek,
    revenueMonth,
    active,
    upcoming,
    turfs: turfs.map((t) => ({ ...t, occupied: occupiedTurfs.has(t.id) })),
    setups: setups.map((s) => ({ ...s, inUse: busySetups.has(s.id) })),
    pendingPayments: { count: pendingPay._count, amount: (pendingPay._sum.total ?? 0) - (pendingPay._sum.amountPaid ?? 0) },
    pendingVerify,
    footage,
    sms: { sent: smsSent, failed: smsFailed },
    integrations,
  };
}

/** Daily revenue/bookings series for charts. */
export async function dailySeries(r: Range, type?: "TURF" | "GAMING") {
  const span = rangeToUtc(r);
  const [payments, refunds, bookings] = await Promise.all([
    db.payment.findMany({ where: { status: "COMPLETED", createdAt: span, ...(type ? { booking: { type } } : {}) }, select: { amount: true, createdAt: true } }),
    db.refund.findMany({ where: { status: "COMPLETED", processedAt: span, ...(type ? { booking: { type } } : {}) }, select: { amount: true, processedAt: true } }),
    db.booking.findMany({ where: { startsAt: span, status: LIVE, ...(type ? { type } : {}) }, select: { startsAt: true, type: true } }),
  ]);
  const days: string[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) days.push(d);
  const map = new Map(days.map((d) => [d, { date: d, revenue: 0, bookings: 0, turf: 0, gaming: 0 }]));
  for (const p of payments) {
    const e = map.get(utcToLocal(p.createdAt).date);
    if (e) e.revenue += p.amount;
  }
  for (const x of refunds) {
    const e = x.processedAt && map.get(utcToLocal(x.processedAt).date);
    if (e) e.revenue -= x.amount;
  }
  for (const b of bookings) {
    const e = map.get(utcToLocal(b.startsAt).date);
    if (e) {
      e.bookings++;
      if (b.type === "TURF") e.turf++;
      else e.gaming++;
    }
  }
  return [...map.values()];
}

export async function reportData(r: Range, opts: { type?: "TURF" | "GAMING"; resourceId?: string } = {}) {
  const span = rangeToUtc(r);
  const where = { startsAt: span, ...(opts.type ? { type: opts.type } : {}), ...(opts.resourceId ? { resourceId: opts.resourceId } : {}) };
  const [bookings, payments, refunds, series, footage, sms, staff] = await Promise.all([
    db.booking.findMany({ where, select: { id: true, type: true, status: true, resourceId: true, resourceName: true, gameName: true, total: true, amountPaid: true, amountRefunded: true, discount: true, durationMinutes: true, startsAt: true, source: true, customerId: true, createdById: true } }),
    db.payment.findMany({ where: { status: "COMPLETED", createdAt: span, ...(opts.type ? { booking: { type: opts.type } } : {}) }, select: { amount: true, method: true, recordedById: true } }),
    db.refund.findMany({ where: { createdAt: span }, select: { amount: true, status: true } }),
    dailySeries(r, opts.type),
    db.footageRequest.groupBy({ by: ["status"], where: { createdAt: span }, _count: { _all: true } }),
    db.notificationLog.groupBy({ by: ["status"], where: { channel: "SMS", createdAt: span }, _count: { _all: true } }),
    db.user.findMany({ where: { role: { key: { not: "customer" } } }, select: { id: true, name: true } }),
  ]);
  const live = bookings.filter((b) => !["CANCELLED", "REJECTED"].includes(b.status));
  const group = <T,>(arr: T[], key: (x: T) => string, val: (x: T) => number = () => 1) => {
    const m = new Map<string, number>();
    for (const x of arr) m.set(key(x), (m.get(key(x)) ?? 0) + val(x));
    return [...m.entries()].map(([k, v]) => ({ key: k, value: v })).sort((a, b) => b.value - a.value);
  };
  const hourOf = (d: Date) => Math.floor(utcToLocal(d).minute / 60);
  const peak = Array.from({ length: 24 }, (_, h) => ({ hour: h, bookings: live.filter((b) => hourOf(b.startsAt) === h).length }));

  // Utilization: booked minutes / available minutes per turf in range.
  const turfs = await db.facility.findMany({ where: { isBookable: true } });
  const days = series.length;
  const utilization = turfs.map((t) => {
    const close = t.closeMinute <= t.openMinute ? t.closeMinute + 1440 : t.closeMinute;
    const capacity = (close - t.openMinute) * days;
    const used = live.filter((b) => b.resourceId === t.id).reduce((s, b) => s + b.durationMinutes, 0);
    return { name: t.name, used, capacity, pct: capacity ? Math.round((used / capacity) * 100) : 0 };
  });
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  const customers = new Set(live.map((b) => b.customerId));
  const repeat = group(live, (b) => b.customerId).filter((x) => x.value > 1).length;

  return {
    summary: {
      bookings: live.length,
      cancelled: bookings.filter((b) => b.status === "CANCELLED").length,
      noShow: bookings.filter((b) => b.status === "NO_SHOW").length,
      grossBooked: live.reduce((s, b) => s + b.total, 0),
      discounts: live.reduce((s, b) => s + b.discount, 0),
      collected: payments.reduce((s, p) => s + p.amount, 0),
      refunded: refunds.filter((x) => x.status === "COMPLETED").reduce((s, x) => s + x.amount, 0),
      refundsPending: refunds.filter((x) => x.status === "PENDING").reduce((s, x) => s + x.amount, 0),
      outstanding: live.reduce((s, b) => s + Math.max(0, b.total - (b.amountPaid - b.amountRefunded)), 0),
      customers: customers.size,
      repeatCustomers: repeat,
    },
    series,
    byResource: group(live, (b) => b.resourceName, (b) => b.total),
    bookingsByResource: group(live, (b) => b.resourceName),
    byGame: group(live.filter((b) => b.gameName), (b) => b.gameName!),
    byMethod: group(payments, (p) => p.method, (p) => p.amount),
    bySource: group(live, (b) => b.source),
    byStatus: group(bookings, (b) => b.status),
    byStaff: group(payments.filter((p) => p.recordedById), (p) => staffName.get(p.recordedById!) ?? "Unknown", (p) => p.amount),
    staffBookings: group(bookings.filter((b) => b.createdById), (b) => staffName.get(b.createdById!) ?? "Unknown"),
    peak,
    utilization,
    footage: footage.map((f) => ({ key: f.status, value: f._count._all })),
    sms: sms.map((s) => ({ key: s.status, value: s._count._all })),
  };
}

export function defaultRange(days = 30): Range {
  const to = todayLocal();
  return { from: addDays(to, -(days - 1)), to };
}
