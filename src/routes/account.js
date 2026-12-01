const express = require('express');
const { knex, insert, nowIso, parseJson, getSetting } = require('../db');
const { requireCustomer, flash, hash, verify } = require('../lib/auth');
const { DateTime, TZ, ref, render, round2, money } = require('../lib/util');
const booking = require('../lib/booking');
const { notifyCustomer, notifyAdmins } = require('../lib/notify');
const { decorateSpace } = require('../lib/content');
const { planLabel } = require('../lib/orders');
const shop = require('./shop');

const router = express.Router();
router.use(requireCustomer);
router.use((req, res, next) => { res.locals.portal = true; next(); });

const wantsJson = (req) => req.xhr || (req.get('accept') || '').includes('application/json') || req.is('application/json');
const fail = (req, res, e, back) => {
  if (!e.userFacing) throw e;
  if (wantsJson(req)) return res.status(400).json({ error: e.message, code: e.code });
  flash(req, 'error', e.message);
  return res.redirect(back);
};

async function upcoming(customerId, limit = 50) {
  return knex('bookings as b').join('spaces as s', 's.id', 'b.space_id').where('b.customer_id', customerId)
    .whereIn('b.status', ['pending', 'approved', 'awaiting_payment', 'inquiry', 'quoted']).where('b.end_at', '>=', nowIso())
    .orderBy('b.start_at').limit(limit).select('b.*', 's.name as space_name', 's.slug as space_slug', 's.images as space_images', 's.type as space_type');
}

// ---------- dashboard ----------
router.get('/', async (req, res, next) => {
  try {
    const c = req.customer;
    const [wallet, next3, subs, items, notes, orders] = await Promise.all([
      booking.wallet(c.id), upcoming(c.id, 4),
      knex('subscriptions').where({ customer_id: c.id }).whereIn('status', ['active', 'pending_setup']).orderBy('end_date'),
      knex('mail_items').where({ customer_id: c.id, status: 'awaiting_pickup' }).orderBy('received_at', 'desc'),
      knex('notifications').where({ customer_id: c.id, channel: 'inapp' }).orderBy('id', 'desc').limit(6),
      knex('orders').where({ customer_id: c.id }).whereNot({ status: 'pending_payment' }).orderBy('id', 'desc').limit(3),
    ]);
    for (const s of subs) s.days_left = Math.round(DateTime.fromISO(s.end_date, { zone: TZ }).diff(DateTime.now().setZone(TZ).startOf('day'), 'days').days);
    res.render('account/dashboard.njk', { title: 'My Account', wallet, next3, subs, items, notes, orders });
  } catch (e) {
    next(e);
  }
});

// ---------- booking wizard ----------
router.get('/book', async (req, res, next) => {
  try {
    const spaces = (await knex('spaces').where({ is_active: true, is_bookable: true }).orderBy('sort_order')).map(decorateSpace);
    const wallet = await booking.wallet(req.customer.id);
    const R = await booking.rules();
    const reschedule = req.query.reschedule ? await knex('bookings').where({ ref: req.query.reschedule, customer_id: req.customer.id }).first() : null;
    res.render('account/book.njk', {
      title: 'Book a Space', spaces, wallet, rules: R, reschedule,
      preselect: { space: req.query.space || (reschedule ? (spaces.find((s) => s.id === reschedule.space_id) || {}).slug : ''), category: req.query.category || '' },
    });
  } catch (e) {
    next(e);
  }
});

router.get('/api/availability', async (req, res, next) => {
  try {
    const space = await knex('spaces').where({ id: Number(req.query.space), is_active: true }).first();
    if (!space) return res.status(404).json({ error: 'Space not found' });
    const hours = Math.max(0.5, Number(req.query.hours || 1));
    res.json(await slotsWithExclusion(space, String(req.query.date), hours, req.query.exclude ? String(req.query.exclude) : null, req.customer.id));
  } catch (e) {
    next(e);
  }
});

// when rescheduling, the customer's own booking must not block its own slot
async function slotsWithExclusion(space, date, hours, excludeRef, customerId) {
  const b = excludeRef ? await knex('bookings').where({ ref: excludeRef, customer_id: customerId }).first() : null;
  return booking.slotsFor(space, date, hours, b ? b.id : null);
}

