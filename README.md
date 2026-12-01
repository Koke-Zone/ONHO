# 1HomeOffice — Website, Customer Portal & Admin Portal

One Node.js app that runs three things:

| Part | URL | Who uses it |
|---|---|---|
| Public website | `/` | Everyone: Copy, Design, Printed Posters, Office Retail shop, Pack & Ship, Mailboxes, Inspired Spaces, Day/Meeting passes, Portfolio, policies |
| Customer portal | `/account` | Customers: book spaces, manage passes, mailbox, orders, requests, notifications |
| Admin portal | `/admin` | Staff: approve bookings, take payments/refunds, edit every page, run mailboxes, see transactions |

All content, products, rooms, passes, prices, reviews and portfolio stories from 1homeoffice.com are pre-loaded.

---

## 1. Run it on your computer (10 minutes)

You need **Node.js 22 or newer** (https://nodejs.org — the "LTS" button). Nothing else: the database is a file that is created for you.

```bash
cd onho
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run setup               # creates the database + loads all site content + demo data
npm start
```

Open http://localhost:3000

| Login | Email | Password |
|---|---|---|
| Admin (owner) | `admin@1homeoffice.com` | `ChangeMe-1HomeOffice!` → change it on first login (Staff Users) |
| Admin (front desk, "staff" role) | `desk@1homeoffice.com` | `ChangeMe-1HomeOffice!` |
| Demo customer | `demo@1homeoffice.test` | `Demo-12345` |
| Demo customer 2 | `priya@1homeoffice.test` | `Demo-12345` |

**Demo mode:** with no Stripe/SMTP/Twilio keys the site still works end to end.
Pay with test card `4242 4242 4242 4242` (any future date, any CVC). `4000 0000 0000 0002` shows a decline.
Emails and texts are not sent — they appear in **Admin → Notification Log** marked "simulated".

Useful commands:

| Command | What it does |
|---|---|
| `npm run dev` | Start and auto-restart when files change |
| `npm test` | Full end-to-end check (35 journeys, ~10 s) on a throwaway database |
| `npm run reset` | Wipe the database and reload content + demo data |
| `npm run seed` | Load content **without** demo customers (use this for the live site) |
| `npm run import-images` | Copy all images from the old site into this app (see 3.5) |
| `npm run backup` | Back up database + uploaded files to `./backups` |

---

## 2. What staff can do in `/admin` "localhost:3000/admin"

- **Dashboard** — what needs approval, today's bookings, revenue, mailbox renewals, new requests.
- **Bookings** — approve / decline (single or bulk), reschedule, cancel (credits return automatically ≥48 h), mark no-show, internal notes, day calendar per room, create bookings for walk-ins or phone calls (with complimentary option).
- **Event inquiries** — send a quote (total + F&B); deposit = F&B + 20% of the rest is calculated automatically; record cash/cheque payments; balance reminder 72 h before.
- **Customers** — profile, bookings, wallet, orders, mailbox; grant or adjust passes; send a one-off email/text.
- **Orders & Transactions** — order status (ready for pickup, completed), full/partial refunds (refunds Stripe automatically when live), date-range totals, CSV export for the accountant.
- **Mailboxes** — activate new boxes after ID check, log incoming letters/packages (customer gets email + text instantly), mark picked up, renewals.
- **Requests** — design requests, shipping/packing quotes, contact forms, space inquiries, mail forwarding; reply by email, convert to a booking.
- **Website** — Pages (every page is built from blocks: edit text/images, reorder, hide, duplicate, add new blocks, SEO title/description), Menus, Media Library (upload images/videos), Reviews, Portfolio.
- **Catalog** — Products, Categories, Passes & Plans (prices), Spaces (rooms, photos, capacity, hourly rate), Closures (holidays / room maintenance).
- **Settings** — business details, logo, announcement bar, booking rules (hours, notice, cancellation window), tax, copy pricing, who gets staff alerts, amenities, mailbox address format, integrations status.
- **Templates** — edit every email/SMS wording; send a test.
- **Staff Users & roles** — *staff* (front desk), *manager* (+ content, refunds), *owner* (+ settings, users). Every change is recorded in the **Activity Log**.

## 3. Going live

### 3.1 Hosting
Any Node host works. Two simple paths:

- **Managed (easiest):** Render, Railway, Fly.io or DigitalOcean App Platform. Create a "web service" from this folder, start command `npm start`, add a managed **PostgreSQL** database, paste the environment variables below. Add a persistent disk mounted at `public/uploads` (customer files + media library live there) — or the files are lost on each deploy.
- **Own server (VPS):** Ubuntu + Node 22 + PostgreSQL + Nginx (HTTPS via Let's Encrypt) + `pm2 start src/server.js --name onho`.

### 3.2 Environment variables (`.env` or the host's dashboard)

| Variable | Live value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | `https://1homeoffice.com` |
| `SESSION_SECRET` | 40+ random characters (the app refuses to start in production without it) |
| `DB_CLIENT` / `DATABASE_URL` | `pg` and the Postgres connection string from your host |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | your owner login (used once, by `npm run seed`) |

Then run once: `npm run migrate && npm run seed` (no demo data).

### 3.3 Payments — Stripe
1. Stripe Dashboard → Developers → API keys → copy the **Secret key** into `STRIPE_SECRET_KEY`.
2. Developers → Webhooks → Add endpoint `https://1homeoffice.com/webhooks/stripe`, event `checkout.session.completed` → copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
3. Customers now pay on Stripe's hosted checkout page (cards; Apple Pay / Google Pay when enabled in Stripe). Refunds from the admin portal go back through Stripe.

### 3.4 Email + SMS notifications
- **Email:** any SMTP account — Google Workspace (`smtp.gmail.com`, app password), SendGrid, Postmark, Mailgun. Fill `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
- **SMS:** Twilio account SID, auth token and a sending number in `TWILIO_*`. US numbers must be registered for A2P 10DLC in Twilio before carriers deliver texts.
- Check **Admin → Settings → Integrations status**, then **Templates → Send test**.

What customers receive (each can be switched off per customer in their portal; receipts and password resets always go by email):

| Moment | Email | SMS | Portal |
|---|---|---|---|
| Account created | ✓ | | ✓ |
| Password reset | ✓ | | |
| Order receipt | ✓ | | ✓ |
| Pass purchased, pass transferred to you, refund issued | ✓ | ✓ | ✓ |
| Booking requested / approved / declined / cancelled / rescheduled | ✓ | ✓ | ✓ |
| Reminder 24 h before | ✓ | ✓ | |
| Reminder 1 h before | | ✓ | ✓ |
| Thank-you after visit | ✓ | | ✓ |
| Event inquiry received, deposit received | ✓ | | ✓ |
| Event quote ready | ✓ | ✓ | ✓ |
| Event balance due (72 h before) | ✓ | ✓ | |
| Mailbox order received | ✓ | | ✓ |
| Mailbox activated, package/letter received, renewal 30/14/7 days | ✓ | ✓ | ✓ |
| Mailbox expired | ✓ | ✓ | |

Every channel above can be changed per event in **Admin → Templates**.

Staff get alerts for new booking requests, cancellations, event inquiries, new orders, mailbox setups, website requests and overdue event balances (recipients in Settings → Staff alerts).

### 3.5 Images — do this BEFORE switching DNS
The pre-loaded content still points at images hosted on the current 1homeoffice.com / NetSuite. When the domain moves to the new server those links stop working. While the old site is still live run:

```bash
npm run import-images -- --dry-run   # list (≈570 files)
npm run import-images                # download to public/uploads/site and update the database
```
Re-run until it reports 0 failures, then switch DNS.

### 3.6 Background jobs and backups
Reminders, auto-complete, payment-hold expiry and mailbox renewals run inside the app every minute (`DISABLE_SCHEDULER=false`). Run **one** app instance with the scheduler on.
Backups: schedule `npm run backup` daily (cron / your host's scheduled job) and copy `./backups` off the server. Managed Postgres hosts also keep their own daily snapshots — turn them on.

### 3.7 Go-live checklist
- [ ] Owner password changed, demo customers not loaded (`npm run seed` without `--demo`)
- [ ] Stripe live keys + webhook; one real $1 test purchase refunded
- [ ] SMTP + Twilio show "configured"; test email + SMS received
- [ ] Images imported (3.5)
- [ ] Settings checked: hours, tax rate, copy prices, staff alert recipients, announcement bar
- [ ] Items marked **[Assumption]** in the Database Guide confirmed or corrected
- [ ] Old NetSuite URLs: the app already redirects common legacy paths; submit the new `/sitemap.xml` in Google Search Console
- [ ] Daily backup scheduled

## 4. Project layout

```
src/
  server.js              start-up (migrations, scheduler)
  app.js                 security headers, sessions, CSRF, routes
  db/migrations/         database schema (29 tables)
  db/seed/               all website content, products, plans, rooms, templates (+ demo data)
  lib/                   booking engine, orders & payments, notifications, scheduler, CMS blocks
  routes/                public site, shop/checkout, customer portal, admin portal
  views/                 page templates (Nunjucks)
public/                  CSS, JS, fonts, uploads
tools/                   import-images, backup
tests/smoke.js           end-to-end test
```

Security built in: bcrypt passwords, signed session cookies (HTTP-only, secure in production), CSRF tokens on every form, rate-limited logins, strict Content-Security-Policy, customer uploads kept private, role-based staff permissions, full audit log.

See **1HomeOffice_Database_Guide.docx** for the data model (ERD), process flowcharts and the database management guide.
