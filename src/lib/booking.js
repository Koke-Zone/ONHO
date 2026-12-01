/**
 * Booking engine: availability, wallet credits, and the booking lifecycle.
 * Rules mirror the published Spaces Policy (see docs/ and Settings → Booking Rules).
 */
const { knex, insert, getSetting, nowIso, parseJson } = require('../db');
const { DateTime, TZ, ref, round2, fmtRange, fmtDate, fmtTime, money } = require('./util');
const { notifyCustomer, notifyAdmins } = require('./notify');

const BLOCKING = ['pending', 'approved', 'awaiting_payment', 'quoted'];
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const CATEGORY_FOR_TYPE = { workstation: 'workstation', alcove: 'alcove', meeting: 'meeting', event: 'event' };
const CATEGORY_LABEL = { workstation: 'Workstation', alcove: 'Private Alcove', meeting: 'Meeting Room', event: 'Event Space' };

async function rules() {
  const r = (await getSetting('booking')) || {};
  return {
    hours: r.hours || { mon: ['08:00', '20:00'], tue: ['08:00', '20:00'], wed: ['08:00', '20:00'], thu: ['08:00', '20:00'], fri: ['08:00', '20:00'], sat: null, sun: null },
    slot_minutes: r.slot_minutes || 30,
    min_notice_minutes: r.min_notice_minutes ?? 60,
    max_advance_days: r.max_advance_days || 90,
    cancel_window_hours: r.cancel_window_hours ?? 48,
    meeting_min_hours_paid: r.meeting_min_hours_paid ?? 2,
    meeting_min_hours_pass: r.meeting_min_hours_pass ?? 1,
    meeting_hourly_rate: r.meeting_hourly_rate ?? 85,
    payment_hold_minutes: r.payment_hold_minutes ?? 30,
    event_deposit_pct: r.event_deposit_pct ?? 20,
    event_balance_due_hours: r.event_balance_due_hours ?? 72,
  };
}

function hoursFor(dateLocal, R) {
  const key = DAY_KEYS[dateLocal.weekday - 1];
  const h = R.hours[key];
  if (!h || !h[0] || !h[1]) return null;
  const [oh, om] = h[0].split(':').map(Number);
  const [ch, cm] = h[1].split(':').map(Number);
  return {
    open: dateLocal.set({ hour: oh, minute: om, second: 0, millisecond: 0 }),
    close: dateLocal.set({ hour: ch, minute: cm, second: 0, millisecond: 0 }),
  };
}

async function overlaps(spaceId, startUtc, endUtc, excludeId = null, trx = knex) {
  const q = trx('bookings')
    .where({ space_id: spaceId })
    .whereIn('status', BLOCKING)
    .where('start_at', '<', endUtc)
    .where('end_at', '>', startUtc);
  if (excludeId) q.whereNot('id', excludeId);
  const r = await q.count({ n: 'id' }).first();
  return Number(r.n);
}

async function closed(spaceId, startUtc, endUtc, trx = knex) {
  const r = await trx('closures')
    .where((w) => w.whereNull('space_id').orWhere('space_id', spaceId))
    .where('start_at', '<', endUtc)
    .where('end_at', '>', startUtc)
    .first();
  return r || null;
}

/** All start times on a date for a duration, flagged available/unavailable. */
async function slotsFor(space, dateStr, durationHours, excludeId = null) {
  const R = await rules();
  const day = DateTime.fromISO(dateStr, { zone: TZ });
  if (!day.isValid) return { open: false, slots: [] };
  const h = hoursFor(day, R);
  if (!h) return { open: false, slots: [], reason: 'Closed on this day' };
  const now = DateTime.now().setZone(TZ).plus({ minutes: R.min_notice_minutes });
  const maxDay = DateTime.now().setZone(TZ).plus({ days: R.max_advance_days }).endOf('day');
  if (day.startOf('day') > maxDay) return { open: false, slots: [], reason: `Bookings open ${R.max_advance_days} days ahead` };
  const slots = [];
  for (let t = h.open; t.plus({ hours: durationHours }) <= h.close; t = t.plus({ minutes: R.slot_minutes })) {
    const end = t.plus({ hours: durationHours });
    const s = t.toUTC().toISO();
    const e = end.toUTC().toISO();
    let available = t >= now;
    let why = available ? null : 'past';
    if (available && (await closed(space.id, s, e))) { available = false; why = 'closed'; }
    if (available && (await overlaps(space.id, s, e, excludeId)) >= space.seats) { available = false; why = 'booked'; }
    slots.push({ time: t.toFormat('HH:mm'), label: t.toFormat('h:mm a'), end_label: end.toFormat('h:mm a'), available, why });
  }
  return { open: true, slots, opens: h.open.toFormat('h:mm a'), closes: h.close.toFormat('h:mm a') };
}