router.get('/api/days', async (req, res) => {
  const R = await booking.rules();
  const start = DateTime.now().setZone(TZ).startOf('day');
  const closures = await knex('closures').where('end_at', '>', start.toUTC().toISO());
  const days = [];
  for (let i = 0; i <= R.max_advance_days; i++) {
    const d = start.plus({ days: i });
    const h = booking.hoursFor(d, R);
    const fullClosure = closures.find((c) => !c.space_id && c.start_at <= d.startOf('day').toUTC().toISO() && c.end_at >= d.endOf('day').toUTC().toISO());
    days.push({ date: d.toISODate(), open: Boolean(h) && !fullClosure, reason: fullClosure ? fullClosure.reason : null });
  }
  res.json({ days });
});

router.post('/book', async (req, res, next) => {
  try {
    const b = req.body;
    if (b.reschedule) {
      const existing = await knex('bookings').where({ ref: b.reschedule, customer_id: req.customer.id }).first();
      if (!existing) throw Object.assign(new Error('Booking not found.'), { userFacing: true });
      if (Number(b.space_id) !== existing.space_id) throw Object.assign(new Error('To change the room, cancel this booking and book the new room — your credit is returned when you cancel 48+ hours ahead.'), { userFacing: true });
      await booking.reschedule(existing.id, { date: b.date, time: b.time, hours: b.hours });
      const out = { ok: true, ref: existing.ref, redirect: `/account/bookings/${existing.ref}?rescheduled=1` };
      return wantsJson(req) ? res.json(out) : res.redirect(out.redirect);
    }
    const r = await booking.createBooking({
      customerId: req.customer.id, spaceId: Number(b.space_id), date: b.date, time: b.time, hours: Number(b.hours), passHours: Number(b.pass_hours || 8),
      guests: Number(b.guests || 0), notes: b.notes, pay: b.pay === 'paid' ? 'paid' : 'pass',
    });
    let redirect = `/account/bookings/${r.ref}?new=1`;
    if (r.status === 'awaiting_payment') {
      await shop.addItem(req, { type: 'booking', id: r.id, qty: 1 });
      redirect = '/checkout';
    }
    const out = { ok: true, ref: r.ref, status: r.status, redirect };
    return wantsJson(req) ? res.json(out) : res.redirect(redirect);
  } catch (e) {
    if (e.userFacing) return fail(req, res, e, '/account/book');
    next(e);
  }
});

// ---------- bookings ----------
router.get('/bookings', async (req, res, next) => {
  try {
    const tab = req.query.tab || 'upcoming';
    const q = knex('bookings as b').leftJoin('spaces as s', 's.id', 'b.space_id').where('b.customer_id', req.customer.id).select('b.*', 's.name as space_name', 's.slug as space_slug', 's.images as space_images', 's.type as space_type');
    if (tab === 'upcoming') q.whereIn('b.status', ['pending', 'approved', 'awaiting_payment', 'inquiry', 'quoted']).where('b.end_at', '>=', nowIso()).orderBy('b.start_at');
    else if (tab === 'past') q.whereIn('b.status', ['completed', 'no_show', 'approved']).where('b.end_at', '<', nowIso()).orderBy('b.start_at', 'desc');
    else q.whereIn('b.status', ['cancelled', 'declined']).orderBy('b.start_at', 'desc');
    const counts = {
      upcoming: (await upcoming(req.customer.id, 500)).length,
    };
    res.render('account/bookings.njk', { title: 'My Bookings', bookings: await q, tab, counts });
  } catch (e) {
    next(e);
  }
});

async function ownBooking(req) {
  return knex('bookings').where({ ref: req.params.ref, customer_id: req.customer.id }).first();
}

router.get('/bookings/:ref', async (req, res, next) => {
  try {
    const b = await ownBooking(req);
    if (!b) return next();
    const space = decorateSpace(await knex('spaces').where({ id: b.space_id }).first());
    const R = await booking.rules();
    const hoursUntil = DateTime.fromISO(b.start_at).diffNow('hours').hours;
    const allocations = await knex('booking_allocations as a').join('customer_passes as p', 'p.id', 'a.pass_id').where('a.booking_id', b.id).select('a.units', 'p.name', 'p.category');
    const history = await knex('notifications').where({ customer_id: req.customer.id, related_type: 'booking', related_id: b.id }).whereIn('channel', ['email', 'sms']).orderBy('id', 'desc');
    res.render('account/booking.njk', {
      title: `Booking ${b.ref}`, b, space, rules: R, hoursUntil, allocations, history,
      canChange: ['pending', 'approved'].includes(b.status) && hoursUntil >= R.cancel_window_hours && b.category !== 'event',
      canCancel: ['pending', 'approved', 'awaiting_payment', 'inquiry', 'quoted'].includes(b.status) && hoursUntil > 0,
      freeCancel: hoursUntil >= R.cancel_window_hours || ['pending', 'awaiting_payment', 'inquiry'].includes(b.status),
      isNew: req.query.new, rescheduled: req.query.rescheduled,
    });
  } catch (e) {
    next(e);
  }
});

