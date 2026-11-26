import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { db } from "./db";
import { randomToken, sha256 } from "./crypto";
import { forbidden, unauthorized } from "./errors";
import type { PermissionKey } from "./permissions";

export const SESSION_COOKIE = "tz_session";
const SESSION_DAYS = 14;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export type CurrentUser = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  roleKey: string;
  roleName: string;
  permissions: Set<string>;
  customerId: string | null;
  isStaff: boolean;
};

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 12);
}

export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 8) return "Password must be at least 8 characters";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Password must contain letters and numbers";
  return null;
}

async function clientMeta() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null,
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
  };
}

export async function createSession(userId: string) {
  const token = randomToken(32);
  const meta = await clientMeta();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.session.create({ data: { tokenHash: sha256(token), userId, expiresAt, ...meta } });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(SESSION_COOKIE);
}

/** Login with lockout after repeated failures. Returns user id or an error message. */
export async function attemptLogin(identifier: string, password: string): Promise<{ userId: string } | { error: string }> {
  const meta = await clientMeta();
  const id = identifier.trim().toLowerCase();
  const user = await db.user.findFirst({ where: { OR: [{ email: id }, { phone: identifier.trim() }] } });
  const log = (success: boolean, reason?: string) =>
    db.loginHistory.create({ data: { userId: user?.id, identifier: id.slice(0, 120), success, reason, ...meta } });

  if (!user) {
    await bcrypt.compare(password, "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv"); // timing parity
    await log(false, "unknown_user");
    return { error: "Invalid credentials" };
  }
  if (!user.isActive) {
    await log(false, "inactive");
    return { error: "Account is disabled" };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await log(false, "locked");
    return { error: "Too many failed attempts. Try again later." };
  }
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    const failed = user.failedLogins + 1;
    await db.user.update({
      where: { id: user.id },
      data: {
        failedLogins: failed >= MAX_FAILED ? 0 : failed,
        lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    await log(false, "bad_password");
    return { error: "Invalid credentials" };
  }
  await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await log(true);
  return { userId: user.id };
}

export async function getUserFromToken(token: string | undefined): Promise<CurrentUser | null> {
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { include: { role: { include: { permissions: { include: { permission: true } } } }, customer: true } } },
  });
  if (!session || session.expiresAt < new Date() || !session.user.isActive) return null;
  if (Date.now() - session.lastSeenAt.getTime() > 5 * 60_000) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  const u = session.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    roleKey: u.role.key,
    roleName: u.role.name,
    permissions: new Set(u.role.permissions.map((p) => p.permission.key)),
    customerId: u.customer?.id ?? null,
    isStaff: u.role.key !== "customer",
  };
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const fromCookie = await getUserFromToken(jar.get(SESSION_COOKIE)?.value);
  if (fromCookie) return fromCookie;
  const auth = (await headers()).get("authorization");
  return auth?.startsWith("Bearer tzk_") ? getUserFromApiKey(auth.slice(7)) : null;
}

/**
 * Server-to-server API keys ("tzk_<prefix>_<secret>"). Scopes are permission keys.
 * Actions are attributed to the staff user who created the key.
 */
export async function getUserFromApiKey(raw: string): Promise<CurrentUser | null> {
  const m = raw.match(/^tzk_([a-z0-9]{8})_([\w-]{20,})$/);
  if (!m) return null;
  const key = await db.apiKey.findUnique({ where: { prefix: m[1] } });
  if (!key || key.revokedAt || key.keyHash !== sha256(raw) || !key.createdById) return null;
  const owner = await db.user.findUnique({ where: { id: key.createdById } });
  if (!owner?.isActive) return null;
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) await db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  return { id: owner.id, name: `API key: ${key.name}`, email: null, phone: null, roleKey: "api", roleName: "API key", permissions: new Set(key.scopes.split(",").filter(Boolean)), customerId: null, isStaff: true };
}

export function can(user: CurrentUser | null, perm: PermissionKey): boolean {
  if (!user) return false;
  if (user.roleKey === "super_admin") return true;
  return user.permissions.has(perm);
}

export async function requireUser(): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) throw unauthorized();
  return u;
}

export async function requireStaff(): Promise<CurrentUser> {
  const u = await requireUser();
  if (!u.isStaff) throw forbidden();
  return u;
}

export async function requirePermission(...perms: PermissionKey[]): Promise<CurrentUser> {
  const u = await requireStaff();
  if (!perms.some((p) => can(u, p))) throw forbidden();
  return u;
}
