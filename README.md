# Turf & Gaming Zone Platform

A booking and management platform for a sports turf with a gaming zone, built for Bangladesh (BDT ৳, Asia/Dhaka, Bengali/English, +880 numbers).

Customers browse the venue, check live slot availability, book a turf or gaming station, pay by cash or mobile money, get an SMS confirmation, find the venue on Google Maps, and request the CCTV recording of their match afterwards. Staff run everything from a role-based admin panel.

**Stack:** Next.js 15 (App Router, React 19, TypeScript) · Prisma ORM · SQLite (dev) / PostgreSQL (prod) · Tailwind CSS with a custom design system · Zod validation · DB-backed job queue + worker · Vitest.

---

## Quick start

```bash
npm install
cp .env.example .env          # then fill APP_SECRET and SEED_ADMIN_PASSWORD
npx prisma migrate dev         # creates the DB and runs the seed
npm run dev                    # http://localhost:3000
npm run worker                 # second terminal: SMS, reminders, footage export, cleanup
```

Sign in at `/login` with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`; staff land on `/admin`.

```bash
npm test          # 47 unit + integration tests (uses a throwaway prisma/test.db)
npm run typecheck
npm run build && npm start
```

---

## What's included

### Public website (mobile-first, app-like)
- Home: hero, today's live availability strip (tap a slot to book), featured turfs, gaming promo, offers, packages, events, amenities, gallery, testimonials, map + directions, FAQ, LocalBusiness/FAQ schema.
- Pages: Book, Gaming Zone, Facilities, Pricing, Events (+ registration), Gallery (filters + lightbox), About, Contact (form + map), Developer API, account, guest booking lookup.
- Bottom tab bar on phones, sticky booking CTA, bottom sheets, safe-area spacing, English/বাংলা switch.

### Booking engine
- Multiple turfs/courts and gaming setups, each with its own hours (incl. past midnight), slot length, buffer, min/max slots, advance window, cancellation deadline and advance %.
- Configurable session sections (Morning / Evening / Night / Midnight — any times, wrap-around supported).
- Pricing rules (peak / off-peak / weekend / special, by day and time, date ranges, priority), holiday multipliers, blackout dates, maintenance windows.
- **Double booking is impossible at the database level:** each occupied slot is a `SlotOccupancy` row with a unique index on `(resourceKey, startsAt)`, plus an in-transaction overlap check that also covers grid changes. Tested with concurrent bookings.
- Checkout slot locks with configurable expiry and a visible countdown; expired locks are ignored and purged.
- Coupons (percent/fixed, caps, min spend, validity, usage + per-customer limits, facility and customer-group targeting).
- Statuses: Pending, Awaiting Payment, Confirmed, Reserved, Checked In, In Progress, Completed, Cancelled, Rejected, No Show, Refund Pending, Refunded — with an enforced transition map and full history.
- Guest bookings (signed access link + code/phone lookup) or customer accounts; self-cancel and reschedule before the deadline.

### Gaming zone
Dynamic categories, games (cover, gallery, players, rate override, requirements, age), setups (console/PC/sim/VR, display, controllers, accessories, status, hours, price), equipment with condition tracking, game↔setup availability, live station board.

### Admin & manager panel
Dashboard (today, revenue, live floor, upcoming, system health, top resources/games, peak hours) · Bookings (filters, search, CSV, manual phone/walk-in bookings, status actions, payments, partial payments, refunds, TrxID verification, reschedule, notes, printable receipt) · Day/Week/Month calendar · Customers (profile, history, payments, tags, VIP/blocked, consent, activity timeline) · Payments (verification queue, refunds, by-method) · CCTV & footage · SMS · API & Integrations · Pricing & packages · Offers & coupons · Events & registrations · Gallery/FAQ/testimonials · Reports (revenue, utilization, cancellations, staff, peak hours, SMS, footage; CSV + print) · Staff & roles (permission matrix, login history, sessions) · Notifications (inbox, all-channel log, consent-only promotional SMS) · Settings · Audit log.

Roles: Super Admin, Admin, Manager, Booking Staff, Cashier, Gaming Zone Staff, CCTV Operator, Customer. 29 granular permissions stored in the DB. Managers do not get credentials, role admin, settings or full financials by default. Nobody can grant a permission they don't hold, and only a super admin can create or edit super admins.

---

## Integrations — status

| Integration | Status |
|---|---|
| **Google Maps** | Working. Directions use the keyless Maps URLs API, so they always work; the interactive map uses the Maps Embed API when a key is set, else the keyless embed. |
| **BulkSMSBD** | Adapter, queue, retries, duplicate protection, templates, logs, test send and balance check are built. **Awaiting your account details:** BulkSMSBD's API reference is only inside the customer panel, so the send URL, balance URL, sender ID and success response codes are entered in Admin → API & Integrations instead of being guessed. Until then messages are logged as `SKIPPED`, never faked as sent. |
| **Hikvision NVR (ISAPI)** | Digest-auth client, device info, capability detection, channel sync, recording search (`/ISAPI/ContentMgmt/search`) and clip export (`/ISAPI/ContentMgmt/download`) are implemented. **Needs a reachable NVR** (LAN/VPN) to verify against your model and firmware. If a device can't export via API, requests switch to an admin-assisted workflow (staff export manually and upload). |
| **Payments** | Cash / bKash / Nagad / Rocket / bank with customer TrxID submission and staff verification is working. **bKash gateway:** `PaymentProviderInterface` is in place; automated checkout needs merchant credentials and the official integration guide. |
| **Email (SMTP)** | Working once host/from/user/password are set. |
| **Webhooks** | Working: HMAC-signed POSTs with retries. |
| **WhatsApp / push** | Future-ready channel slots; not connected. |

All provider calls go through `loggedFetch`, which records an API log entry with credentials redacted and updates integration health counters.

---

## Architecture

```
prisma/              schema, migrations, seed
src/app/(site)/      public pages            src/app/admin/   admin pages
src/app/api/v1/      REST API (public + /admin)
src/server/          business logic: bookings/engine, pricing, slots, status,
                     payments, footage, notifications, customers, cctv, staff, admin/*
src/integrations/    provider adapters: sms/, cctv/, maps, payments, email, registry, http
src/jobs/            DB job queue + handlers     scripts/worker.ts   worker loop
src/lib/             db, auth, permissions, settings, crypto, time, money, phone, storage
src/components/      ui kit, site, booking, admin
tests/               vitest suites
```

Key data model: `Facility`, `GamingSetup`, `Game`, `Booking`, `BookingItem`, `SlotOccupancy`, `BookingStatusHistory`, `Payment`, `Refund`, `Coupon`, `Customer`, `User`/`Role`/`Permission`, `NotificationTemplate`/`NotificationLog`, `Job`, `Integration`/`ApiLog`/`Webhook`/`ApiKey`, `NvrDevice`/`CctvChannel`/`TurfCamera`/`FootageRequest`/`FootageFile`, `Event`, `AuditLog`, `Setting`.

## Security
bcrypt passwords · httpOnly session cookies with hashed tokens · login lockout · RBAC on every page and endpoint · same-origin check on mutations (CSRF) · Zod validation everywhere · Prisma (no raw SQL) · DB-backed rate limits on public endpoints · upload type/magic-byte/size checks · AES-256-GCM for integration secrets and NVR passwords (never sent to the browser) · signed, expiring footage links with access logs · ownership checks returning 404 · CSP and security headers · CSV formula-injection guard · audit log with redaction.

## Deployment
1. PostgreSQL: set `provider = "postgresql"` in `prisma/schema.prisma`, set `DATABASE_URL`, run `npx prisma migrate dev --name init` once to create Postgres migrations, then `npm run db:deploy` in production.
2. Set `APP_URL`, a strong `APP_SECRET`, seed admin vars; `npm run db:seed`.
3. `npm run build && npm start` behind HTTPS (Nginx/Caddy), plus a second process for `npm run worker` (pm2 / systemd).
4. Keep `storage/` and `public/uploads/` on persistent disk (or swap `src/lib/storage.ts` for S3/R2).
5. The NVR must be reachable from the server (same LAN or site-to-site VPN). Never expose the NVR to the internet.

**Backups:** nightly `pg_dump` (or copy `dev.db` for SQLite) with 30-day rotation, plus `public/uploads/`. Footage in `storage/` follows the retention setting and doesn't need backup.

## Known limitations
- BulkSMSBD, bKash gateway and the Hikvision export path need real credentials/devices to verify end to end.
- Packages are sold at the counter; there is no package-balance redemption at checkout yet.
- Bengali covers navigation and labels; page body copy is English.
- Footage uploads are buffered in memory (fine for typical clips; use object storage for very large files).
