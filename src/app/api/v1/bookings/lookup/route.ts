import { z } from "zod";
import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { normalizeBdPhone } from "@/lib/phone";
import { notFound } from "@/lib/errors";
import { signToken } from "@/lib/crypto";

/** POST {code, phone}: guest booking lookup. Returns a signed access token. */
export const POST = handler(async (req) => {
  await rateLimit(`lookup:${await clientIp()}`, 10, 600);
  const { code, phone } = await parseBody(req, z.object({ code: z.string().trim().min(4).max(20), phone: z.string().max(20) }));
  const p = normalizeBdPhone(phone);
  const b = await db.booking.findUnique({ where: { code: code.toUpperCase() }, include: { customer: true } });
  if (!b || !p || b.customer.phone !== p) throw notFound("Booking"); // same error either way: no enumeration
  return ok({ id: b.id, access: signToken({ b: b.id }, 60 * 60 * 24 * 7) });
});
