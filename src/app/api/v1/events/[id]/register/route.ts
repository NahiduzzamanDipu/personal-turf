import { z } from "zod";
import { clientIp, handler, ok, parseBody } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { getCurrentUser } from "@/lib/auth";
import { upsertCustomer } from "@/server/customers";
import { notify } from "@/server/notifications";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: z.string().trim().max(20),
  teamName: z.string().trim().max(80).optional(),
  members: z.string().trim().max(1000).optional(),
});

export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  await rateLimit(`event:${await clientIp()}`, 10, 3600);
  const { id } = await params;
  const body = await parseBody(req, schema);
  const user = await getCurrentUser();
  const reg = await db.$transaction(async (tx) => {
    const e = await tx.event.findUnique({ where: { id } });
    if (!e || e.status === "DRAFT") throw notFound("Event");
    if (e.status !== "OPEN" || !e.registrationOpen || (e.registrationDeadline && e.registrationDeadline < new Date())) throw badRequest("Registration is closed");
    if (e.teamBased && !body.teamName) throw badRequest("Team name is required", { teamName: ["Team name is required"] });
    if (e.participantLimit != null) {
      const n = await tx.eventRegistration.count({ where: { eventId: id, status: { not: "CANCELLED" } } });
      if (n >= e.participantLimit) throw badRequest("This event is full");
    }
    const c = await upsertCustomer(tx, { name: body.name, phone: body.phone, userId: user && !user.isStaff ? user.id : null });
    const existing = await tx.eventRegistration.findUnique({ where: { eventId_customerId: { eventId: id, customerId: c.id } } });
    if (existing && existing.status !== "CANCELLED") throw conflict("You're already registered for this event");
    return existing
      ? tx.eventRegistration.update({ where: { id: existing.id }, data: { status: "PENDING", teamName: body.teamName, members: body.members } })
      : tx.eventRegistration.create({ data: { eventId: id, customerId: c.id, teamName: body.teamName, members: body.members } });
  });
  await notify("event.registered", { registrationId: reg.id });
  return ok({ id: reg.id }, 201);
});
