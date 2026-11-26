import { notFound, redirect } from "next/navigation";
import { can, getCurrentUser, type CurrentUser } from "@/lib/auth";
import type { PermissionKey } from "@/lib/permissions";

/** Page-level guard for admin routes: redirects anonymous users, 404s on missing permission. */
export async function pageGuard(...perms: PermissionKey[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  if (!user.isStaff || (perms.length && !perms.some((p) => can(user, p)))) notFound();
  return user;
}
