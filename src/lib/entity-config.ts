// Serializable admin CRUD definitions shared by the server (validation + persistence)
// and the client (forms + lists). No functions here — server hooks live in src/server/admin/entities.ts.
import type { PermissionKey } from "./permissions";

export type FieldType = "text" | "textarea" | "number" | "money" | "boolean" | "select" | "minutes" | "datetime" | "date" | "images" | "image" | "csv" | "days" | "relation" | "relationMulti" | "color";

export type FieldDef = {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  relation?: string; // entity key for relation options
  hint?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  default?: unknown;
  col?: 1 | 2; // form column span
  hideInForm?: boolean;
};

export type EntityDef = {
  key: string;
  model: string;
  label: string;
  singular: string;
  permission: PermissionKey;
  fields: FieldDef[];
  columns: string[];
  search: string[];
  titleField: string;
  subtitleField?: string;
  orderBy: Record<string, "asc" | "desc">[];
  filters?: string[];
  softDelete?: string; // field to set false instead of deleting
};

const yesNo = (k: string, label: string, def = true): FieldDef => ({ key: k, label, type: "boolean", default: def });
const opt = (...v: string[]) => v.map((x) => ({ value: x, label: x.length <= 4 ? x : x.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) }));

export const ENTITIES: Record<string, EntityDef> = {
  facilities: {
    key: "facilities", model: "facility", label: "Turfs & Facilities", singular: "Facility", permission: "facilities.manage",
    titleField: "name", subtitleField: "kind", search: ["name", "slug"], columns: ["name", "kind", "hourlyPrice", "isBookable", "isActive"], orderBy: [{ sortOrder: "asc" }], filters: ["kind"], softDelete: "isActive",
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "URL slug", type: "text", required: true, hint: "Lowercase letters, numbers and dashes" },
      { key: "kind", label: "Type", type: "select", required: true, options: opt("TURF", "COURT", "GAMING_ZONE", "AMENITY"), default: "TURF" },
      yesNo("isBookable", "Bookable online", false),
      { key: "description", label: "Description", type: "textarea", col: 2 },
      { key: "sportTypes", label: "Sports", type: "csv", placeholder: "Football, Cricket" },
      { key: "dimensions", label: "Dimensions", type: "text", placeholder: "180 ft × 90 ft" },
      { key: "surface", label: "Surface", type: "text" },
      { key: "capacity", label: "Max players", type: "number", min: 0 },
      yesNo("indoor", "Indoor", false),
      { key: "icon", label: "Icon (amenities)", type: "select", options: opt("gamepad", "sofa", "car", "shower", "lock", "cross") },
      { key: "images", label: "Images", type: "images", col: 2 },
      { key: "hourlyPrice", label: "Base price / hour", type: "money", required: true, default: 0 },
      { key: "depositPercent", label: "Advance %", type: "number", min: 0, max: 100, default: 30 },
      { key: "openMinute", label: "Opens", type: "minutes", default: 360 },
      { key: "closeMinute", label: "Closes", type: "minutes", default: 1440, hint: "Earlier than opening = runs past midnight" },
      { key: "slotMinutes", label: "Slot length (min)", type: "select", options: ["30", "45", "60", "90", "120"].map((v) => ({ value: v, label: `${v} min` })), default: 60 },
      { key: "bufferMinutes", label: "Buffer between slots (min)", type: "number", min: 0, max: 120, default: 0 },
      { key: "minSlots", label: "Min slots per booking", type: "number", min: 1, default: 1 },
      { key: "maxSlots", label: "Max slots per booking", type: "number", min: 1, default: 4 },
      { key: "advanceDays", label: "Book up to (days ahead)", type: "number", min: 0, max: 365, default: 30 },
      { key: "cancelHoursBefore", label: "Cancellation deadline (hours before)", type: "number", min: 0, default: 12 },
      { key: "sortOrder", label: "Sort order", type: "number", default: 0 },
      yesNo("isActive", "Active"),
    ],
  },
  sessions: {
    key: "sessions", model: "sessionCategory", label: "Session sections", singular: "Session", permission: "pricing.manage",
    titleField: "name", search: ["name"], columns: ["name", "startMinute", "endMinute", "isActive"], orderBy: [{ sortOrder: "asc" }],
    fields: [
      { key: "key", label: "Key", type: "text", required: true, hint: "e.g. morning" },
      { key: "name", label: "Name", type: "text", required: true },
      { key: "nameBn", label: "Name (বাংলা)", type: "text" },
      { key: "startMinute", label: "Starts", type: "minutes", required: true },
      { key: "endMinute", label: "Ends", type: "minutes", required: true, hint: "May be earlier than start (wraps past midnight)" },
      { key: "sortOrder", label: "Order", type: "number", default: 0 },
      yesNo("isActive", "Active"),
    ],
  },
  priceRules: {
    key: "priceRules", model: "priceRule", label: "Pricing rules", singular: "Price rule", permission: "pricing.manage",
    titleField: "name", subtitleField: "label", search: ["name"], columns: ["name", "label", "resourceType", "pricePerHour", "priority", "isActive"], orderBy: [{ resourceType: "asc" }, { priority: "desc" }], filters: ["resourceType", "label"],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "label", label: "Type", type: "select", options: opt("STANDARD", "PEAK", "OFF_PEAK", "WEEKEND", "HOLIDAY", "SPECIAL"), default: "PEAK" },
      { key: "resourceType", label: "Applies to", type: "select", options: opt("TURF", "GAMING"), default: "TURF", required: true },
      { key: "resourceId", label: "Specific turf / setup (blank = all)", type: "relation", relation: "resources" },
      { key: "daysOfWeek", label: "Days", type: "days", default: "0,1,2,3,4,5,6" },
      { key: "startMinute", label: "From", type: "minutes", default: 0 },
      { key: "endMinute", label: "To", type: "minutes", default: 1440 },
      { key: "dateFrom", label: "Valid from (optional)", type: "datetime" },
      { key: "dateTo", label: "Valid to (optional)", type: "datetime" },
      { key: "pricePerHour", label: "Price / hour", type: "money", required: true },
      { key: "priority", label: "Priority", type: "number", default: 10, hint: "Higher wins when rules overlap" },
      yesNo("isActive", "Active"),
    ],
  },
  specialDates: {
    key: "specialDates", model: "specialDate", label: "Holidays & blackout dates", singular: "Special date", permission: "pricing.manage",
    titleField: "name", subtitleField: "date", search: ["name", "date"], columns: ["date", "name", "type", "priceMultiplierPct"], orderBy: [{ date: "asc" }],
    fields: [
      { key: "date", label: "Date", type: "date", required: true },
      { key: "name", label: "Name", type: "text", required: true },
      { key: "type", label: "Type", type: "select", options: opt("HOLIDAY", "BLACKOUT", "EVENT"), default: "HOLIDAY" },
      { key: "resourceType", label: "Applies to (blank = all)", type: "select", options: opt("TURF", "GAMING") },
      { key: "resourceId", label: "Specific resource (optional)", type: "relation", relation: "resources" },
      { key: "priceMultiplierPct", label: "Price multiplier %", type: "number", min: 0, max: 500, hint: "e.g. 120 = +20%. Ignored for blackout." },
    ],
  },
  maintenance: {
    key: "maintenance", model: "maintenanceWindow", label: "Maintenance windows", singular: "Maintenance window", permission: "facilities.manage",
    titleField: "reason", search: ["reason"], columns: ["resourceType", "startsAt", "endsAt", "reason"], orderBy: [{ startsAt: "desc" }],
    fields: [
      { key: "resourceType", label: "Type", type: "select", options: opt("TURF", "GAMING"), required: true, default: "TURF" },
      { key: "resourceId", label: "Turf / setup", type: "relation", relation: "resources", required: true },
      { key: "startsAt", label: "Starts", type: "datetime", required: true },
      { key: "endsAt", label: "Ends", type: "datetime", required: true },
      { key: "reason", label: "Reason", type: "text" },
    ],
  },
  gameCategories: {
    key: "gameCategories", model: "gameCategory", label: "Game categories", singular: "Category", permission: "gaming.manage_catalog",
    titleField: "name", search: ["name"], columns: ["name", "slug", "isActive"], orderBy: [{ sortOrder: "asc" }],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text", required: true },
      { key: "sortOrder", label: "Order", type: "number", default: 0 },
      yesNo("isActive", "Active"),
    ],
  },
  games: {
    key: "games", model: "game", label: "Games", singular: "Game", permission: "gaming.manage_catalog",
    titleField: "name", subtitleField: "platform", search: ["name", "platform"], columns: ["name", "categoryId", "platform", "hourlyRate", "isActive"], orderBy: [{ name: "asc" }], filters: ["categoryId"], softDelete: "isActive",
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text", required: true },
      { key: "categoryId", label: "Category", type: "relation", relation: "gameCategories", required: true },
      { key: "platform", label: "Platform", type: "text", required: true, placeholder: "PS5, PC, VR…" },
      { key: "description", label: "Description", type: "textarea", col: 2 },
      { key: "coverUrl", label: "Cover image", type: "image", col: 2 },
      { key: "gallery", label: "Gallery", type: "images", col: 2 },
      { key: "minPlayers", label: "Min players", type: "number", min: 1, default: 1 },
      { key: "maxPlayers", label: "Max players", type: "number", min: 1, default: 2 },
      { key: "hourlyRate", label: "Hourly rate override", type: "money", hint: "Blank = use the setup's rate" },
      { key: "sessionMinutes", label: "Default session (min)", type: "number", default: 60 },
      { key: "packagePrice", label: "Package price", type: "money" },
      { key: "requirements", label: "Requirements", type: "textarea" },
      { key: "ageRating", label: "Age recommendation", type: "text", placeholder: "13+" },
      { key: "setupIds", label: "Available on setups", type: "relationMulti", relation: "setups", col: 2 },
      yesNo("isActive", "Active"),
    ],
  },
  setups: {
    key: "setups", model: "gamingSetup", label: "Gaming setups", singular: "Setup", permission: "gaming.manage_catalog",
    titleField: "name", subtitleField: "platformType", search: ["name"], columns: ["name", "platformType", "hourlyPrice", "status"], orderBy: [{ sortOrder: "asc" }], filters: ["status", "platformType"],
    fields: [
      { key: "name", label: "Name", type: "text", required: true, placeholder: "PS5 Setup 01" },
      { key: "slug", label: "Slug", type: "text", required: true },
      { key: "platformType", label: "Platform", type: "select", options: opt("PS5", "PS4", "XBOX", "PC", "RACING_SIM", "VR", "OTHER"), required: true, default: "PS5" },
      { key: "status", label: "Status", type: "select", options: opt("ACTIVE", "MAINTENANCE", "INACTIVE"), default: "ACTIVE" },
      { key: "display", label: "Monitor / TV", type: "text" },
      { key: "controllers", label: "Controllers", type: "number", min: 0, default: 2 },
      { key: "accessories", label: "Accessories", type: "text", col: 2 },
      { key: "equipmentDetails", label: "Equipment details", type: "textarea", col: 2 },
      { key: "images", label: "Images", type: "images", col: 2 },
      { key: "hourlyPrice", label: "Price / hour", type: "money", required: true },
      { key: "depositPercent", label: "Advance %", type: "number", min: 0, max: 100, default: 0 },
      { key: "openMinute", label: "Opens", type: "minutes", default: 600 },
      { key: "closeMinute", label: "Closes", type: "minutes", default: 1440 },
      { key: "slotMinutes", label: "Slot length (min)", type: "select", options: ["15", "30", "60"].map((v) => ({ value: v, label: `${v} min` })), default: 30 },
      { key: "minSlots", label: "Min slots", type: "number", min: 1, default: 2 },
      { key: "maxSlots", label: "Max slots", type: "number", min: 1, default: 8 },
      { key: "advanceDays", label: "Book up to (days ahead)", type: "number", default: 14 },
      { key: "cancelHoursBefore", label: "Cancellation deadline (hours)", type: "number", default: 2 },
      { key: "sortOrder", label: "Sort order", type: "number", default: 0 },
    ],
  },
  equipment: {
    key: "equipment", model: "gamingEquipment", label: "Gaming equipment", singular: "Equipment", permission: "gaming.manage_catalog",
    titleField: "name", subtitleField: "type", search: ["name", "serial"], columns: ["name", "type", "setupId", "condition"], orderBy: [{ name: "asc" }], filters: ["condition", "setupId"],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "type", label: "Type", type: "select", options: opt("CONTROLLER", "HEADSET", "WHEEL", "PEDALS", "MONITOR", "CONSOLE", "PC", "VR_HEADSET", "OTHER"), default: "CONTROLLER" },
      { key: "serial", label: "Serial no.", type: "text" },
      { key: "setupId", label: "Assigned setup", type: "relation", relation: "setups" },
      { key: "condition", label: "Condition", type: "select", options: opt("GOOD", "WORN", "BROKEN"), default: "GOOD" },
      { key: "notes", label: "Notes", type: "textarea", col: 2 },
    ],
  },
  coupons: {
    key: "coupons", model: "coupon", label: "Coupons", singular: "Coupon", permission: "coupons.manage",
    titleField: "code", subtitleField: "description", search: ["code", "description"], columns: ["code", "type", "value", "usedCount", "validTo", "isActive"], orderBy: [{ createdAt: "desc" }],
    fields: [
      { key: "code", label: "Code", type: "text", required: true, hint: "Customers type this at checkout" },
      { key: "description", label: "Description", type: "text" },
      { key: "type", label: "Discount type", type: "select", options: [{ value: "PERCENT", label: "Percentage" }, { value: "FIXED", label: "Fixed amount" }], default: "PERCENT" },
      { key: "value", label: "Value (% or ৳)", type: "number", required: true, min: 1 },
      { key: "maxDiscount", label: "Max discount ৳", type: "money" },
      { key: "minAmount", label: "Minimum booking ৳", type: "money", default: 0 },
      { key: "appliesTo", label: "Applies to", type: "select", options: opt("ALL", "TURF", "GAMING"), default: "ALL" },
      { key: "resourceIds", label: "Only these turfs/setups", type: "relationMulti", relation: "resources", col: 2 },
      { key: "customerTag", label: "Customer group tag", type: "text", placeholder: "VIP" },
      { key: "validFrom", label: "Valid from", type: "datetime" },
      { key: "validTo", label: "Valid to", type: "datetime" },
      { key: "usageLimit", label: "Total usage limit", type: "number", min: 1 },
      { key: "perCustomerLimit", label: "Per-customer limit", type: "number", min: 1 },
      yesNo("isActive", "Active"),
    ],
  },
  packages: {
    key: "packages", model: "package", label: "Packages", singular: "Package", permission: "coupons.manage",
    titleField: "name", subtitleField: "type", search: ["name"], columns: ["name", "type", "hours", "price", "isActive"], orderBy: [{ sortOrder: "asc" }],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "type", label: "Type", type: "select", options: opt("TURF", "GAMING", "BUNDLE"), default: "TURF" },
      { key: "description", label: "Description", type: "textarea", col: 2 },
      { key: "hours", label: "Hours", type: "number", required: true, min: 1 },
      { key: "price", label: "Price", type: "money", required: true },
      { key: "validityDays", label: "Validity (days)", type: "number", default: 30 },
      { key: "sortOrder", label: "Order", type: "number", default: 0 },
      yesNo("isActive", "Active"),
    ],
  },
  offers: {
    key: "offers", model: "offer", label: "Offers", singular: "Offer", permission: "coupons.manage",
    titleField: "title", subtitleField: "badge", search: ["title"], columns: ["title", "badge", "couponCode", "endsAt", "isActive"], orderBy: [{ createdAt: "desc" }],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "description", label: "Description", type: "textarea", col: 2 },
      { key: "badge", label: "Badge", type: "text" },
      { key: "couponCode", label: "Coupon code shown", type: "text" },
      { key: "startsAt", label: "Starts", type: "datetime" },
      { key: "endsAt", label: "Ends", type: "datetime" },
      yesNo("isActive", "Active"),
    ],
  },
  events: {
    key: "events", model: "event", label: "Events & tournaments", singular: "Event", permission: "events.manage",
    titleField: "title", subtitleField: "type", search: ["title"], columns: ["title", "type", "startsAt", "fee", "status"], orderBy: [{ startsAt: "desc" }], filters: ["status", "type"],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text", required: true },
      { key: "type", label: "Type", type: "select", options: opt("FOOTBALL_TOURNAMENT", "GAMING_TOURNAMENT", "SPECIAL", "PRIVATE", "PROMOTIONAL", "COMMUNITY"), default: "FOOTBALL_TOURNAMENT" },
      { key: "status", label: "Status", type: "select", options: opt("DRAFT", "OPEN", "CLOSED", "ONGOING", "COMPLETED", "CANCELLED"), default: "DRAFT" },
      { key: "description", label: "Description", type: "textarea", col: 2 },
      { key: "coverUrl", label: "Cover image", type: "image", col: 2 },
      { key: "startsAt", label: "Starts", type: "datetime", required: true },
      { key: "endsAt", label: "Ends", type: "datetime", required: true },
      { key: "registrationDeadline", label: "Registration deadline", type: "datetime" },
      { key: "fee", label: "Registration fee", type: "money", default: 0 },
      { key: "participantLimit", label: "Participant / team limit", type: "number" },
      yesNo("teamBased", "Team registration", false),
      { key: "teamSize", label: "Team size", type: "number" },
      yesNo("registrationOpen", "Registration open"),
      { key: "rules", label: "Rules", type: "textarea", col: 2 },
      { key: "prizes", label: "Prizes", type: "textarea", col: 2 },
    ],
  },
  gallery: {
    key: "gallery", model: "galleryItem", label: "Gallery", singular: "Media", permission: "content.manage",
    titleField: "title", subtitleField: "category", search: ["title"], columns: ["title", "category", "mediaType", "isActive"], orderBy: [{ sortOrder: "asc" }], filters: ["category"],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "category", label: "Category", type: "select", options: opt("TURF", "GAMING", "EVENTS", "FACILITY"), default: "TURF" },
      { key: "mediaType", label: "Type", type: "select", options: opt("IMAGE", "VIDEO"), default: "IMAGE" },
      { key: "url", label: "File", type: "image", required: true, col: 2, hint: "Upload an image or MP4/WebM video" },
      { key: "thumbUrl", label: "Thumbnail (videos)", type: "image", col: 2 },
      { key: "alt", label: "Alt text", type: "text", col: 2, hint: "Describe the image for screen readers and SEO" },
      { key: "sortOrder", label: "Order", type: "number", default: 0 },
      yesNo("isActive", "Visible"),
    ],
  },
  faqs: {
    key: "faqs", model: "faq", label: "FAQs", singular: "FAQ", permission: "content.manage",
    titleField: "question", subtitleField: "scope", search: ["question"], columns: ["question", "scope", "isActive"], orderBy: [{ sortOrder: "asc" }],
    fields: [
      { key: "question", label: "Question", type: "text", required: true, col: 2 },
      { key: "answer", label: "Answer", type: "textarea", required: true, col: 2 },
      { key: "scope", label: "Shown on", type: "select", options: opt("GENERAL", "BOOKING", "GAMING"), default: "GENERAL" },
      { key: "sortOrder", label: "Order", type: "number", default: 0 },
      yesNo("isActive", "Visible"),
    ],
  },
  reviews: {
    key: "reviews", model: "review", label: "Testimonials", singular: "Testimonial", permission: "content.manage",
    titleField: "name", subtitleField: "text", search: ["name", "text"], columns: ["name", "rating", "isPublished"], orderBy: [{ createdAt: "desc" }],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "rating", label: "Rating (1–5)", type: "number", min: 1, max: 5, default: 5 },
      { key: "text", label: "Review", type: "textarea", required: true, col: 2 },
      yesNo("isPublished", "Published", false),
    ],
  },
  templates: {
    key: "templates", model: "notificationTemplate", label: "Notification templates", singular: "Template", permission: "sms.manage",
    titleField: "event", subtitleField: "channel", search: ["event", "body"], columns: ["event", "channel", "language", "isEnabled"], orderBy: [{ event: "asc" }], filters: ["channel"],
    fields: [
      { key: "event", label: "Event", type: "relation", relation: "notificationEvents", required: true },
      { key: "channel", label: "Channel", type: "select", options: opt("SMS", "EMAIL", "IN_APP"), default: "SMS" },
      { key: "language", label: "Language", type: "select", options: [{ value: "en", label: "English" }, { value: "bn", label: "বাংলা" }], default: "en" },
      { key: "subject", label: "Subject / title (email & in-app)", type: "text", col: 2 },
      { key: "body", label: "Message", type: "textarea", required: true, col: 2, hint: "Variables: {{customer_name}} {{booking_id}} {{turf_name}} {{gaming_setup}} {{game_name}} {{date}} {{start_time}} {{end_time}} {{duration}} {{price}} {{paid_amount}} {{due_amount}} {{venue_address}} {{booking_status}} {{contact_number}} {{link}}" },
      yesNo("isEnabled", "Enabled"),
    ],
  },
  webhooks: {
    key: "webhooks", model: "webhook", label: "Webhooks", singular: "Webhook", permission: "integrations.manage",
    titleField: "name", subtitleField: "url", search: ["name", "url"], columns: ["name", "url", "events", "lastStatus", "isActive"], orderBy: [{ createdAt: "desc" }],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "url", label: "Endpoint URL (https)", type: "text", required: true, col: 2 },
      { key: "events", label: "Events", type: "csv", required: true, placeholder: "booking.created, booking.status_changed, payment.recorded, footage.ready or *", col: 2 },
      { key: "secret", label: "Signing secret", type: "text", required: true, hint: "Used to compute X-Signature (HMAC-SHA256, base64url)", col: 2 },
      yesNo("isActive", "Active"),
    ],
  },
};
