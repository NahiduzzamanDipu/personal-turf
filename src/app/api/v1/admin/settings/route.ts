import { handler, ok } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { SETTING_DEFAULTS, setSetting, type SettingKey } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { normalizeBdPhone } from "@/lib/phone";

/** PATCH {key: value, ...}. Each value must match its default's type. */
export const PATCH = handler(async (req) => {
  const user = await requirePermission("settings.manage");
  const body = (await req.json()) as Record<string, unknown>;
  if (!body || typeof body !== "object") throw badRequest("Invalid body");
  const changed: string[] = [];
  for (const [k, v] of Object.entries(body)) {
    if (!(k in SETTING_DEFAULTS)) throw badRequest(`Unknown setting ${k}`);
    const def = SETTING_DEFAULTS[k as SettingKey];
    const ok_ = Array.isArray(def) ? Array.isArray(v) : typeof def === "object" ? v && typeof v === "object" && !Array.isArray(v) : typeof v === typeof def;
    if (!ok_) throw badRequest(`${k} has the wrong type`);
    if (typeof v === "number" && (!Number.isFinite(v) || v < -180 || v > 100000)) throw badRequest(`${k} is out of range`);
    if (typeof v === "string" && v.length > 1000) throw badRequest(`${k} is too long`);
    if (k === "notifications.adminPhones") {
      const phones = (v as string[]).map((p) => normalizeBdPhone(p));
      if (phones.some((p) => !p)) throw badRequest("Admin alert phones must be valid Bangladesh mobile numbers");
      await setSetting(k, phones);
    } else await setSetting(k as SettingKey, v);
    changed.push(k);
  }
  await audit(user.id, "settings.update", "Setting", null, { keys: changed });
  return ok({ saved: changed });
});
