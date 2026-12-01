const express = require('express');
const { knex, nowIso, parseJson } = require('../../db');
const { flash, requireAdmin } = require('../../lib/auth');
const { markPaid, refundOrder } = require('../../lib/orders');
const { DateTime, TZ, money, round2 } = require('../../lib/util');
const { notifyCustomer } = require('../../lib/notify');
const { audit } = require('../../lib/audit');

const router = express.Router();
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (!e.userFacing) return next(e);
    flash(req, 'error', e.message);
    res.redirect(req.get('referer') || '/admin/orders');
  }
};

router.get('/orders', handle(async (req, res) => {
  const f = { status: req.query.status || '', q: (req.query.q || '').trim() };
  const q = knex('orders as o').leftJoin('customers as c', 'c.id', 'o.customer_id').select('o.*', 'c.first_name', 'c.last_name').orderBy('o.id', 'desc').limit(300);
  if (f.status) q.where('o.status', f.status);
  else q.whereNot('o.status', 'pending_payment');
  if (f.q) q.where((w) => w.where('o.number', 'like', `%${f.q}%`).orWhere('o.email', 'like', `%${f.q}%`).orWhere('c.last_name', 'like', `%${f.q}%`));
  const rows = await q;
  for (const r of rows) r.items = await knex('order_items').where({ order_id: r.id }).select('name', 'qty', 'item_type');
  res.render('admin/orders/index.njk', { title: 'Orders', rows, f });
}));

router.get('/orders/:id', handle(async (req, res, next) => {
  const order = await knex('orders').where({ id: Number(req.params.id) }).first();
  if (!order) return next();
  const [items, pays, customer, notes] = await Promise.all([
    knex('order_items').where({ order_id: order.id }),
    knex('payments as p').leftJoin('admin_users as a', 'a.id', 'p.admin_user_id').where('p.order_id', order.id).orderBy('p.id').select('p.*', 'a.name as admin_name'),
    order.customer_id ? knex('customers').where({ id: order.customer_id }).first() : null,
    knex('notifications').where({ related_type: 'order', related_id: order.id }).orderBy('id', 'desc'),
  ]);
  for (const i of items) i.opts = parseJson(i.options, {});
  res.render('admin/orders/show.njk', { title: `Order ${order.number}`, order, items, pays, customer, notes, refundable: round2(Number(order.total) - Number(order.refunded_total)) });
}));

router.post('/orders/:id/status', handle(async (req, res) => {
  const order = await knex('orders').where({ id: Number(req.params.id) }).first();
  const status = req.body.status;
  if (!['processing', 'ready', 'completed', 'cancelled'].includes(status)) throw Object.assign(new Error('Invalid status'), { userFacing: true });
  await knex('orders').where({ id: order.id }).update({ status, admin_notes: req.body.admin_notes ?? order.admin_notes, updated_at: nowIso() });
  await audit(req, 'order.status', 'order', order.id, { from: order.status, to: status });
  if (status === 'ready' && order.customer_id) {
    const c = await knex('customers').where({ id: order.customer_id }).first();
    const { sendCustom } = require('../../lib/notify');
    await sendCustom(c, { channel: 'sms', body: `1HomeOffice: order ${order.number} is ready for pickup at 245 8th Ave.`, adminUserId: req.admin.id });
    await sendCustom(c, { channel: 'email', subject: `Order ${order.number} is ready for pickup`, body: `Good news, ${c.first_name} — your order **${order.number}** is ready for pickup at 245 8th Avenue.`, adminUserId: req.admin.id });
  }
  flash(req, 'success', `Order marked ${status}.`);
  res.redirect(`/admin/orders/${order.id}`);
}));

router.post('/orders/:id/mark-paid', requireAdmin('manager'), handle(async (req, res) => {
  await markPaid(Number(req.params.id), { provider: 'manual', providerRef: null, label: req.body.method || 'Paid in store', adminUserId: req.admin.id, note: req.body.note || null });
  await audit(req, 'order.mark_paid', 'order', Number(req.params.id), { method: req.body.method });
  flash(req, 'success', 'Payment recorded and the order fulfilled.');
  res.redirect(`/admin/orders/${req.params.id}`);
}));

router.post('/orders/:id/refund', requireAdmin('manager'), handle(async (req, res) => {
  await refundOrder(Number(req.params.id), req.body.amount, req.body.note, req.admin.id);
  await audit(req, 'order.refund', 'order', Number(req.params.id), { amount: req.body.amount, note: req.body.note });
  flash(req, 'success', `Refund of ${money(req.body.amount)} issued.`);
  res.redirect(`/admin/orders/${req.params.id}`);
}));

// ---------- transactions ----------
async function txQuery(req) {
  const tz = TZ;
  const from = req.query.from ? DateTime.fromISO(req.query.from, { zone: tz }).startOf('day') : DateTime.now().setZone(tz).minus({ days: 29 }).startOf('day');
  const to = req.query.to ? DateTime.fromISO(req.query.to, { zone: tz }).endOf('day') : DateTime.now().setZone(tz).endOf('day');
  const q = knex('payments as p').leftJoin('orders as o', 'o.id', 'p.order_id').leftJoin('customers as c', 'c.id', 'p.customer_id').leftJoin('admin_users as a', 'a.id', 'p.admin_user_id')
    .where('p.created_at', '>=', from.toUTC().toISO()).where('p.created_at', '<=', to.toUTC().toISO())
    .select('p.*', 'o.number', 'c.first_name', 'c.last_name', 'c.email', 'a.name as admin_name').orderBy('p.id', 'desc');
  if (req.query.type) q.where('p.type', req.query.type);
  if (req.query.provider) q.where('p.provider', req.query.provider);
  return { rows: await q, from: from.toISODate(), to: to.toISODate() };
}

router.get('/transactions', handle(async (req, res) => {
  const { rows, from, to } = await txQuery(req);
  const ok = rows.filter((r) => r.status === 'succeeded');
  const gross = round2(ok.filter((r) => r.type === 'charge').reduce((s, r) => s + Number(r.amount), 0));
  const refunds = round2(ok.filter((r) => r.type === 'refund').reduce((s, r) => s + Number(r.amount), 0));
  const byProvider = {};
  for (const r of ok) byProvider[r.provider] = round2((byProvider[r.provider] || 0) + (r.type === 'refund' ? -1 : 1) * Number(r.amount));
  res.render('admin/orders/transactions.njk', { title: 'Transactions', rows, from, to, gross, refunds, net: round2(gross - refunds), byProvider, f: req.query });
}));

router.get('/transactions.csv', handle(async (req, res) => {
  const { rows } = await txQuery(req);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Date', 'Type', 'Status', 'Amount', 'Provider', 'Reference', 'Order', 'Customer', 'Email', 'Method', 'Staff', 'Note'].join(',')];
  for (const r of rows) lines.push([DateTime.fromISO(r.created_at).setZone(TZ).toFormat('yyyy-LL-dd HH:mm'), r.type, r.status, (r.type === 'refund' ? -1 : 1) * Number(r.amount), r.provider, r.provider_ref, r.number, `${r.first_name || ''} ${r.last_name || ''}`.trim(), r.email, r.method_label, r.admin_name, r.note].map(esc).join(','));
  res.set('Content-Type', 'text/csv').set('Content-Disposition', `attachment; filename="1homeoffice-transactions.csv"`).send(lines.join('\n'));
}));

module.exports = router;
