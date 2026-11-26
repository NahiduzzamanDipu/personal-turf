NAV = [
    ("/panel/", "Dashboard", "layout", ["dashboard.view"]),
    ("/panel/bookings/", "Bookings", "list", ["bookings.view", "gaming.view"]),
    ("/panel/calendar/", "Booking Calendar", "calendar", ["bookings.view", "gaming.view"]),
    ("/panel/c/facilities/", "Turfs & Facilities", "building", ["facilities.manage"]),
    ("/panel/gaming/", "Gaming Zone", "gamepad", ["gaming.view"]),
    ("/panel/c/games/", "Games", "cpu", ["gaming.manage_catalog"]),
    ("/panel/c/setups/", "Gaming Setups", "monitor", ["gaming.manage_catalog"]),
    ("/panel/customers/", "Customers", "users", ["customers.view"]),
    ("/panel/payments/", "Payments", "wallet", ["payments.view"]),
    ("/panel/cctv/", "CCTV & Footage", "camera", ["cctv.requests", "cctv.devices"]),
    ("/panel/sms/", "SMS Management", "message", ["sms.manage"]),
    ("/panel/integrations/", "API & Integrations", "plug", ["integrations.manage"]),
    ("/panel/c/price-rules/", "Pricing & Packages", "card", ["pricing.manage", "coupons.manage"]),
    ("/panel/c/coupons/", "Offers & Coupons", "tag", ["coupons.manage"]),
    ("/panel/c/events/", "Events & Tournaments", "trophy", ["events.manage"]),
    ("/panel/c/gallery/", "Gallery & Content", "image", ["content.manage"]),
    ("/panel/reports/", "Reports", "chart", ["reports.view"]),
    ("/panel/staff/", "Staff & Roles", "shield", ["staff.manage"]),
    ("/panel/notifications/", "Notifications", "bell", ["notifications.send", "sms.manage"]),
    ("/panel/settings/", "Settings", "settings", ["settings.manage"]),
    ("/panel/audit/", "Audit Logs", "scroll", ["audit.view"]),
]

# Sub-sections shown as tabs on CRUD pages that belong together.
GROUPS = {
    "facilities": [("facilities", "Turfs & facilities"), ("maintenance", "Maintenance windows")],
    "maintenance": [("facilities", "Turfs & facilities"), ("maintenance", "Maintenance windows")],
    "games": [("games", "Games"), ("game-categories", "Categories")],
    "game-categories": [("games", "Games"), ("game-categories", "Categories")],
    "setups": [("setups", "Setups"), ("equipment", "Equipment"), ("maintenance", "Maintenance")],
    "equipment": [("setups", "Setups"), ("equipment", "Equipment"), ("maintenance", "Maintenance")],
    "price-rules": [("price-rules", "Price rules"), ("sessions", "Session sections"), ("special-dates", "Holidays & blackouts"), ("packages", "Packages")],
    "sessions": [("price-rules", "Price rules"), ("sessions", "Session sections"), ("special-dates", "Holidays & blackouts"), ("packages", "Packages")],
    "special-dates": [("price-rules", "Price rules"), ("sessions", "Session sections"), ("special-dates", "Holidays & blackouts"), ("packages", "Packages")],
    "packages": [("price-rules", "Price rules"), ("sessions", "Session sections"), ("special-dates", "Holidays & blackouts"), ("packages", "Packages")],
    "coupons": [("coupons", "Coupons"), ("offers", "Offers on site")],
    "offers": [("coupons", "Coupons"), ("offers", "Offers on site")],
    "events": [("events", "Events")],
    "gallery": [("gallery", "Gallery"), ("faqs", "FAQs"), ("reviews", "Testimonials")],
    "faqs": [("gallery", "Gallery"), ("faqs", "FAQs"), ("reviews", "Testimonials")],
    "reviews": [("gallery", "Gallery"), ("faqs", "FAQs"), ("reviews", "Testimonials")],
    "templates": [("templates", "Templates")],
    "webhooks": [("webhooks", "Webhooks")],
}


def nav_for(user):
    return [(h, l, i) for h, l, i, perms in NAV if user.can(*perms)]
