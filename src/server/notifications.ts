import { db } from "@/lib/db";
import { enqueueJob, PermanentJobError } from "@/jobs/queue";
import { getBusiness, getSetting } from "@/lib/settings";
import { formatDate, formatDuration, formatTime } from "@/lib/time";
import { formatBDT } from "@/lib/money";
import { STATUS_LABEL, type BookingStatus } from "./bookings/status";
import { getSmsProvider } from "@/integrations/sms";
import { getEmailProvider } from "@/integrations/email";

export const NOTIFICATION_EVENTS = {
  "booking.received": "Booking request received",
  "booking.confirmed": "Booking confirmed",
  "booking.rejected": "Booking rejected",
  "booking.cancelled": "Booking cancelled",
  "booking.rescheduled": "Booking rescheduled",
  "booking.reminder": "Upcoming booking reminder",
  "payment.received": "Payment received",
  "payment.partial": "Partial payment received",
  "payment.reminder": "Payment reminder",
  "refund.completed": "Refund processed",
  "gaming.confirmed": "Gaming booking confirmed",
  "gaming.reminder": "Gaming session reminder",
  "event.registered": "Event registration received",
  "footage.received": "Footage request received",
  "footage.ready": "Footage ready",
  "footage.rejected": "Footage request rejected",
  "promo.offer": "Promotional offer (consent required)",
  "admin.new_booking": "Admin alert: new booking",
  "admin.alert": "Admin alert: general",
} as const;
export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;

export const TEMPLATE_VARIABLES = [
  "customer_name", "booking_id", "turf_name", "gaming_setup", "game_name", "date", "start_time", "end_time",
  "duration", "price", "paid_amount", "due_amount", "venue_address", "booking_status", "contact_number", "business_name", "link", "extra",
];

/** Replaces {{var}} placeholders. Unknown variables render as empty strings. */
export function renderTemplate(body: string, vars: Record<string, string | number | null | undefined>) {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k) => (vars[k] == null ? "" : String(vars[k])));
}

type Ctx = { bookingId?: string; footageRequestId?: string; registrationId?: string; paymentId?: string; phone?: string; extra?: string; dedupeSuffix?: string };

async function buildVars(ctx: Ctx) {
  const biz = await getBusiness();
  const vars: Record<string, string | number | null> = {
    business_name: biz["business.name"],
    venue_address: biz["business.address"],
    contact_number: biz["business.phone"],
    extra: ctx.extra ?? null,
  };
  let recipient: { phone: string | null; email: string | null; customerId: string | null; consent: boolean } = { phone: ctx.phone ?? null, email: null, customerId: null, consent: false };
  let bookingId = ctx.bookingId;
  if (ctx.footageRequestId) {
    const fr = await db.footageRequest.findUnique({ where: { id: ctx.footageRequestId } });
    bookingId = fr?.bookingId ?? bookingId;
    vars.link = `${process.env.APP_URL ?? ""}/account/bookings/${fr?.bookingId ?? ""}`;
  }
  if (bookingId) {
    const b = await db.booking.findUnique({ where: { id: bookingId }, include: { customer: true } });
    if (b) {
      Object.assign(vars, {
        customer_name: b.customer.name,
        booking_id: b.code,
        turf_name: b.type === "TURF" ? b.resourceName : null,
        gaming_setup: b.type === "GAMING" ? b.resourceName : null,
        game_name: b.gameName,
        date: formatDate(b.startsAt),
        start_time: formatTime(b.startsAt),
        end_time: formatTime(b.endsAt),
        duration: formatDuration(b.durationMinutes),
        price: formatBDT(b.total),
        paid_amount: formatBDT(b.amountPaid - b.amountRefunded),
        due_amount: formatBDT(Math.max(0, b.total - (b.amountPaid - b.amountRefunded))),
        booking_status: STATUS_LABEL[b.status as BookingStatus] ?? b.status,
      });
      vars.link ??= `${process.env.APP_URL ?? ""}/booking/lookup?code=${b.code}`;
      recipient = { phone: b.customer.phone, email: b.customer.email, customerId: b.customerId, consent: b.customer.smsConsent };
    }
  }
  if (ctx.registrationId) {
    const r = await db.eventRegistration.findUnique({ where: { id: ctx.registrationId }, include: { customer: true, event: true } });
    if (r) {
      Object.assign(vars, { customer_name: r.customer.name, date: formatDate(r.event.startsAt), start_time: formatTime(r.event.startsAt), extra: r.event.title });
      recipient = { phone: r.customer.phone, email: r.customer.email, customerId: r.customerId, consent: r.customer.smsConsent };
    }
  }
  return { vars, recipient };
}

/**
 * Fan out a business event to every enabled template channel.
 * Each (event, ref, channel, recipient) gets a NotificationLog with a unique idempotency key,
 * so retries or double-clicks never send duplicate SMS.
 */