router.post('/bookings/:ref/cancel', async (req, res, next) => {
  try {
    const b = await ownBooking(req);
    if (!b) return next();
    const r = await booking.cancel(b.id, { by: 'customer', reason: req.body.reason || 'Cancelled by customer' });
    flash(req, 'success', r.refundable ? 'Booking cancelled — your credit has been returned.' : 'Booking cancelled. As it was inside 48 hours, it is non-refundable.');
    res.redirect(`/account/bookings/${b.ref}`);
  } catch (e) {
    if (e.userFacing) return fail(req, res, e, `/account/bookings/${req.params.ref}`);
    next(e);
  }
});

router.post('/bookings/:ref/pay', async (req, res, next) => {
  try {
    const b = await ownBooking(req);
    if (!b) return next();
    const kind = req.body.kind === 'balance' ? 'event_balance' : 'event_deposit';
    if (kind === 'event_deposit' && b.status !== 'quoted') throw Object.assign(new Error('There is no deposit due on this booking.'), { userFacing: true });
    if (kind === 'event_balance' && (!b.deposit_paid_at || b.balance_paid_at)) throw Object.assign(new Error('There is no balance due on this booking.'), { userFacing: true });
    await shop.addItem(req, { type: kind, id: b.id, qty: 1 });
    res.redirect('/checkout');
  } catch (e) {
    if (e.userFacing) return fail(req, res, e, `/account/bookings/${req.params.ref}`);
    next(e);
  }
});