/** Remaining credits grouped for the portal wallet. */
async function wallet(customerId) {
  const passes = await knex('customer_passes')
    .where({ customer_id: customerId })
    .whereIn('status', ['active', 'exhausted'])
    .orderBy('created_at', 'asc');
  const out = { workstation: { unit: 'day', remaining: 0, passes: [] }, alcove: { unit: 'day', remaining: 0, passes: [] }, meeting: { unit: 'hour', remaining: 0, passes: [] } };
  for (const p of passes) {
    const remaining = round2(Number(p.units_total) - Number(p.units_used));
    p.remaining = remaining;
    if (!out[p.category]) continue;
    out[p.category].passes.push(p);
    if (p.status === 'active') out[p.category].remaining = round2(out[p.category].remaining + remaining);
  }
  // day-pass variants (8h / 12h)
  for (const c of ['workstation', 'alcove']) {
    const v = {};
    for (const p of out[c].passes) if (p.status === 'active' && p.remaining > 0) v[p.hours_per_unit || 8] = round2((v[p.hours_per_unit || 8] || 0) + p.remaining);
    out[c].variants = v;
  }
  return out;
}

/** Choose passes FIFO to cover `needed` units. Returns allocations or null. */
async function planAllocation(trx, customerId, category, needed, hoursPerUnit = null) {
  const q = trx('customer_passes').where({ customer_id: customerId, category, status: 'active' }).orderBy('created_at', 'asc');
  if (hoursPerUnit) q.where('hours_per_unit', hoursPerUnit);
  const passes = await q;
  const allocations = [];
  let left = needed;
  for (const p of passes) {
    const rem = round2(Number(p.units_total) - Number(p.units_used));
    if (rem <= 0) continue;
    const take = Math.min(rem, left);
    allocations.push({ pass: p, units: take });
    left = round2(left - take);
    if (left <= 0) break;
  }
  return left > 0 ? null : allocations;
}

async function applyAllocation(trx, bookingId, allocations) {
  for (const a of allocations) {
    await trx('booking_allocations').insert({ booking_id: bookingId, pass_id: a.pass.id, units: a.units });
    const used = round2(Number(a.pass.units_used) + a.units);
    await trx('customer_passes').where({ id: a.pass.id }).update({
      units_used: used,
      status: used >= Number(a.pass.units_total) ? 'exhausted' : 'active',
      updated_at: nowIso(),
    });
  }
}

async function restoreCredits(trx, booking) {
  if (booking.credits_restored) return 0;
  const allocs = await trx('booking_allocations').where({ booking_id: booking.id });
  let total = 0;
  for (const a of allocs) {
    const p = await trx('customer_passes').where({ id: a.pass_id }).first();
    if (!p) continue;
    const used = Math.max(0, round2(Number(p.units_used) - Number(a.units)));
    await trx('customer_passes').where({ id: p.id }).update({ units_used: used, status: p.status === 'exhausted' ? 'active' : p.status, updated_at: nowIso() });
    total += Number(a.units);
  }
  await trx('bookings').where({ id: booking.id }).update({ credits_restored: true, updated_at: nowIso() });
  return total;
}

