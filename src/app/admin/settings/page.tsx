import Link from "next/link";
import { pageGuard } from "@/server/admin/guard";
import { SETTING_DEFAULTS, getSettings, type SettingKey } from "@/lib/settings";
import { Card, PageHeader } from "@/components/ui";
import { Tabs } from "@/components/admin/tabs";
import { SettingsSection, type SettingField } from "@/components/admin/settings-form";

export const metadata = { title: "Settings" };

const SECTIONS: { key: string; label: string; fields: SettingField[] }[] = [
  {
    key: "business",
    label: "Business",
    fields: [
      { key: "business.name", label: "Business name", type: "text" },
      { key: "business.tagline", label: "Tagline", type: "text" },
      { key: "business.address", label: "Address", type: "textarea" },
      { key: "business.phone", label: "Phone", type: "text" },
      { key: "business.whatsapp", label: "WhatsApp", type: "text" },
      { key: "business.email", label: "Email", type: "text" },
      { key: "business.website", label: "Website", type: "text" },
      { key: "business.hours", label: "Business hours (display)", type: "text" },
      { key: "business.lat", label: "Latitude", type: "number", hint: "Used for the map and directions" },
      { key: "business.lng", label: "Longitude", type: "number" },
      { key: "business.social", label: "Social links (JSON)", type: "json", hint: '{"facebook": "https://…", "instagram": "…"}' },
      { key: "business.defaultLanguage", label: "Default language (en / bn)", type: "text" },
    ],
  },
  {
    key: "booking",
    label: "Booking",
    fields: [
      { key: "booking.holdMinutes", label: "Checkout slot hold (minutes)", type: "number" },
      { key: "booking.requireAccount", label: "Require customer account to book", type: "boolean" },
      { key: "booking.autoConfirmCash", label: "Auto-confirm cash bookings with no advance", type: "boolean" },
      { key: "booking.reminderHoursBefore", label: "Reminder SMS (hours before)", type: "number" },
      { key: "booking.refundPolicy", label: "Refund / cancellation policy", type: "textarea" },
    ],
  },
  {
    key: "payments",
    label: "Payments",
    fields: [
      { key: "booking.allowedMethods", label: "Methods customers can choose online", type: "methods" },
      { key: "payments.manualInstructions", label: "Payment instructions per method (JSON)", type: "json", hint: "Shown at checkout for bKash/Nagad/Rocket/Bank" },
    ],
  },
  {
    key: "notifications",
    label: "Notifications",
    fields: [
      { key: "sms.enabled", label: "SMS notifications enabled", type: "boolean" },
      { key: "sms.senderLabel", label: "Sender label (display)", type: "text" },
      { key: "notifications.adminPhones", label: "Admin alert phones", type: "list", hint: "Comma separated, e.g. 01711000000, 01811000000" },
    ],
  },
  {
    key: "cctv",
    label: "CCTV",
    fields: [
      { key: "cctv.requireApproval", label: "Require staff approval for footage", type: "boolean" },
      { key: "cctv.bufferBeforeMinutes", label: "Buffer before match (min)", type: "number" },
      { key: "cctv.bufferAfterMinutes", label: "Buffer after match (min)", type: "number" },
      { key: "cctv.linkTtlHours", label: "Footage available for (hours)", type: "number" },
      { key: "cctv.retentionDays", label: "NVR retention (days)", type: "number", hint: "Requests older than this are refused" },
      { key: "cctv.maxRequestAgeDays", label: "Customers can request up to (days after match)", type: "number" },
    ],
  },
];

export default async function SettingsPage() {
  await pageGuard("settings.manage");
  const values = await getSettings(Object.keys(SETTING_DEFAULTS) as SettingKey[]);
  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" subtitle="Currency BDT (৳) · Timezone Asia/Dhaka · Dates DD MMM YYYY · 12-hour time" />
      <Tabs
        tabs={[
          ...SECTIONS.map((s) => ({ key: s.key, label: s.label, content: <SettingsSection title={s.label} fields={s.fields} values={values as Record<string, unknown>} /> })),
          {
            key: "turf",
            label: "Turf & gaming rules",
            content: (
              <Card className="space-y-2 p-5 text-sm text-muted">
                <p>Operating hours, slot length, buffer time, min/max booking, advance booking window, cancellation deadline and advance % are set per turf and per gaming setup, so each can have its own rules.</p>
                <p><Link className="text-neon" href="/admin/facilities">Turfs & facilities</Link> · <Link className="text-neon" href="/admin/setups">Gaming setups</Link> · <Link className="text-neon" href="/admin/pricing">Pricing, sessions, holidays & blackout dates</Link> · <Link className="text-neon" href="/admin/integrations">Payment gateway & SMS credentials</Link></p>
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}
