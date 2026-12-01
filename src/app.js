require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const nunjucks = require('nunjucks');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const cookieSession = require('cookie-session');

const { knex, getSettings, parseJson } = require('./db');
const util = require('./lib/util');
const { md, safeHtml } = require('./lib/md');
const { loadUsers, verifyCsrf, can } = require('./lib/auth');
const { BLOCKS } = require('./lib/blocks');

const app = express();
const isProd = process.env.NODE_ENV === 'production';
app.set('trust proxy', 1);
app.disable('x-powered-by');

// ---------- views ----------
const env = nunjucks.configure(path.join(__dirname, 'views'), { autoescape: true, express: app, noCache: !isProd });
app.set('view engine', 'njk');
env.addFilter('money', util.money);
env.addFilter('moneyPlain', util.moneyPlain);
env.addFilter('md', (s) => new nunjucks.runtime.SafeString(md(s)));
env.addFilter('safeHtml', (s) => new nunjucks.runtime.SafeString(safeHtml(s)));
env.addFilter('json', (v) => new nunjucks.runtime.SafeString(JSON.stringify(v ?? null).replace(/</g, '\\u003c')));
env.addFilter('fromJson', (v, fb) => parseJson(v, fb === undefined ? null : fb));
env.addFilter('date', (s, f) => util.fmtDate(s, f));
env.addFilter('time', util.fmtTime);
env.addFilter('datetime', util.fmtDateTime);
env.addFilter('range', util.fmtRange);
env.addFilter('ago', util.timeAgo);
env.addFilter('titleCase', util.titleCase);
env.addFilter('isVideo', (u) => /\.(mp4|webm)(\?|$)/i.test(String(u || '')));
env.addFilter('split', (s, sep = ',') => String(s || '').split(sep).map((x) => x.trim()).filter(Boolean));
env.addFilter('initials', (s) => String(s || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase());
env.addFilter('num', (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }));
env.addFilter('stars', (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n));
env.addFilter('telHref', (s) => 'tel:+1' + String(s || '').replace(/\D/g, '').replace(/^1/, ''));
env.addGlobal('BLOCKS', BLOCKS);
env.addGlobal('can', can);
env.addGlobal('now', () => new Date().toISOString());

// ---------- middleware ----------
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'media-src': ["'self'", 'https:'],
        'frame-src': ["'self'", 'https://www.google.com', 'https://my.matterport.com', 'https://tours.headbox.com', 'https://checkout.stripe.com', 'https://www.youtube.com'],
        'script-src': ["'self'", "'unsafe-inline'", 'https://js.stripe.com'],
        'style-src': ["'self'", "'unsafe-inline'"],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'form-action': ["'self'", 'https://checkout.stripe.com'],
        'upgrade-insecure-requests': isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());
if (process.env.LOG_REQUESTS !== 'false') app.use(morgan(isProd ? 'combined' : 'dev'));

// Stripe webhook needs the raw body — mount before the body parsers
app.use('/webhooks', require('./routes/webhooks'));

// customer documents are private — served through /files/* with an ownership check
app.use(['/uploads/orders', '/uploads/requests'], (req, res) => res.status(403).send('Forbidden'));
app.use(express.static(path.join(__dirname, '../public'), { maxAge: isProd ? '7d' : 0 }));
app.use(express.urlencoded({ extended: true, limit: '2mb', parameterLimit: 5000 }));
app.use(express.json({ limit: '4mb' }));
app.use(
  cookieSession({
    name: 'onho',
    keys: [process.env.SESSION_SECRET || 'dev-secret-change-me'],
    maxAge: 30 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
  })
);
app.use(loadUsers);

// site-wide context
let cache = { at: 0 };
async function siteContext() {
  if (Date.now() - cache.at < 15000 && cache.data) return cache.data;
  const settings = await getSettings();
  const menus = {};
  for (const m of await knex('menus')) menus[m.key] = parseJson(m.items, []);
  cache = { at: Date.now(), data: { settings, menus } };
  return cache.data;
}
app.locals.bustCache = () => { cache = { at: 0 }; };

app.use(async (req, res, next) => {
  try {
    const ctx = await siteContext();
    Object.assign(res.locals, ctx);
    res.locals.site = ctx.settings.site || {};
    res.locals.brand = ctx.settings.branding || {};
    res.locals.path = req.path;
    res.locals.url = req.originalUrl;
    res.locals.appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.locals.isProd = isProd;
    res.locals.demoMode = !process.env.STRIPE_SECRET_KEY;
    // cart count
    res.locals.cartCount = 0;
    const token = req.session.cart;
    const cart = req.customer ? await knex('carts').where({ customer_id: req.customer.id }).first() : token ? await knex('carts').where({ token }).first() : null;
    if (cart) res.locals.cartCount = parseJson(cart.items, []).reduce((n, i) => n + (i.type === 'product' && i.copies ? 1 : Number(i.qty || 1)), 0);
    if (req.customer) {
      const r = await knex('notifications').where({ customer_id: req.customer.id, channel: 'inapp' }).whereNull('read_at').count({ n: 'id' }).first();
      res.locals.unread = Number(r.n);
    }
    next();
  } catch (e) {
    next(e);
  }
});

app.use(verifyCsrf);

// ---------- routes ----------
app.use('/', require('./routes/auth'));
app.use('/', require('./routes/shop'));
app.use('/account', require('./routes/account'));
app.use('/admin', require('./routes/admin'));
app.use('/', require('./routes/public'));

// ---------- errors ----------
app.use((req, res) => {
  res.status(404).render('pages/error.njk', { title: 'Page not found', code: 404, message: "We couldn't find that page. It may have moved — try the menu above or search our services." });
});
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.userFacing || err.code === 'LIMIT_FILE_SIZE') {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : err.message;
    if (req.xhr || (req.get('accept') || '').includes('application/json')) return res.status(400).json({ error: msg });
    req.session.flash = [{ type: 'error', msg }];
    return res.redirect(req.get('referer') || '/');
  }
  console.error(err);
  res.status(500);
  if (req.xhr || (req.get('accept') || '').includes('application/json')) return res.json({ error: 'Something went wrong on our side. Please try again.' });
  res.render('pages/error.njk', { title: 'Something went wrong', code: 500, message: 'Something went wrong on our side. Please try again, or call us at (800) 860-6947.' });
});

module.exports = app;
