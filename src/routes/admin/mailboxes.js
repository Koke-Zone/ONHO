const express = require('express');
const { knex, insert, nowIso, getSetting, parseJson } = require('../../db');
const { flash } = require('../../lib/auth');
const { DateTime, TZ, render, fmtDate } = require('../../lib/util');
const { notifyCustomer } = require('../../lib/notify');
const { audit } = require('../../lib/audit');

const router = express.Router();
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (!e.userFacing) return next(e);
    flash(req, 'error', e.message);
    res.redirect(req.get('referer') || '/admin/mailboxes');
  }
};
const err = (m) => Object.assign(new Error(m), { userFacing: true });

router.get('/', handle(async (req, res) => {
  const f = { status: req.query.status || '', q: (req.query.q || '').trim() };
  const q = knex('subscriptions as s').join('customers as c', 'c.id', 's.customer_id').leftJoin('plans as p', 'p.id', 's.plan_id')
    .select('s.*', 'c.first_name', 'c.last_name', 'c.email', 'c.phone', 'p.name as plan_name')
    .select(knex.raw("(select count(*) from mail_items m where m.subscription_id = s.id and m.status = 'awaiting_pickup') as waiting"))
    .orderBy('s.status', 'desc').orderBy('s.end_date');
  if (f.status) q.where('s.status', f.status);
  if (f.q) q.where((w) => w.where('s.mailbox_number', f.q).orWhere('c.last_name', 'like', `%${f.q}%`).orWhere('c.first_name', 'like', `%${f.q}%`).orWhere('s.business_name', 'like', `%${f.q}%`).orWhere('c.email', 'like', `%${f.q}%`));
  const rows = await q;
  const today = DateTime.now().setZone(TZ).startOf('day');
  for (const r of rows) r.days_left = Math.round(DateTime.fromISO(r.end_date, { zone: TZ }).diff(today, 'days').days);
  const waiting = await knex('mail_items as m').join('subscriptions as s', 's.id', 'm.subscription_id').join('customers as c', 'c.id', 'm.customer_id').where('m.status', 'awaiting_pickup').orderBy('m.received_at', 'desc').select('m.*', 's.mailbox_number', 'c.first_name', 'c.last_name');
  res.render('admin/mailboxes/index.njk', { title: 'Mailboxes', rows, f, waiting });
}));

router.get('/:id', handle(async (req, res, next) => {
  const s = await knex('subscriptions as s').join('customers as c', 'c.id', 's.customer_id').leftJoin('plans as p', 'p.id', 's.plan_id').where('s.id', Number(req.params.id)).select('s.*', 'c.first_name', 'c.last_name', 'c.email', 'c.phone', 'p.name as plan_name', 'p.category').first();
  if (!s) return next();
  const items = await knex('mail_items').where({ subscription_id: s.id }).orderBy('received_at', 'desc');
  const fmt = ((await getSetting('mailbox')) || {}).address_format;
  res.render('admin/mailboxes/show.njk', { title: `Mailbox ${s.mailbox_number ? '#' + s.mailbox_number : '(setup)'}`, s, items, names: parseJson(s.authorized_names, []), address: s.mailbox_number ? render(fmt, { box: s.mailbox_number }) : null });
}));

router.post('/:id/activate', handle(async (req, res) => {
  const s = await knex('subscriptions').where({ id: Number(req.params.id) }).first();
  const box = String(req.body.mailbox_number || '').trim();
  if (!box) throw err('Assign a mailbox number.');
  const clash = await knex('subscriptions').where({ mailbox_number: box }).whereIn('status', ['active', 'pending_setup']).whereNot({ id: s.id }).first();
  if (clash) throw err(`Box #${box} is already assigned to another active subscription.`);
  if (req.body.id_verified !== 'on') throw err('Confirm the government ID (and USPS Form 1583) has been verified.');
  await knex('subscriptions').where({ id: s.id }).update({ mailbox_number: box, status: 'active', id_verified_at: nowIso(), business_name: req.body.business_name || s.business_name, updated_at: nowIso() });
  const c = await knex('customers').where({ id: s.customer_id }).first();
  const fmt = ((await getSetting('mailbox')) || {}).address_format;
  await notifyCustomer('mailbox_activated', { customer: c, vars: { mailbox_number: box, mailing_address: render(fmt, { box }) }, related: { type: 'subscription', id: s.id }, dedupe: `sub:${s.id}:activated:${box}` });
  await audit(req, 'mailbox.activate', 'subscription', s.id, { box });
  flash(req, 'success', `Mailbox #${box} activated — ${c.first_name} has been emailed and texted their address.`);
  res.redirect(`/admin/mailboxes/${s.id}`);
}));

router.post('/:id/update', handle(async (req, res) => {
  const b = req.body;
  const s = await knex('subscriptions').where({ id: Number(req.params.id) }).first();
  await knex('subscriptions').where({ id: s.id }).update({ end_date: b.end_date || s.end_date, status: ['active', 'expired', 'cancelled', 'pending_setup'].includes(b.status) ? b.status : s.status, auto_renew: b.auto_renew === 'on', updated_at: nowIso() });
  await audit(req, 'mailbox.update', 'subscription', s.id, { end_date: b.end_date, status: b.status });
  flash(req, 'success', 'Subscription updated.');
  res.redirect(`/admin/mailboxes/${s.id}`);
}));

/** Log an incoming letter/package → customer gets "Package Received" by email + SMS + in-app. */
router.post('/log-item', handle(async (req, res) => {
  const b = req.body;
  const s = b.subscription_id ? await knex('subscriptions').where({ id: Number(b.subscription_id) }).first() : await knex('subscriptions').where({ mailbox_number: String(b.mailbox_number || '').trim() }).whereIn('status', ['active', 'expired']).orderBy('id', 'desc').first();
  if (!s) throw err(`No mailbox #${b.mailbox_number} found.`);
  const id = await insert('mail_items', { subscription_id: s.id, customer_id: s.customer_id, item_type: b.item_type || 'package', carrier: b.carrier || null, tracking: b.tracking || null, received_at: nowIso(), status: 'awaiting_pickup', notes: b.notes || null, logged_by: req.admin.id });
  const c = await knex('customers').where({ id: s.customer_id }).first();
  if (b.notify !== 'off') {
    await notifyCustomer('mailbox_item_received', { customer: c, vars: { mailbox_number: s.mailbox_number, item_type: (b.item_type || 'package').replace('_', ' '), carrier_text: b.carrier ? ` from ${b.carrier}` : '' }, related: { type: 'mail_item', id } });
  }
  await audit(req, 'mailbox.log_item', 'subscription', s.id, { item: id, carrier: b.carrier });
  flash(req, 'success', `Logged for box #${s.mailbox_number} — ${c.first_name} has been notified.`);
  res.redirect(req.get('referer') || '/admin/mailboxes');
}));

router.post('/items/:id/picked-up', handle(async (req, res) => {
  await knex('mail_items').where({ id: Number(req.params.id) }).update({ status: req.body.status === 'forwarded' ? 'forwarded' : 'picked_up', picked_up_at: nowIso(), updated_at: nowIso() });
  await audit(req, 'mailbox.item_out', 'mail_item', Number(req.params.id), { status: req.body.status });
  flash(req, 'success', 'Item checked out.');
  res.redirect(req.get('referer') || '/admin/mailboxes');
}));

module.exports = router;
