const express = require('express');
const fs = require('fs');
const path = require('path');
const { knex, insert, nowIso, parseJson, getSettings, setSetting } = require('../../db');
const { flash, requireAdmin } = require('../../lib/auth');
const { BLOCKS } = require('../../lib/blocks');
const { slugify } = require('../../lib/util');
const { uploader, publicUrl, ROOT } = require('../../lib/uploads');
const { audit } = require('../../lib/audit');
const { SETTINGS_SCHEMA, MENU_SCHEMA } = require('./schemas');
const notify = require('../../lib/notify');
const { render } = require('../../lib/util');

const router = express.Router();
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (!e.userFacing) return next(e);
    flash(req, 'error', e.message);
    res.redirect(req.get('referer') || '/admin/pages');
  }
};
const err = (m) => Object.assign(new Error(m), { userFacing: true });
const bust = (req) => req.app.locals.bustCache && req.app.locals.bustCache();
const readJson = (req) => {
  try {
    return JSON.parse(req.body.__json || '{}');
  } catch {
    throw err('Could not read the form — please try again.');
  }
};

/** Short human summary of a block for the page builder list. */
function summary(type, d) {
  const t = d.title || d.eyebrow || (d.slides && d.slides[0] && `${d.slides[0].title} ${d.slides[0].title_accent || ''}`) || d.form || '';
  const n = (d.items || d.slides || d.images || d.rows || []).length;
  return `${t}${n ? ` · ${n} item${n > 1 ? 's' : ''}` : ''}`.trim();
}

// ---------- pages ----------
router.get('/pages', requireAdmin('manager'), handle(async (req, res) => {
  const pages = await knex('pages as p').leftJoin('admin_users as a', 'a.id', 'p.updated_by').select('p.*', 'a.name as editor')
    .select(knex.raw('(select count(*) from page_blocks b where b.page_id = p.id) as blocks')).orderBy('p.slug');
  res.render('admin/content/pages.njk', { title: 'Pages', pages });
}));

router.post('/pages/new', requireAdmin('manager'), handle(async (req, res) => {
  const title = String(req.body.title || '').trim();
  const slug = slugify(req.body.slug || title).replace(/-/g, (m) => m);
  if (!title) throw err('Give the page a title.');
  if (await knex('pages').where({ slug }).first()) throw err('A page with that URL already exists.');
  const id = await insert('pages', { slug, title, meta_title: `${title} | 1HomeOffice`, status: 'draft', updated_by: req.admin.id });
  await insert('page_blocks', { page_id: id, type: 'hero', data: JSON.stringify({ style: 'compact', title }), sort_order: 0 });
  await audit(req, 'page.create', 'page', id, { slug });
  flash(req, 'success', 'Page created as a draft — add blocks, then publish.');
  res.redirect(`/admin/pages/${id}`);
}));

router.get('/pages/:id', requireAdmin('manager'), handle(async (req, res, next) => {
  const page = await knex('pages').where({ id: Number(req.params.id) }).first();
  if (!page) return next();
  const blocks = (await knex('page_blocks').where({ page_id: page.id }).orderBy('sort_order')).map((b) => {
    const d = parseJson(b.data, {});
    return { ...b, d, label: (BLOCKS[b.type] || {}).label || b.type, summary: summary(b.type, d) };
  });
  const groups = {};
  for (const [k, v] of Object.entries(BLOCKS)) (groups[v.group] = groups[v.group] || []).push({ key: k, label: v.label });
  res.render('admin/content/page.njk', { title: `Edit: ${page.title}`, page, blocks, blockGroups: groups });
}));

router.post('/pages/:id/meta', requireAdmin('manager'), handle(async (req, res) => {
  const b = req.body;
  const page = await knex('pages').where({ id: Number(req.params.id) }).first();
  const slug = page.slug === '' ? '' : String(b.slug || '').trim().replace(/^\/+|\/+$/g, '');
  if (slug !== page.slug && (await knex('pages').where({ slug }).first())) throw err('Another page already uses that URL.');
  await knex('pages').where({ id: page.id }).update({ title: b.title, slug, meta_title: b.meta_title || null, meta_description: b.meta_description || null, og_image: b.og_image || null, status: b.status === 'draft' ? 'draft' : 'published', in_sitemap: b.in_sitemap === 'on', updated_by: req.admin.id, updated_at: nowIso() });
  await audit(req, 'page.meta', 'page', page.id, { slug, status: b.status });
  flash(req, 'success', 'Page settings saved.');
  res.redirect(`/admin/pages/${page.id}`);
}));

router.post('/pages/:id/delete', requireAdmin('owner'), handle(async (req, res) => {
  const page = await knex('pages').where({ id: Number(req.params.id) }).first();
  if (page.slug === '') throw err('The home page cannot be deleted.');
  await knex('pages').where({ id: page.id }).del();
  await audit(req, 'page.delete', 'page', page.id, { slug: page.slug });
  flash(req, 'success', 'Page deleted.');
  res.redirect('/admin/pages');
}));

