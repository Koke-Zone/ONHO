const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { knex } = require('../db');

const hash = (pw) => bcrypt.hash(pw, 11);
const verify = (pw, h) => (h ? bcrypt.compare(String(pw || ''), h) : Promise.resolve(false));

function csrfToken(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(18).toString('hex');
  return req.session.csrf;
}

function verifyCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token') || req.query._csrf;
  if (sent && req.session.csrf && sent === req.session.csrf) return next();
  res.status(403);
  if (req.accepts(['html', 'json']) === 'json' || req.xhr) return res.json({ error: 'Your session expired. Please refresh the page and try again.' });
  return res.render('pages/error.njk', { title: 'Session expired', message: 'Your session expired. Please go back, refresh the page and try again.' });
}

async function loadUsers(req, res, next) {
  try {
    res.locals.customer = null;
    res.locals.admin = null;
    if (req.session.cid) {
      const c = await knex('customers').where({ id: req.session.cid, status: 'active' }).first();
      if (c) { res.locals.customer = c; req.customer = c; } else req.session.cid = null;
    }
    if (req.session.aid) {
      const a = await knex('admin_users').where({ id: req.session.aid, is_active: true }).first();
      if (a) { res.locals.admin = a; req.admin = a; } else req.session.aid = null;
    }
    res.locals.csrf = csrfToken(req);
    res.locals.flash = req.session.flash || [];
    req.session.flash = [];
    next();
  } catch (e) {
    next(e);
  }
}

function flash(req, type, msg) {
  req.session.flash = (req.session.flash || []).concat([{ type, msg }]);
}

function requireCustomer(req, res, next) {
  if (req.customer) return next();
  if (req.xhr || req.accepts(['html', 'json']) === 'json') return res.status(401).json({ error: 'Please sign in.' });
  return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

const ROLE_RANK = { staff: 1, manager: 2, owner: 3 };
function requireAdmin(minRole = 'staff') {
  return (req, res, next) => {
    if (!req.admin) return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
    if ((ROLE_RANK[req.admin.role] || 0) < ROLE_RANK[minRole]) {
      res.status(403);
      return res.render('admin/denied.njk', { title: 'Access denied' });
    }
    next();
  };
}

const can = (admin, minRole) => Boolean(admin) && (ROLE_RANK[admin.role] || 0) >= ROLE_RANK[minRole];

module.exports = { hash, verify, csrfToken, verifyCsrf, loadUsers, flash, requireCustomer, requireAdmin, can };
