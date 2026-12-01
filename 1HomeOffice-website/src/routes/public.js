const express = require('express');
const { knex, insert, parseJson, getSetting } = require('../db');
const { loadPage, decorateProduct, decorateSpace, productCards, hoursText, TYPE_LABEL } = require('../lib/content');
const { ref, toBool, escapeHtml } = require('../lib/util');
const { notifyCustomer, notifyAdmins } = require('../lib/notify');
const { uploader, publicUrl } = require('../lib/uploads');
const booking = require('../lib/booking');
const rateLimit = require('express-rate-limit');

const router = express.Router();
const formLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });

// ---------- legacy URLs from the NetSuite site ----------
const REDIRECTS = {
  '/personal-mailbox': '/personal-mailboxes#plans', '/Personal-Mailbox': '/personal-mailboxes#plans',
  '/business-mailbox': '/business-mailboxes#plans', '/Business-Mailbox': '/business-mailboxes#plans',
  '/hourly': '/plans/meetingpass#passes', '/office/all-products': '/office', '/login-register': '/login', '/my_account.ssp': '/account',
};
router.use((req, res, next) => {
  if (REDIRECTS[req.path]) return res.redirect(301, REDIRECTS[req.path]);
  if (/^\/(workstation|alcove|conference-room)-/.test(req.path)) return res.redirect(301, req.path.startsWith('/conference') ? '/plans/meetingpass#passes' : '/plans/daypass#passes');
  next();
});

