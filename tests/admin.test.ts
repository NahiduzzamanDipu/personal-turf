import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createEntity, updateEntity, deleteEntity } from "@/server/admin/entities";
import { setRolePermissions, updateStaff } from "@/server/staff";
import type { CurrentUser } from "@/lib/auth";

let actor: CurrentUser;
let catId: string;

beforeAll(async () => {
  const role = await db.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
  const u = await db.user.upsert({ where: { email: "admin2@turf.test" }, create: { name: "Admin Two", email: "admin2@turf.test", passwordHash: "x", roleId: role.id }, update: {} });
  actor = { id: u.id, name: u.name, email: u.email, phone: null, roleKey: "admin", roleName: "Admin", permissions: new Set(["staff.manage", "gaming.manage_catalog"]), customerId: null, isStaff: true };
  catId = (await db.gameCategory.upsert({ where: { slug: "adm-cat" }, create: { slug: "adm-cat", name: "Cat" }, update: {} })).id;
});

describe("generic admin CRUD", () => {
  it("validates, normalises slugs and stores optional fields as null", async () => {
    const g = await createEntity("games", { name: "Rocket League", slug: "Rocket League!", categoryId: catId, platform: "PS5", minPlayers: 1, maxPlayers: 4 }, actor.id);
    expect(g.slug).toBe("rocket-league");
    expect(g.hourlyRate).toBeNull();
    const u = await updateEntity("games", g.id, { hourlyRate: "350" }, actor.id);
    expect(u.hourlyRate).toBe(350);
    await expect(createEntity("games", { name: "", slug: "x", categoryId: catId, platform: "PS5" }, actor.id)).rejects.toThrow();
    await expect(updateEntity("games", g.id, { minPlayers: 5, maxPlayers: 2 }, actor.id)).rejects.toThrow(/Min players/);
    expect(await deleteEntity("games", g.id, actor.id)).toEqual({ deleted: true });
  });
  it("rejects percentage coupons above 100", async () => {
    await expect(createEntity("coupons", { code: "big", type: "PERCENT", value: 150 }, actor.id)).rejects.toThrow(/100/);
  });
});

describe("staff & role guards", () => {
  it("prevents privilege escalation", async () => {
    const mgr = await db.role.upsert({ where: { key: "manager" }, create: { key: "manager", name: "Manager" }, update: {} });
    await expect(setRolePermissions(actor, mgr.id, ["settings.manage"])).rejects.toThrow(/only grant/);
    const sup = await db.role.upsert({ where: { key: "super_admin" }, create: { key: "super_admin", name: "Super" }, update: {} });
    await expect(setRolePermissions(actor, sup.id, [])).rejects.toThrow(/every permission/);
    await expect(updateStaff(actor, actor.id, { isActive: false })).rejects.toThrow(/own account/);
  });
});
