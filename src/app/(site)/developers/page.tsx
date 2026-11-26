import type { Metadata } from "next";
import { ApiExplorer } from "@/components/site/api-explorer";

export const metadata: Metadata = { title: "Developer API", description: "REST API reference for bookings, availability, gaming, payments, notifications and CCTV.", alternates: { canonical: "/developers" } };

type Ep = { m: string; p: string; auth: string; d: string; body?: string; res?: string };
const GROUPS: { title: string; eps: Ep[] }[] = [
  {
    title: "Availability & booking (public)",
    eps: [
      { m: "GET", p: "/api/v1/availability?type=TURF&resourceId=…&date=YYYY-MM-DD", auth: "none", d: "Slots for a day with status (AVAILABLE, BOOKED, PENDING, UNAVAILABLE, MAINTENANCE), session key and per-slot price.", res: '{ "ok": true, "data": { "resource": {…}, "sessions": [...], "slots": [{ "startsAt": "…", "status": "AVAILABLE", "price": 2500 }] } }' },
      { m: "POST", p: "/api/v1/holds", auth: "none · 30/10 min per IP", d: "Lock consecutive slots during checkout. Re-send previousToken to extend/replace.", body: '{ "type": "TURF", "resourceId": "…", "date": "2026-12-01", "slotStarts": ["2026-12-01T13:00:00.000Z"] }', res: '{ "holdToken": "…", "expiresAt": "…", "holdMinutes": 10 }' },
      { m: "DELETE", p: "/api/v1/holds?token=…", auth: "none", d: "Release a hold early." },
      { m: "POST", p: "/api/v1/quote", auth: "none", d: "Price a selection, optionally with a coupon.", body: '{ "type": "TURF", "resourceId": "…", "date": "…", "slotStarts": [...], "couponCode": "WELCOME10", "phone": "017…" }' },
      { m: "POST", p: "/api/v1/bookings", auth: "none (guest) · session · API key", d: "Create a booking. Guests receive a signed access token. Staff/API keys may set source and initialStatus.", body: '{ "type": "TURF", "resourceId": "…", "date": "…", "slotStarts": [...], "customer": { "name": "…", "phone": "017…" }, "paymentMethod": "BKASH", "paymentReference": "TRX…", "holdToken": "…" }', res: '{ "id": "…", "code": "TF-8N47EC", "status": "AWAITING_PAYMENT", "access": "…" }' },
      { m: "POST", p: "/api/v1/bookings/lookup", auth: "none · 10/10 min", d: "Guest lookup by booking code + phone. Returns an access token." },
      { m: "POST", p: "/api/v1/bookings/{id}/cancel", auth: "owner or access token", d: "Self-cancel before the deadline." },
      { m: "POST", p: "/api/v1/bookings/{id}/reschedule", auth: "owner, access token or staff", d: "Move to new slots." },
    ],
  },
  {
    title: "CCTV footage",
    eps: [
      { m: "POST", p: "/api/v1/bookings/{id}/footage", auth: "booking owner", d: "Request footage (FULL, FIRST_HALF, SECOND_HALF, CUSTOM) for a completed turf booking." },
      { m: "POST", p: "/api/v1/footage/{requestId}/link", auth: "owner or CCTV staff", d: "Get a 15-minute signed download URL." },
      { m: "GET", p: "/api/v1/footage/files/{fileId}?t=…", auth: "signed token", d: "Stream the clip. Every download is logged." },
      { m: "POST", p: "/api/v1/admin/cctv/footage/{id}", auth: "cctv.requests", d: "{action: approve|reject|retry} or multipart upload of a manually exported clip." },
      { m: "POST", p: "/api/v1/admin/cctv/nvrs/{id}", auth: "cctv.devices", d: "Test connection, detect ISAPI capabilities, sync channels." },
    ],
  },
  {
    title: "Admin: bookings, payments, customers",
    eps: [
      { m: "POST", p: "/api/v1/admin/bookings/{id}/status", auth: "per-status permission", d: "Transition status (validated against the lifecycle).", body: '{ "to": "CHECKED_IN", "note": "…" }' },
      { m: "POST", p: "/api/v1/admin/bookings/{id}/payments", auth: "payments.record", d: "Record full/partial payment; auto-confirms once the advance is covered.", body: '{ "amount": 1000, "method": "CASH" }' },
      { m: "POST", p: "/api/v1/admin/bookings/{id}/refunds", auth: "payments.refund", d: "Create (and optionally complete) a refund." },
      { m: "POST", p: "/api/v1/admin/payments/{id}/verify", auth: "payments.record", d: "Approve/reject a customer-submitted TrxID." },
      { m: "GET", p: "/api/v1/admin/bookings/export?from=&to=&status=", auth: "bookings.view", d: "CSV export." },
      { m: "PATCH", p: "/api/v1/admin/customers/{id}", auth: "customers.manage", d: "Update status (ACTIVE/VIP/BLOCKED), tags, notes, consent." },
    ],
  },
  {
    title: "Admin: catalog (generic CRUD)",
    eps: [
      { m: "GET", p: "/api/v1/admin/entities/{entity}?q=&page=&f.field=", auth: "entity permission", d: "Entities: facilities, sessions, priceRules, specialDates, maintenance, games, gameCategories, setups, equipment, coupons, packages, offers, events, gallery, faqs, reviews, templates, webhooks." },
      { m: "POST", p: "/api/v1/admin/entities/{entity}", auth: "entity permission", d: "Create (validated by the entity schema)." },
      { m: "PATCH", p: "/api/v1/admin/entities/{entity}/{id}", auth: "entity permission", d: "Partial update." },
      { m: "DELETE", p: "/api/v1/admin/entities/{entity}/{id}", auth: "entity permission", d: "Delete, or deactivate when history exists." },
    ],
  },
  {
    title: "Admin: notifications & integrations",
    eps: [
      { m: "POST", p: "/api/v1/admin/sms/test", auth: "sms.manage", d: "Send one SMS synchronously and return the provider's answer." },
      { m: "POST", p: "/api/v1/admin/notifications/{id}/retry", auth: "sms.manage", d: "Re-queue a failed message (never re-sends a SENT one)." },
      { m: "PATCH", p: "/api/v1/admin/integrations/{key}", auth: "integrations.manage", d: "Save config + write-only encrypted secrets." },
      { m: "POST", p: "/api/v1/admin/integrations/{key}", auth: "integrations.manage", d: "Health check." },
      { m: "POST", p: "/api/v1/admin/api-keys", auth: "integrations.manage", d: "Create a scoped key (shown once)." },
    ],
  },
];

