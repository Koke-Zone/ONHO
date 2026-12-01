/**
 * Background jobs (run every minute by server.js). All sends are de-duplicated
 * with dedupe keys, so restarts or overlapping runs never double-notify.
 */
const { knex, nowIso } = require('../db');
const { DateTime, TZ, fmtDate, money } = require('./util');
const booking = require('./booking');
const { notifyCustomer, notifyAdmins } = require('./notify');

async function bookingReminders() {
  const now = DateTime.utc();
  const in24 = now.plus({ hours: 24 }).toISO();
  const in1 = now.plus({ hours: 1 }).toISO();
  const soon = await knex('bookings').where({ status: 'approved' }).where('start_at', '>', now.toISO()).where('start_at', '<=', in24);
  for (const b of soon) {
    const hoursAway = DateTime.fromISO(b.start_at).diff(now, 'hours').hours;
    if (hoursAway > 2) await booking.emit(b.id, 'booking_reminder_24h', { dedupe: `booking:${b.id}:r24:${b.start_at}` });
    if (b.start_at <= in1) await booking.emit(b.id, 'booking_reminder_1h', { dedupe: `booking:${b.id}:r1:${b.start_at}` });
  }
}

async function completeFinished() {
  const done = await knex('bookings').where({ status: 'approved' }).where('end_at', '<', nowIso());
  for (const b of done) {
    await knex('bookings').where({ id: b.id }).update({ status: 'completed', updated_at: nowIso() });
    await booking.emit(b.id, 'booking_thank_you', { dedupe: `booking:${b.id}:thanks` });
  }
}

async function expireHolds() {
  const R = await booking.rules();
  const cutoff = DateTime.utc().minus({ minutes: R.payment_hold_minutes }).toISO();
  const stale = await knex('bookings').where({ status: 'awaiting_payment' }).where('created_at', '<', cutoff);
  for (const b of stale) {
    await knex('bookings').where({ id: b.id }).update({ status: 'cancelled', cancel_reason: 'Payment not completed in time', cancelled_at: nowIso(), updated_at: nowIso() });
  }
}

async function mailboxRenewals() {
  const today = DateTime.now().setZone(TZ).startOf('day');
  const subs = await knex('subscriptions').whereIn('status', ['active', 'pending_setup']);
  for (const s of subs) {
    const end = DateTime.fromISO(s.end_date, { zone: TZ });
    const days = Math.round(end.diff(today, 'days').days);
    const customer = await knex('customers').where({ id: s.customer_id }).first();
    const plan = s.plan_id ? await knex('plans').where({ id: s.plan_id }).first() : null;
    const vars = { mailbox_number: s.mailbox_number || 'pending', end_date: fmtDate(s.end_date), days_left: days, plan_name: plan ? plan.name : '', renew_url: `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/account/mailbox` };
    for (const t of [30, 14, 7]) {
      if (days <= t && days > (t === 30 ? 14 : t === 14 ? 7 : 0)) {
        await notifyCustomer('mailbox_renewal_reminder', { customer, vars, related: { type: 'subscription', id: s.id }, dedupe: `sub:${s.id}:${s.end_date}:T${t}` });
      }
    }
    if (days < 0 && s.status === 'active') {
      await knex('subscriptions').where({ id: s.id }).update({ status: 'expired', updated_at: nowIso() });
      await notifyCustomer('mailbox_expired', { customer, vars, related: { type: 'subscription', id: s.id }, dedupe: `sub:${s.id}:${s.end_date}:expired` });
    }
  }
}

async function eventBalances() {
  const now = DateTime.utc();
  const evs = await knex('bookings').where({ category: 'event', status: 'approved' }).whereNotNull('deposit_paid_at').whereNull('balance_paid_at').where('balance_amount', '>', 0);
  for (const b of evs) {
    if (!b.balance_due_at) continue;
    const due = DateTime.fromISO(b.balance_due_at);
    if (due.diff(now, 'days').days <= 7 && due > now) {
      await booking.emit(b.id, 'event_balance_due', { balance_amount: money(b.balance_amount), balance_due: fmtDate(b.balance_due_at), dedupe: `booking:${b.id}:balance_due` });
    }
    if (due <= now) {
      const { space } = await booking.load(b.id);
      await notifyAdmins('admin_event_balance_overdue', { vars: { ...booking.bookingVars(b, space), balance_amount: money(b.balance_amount) }, related: { type: 'booking', id: b.id }, dedupe: `booking:${b.id}:overdue` });
    }
  }
}

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    await expireHolds();
    await bookingReminders();
    await completeFinished();
    await mailboxRenewals();
    await eventBalances();
  } catch (e) {
    console.error('[scheduler]', e);
  } finally {
    running = false;
  }
}

function start() {
  setTimeout(tick, 5000);
  return setInterval(tick, 60 * 1000);
}

module.exports = { start, tick, bookingReminders, completeFinished, mailboxRenewals, eventBalances, expireHolds };
