/**
 * Cart pricing, order creation, payment fulfilment and refunds.
 */
const { knex, insert, getSetting, nowIso, parseJson } = require('../db');
const { round2, money, ref, DateTime, TZ, fmtDate } = require('./util');
const { notifyCustomer, notifyAdmins } = require('./notify');
const payments = require('./payments');

class CartError extends Error { constructor(m) { super(m); this.userFacing = true; } }

/** Copy pricing matrix (Settings → Copy Pricing). Price per printed side. */
async function copyUnitPrice(opts) {
  const cfg = (await getSetting('copy_pricing')) || {};
  const base = (cfg.base || {})[`${opts.size}|${opts.color}`];
  if (base == null) throw new CartError('Please choose all copy options.');
  let p = Number(base);
  p *= Number((cfg.paper_multiplier || {})[opts.paper] ?? 1);
  if (opts.side === 'Double Side') p *= Number(cfg.double_side_multiplier ?? 1.8);
  p += Number((cfg.punch_fee_per_page || {})[opts.punch] ?? 0);
  const min = Number(cfg.min_price ?? 0.25);
  const max = Number(cfg.max_price ?? 3.5);
  return round2(Math.min(max, Math.max(min, p)));
}

/** Expand raw cart items into priced lines. Invalid lines are dropped with a message. */
async function priceCart(items, customerId = null) {
  const tax = (await getSetting('tax')) || { rate: 8.875, services_taxable: false };
  const lines = [];
  const problems = [];
  for (const it of items || []) {
    try {
      if (it.type === 'product') {
        const p = await knex('products').where({ id: it.id }).first();
        if (!p || p.status !== 'active') throw new CartError('An item in your cart is no longer available and was removed.');
        let unit = Number(p.price);
        let name = p.name;
        let qty = Math.max(1, parseInt(it.qty || 1, 10));
        const opts = it.options || {};
        if (p.type === 'copy') {
          unit = await copyUnitPrice(opts);
          const pages = Math.max(1, parseInt(it.pages || 1, 10));
          const copies = Math.max(1, parseInt(it.copies || 1, 10));
          qty = pages * copies;
          name = `Copy — ${opts.size}, ${opts.color}, ${opts.side}, ${opts.paper}${opts.punch && opts.punch !== 'No Punch Hole' ? ', ' + opts.punch : ''}`;
        } else {
          const defs = parseJson(p.options, []);
          for (const d of defs) {
            const sel = (d.values || []).find((v) => v.label === opts[d.name]);
            if (sel && sel.price_delta) unit += Number(sel.price_delta);
          }
          if (p.track_stock && p.stock_qty != null && qty > p.stock_qty) {
            qty = Math.max(0, p.stock_qty);
            if (!qty) throw new CartError(`${p.name} is out of stock and was removed.`);
            problems.push(`Only ${qty} of ${p.name} available — quantity updated.`);
          }
        }
        lines.push({ ...it, item_type: 'product', ref_id: p.id, sku: p.sku, name, qty, unit_price: unit, line_total: round2(unit * qty), taxable: Boolean(p.taxable), image: parseJson(p.images, [])[0], url: '/' + p.slug, options: opts, product_type: p.type });
      } else if (it.type === 'plan') {
        const pl = await knex('plans').where({ id: it.id, is_active: true }).first();
        if (!pl) throw new CartError('A pass in your cart is no longer available and was removed.');
        const qty = pl.kind === 'mailbox' ? 1 : Math.max(1, parseInt(it.qty || 1, 10));
        const opts = {};
        if (pl.kind === 'mailbox') {
          opts.start_date = it.start_date || DateTime.now().setZone(TZ).toISODate();
          if (it.business_name) opts.business_name = it.business_name;
        }
        lines.push({ ...it, item_type: 'plan', ref_id: pl.id, sku: pl.code, name: planLabel(pl), qty, unit_price: Number(pl.price), line_total: round2(Number(pl.price) * qty), taxable: Boolean(tax.services_taxable), options: opts, plan: pl });
        // one-time setup fee for first-time individual mailbox customers
        if (pl.kind === 'mailbox' && Number(pl.setup_fee) > 0) {
          const prior = customerId ? await knex('subscriptions').where({ customer_id: customerId }).first('id') : null;
          if (!prior) lines.push({ key: it.key + ':fee', item_type: 'fee', ref_id: pl.id, sku: 'MBOX-SETUP', name: 'One-time mailbox setup fee', qty: 1, unit_price: Number(pl.setup_fee), line_total: Number(pl.setup_fee), taxable: false, locked: true });
        }
      } else if (it.type === 'booking') {
        const b = await knex('bookings').where({ id: it.id, status: 'awaiting_payment' }).first();
        if (!b) throw new CartError('A booking hold in your cart expired and was removed.');
        const space = await knex('spaces').where({ id: b.space_id }).first();
        lines.push({ ...it, item_type: 'booking', ref_id: b.id, sku: 'WKSP-CFRM-0PACK-1HOUR', name: `${space.name} — ${Number(b.units)} hour(s) on ${fmtDate(b.start_at)} (${b.ref})`, qty: 1, unit_price: Number(b.amount), line_total: Number(b.amount), taxable: Boolean(tax.services_taxable), locked: true });
      } else if (it.type === 'event_deposit' || it.type === 'event_balance') {
        const b = await knex('bookings').where({ id: it.id }).first();
        if (!b || !['quoted', 'approved'].includes(b.status)) throw new CartError('That event payment is no longer due.');
        const amt = it.type === 'event_deposit' ? Number(b.deposit_amount) : Number(b.balance_amount);
        const space = await knex('spaces').where({ id: b.space_id }).first();
        lines.push({ ...it, item_type: 'booking', ref_id: b.id, sku: it.type === 'event_deposit' ? 'EVENT-DEPOSIT' : 'EVENT-BALANCE', name: `${space.name} event ${it.type === 'event_deposit' ? 'deposit' : 'balance'} — ${fmtDate(b.start_at)} (${b.ref})`, qty: 1, unit_price: amt, line_total: amt, taxable: false, locked: true, options: { payment: it.type } });
      }
    } catch (e) {
      if (e.userFacing) problems.push(e.message);
      else throw e;
    }
  }
  // one service fee per order that contains copy jobs (Settings → Copy Pricing)
  if (lines.some((l) => l.product_type === 'copy')) {
    const fee = Number(((await getSetting('copy_pricing')) || {}).service_fee || 0);
    if (fee > 0) lines.push({ key: 'copy-fee', item_type: 'fee', ref_id: null, sku: 'CPPR-SERCHRG', name: 'Copy service fee', qty: 1, unit_price: fee, line_total: fee, taxable: true, locked: true });
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.line_total, 0));
  const taxable = round2(lines.filter((l) => l.taxable).reduce((s, l) => s + l.line_total, 0));
  const taxAmt = round2((taxable * Number(tax.rate || 0)) / 100);
  return { lines, problems, subtotal, tax: taxAmt, tax_rate: Number(tax.rate || 0), total: round2(subtotal + taxAmt), needsAccount: lines.some((l) => l.item_type !== 'product') };
}

