import { handler, ok } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { deleteEntity, getEntity, getEntityRow, updateEntity } from "@/server/admin/entities";

type Ctx = { params: Promise<{ entity: string; id: string }> };

export const GET = handler(async (_req, { params }: Ctx) => {
  const { entity, id } = await params;
  await requirePermission(getEntity(entity).permission);
  return ok(await getEntityRow(entity, id));
});

export const PATCH = handler(async (req, { params }: Ctx) => {
  const { entity, id } = await params;
  const user = await requirePermission(getEntity(entity).permission);
  return ok(await updateEntity(entity, id, await req.json(), user.id));
});

export const DELETE = handler(async (_req, { params }: Ctx) => {
  const { entity, id } = await params;
  const user = await requirePermission(getEntity(entity).permission);
  return ok(await deleteEntity(entity, id, user.id));
});
