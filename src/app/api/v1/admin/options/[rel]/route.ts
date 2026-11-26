import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/auth";
import { relationOptions } from "@/server/admin/entities";

export const GET = handler(async (_req, { params }: { params: Promise<{ rel: string }> }) => {
  await requireStaff();
  return ok(await relationOptions((await params).rel));
});