function planLabel(pl) {
  const cat = { workstation: 'Workstation', alcove: 'Private Alcove', meeting: 'Meeting Room', mailbox_personal: 'Personal Mailbox', mailbox_business: 'Business Mailbox' }[pl.category] || '';
  return `${cat} — ${pl.name}`;
}

async function createOrder({ customer, priced, fulfillment, notes, billing }) {
  if (!priced.lines.length) throw new CartError('Your cart is empty.');
  return knex.transaction(async (trx) => {
    const number = ref('ONHO');
    const id = await insert('orders', {
      number, customer_id: customer ? customer.id : null, status: 'pending_payment',
      fulfillment: priced.lines.every((l) => l.item_type !== 'product') ? 'digital' : fulfillment || 'pickup',
      subtotal: priced.subtotal, tax: priced.tax, total: priced.total, email: customer ? customer.email : billing.email,
      phone: customer ? customer.phone : billing.phone, billing: JSON.stringify(billing || {}), customer_notes: notes || null,
    }, trx);
    for (const l of priced.lines) {
      await trx('order_items').insert({
        order_id: id, item_type: l.item_type, ref_id: l.ref_id, sku: l.sku, name: l.name, options: JSON.stringify(l.options || {}),
        file_url: l.file_url || null, qty: l.qty, unit_price: l.unit_price, line_total: l.line_total, taxable: l.taxable,
      });
    }
    // link paid bookings to the order
    for (const l of priced.lines.filter((x) => x.item_type === 'booking')) await trx('bookings').where({ id: l.ref_id }).update({ order_id: id });
    return trx('orders').where({ id }).first();
  });
}

