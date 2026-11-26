import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { can, getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { AdminShell } from "@/components/admin/nav";
import { ADMIN_NAV } from "@/lib/admin-nav";
import type { PermissionKey } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  if (!user.isStaff) redirect("/account");
  const items = ADMIN_NAV.filter((i) => (Array.isArray(i.perm) ? i.perm : [i.perm]).some((p) => can(user, p as PermissionKey)));
  const [business, unread] = await Promise.all([getSetting("business.name"), db.inAppNotification.count({ where: { userId: user.id, readAt: null } })]);
  return (
    <AdminShell items={items} user={{ name: user.name, role: user.roleName }} business={business} unread={unread}>
      {children}
    </AdminShell>
  );
}
