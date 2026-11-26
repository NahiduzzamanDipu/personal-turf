import { randomBytes } from "node:crypto";
import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { badRequest } from "@/lib/errors";

export const GET = handler(async () => {
  await requirePermission("integrations.manage");
  const keys = await db.apiKey.findMany({ orderBy: { createdAt: "desc" } });
  return ok(keys.map(({ keyHash: _h, ...k }) => k));
});

/** Creates a key. The full secret is returned exactly once. */
export const POST = handler(async (req) => {
  const user = await requirePermission("integrations.manage");
  const b = await parseBody(req, z.object({ name: z.string().trim().min(2).max(60), scopes: z.array(z.string()).min(1).max(40) }));
  const bad = b.scopes.filter((s) => !(ALL_PERMISSIONS as string[]).includes(s));
  if (bad.length) throw badRequest(`Unknown scopes: ${bad.join(", ")}`);
  // Never mint a key with more power than its creator.
  if (user.roleKey !== "super_admin" && b.scopes.some((s) => !user.permissions.has(s))) throw badRequest("You can only grant scopes you hold yourself");
  const prefix = randomBytes(6).toString("hex").slice(0, 8);
  const raw = `tzk_${prefix}_${randomBytes(24).toString("base64url")}`;
  const k = await db.apiKey.create({ data: { name: b.name, prefix, keyHash: sha256(raw), scopes: b.scopes.join(","), createdById: user.id } });
  await audit(user.id, "apikey.create", "ApiKey", k.id, { name: b.name, scopes: b.scopes });
  return ok({ id: k.id, key: raw }, 201);
});