router.get('/bookings/:ref/calendar.ics', async (req, res, next) => {
  const b = await ownBooking(req);
  if (!b) return next();
  const space = await knex('spaces').where({ id: b.space_id }).first();
  const f = (iso) => DateTime.fromISO(iso).toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'");
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//1HomeOffice//Bookings//EN', 'BEGIN:VEVENT', `UID:${b.ref}@1homeoffice.com`, `DTSTAMP:${f(nowIso())}`,
    `DTSTART:${f(b.start_at)}`, `DTEND:${f(b.end_at)}`, `SUMMARY:${space.name} — 1HomeOffice`, `LOCATION:245 8th Avenue\\, New York\\, NY 10011`,
    `DESCRIPTION:Booking ${b.ref}. Manage: ${res.locals.appUrl}/account/bookings/${b.ref}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  res.set('Content-Type', 'text/calendar').set('Content-Disposition', `attachment; filename="${b.ref}.ics"`).send(ics);
});

// ---------- event inquiries from the portal ----------
router.get('/events/new', async (req, res) => {
  const spaces = await knex('spaces').where({ is_active: true, type: 'event' }).orderBy('sort_order');
  res.render('account/event.njk', { title: 'Plan an Event', spaces });
});
router.post('/events', async (req, res, next) => {
  try {
    const b = req.body;
    const r = await booking.createEventInquiry({ customerId: req.customer.id, spaceId: Number(b.space_id), date: b.date, time: b.time, hours: b.hours, guests: b.guests, notes: b.notes });
    flash(req, 'success', 'Inquiry sent! We’ll reply with availability and a quote within one business day.');
    res.redirect(`/account/bookings/${r.ref}`);
  } catch (e) {
    if (e.userFacing) return fail(req, res, e, '/account/events/new');
    next(e);
  }
});

// ---------- wallet ----------
router.get('/passes', async (req, res, next) => {
  try {
    const wallet = await booking.wallet(req.customer.id);
    const transferred = await knex('customer_passes').where({ transferred_from: req.customer.id }).orWhere((w) => w.where({ customer_id: req.customer.id, status: 'transferred' }));
    const plans = await knex('plans').where({ kind: 'pass', is_active: true }).orderBy('sort_order');
    res.render('account/passes.njk', { title: 'My Passes', wallet, transferred, plans });
  } catch (e) {
    next(e);
  }
});

/** Spaces Policy §9 — an untouched pack can be assigned to someone the purchaser refers. */
router.post('/passes/:id/transfer', async (req, res, next) => {
  try {
    const pass = await knex('customer_passes').where({ id: Number(req.params.id), customer_id: req.customer.id }).first();
    if (!pass) return next();
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!pass.is_transferable) throw Object.assign(new Error('Only multi-day and multi-hour packs can be transferred.'), { userFacing: true });
    if (Number(pass.units_used) > 0 || pass.status !== 'active') throw Object.assign(new Error('Once any part of a pack has been used it can no longer be transferred.'), { userFacing: true });
    const to = await knex('customers').where({ email }).first();
    if (!to) throw Object.assign(new Error(`There’s no 1HomeOffice account for ${email} yet. Ask them to create a free account, then try again.`), { userFacing: true });
    if (to.id === req.customer.id) throw Object.assign(new Error('That’s your own account.'), { userFacing: true });
    await knex.transaction(async (trx) => {
      await trx('customer_passes').where({ id: pass.id }).update({ status: 'transferred', transferred_to: to.id, transferred_at: nowIso(), updated_at: nowIso() });
      await insert('customer_passes', { customer_id: to.id, plan_id: pass.plan_id, order_id: pass.order_id, category: pass.category, name: pass.name, unit: pass.unit, hours_per_unit: pass.hours_per_unit, units_total: pass.units_total, units_used: 0, is_transferable: false, status: 'active', transferred_from: req.customer.id, note: `Transferred from ${req.customer.email}` }, trx);
      await trx('customers').where({ id: to.id }).whereNull('referred_by').update({ referred_by: req.customer.id });
    });
    const from_name = `${req.customer.first_name} ${req.customer.last_name || ''}`.trim();
    await notifyCustomer('pass_transferred_in', { customer: to, vars: { from_name, pass_name: pass.name } });
    await notifyCustomer('pass_transferred_out', { customer: req.customer, vars: { pass_name: pass.name, to_email: email } });
    flash(req, 'success', `${pass.name} has been transferred to ${email}.`);
    res.redirect('/account/passes');
  } catch (e) {
    if (e.userFacing) return fail(req, res, e, '/account/passes');
    next(e);
  }
});

// ---------- mailbox ----------
router.get('/mailbox', async (req, res, next) => {
  try {
    const subs = await knex('subscriptions as s').leftJoin('plans as p', 'p.id', 's.plan_id').where('s.customer_id', req.customer.id).orderBy('s.id', 'desc').select('s.*', 'p.name as plan_name', 'p.category as plan_category', 'p.price as plan_price');
    const fmt = ((await getSetting('mailbox')) || {}).address_format || '245 8th Avenue, #{{box}}, New York, NY 10011';
    for (const s of subs) {
      s.address = s.mailbox_number ? render(fmt, { box: s.mailbox_number }) : null;
      s.days_left = Math.round(DateTime.fromISO(s.end_date, { zone: TZ }).diff(DateTime.now().setZone(TZ).startOf('day'), 'days').days);
      s.items = await knex('mail_items').where({ subscription_id: s.id }).orderBy('received_at', 'desc').limit(30);
      s.names = parseJson(s.authorized_names, []);
    }
    const plans = await knex('plans').where({ kind: 'mailbox', is_active: true }).orderBy('sort_order');
    res.render('account/mailbox.njk', { title: 'My Mailbox', subs, plans });
  } catch (e) {
    next(e);
  }
});

async function ownSub(req) {
  return knex('subscriptions').where({ id: Number(req.params.id), customer_id: req.customer.id }).first();
}

router.post('/mailbox/:id/auto-renew', async (req, res, next) => {
  const s = await ownSub(req);
  if (!s) return next();
  await knex('subscriptions').where({ id: s.id }).update({ auto_renew: req.body.auto_renew === 'on', updated_at: nowIso() });
  flash(req, 'success', req.body.auto_renew === 'on' ? 'Renewal reminders are on.' : 'Auto-renew turned off — we’ll still remind you before the end date.');
  res.redirect('/account/mailbox');
});

router.post('/mailbox/:id/renew', async (req, res, next) => {
  try {
    const s = await ownSub(req);
    if (!s) return next();
    const planId = Number(req.body.plan_id || s.plan_id);
    const start = DateTime.fromISO(s.end_date, { zone: TZ }).plus({ days: 1 });
    const today = DateTime.now().setZone(TZ).startOf('day');
    await shop.addItem(req, { type: 'plan', id: planId, qty: 1, start_date: (start < today ? today : start).toISODate(), business_name: s.business_name, renew_of: s.id });
    res.redirect('/checkout');
  } catch (e) {
    next(e);
  }
});

router.post('/mailbox/:id/names', async (req, res, next) => {
  const s = await ownSub(req);
  if (!s) return next();
  const names = String(req.body.names || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 6);
  await knex('subscriptions').where({ id: s.id }).update({ authorized_names: JSON.stringify(names), updated_at: nowIso() });
  flash(req, 'success', 'Authorized pickup names saved.');
  res.redirect('/account/mailbox');
});

router.post('/mailbox/:id/forward', async (req, res, next) => {
  try {
    const s = await ownSub(req);
    if (!s) return next();
    const rr = ref('RQ');
    const id = await insert('requests', { ref: rr, type: 'forwarding', customer_id: req.customer.id, name: `${req.customer.first_name} ${req.customer.last_name || ''}`, email: req.customer.email, phone: req.customer.phone, status: 'new', data: JSON.stringify({ mailbox: s.mailbox_number, address: req.body.address, items: req.body.items || 'All waiting items', speed: req.body.speed || 'Standard' }) });
    await notifyCustomer('request_received', { customer: req.customer, vars: { request_ref: rr, request_type: 'forwarding request', request_summary: `Forward to: ${req.body.address}` }, related: { type: 'request', id } });
    await notifyAdmins('admin_new_request', { vars: { request_ref: rr, request_type: 'forwarding request', customer_name: req.customer.first_name, customer_email: req.customer.email, customer_phone: req.customer.phone || '', request_summary: `Mailbox #${s.mailbox_number} → ${req.body.address}` }, related: { type: 'request', id } });
    flash(req, 'success', 'Forwarding request sent — we’ll confirm the shipping cost before anything goes out.');
    res.redirect('/account/mailbox');
  } catch (e) {
    next(e);
  }
});

