import { randomUUID } from "node:crypto";
import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { enqueueJob } from "@/jobs/queue";
import { audit } from "@/lib/audit";

/** Promotional SMS to opted-in customers only. One idempotent log + job per recipient. */
export const POST = handler(async (req) => {
  const user = await requirePermission("notifications.send");
  await rateLimit(`broadcast:${user.id}`, 3, 86400);
  const { message } = await parseBody(req, z.object({ message: z.string().trim().min(10).max(300) }));
  const name = await getSetting("business.name");
  const body = `${message} -${name} (Reply STOP to opt out)`;
  const campaign = randomUUID();
  const customers = await db.customer.findMany({ where: { smsConsent: true, status: { not: "BLOCKED" } }, select: { phone: true } });
  for (const c of customers) {
    const log = await db.notificationLog.create({ data: { event: "promo.offer", channel: "SMS", recipient: c.phone, body, idempotencyKey: `promo:${campaign}:${c.phone}`, refType: "campaign", refId: campaign } });
    await enqueueJob("notification.send", { logId: log.id }, { uniqueKey: `notif:${log.id}`, maxAttempts: 3 });
  }
  await audit(user.id, "sms.broadcast", "Campaign", campaign, { recipients: customers.length, message });
  return ok({ queued: customers.length, campaign });
});
