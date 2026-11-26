"""Single source of truth for permission keys and default role grants (seeded into the DB)."""

PERMISSIONS = {
    "dashboard.view": ("Dashboard", "View dashboard"),
    "bookings.view": ("Bookings", "View bookings"),
    "bookings.create": ("Bookings", "Create bookings"),
    "bookings.edit": ("Bookings", "Edit / reschedule bookings"),
    "bookings.cancel": ("Bookings", "Cancel bookings"),
    "bookings.checkin": ("Bookings", "Check in / complete"),
    "gaming.view": ("Gaming", "View gaming bookings"),
    "gaming.manage_bookings": ("Gaming", "Manage gaming bookings"),
    "gaming.manage_catalog": ("Gaming", "Manage games, setups, equipment"),
    "facilities.manage": ("Facilities", "Manage turfs & facilities"),
    "pricing.manage": ("Facilities", "Manage pricing, sessions, schedules"),
    "customers.view": ("Customers", "View customers"),
    "customers.manage": ("Customers", "Edit customers"),
    "payments.view": ("Payments", "View payments"),
    "payments.record": ("Payments", "Record payments"),
    "payments.refund": ("Payments", "Process refunds"),
    "reports.view": ("Reports", "View operational reports"),
    "reports.financial": ("Reports", "View full financial reports"),
    "cctv.requests": ("CCTV", "Handle footage requests"),
    "cctv.devices": ("CCTV", "Manage NVR devices & credentials"),
    "sms.manage": ("Notifications", "Manage SMS & templates"),
    "notifications.send": ("Notifications", "Send notifications"),
    "integrations.manage": ("System", "Manage API integrations & credentials"),
    "content.manage": ("Content", "Manage gallery, FAQs, testimonials"),
    "events.manage": ("Content", "Manage events & registrations"),
    "coupons.manage": ("Content", "Manage coupons, offers & packages"),
    "staff.manage": ("System", "Manage staff & roles"),
    "settings.manage": ("System", "Manage settings"),
    "audit.view": ("System", "View audit logs"),
}
ALL = list(PERMISSIONS)

_OPS = [
    "dashboard.view", "bookings.view", "bookings.create", "bookings.edit", "bookings.cancel", "bookings.checkin",
    "gaming.view", "gaming.manage_bookings", "customers.view", "customers.manage", "payments.view", "payments.record",
    "reports.view", "notifications.send",
]

DEFAULT_ROLES = [
    ("super_admin", "Super Admin", "Full access to everything", ALL),
    ("admin", "Admin", "Runs the business; cannot manage super admins", ALL),
    ("manager", "Manager", "Day-to-day operations without system configuration or credentials", _OPS + ["cctv.requests", "content.manage", "events.manage"]),
    ("booking_staff", "Booking Staff", "Front desk bookings and check-in", ["dashboard.view", "bookings.view", "bookings.create", "bookings.edit", "bookings.checkin", "customers.view", "gaming.view"]),
    ("cashier", "Cashier", "Payments and receipts", ["dashboard.view", "bookings.view", "payments.view", "payments.record", "customers.view", "gaming.view"]),
    ("gaming_staff", "Gaming Zone Staff", "Runs the gaming zone floor", ["dashboard.view", "gaming.view", "gaming.manage_bookings", "customers.view", "payments.record", "payments.view"]),
    ("cctv_operator", "CCTV Operator", "Processes match footage requests", ["dashboard.view", "cctv.requests", "bookings.view"]),
    ("customer", "Customer", "Public customer account", []),
]
