import { db } from "./db";

// Typed settings with defaults. Values live in the Setting table as JSON.
export const SETTING_DEFAULTS = {
  "business.name": "Arena 71 Turf & Gaming",
  "business.tagline": "Premium turf. Next-level gaming.",
  "business.address": "Plot 12, Road 7, Sector 4, Uttara, Dhaka 1230",
  "business.phone": "+8801700000000",
  "business.whatsapp": "+8801700000000",
  "business.email": "hello@example.com",
  "business.website": "",
  "business.lat": 23.8759,
  "business.lng": 90.3795,
  "business.hours": "Open daily · 6:00 AM – 2:00 AM",
  "business.social": { facebook: "", instagram: "", youtube: "", tiktok: "" },
  "business.currency": "BDT",
  "business.timezone": "Asia/Dhaka",
  "business.defaultLanguage": "en",
  "booking.holdMinutes": 10,
  "booking.requireAccount": false,
  "booking.autoConfirmCash": false,
  "booking.reminderHoursBefore": 2,
  "booking.allowedMethods": ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK"],
  "booking.refundPolicy": "Full refund of advance if cancelled before the cancellation deadline. No refund after the deadline.",
  "payments.manualInstructions": {
    BKASH: "Send Money to 01700-000000 (Personal) and enter the TrxID.",
    NAGAD: "Send Money to 01700-000000 and enter the TrxID.",
    ROCKET: "Send Money to 01700-0000000 and enter the TrxID.",
    BANK: "Transfer to the account shown at the front desk and enter the reference.",
  } as Record<string, string>,
  "cctv.bufferBeforeMinutes": 5,
  "cctv.bufferAfterMinutes": 5,
  "cctv.requireApproval": true,
  "cctv.linkTtlHours": 72,
  "cctv.retentionDays": 14,
  "cctv.maxRequestAgeDays": 7,
  "sms.enabled": true,
  "sms.senderLabel": "Arena71",
  "notifications.adminPhones": [] as string[],
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
type Widen<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean : T extends readonly (infer U)[] ? Widen<U>[] : T;
export type SettingValue<K extends SettingKey> = Widen<(typeof SETTING_DEFAULTS)[K]>;

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return SETTING_DEFAULTS[key] as SettingValue<K>;
  try {
    return JSON.parse(row.value);
  } catch {
    return SETTING_DEFAULTS[key] as SettingValue<K>;
  }
}

export async function getSettings<K extends SettingKey>(keys: K[]): Promise<{ [P in K]: SettingValue<P> }> {
  const rows = await db.setting.findMany({ where: { key: { in: keys } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const out = {} as { [P in K]: SettingValue<P> };
  for (const k of keys) {
    const raw = map.get(k);
    let v: unknown = SETTING_DEFAULTS[k];
    if (raw !== undefined) {
      try {
        v = JSON.parse(raw);
      } catch {
        /* keep default */
      }
    }
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export async function setSetting(key: SettingKey, value: unknown) {
  const v = JSON.stringify(value);
  await db.setting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } });
}

export async function getBusiness() {
  return getSettings([
    "business.name", "business.tagline", "business.address", "business.phone", "business.whatsapp", "business.email",
    "business.website", "business.lat", "business.lng", "business.hours", "business.social",
  ]);
}
