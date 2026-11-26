import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { createSession, hashPassword, validatePasswordStrength } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { badRequest, conflict } from "@/lib/errors";
import { registerSchema } from "@/server/schemas";
import { db } from "@/lib/db";
import { normalizeBdPhone } from "@/lib/phone";

/** Customer self-registration. Links any earlier guest bookings made with the same phone. */
export const POST = handler(async (req) => {
  await rateLimit(`register:${await clientIp()}`, 5, 3600);
  const b = await parseBody(req, registerSchema);
  const phone = normalizeBdPhone(b.phone);
  if (!phone) throw badRequest("Enter a valid Bangladesh mobile number", { phone: ["Enter a valid Bangladesh mobile number"] });
  const pwErr = validatePasswordStrength(b.password);
  if (pwErr) throw badRequest(pwErr, { password: [pwErr] });
  const email = b.email ? b.email.toLowerCase() : null;
  if (await db.user.findFirst({ where: { OR: [{ phone }, ...(email ? [{ email }] : [])] } })) throw conflict("An account with this phone or email already exists. Please sign in.");
  const role = await db.role.findUniqueOrThrow({ where: { key: "customer" } });
  const existingCustomer = await db.customer.findUnique({ where: { phone } });
  if (existingCustomer?.userId) throw conflict("An account with this phone already exists. Please sign in.");
  const user = await db.user.create({ data: { name: b.name, phone, email, passwordHash: await hashPassword(b.password), roleId: role.id } });
  if (existingCustomer) await db.customer.update({ where: { id: existingCustomer.id }, data: { userId: user.id, email: existingCustomer.email ?? email } });
  else await db.customer.create({ data: { name: b.name, phone, email, userId: user.id } });
  await createSession(user.id);
  return ok({ redirect: "/account" }, 201);
});
