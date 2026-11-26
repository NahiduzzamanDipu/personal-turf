import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { getDef, saveIntegration } from "@/integrations/registry";
import { getSmsProvider } from "@/integrations/sms";
import { loadIntegration } from "@/integrations/registry";
import { loggedFetch } from "@/integrations/http";
import { googleMaps } from "@/integrations/maps";

type Ctx = { params: Promise<{ key: string }> };

/** PATCH: save config + secrets (secrets are write-only; blank keeps the stored value). */
export const PATCH = handler(async (req, { params }: Ctx) => {
  const user = await requirePermission("integrations.manage");
  const { key } = await params;
  const def = getDef(key);
  if (!def) throw badRequest("Unknown integration");
  const b = await parseBody(
    req,
    z.object({
      isEnabled: z.boolean().optional(),
      environment: z.enum(["sandbox", "production"]).optional(),
      timeoutMs: z.number().int().min(1000).max(120000).optional(),
      config: z.record(z.string(), z.string().max(500)).optional(),
      secrets: z.record(z.string(), z.string().max(500)).optional(),
    }),
  );
  const allowedConfig = new Set(def.configFields.map((f) => f.key));
  const allowedSecrets = new Set(def.secretFields.map((f) => f.key));
  const config = b.config ? Object.fromEntries(Object.entries(b.config).filter(([k]) => allowedConfig.has(k))) : undefined;
  const secrets = b.secrets ? Object.fromEntries(Object.entries(b.secrets).filter(([k]) => allowedSecrets.has(k))) : undefined;
  for (const [k, v] of Object.entries(config ?? {})) if (/url$/i.test(k) && v && !/^https?:\/\//.test(v)) throw badRequest(`${k} must be a full URL`);
  await saveIntegration(key, { isEnabled: b.isEnabled, environment: b.environment, timeoutMs: b.timeoutMs, config, secrets });
  await audit(user.id, "integration.update", "Integration", key, { isEnabled: b.isEnabled, configKeys: Object.keys(config ?? {}), secretsChanged: Object.keys(secrets ?? {}).filter((k) => secrets![k]) });
  return ok({ saved: true });
});

/** POST: test connection / health check. */
export const POST = handler(async (_req, { params }: Ctx) => {
  const user = await requirePermission("integrations.manage");
  const { key } = await params;
  let result: { ok: boolean; message: string };
  if (key === "sms.bulksmsbd") {
    const p = await getSmsProvider();
    result = p ? await p.healthCheck() : { ok: false, message: "Enable the integration and fill in the send URL, sender ID and API key first." };
  } else if (key === "maps.google") {
    const i = await loadIntegration(key);
    const k = i?.secrets.embedApiKey;
    if (!k) result = { ok: true, message: "No embed key set — the keyless map embed and directions links are in use." };
    else {
      const r = await loggedFetch(key, "embed-check", googleMaps.embedUrl({ address: "Dhaka" }, k), { timeoutMs: i?.timeoutMs });
      result = r.ok ? { ok: true, message: "Maps Embed API key accepted." } : { ok: false, message: r.error ?? "Embed request failed" };
    }
  } else if (key === "payment.manual" || key === "webhooks") {
    result = { ok: true, message: "Internal integration — always available." };
  } else {
    result = { ok: false, message: "No automated test is available for this integration yet." };
  }
  await audit(user.id, "integration.test", "Integration", key, result);
  return ok(result);
});
