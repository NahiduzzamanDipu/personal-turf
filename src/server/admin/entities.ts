import { z } from "zod";
import { db } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { ENTITIES, type EntityDef, type FieldDef } from "@/lib/entity-config";
import { audit } from "@/lib/audit";
import { NOTIFICATION_EVENTS } from "@/server/notifications";

/** Fields never echoed back to the browser; blank on update = keep existing. */
const WRITE_ONLY: Record<string, string[]> = { webhooks: ["secret"] };

export function getEntity(key: string): EntityDef {
  const e = ENTITIES[key];
  if (!e) throw notFound("Entity");
  return e;
}

function model(e: EntityDef) {
  return (db as any)[e.model];
}

function fieldSchema(f: FieldDef): z.ZodTypeAny {
  const optional = (s: z.ZodTypeAny) => (f.required ? s : s.nullish());
  switch (f.type) {
    case "number":
    case "money":
    case "minutes": {
      let n = z.coerce.number({ message: `${f.label} must be a number` }).int(`${f.label} must be a whole number`);
      if (f.min !== undefined) n = n.min(f.min, `${f.label} must be at least ${f.min}`);
      if (f.max !== undefined) n = n.max(f.max, `${f.label} must be at most ${f.max}`);
      if (f.type === "money") n = n.min(0, `${f.label} cannot be negative`).max(10_000_000);
      if (f.type === "minutes") n = n.min(0).max(1440);
      return f.required ? n : z.union([z.literal(""), z.null(), z.undefined(), n]).transform((v) => (v === "" || v == null ? null : v));
    }
    case "boolean":
      return z.coerce.boolean();
    case "datetime":
      return optional(z.union([z.literal(""), z.string().datetime({ offset: true, message: `${f.label} is not a valid date/time` })]).transform((v) => (v ? new Date(v) : null)));
    case "date":
      return optional(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${f.label} must be a date`));
    case "images":
      return z.array(z.string().max(500)).max(20).default([]).transform((a) => JSON.stringify(a));
    case "relationMulti":
      return z.array(z.string().max(64)).max(200).default([]);
    case "select":
      if (f.options?.length && f.options.every((o) => /^\d+$/.test(o.value))) {
        const allowed = f.options.map((o) => Number(o.value));
        return z.coerce.number().int().refine((n) => allowed.includes(n), `${f.label} must be one of ${allowed.join(", ")}`);
      }
      if (f.options?.length) {
        const vals = f.options.map((o) => o.value) as [string, ...string[]];
        return f.required ? z.enum(vals) : z.union([z.enum(vals), z.literal(""), z.null(), z.undefined()]).transform((v) => v || null);
      }
      return optional(z.string().max(200));
    default: {
      const s = z.string().trim().max(f.type === "textarea" ? 5000 : 500);
      return f.required ? s.min(1, `${f.label} is required`) : z.union([s, z.null(), z.undefined()]).transform((v) => (v === "" ? null : v ?? null));
    }
  }
}

function buildSchema(e: EntityDef, partial: boolean) {
  const shape: Record<string, z.ZodTypeAny> = {};
  // Zod 4 only treats a missing key as valid when the schema is explicitly optional.
  for (const f of e.fields) shape[f.key] = partial || !f.required ? fieldSchema(f).optional() : fieldSchema(f);
  return z.object(shape);
}

/** Converts validated form data into Prisma data, applying entity-specific rules. */
async function toDb(e: EntityDef, data: Record<string, any>, id?: string) {
  const out: Record<string, any> = { ...data };
  for (const f of e.fields) {
    if (f.type === "csv" && typeof out[f.key] === "string") out[f.key] = out[f.key].split(",").map((s: string) => s.trim()).filter(Boolean).join(",");
    if (f.type === "relationMulti") delete out[f.key];
    if (f.type === "boolean" && out[f.key] === undefined) delete out[f.key];
  }
  for (const k of WRITE_ONLY[e.key] ?? []) if (!out[k] && id) delete out[k];
  if ("slug" in out && out.slug != null) {
    out.slug = String(out.slug).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
    if (!out.slug) throw badRequest("Slug is required", { slug: ["Slug is required"] });
  }
  if (e.key === "coupons") {
    if (out.code) out.code = String(out.code).toUpperCase().replace(/\s+/g, "");
    if (Array.isArray(data.resourceIds)) out.resourceIds = data.resourceIds.join(",");
    if (out.type === "PERCENT" && out.value > 100) throw badRequest("Percentage cannot exceed 100", { value: ["Percentage cannot exceed 100"] });
  }
  if (e.key === "webhooks" && out.url && !/^https:\/\//.test(out.url) && process.env.NODE_ENV === "production") throw badRequest("Webhook URL must use https");
  if ((e.key === "maintenance" || e.key === "events") && out.startsAt && out.endsAt && out.startsAt >= out.endsAt) throw badRequest("End must be after start", { endsAt: ["End must be after start"] });
  if (out.minSlots && out.maxSlots && out.minSlots > out.maxSlots) throw badRequest("Min slots cannot exceed max slots", { maxSlots: ["Must be ≥ min slots"] });
  if (e.key === "games" && out.minPlayers && out.maxPlayers && out.minPlayers > out.maxPlayers) throw badRequest("Min players cannot exceed max players");
  return out;
}

async function afterSave(e: EntityDef, id: string, raw: Record<string, any>) {
  if (e.key === "games" && Array.isArray(raw.setupIds)) {
    await db.gameOnSetup.deleteMany({ where: { gameId: id } });
    if (raw.setupIds.length) await db.gameOnSetup.createMany({ data: raw.setupIds.map((setupId: string) => ({ gameId: id, setupId })) });
  }
}

function fromDb(e: EntityDef, row: Record<string, any>) {
  const out: Record<string, any> = { ...row };
  for (const f of e.fields) {
    if (f.type === "images") {
      try {
        out[f.key] = JSON.parse(row[f.key] ?? "[]");
      } catch {
        out[f.key] = [];
      }
    }
    if (f.type === "relationMulti" && typeof row[f.key] === "string") out[f.key] = row[f.key].split(",").filter(Boolean);
  }
  if (e.key === "games" && Array.isArray(row.setups)) {
    out.setupIds = row.setups.map((s: any) => s.setupId);
    delete out.setups;
  }
  for (const k of WRITE_ONLY[e.key] ?? []) if (k in out) out[k] = "";
  return out;
}

export async function listEntity(key: string, opts: { q?: string; page?: number; pageSize?: number; filters?: Record<string, string> }) {
  const e = getEntity(key);
  const pageSize = Math.min(opts.pageSize ?? 25, 100);
  const page = Math.max(1, opts.page ?? 1);
  const where: Record<string, any> = {};
  if (opts.q) where.OR = e.search.map((f) => ({ [f]: { contains: opts.q } }));
  for (const [k, v] of Object.entries(opts.filters ?? {})) if (v && e.filters?.includes(k)) where[k] = v;
  const [rows, total] = await Promise.all([
    model(e).findMany({ where, orderBy: e.orderBy, skip: (page - 1) * pageSize, take: pageSize, ...(e.key === "games" ? { include: { setups: true } } : {}) }),
    model(e).count({ where }),
  ]);
  return { rows: rows.map((r: any) => fromDb(e, r)), total, page, pageSize };
}

export async function getEntityRow(key: string, id: string) {
  const e = getEntity(key);
  const row = await model(e).findUnique({ where: { id }, ...(e.key === "games" ? { include: { setups: true } } : {}) });
  if (!row) throw notFound(e.singular);
  return fromDb(e, row);
}

export async function createEntity(key: string, input: unknown, actorId: string) {
  const e = getEntity(key);
  const raw = buildSchema(e, false).parse(input) as Record<string, any>;
  const data = await toDb(e, raw);
  try {
    const row = await model(e).create({ data });
    await afterSave(e, row.id, raw);
    await audit(actorId, `${e.key}.create`, e.model, row.id, { title: row[e.titleField] });
    return fromDb(e, row);
  } catch (err: any) {
    if (err?.code === "P2002") throw badRequest(`A ${e.singular.toLowerCase()} with this ${err.meta?.target?.join?.(", ") ?? "value"} already exists`);
    throw err;
  }
}

export async function updateEntity(key: string, id: string, input: unknown, actorId: string) {
  const e = getEntity(key);
  const raw = buildSchema(e, true).parse(input) as Record<string, any>;
  const data = await toDb(e, raw, id);
  try {
    const row = await model(e).update({ where: { id }, data });
    await afterSave(e, id, raw);
    await audit(actorId, `${e.key}.update`, e.model, id, { fields: Object.keys(data) });
    return fromDb(e, row);
  } catch (err: any) {
    if (err?.code === "P2025") throw notFound(e.singular);
    if (err?.code === "P2002") throw badRequest(`Another ${e.singular.toLowerCase()} already uses this value`);
    throw err;
  }
}

export async function deleteEntity(key: string, id: string, actorId: string) {
  const e = getEntity(key);
  // Things with bookings/history are deactivated rather than deleted to keep records intact.
  if (e.softDelete) {
    const hasHistory = e.key === "facilities" ? await db.booking.count({ where: { resourceId: id } }) : e.key === "games" ? await db.booking.count({ where: { gameId: id } }) : 0;
    if (hasHistory) {
      await model(e).update({ where: { id }, data: { [e.softDelete]: false } });
      await audit(actorId, `${e.key}.deactivate`, e.model, id);
      return { deactivated: true };
    }
  }
  if (e.key === "setups" && (await db.booking.count({ where: { resourceId: id } }))) {
    await db.gamingSetup.update({ where: { id }, data: { status: "INACTIVE" } });
    await audit(actorId, "setups.deactivate", e.model, id);
    return { deactivated: true };
  }
  if (e.key === "coupons" && (await db.booking.count({ where: { couponId: id } }))) {
    await db.coupon.update({ where: { id }, data: { isActive: false } });
    return { deactivated: true };
  }
  try {
    await model(e).delete({ where: { id } });
  } catch (err: any) {
    if (err?.code === "P2003") throw badRequest(`This ${e.singular.toLowerCase()} is in use and cannot be deleted. Deactivate it instead.`);
    if (err?.code === "P2025") throw notFound(e.singular);
    throw err;
  }
  await audit(actorId, `${e.key}.delete`, e.model, id);
  return { deleted: true };
}

/** Options for relation fields. */
export async function relationOptions(rel: string): Promise<{ value: string; label: string; group?: string }[]> {
  switch (rel) {
    case "gameCategories":
      return (await db.gameCategory.findMany({ orderBy: { sortOrder: "asc" } })).map((c) => ({ value: c.id, label: c.name }));
    case "setups":
      return (await db.gamingSetup.findMany({ orderBy: { sortOrder: "asc" } })).map((s) => ({ value: s.id, label: s.name }));
    case "turfs":
      return (await db.facility.findMany({ where: { isBookable: true }, orderBy: { sortOrder: "asc" } })).map((s) => ({ value: s.id, label: s.name }));
    case "resources": {
      const [t, s] = await Promise.all([db.facility.findMany({ where: { isBookable: true } }), db.gamingSetup.findMany()]);
      return [...t.map((x) => ({ value: x.id, label: x.name, group: "TURF" })), ...s.map((x) => ({ value: x.id, label: x.name, group: "GAMING" }))];
    }
    case "notificationEvents":
      return Object.entries(NOTIFICATION_EVENTS).map(([value, label]) => ({ value, label: `${label} (${value})` }));
    default:
      return [];
  }
}