// ---------- orders, requests, notifications ----------
router.get('/orders', async (req, res) => {
  const orders = await knex('orders').where({ customer_id: req.customer.id }).orderBy('id', 'desc');
  res.render('account/orders.njk', { title: 'My Orders', orders });
});
router.get('/orders/:number', async (req, res, next) => {
  const order = await knex('orders').where({ number: req.params.number, customer_id: req.customer.id }).first();
  if (!order) return next();
  const items = await knex('order_items').where({ order_id: order.id });
  const pays = await knex('payments').where({ order_id: order.id }).orderBy('id');
  res.render('account/order.njk', { title: `Order ${order.number}`, order, items, pays });
});
router.get('/requests', async (req, res) => {
  const requests = await knex('requests').where({ customer_id: req.customer.id }).orderBy('id', 'desc');
  res.render('account/requests.njk', { title: 'My Requests', requests });
});
router.get('/notifications', async (req, res) => {
  const notes = await knex('notifications').where({ customer_id: req.customer.id }).orderBy('id', 'desc').limit(100);
  await knex('notifications').where({ customer_id: req.customer.id, channel: 'inapp' }).whereNull('read_at').update({ read_at: nowIso() });
  res.render('account/notifications.njk', { title: 'Notifications', notes });
});

// ---------- settings ----------
router.get('/settings', (req, res) => res.render('account/settings.njk', { title: 'Account Settings' }));
router.post('/settings/profile', async (req, res) => {
  const b = req.body;
  if (!b.first_name) {
    flash(req, 'error', 'First name is required.');
    return res.redirect('/account/settings');
  }
  await knex('customers').where({ id: req.customer.id }).update({
    first_name: b.first_name, last_name: b.last_name || null, phone: b.phone || null, company: b.company || null,
    address_line1: b.address_line1 || null, address_line2: b.address_line2 || null, city: b.city || null, state: b.state || null, zip: b.zip || null, updated_at: nowIso(),
  });
  flash(req, 'success', 'Profile saved.');
  res.redirect('/account/settings');
});
router.post('/settings/notifications', async (req, res) => {
  const b = req.body;
  await knex('customers').where({ id: req.customer.id }).update({ notify_email: b.notify_email === 'on', notify_sms: b.notify_sms === 'on', notify_marketing: b.notify_marketing === 'on', whatsapp_opt_in: b.whatsapp_opt_in === 'on', updated_at: nowIso() });
  flash(req, 'success', 'Notification preferences saved.');
  res.redirect('/account/settings#notifications');
});
router.post('/settings/password', async (req, res) => {
  if (!(await verify(req.body.current, req.customer.password_hash))) flash(req, 'error', 'Your current password is incorrect.');
  else if (!req.body.password || req.body.password.length < 8) flash(req, 'error', 'New password must be at least 8 characters.');
  else {
    await knex('customers').where({ id: req.customer.id }).update({ password_hash: await hash(req.body.password), updated_at: nowIso() });
    flash(req, 'success', 'Password changed.');
  }
  res.redirect('/account/settings#password');
});

module.exports = router;
