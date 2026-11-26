import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { badRequest } from "@/lib/errors";
import { normalizeBdPhone } from "@/lib/phone";
import { getSmsProvider } from "@/integrations/sms";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

/** Sends one test SMS immediately (bypasses the queue so the admin sees the provider's answer). */
export const POST = handler(async (req) => {
  const user = await requirePermission("sms.manage");
  await rateLimit(`smstest:${user.id}`, 10, 3600);
  const b = await parseBody(req, z.object({ phone: z.string().max(20), message: z.string().trim().min(1).max(480) }));
  const phone = normalizeBdPhone(b.phone);
  if (!phone) throw badRequest("Enter a valid Bangladesh mobile number");
  const p = await getSmsProvider();
  if (!p) throw badRequest("SMS provider is not configured or is disabled. Configure BulkSMSBD under API & Integrations.");
  const r = await p.send({ to: phone, message: b.message });
  await db.notificationLog.create({ data: { event: "admin.test", channel: "SMS", recipient: phone, body: b.message, status: r.ok ? "SENT" : "FAILED", provider: p.name, providerRef: r.ok ? r.messageId ?? null : null, error: r.ok ? null : r.error, attempts: 1, idempotencyKey: `test:${user.id}:${Date.now()}`, sentAt: r.ok ? new Date() : null } });
  await audit(user.id, "sms.test", "Integration", "sms.bulksmsbd", { ok: r.ok });
  return ok(r.ok ? { ok: true, message: "Accepted by provider" } : { ok: false, message: r.error });
});