router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /account\nDisallow: /checkout\nSitemap: ${res.locals.appUrl}/sitemap.xml\n`);
});

router.get('/sitemap.xml', async (req, res) => {
  const base = res.locals.appUrl;
  const pages = await knex('pages').where({ status: 'published', in_sitemap: true });
  const products = await knex('products').where({ status: 'active' }).whereIn('type', ['retail', 'print']);
  const spaces = await knex('spaces').where({ is_active: true });
  const projects = await knex('projects').where({ is_published: true });
  const cats = await knex('categories').where({ is_active: true });
  const urls = [
    ...pages.map((p) => `/${p.slug}`), '/office', '/spaces', ...cats.map((c) => `/office/${c.slug}`),
    ...products.map((p) => `/${p.slug}`), ...spaces.map((s) => `/room/${s.slug}`), ...projects.map((p) => `/portfolio/${p.slug}`),
  ];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${escapeHtml(base + u.replace(/\/$/, '') || base + '/')}</loc></url>`).join('\n')}\n</urlset>`);
});

// ---------- catalogue ----------
async function listing(req, res, next, catSlug) {
  try {
    const cats = await knex('categories').where({ is_active: true }).orderBy('sort_order');
    const cat = catSlug ? cats.find((c) => c.slug === catSlug) : null;
    if (catSlug && !cat) return next();
    const q = knex('products').where({ status: 'active' }).whereIn('type', ['retail', 'print']);
    if (cat) q.where({ category_id: cat.id });
    const search = String(req.query.q || '').trim();
    if (search) q.where((w) => w.where('name', 'like', `%${search}%`).orWhere('sku', 'like', `%${search}%`));
    const sort = req.query.sort || 'featured';
    if (sort === 'price_asc') q.orderBy('price', 'asc');
    else if (sort === 'price_desc') q.orderBy('price', 'desc');
    else if (sort === 'name') q.orderBy('name', 'asc');
    else q.orderBy('sort_order');
    const products = (await q).map(decorateProduct);
    const counts = await knex('products').where({ status: 'active' }).whereIn('type', ['retail', 'print']).groupBy('category_id').select('category_id').count({ n: 'id' });
    res.render('shop/listing.njk', {
      title: cat ? cat.name : 'Office Retail — All Products', meta_description: cat ? cat.description : 'Boxes, envelopes, tapes, bubble wrap, tubes and more — order online for pickup in Chelsea.',
      cats, cat, products, sort, search, counts: Object.fromEntries(counts.map((c) => [c.category_id, Number(c.n)])),
    });
  } catch (e) {
    next(e);
  }
}
router.get('/office', (req, res, next) => listing(req, res, next, null));
router.get('/office/:cat', (req, res, next) => listing(req, res, next, req.params.cat));

// ---------- spaces ----------
router.get('/spaces', async (req, res, next) => {
  try {
    const spaces = (await knex('spaces').where({ is_active: true }).orderBy('sort_order')).map(decorateSpace);
    const groups = ['meeting', 'alcove', 'workstation', 'event'].map((t) => ({ type: t, label: TYPE_LABEL[t], spaces: spaces.filter((s) => s.type === t) }));
    res.render('spaces/index.njk', { title: 'Rooms, Alcoves & Event Spaces | 1HomeOffice Inspired Spaces', groups });
  } catch (e) {
    next(e);
  }
});

router.get('/room/:slug', async (req, res, next) => {
  try {
    const row = await knex('spaces').where({ slug: req.params.slug, is_active: true }).first();
    if (!row) return next();
    const space = decorateSpace(row);
    const category = space.type === 'meeting' ? 'meeting' : space.type;
    const plans = space.type === 'event' ? [] : await knex('plans').where({ kind: 'pass', category, is_active: true }).orderBy('sort_order');
    const others = (await knex('spaces').where({ is_active: true, type: space.type }).whereNot({ id: space.id }).orderBy('sort_order')).map(decorateSpace);
    const R = await booking.rules();
    res.render('spaces/show.njk', { title: space.meta_title || space.name, meta_description: space.meta_description, space, plans, others, hours: hoursText(R.hours), rules: R, typeLabel: TYPE_LABEL[space.type] });
  } catch (e) {
    next(e);
  }
});

router.get('/portfolio/:slug', async (req, res, next) => {
  try {
    const p = await knex('projects').where({ slug: req.params.slug, is_published: true }).first();
    if (!p) return next();
    const others = await knex('projects').where({ is_published: true }).whereNot({ id: p.id }).orderBy('sort_order');
    res.render('pages/project.njk', { title: `${p.title} | 1HomeOffice Portfolio`, meta_description: p.summary, project: { ...p, images: parseJson(p.images, []) }, others: others.map((o) => ({ ...o, images: parseJson(o.images, []) })) });
  } catch (e) {
    next(e);
  }
});

// ---------- forms ----------
const FORM_LABEL = { space_inquiry: 'space inquiry', design: 'design request', shipping_quote: 'shipping quote request', packing_quote: 'packing quote request', contact: 'message' };
const formUpload = uploader('requests', 'docs', 5);

router.post('/forms/:type', formLimiter, formUpload.array('files', 5), async (req, res, next) => {
  try {
    const type = req.params.type;
    if (!FORM_LABEL[type]) return next();
    const b = req.body || {};
    if (b.website) return res.redirect('/'); // honeypot
    const name = `${b.first_name || b.name || ''} ${b.last_name || ''}`.trim();
    const email = String(b.email || '').trim().toLowerCase();
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw Object.assign(new Error('Please add your name and a valid email address.'), { userFacing: true });

    // logged-in customer asking for an event space → straight into the booking pipeline
    if (type === 'space_inquiry' && req.customer && b.category === 'Events' && b.space_id && b.date) {
      const r = await booking.createEventInquiry({ customerId: req.customer.id, spaceId: Number(b.space_id), date: b.date, time: b.time || '18:00', hours: Number(b.hours || 3), guests: Number(b.guests || 0), notes: b.comments });
      req.session.flash = [{ type: 'success', msg: `Thanks! Event inquiry ${r.ref} is in — you can follow it under Bookings.` }];
      return res.redirect('/account/bookings');
    }

    const files = (req.files || []).map((f) => publicUrl('requests', f.filename));
    const skip = new Set(['_csrf', 'website', 'first_name', 'last_name', 'name', 'email', 'phone']);
    const data = {};
    for (const [k, v] of Object.entries(b)) if (!skip.has(k) && v !== '') data[k] = v;
    const rref = ref('RQ');
    const id = await insert('requests', { ref: rref, type, customer_id: req.customer ? req.customer.id : null, name, email, phone: b.phone || null, data: JSON.stringify(data), files: JSON.stringify(files), status: 'new' });
    if (toBool(b.newsletter)) await knex('newsletter_subscribers').insert({ email, created_at: new Date().toISOString() }).onConflict('email').ignore();

    const summary = Object.entries(data).map(([k, v]) => `- **${k.replace(/_/g, ' ')}:** ${Array.isArray(v) ? v.join(', ') : v}`).join('\n') + (files.length ? `\n- **files:** ${files.length} attached` : '');
    const person = req.customer || { id: null, first_name: name.split(' ')[0], email, phone: b.phone, notify_email: true, notify_sms: false };
    if (req.customer) await notifyCustomer('request_received', { customer: person, vars: { request_ref: rref, request_type: FORM_LABEL[type], request_summary: summary }, related: { type: 'request', id } });
    else {
      // guests get the email acknowledgement only
      const { sendCustom } = require('../lib/notify');
      const tpl = await knex('notification_templates').where({ event: 'request_received', channel: 'email', audience: 'customer' }).first();
      if (tpl) {
        const { render } = require('../lib/util');
        const v = { first_name: person.first_name, request_ref: rref, request_type: FORM_LABEL[type], request_summary: summary, site_phone: res.locals.site.phone };
        await sendCustom({ id: null, email, phone: null }, { channel: 'email', subject: render(tpl.subject, v), body: render(tpl.body, v) });
      }
    }
    await notifyAdmins('admin_new_request', { vars: { request_ref: rref, request_type: FORM_LABEL[type], customer_name: name, customer_email: email, customer_phone: b.phone || '', request_summary: summary }, related: { type: 'request', id } });
    if (req.xhr || (req.get('accept') || '').includes('application/json')) return res.json({ ok: true, ref: rref });
    req.session.flash = [{ type: 'success', msg: `Thank you! We’ve received your ${FORM_LABEL[type]} (${rref}). Our team will reply shortly — usually the same business day.` }];
    res.redirect((req.get('referer') || '/').split('#')[0] + '#form-done');
  } catch (e) {
    next(e);
  }
});

router.post('/newsletter', formLimiter, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (/^\S+@\S+\.\S+$/.test(email)) await knex('newsletter_subscribers').insert({ email, created_at: new Date().toISOString() }).onConflict('email').ignore();
  req.session.flash = [{ type: 'success', msg: 'You’re subscribed — thank you!' }];
  res.redirect((req.get('referer') || '/').split('#')[0] + '#footer');
});

// ---------- CMS pages + product detail (catch-all, keeps the old URLs working) ----------
router.get(['/', '/*splat'], async (req, res, next) => {
  try {
    const slug = decodeURIComponent(req.path.replace(/^\/+|\/+$/g, ''));
    const preview = Boolean(req.admin) && req.query.preview === '1';
    const loaded = await loadPage(slug, { preview });
    if (loaded) {
      return res.render('pages/cms.njk', {
        title: loaded.page.meta_title || loaded.page.title, meta_description: loaded.page.meta_description, og_image: loaded.page.og_image,
        page: loaded.page, blocks: loaded.blocks, isHome: slug === '',
      });
    }
    const row = await knex('products').where({ slug }).whereIn('status', ['active']).first();
    if (!row) return next();
    if (row.type === 'copy') return res.redirect(301, '/copy#order');
    if (row.type === 'service') return next();
    const product = decorateProduct(row);
    const category = product.category_id ? await knex('categories').where({ id: product.category_id }).first() : null;
    const related = category ? (await productCards({ categorySlugs: [category.slug] }, 9)).filter((p) => p.id !== product.id).slice(0, 8) : [];
    const reviews = await knex('reviews').where({ is_visible: true }).orderBy('sort_order').limit(6);
    const tabs = [['Details', product.details], ['Overview', product.description], ['Specifications', product.specs], ['Why Choose It', product.key_features], ['How It Works', product.how_it_works]].filter((t) => t[1]);
    res.render('shop/product.njk', { title: product.meta_title || product.name, meta_description: product.meta_description, product, category, related, reviews, tabs });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
