// Pure pricing engine — unit tested in tests/pricing.test.ts.
import { utcToLocal } from "@/lib/time";
import { inMinuteRange } from "./slots";
import type { PriceRuleLite, SpecialDateLite } from "./types";

export type SlotPrice = { pricePerHour: number; amount: number; label: string; ruleId: string | null };

function ruleMatches(rule: PriceRuleLite, at: Date): boolean {
  const local = utcToLocal(at);
  const days = rule.daysOfWeek.split(",").filter(Boolean).map(Number);
  if (days.length && !days.includes(local.dayOfWeek)) return false;
  if (!inMinuteRange(local.minute, rule.startMinute, rule.endMinute)) return false;
  if (rule.dateFrom && at < rule.dateFrom) return false;
  if (rule.dateTo && at > rule.dateTo) return false;
  return true;
}

/**
 * Price of one slot. Highest-priority matching rule wins; on equal priority a
 * resource-specific rule beats a type-wide rule. Holiday/special dates then apply a multiplier.
 * `specialForDay` should already be filtered to the slot's calendar date and resource.
 */
export function priceSlot(
  startsAt: Date,
  minutes: number,
  basePricePerHour: number,
  rules: PriceRuleLite[],
  specialForDay: SpecialDateLite[] = [],
): SlotPrice {
  let chosen: PriceRuleLite | null = null;
  for (const r of rules) {
    if (!ruleMatches(r, startsAt)) continue;
    if (
      !chosen ||
      r.priority > chosen.priority ||
      (r.priority === chosen.priority && r.resourceId && !chosen.resourceId)
    )
      chosen = r;
  }
  let perHour = chosen ? chosen.pricePerHour : basePricePerHour;
  let label = chosen ? chosen.label : "STANDARD";
  const special = specialForDay.find((s) => s.priceMultiplierPct && s.type !== "BLACKOUT");
  if (special?.priceMultiplierPct) {
    perHour = Math.round((perHour * special.priceMultiplierPct) / 100);
    label = special.type === "HOLIDAY" ? "HOLIDAY" : "SPECIAL";
  }
  return { pricePerHour: perHour, amount: Math.round((perHour * minutes) / 60), label, ruleId: chosen?.id ?? null };
}

export type CouponLite = {
  id: string;
  code: string;
  type: string; // PERCENT | FIXED
  value: number;
  maxDiscount: number | null;
  minAmount: number;
  appliesTo: string;
  resourceIds: string;
  customerTag: string | null;
  validFrom: Date | null;
  validTo: Date | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
};

/** Returns discount amount or an error string. Per-customer limits are checked by the caller (needs DB). */
export function evaluateCoupon(
  c: CouponLite,
  ctx: { subtotal: number; resourceType: string; resourceId: string; customerTags?: string[]; now?: Date },
): { discount: number } | { error: string } {
  const now = ctx.now ?? new Date();
  if (!c.isActive) return { error: "This coupon is not active" };
  if (c.validFrom && now < c.validFrom) return { error: "This coupon is not valid yet" };
  if (c.validTo && now > c.validTo) return { error: "This coupon has expired" };
  if (c.usageLimit != null && c.usedCount >= c.usageLimit) return { error: "This coupon has reached its usage limit" };
  if (c.appliesTo !== "ALL" && c.appliesTo !== ctx.resourceType) return { error: "This coupon does not apply to this booking" };
  const ids = c.resourceIds.split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length && !ids.includes(ctx.resourceId)) return { error: "This coupon does not apply to this facility" };
  if (c.customerTag && !(ctx.customerTags ?? []).includes(c.customerTag)) return { error: "This coupon is reserved for selected customers" };
  if (ctx.subtotal < c.minAmount) return { error: `Minimum booking amount for this coupon is ৳${c.minAmount}` };
  let discount = c.type === "PERCENT" ? Math.round((ctx.subtotal * c.value) / 100) : c.value;
  if (c.maxDiscount != null) discount = Math.min(discount, c.maxDiscount);
  return { discount: Math.max(0, Math.min(discount, ctx.subtotal)) };
}