function bookingVars(b, space) {
  return {
    booking_ref: b.ref,
    space_name: space ? space.name : '',
    space_type: CATEGORY_LABEL[b.category] || b.category,
    booking_date: fmtDate(b.start_at),
    booking_time: `${fmtTime(b.start_at)} – ${fmtTime(b.end_at)}`,
    booking_when: fmtRange(b.start_at, b.end_at),
    guests: b.guests,
    units_label: b.category === 'meeting' ? `${Number(b.units)} hour(s)` : `${Number(b.units)} day pass`,
    decline_reason: b.decline_reason || '',
    cancel_reason: b.cancel_reason || '',
    booking_url: `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/account/bookings/${b.ref}`,
  };
}

async function load(bookingId) {
  const b = await knex('bookings').where({ id: bookingId }).first();
  if (!b) return {};
  const space = await knex('spaces').where({ id: b.space_id }).first();
  const customer = b.customer_id ? await knex('customers').where({ id: b.customer_id }).first() : null;
  return { b, space, customer };
}

async function emit(bookingId, event, extra = {}) {
  const { b, space, customer } = await load(bookingId);
  if (!b) return;
  await notifyCustomer(event, { customer, vars: { ...bookingVars(b, space), ...extra }, related: { type: 'booking', id: b.id }, dedupe: extra.dedupe || null });
}

/**
 * Create a booking for a customer.
 * input: { customerId, spaceId, date:'YYYY-MM-DD', time:'HH:mm', hours, guests, notes, pay:'pass'|'paid', passHours, source, adminUserId, complimentary }
 */
async function createBooking(input) {
  const R = await rules();
  const space = await knex('spaces').where({ id: input.spaceId, is_active: true }).first();
  if (!space) throw new UserError('That space is not available.');
  if (!space.is_bookable) throw new UserError('This space is booked by inquiry. Please send an event inquiry instead.');
  const category = CATEGORY_FOR_TYPE[space.type];
  const isDay = category === 'workstation' || category === 'alcove';

  let hours = Number(input.hours);
  if (isDay) hours = Number(input.passHours || 8);
  if (!hours || hours <= 0) throw new UserError('Please choose a duration.');
  const guests = Math.max(0, parseInt(input.guests || 0, 10));
  if (guests > space.guests_allowed) {
    throw new UserError(space.guests_allowed === 0 ? `${space.name} is for the pass holder only — guests aren't permitted.` : `${space.name} allows up to ${space.guests_allowed} guest(s).`);
  }

  const start = DateTime.fromISO(`${input.date}T${input.time}`, { zone: TZ });
  if (!start.isValid) throw new UserError('Please choose a valid date and time.');
  const end = start.plus({ hours });
  const h = hoursFor(start, R);
  if (!input.adminUserId) {
    if (!h) throw new UserError('We are closed on that day.');
    if (start < h.open || end > h.close) throw new UserError(`Bookings must fall within opening hours (${h.open.toFormat('h:mm a')} – ${h.close.toFormat('h:mm a')}).`);
    if (start < DateTime.now().setZone(TZ).plus({ minutes: R.min_notice_minutes })) throw new UserError('That time has passed or is too soon. Please choose a later slot.');
  }
  const pay = input.complimentary ? 'complimentary' : input.pay === 'paid' ? 'paid' : 'pass';
  if (category === 'meeting' && !input.adminUserId) {
    const min = pay === 'paid' ? R.meeting_min_hours_paid : R.meeting_min_hours_pass;
    if (hours < min) throw new UserError(`The minimum booking is ${min} hour${min > 1 ? 's' : ''}.`);
  }
  if (pay === 'paid' && category !== 'meeting') throw new UserError('Workstations and alcoves are booked with a day pass. Please buy a pass first.');

  const startUtc = start.toUTC().toISO();
  const endUtc = end.toUTC().toISO();
  const requiresApproval = Boolean(space.requires_approval) && !input.adminUserId;

  const result = await knex.transaction(async (trx) => {
    if (await closed(space.id, startUtc, endUtc, trx)) throw new UserError('The space is closed at that time. Please choose another slot.');
    if ((await overlaps(space.id, startUtc, endUtc, null, trx)) >= space.seats) throw new UserError('Sorry — that slot was just taken. Please pick another time.');

    const units = isDay ? 1 : hours;
    let allocations = [];
    if (pay === 'pass') {
      allocations = await planAllocation(trx, input.customerId, category, units, isDay ? hours : null);
      if (!allocations) {
        throw new UserError(isDay
          ? `You don't have a ${hours}-hour ${CATEGORY_LABEL[category]} pass left. Buy a pass to continue.`
          : `You need ${units} meeting hour(s) but don't have enough on your passes. Buy a pack or pay the hourly rate.`, 'NO_CREDITS');
      }
    }
    const amount = pay === 'paid' ? round2(hours * Number(space.hourly_rate || R.meeting_hourly_rate)) : 0;
    const status = pay === 'paid' ? 'awaiting_payment' : requiresApproval ? 'pending' : 'approved';
    const bookingRef = ref('BK');
    const id = await insert('bookings', {
      ref: bookingRef, customer_id: input.customerId, space_id: space.id, category,
      start_at: startUtc, end_at: endUtc, guests, payment_mode: pay, units, amount, status,
      source: input.source || 'web', customer_notes: input.notes || null,
      approved_by: status === 'approved' ? input.adminUserId || null : null,
      approved_at: status === 'approved' ? nowIso() : null,
    }, trx);
    if (allocations.length) await applyAllocation(trx, id, allocations);
    return { id, ref: bookingRef, status, amount };
  });

  if (result.status === 'pending') {
    await emit(result.id, 'booking_requested');
    const { b, space: sp, customer } = await load(result.id);
    await notifyAdmins('admin_booking_request', { vars: { ...bookingVars(b, sp), customer_name: `${customer.first_name} ${customer.last_name || ''}`.trim() }, related: { type: 'booking', id: b.id } });
  } else if (result.status === 'approved') {
    await emit(result.id, 'booking_approved');
  }
  return result;
}

