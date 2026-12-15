# Turf & Gaming Zone Platform

A booking and management platform for a sports turf with a gaming zone, built for Bangladesh: BDT (৳), Asia/Dhaka time, Bengali/English, +880 mobile numbers.

Customers browse the venue, check live slot availability, book a turf or gaming station, pay by cash or mobile money, get an SMS confirmation, find the venue on Google Maps, and request the CCTV recording of their match afterwards. Staff run everything from a role-based staff panel.

**Stack:** Python 3.12+ · Django 6 · MySQL 8 (utf8mb4) or PostgreSQL 16 · server-rendered templates with a Tailwind-built design system and small vanilla-JS modules · DB-backed job queue + worker · pytest.

---

## Quick start (Windows / macOS / Linux)

```bash
python -m venv .venv
.venv/Scripts/activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements-dev.txt
cp .env.example .env              # fill DJANGO_SECRET_KEY, DB_* and SEED_ADMIN_PASSWORD
```

Create the MySQL database and user once (edit the password first):

```bash
mysql -u root -p < deploy/mysql-setup.sql
```

Then:

```bash
python manage.py migrate
python manage.py seed             # roles, permissions, first super admin, demo venue content
python manage.py runserver        # http://localhost:8000
python manage.py run_worker       # second terminal: SMS, reminders, footage export, webhooks, cleanup
```

Sign in at `/login/` with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`; staff land on `/panel/`.

```bash
pytest                            # full Django + unit test suite on a temporary SQLite DB
TEST_DB=mysql pytest              # same suite on MySQL (user needs rights on test_turfzone)
python -m unittest tests/test_pure_helpers.py -v  # pure-Python helper tests (no Django/DB needed)
node --test tests/js/static_modules.test.mjs      # vanilla-JS module unit tests
npm install && npm run css        # only when you change templates: rebuilds static/css/app.css
```

---

## What's included

### Public website (mobile-first, app-like)
Home with live "today's availability" strip, turf cards, gaming promo, offers, packages, events, amenities, gallery, testimonials, map + directions, FAQ and LocalBusiness/FAQ schema · Book · Gaming Zone · Facilities · Pricing · Events (+ registration) · Gallery (filters + lightbox) · About · Contact (form + map) · Developer API · customer account · guest booking lookup. Bottom tab bar on phones, sticky booking bar, bottom sheets (`<dialog>`), safe-area spacing, English/বাংলা switch, sitemap and robots.txt.

### Booking engine (`apps/bookings`)
- Multiple turfs/courts and gaming setups, each with its own hours (incl. past midnight), slot length, buffer, min/max slots, advance window, cancellation deadline and advance %.
- Configurable session sections (Morning / Evening / Night / Midnight — any times, wrap-around supported).
- Price rules (peak / off-peak / weekend / special, by weekday, time and date range, priority), holiday multipliers, blackout dates, maintenance windows, per-game rate overrides.
- **Double booking is impossible at the database level:** every booking/hold transaction row-locks the turf/setup (`SELECT … FOR UPDATE`), re-checks overlaps, and inserts one `SlotOccupancy` row per slot under a unique `(resource_key, starts_at)` constraint. Tested with concurrent threads.
- Checkout slot locks with configurable expiry and a visible countdown; expired locks are ignored and purged by the worker.
- Coupons (percent/fixed, caps, minimum spend, validity, usage and per-customer limits, facility and customer-tag targeting).
- 12 statuses (Pending → Refunded) with an enforced transition map and full history; guest bookings with signed access links, or customer accounts; self-cancel/reschedule before the deadline.

### Staff panel (`/panel/`)
Dashboard (today, revenue, live floor, next 6 hours, system health, top resources/games, peak hours) · Bookings (filters, search, CSV, manual phone/walk-in bookings, status actions, full/partial payments, refunds, TrxID verification, reschedule, internal notes, printable receipt) · Day/Week/Month calendar · Gaming board · Customers (history, payments, tags, VIP/blocked, consent, activity) · Payments (verification queue, refunds, by method) · CCTV & footage · SMS · API & Integrations (credentials, health, API logs, webhooks, API keys) · Pricing, sessions, holidays, packages · Coupons & offers · Events & registrations · Gallery, FAQs, testimonials · Reports (revenue, utilization, cancellations, staff, peak hours, SMS, footage; CSV + print) · Staff & roles (permission editor, login history) · Notifications (inbox, all-channel log, consent-only promo SMS) · Settings · Audit log.

Roles: Super Admin, Admin, Manager, Booking Staff, Cashier, Gaming Zone Staff, CCTV Operator, Customer — 29 permissions stored in the DB. Managers get no credentials, role admin, settings or full financials by default; nobody can grant a permission they don't hold; only a super admin can create or edit super admins.

### REST API (`/api/v1/`)
Availability, holds, quotes, bookings, guest lookup, cancel/reschedule, footage request + signed download, contact, event registration, and staff endpoints (bookings list/detail/status/payments, payment verification). Browser calls use the session + CSRF token; servers use scoped `Authorization: Bearer tzk_…` API keys. See `/developers/`.

---

## Integrations — status

| Integration | Status |
|---|---|
| **Google Maps** | Working. Directions use the keyless Maps URLs API so they always work; the map uses the Maps Embed API when a key is set, else the keyless embed. |
| **BulkSMSBD** | Adapter, queue, retries, duplicate protection (idempotency keys), templates, logs, test send and balance check are built. **Needs your account details:** BulkSMSBD's API reference is only inside the customer panel, so the send URL, balance URL, sender ID and success codes are entered in Staff panel → API & Integrations rather than guessed. Until then messages are logged as `SKIPPED`, never shown as sent. |
| **Hikvision NVR (ISAPI)** | Digest-auth client, device info, capability detection, channel sync, recording search and clip export are implemented. **Needs a reachable NVR** (LAN/VPN) to verify against your model/firmware. Without automatic export, requests switch to an admin-assisted flow (staff export and upload the clip). |
| **Payments** | Cash / bKash / Nagad / Rocket / bank with customer TrxID and staff verification works. **bKash gateway:** provider interface in place; automated checkout needs merchant credentials and the official integration guide. |
| **Email (SMTP)** | Working once host / from / user / password are set. |
| **Webhooks** | Working: HMAC-signed POSTs with retries. |
| **WhatsApp / push** | Future-ready channel slots; not connected. |

Every provider call is logged to `ApiLog` with credentials redacted and updates the integration's health counters.

---

## Architecture

```
config/            settings (env-driven, MySQL default), urls, wsgi
apps/core          settings store, audit log, rate limiting, Dhaka time, BDT money, crypto, template tags, seed command
apps/accounts      custom User, roles, permissions, login lockout, API keys
apps/catalog       facilities, sessions, price rules, holidays, maintenance, games, setups, equipment, coupons, packages, offers, events, gallery, FAQ, reviews
apps/bookings      customers, bookings, slot occupancy, payments, refunds; engine.py, slots.py (pure), payments.py, access.py
apps/notifications templates, message log, in-app inbox, job queue, run_worker command
apps/integrations  provider registry (encrypted secrets), logged HTTP, BulkSMSBD, SMTP, Maps, payments, webhooks
apps/cctv          NVRs, channels, turf mapping, footage requests/files; hikvision.py, services.py
apps/web           public pages      apps/api  JSON API      apps/panel  staff panel (config-driven CRUD + custom screens)
templates/  static/  tests/  deploy/
```

## Security
PBKDF2 password hashing and Django validators · login lockout after 5 failures · session cookies (HttpOnly, SameSite=Lax, Secure in production) · CSRF on every browser write · RBAC on every page and endpoint, with 404 for hidden records · form/model validation everywhere · ORM only (no raw SQL) · DB-backed rate limits on public endpoints · upload type, magic-byte and size checks · Fernet encryption for integration secrets and NVR passwords (never sent to the browser) · signed, expiring footage links with access logs · CSP and security headers · CSV formula-injection guard · audit log with redaction · HSTS and SSL redirect in production.

## Free hosting with auto-deploy (Render)

Every push to `main` runs the **Tests** workflow (MySQL 8.4 and PostgreSQL 16); when it passes, Render rebuilds and redeploys automatically.

1. Sign in to render.com with GitHub → **New → Blueprint** → pick this repo. `render.yaml` creates a free web service and a free PostgreSQL database and links them (`DATABASE_URL`). Enter `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` for the first staff login; the secret key and cron token are generated.
2. **Background scheduler.** In GitHub → Settings → Secrets and variables → Actions, add `SITE_URL` with the production HTTPS URL (for example `https://<your-service>.onrender.com`). Copy `CRON_TOKEN` from the Render service's Environment tab and add it as a GitHub Actions secret too. **Scheduler** calls `/internal/cron/` every 10 minutes for queued jobs. This is for background work, not uptime.
3. **Health check / best-effort wake ping.** The Blueprint checks `/health/` as a lightweight liveness endpoint. The **Check production health** GitHub workflow also requests `/health/` every 10 minutes and can reduce idle sleep on Render Free. GitHub can delay or drop scheduled runs, so it does not guarantee always-on service. The old `/healthz` path remains as a compatibility alias. Set the optional `SITE_URL` Actions secret to override the workflow's production URL default.