/** Called once a payment succeeds (Stripe webhook / return, demo processor, or staff "mark paid"). Idempotent. */
async function markPaid(orderId, { provider, providerRef, label, adminUserId = null, note = null }) {
  const order = await knex('orders').where({ id: orderId }).first();
  if (!order || order.status !== 'pending_payment') return order;
  const items = await knex('order_items').where({ order_id: order.id });
  const customer = order.customer_id ? await knex('customers').where({ id: order.customer_id }).first() : null;
  const created = { passes: [], subscriptions: [], bookings: [] };

  await knex.transaction(async (trx) => {
    await trx('orders').where({ id: order.id }).update({ status: items.some((i) => i.item_type === 'product') ? 'processing' : 'completed', paid_at: nowIso(), updated_at: nowIso() });
    await trx('payments').insert({ order_id: order.id, customer_id: order.customer_id, provider, provider_ref: providerRef, type: 'charge', amount: order.total, status: 'succeeded', method_label: label, admin_user_id: adminUserId, note, created_at: nowIso() });
    for (const it of items) {
      const opts = parseJson(it.options, {});
      if (it.item_type === 'product') {
        const p = await trx('products').where({ id: it.ref_id }).first();
        if (p && p.track_stock && p.stock_qty != null) await trx('products').where({ id: p.id }).update({ stock_qty: Math.max(0, p.stock_qty - it.qty) });
      } else if (it.item_type === 'plan') {
        const pl = await trx('plans').where({ id: it.ref_id }).first();
        if (!pl || !customer) continue;
        if (pl.kind === 'pass') {
          for (let n = 0; n < it.qty; n++) {
            const pid = await insert('customer_passes', {
              customer_id: customer.id, plan_id: pl.id, order_id: order.id, category: pl.category, name: pl.name, unit: pl.unit,
              hours_per_unit: pl.unit === 'day' ? pl.hours_per_unit || 8 : null, units_total: pl.units, units_used: 0,
              is_transferable: Boolean(pl.is_transferable), status: 'active',
            }, trx);
            created.passes.push({ id: pid, plan: pl });
          }
        } else {
          const start = DateTime.fromISO(opts.start_date || DateTime.now().setZone(TZ).toISODate(), { zone: TZ });
          const end = start.plus({ months: pl.units }).minus({ days: 1 });
          const sid = await insert('subscriptions', {
            customer_id: customer.id, plan_id: pl.id, order_id: order.id, kind: pl.category === 'mailbox_business' ? 'business' : 'personal',
            business_name: opts.business_name || null, status: 'pending_setup', start_date: start.toISODate(), end_date: end.toISODate(), auto_renew: true,
          }, trx);
          created.subscriptions.push({ id: sid, plan: pl, start, end });
        }
      } else if (it.item_type === 'booking') {
        const b = await trx('bookings').where({ id: it.ref_id }).first();
        if (!b) continue;
        if (opts.payment === 'event_deposit') {
          await trx('bookings').where({ id: b.id }).update({ status: 'approved', deposit_paid_at: nowIso(), approved_at: nowIso(), order_id: order.id, updated_at: nowIso() });
          created.bookings.push({ id: b.id, event: 'event_deposit_paid' });
        } else if (opts.payment === 'event_balance') {
          await trx('bookings').where({ id: b.id }).update({ balance_paid_at: nowIso(), updated_at: nowIso() });
          created.bookings.push({ id: b.id, event: 'event_balance_paid' });
        } else {
          const space = await trx('spaces').where({ id: b.space_id }).first();
          const status = space && space.requires_approval ? 'pending' : 'approved';
          await trx('bookings').where({ id: b.id }).update({ status, order_id: order.id, approved_at: status === 'approved' ? nowIso() : null, updated_at: nowIso() });
          created.bookings.push({ id: b.id, event: status === 'pending' ? 'booking_requested' : 'booking_approved' });
        }
      }
    }
    if (order.customer_id) await trx('carts').where({ customer_id: order.customer_id }).update({ items: '[]', updated_at: nowIso() });
  });

  // ----- notifications (outside the transaction) -----
  const itemsText = items.map((i) => `- ${i.name}${i.qty > 1 ? ` × ${i.qty}` : ''} — ${money(i.line_total)}`).join('\n');
  const vars = { order_number: order.number, order_total: money(order.total), order_items: itemsText, payment_method: label || '', order_url: `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/account/orders/${order.number}` };
  if (customer) {
    await notifyCustomer('order_confirmation', { customer, vars, related: { type: 'order', id: order.id }, dedupe: `order:${order.id}:confirm` });
    if (created.passes.length) {
      const summary = created.passes.map((p) => `- ${p.plan.name} (${p.plan.units} ${p.plan.unit === 'hour' ? 'hours' : p.plan.units > 1 ? 'days' : 'day'})`).join('\n');
      await notifyCustomer('pass_purchased', { customer, vars: { ...vars, pass_summary: summary }, related: { type: 'order', id: order.id }, dedupe: `order:${order.id}:passes` });
    }
    for (const s of created.subscriptions) {
      await notifyCustomer('mailbox_order_received', { customer, vars: { ...vars, plan_name: planLabel(s.plan), start_date: fmtDate(s.start.toISODate()), end_date: fmtDate(s.end.toISODate()) }, related: { type: 'subscription', id: s.id } });
    }
    const booking = require('./booking');
    for (const b of created.bookings) await booking.emit(b.id, b.event);
  }
  await notifyAdmins('admin_new_order', { vars: { ...vars, customer_name: customer ? `${customer.first_name} ${customer.last_name || ''}` : order.email }, related: { type: 'order', id: order.id } });
  if (created.subscriptions.length) await notifyAdmins('admin_mailbox_setup', { vars: { ...vars, customer_name: customer ? `${customer.first_name} ${customer.last_name || ''}` : '' }, related: { type: 'order', id: order.id } });
  for (const b of created.bookings.filter((x) => x.event === 'booking_requested')) {
    const booking = require('./booking');
    const { b: bb, space } = await booking.load(b.id);
    await notifyAdmins('admin_booking_request', { vars: { ...booking.bookingVars(bb, space), customer_name: `${customer.first_name} ${customer.last_name || ''}` }, related: { type: 'booking', id: b.id } });
  }
  return knex('orders').where({ id: order.id }).first();
}

