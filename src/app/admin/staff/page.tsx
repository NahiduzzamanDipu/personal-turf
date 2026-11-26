import { pageGuard } from "@/server/admin/guard";
import { db } from "@/lib/db";
import { PageHeader, Badge, Card } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { RoleMatrixInner, StaffManager } from "@/components/admin/staff";
import { formatDateTime } from "@/lib/time";

export const metadata = { title: "Staff & Roles" };

export default async function StaffPage() {
  const user = await pageGuard("staff.manage");
  const [users, roles, perms, logins, sessions] = await Promise.all([
    db.user.findMany({ where: { role: { key: { not: "customer" } } }, orderBy: { createdAt: "asc" }, include: { role: true } }),
    db.role.findMany({ orderBy: { createdAt: "asc" }, include: { permissions: { include: { permission: true } } } }),
    db.permission.findMany({ orderBy: [{ group: "asc" }, { key: "asc" }] }),
    db.loginHistory.findMany({ where: { OR: [{ user: { role: { key: { not: "customer" } } } }, { userId: null }] }, orderBy: { createdAt: "desc" }, take: 60, include: { user: { select: { name: true } } } }),
    db.session.findMany({ where: { expiresAt: { gt: new Date() }, user: { role: { key: { not: "customer" } } } }, orderBy: { lastSeenAt: "desc" }, include: { user: { select: { name: true } } } }),
  ]);
  const isSuper = user.roleKey === "super_admin";
  const roleViews = roles.map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions.map((p) => p.permission.key) }));
  return (
    <div>
      <PageHeader title="Staff & Roles" subtitle="Accounts, role-based permissions, sign-in history and active sessions" />
      <Tabs
        tabs={[
          { key: "s", label: "Staff", content: <StaffManager isSuper={isSuper} meId={user.id} roles={roleViews} staff={users.map((u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, roleKey: u.role.key, roleName: u.role.name, isActive: u.isActive, lastLoginAt: u.lastLoginAt?.toISOString() ?? null }))} /> },
          { key: "r", label: "Roles & permissions", content: <RoleMatrixInner roles={roleViews} perms={perms} editableKeys={roleViews.filter((r) => isSuper || r.key !== "admin").map((r) => r.key)} /> },
          {
            key: "l",
            label: "Login history",
            content: (
              <Card className="divide-y divide-line/60">
                {logins.map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <div className="min-w-0"><p className="truncate">{l.user?.name ?? l.identifier}</p><p className="truncate text-xs text-muted">{formatDateTime(l.createdAt)} · {l.ip ?? "?"} · {l.userAgent?.slice(0, 60)}</p></div>
                    <Badge tone={l.success ? "green" : "red"}>{l.success ? "success" : l.reason ?? "failed"}</Badge>
                  </div>
                ))}
                {!logins.length && <p className="p-6 text-center text-sm text-muted">No sign-ins yet.</p>}
              </Card>
            ),
          },
          {
            key: "x",
            label: `Active sessions (${sessions.length})`,
            content: (
              <Card className="divide-y divide-line/60">
                {sessions.map((s) => <div key={s.id} className="p-3 text-sm"><p>{s.user.name}</p><p className="text-xs text-muted">Last seen {formatDateTime(s.lastSeenAt)} · {s.ip ?? "?"} · expires {formatDateTime(s.expiresAt)}</p></div>)}
                <p className="p-3 text-xs text-muted">Deactivating a user, changing their role or resetting their password ends all their sessions.</p>
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}
