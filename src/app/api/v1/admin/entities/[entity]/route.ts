import { handler, ok, searchParams } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { createEntity, getEntity, listEntity } from "@/server/admin/entities";

type Ctx = { params: Promise<{ entity: string }> };

export const GET = handler(async (req, { params }: Ctx) => {
  const { entity } = await params;
  await requirePermission(getEntity(entity).permission);
  const p = searchParams(req);
  const filters: Record<string, string> = {};
  for (const [k, v] of p.entries()) if (k.startsWith("f.")) filters[k.slice(2)] = v;
  return ok(await listEntity(entity, { q: p.get("q") ?? undefined, page: Number(p.get("page") ?? 1), pageSize: Number(p.get("pageSize") ?? 25), filters }));
});

export const POST = handler(async (req, { params }: Ctx) => {
  const { entity } = await params;
  const user = await requirePermission(getEntity(entity).permission);
  return ok(await createEntity(entity, await req.json(), user.id), 201);
});
