import { db } from "@/lib/db";
import { hashPassword, validatePasswordStrength, type CurrentUser } from "@/lib/auth";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { normalizeBdPhone } from "@/lib/phone";
import { audit } from "@/lib/audit";
import { ALL_PERMISSIONS } from "@/lib/permissions";

/** Only a super admin may create, edit or grant the super_admin role. */
function guardRole(actor: CurrentUser, roleKey: string) {
  if (roleKey === "customer") throw badRequest("Use a staff role");
  if (roleKey === "super_admin" && actor.roleKey !== "super_admin") throw forbidden("Only a super admin can assign the Super Admin role");
}

export async function createStaff(actor: CurrentUser, input: { name: string; email: string; phone?: string; roleKey: string; password: string }) {
  guardRole(actor, input.roleKey);
  const pwErr = validatePasswordStrength(input.password);
  if (pwErr) throw badRequest(pwErr, { password: [pwErr] });
  const role = await db.role.findUnique({ where: { key: input.roleKey } });
  if (!role) throw badRequest("Unknown role");
  const email = input.email.toLowerCase();
  const phone = input.phone ? normalizeBdPhone(input.phone) : null;
  if (input.phone && !phone) throw badRequest("Invalid phone number");
  if (await db.user.findFirst({ where: { OR: [{ email }, ...(phone ? [{ phone }] : [])] } })) throw conflict("A user with this email or phone already exists");
  const u = await db.user.create({ data: { name: input.name, email, phone, roleId: role.id, passwordHash: await hashPassword(input.password) } });
  await audit(actor.id, "staff.create", "User", u.id, { email, role: input.roleKey });
  return u.id;
}

export async function updateStaff(actor: CurrentUser, id: string, input: { name?: string; roleKey?: string; isActive?: boolean; password?: string }) {
  const target = await db.user.findUnique({ where: { id }, include: { role: true } });
  if (!target || target.role.key === "customer") throw notFound("Staff member");
  if (target.role.key === "super_admin" && actor.roleKey !== "super_admin") throw forbidden("Only a super admin can edit a super admin");
  if (id === actor.id && (input.isActive === false || (input.roleKey && input.roleKey !== target.role.key))) throw badRequest("You cannot deactivate or change the role of your own account");
  let roleId: string | undefined;
  if (input.roleKey) {
    guardRole(actor, input.roleKey);
    roleId = (await db.role.findUniqueOrThrow({ where: { key: input.roleKey } })).id;
  }
  if (input.password) {
    const e = validatePasswordStrength(input.password);
    if (e) throw badRequest(e);
  }
  await db.user.update({ where: { id }, data: { name: input.name, roleId, isActive: input.isActive, ...(input.password ? { passwordHash: await hashPassword(input.password), failedLogins: 0, lockedUntil: null } : {}) } });
  // Revoke sessions when access is reduced or password changes.
  if (input.isActive === false || input.password || roleId) await db.session.deleteMany({ where: { userId: id } });
  await audit(actor.id, "staff.update", "User", id, { ...input, password: input.password ? "changed" : undefined });
}

export async function setRolePermissions(actor: CurrentUser, roleId: string, perms: string[]) {
  const role = await db.role.findUnique({ where: { id: roleId } });
  if (!role) throw notFound("Role");
  if (role.key === "super_admin") throw badRequest("Super Admin always has every permission");
  if (role.key === "customer") throw badRequest("Customers have no staff permissions");
  const valid = perms.filter((p) => (ALL_PERMISSIONS as string[]).includes(p));
  if (actor.roleKey !== "super_admin" && valid.some((p) => !actor.permissions.has(p))) throw forbidden("You can only grant permissions you hold yourself");
  const all = await db.permission.findMany({ where: { key: { in: valid } } });
  await db.$transaction([db.rolePermission.deleteMany({ where: { roleId } }), ...all.map((p) => db.rolePermission.create({ data: { roleId, permissionId: p.id } }))]);
  await audit(actor.id, "role.permissions", "Role", roleId, { role: role.key, permissions: valid });
}