async function refundOrder(orderId, amount, note, adminUserId) {
  const order = await knex('orders').where({ id: orderId }).first();
  if (!order) throw new CartError('Order not found.');
  const refundable = round2(Number(order.total) - Number(order.refunded_total));
  amount = round2(Number(amount));
  if (!(amount > 0) || amount > refundable) throw new CartError(`Refund must be between $0.01 and ${money(refundable)}.`);
  const charge = await knex('payments').where({ order_id: order.id, type: 'charge', status: 'succeeded' }).orderBy('id', 'desc').first();
  if (!charge) throw new CartError('No successful payment found for this order.');
  const r = await payments.refund(charge, amount);
  await knex('payments').insert({ order_id: order.id, customer_id: order.customer_id, provider: charge.provider, provider_ref: r.ref, type: 'refund', amount, status: r.status, method_label: charge.method_label, admin_user_id: adminUserId || null, note: note || null, created_at: nowIso() });
  if (r.status !== 'succeeded') throw new CartError('The payment provider did not accept the refund.');
  const newTotal = round2(Number(order.refunded_total) + amount);
  await knex('orders').where({ id: order.id }).update({ refunded_total: newTotal, status: newTotal >= Number(order.total) ? 'refunded' : 'partially_refunded', updated_at: nowIso() });
  const customer = order.customer_id ? await knex('customers').where({ id: order.customer_id }).first() : null;
  if (customer) await notifyCustomer('order_refunded', { customer, vars: { order_number: order.number, refund_amount: money(amount), refund_note: note || '' }, related: { type: 'order', id: order.id } });
  return r;
}

module.exports = { priceCart, createOrder, markPaid, refundOrder, copyUnitPrice, planLabel, CartError };
