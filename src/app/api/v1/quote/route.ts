import { handler, ok, parseBody } from "@/lib/api";
import { quote } from "@/server/bookings/engine";
import { quoteSchema } from "@/server/schemas";
import { normalizeBdPhone } from "@/lib/phone";

/** POST: price a selection (with optional coupon) without booking it. */
export const POST = handler(async (req) => {
  const b = await parseBody(req, quoteSchema);
  const q = await quote({ ...b, customerPhone: b.phone ? normalizeBdPhone(b.phone) : null });
  return ok({
    startsAt: q.startsAt,
    endsAt: q.endsAt,
    durationMinutes: q.durationMinutes,
    items: q.items,
    subtotal: q.subtotal,
    discount: q.discount,
    total: q.total,
    depositRequired: q.depositRequired,
    coupon: q.coupon,
    couponError: q.couponError ?? null,
  });
});
