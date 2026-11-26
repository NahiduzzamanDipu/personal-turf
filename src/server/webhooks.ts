import { db } from "@/lib/db";
import { hmac } from "@/lib/crypto";
import { enqueueJob } from "@/jobs/queue";
import { loggedFetch } from "@/integrations/http";

export const WEBHOOK_EVENTS = ["booking.created", "booking.status_changed", "payment.recorded", "footage.ready"];

export async function emitWebhook(event: string, data: unknown) {
  const hooks = await db.webhook.findMany({ where: { isActive: true } });
  for (const h of hooks) {
    if (!h.events.split(",").includes(event) && !h.events.includes("*")) continue;
    await enqueueJob("webhook.deliver", { webhookId: h.id, event, data }, { maxAttempts: 5 });
  }
}

export async function deliverWebhook(webhookId: string, event: string, data: unknown) {
  const h = await db.webhook.findUnique({ where: { id: webhookId } });
  if (!h || !h.isActive) return;
  const body = JSON.stringify({ event, data, sentAt: new Date().toISOString() });
  const res = await loggedFetch("webhooks", event, h.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Signature": hmac(body, h.secret), "X-Event": event },
    body,
    timeoutMs: 8000,
    logBody: { event },
  });
  await db.webhook.update({ where: { id: h.id }, data: { lastStatus: res.status ?? 0, lastDeliveredAt: new Date() } });
  if (!res.ok) throw new Error(res.error ?? "Webhook delivery failed");
}