async function approve(bookingId, adminUserId) {
  const b = await knex('bookings').where({ id: bookingId }).first();
  if (!b || !['pending', 'awaiting_payment'].includes(b.status)) throw new UserError('Only pending bookings can be approved.');
  if ((await overlaps(b.space_id, b.start_at, b.end_at, b.id)) >= ((await knex('spaces').where({ id: b.space_id }).first()).seats)) {
    throw new UserError('This slot is now double-booked — reschedule one of the bookings first.');
  }
  await knex('bookings').where({ id: b.id }).update({ status: 'approved', approved_by: adminUserId, approved_at: nowIso(), updated_at: nowIso() });
  await emit(b.id, 'booking_approved');
}

async function decline(bookingId, adminUserId, reason) {
  const b = await knex('bookings').where({ id: bookingId }).first();
  if (!b || !['pending', 'awaiting_payment', 'inquiry', 'quoted'].includes(b.status)) throw new UserError('This booking cannot be declined.');
  await knex.transaction(async (trx) => {
    await trx('bookings').where({ id: b.id }).update({ status: 'declined', decline_reason: reason || null, approved_by: adminUserId, updated_at: nowIso() });
    await restoreCredits(trx, b);
  });
  if (b.payment_mode === 'paid') await refundBookingPayment(b, 'Booking declined', adminUserId);
  await emit(b.id, 'booking_declined');
}

/** Policy: ≥ cancel window → credits restored / paid amount refunded; inside the window → non-refundable. */
async function cancel(bookingId, { by = 'customer', reason = '', adminUserId = null, forceRefund = false } = {}) {
  const R = await rules();
  const b = await knex('bookings').where({ id: bookingId }).first();
  if (!b || !['pending', 'approved', 'awaiting_payment', 'inquiry', 'quoted'].includes(b.status)) throw new UserError('This booking can no longer be cancelled.');
  const hoursUntil = DateTime.fromISO(b.start_at).diffNow('hours').hours;
  const inWindow = hoursUntil >= R.cancel_window_hours;
  const refundable = inWindow || forceRefund || b.status === 'pending' || b.status === 'awaiting_payment';
  let restored = 0;
  await knex.transaction(async (trx) => {
    await trx('bookings').where({ id: b.id }).update({ status: 'cancelled', cancelled_at: nowIso(), cancel_reason: reason || (by === 'customer' ? 'Cancelled by customer' : 'Cancelled by 1HomeOffice'), updated_at: nowIso() });
    if (refundable) restored = await restoreCredits(trx, b);
  });
  if (refundable && b.payment_mode === 'paid' && b.status !== 'awaiting_payment') await refundBookingPayment(b, 'Booking cancelled', adminUserId);
  await emit(b.id, 'booking_cancelled', {
    refund_note: refundable
      ? (b.payment_mode === 'pass' ? `${restored} ${b.category === 'meeting' ? 'hour(s)' : 'day pass(es)'} have been returned to your wallet.` : b.payment_mode === 'paid' ? 'Your payment will be refunded to your original card.' : '')
      : `This cancellation was made less than ${R.cancel_window_hours} hours before the start time, so it is non-refundable under our Spaces Policy.`,
  });
  if (by === 'customer') {
    const { b: bb, space, customer } = await load(b.id);
    await notifyAdmins('admin_booking_cancelled', { vars: { ...bookingVars(bb, space), customer_name: `${customer.first_name} ${customer.last_name || ''}` }, related: { type: 'booking', id: b.id } });
  }
  return { refundable, restored };
}