router.post('/pages/:id/blocks', requireAdmin('manager'), handle(async (req, res) => {
  const type = req.body.type;
  if (!BLOCKS[type]) throw err('Unknown block type.');
  const page = await knex('pages').where({ id: Number(req.params.id) }).first();
  const max = await knex('page_blocks').where({ page_id: page.id }).max({ m: 'sort_order' }).first();
  const id = await insert('page_blocks', { page_id: page.id, type, data: JSON.stringify({ title: BLOCKS[type].label }), sort_order: Number(max.m || 0) + 1 });
  await audit(req, 'block.add', 'page', page.id, { type });
  res.redirect(`/admin/blocks/${id}`);
}));

router.get('/blocks/:id', requireAdmin('manager'), handle(async (req, res, next) => {
  const block = await knex('page_blocks').where({ id: Number(req.params.id) }).first();
  if (!block) return next();
  const page = await knex('pages').where({ id: block.page_id }).first();
  res.render('admin/content/block.njk', { title: `Edit block: ${(BLOCKS[block.type] || {}).label}`, block, page, schema: BLOCKS[block.type], data: parseJson(block.data, {}) });
}));

router.post('/blocks/:id', requireAdmin('manager'), handle(async (req, res) => {
  const block = await knex('page_blocks').where({ id: Number(req.params.id) }).first();
  const data = readJson(req);
  const prev = parseJson(block.data, {});
  if (prev.anchor && !data.anchor) data.anchor = prev.anchor;
  await knex('page_blocks').where({ id: block.id }).update({ data: JSON.stringify(data), updated_at: nowIso() });
  await knex('pages').where({ id: block.page_id }).update({ updated_by: req.admin.id, updated_at: nowIso() });
  await audit(req, 'block.save', 'page', block.page_id, { block: block.id, type: block.type });
  flash(req, 'success', 'Block saved — changes are live.');
  res.redirect(req.body.__stay ? `/admin/blocks/${block.id}` : `/admin/pages/${block.page_id}#block-${block.id}`);
}));

