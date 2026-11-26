// Single source of truth for permission keys and default role grants.
// Roles/grants are stored in the DB (seeded from here) so admins can adjust them.

export const PERMISSIONS = {
  "dashboard.view": ["Dashboard", "View dashboard"],
  "bookings.view": ["Bookings", "View bookings"],
  "bookings.create": ["Bookings", "Create bookings"],
  "bookings.edit": ["Bookings", "Edit / reschedule bookings"],
  "bookings.cancel": ["Bookings", "Cancel bookings"],
  "bookings.checkin": ["Bookings", "Check in / complete"],
  "gaming.view": ["Gaming", "View gaming bookings"],
  "gaming.manage_bookings": ["Gaming", "Manage gaming bookings"],
  "gaming.manage_catalog": ["Gaming", "Manage games, setups, equipment"],
  "facilities.manage": ["Facilities", "Manage turfs & facilities"],
  "pricing.manage": ["Facilities", "Manage pricing, sessions, schedules"],
  "customers.view": ["Customers", "View customers"],
  "customers.manage": ["Customers", "Edit customers"],
  "payments.view": ["Payments", "View payments"],
  "payments.record": ["Payments", "Record payments"],
  "payments.refund": ["Payments", "Process refunds"],
  "reports.view": ["Reports", "View operational reports"],
  "reports.financial": ["Reports", "View full financial reports"],
  "cctv.requests": ["CCTV", "Handle footage requests"],
  "cctv.devices": ["CCTV", "Manage NVR devices & credentials"],
  "sms.manage": ["Notifications", "Manage SMS & templates"],
  "notifications.send": ["Notifications", "Send notifications"],
  "integrations.manage": ["System", "Manage API integrations & credentials"],
  "content.manage": ["Content", "Manage gallery, events, offers, FAQs"],
  "events.manage": ["Content", "Manage events & registrations"],
  "coupons.manage": ["Content", "Manage coupons & packages"],
  "staff.manage": ["System", "Manage staff & roles"],
  "settings.manage": ["System", "Manage settings"],
  "audit.view": ["System", "View audit logs"],
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

const ops: PermissionKey[] = [
  "dashboard.view", "bookings.view", "bookings.create", "bookings.edit", "bookings.cancel", "bookings.checkin",
  "gaming.view", "gaming.manage_bookings", "customers.view", "customers.manage", "payments.view", "payments.record",
  "reports.view", "notifications.send",
];

export const DEFAULT_ROLES: { key: string; name: string; description: string; permissions: PermissionKey[] }[] = [
  { key: "super_admin", name: "Super Admin", description: "Full access to everything", permissions: ALL_PERMISSIONS },
  {
    key: "admin",
    name: "Admin",
    description: "Runs the business; cannot manage super admins",
    permissions: ALL_PERMISSIONS,
  },
  {
    key: "manager",
    name: "Manager",
    description: "Day-to-day operations without system configuration or credentials",
    permissions: [...ops, "cctv.requests", "content.manage", "events.manage"],
  },
  {
    key: "booking_staff",
    name: "Booking Staff",
    description: "Front desk bookings and check-in",
    permissions: ["dashboard.view", "bookings.view", "bookings.create", "bookings.edit", "bookings.checkin", "customers.view", "gaming.view"],
  },
  {
    key: "cashier",
    name: "Cashier",
    description: "Payments and receipts",
    permissions: ["dashboard.view", "bookings.view", "payments.view", "payments.record", "customers.view", "gaming.view"],
  },
  {
    key: "gaming_staff",
    name: "Gaming Zone Staff",
    description: "Runs the gaming zone floor",
    permissions: ["dashboard.view", "gaming.view", "gaming.manage_bookings", "customers.view", "payments.record", "payments.view"],
  },
  {
    key: "cctv_operator",
    name: "CCTV Operator",
    description: "Processes match footage requests",
    permissions: ["dashboard.view", "cctv.requests", "bookings.view"],
  },
  { key: "customer", name: "Customer", description: "Public customer account", permissions: [] },
];

export const STAFF_ROLE_KEYS = DEFAULT_ROLES.filter((r) => r.key !== "customer").map((r) => r.key);
