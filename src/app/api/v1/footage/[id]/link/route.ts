import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { db } from "@/lib/db";
import { authorizeBooking } from "@/server/access";
import { can } from "@/lib/auth";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { signedFootageUrl } from "@/server/footage";

/** Issues a 15-minute signed download URL after verifying the caller owns the booking (or is CCTV staff). */
export const POST = handler(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const { access } = await parseBody(req, z.object({ access: z.string().optional() }));
  const fr = await db.footageRequest.findUnique({ where: { id }, include: { files: { where: { expiresAt: { gt: new Date() } }, orderBy: { createdAt: "asc" } } } });
  if (!fr) throw notFound("Footage");
  const actor = await authorizeBooking(fr.bookingId, access);
  if (actor.kind === "staff" && !can(actor.user, "cctv.requests")) throw forbidden();
  if (actor.kind === "owner" && actor.customerId !== fr.customerId) throw notFound("Footage");
  if (fr.status !== "READY" || !fr.files.length) throw badRequest("Footage is not ready or the link has expired");
  const who = actor.kind === "staff" ? `user:${actor.user.id}` : `customer:${actor.customerId}`;
  await db.footageAccessLog.create({ data: { requestId: fr.id, fileId: fr.files[0].id, actor: who, action: "VIEW_LINK" } });
  return ok({ url: signedFootageUrl(fr.files[0].id, who), files: fr.files.map((f) => ({ id: f.id, url: signedFootageUrl(f.id, who) })) });
});
