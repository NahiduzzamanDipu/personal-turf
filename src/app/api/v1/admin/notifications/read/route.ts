import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";

export const POST = handler(async () => {
  const user = await requireStaff();
  const r = await db.inAppNotification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  return ok({ updated: r.count });
});
