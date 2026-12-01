const express = require('express');
const fs = require('fs');
const path = require('path');
const { knex, insert, nowIso, parseJson } = require('../db');
const { randomToken, money } = require('../lib/util');
const { requireCustomer, flash } = require('../lib/auth');
const { priceCart, createOrder, markPaid, CartError } = require('../lib/orders');
const payments = require('../lib/payments');
const { uploader, publicUrl, countPages, ROOT } = require('../lib/uploads');

const router = express.Router();

// ---------- cart storage ----------
async function getCart(req, create = false) {
  if (req.customer) {
    let c = await knex('carts').where({ customer_id: req.customer.id }).first();
    if (!c && create) {
      const token = randomToken(16);
      await insert('carts', { token, customer_id: req.customer.id, items: '[]' });
      c = await knex('carts').where({ token }).first();
    }
    return c;
  }
  let token = req.session.cart;
  let c = token ? await knex('carts').where({ token }).first() : null;
  if (!c && create) {
    token = randomToken(16);
    await insert('carts', { token, items: '[]' });
    req.session.cart = token;
    c = await knex('carts').where({ token }).first();
  }
  return c;
}
async function saveItems(cart, items) {
  await knex('carts').where({ id: cart.id }).update({ items: JSON.stringify(items), updated_at: nowIso() });
}
async function addItem(req, item) {
  const cart = await getCart(req, true);
  const items = parseJson(cart.items, []);
  // merge identical simple items
  const same = items.find((i) => i.type === item.type && i.id === item.id && !i.file_url && !item.file_url && JSON.stringify(i.options || {}) === JSON.stringify(item.options || {}) && item.type !== 'booking' && !item.start_date);
  if (same && item.type !== 'plan') same.qty = Number(same.qty || 1) + Number(item.qty || 1);
  else if (item.type === 'plan' && items.some((i) => i.type === 'plan' && i.id === item.id && i.start_date)) {
    // mailbox plan already in cart — replace
    const idx = items.findIndex((i) => i.type === 'plan' && i.id === item.id);
    items[idx] = { ...item, key: items[idx].key };
  } else items.push({ ...item, key: randomToken(6) });
  await saveItems(cart, items);
  return items;
}
module.exports.addItem = addItem;
module.exports.getCart = getCart;

// ---------- uploads (copy documents, photos for prints) ----------
const docUpload = uploader('orders', 'docs', 9);
router.post('/api/upload', docUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a file.' });
  const pages = await countPages(req.file.path, req.file.mimetype);
  res.json({ url: publicUrl('orders', req.file.filename), name: req.file.originalname, pages, size: req.file.size });
});

// ---------- cart ----------
router.post('/cart/add', async (req, res, next) => {
  try {
    const b = req.body;
    const type = b.type === 'plan' ? 'plan' : 'product';
    const id = Number(b.id);
    const item = { type, id, qty: Math.max(1, parseInt(b.qty || 1, 10)) };
    if (type === 'product') {
      const p = await knex('products').where({ id, status: 'active' }).first();
      if (!p) throw new CartError('That product is no longer available.');
      item.options = typeof b.options === 'string' ? parseJson(b.options, {}) : b.options || {};
      const defs = parseJson(p.options, []);
      for (const d of defs) if (d.required && !item.options[d.name]) throw new CartError(`Please choose a ${d.name.toLowerCase()}.`);
      if (p.requires_upload) {
        if (!b.file_url || !String(b.file_url).startsWith('/uploads/orders/')) throw new CartError(p.type === 'copy' ? 'Please upload your document first.' : 'Please upload your photo first.');
        item.file_url = b.file_url;
        item.file_name = String(b.file_name || '').slice(0, 120);
      }
      if (p.type === 'copy') {
        item.pages = Math.max(1, parseInt(b.pages || 1, 10));
        item.copies = Math.max(1, parseInt(b.copies || 1, 10));
        for (const k of ['punch', 'side', 'paper', 'size', 'color']) if (!item.options[k]) throw new CartError('Please choose all five copy options.');
      }
    } else {
      const pl = await knex('plans').where({ id, is_active: true }).first();
      if (!pl) throw new CartError('That pass is no longer available.');
      if (pl.kind === 'mailbox') {
        item.qty = 1;
        item.start_date = b.start_date || null;
        item.business_name = b.business_name || null;
      }
    }
    const items = await addItem(req, item);
    const count = items.reduce((n, i) => n + Number(i.qty || 1), 0);
    if (req.xhr || (req.get('accept') || '').includes('application/json')) return res.json({ ok: true, count });
    flash(req, 'success', 'Added to your cart.');
    res.redirect(b.redirect === 'checkout' ? '/checkout' : '/cart');
  } catch (e) {
    next(e);
  }
});

router.get('/cart', async (req, res, next) => {
  try {
    const cart = await getCart(req);
    const priced = await priceCart(cart ? parseJson(cart.items, []) : [], req.customer && req.customer.id);
    if (cart && priced.problems.length) {
      const keep = new Set(priced.lines.map((l) => l.key));
      await saveItems(cart, parseJson(cart.items, []).filter((i) => keep.has(i.key)));
    }
    res.render('shop/cart.njk', { title: 'Your Cart', priced });
  } catch (e) {
    next(e);
  }
});

