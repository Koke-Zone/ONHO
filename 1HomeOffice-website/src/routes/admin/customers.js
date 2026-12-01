const express = require('express');
const { knex, insert, nowIso } = require('../../db');
const { flash, hash } = require('../../lib/auth');
const { round2, randomToken } = require('../../lib/util');
const booking = require('../../lib/booking');
const { sendCustom } = require('../../lib/notify');
const { audit } = require('../../lib/audit');

const router = express.Router();
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (!e.userFacing) return next(e);
    flash(req, 'error', e.message);
    res.redirect(req.get('referer') || '/admin/customers');
  }
};
const err = (m) => Object.assign(new Error(m), { userFacing: true });

router.get('/', handle(async (req, res) => {
  const q = (req.query.q || '').trim();
  const rows = await knex('customers as c')
    .modify((w) => { if (q) w.where((x) => x.where('c.email', 'like', `%${q}%`).orWhere('c.first_name', 'like', `%${q}%`).orWhere('c.last_name', 'like', `%${q}%`).orWhere('c.phone', 'like', `%${q}%`).orWhere('c.company', 'like', `%${q}%`)); })
    .select('c.*')
    .select(knex.raw('(select count(*) from bookings b where b.customer_id = c.id) as bookings_count'))
    .select(knex.raw("(select coalesce(sum(o.total),0) from orders o where o.customer_id = c.id and o.status not in ('pending_payment','cancelled')) as spend"))
    .orderBy('c.id', 'desc').limit(300);
  res.render('admin/customers/index.njk', { title: 'Customers', rows, q });
}));

router.get('/new', (req, res) => res.render('admin/customers/form.njk', { title: 'New Customer', c: {} }));

router.post('/new', handle(async (req, res) => {
  const b = req.body;
  const email = String(b.email || '').trim().toLowerCase();
  if (!b.first_name || !/^\S+@\S+\.\S+$/.test(email)) throw err('First name and a valid email are required.');
  if (await knex('customers').where({ email }).first()) throw err('A customer with that email already exists.');
  const id = await insert('customers', { first_name: b.first_name, last_name: b.last_name || null, email, phone: b.phone || null, company: b.company || null, password_hash: await hash(randomToken(12)), notify_sms: Boolean(b.phone), admin_notes: b.admin_notes || null });
  await audit(req, 'customer.create', 'customer', id);
  flash(req, 'success', 'Customer created. They can set a password with “Forgot password” on the sign-in page.');
  res.redirect(`/admin/customers/${id}`);
}));

router.get('/:id', handle(async (req, res, next) => {
  const c = await knex('customers').where({ id: Number(req.params.id) }).first();
  if (!c) return next();
  const [wallet, bookings, orders, subs, notes, requests, plans] = await Promise.all([
    booking.wallet(c.id),
    knex('bookings as b').leftJoin('spaces as s', 's.id', 'b.space_id').where('b.customer_id', c.id).orderBy('b.start_at', 'desc').limit(50).select('b.*', 's.name as space_name'),
    knex('orders').where({ customer_id: c.id }).orderBy('id', 'desc').limit(50),
    knex('subscriptions').where({ customer_id: c.id }).orderBy('id', 'desc'),
    knex('notifications').where({ customer_id: c.id }).orderBy('id', 'desc').limit(40),
    knex('requests').where({ customer_id: c.id }).orderBy('id', 'desc'),
    knex('plans').where({ kind: 'pass', is_active: true }).orderBy('sort_order'),
  ]);
  res.render('admin/customers/show.njk', { title: `${c.first_name} ${c.last_name || ''}`, c, wallet, bookings, orders, subs, notes, requests, plans });
}));

router.get('/:id/edit', handle(async (req, res, next) => {
  const c = await knex('customers').where({ id: Number(req.params.id) }).first();
  if (!c) return next();
  res.render('admin/customers/form.njk', { title: `Edit ${c.first_name}`, c });
}));

