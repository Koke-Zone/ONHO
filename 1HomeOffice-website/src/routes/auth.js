const express = require('express');
const rateLimit = require('express-rate-limit');
const { knex, insert, nowIso, parseJson } = require('../db');
const { hash, verify, flash } = require('../lib/auth');
const { randomToken, sha256, DateTime } = require('../lib/util');
const { notifyCustomer } = require('../lib/notify');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/account');

/** Move an anonymous cart into the customer's cart after sign-in. */
async function mergeCart(req, customerId) {
  const token = req.session.cart;
  if (!token) return;
  const guest = await knex('carts').where({ token }).first();
  if (!guest) return;
  const mine = await knex('carts').where({ customer_id: customerId }).first();
  const items = parseJson(guest.items, []);
  if (mine) {
    await knex('carts').where({ id: mine.id }).update({ items: JSON.stringify(parseJson(mine.items, []).concat(items)), updated_at: nowIso() });
    await knex('carts').where({ id: guest.id }).del();
  } else {
    await knex('carts').where({ id: guest.id }).update({ customer_id: customerId, updated_at: nowIso() });
  }
}

router.get('/login', (req, res) => {
  if (req.customer) return res.redirect(safeNext(req.query.next));
  res.render('auth/login.njk', { title: 'Sign In', next: req.query.next || '' });
});

router.post('/login', limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const c = await knex('customers').where({ email }).first();
    if (!c || !(await verify(req.body.password, c.password_hash))) {
      flash(req, 'error', 'That email and password don’t match. Try again or reset your password.');
      return res.redirect('/login?next=' + encodeURIComponent(req.body.next || ''));
    }
    if (c.status !== 'active') {
      flash(req, 'error', 'This account is on hold. Please call us at (800) 860-6947.');
      return res.redirect('/login');
    }
    req.session.cid = c.id;
    await knex('customers').where({ id: c.id }).update({ last_login_at: nowIso() });
    await mergeCart(req, c.id);
    res.redirect(safeNext(req.body.next));
  } catch (e) {
    next(e);
  }
});

router.get('/register', (req, res) => {
  if (req.customer) return res.redirect('/account');
  res.render('auth/register.njk', { title: 'Create Your Account', next: req.query.next || '', email: req.query.email || '' });
});

router.post('/register', limiter, async (req, res, next) => {
  try {
    const b = req.body;
    const email = String(b.email || '').trim().toLowerCase();
    const errors = [];
    if (!b.first_name) errors.push('First name is required.');
    if (!/^\S+@\S+\.\S+$/.test(email)) errors.push('Please enter a valid email.');
    if (!b.password || String(b.password).length < 8) errors.push('Password must be at least 8 characters.');
    if (b.phone && String(b.phone).replace(/\D/g, '').length < 10) errors.push('Please enter a 10-digit mobile number (we use it for booking texts).');
    if (await knex('customers').where({ email }).first()) errors.push('An account with this email already exists — please sign in.');
    if (errors.length) {
      errors.forEach((m) => flash(req, 'error', m));
      return res.redirect('/register?next=' + encodeURIComponent(b.next || '') + '&email=' + encodeURIComponent(email));
    }
    const id = await insert('customers', {
      first_name: String(b.first_name).trim(), last_name: String(b.last_name || '').trim() || null, email, phone: b.phone || null,
      password_hash: await hash(b.password), company: b.company || null,
      notify_email: true, notify_sms: Boolean(b.phone), notify_marketing: b.marketing === 'on', whatsapp_opt_in: b.whatsapp === 'on',
    });
    req.session.cid = id;
    await mergeCart(req, id);
    const customer = await knex('customers').where({ id }).first();
    await notifyCustomer('account_welcome', { customer, dedupe: `welcome:${id}` });
    flash(req, 'success', `Welcome, ${customer.first_name}! Your account is ready.`);
    res.redirect(safeNext(b.next));
  } catch (e) {
    next(e);
  }
});

router.post('/logout', (req, res) => {
  req.session.cid = null;
  res.redirect('/');
});

router.get('/forgot', (req, res) => res.render('auth/forgot.njk', { title: 'Reset Your Password' }));

router.post('/forgot', limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const c = await knex('customers').where({ email }).first();
    if (c) {
      const token = randomToken(24);
      await insert('password_resets', { user_type: 'customer', user_id: c.id, token_hash: sha256(token), expires_at: DateTime.utc().plus({ hours: 1 }).toISO() });
      await notifyCustomer('password_reset', { customer: c, vars: { reset_url: `${res.locals.appUrl}/reset/${token}` } });
    }
    flash(req, 'success', 'If that email has an account, a reset link is on its way. It works for one hour.');
    res.redirect('/login');
  } catch (e) {
    next(e);
  }
});

async function findReset(token) {
  const r = await knex('password_resets').where({ token_hash: sha256(token), user_type: 'customer' }).whereNull('used_at').first();
  if (!r || r.expires_at < nowIso()) return null;
  return r;
}

router.get('/reset/:token', async (req, res) => {
  const r = await findReset(req.params.token);
  if (!r) {
    flash(req, 'error', 'That reset link has expired. Please request a new one.');
    return res.redirect('/forgot');
  }
  res.render('auth/reset.njk', { title: 'Choose a New Password', token: req.params.token });
});

router.post('/reset/:token', limiter, async (req, res, next) => {
  try {
    const r = await findReset(req.params.token);
    if (!r) return res.redirect('/forgot');
    if (!req.body.password || req.body.password.length < 8) {
      flash(req, 'error', 'Password must be at least 8 characters.');
      return res.redirect(req.originalUrl);
    }
    await knex('customers').where({ id: r.user_id }).update({ password_hash: await hash(req.body.password), updated_at: nowIso() });
    await knex('password_resets').where({ id: r.id }).update({ used_at: nowIso() });
    req.session.cid = r.user_id;
    flash(req, 'success', 'Password updated — you’re signed in.');
    res.redirect('/account');
  } catch (e) {
    next(e);
  }
});

module.exports = router;
module.exports.mergeCart = mergeCart;