async function reschedule(bookingId, { date, time, hours, adminUserId = null }) {
  const R = await rules();
  const b = await knex('bookings').where({ id: bookingId }).first();
  if (!b || !['pending', 'approved'].includes(b.status)) throw new UserError('Only upcoming bookings can be rescheduled.');
  if (!adminUserId && DateTime.fromISO(b.start_at).diffNow('hours').hours < R.cancel_window_hours) {
    throw new UserError(`Changes are accepted up to ${R.cancel_window_hours} hours before the booking. Please call us for help.`);
  }
  const space = await knex('spaces').where({ id: b.space_id }).first();
  const oldHours = DateTime.fromISO(b.end_at).diff(DateTime.fromISO(b.start_at), 'hours').hours;
  const newHours = b.category === 'meeting' ? Number(hours || oldHours) : oldHours;
  const start = DateTime.fromISO(`${date}T${time}`, { zone: TZ });
  if (!start.isValid) throw new UserError('Please choose a valid date and time.');
  const end = start.plus({ hours: newHours });
  const h = hoursFor(start, R);
  if (!adminUserId) {
    if (!h || start < h.open || end > h.close) throw new UserError('Please choose a time within opening hours.');
    if (start < DateTime.now().setZone(TZ).plus({ minutes: R.min_notice_minutes })) throw new UserError('Please choose a future time.');
  }
  const s = start.toUTC().toISO();
  const e = end.toUTC().toISO();
  await knex.transaction(async (trx) => {
    if ((await overlaps(space.id, s, e, b.id, trx)) >= space.seats) throw new UserError('That slot is not available.');
    if (await closed(space.id, s, e, trx)) throw new UserError('The space is closed at that time.');
    // meeting duration change → adjust hour credits
    if (b.category === 'meeting' && newHours !== Number(b.units) && b.payment_mode === 'pass') {
      const diff = round2(newHours - Number(b.units));
      if (diff > 0) {
        const alloc = await planAllocation(trx, b.customer_id, 'meeting', diff);
        if (!alloc) throw new UserError(`You need ${diff} more meeting hour(s) for that duration.`);
        await applyAllocation(trx, b.id, alloc);
      } else {
        // give back from the latest allocation
        let give = -diff;
        const allocs = await trx('booking_allocations').where({ booking_id: b.id }).orderBy('id', 'desc');
        for (const a of allocs) {
          if (give <= 0) break;
          const take = Math.min(give, Number(a.units));
          const p = await trx('customer_passes').where({ id: a.pass_id }).first();
          await trx('customer_passes').where({ id: p.id }).update({ units_used: round2(Number(p.units_used) - take), status: 'active', updated_at: nowIso() });
          await trx('booking_allocations').where({ id: a.id }).update({ units: round2(Number(a.units) - take) });
          give = round2(give - take);
        }
      }
    }
    const status = adminUserId || !space.requires_approval ? b.status : 'pending';
    await trx('bookings').where({ id: b.id }).update({ start_at: s, end_at: e, units: b.category === 'meeting' ? newHours : b.units, status, updated_at: nowIso() });
  });
  await emit(b.id, 'booking_rescheduled');
  if (!adminUserId) {
    const { b: bb, space: sp, customer } = await load(b.id);
    await notifyAdmins('admin_booking_request', { vars: { ...bookingVars(bb, sp), customer_name: `${customer.first_name} ${customer.last_name || ''}` }, related: { type: 'booking', id: b.id } });
  }
}