router.post('/blocks/:id/:action', requireAdmin('manager'), handle(async (req, res) => {
  const block = await knex('page_blocks').where({ id: Number(req.params.id) }).first();
  const all = await knex('page_blocks').where({ page_id: block.page_id }).orderBy('sort_order');
  const idx = all.findIndex((b) => b.id === block.id);
  const a = req.params.action;
  if (a === 'up' || a === 'down') {
    const j = a === 'up' ? idx - 1 : idx + 1;
    if (j >= 0 && j < all.length) {
      [all[idx], all[j]] = [all[j], all[idx]];
      for (const [i, b] of all.entries()) await knex('page_blocks').where({ id: b.id }).update({ sort_order: i });
    }
  } else if (a === 'toggle') {
    await knex('page_blocks').where({ id: block.id }).update({ is_visible: !block.is_visible, updated_at: nowIso() });
  } else if (a === 'duplicate') {
    for (const [i, b] of all.entries()) await knex('page_blocks').where({ id: b.id }).update({ sort_order: i < idx + 1 ? i : i + 1 });
    await insert('page_blocks', { page_id: block.page_id, type: block.type, data: block.data, sort_order: idx + 1, is_visible: block.is_visible });
  } else if (a === 'delete') {
    await knex('page_blocks').where({ id: block.id }).del();
  }
  await audit(req, `block.${a}`, 'page', block.page_id, { block: block.id });
  res.redirect(`/admin/pages/${block.page_id}${a === 'delete' ? '' : `#block-${block.id}`}`);
}));

// ---------- menus ----------
router.get('/menus', requireAdmin('manager'), handle(async (req, res) => {
  const menus = await knex('menus').orderBy('key');
  res.render('admin/content/menus.njk', { title: 'Navigation Menus', menus: menus.map((m) => ({ ...m, items: parseJson(m.items, []) })), schema: MENU_SCHEMA });
}));
router.post('/menus/:key', requireAdmin('manager'), handle(async (req, res) => {
  const data = readJson(req);
  await knex('menus').where({ key: req.params.key }).update({ items: JSON.stringify(data.items || []), updated_at: nowIso() });
  bust(req);
  await audit(req, 'menu.save', 'menu', null, { key: req.params.key });
  flash(req, 'success', 'Menu saved.');
  res.redirect('/admin/menus');
}));

// ---------- media library ----------
const mediaUpload = uploader('media', 'images', 40);
router.get('/media', handle(async (req, res) => {
  const items = await knex('media').orderBy('id', 'desc').limit(500);
  if (req.query.format === 'json') return res.json({ items });
  res.render('admin/content/media.njk', { title: 'Media Library', items });
}));
router.post('/media/upload', mediaUpload.array('files', 20), handle(async (req, res) => {
  const out = [];
  for (const f of req.files || []) {
    const url = publicUrl('media', f.filename);
    await insert('media', { filename: f.originalname, url, mime: f.mimetype, size: f.size, alt: req.body.alt || null });
    out.push({ url, name: f.originalname });
  }
  if (req.xhr || (req.get('accept') || '').includes('application/json')) return res.json({ items: out });
  flash(req, 'success', `${out.length} file(s) uploaded.`);
  res.redirect('/admin/media');
}));
router.post('/media/:id/delete', requireAdmin('manager'), handle(async (req, res) => {
  const m = await knex('media').where({ id: Number(req.params.id) }).first();
  if (m) {
    const full = path.join(ROOT, 'media', path.basename(m.url));
    if (fs.existsSync(full)) fs.unlinkSync(full);
    await knex('media').where({ id: m.id }).del();
  }
  flash(req, 'success', 'File deleted.');
  res.redirect('/admin/media');
}));

// ---------- settings ----------
router.get('/settings', requireAdmin('owner'), handle(async (req, res) => {
  const settings = await getSettings();
  const section = req.query.s || 'site';
  res.render('admin/content/settings.njk', { title: 'Settings', settings, section, schema: SETTINGS_SCHEMA, status: { stripe: Boolean(process.env.STRIPE_SECRET_KEY), smtp: notify.emailConfigured(), sms: notify.smsConfigured(), db: process.env.DB_CLIENT || 'better-sqlite3' } });
}));
router.post('/settings/:section', requireAdmin('owner'), handle(async (req, res) => {
  const s = req.params.section;
  if (!SETTINGS_SCHEMA[s]) throw err('Unknown settings section.');
  const data = readJson(req);
  await setSetting(s, SETTINGS_SCHEMA[s].wrap ? data[SETTINGS_SCHEMA[s].wrap] : data);
  bust(req);
  await audit(req, 'settings.save', 'settings', null, { section: s });
  flash(req, 'success', 'Settings saved.');
  res.redirect(`/admin/settings?s=${s}`);
}));

// ---------- notifications ----------
router.get('/notifications', handle(async (req, res) => {
  const f = { channel: req.query.channel || '', status: req.query.status || '', q: (req.query.q || '').trim() };
  const q = knex('notifications as n').leftJoin('customers as c', 'c.id', 'n.customer_id').select('n.*', 'c.first_name', 'c.last_name').orderBy('n.id', 'desc').limit(300);
  if (f.channel) q.where('n.channel', f.channel);
  else q.whereIn('n.channel', ['email', 'sms']);
  if (f.status) q.where('n.status', f.status);
  if (f.q) q.where((w) => w.where('n.to_address', 'like', `%${f.q}%`).orWhere('n.event', 'like', `%${f.q}%`));
  const stats = Object.fromEntries((await knex('notifications').whereIn('channel', ['email', 'sms']).groupBy('status').select('status').count({ n: 'id' })).map((r) => [r.status, Number(r.n)]));
  res.render('admin/content/notifications.njk', { title: 'Notification Log', rows: await q, f, stats, emailOn: notify.emailConfigured(), smsOn: notify.smsConfigured() });
}));
router.get('/notifications/:id', handle(async (req, res, next) => {
  const n = await knex('notifications').where({ id: Number(req.params.id) }).first();
  if (!n) return next();
  const html = n.channel === 'email' ? await notify.emailHtml(n.subject, n.body, await notify.baseVars()) : null;
  res.render('admin/content/notification.njk', { title: 'Message', n, html });
}));
router.post('/notifications/test', requireAdmin('manager'), handle(async (req, res) => {
  const tpl = await knex('notification_templates').where({ id: Number(req.body.template_id) || 0 }).first();
  if (!tpl) throw err('Choose a template to send as a test.');
  const vars = { ...(await notify.baseVars()), first_name: req.admin.name.split(' ')[0], booking_ref: 'BK-TEST01', space_name: 'Carrara Room', booking_when: 'Mon, Dec 7 · 10:00 AM – 12:00 PM', booking_date: 'Mon, Dec 7, 2026', booking_time: '10:00 AM – 12:00 PM', order_number: 'ONHO-TEST01', order_total: '$300.00', mailbox_number: '214', mailing_address: '245 8th Avenue, #214, New York, NY 10011' };
  const target = { id: null, first_name: vars.first_name, email: req.body.email || req.admin.email, phone: req.body.phone || req.admin.phone, notify_email: true, notify_sms: true };
  const out = await notify.sendCustom(target, { channel: tpl.channel === 'sms' ? 'sms' : 'email', subject: '[TEST] ' + render(tpl.subject || tpl.event, vars), body: render(tpl.body, vars), adminUserId: req.admin.id });
  flash(req, out.status === 'failed' ? 'error' : 'success', out.status === 'failed' ? out.error : `Test ${out.status === 'simulated' ? 'logged (demo mode — no provider configured)' : 'sent'}.`);
  res.redirect(req.get('referer') || '/admin/templates');
}));

// ---------- audit ----------
router.get('/audit', requireAdmin('manager'), handle(async (req, res) => {
  const rows = await knex('audit_log as l').leftJoin('admin_users as a', 'a.id', 'l.admin_user_id').select('l.*', 'a.name as admin_name').orderBy('l.id', 'desc').limit(500);
  res.render('admin/content/audit.njk', { title: 'Activity Log', rows });
}));

module.exports = router;
