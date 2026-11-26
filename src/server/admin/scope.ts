import { can, type CurrentUser } from "@/lib/auth";

/** Which booking types this staff member may see. */
export function bookingTypesFor(user: CurrentUser): ("TURF" | "GAMING")[] {
  const t: ("TURF" | "GAMING")[] = [];
  if (can(user, "bookings.view")) t.push("TURF");
  if (can(user, "gaming.view") || can(user, "bookings.view")) t.push("GAMING");
  return t;
}
