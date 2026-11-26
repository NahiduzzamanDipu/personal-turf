import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { attemptLogin, createSession } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { AppError } from "@/lib/errors";
import { loginSchema } from "@/server/schemas";
import { db } from "@/lib/db";
import { normalizeBdPhone } from "@/lib/phone";

export const POST = handler(async (req) => {
  await rateLimit(`login:${await clientIp()}`, 15, 900);
  const { identifier, password } = await parseBody(req, loginSchema);
  const id = normalizeBdPhone(identifier) ?? identifier;
  const r = await attemptLogin(id, password);
  if ("error" in r) throw new AppError("INVALID_LOGIN", r.error, 401);
  await createSession(r.userId);
  const u = await db.user.findUniqueOrThrow({ where: { id: r.userId }, include: { role: true } });
  return ok({ redirect: u.role.key === "customer" ? "/account" : "/admin" });
});