Free-tier limits: **Render's free PostgreSQL expires 30 days after creation and is deleted after a 14-day grace period** (back up with `pg_dump` and restore into a new database, or upgrade); Free web services sleep after 15 minutes without inbound traffic, take about a minute to wake, and may restart at any time. This repository's 10-minute GitHub Actions ping is best effort and can be delayed or dropped. Uploads in `media/` are lost on redeploy; there is no always-on worker (the Scheduler workflow replaces it). To use MySQL instead, remove `DATABASE_URL` and set `DB_ENGINE` / `DB_*` (TiDB Cloud: `DB_ENGINE=tidb`, `DB_SSL_CA`).

## Deployment (Ubuntu example)
1. `apt install python3-venv mysql-server nginx`; create the DB with `deploy/mysql-setup.sql`.
2. Copy the project to `/srv/turfzone`, create `.venv`, `pip install -r requirements.txt`, fill `.env` with `DJANGO_DEBUG=0`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `APP_URL`.
3. `python manage.py migrate && python manage.py seed && python manage.py collectstatic --noinput`.
4. Install `deploy/turfzone-web.service` and `deploy/turfzone-worker.service` (systemd) and `deploy/nginx.conf`; get a certificate with certbot.
5. Keep `media/` and `storage/` on persistent disk. The NVR must be reachable from the server over LAN or a site-to-site VPN — never expose it to the internet.
6. Backups: `deploy/backup.sh` nightly via cron (mysqldump + media, 30-day rotation). CCTV clips follow the retention setting and don't need backup.

## Known limitations
- BulkSMSBD, bKash gateway and Hikvision export need real credentials/devices to verify end to end.
- Packages are sold at the counter; there is no package-balance redemption at checkout yet.
- Bengali covers navigation and key labels; page body copy is English (add `locale/bn` translations with `makemessages`).
- HTTPS NVRs are contacted without certificate verification because most use self-signed certificates; keep them on a private network.
