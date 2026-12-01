const express = require('express');
const path = require('path');
const fs = require('fs');
const { knex, nowIso, parseJson, insert } = require('../../db');
const { flash, hash } = require('../../lib/auth');
const { sendCustom } = require('../../lib/notify');
const { randomToken } = require('../../lib/util');
const booking = require('../../lib/booking');
const { audit } = require('../../lib/audit');
const { ROOT } = require('../../lib/uploads');

const router = express.Router();
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (!e.userFacing) return next(e);
    flash(req, 'error', e.message);
    res.redirect(req.get('referer') || '/admin/requests');
  }
};
const LABEL = { space_inquiry: 'Space inquiry', design: 'Design request', shipping_quote: 'Shipping quote', packing_quote: 'Packing quote', contact: 'Contact', forwarding: 'Mail forwarding' };

router.get('/', handle(async (req, res) => {
  const f = { status: req.query.status || 'open', type: req.query.type || '' };
  const q = knex('requests as r').leftJoin('admin_users as a', 'a.id', 'r.assigned_to').select('r.*', 'a.name as assignee').orderBy('r.id', 'desc').limit(300);
  if (f.status === 'open') q.whereIn('r.status', ['new', 'in_progress', 'quoted']);
  else if (f.status) q.where('r.status', f.status);
  if (f.type) q.where('r.type', f.type);
  const rows = await q;
  for (const r of rows) r.d = parseJson(r.data, {});
  res.render('admin/requests/index.njk', { title: 'Requests & Inquiries', rows, f, LABEL });
}));

router.get('/files/:name', (req, res, next) => {
  const full = path.join(ROOT, 'requests', path.basename(req.params.name));
  if (!fs.existsSync(full)) return next();
  res.download(full);
});

router.get('/:id', handle(async (req, res, next) => {
  const r = await knex('requests').where({ id: Number(req.params.id) }).first();
  if (!r) return next();
  const admins = await knex('admin_users').where({ is_active: true });
  const customer = r.customer_id ? await knex('customers').where({ id: r.customer_id }).first() : await knex('customers').where({ email: r.email }).first();
  const spaces = await knex('spaces').where({ type: 'event', is_active: true });
  const messages = customer ? await knex('notifications').where({ customer_id: customer.id, event: 'custom_message' }).orderBy('id', 'desc').limit(20) : [];
  res.render('admin/requests/show.njk', { title: `${LABEL[r.type]} ${r.ref}`, r, d: parseJson(r.data, {}), files: parseJson(r.files, []), admins, customer, spaces, messages, LABEL });
}));

router.post('/:id/update', handle(async (req, res) => {
  const r = await knex('requests').where({ id: Number(req.params.id) }).first();
  await knex('requests').where({ id: r.id }).update({ status: req.body.status || r.status, assigned_to: req.body.assigned_to ? Number(req.body.assigned_to) : null, admin_notes: req.body.admin_notes ?? r.admin_notes, updated_at: nowIso() });
  await audit(req, 'request.update', 'request', r.id, { status: req.body.status });
  flash(req, 'success', 'Request updated.');
  res.redirect(`/admin/requests/${r.id}`);
}));

router.post('/:id/reply', handle(async (req, res) => {
  const r = await knex('requests').where({ id: Number(req.params.id) }).first();
  const to = (r.customer_id && (await knex('customers').where({ id: r.customer_id }).first())) || { id: null, first_name: r.name, email: r.email, phone: r.phone };
  const out = await sendCustom(to, { channel: req.body.channel === 'sms' ? 'sms' : 'email', subject: req.body.subject || `Re: your request ${r.ref}`, body: req.body.body, adminUserId: req.admin.id });
  if (r.status === 'new') await knex('requests').where({ id: r.id }).update({ status: 'in_progress', updated_at: nowIso() });
  await audit(req, 'request.reply', 'request', r.id, { channel: req.body.channel });
  flash(req, out.status === 'failed' ? 'error' : 'success', out.status === 'failed' ? out.error : 'Reply sent.');
  res.redirect(`/admin/requests/${r.id}`);
}));

/** Turn a website event inquiry into an event booking (creates the customer account if needed). */
router.post('/:id/convert', handle(async (req, res) => {
  const r = await knex('requests').where({ id: Number(req.params.id) }).first();
  let c = r.customer_id ? await knex('customers').where({ id: r.customer_id }).first() : await knex('customers').where({ email: r.email }).first();
  if (!c) {
    const [first, ...rest] = String(r.name || 'Guest').split(' ');
    const id = await insert('customers', { first_name: first, last_name: rest.join(' ') || null, email: r.email, phone: r.phone, password_hash: await hash(randomToken(12)), notify_sms: Boolean(r.phone) });
    c = await knex('customers').where({ id }).first();
  }
  const b = await booking.createEventInquiry({ customerId: c.id, spaceId: Number(req.body.space_id), date: req.body.date, time: req.body.time, hours: req.body.hours, guests: req.body.guests, notes: `From request ${r.ref}` });
  await knex('requests').where({ id: r.id }).update({ status: 'in_progress', customer_id: c.id, admin_notes: `${r.admin_notes || ''}\nConverted to event booking ${b.ref}`.trim(), updated_at: nowIso() });
  await audit(req, 'request.convert', 'request', r.id, { booking: b.ref });
  flash(req, 'success', `Event booking ${b.ref} created — add a quote next.`);
  res.redirect(`/admin/bookings/${b.id}`);
}));

module.exports = router;
