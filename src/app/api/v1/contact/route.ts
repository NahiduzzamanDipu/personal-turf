import { z } from "zod";
import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { normalizeBdPhone } from "@/lib/phone";
import { badRequest } from "@/lib/errors";
import { notify } from "@/server/notifications";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: z.string().trim().max(20),
  email: z.string().trim().email("Invalid email").max(120).optional().or(z.literal("")),
  message: z.string().trim().min(5, "Message is too short").max(2000),
});

export const POST = handler(async (req) => {
  await rateLimit(`contact:${await clientIp()}`, 5, 3600);
  const b = await parseBody(req, schema);
  const phone = normalizeBdPhone(b.phone);
  if (!phone) throw badRequest("Enter a valid mobile number", { phone: ["Enter a valid mobile number"] });
  const m = await db.contactMessage.create({ data: { name: b.name, phone, email: b.email || null, message: b.message } });
  await notify("admin.alert", { extra: `New contact message from ${b.name} (${phone})`, dedupeSuffix: `:contact:${m.id}` });
  return ok({ id: m.id }, 201);
});