const ERRORS = [
  ["400 BAD_REQUEST", "Business rule violated (e.g. slot in the past, coupon invalid)"],
  ["401 UNAUTHORIZED", "Sign-in or API key required"],
  ["403 FORBIDDEN / CSRF", "Missing permission, or cross-site browser request"],
  ["404 NOT_FOUND", "Missing — also returned when you may not see the record"],
  ["409 CONFLICT", "Slot was taken by someone else (double-booking prevented)"],
  ["422 VALIDATION_ERROR", "Invalid input; details holds per-field messages"],
  ["429 RATE_LIMITED", "Too many requests; see Retry-After"],
];

export default function DevelopersPage() {
  return (
    <div className="container-x py-10">
      <h1 className="h-display text-3xl">Developer API</h1>
      <p className="mt-2 max-w-2xl text-muted">JSON REST API at <code className="text-neon">/api/v1</code>. Every response is <code>{'{ ok: true, data }'}</code> or <code>{'{ ok: false, error: { code, message, details } }'}</code>. Times are ISO-8601 UTC; local dates are Asia/Dhaka <code>YYYY-MM-DD</code>; money is whole BDT.</p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="card p-5 text-sm">
          <p className="font-semibold">Authentication</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>Browser: httpOnly session cookie (SameSite=Lax) + same-origin check on mutations.</li>
            <li>Server-to-server: <code>Authorization: Bearer tzk_…</code> — scoped API keys from Admin → API &amp; Integrations.</li>
            <li>Guests: signed booking access tokens (<code>access</code> field / query).</li>
          </ul>
        </div>
        <div className="card p-5 text-sm">
          <p className="font-semibold">Webhooks</p>
          <p className="mt-2 text-muted">Events: <code>booking.created</code>, <code>booking.status_changed</code>, <code>payment.recorded</code>. Body <code>{'{ event, data, sentAt }'}</code>; header <code>X-Signature</code> = base64url HMAC-SHA256 of the raw body with your secret. Retried with backoff up to 5 times.</p>
        </div>
      </div>
      {GROUPS.map((g) => (
        <section key={g.title} className="mt-10">
          <h2 className="h-display mb-3 text-xl">{g.title}</h2>
          <div className="card divide-y divide-line/60">
            {g.eps.map((e) => (
              <details key={e.m + e.p} className="p-4">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className={`w-16 rounded-md px-2 py-0.5 text-center font-mono text-xs font-semibold ${e.m === "GET" ? "bg-info/15 text-info" : e.m === "DELETE" ? "bg-bad/15 text-bad" : e.m === "PATCH" || e.m === "PUT" ? "bg-warn/15 text-warn" : "bg-ok/15 text-ok"}`}>{e.m}</span>
                  <code className="break-all">{e.p}</code>
                  <span className="ml-auto text-xs text-muted">{e.auth}</span>
                </summary>
                <p className="mt-3 text-sm text-muted">{e.d}</p>
                {e.body && <pre className="mt-2 overflow-x-auto rounded-xl bg-raised p-3 text-xs">{e.body}</pre>}
                {e.res && <pre className="mt-2 overflow-x-auto rounded-xl bg-raised p-3 text-xs text-ok">{e.res}</pre>}
              </details>
            ))}
          </div>
        </section>
      ))}
      <section className="mt-10">
        <h2 className="h-display mb-3 text-xl">Error codes &amp; limits</h2>
        <div className="card divide-y divide-line/60 text-sm">{ERRORS.map(([c, d]) => <div key={c} className="flex flex-wrap gap-3 p-3"><code className="w-56 text-neon">{c}</code><span className="text-muted">{d}</span></div>)}</div>
      </section>
      <section className="mt-10"><h2 className="h-display mb-3 text-xl">Try it</h2><ApiExplorer /></section>
    </div>
  );
}