export async function notify(event: NotificationEvent | string, ctx: Ctx) {
  try {
    const templates = await db.notificationTemplate.findMany({ where: { event, isEnabled: true } });
    if (!templates.length) return;
    const { vars, recipient } = await buildVars(ctx);
    const ref = ctx.bookingId ?? ctx.footageRequestId ?? ctx.registrationId ?? ctx.paymentId ?? "none";
    const isAdmin = event.startsWith("admin.");
    const adminPhones = isAdmin ? await getSetting("notifications.adminPhones") : [];
    for (const t of templates) {
      if (t.channel === "SMS") {
        if (!(await getSetting("sms.enabled"))) continue;
        if (event === "promo.offer" && !recipient.consent) continue; // consent required
        const targets = isAdmin ? adminPhones : recipient.phone ? [recipient.phone] : [];
        for (const phone of targets) await queueMessage(event, "SMS", phone, renderTemplate(t.body, vars), `${event}:${ref}:SMS:${phone}${ctx.dedupeSuffix ?? ""}`, ref);
      } else if (t.channel === "EMAIL" && recipient.email && !isAdmin) {
        await queueMessage(event, "EMAIL", recipient.email, renderTemplate(t.body, vars), `${event}:${ref}:EMAIL${ctx.dedupeSuffix ?? ""}`, ref, t.subject ? renderTemplate(t.subject, vars) : undefined);
      } else if (t.channel === "IN_APP") {
        const userIds = isAdmin
          ? (await db.user.findMany({ where: { isActive: true, role: { key: { in: ["super_admin", "admin", "manager"] } } }, select: { id: true } })).map((u) => u.id)
          : recipient.customerId
            ? [(await db.customer.findUnique({ where: { id: recipient.customerId } }))?.userId].filter((x): x is string => !!x)
            : [];
        const body = renderTemplate(t.body, vars);
        for (const userId of userIds) {
          await db.inAppNotification.create({ data: { userId, title: t.subject ? renderTemplate(t.subject, vars) : NOTIFICATION_EVENTS[event as NotificationEvent] ?? event, body, link: (vars.link as string) ?? null } });
        }
      }
    }
  } catch (e) {
    // Notifications must never break the business action that triggered them.
    console.error("[notify] failed", event, e);
  }
}

async function queueMessage(event: string, channel: string, recipient: string, body: string, idempotencyKey: string, refId: string, subject?: string) {
  const existing = await db.notificationLog.findUnique({ where: { idempotencyKey } });
  if (existing) return existing;
  try {
    const log = await db.notificationLog.create({ data: { event, channel, recipient, body: subject ? `${subject}\n\n${body}` : body, idempotencyKey, refId } });
    await enqueueJob("notification.send", { logId: log.id }, { uniqueKey: `notif:${log.id}`, maxAttempts: 4 });
    return log;
  } catch (e: any) {
    if (e?.code === "P2002") return null; // raced with an identical send
    throw e;
  }
}

/** Job handler: delivers one NotificationLog through its channel's provider. */
export async function deliverNotification({ logId }: { logId: string }) {
  const log = await db.notificationLog.findUnique({ where: { id: logId } });
  if (!log || log.status === "SENT") return;
  await db.notificationLog.update({ where: { id: logId }, data: { attempts: { increment: 1 } } });
  try {
    if (log.channel === "SMS") {
      const provider = await getSmsProvider();
      if (!provider) {
        await db.notificationLog.update({ where: { id: logId }, data: { status: "SKIPPED", error: "SMS provider not configured or disabled" } });
        return;
      }
      const r = await provider.send({ to: log.recipient, message: log.body });
      if (!r.ok) {
        await db.notificationLog.update({ where: { id: logId }, data: { status: "FAILED", error: r.error, provider: provider.name } });
        if (r.retryable) throw new Error(r.error);
        throw new PermanentJobError(r.error);
      }
      await db.notificationLog.update({ where: { id: logId }, data: { status: "SENT", provider: provider.name, providerRef: r.messageId ?? null, sentAt: new Date(), error: null } });
    } else if (log.channel === "EMAIL") {
      const provider = await getEmailProvider();
      if (!provider) {
        await db.notificationLog.update({ where: { id: logId }, data: { status: "SKIPPED", error: "Email provider not configured" } });
        return;
      }
      const [subject, ...rest] = log.body.split("\n\n");
      await provider.send({ to: log.recipient, subject, text: rest.join("\n\n") || subject });
      await db.notificationLog.update({ where: { id: logId }, data: { status: "SENT", provider: provider.name, sentAt: new Date() } });
    }
  } catch (e: any) {
    await db.notificationLog.update({ where: { id: logId }, data: { status: "FAILED", error: String(e?.message ?? e).slice(0, 500) } });
    throw e;
  }
}