router.post('/cart/update', async (req, res, next) => {
  try {
    const cart = await getCart(req);
    if (!cart) return res.redirect('/cart');
    let items = parseJson(cart.items, []);
    if (req.body.remove) items = items.filter((i) => i.key !== req.body.remove);
    else {
      for (const i of items) {
        const q = req.body[`qty_${i.key}`];
        if (q !== undefined) {
          if (i.copies) i.copies = Math.max(1, parseInt(q, 10) || 1);
          else i.qty = Math.max(1, parseInt(q, 10) || 1);
        }
      }
    }
    // cancel abandoned booking holds removed from the cart
    const kept = new Set(items.map((i) => i.key));
    for (const i of parseJson(cart.items, [])) {
      if (!kept.has(i.key) && i.type === 'booking') await knex('bookings').where({ id: i.id, status: 'awaiting_payment' }).update({ status: 'cancelled', cancel_reason: 'Removed from cart', cancelled_at: nowIso() });
    }
    await saveItems(cart, items);
    res.redirect('/cart');
  } catch (e) {
    next(e);
  }
});

// ---------- checkout ----------
router.get('/checkout', requireCustomer, async (req, res, next) => {
  try {
    const cart = await getCart(req);
    const priced = await priceCart(cart ? parseJson(cart.items, []) : [], req.customer.id);
    if (!priced.lines.length) return res.redirect('/cart');
    const hasProducts = priced.lines.some((l) => l.item_type === 'product');
    res.render('shop/checkout.njk', { title: 'Checkout', priced, hasProducts });
  } catch (e) {
    next(e);
  }
});

router.post('/checkout', requireCustomer, async (req, res, next) => {
  try {
    const cart = await getCart(req);
    const priced = await priceCart(cart ? parseJson(cart.items, []) : [], req.customer.id);
    if (priced.problems.length) {
      priced.problems.forEach((p) => flash(req, 'error', p));
      return res.redirect('/cart');
    }
    if (!req.body.agree) throw new CartError('Please accept the terms to continue.');
    const b = req.body;
    if (b.phone && b.phone !== req.customer.phone) await knex('customers').where({ id: req.customer.id }).update({ phone: b.phone });
    const order = await createOrder({
      customer: { ...req.customer, phone: b.phone || req.customer.phone }, priced, fulfillment: b.fulfillment === 'delivery' ? 'delivery' : 'pickup', notes: b.notes,
      billing: { name: `${req.customer.first_name} ${req.customer.last_name || ''}`.trim(), email: req.customer.email, phone: b.phone || req.customer.phone, address: b.address || null },
    });
    const items = await knex('order_items').where({ order_id: order.id });
    const session = await payments.createCheckout(order, items);
    res.redirect(session.url);
  } catch (e) {
    next(e);
  }
});

async function ownOrder(req, number) {
  const o = await knex('orders').where({ number }).first();
  if (!o || (o.customer_id && (!req.customer || req.customer.id !== o.customer_id))) return null;
  return o;
}

router.get('/checkout/pay/:number', requireCustomer, async (req, res, next) => {
  try {
    const order = await ownOrder(req, req.params.number);
    if (!order) return next();
    if (order.status !== 'pending_payment') return res.redirect(`/checkout/complete/${order.number}`);
    const items = await knex('order_items').where({ order_id: order.id });
    if (payments.stripeConfigured()) {
      const s = await payments.createCheckout(order, items);
      return res.redirect(s.url);
    }
    res.render('shop/pay.njk', { title: 'Secure Payment', order, items, cancelled: req.query.cancelled });
  } catch (e) {
    next(e);
  }
});

router.post('/checkout/pay/:number', requireCustomer, async (req, res, next) => {
  try {
    const order = await ownOrder(req, req.params.number);
    if (!order) return next();
    if (payments.stripeConfigured()) return res.redirect(`/checkout/pay/${order.number}`);
    const r = payments.demoCharge(req.body.card);
    if (!r.ok) {
      flash(req, 'error', r.error);
      return res.redirect(`/checkout/pay/${order.number}`);
    }
    await markPaid(order.id, { provider: 'demo', providerRef: r.ref, label: r.label });
    res.redirect(`/checkout/complete/${order.number}`);
  } catch (e) {
    next(e);
  }
});

router.get('/checkout/complete/:number', requireCustomer, async (req, res, next) => {
  try {
    let order = await ownOrder(req, req.params.number);
    if (!order) return next();
    if (order.status === 'pending_payment' && req.query.session_id && payments.stripeConfigured()) {
      const s = await payments.retrieveSession(String(req.query.session_id));
      if (s && s.paid && s.orderId === order.id) order = await markPaid(order.id, { provider: 'stripe', providerRef: s.ref, label: s.label });
    }
    const items = await knex('order_items').where({ order_id: order.id });
    const kinds = new Set();
    for (const i of items) {
      if (i.item_type === 'plan') {
        const pl = await knex('plans').where({ id: i.ref_id }).first();
        if (pl) kinds.add(pl.kind);
      } else kinds.add(i.item_type);
    }
    res.render('shop/complete.njk', { title: order.status === 'pending_payment' ? 'Payment Pending' : 'Thank You!', order, items, kinds: [...kinds] });
  } catch (e) {
    next(e);
  }
});

// Download an uploaded order file (owner or staff only)
router.get('/files/orders/:name', async (req, res, next) => {
  const name = path.basename(req.params.name);
  const full = path.join(ROOT, 'orders', name);
  if (!fs.existsSync(full)) return next();
  if (!req.admin) {
    const item = await knex('order_items').where('file_url', `/uploads/orders/${name}`).first();
    const order = item ? await knex('orders').where({ id: item.order_id }).first() : null;
    if (!order || !req.customer || order.customer_id !== req.customer.id) return res.status(403).send('Forbidden');
  }
  res.download(full);
});

module.exports.router = router;
module.exports = Object.assign(router, { addItem, getCart });
