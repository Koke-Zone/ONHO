const express = require('express');
const rateLimit = require('express-rate-limit');
const { knex, nowIso } = require('../../db');
const { verify, requireAdmin, flash } = require('../../lib/auth');
const { DateTime, TZ } = require('../../lib/util');
const { audit } = require('../../lib/audit');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });

router.use((req, res, next) => {
  res.locals.adminArea = true;
  next();
});

router.get('/login', (req, res) => {
  if (req.admin) return res.redirect('/admin');
  res.render('admin/login.njk', { title: 'Staff Sign In', next: req.query.next || '' });
});

router.post('/login', limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const a = await knex('admin_users').where({ email, is_active: true }).first();
    if (!a || !(await verify(req.body.password, a.password_hash))) {
      flash(req, 'error', 'Incorrect email or password.');
      return res.redirect('/admin/login');
    }
    req.session.aid = a.id;
    await knex('admin_users').where({ id: a.id }).update({ last_login_at: nowIso() });
    req.admin = a;
    await audit(req, 'login', 'admin_user', a.id);
    if (req.body.password === 'ChangeMe-1HomeOffice!') flash(req, 'error', `You're still using the default password. Change it now under Staff Users → ${a.name}.`);
    const n = String(req.body.next || '');
    res.redirect(n.startsWith('/admin') ? n : '/admin');
  } catch (e) {
    next(e);
  }
});

router.post('/logout', (req, res) => {
  req.session.aid = null;
  res.redirect('/admin/login');
});

router.use(requireAdmin('staff'));

// badge counts for the sidebar
router.use(async (req, res, next) => {
  try {
    const [pb, rq, mb, ev] = await Promise.all([
      knex('bookings').where({ status: 'pending' }).count({ n: 'id' }).first(),
      knex('requests').where({ status: 'new' }).count({ n: 'id' }).first(),
      knex('subscriptions').where({ status: 'pending_setup' }).count({ n: 'id' }).first(),
      knex('bookings').where({ status: 'inquiry' }).count({ n: 'id' }).first(),
    ]);
    res.locals.badges = { bookings: Number(pb.n) + Number(ev.n), requests: Number(rq.n), mailboxes: Number(mb.n) };
    next();
  } catch (e) {
    next(e);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const now = DateTime.now().setZone(TZ);
    const dayStart = now.startOf('day').toUTC().toISO();
    const dayEnd = now.endOf('day').toUTC().toISO();
    const monthStart = now.startOf('month').toUTC().toISO();
    const lastMonthStart = now.minus({ months: 1 }).startOf('month').toUTC().toISO();
    const sum = async (from, to) => {
      const c = await knex('payments').where({ type: 'charge', status: 'succeeded' }).where('created_at', '>=', from).where('created_at', '<', to).sum({ s: 'amount' }).first();
      const r = await knex('payments').where({ type: 'refund', status: 'succeeded' }).where('created_at', '>=', from).where('created_at', '<', to).sum({ s: 'amount' }).first();
      return Number(c.s || 0) - Number(r.s || 0);
    };
    const [today, pending, inquiries, revenueMtd, revenueLast, ordersToday, activeMailboxes, newRequests, recentPays, renewals, waiting] = await Promise.all([
      knex('bookings as b').join('spaces as s', 's.id', 'b.space_id').leftJoin('customers as c', 'c.id', 'b.customer_id').whereIn('b.status', ['approved', 'pending', 'completed']).where('b.start_at', '<', dayEnd).where('b.end_at', '>', dayStart).orderBy('b.start_at').select('b.*', 's.name as space_name', 'c.first_name', 'c.last_name'),
      knex('bookings as b').join('spaces as s', 's.id', 'b.space_id').leftJoin('customers as c', 'c.id', 'b.customer_id').where('b.status', 'pending').orderBy('b.start_at').limit(8).select('b.*', 's.name as space_name', 'c.first_name', 'c.last_name'),
      knex('bookings as b').join('spaces as s', 's.id', 'b.space_id').leftJoin('customers as c', 'c.id', 'b.customer_id').where('b.status', 'inquiry').orderBy('b.start_at').limit(5).select('b.*', 's.name as space_name', 'c.first_name', 'c.last_name'),
      sum(monthStart, now.plus({ days: 1 }).toUTC().toISO()), sum(lastMonthStart, monthStart),
      knex('orders').whereNot({ status: 'pending_payment' }).where('created_at', '>=', dayStart).count({ n: 'id' }).first(),
      knex('subscriptions').where({ status: 'active' }).count({ n: 'id' }).first(),
      knex('requests').where({ status: 'new' }).orderBy('id', 'desc').limit(6),
      knex('payments as p').leftJoin('orders as o', 'o.id', 'p.order_id').leftJoin('customers as c', 'c.id', 'p.customer_id').orderBy('p.id', 'desc').limit(8).select('p.*', 'o.number', 'c.first_name', 'c.last_name'),
      knex('subscriptions as s').join('customers as c', 'c.id', 's.customer_id').where('s.status', 'active').where('s.end_date', '<=', now.plus({ days: 14 }).toISODate()).orderBy('s.end_date').select('s.*', 'c.first_name', 'c.last_name'),
      knex('mail_items').where({ status: 'awaiting_pickup' }).count({ n: 'id' }).first(),
    ]);
    // 14-day bookings sparkline
    const from = now.minus({ days: 13 }).startOf('day');
    const rows = await knex('bookings').whereNotIn('status', ['cancelled', 'declined', 'awaiting_payment']).where('created_at', '>=', from.toUTC().toISO()).select('created_at');
    const series = Array.from({ length: 14 }, (_, i) => ({ d: from.plus({ days: i }).toFormat('LLL d'), n: 0 }));
    for (const r of rows) {
      const i = Math.floor(DateTime.fromISO(r.created_at).setZone(TZ).diff(from, 'days').days);
      if (series[i]) series[i].n++;
    }
    res.render('admin/dashboard.njk', {
      title: 'Dashboard', today, pending, inquiries, revenueMtd, revenueLast, ordersToday: Number(ordersToday.n), activeMailboxes: Number(activeMailboxes.n),
      newRequests, recentPays, renewals, waiting: Number(waiting.n), series, seriesMax: Math.max(1, ...series.map((x) => x.n)),
    });
  } catch (e) {
    next(e);
  }
});

router.use('/bookings', require('./bookings'));
router.use('/customers', require('./customers'));
router.use('/', require('./commerce'));
router.use('/mailboxes', require('./mailboxes'));
router.use('/requests', require('./requests'));
router.use('/', require('./content'));
router.use('/', require('./crud'));

module.exports = router;