async function setStatus(bookingId, status, adminUserId) {
  await knex('bookings').where({ id: bookingId }).update({ status, updated_at: nowIso() });
  if (status === 'completed') await emit(bookingId, 'booking_thank_you', { dedupe: `booking:${bookingId}:thanks` });
}

async function refundBookingPayment(b, note, adminUserId) {
  const { refundOrder } = require('./orders');
  if (!b.order_id) return;
  const order = await knex('orders').where({ id: b.order_id }).first();
  if (!order || !['paid', 'processing', 'completed'].includes(order.status)) return;
  const item = await knex('order_items').where({ order_id: order.id, item_type: 'booking', ref_id: b.id }).first();
  const amount = item ? Number(item.line_total) : Number(b.amount);
  await refundOrder(order.id, amount, note, adminUserId);
}

/** Event spaces (courtyards): inquiry → quote → deposit → balance. Spaces Policy §5.4 */
async function createEventInquiry({ customerId, spaceId, date, time, hours, guests, notes }) {
  const space = await knex('spaces').where({ id: spaceId }).first();
  if (!space) throw new UserError('Please choose an event space.');
  const start = DateTime.fromISO(`${date}T${time || '18:00'}`, { zone: TZ });
  if (!start.isValid || start < DateTime.now().setZone(TZ)) throw new UserError('Please choose a future date.');
  if (Number(guests) > space.capacity) throw new UserError(`${space.name} holds up to ${space.capacity} people.`);
  const end = start.plus({ hours: Number(hours || 3) });
  const bookingRef = ref('EV');
  const id = await insert('bookings', {
    ref: bookingRef, customer_id: customerId, space_id: space.id, category: 'event', start_at: start.toUTC().toISO(), end_at: end.toUTC().toISO(),
    guests: Number(guests || 0), payment_mode: 'quote', units: Number(hours || 3), amount: 0, status: 'inquiry', customer_notes: notes || null,
  });
  await emit(id, 'event_inquiry_received');
  const { b, customer } = await load(id);
  await notifyAdmins('admin_event_inquiry', { vars: { ...bookingVars(b, space), customer_name: `${customer.first_name} ${customer.last_name || ''}`, guests }, related: { type: 'booking', id } });
  return { id, ref: bookingRef };
}

async function quoteEvent(bookingId, { total, fnb }, adminUserId) {
  const R = await rules();
  const b = await knex('bookings').where({ id: bookingId }).first();
  if (!b || b.category !== 'event') throw new UserError('Not an event booking.');
  total = round2(Number(total));
  fnb = round2(Number(fnb || 0));
  if (!(total > 0) || fnb > total) throw new UserError('Enter a valid total (food & beverage cannot exceed the total).');
  const deposit = round2(fnb + ((total - fnb) * R.event_deposit_pct) / 100);
  const balance = round2(total - deposit);
  const due = DateTime.fromISO(b.start_at).minus({ hours: R.event_balance_due_hours }).toUTC().toISO();
  await knex('bookings').where({ id: b.id }).update({ status: 'quoted', quote_total: total, quote_fnb: fnb, deposit_amount: deposit, balance_amount: balance, balance_due_at: due, amount: total, approved_by: adminUserId, updated_at: nowIso() });
  await emit(b.id, 'event_quote_ready', { quote_total: money(total), deposit_amount: money(deposit), balance_amount: money(balance), balance_due: fmtDate(due) });
}

class UserError extends Error {
  constructor(msg, code) {
    super(msg);
    this.userFacing = true;
    this.code = code;
  }
}

module.exports = {
  rules, slotsFor, wallet, createBooking, approve, decline, cancel, reschedule, setStatus, restoreCredits,
  createEventInquiry, quoteEvent, emit, bookingVars, load, overlaps, UserError, CATEGORY_LABEL, BLOCKING, hoursFor,
};