router.post('/:id/edit', handle(async (req, res) => {
  const b = req.body;
  const id = Number(req.params.id);
  const email = String(b.email || '').trim().toLowerCase();
  const dupe = await knex('customers').where({ email }).whereNot({ id }).first();
  if (dupe) throw err('Another customer already uses that email.');
  await knex('customers').where({ id }).update({
    first_name: b.first_name, last_name: b.last_name || null, email, phone: b.phone || null, company: b.company || null, status: b.status === 'suspended' ? 'suspended' : 'active',
    notify_email: b.notify_email === 'on', notify_sms: b.notify_sms === 'on', admin_notes: b.admin_notes || null, updated_at: nowIso(),
  });
  await audit(req, 'customer.update', 'customer', id);
  flash(req, 'success', 'Customer saved.');
  res.redirect(`/admin/customers/${id}`);
}));

/** Grant a pass (e.g. walk-in sale paid at the counter, goodwill credit, third-party platform booking). */
router.post('/:id/grant-pass', handle(async (req, res) => {
  const c = await knex('customers').where({ id: Number(req.params.id) }).first();
  const pl = await knex('plans').where({ id: Number(req.body.plan_id) }).first();
  if (!c || !pl) throw err('Choose a pass.');
  const id = await insert('customer_passes', { customer_id: c.id, plan_id: pl.id, category: pl.category, name: pl.name, unit: pl.unit, hours_per_unit: pl.unit === 'day' ? pl.hours_per_unit || 8 : null, units_total: pl.units, units_used: 0, is_transferable: Boolean(pl.is_transferable), status: 'active', note: req.body.note || 'Granted by staff' });
  if (req.body.record_payment === 'on') {
    await insert('payments', { customer_id: c.id, provider: 'manual', type: 'charge', amount: pl.price, status: 'succeeded', method_label: req.body.method || 'In store', admin_user_id: req.admin.id, note: `${pl.name} (${pl.category}) sold in store` });
  }
  await audit(req, 'pass.grant', 'customer', c.id, { pass_id: id, plan: pl.code, paid: req.body.record_payment === 'on' });
  flash(req, 'success', `${pl.name} added to ${c.first_name}’s wallet.`);
  res.redirect(`/admin/customers/${c.id}#wallet`);
}));

router.post('/:id/passes/:pid/adjust', handle(async (req, res) => {
  const p = await knex('customer_passes').where({ id: Number(req.params.pid), customer_id: Number(req.params.id) }).first();
  if (!p) throw err('Pass not found.');
  const delta = Number(req.body.delta);
  if (!delta) throw err('Enter a positive or negative number.');
  const total = round2(Number(p.units_total) + delta);
  if (total < Number(p.units_used)) throw err('You can’t remove units that have already been used.');
  await knex('customer_passes').where({ id: p.id }).update({ units_total: total, status: total > Number(p.units_used) ? 'active' : 'exhausted', note: req.body.note || p.note, updated_at: nowIso() });
  await audit(req, 'pass.adjust', 'customer', p.customer_id, { pass_id: p.id, delta, note: req.body.note });
  flash(req, 'success', 'Pass balance adjusted.');
  res.redirect(`/admin/customers/${p.customer_id}#wallet`);
}));

router.post('/:id/message', handle(async (req, res) => {
  const c = await knex('customers').where({ id: Number(req.params.id) }).first();
  if (!req.body.body) throw err('Write a message first.');
  const r = await sendCustom(c, { channel: req.body.channel === 'sms' ? 'sms' : 'email', subject: req.body.subject || 'A message from 1HomeOffice', body: req.body.body, adminUserId: req.admin.id });
  await audit(req, 'customer.message', 'customer', c.id, { channel: req.body.channel });
  flash(req, r.status === 'failed' ? 'error' : 'success', r.status === 'failed' ? `Not sent: ${r.error}` : `Message ${r.status === 'simulated' ? 'logged (demo mode)' : 'sent'}.`);
  res.redirect(`/admin/customers/${c.id}#messages`);
}));

module.exports = router;
