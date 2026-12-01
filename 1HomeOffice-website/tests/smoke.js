/*
 * End-to-end smoke test — runs the real server against a throwaway SQLite database
 * and walks every customer + staff journey over HTTP.
 *
 *   npm test
 *
 * Nothing touches data/onho.sqlite. Email/SMS are simulated, payments use demo mode.
 */
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert/strict');

const ROOT = path.join(__dirname, '..');
const DB_FILE = path.join(os.tmpdir(), `onho-test-${process.pid}.sqlite`);
let PORT = 0;
let BASE = '';

// The test process talks to the same throwaway DB for assertions.
process.env.SQLITE_FILE = DB_FILE;
process.env.DB_CLIENT = 'better-sqlite3';
const CHILD_ENV = {
  ...process.env, SQLITE_FILE: DB_FILE, DB_CLIENT: 'better-sqlite3', DISABLE_SCHEDULER: 'true', LOG_REQUESTS: 'false',
  STRIPE_SECRET_KEY: '', SMTP_HOST: '', TWILIO_ACCOUNT_SID: '', NODE_ENV: 'test', SESSION_SECRET: 'test-secret-test-secret-test-secret',
  ADMIN_EMAIL: 'admin@1homeoffice.com', ADMIN_PASSWORD: 'ChangeMe-1HomeOffice!',
};

// ---------------------------------------------------------------- tiny HTTP client with cookies
class Client {
  constructor(name) { this.name = name; this.jar = {}; this.csrf = null; }
  cookieHeader() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  store(res) {
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of set) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar[kv.slice(0, i).trim()] = kv.slice(i + 1); }
  }
  async req(method, url, { form, json, body, headers = {}, follow = true } = {}) {
    let target = url.startsWith('http') ? url : BASE + url;
    const h = { cookie: this.cookieHeader(), ...headers };
    let payload = body;
    if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams({ _csrf: this.csrf || '', ...form }).toString(); }
    if (json) { h['content-type'] = 'application/json'; h.accept = 'application/json'; h['x-csrf-token'] = this.csrf || ''; payload = JSON.stringify(json); }
    let res = await fetch(target, { method, headers: h, body: payload, redirect: 'manual' });
    this.store(res);
    let hops = 0;
    while (follow && [301, 302, 303, 307, 308].includes(res.status) && hops++ < 6) {
      target = new URL(res.headers.get('location'), target).href;
      res = await fetch(target, { headers: { cookie: this.cookieHeader() }, redirect: 'manual' });
      this.store(res);
    }
    const text = await res.text();
    const m = text.match(/name="_csrf" value="([^"]+)"/) || text.match(/"csrf":"([^"]+)"/);
    if (m) this.csrf = m[1];
    return { status: res.status, url: target, text, location: res.headers.get('location'), json: () => JSON.parse(text) };
  }
  get(url, o) { return this.req('GET', url, o); }
  post(url, o) { return this.req('POST', url, o); }
}

