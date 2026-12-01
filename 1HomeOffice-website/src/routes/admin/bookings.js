const express = require('express');
const { knex, nowIso, insert } = require('../../db');
const { flash } = require('../../lib/auth');
const { DateTime, TZ, money } = require('../../lib/util');
const booking = require('../../lib/booking');
const { audit } = require('../../lib/audit');
const { decorateSpace } = require('../../lib/content');

const router = express.Router();
const back = (req, fallback) => req.get('referer') || fallback;
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (!e.userFacing) return next(e);
    flash(req, 'error', e.message);
    res.redirect(back(req, '/admin/bookings'));
  }
};

const baseQuery = () => knex('bookings as b').leftJoin('spaces as s', 's.id', 'b.space_id').leftJoin('customers as c', 'c.id', 'b.customer_id')
  .select('b.*', 's.name as space_name', 's.type as space_type', 'c.first_name', 'c.last_name', 'c.email', 'c.phone');

router.get('/', handle(async (req, res) => {
  const f = { status: req.query.status || '', space: req.query.space || '', when: req.query.when || 'upcoming', q: (req.query.q || '').trim() };
  const q = baseQuery();
  if (f.status) q.where('b.status', f.status);
  if (f.space) q.where('b.space_id', Number(f.space));
  if (f.when === 'upcoming') q.where('b.end_at', '>=', nowIso()).orderBy('b.start_at', 'asc');
  else if (f.when === 'past') q.where('b.end_at', '<', nowIso()).orderBy('b.start_at', 'desc');
  else q.orderBy('b.start_at', 'desc');
  if (f.q) q.where((w) => w.where('b.ref', 'like', `%${f.q}%`).orWhere('c.email', 'like', `%${f.q}%`).orWhere('c.first_name', 'like', `%${f.q}%`).orWhere('c.last_name', 'like', `%${f.q}%`));
  const rows = await q.limit(300);
  const spaces = await knex('spaces').orderBy('sort_order');
  const counts = Object.fromEntries((await knex('bookings').groupBy('status').select('status').count({ n: 'id' })).map((r) => [r.status, Number(r.n)]));
  res.render('admin/bookings/index.njk', { title: 'Bookings', rows, spaces, f, counts });
}));

router.get('/calendar', handle(async (req, res) => {
  const R = await booking.rules();
  const day = req.query.date ? DateTime.fromISO(req.query.date, { zone: TZ }) : DateTime.now().setZone(TZ);
  const start = day.startOf('day');
  const end = day.endOf('day');
  const spaces = (await knex('spaces').where({ is_active: true }).orderBy('sort_order')).map(decorateSpace);
  const rows = await baseQuery().whereIn('b.status', ['pending', 'approved', 'completed', 'awaiting_payment', 'quoted', 'no_show']).where('b.start_at', '<', end.toUTC().toISO()).where('b.end_at', '>', start.toUTC().toISO());
  const openH = 7;
  const closeH = 22;
  const span = closeH - openH;
  const items = rows.map((b) => {
    const s = DateTime.fromISO(b.start_at).setZone(TZ);
    const e = DateTime.fromISO(b.end_at).setZone(TZ);
    const from = Math.max(openH, s.hour + s.minute / 60);
    const to = Math.min(closeH, e.hour + e.minute / 60 + (e.day !== s.day ? 24 : 0));
    return { ...b, left: ((from - openH) / span) * 100, width: Math.max(2, ((to - from) / span) * 100), label: `${s.toFormat('h:mm')}–${e.toFormat('h:mm a')}` };
  });
  const closures = await knex('closures').where('start_at', '<', end.toUTC().toISO()).where('end_at', '>', start.toUTC().toISO());
  res.render('admin/bookings/calendar.njk', {
    title: 'Booking Calendar', day: start.toISODate(), dayLabel: start.toFormat('cccc, LLLL d, yyyy'), prev: start.minus({ days: 1 }).toISODate(), next: start.plus({ days: 1 }).toISODate(),
    spaces, items, closures, hours: Array.from({ length: span }, (_, i) => openH + i), open: booking.hoursFor(start, R),
  });
}));

router.get('/new', handle(async (req, res) => {
  const spaces = await knex('spaces').where({ is_active: true }).orderBy('sort_order');
  const customer = req.query.customer ? await knex('customers').where({ id: Number(req.query.customer) }).first() : null;
  res.render('admin/bookings/new.njk', { title: 'New Booking', spaces, customer, date: DateTime.now().setZone(TZ).toISODate() });
}));

router.post('/new', handle(async (req, res) => {
  const b = req.body;
  const customer = await knex('customers').where({ email: String(b.email || '').trim().toLowerCase() }).first();
  if (!customer) throw Object.assign(new Error('No customer with that email — create the customer first.'), { userFacing: true });
  const space = await knex('spaces').where({ id: Number(b.space_id) }).first();
  let r;
  if (space.type === 'event') {
    r = await booking.createEventInquiry({ customerId: customer.id, spaceId: space.id, date: b.date, time: b.time, hours: b.hours, guests: b.guests, notes: b.notes });
  } else {
    r = await booking.createBooking({
      customerId: customer.id, spaceId: space.id, date: b.date, time: b.time, hours: Number(b.hours), passHours: Number(b.hours), guests: Number(b.guests || 0),
      notes: b.notes, pay: b.mode === 'pass' ? 'pass' : 'pass', complimentary: b.mode === 'complimentary', source: b.source || 'admin', adminUserId: req.admin.id,
    });
  }
  await audit(req, 'booking.create', 'booking', r.id, { ref: r.ref, mode: b.mode });
  flash(req, 'success', `Booking ${r.ref} created.`);
  res.redirect(`/admin/bookings/${r.id}`);
}));

