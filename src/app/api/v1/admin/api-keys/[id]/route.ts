import { handler, ok } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export const DELETE = handler(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requirePermission("integrations.manage");
  const { id } = await params;
  await db.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit(user.id, "apikey.revoke", "ApiKey", id);
  return ok({ revoked: true });
});