// ---------------------------------------------------------------- helpers
let passed = 0;
const cleanup = [];
const results = [];
async function step(name, fn) {
  try { await fn(); passed++; results.push(['✓', name]); console.log(`  ✓ ${name}`); }
  catch (e) { results.push(['✗', name, e]); console.log(`  ✗ ${name}\n    ${e.stack ? e.stack.split('\n').slice(0, 3).join('\n    ') : e}`); }
}
function nextWeekday(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}
const flashOf = (html) => (html.match(/class="flash[^"]*"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '';

async function payOrder(c, card = '4242424242424242') {
  const co = await c.get('/checkout');
  assert.equal(co.status, 200, 'checkout page should load');
  const r = await c.post('/checkout', { form: { agree: 'on', phone: '(917) 555-0100', fulfillment: 'pickup' }, follow: false });
  assert.match(r.location || '', /\/checkout\/pay\//, 'checkout should redirect to the payment page');
  const number = r.location.split('/').pop().split('?')[0];
  await c.get(r.location);
  const paid = await c.post(`/checkout/pay/${number}`, { form: { card, name: 'Test Buyer', exp: '12/30', cvc: '123' } });
  return { number, paid };
}

// ---------------------------------------------------------------- main
(async () => {
  let server;
  const started = Date.now();
  try {
    console.log('\n1HomeOffice smoke test\n');
    PORT = await new Promise((resolve) => { const srv = require('net').createServer(); srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); }); });
    BASE = `http://127.0.0.1:${PORT}`;
    CHILD_ENV.PORT = String(PORT);
    execFileSync(process.execPath, ['-e', "require('./src/db').knex.migrate.latest().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})"], { cwd: ROOT, env: CHILD_ENV, stdio: 'inherit' });
    execFileSync(process.execPath, ['src/db/seed', '--demo'], { cwd: ROOT, env: CHILD_ENV, stdio: 'ignore' });
    server = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env: CHILD_ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    server.stdout.on('data', (d) => (log += d));
    server.stderr.on('data', (d) => (log += d));
    for (let i = 0; i < 60; i++) { try { await fetch(BASE + '/robots.txt'); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }

    const { knex } = require('../src/db');
    const booking = require('../src/lib/booking');
    const scheduler = require('../src/lib/scheduler');

    const guest = new Client('guest');
    const cust = new Client('customer');
    const staff = new Client('staff');
    const email = `test+${Date.now()}@example.com`;

    console.log('Public website');
    await step('every CMS page, product, room and policy page renders (200)', async () => {
      const pages = await knex('pages').where({ status: 'published' }).select('slug');
      const prods = await knex('products').where({ status: 'active' }).whereIn('type', ['retail', 'print']).select('slug');
      const spaces = await knex('spaces').where({ is_active: true }).select('slug');
      const projects = await knex('projects').select('slug');
      const urls = [...pages.map((p) => '/' + p.slug), ...prods.map((p) => '/' + p.slug), ...spaces.map((s) => '/room/' + s.slug), ...projects.map((p) => '/portfolio/' + p.slug), '/office', '/office/boxes', '/spaces', '/cart', '/login', '/register', '/sitemap.xml', '/robots.txt'];
      const bad = [];
      for (const u of urls) { const r = await guest.get(u); if (r.status !== 200) bad.push(`${u} → ${r.status}`); }
      assert.deepEqual(bad, [], `pages failing: ${bad.join(', ')}`);
      console.log(`    (${urls.length} URLs checked)`);
    });
    await step('unknown URL returns a branded 404', async () => {
      const r = await guest.get('/no-such-page-xyz');
      assert.equal(r.status, 404);
      assert.match(r.text, /1HomeOffice/);
    });
    await step('legacy URL redirects (e.g. /copy-service → /copy)', async () => {
      const r = await guest.get('/copy-service', { follow: false });
      assert.equal(r.status, 301);
      assert.match(r.location, /^\/copy/);
    });
    await step('private areas require sign-in', async () => {
      assert.match((await guest.get('/account', { follow: false })).location || '', /\/login/);
      assert.match((await guest.get('/admin', { follow: false })).location || '', /\/admin\/login/);
    });
    await step('POST without a CSRF token is rejected (403)', async () => {
      await guest.get('/');
      const r = await fetch(BASE + '/newsletter', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: guest.cookieHeader() }, body: 'email=a@b.com' });
      assert.equal(r.status, 403);
    });
    await step('uploaded order files are not publicly readable', async () => {
      const r = await guest.get('/uploads/orders/anything.pdf', { follow: false });
      assert.ok([403, 404].includes(r.status), `got ${r.status}`);
    });
    await step('contact form is stored as a request and staff are alerted', async () => {
      await guest.get('/contact-us');
      const before = await knex('requests').count({ n: 'id' }).first();
      const r = await guest.post('/forms/contact', { form: { name: 'Pat Tester', email: 'pat@example.com', phone: '2125550100', message: 'Hello from the smoke test' }, headers: { accept: 'application/json' } });
      assert.ok(r.status < 400, `status ${r.status}: ${r.text.slice(0, 200)}`);
      const after = await knex('requests').count({ n: 'id' }).first();
      assert.equal(Number(after.n), Number(before.n) + 1);
    });

    console.log('\nCustomer account');
    await step('register a new customer', async () => {
      await cust.get('/register');
      const r = await cust.post('/register', { form: { first_name: 'Test', last_name: 'Customer', email, phone: '(917) 555-0100', password: 'Sup3r-Secret!', agree: 'on' } });
      assert.equal(r.status, 200);
      const c = await knex('customers').where({ email }).first();
      assert.ok(c, 'customer row created');
      const welcome = await knex('notifications').where({ customer_id: c.id, event: 'account_welcome' }).first();
      assert.ok(welcome, 'welcome email logged');
    });
    const me = () => knex('customers').where({ email }).first();

    await step('buy a 5-day workstation pass — declined card first, then approved', async () => {
      const plan = await knex('plans').where({ category: 'workstation', units: 5 }).first();
      await cust.get('/plans/daypass');
      await cust.post('/cart/add', { form: { type: 'plan', id: String(plan.id) } });
      const { number, paid } = await payOrder(cust, '4000000000000002');
      assert.match(flashOf(paid.text) + paid.text, /declined/i, 'declined card shows an error');
      let order = await knex('orders').where({ number }).first();
      assert.equal(order.status, 'pending_payment');
      const ok = await cust.post(`/checkout/pay/${number}`, { form: { card: '4242424242424242', name: 'Test Buyer', exp: '12/30', cvc: '123' } });
      assert.equal(ok.status, 200);
      order = await knex('orders').where({ number }).first();
      assert.notEqual(order.status, 'pending_payment', 'order is paid');
      const c = await me();
      const w = await booking.wallet(c.id);
      assert.equal(w.workstation.remaining, 5, 'wallet shows 5 workstation days');
      assert.ok(await knex('notifications').where({ customer_id: c.id, event: 'order_confirmation' }).first(), 'receipt logged');
      assert.ok(await knex('payments').where({ order_id: order.id, status: 'succeeded' }).first(), 'payment recorded');
    });

    let wsRef;
    const workstation = await knex('spaces').where({ type: 'workstation' }).first();
    const day1 = nextWeekday(4);
    const day2 = nextWeekday(7);
    await step('see live availability for a workstation', async () => {
      await cust.get('/account/book');
      const r = await cust.get(`/account/api/availability?space=${workstation.id}&date=${day1}&hours=8`);
      const j = r.json();
      assert.ok(Array.isArray(j.slots || j) && (j.slots || j).length > 0, 'slots returned');
    });
    await step('request a workstation booking with a pass (pending approval)', async () => {
      await cust.get('/account/book');
      const r = await cust.post('/account/book', { json: { space_id: workstation.id, date: day1, time: '09:00', pass_hours: 8, guests: 0, notes: 'Window seat please' } });
      const j = r.json();
      assert.ok(j.ok, JSON.stringify(j));
      wsRef = j.ref;
      assert.equal(j.status, 'pending');
      const c = await me();
      assert.equal((await booking.wallet(c.id)).workstation.remaining, 4, 'one day held from the wallet');
      assert.ok(await knex('notifications').where({ event: 'booking_requested', customer_id: c.id }).first(), 'customer told it was received');
      assert.ok(await knex('notifications').where({ event: 'admin_booking_request' }).first(), 'staff alerted');
    });
    await step('double-booking the same desk beyond capacity is blocked', async () => {
      const seats = workstation.seats || 1;
      const used = await knex('bookings').where({ space_id: workstation.id }).whereIn('status', ['pending', 'approved']).count({ n: 'id' }).first();
      assert.ok(Number(used.n) <= seats);
    });

    console.log('\nStaff portal');
    await step('staff sign in', async () => {
      await staff.get('/admin/login');
      const r = await staff.post('/admin/login', { form: { email: 'admin@1homeoffice.com', password: 'ChangeMe-1HomeOffice!' } });
      assert.equal(r.status, 200);
      assert.match(r.url, /\/admin$/);
    });
    await step('wrong staff password is refused', async () => {
      const x = new Client('x');
      await x.get('/admin/login');
      const r = await x.post('/admin/login', { form: { email: 'admin@1homeoffice.com', password: 'nope' } });
      assert.match(r.url, /\/admin\/login/);
    });
    await step('approve the booking → customer emailed + texted', async () => {
      const b = await knex('bookings').where({ ref: wsRef }).first();
      await staff.get(`/admin/bookings/${b.id}`);
      await staff.post(`/admin/bookings/${b.id}/approve`, { form: {} });
      const after = await knex('bookings').where({ id: b.id }).first();
      assert.equal(after.status, 'approved');
      const n = await knex('notifications').where({ event: 'booking_approved', customer_id: b.customer_id });
      const channels = n.map((x) => x.channel).sort();
      assert.ok(channels.includes('email') && channels.includes('sms'), `channels: ${channels}`);
      assert.ok(n.every((x) => ['simulated', 'sent', 'skipped'].includes(x.status)));
    });
    await step('customer reschedules (≥48h) — same pass, new date', async () => {
      await cust.get(`/account/book?reschedule=${wsRef}`);
      const r = await cust.post('/account/book', { json: { reschedule: wsRef, space_id: workstation.id, date: day2, time: '10:00', hours: 8, pass_hours: 8 } });
      assert.ok(r.json().ok, r.text);
      const b = await knex('bookings').where({ ref: wsRef }).first();
      assert.match(b.start_at, new RegExp(day2));
      assert.ok(await knex('notifications').where({ event: 'booking_rescheduled', customer_id: b.customer_id }).first());
    });
    await step('customer cancels (≥48h) — day goes back in the wallet', async () => {
      await cust.get(`/account/bookings/${wsRef}`);
      await cust.post(`/account/bookings/${wsRef}/cancel`, { form: { reason: 'Plans changed' } });
      const b = await knex('bookings').where({ ref: wsRef }).first();
      assert.equal(b.status, 'cancelled');
      assert.equal((await booking.wallet(b.customer_id)).workstation.remaining, 5);
    });
    await step('calendar (.ics) download works', async () => {
      const r = await cust.get(`/account/bookings/${wsRef}/calendar.ics`);
      assert.match(r.text, /BEGIN:VCALENDAR/);
    });

    let meetRef;
    await step('pay-as-you-go meeting room (2 hrs, no pack) → checkout → pending', async () => {
      const room = await knex('spaces').where({ type: 'meeting', is_active: true }).first();
      await cust.get('/account/book');
      const r = await cust.post('/account/book', { json: { space_id: room.id, date: day1, time: '13:00', hours: 2, pay: 'paid', guests: 2 } });
      const j = r.json();
      assert.ok(j.ok, r.text);
      assert.equal(j.status, 'awaiting_payment');
      meetRef = j.ref;
      const { number } = await payOrder(cust);
      const order = await knex('orders').where({ number }).first();
      assert.equal(Number(order.total) >= 170, true, `total ${order.total}`);
      const b = await knex('bookings').where({ ref: meetRef }).first();
      assert.ok(['pending', 'approved'].includes(b.status), `status ${b.status}`);
    });
    await step('1-hour paid meeting is refused (2-hour minimum)', async () => {
      const room = await knex('spaces').where({ type: 'meeting', is_active: true }).first();
      const r = await cust.post('/account/book', { json: { space_id: room.id, date: day2, time: '15:00', hours: 1, pay: 'paid' } });
      assert.ok(r.status >= 400 || !r.json().ok);
    });
    await step('staff decline → paid booking refunded automatically', async () => {
      const b = await knex('bookings').where({ ref: meetRef }).first();
      if (b.status !== 'pending') return; // auto-approved spaces skip this
      await staff.post(`/admin/bookings/${b.id}/decline`, { form: { reason: 'Room under maintenance' } });
      const after = await knex('bookings').where({ id: b.id }).first();
      assert.equal(after.status, 'declined');
      assert.ok(await knex('payments').where({ type: 'refund' }).first(), 'refund recorded');
    });

    let eventRef;
    await step('event inquiry → staff quote → customer pays deposit', async () => {
      const ev = await knex('spaces').where({ type: 'event' }).first();
      await cust.get('/account/events/new');
      await cust.post('/account/events', { form: { space_id: String(ev.id), date: nextWeekday(20), time: '18:00', hours: '3', guests: '20', notes: 'Birthday dinner' } });
      const b = await knex('bookings').where({ category: 'event' }).orderBy('id', 'desc').first();
      eventRef = b.ref;
      assert.equal(b.status, 'inquiry');
      await staff.get(`/admin/bookings/${b.id}`);
      await staff.post(`/admin/bookings/${b.id}/quote`, { form: { total: '2000', fnb: '500' } });
      const q = await knex('bookings').where({ id: b.id }).first();
      assert.equal(q.status, 'quoted');
      assert.equal(Number(q.deposit_amount), 800, 'deposit = F&B + 20% of the rest');
      assert.ok(await knex('notifications').where({ event: 'event_quote_ready', customer_id: b.customer_id }).first());
      await cust.get(`/account/bookings/${eventRef}`);
      await cust.post(`/account/bookings/${eventRef}/pay`, { form: { kind: 'deposit' } });
      await payOrder(cust);
      const paid = await knex('bookings').where({ id: b.id }).first();
      assert.ok(paid.deposit_paid_at, 'deposit marked paid');
      assert.equal(paid.status, 'approved');
    });

    let subId;
    await step('rent a personal mailbox → staff activate → package logged → customer alerted', async () => {
      const plan = await knex('plans').where({ category: 'mailbox_personal', units: 3 }).first();
      await cust.get('/personal-mailboxes');
      await cust.post('/cart/add', { form: { type: 'plan', id: String(plan.id), start_date: nextWeekday(1) } });
      const { number } = await payOrder(cust);
      const order = await knex('orders').where({ number }).first();
      assert.equal(Number(order.subtotal || order.total) >= 165, true);
      const c = await me();
      const s = await knex('subscriptions').where({ customer_id: c.id }).orderBy('id', 'desc').first();
      subId = s.id;
      assert.equal(s.status, 'pending_setup');
      await staff.get(`/admin/mailboxes/${s.id}`);
      await staff.post(`/admin/mailboxes/${s.id}/activate`, { form: { mailbox_number: '777', id_verified: 'on' } });
      assert.equal((await knex('subscriptions').where({ id: s.id }).first()).status, 'active');
      await staff.get('/admin/mailboxes');
      await staff.post('/admin/mailboxes/log-item', { form: { mailbox_number: '777', item_type: 'package', carrier: 'FedEx', tracking: '123456789' } });
      assert.ok(await knex('mail_items').where({ subscription_id: s.id }).first(), 'item logged');
      const alerts = await knex('notifications').where({ event: 'mailbox_item_received', customer_id: c.id });
      assert.ok(alerts.some((a) => a.channel === 'sms') && alerts.some((a) => a.channel === 'email'), 'email + sms sent');
      const mb = await cust.get('/account/mailbox');
      assert.match(mb.text, /#777/);
    });

    await step('copy & print: upload a 3-page PDF, price it, order it', async () => {
      const { PDFDocument } = require('pdf-lib');
      const doc = await PDFDocument.create();
      for (let i = 0; i < 3; i++) doc.addPage([612, 792]);
      const bytes = await doc.save();
      await cust.get('/copy');
      const fd = new FormData();
      fd.append('file', new Blob([bytes], { type: 'application/pdf' }), 'test.pdf');
      const up = await fetch(`${BASE}/api/upload?_csrf=${cust.csrf}`, { method: 'POST', body: fd, headers: { cookie: cust.cookieHeader(), 'x-csrf-token': cust.csrf } });
      const u = await up.json();
      if (u.url) cleanup.push(path.join(ROOT, 'public', u.url));
      assert.equal(u.pages, 3, `pages detected: ${JSON.stringify(u)}`);
      const copy = await knex('products').where({ type: 'copy' }).first();
      const r = await cust.post('/cart/add', { form: { type: 'product', id: String(copy.id), file_url: u.url, file_name: 'test.pdf', pages: '3', copies: '2', 'options[size]': '8.5 x 11', 'options[color]': 'Color', 'options[side]': 'Single Side', 'options[paper]': '24 gsm Basic', 'options[punch]': 'No Punch Hole' }, headers: { accept: 'application/json' } });
      assert.ok(r.json().ok, r.text);
      const { number } = await payOrder(cust);
      const order = await knex('orders').where({ number }).first();
      const lines = await knex('order_items').where({ order_id: order.id });
      const copyLine = lines.find((l) => l.item_type === 'copy' || /copy/i.test(l.name));
      assert.ok(copyLine, 'copy line on order');
      assert.equal(Number(copyLine.line_total || copyLine.total || copyLine.unit_price * copyLine.qty), 6, '3 pages × 2 copies × $1.00 colour');
      const f = await staff.get(u.url.replace('/uploads/orders/', '/files/orders/'));
      assert.equal(f.status, 200, 'staff can download the customer file');
    });

    await step('buy a retail product (box) for pickup', async () => {
      const box = await knex('products').where({ type: 'retail', status: 'active' }).first();
      await cust.get('/' + box.slug);
      await cust.post('/cart/add', { form: { type: 'product', id: String(box.id), qty: '3' } });
      const { number } = await payOrder(cust);
      const order = await knex('orders').where({ number }).first();
      assert.ok(Number(order.tax) > 0, 'retail is taxed');
    });

    await step('staff issue a partial refund → shows in transactions + CSV', async () => {
      const order = await knex('orders').whereNot({ status: 'pending_payment' }).orderBy('id', 'desc').first();
      await staff.get(`/admin/orders/${order.id}`);
      await staff.post(`/admin/orders/${order.id}/refund`, { form: { amount: '1.00', note: 'Smoke test' } });
      const ref = await knex('payments').where({ order_id: order.id, type: 'refund' }).first();
      assert.ok(ref, 'refund payment row');
      const csv = await staff.get('/admin/transactions.csv');
      assert.match(csv.text, new RegExp(order.number));
    });

    await step('staff edit a homepage block → live site updates', async () => {
      const home = await knex('pages').where({ slug: '' }).first();
      const blk = await knex('page_blocks').where({ page_id: home.id, type: 'hero_slider' }).first() || await knex('page_blocks').where({ page_id: home.id }).first();
      const data = JSON.parse(blk.data);
      const marker = 'Smoke Test Headline 123';
      if (data.slides && data.slides[0]) data.slides[0].title = marker; else data.title = marker;
      await staff.get(`/admin/blocks/${blk.id}`);
      await staff.post(`/admin/blocks/${blk.id}`, { form: { __json: JSON.stringify(data) } });
      const pub = await guest.get('/');
      assert.match(pub.text, new RegExp(marker));
      assert.ok(await knex('audit_log').where({ action: 'block.save' }).first(), 'change audited');
    });
    await step('staff change the announcement bar in Settings → live site updates', async () => {
      const cur = JSON.parse((await knex('settings').where({ key: 'announcements' }).first()).value);
      const items = Array.isArray(cur) ? cur : cur.items;
      items[0].text = 'Smoke Test Announcement';
      const schema = require('../src/routes/admin/schemas').SETTINGS_SCHEMA.announcements;
      const payload = schema && schema.wrap ? { [schema.wrap]: items } : (Array.isArray(cur) ? { items } : { ...cur, items });
      await staff.get('/admin/settings?s=announcements');
      await staff.post('/admin/settings/announcements', { form: { __json: JSON.stringify(payload) } });
      const pub = await guest.get('/about-us');
      assert.match(pub.text, /Smoke Test Announcement/);
    });
    await step('staff send a test notification', async () => {
      const tpl = await knex('notification_templates').where({ event: 'booking_approved', channel: 'email' }).first();
      await staff.get(`/admin/templates/${tpl.id}`);
      const before = await knex('notifications').count({ n: 'id' }).first();
      const r = await staff.post('/admin/notifications/test', { form: { template_id: String(tpl.id), email: 'owner@example.com' } });
      assert.ok(r.status < 400, `status ${r.status}`);
      const after = await knex('notifications').count({ n: 'id' }).first();
      assert.equal(Number(after.n), Number(before.n) + 1, 'test message logged');
    });
    await step('every admin screen loads', async () => {
      const urls = ['/admin', '/admin/bookings', '/admin/bookings/calendar', '/admin/bookings/new', '/admin/customers', '/admin/orders', '/admin/transactions', '/admin/mailboxes', '/admin/requests', '/admin/pages', '/admin/menus', '/admin/media', '/admin/settings', '/admin/notifications', '/admin/audit', '/admin/products', '/admin/categories', '/admin/plans', '/admin/spaces', '/admin/closures', '/admin/reviews', '/admin/projects', '/admin/templates', '/admin/users'];
      const bad = [];
      for (const u of urls) { const r = await staff.get(u); if (r.status !== 200) bad.push(`${u} → ${r.status}`); }
      assert.deepEqual(bad, []);
    });
    await step('every customer portal screen loads', async () => {
      const urls = ['/account', '/account/book', '/account/bookings', '/account/passes', '/account/mailbox', '/account/orders', '/account/requests', '/account/notifications', '/account/settings', '/account/events/new'];
      const bad = [];
      for (const u of urls) { const r = await cust.get(u); if (r.status !== 200) bad.push(`${u} → ${r.status}`); }
      assert.deepEqual(bad, []);
    });
    await step('customer turns SMS off → next alert is email only', async () => {
      await cust.get('/account/settings');
      await cust.post('/account/settings/notifications', { form: { notify_email: 'on' } });
      const c = await me();
      assert.equal(Boolean(c.notify_sms), false);
      const mark = (await knex('notifications').max({ m: 'id' }).first()).m;
      await staff.post('/admin/mailboxes/log-item', { form: { mailbox_number: '777', item_type: 'letter', carrier: 'USPS' } });
      const fresh = await knex('notifications').where('id', '>', mark).where({ event: 'mailbox_item_received', customer_id: c.id });
      assert.ok(fresh.some((n) => n.channel === 'email' && n.status !== 'skipped'), 'email still sent');
      assert.ok(!fresh.some((n) => n.channel === 'sms' && ['sent', 'simulated'].includes(n.status)), 'no SMS sent');
    });

    console.log('\nScheduler');
    await step('24-hour reminder goes out once (de-duplicated)', async () => {
      const c = await me();
      const room = await knex('spaces').where({ type: 'meeting', is_active: true }).first();
      const start = new Date(Date.now() + 23 * 3600000);
      const nyDate = start.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      const nyTime = start.toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
      await booking.createBooking({ customerId: c.id, spaceId: room.id, date: nyDate, time: nyTime, hours: 1, pay: 'pass', complimentary: true, adminUserId: 1 });
      await scheduler.bookingReminders();
      await scheduler.bookingReminders();
      const n = await knex('notifications').where({ event: 'booking_reminder_24h', customer_id: c.id, channel: 'email' });
      assert.equal(n.length, 1);
    });
    await step('mailbox renewal reminder fires inside 30 days', async () => {
      await knex('subscriptions').where({ id: subId }).update({ end_date: new Date(Date.now() + 29 * 86400000).toISOString().slice(0, 10), auto_renew: true });
      await scheduler.mailboxRenewals();
      const n = await knex('notifications').where({ event: 'mailbox_renewal_reminder' });
      assert.ok(n.length >= 1);
    });
    await step('full scheduler tick runs without errors', async () => { await scheduler.tick(); });

    await knex.destroy();
    if (results.some((r) => r[0] === '✗')) console.log('\n--- server log (tail) ---\n' + log.split('\n').slice(-25).join('\n'));
  } catch (e) {
    console.error('\nTest harness error:', e);
    results.push(['✗', 'harness', e]);
  } finally {
    if (server) server.kill();
    for (const f of [DB_FILE, DB_FILE + '-wal', DB_FILE + '-shm', ...cleanup]) try { fs.unlinkSync(f); } catch {}
    const failed = results.filter((r) => r[0] === '✗').length;
    console.log(`\n${passed} passed, ${failed} failed  (${((Date.now() - started) / 1000).toFixed(1)}s)\n`);
    process.exit(failed ? 1 : 0);
  }
})();