router.get('/:id', handle(async (req, res, next) => {
  const b = await baseQuery().where('b.id', Number(req.params.id)).first();
  if (!b) return next();
  const allocations = await knex('booking_allocations as a').join('customer_passes as p', 'p.id', 'a.pass_id').where('a.booking_id', b.id).select('a.units', 'p.name', 'p.id as pass_id');
  const notes = await knex('notifications').where({ related_type: 'booking', related_id: b.id }).orderBy('id', 'desc');
  const log = await knex('audit_log as l').leftJoin('admin_users as a', 'a.id', 'l.admin_user_id').where({ entity: 'booking', entity_id: b.id }).orderBy('l.id', 'desc').select('l.*', 'a.name as admin_name');
  const order = b.order_id ? await knex('orders').where({ id: b.order_id }).first() : null;
  const R = await booking.rules();
  res.render('admin/bookings/show.njk', { title: `Booking ${b.ref}`, b, allocations, notes, log, order, rules: R, local: { date: DateTime.fromISO(b.start_at).setZone(TZ).toISODate(), time: DateTime.fromISO(b.start_at).setZone(TZ).toFormat('HH:mm'), hours: DateTime.fromISO(b.end_at).diff(DateTime.fromISO(b.start_at), 'hours').hours } });
}));

router.post('/:id/approve', handle(async (req, res) => {
  await booking.approve(Number(req.params.id), req.admin.id);
  await audit(req, 'booking.approve', 'booking', Number(req.params.id));
  flash(req, 'success', 'Approved — the customer has been notified by email and SMS.');
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/bulk-approve', handle(async (req, res) => {
  const ids = [].concat(req.body.ids || []).map(Number).filter(Boolean);
  let ok = 0;
  for (const id of ids) {
    try {
      await booking.approve(id, req.admin.id);
      await audit(req, 'booking.approve', 'booking', id);
      ok++;
    } catch (e) {
      flash(req, 'error', `#${id}: ${e.message}`);
    }
  }
  flash(req, 'success', `${ok} booking(s) approved.`);
  res.redirect('/admin/bookings?status=pending');
}));

router.post('/:id/decline', handle(async (req, res) => {
  await booking.decline(Number(req.params.id), req.admin.id, req.body.reason);
  await audit(req, 'booking.decline', 'booking', Number(req.params.id), { reason: req.body.reason });
  flash(req, 'success', 'Declined — credits returned and the customer notified.');
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/:id/cancel', handle(async (req, res) => {
  const r = await booking.cancel(Number(req.params.id), { by: 'admin', reason: req.body.reason, adminUserId: req.admin.id, forceRefund: req.body.refund === 'on' });
  await audit(req, 'booking.cancel', 'booking', Number(req.params.id), { reason: req.body.reason, refunded: r.refundable });
  flash(req, 'success', r.refundable ? 'Cancelled and credits/payment returned.' : 'Cancelled (non-refundable under the 48-hour rule).');
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/:id/reschedule', handle(async (req, res) => {
  await booking.reschedule(Number(req.params.id), { date: req.body.date, time: req.body.time, hours: req.body.hours, adminUserId: req.admin.id });
  await audit(req, 'booking.reschedule', 'booking', Number(req.params.id), { date: req.body.date, time: req.body.time, hours: req.body.hours });
  flash(req, 'success', 'Rescheduled — the customer has been notified.');
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/:id/status', handle(async (req, res) => {
  const status = req.body.status;
  if (!['completed', 'no_show', 'approved'].includes(status)) throw Object.assign(new Error('Invalid status.'), { userFacing: true });
  await booking.setStatus(Number(req.params.id), status, req.admin.id);
  await audit(req, `booking.${status}`, 'booking', Number(req.params.id));
  flash(req, 'success', `Marked as ${status.replace('_', '-')}.`);
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/:id/notes', handle(async (req, res) => {
  await knex('bookings').where({ id: Number(req.params.id) }).update({ admin_notes: req.body.admin_notes || null, updated_at: nowIso() });
  flash(req, 'success', 'Notes saved.');
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/:id/quote', handle(async (req, res) => {
  await booking.quoteEvent(Number(req.params.id), { total: req.body.total, fnb: req.body.fnb }, req.admin.id);
  await audit(req, 'event.quote', 'booking', Number(req.params.id), { total: req.body.total, fnb: req.body.fnb });
  flash(req, 'success', 'Quote sent — the customer can pay the deposit from their portal.');
  res.redirect(back(req, '/admin/bookings'));
}));

router.post('/:id/mark-paid', handle(async (req, res) => {
  const b = await knex('bookings').where({ id: Number(req.params.id) }).first();
  const field = req.body.kind === 'balance' ? 'balance_paid_at' : 'deposit_paid_at';
  const amount = req.body.kind === 'balance' ? b.balance_amount : b.deposit_amount;
  await knex('bookings').where({ id: b.id }).update({ [field]: nowIso(), status: 'approved', approved_at: b.approved_at || nowIso(), updated_at: nowIso() });
  await insert('payments', { booking_id: b.id, customer_id: b.customer_id, provider: 'manual', type: 'charge', amount, status: 'succeeded', method_label: req.body.method || 'Recorded by staff', admin_user_id: req.admin.id, note: `Event ${req.body.kind || 'deposit'} ${b.ref}` });
  await audit(req, 'event.mark_paid', 'booking', b.id, { kind: req.body.kind, amount });
  await booking.emit(b.id, req.body.kind === 'balance' ? 'event_balance_paid' : 'event_deposit_paid');
  flash(req, 'success', `${money(amount)} recorded.`);
  res.redirect(back(req, '/admin/bookings'));
}));

module.exports = router;
