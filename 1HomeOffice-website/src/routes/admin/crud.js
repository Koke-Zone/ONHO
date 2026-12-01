/**
 * Generic list/create/edit/delete screens for catalogue and content tables.
 * Each resource declares its columns and form fields; JSON columns are (de)serialised here.
 */
const express = require('express');
const { knex, insert, nowIso, parseJson } = require('../../db');
const { flash, requireAdmin, hash } = require('../../lib/auth');
const { slugify, DateTime, TZ } = require('../../lib/util');
const { audit } = require('../../lib/audit');

const router = express.Router();
const err = (m) => Object.assign(new Error(m), { userFacing: true });

const imagesField = (key = 'images', label = 'Images') => ({ key, label, type: 'images', json: true });
const seo = [{ key: 'meta_title', label: 'SEO title', type: 'text' }, { key: 'meta_description', label: 'SEO description', type: 'textarea' }];

const RESOURCES = {
  products: {
    label: 'Products', singular: 'Product', table: 'products', minRole: 'manager', order: ['sort_order', 'asc'], search: ['name', 'sku'],
    columns: [{ key: 'images', label: '', type: 'thumb' }, { key: 'name', label: 'Name' }, { key: 'sku', label: 'SKU' }, { key: 'category_id', label: 'Category', type: 'lookup' }, { key: 'price', label: 'Price', type: 'money' }, { key: 'status', label: 'Status', type: 'badge' }],
    filters: [{ key: 'status', options: ['active', 'hidden', 'archived'] }, { key: 'type', options: ['retail', 'print', 'copy', 'service'] }],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true }, { key: 'sku', label: 'SKU', type: 'text', required: true }, { key: 'slug', label: 'URL (1homeoffice.com/…)', type: 'text' },
      { key: 'category_id', label: 'Category', type: 'select', lookup: 'categories' }, { key: 'type', label: 'Type', type: 'select', options: ['retail', 'print', 'copy', 'service'] },
      { key: 'status', label: 'Status', type: 'select', options: ['active', 'hidden', 'archived'] },
      { key: 'price', label: 'Price ($)', type: 'number' }, { key: 'compare_at_price', label: 'Compare-at price ($)', type: 'number' }, { key: 'taxable', label: 'Taxable', type: 'bool' },
      imagesField(),
      { key: 'short_description', label: 'Short description', type: 'textarea' }, { key: 'description', label: 'Description (Markdown)', type: 'md' },
      { key: 'details', label: 'Details (Markdown)', type: 'md' }, { key: 'specs', label: 'Specifications (Markdown)', type: 'md' }, { key: 'key_features', label: 'Key features (Markdown)', type: 'md' },
      { key: 'how_it_works', label: 'How it works (Markdown)', type: 'md' },
      { key: 'options', label: 'Options customers choose', type: 'list', json: true, itemLabel: 'name', fields: [{ key: 'name', label: 'Option name', type: 'text' }, { key: 'required', label: 'Required', type: 'bool' }, { key: 'values', label: 'Choices', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'price_delta', label: 'Price change ($)', type: 'number' }, { key: 'image', label: 'Image', type: 'image' }] }] },
      { key: 'faq', label: 'FAQ', type: 'list', json: true, itemLabel: 'q', fields: [{ key: 'q', label: 'Question', type: 'text' }, { key: 'a', label: 'Answer (Markdown)', type: 'md' }] },
      { key: 'requires_upload', label: 'Customer uploads a file/photo', type: 'bool' }, { key: 'upload_hint', label: 'Upload hint', type: 'text' },
      { key: 'track_stock', label: 'Track stock', type: 'bool' }, { key: 'stock_qty', label: 'Stock quantity', type: 'number' }, { key: 'pickup_available', label: 'Pickup available', type: 'bool' },
      { key: 'sort_order', label: 'Sort order', type: 'number' }, ...seo,
    ],
    before: (row) => { if (!row.slug) row.slug = slugify(row.name); },
    view: (row) => `/${row.slug}`,
  },
  categories: {
    label: 'Categories', singular: 'Category', table: 'categories', minRole: 'manager', order: ['sort_order', 'asc'],
    columns: [{ key: 'image', label: '', type: 'thumb1' }, { key: 'name', label: 'Name' }, { key: 'slug', label: 'URL' }, { key: 'is_active', label: 'Active', type: 'bool' }],
    fields: [{ key: 'name', label: 'Name', type: 'text', required: true }, { key: 'slug', label: 'URL slug', type: 'text' }, { key: 'image', label: 'Image', type: 'image' }, { key: 'description', label: 'Description', type: 'textarea' }, { key: 'sort_order', label: 'Sort order', type: 'number' }, { key: 'is_active', label: 'Active', type: 'bool' }],
    before: (row) => { if (!row.slug) row.slug = slugify(row.name); },
    view: (row) => `/office/${row.slug}`,
  },
  plans: {
    label: 'Passes & Plans', singular: 'Plan', table: 'plans', minRole: 'manager', order: ['sort_order', 'asc'],
    columns: [{ key: 'category', label: 'Category', type: 'badge' }, { key: 'name', label: 'Name' }, { key: 'units', label: 'Units', type: 'units' }, { key: 'price', label: 'Price', type: 'money' }, { key: 'compare_at_price', label: 'Was', type: 'money' }, { key: 'is_active', label: 'Active', type: 'bool' }],
    filters: [{ key: 'kind', options: ['pass', 'mailbox'] }],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true }, { key: 'code', label: 'SKU / code', type: 'text', required: true },
      { key: 'kind', label: 'Kind', type: 'select', options: ['pass', 'mailbox'] }, { key: 'category', label: 'Category', type: 'select', options: ['workstation', 'alcove', 'meeting', 'mailbox_personal', 'mailbox_business'] },
      { key: 'unit', label: 'Unit', type: 'select', options: ['day', 'hour', 'month'] }, { key: 'units', label: 'Number of units (days / hours / months)', type: 'number' },
      { key: 'hours_per_unit', label: 'Hours per day (day passes: 8 or 12)', type: 'number' },
      { key: 'price', label: 'Price ($)', type: 'number' }, { key: 'compare_at_price', label: 'Compare-at price ($) for the “Save” badge', type: 'number' }, { key: 'setup_fee', label: 'One-time setup fee ($, mailboxes)', type: 'number' },
      { key: 'badge', label: 'Badge (e.g. Best Value)', type: 'text' }, { key: 'tagline', label: 'Card text', type: 'textarea' }, { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'is_pay_as_you_go', label: 'Pay-as-you-go hourly rate', type: 'bool' }, { key: 'is_transferable', label: 'Transferable when unused', type: 'bool' },
      { key: 'is_active', label: 'On sale', type: 'bool' }, { key: 'sort_order', label: 'Sort order', type: 'number' },
    ],
  },
  spaces: {
    label: 'Spaces', singular: 'Space', table: 'spaces', minRole: 'manager', order: ['sort_order', 'asc'],
    columns: [{ key: 'images', label: '', type: 'thumb' }, { key: 'name', label: 'Name' }, { key: 'type', label: 'Type', type: 'badge' }, { key: 'capacity_label', label: 'Capacity' }, { key: 'seats', label: 'Seats' }, { key: 'requires_approval', label: 'Needs approval', type: 'bool' }, { key: 'is_active', label: 'Active', type: 'bool' }],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true }, { key: 'slug', label: 'URL (/room/…)', type: 'text' },
      { key: 'type', label: 'Type', type: 'select', options: ['meeting', 'alcove', 'workstation', 'event'] },
      { key: 'capacity_label', label: 'Capacity label', type: 'text' }, { key: 'capacity', label: 'Max people', type: 'number' },
      { key: 'seats', label: 'Bookings at the same time (e.g. number of desks)', type: 'number' }, { key: 'guests_allowed', label: 'Guests allowed per booking', type: 'number' },
      { key: 'hourly_rate', label: 'Hourly rate ($, meeting rooms)', type: 'number' }, { key: 'min_hours', label: 'Minimum hours', type: 'number' },
      { key: 'is_bookable', label: 'Bookable online (off = inquiry only)', type: 'bool' }, { key: 'requires_approval', label: 'Staff approve each booking', type: 'bool' },
      imagesField(), { key: 'short_description', label: 'Short description', type: 'textarea' }, { key: 'description', label: 'Description (Markdown)', type: 'md' },
      { key: 'amenities', label: 'Amenities (one per line)', type: 'lines', json: true }, { key: 'tour_url', label: '3D tour link', type: 'url' },
      { key: 'is_active', label: 'Active', type: 'bool' }, { key: 'sort_order', label: 'Sort order', type: 'number' }, ...seo,
    ],
    before: (row) => { if (!row.slug) row.slug = slugify(row.name); },
    view: (row) => `/room/${row.slug}`,
  },
  closures: {
    label: 'Closures & Blackouts', singular: 'Closure', table: 'closures', minRole: 'manager', order: ['start_at', 'desc'],
    columns: [{ key: 'space_id', label: 'Space', type: 'lookup' }, { key: 'start_at', label: 'From', type: 'datetime' }, { key: 'end_at', label: 'To', type: 'datetime' }, { key: 'reason', label: 'Reason' }],
    fields: [{ key: 'space_id', label: 'Space (blank = whole venue)', type: 'select', lookup: 'spaces', blank: 'Whole venue' }, { key: 'start_at', label: 'From', type: 'datetime' }, { key: 'end_at', label: 'To', type: 'datetime' }, { key: 'reason', label: 'Reason (shown to customers)', type: 'text' }],
  },
  reviews: {
    label: 'Reviews', singular: 'Review', table: 'reviews', minRole: 'manager', order: ['sort_order', 'asc'],
    columns: [{ key: 'author', label: 'Author' }, { key: 'rating', label: 'Rating' }, { key: 'text', label: 'Review', type: 'clip' }, { key: 'source', label: 'Source' }, { key: 'is_visible', label: 'Visible', type: 'bool' }],
    fields: [{ key: 'author', label: 'Author', type: 'text', required: true }, { key: 'rating', label: 'Stars (1–5)', type: 'number' }, { key: 'text', label: 'Review', type: 'textarea', required: true }, { key: 'source', label: 'Source', type: 'select', options: ['Google', 'Yelp', 'Peerspace', 'HeadBox', 'Direct'] }, { key: 'review_date', label: 'Date', type: 'date' }, { key: 'topic', label: 'Topic', type: 'select', options: ['general', 'shipping', 'mailbox', 'spaces', 'print'] }, { key: 'is_visible', label: 'Visible', type: 'bool' }, { key: 'sort_order', label: 'Sort order', type: 'number' }],
  },
  projects: {
    label: 'Portfolio', singular: 'Project', table: 'projects', minRole: 'manager', order: ['sort_order', 'asc'],
    columns: [{ key: 'images', label: '', type: 'thumb' }, { key: 'title', label: 'Title' }, { key: 'client', label: 'Client' }, { key: 'category', label: 'Category' }, { key: 'is_published', label: 'Published', type: 'bool' }],
    fields: [{ key: 'title', label: 'Title', type: 'text', required: true }, { key: 'slug', label: 'URL (/portfolio/…)', type: 'text' }, { key: 'client', label: 'Client', type: 'text' }, { key: 'category', label: 'Category', type: 'text' }, { key: 'summary', label: 'Summary', type: 'textarea' }, { key: 'body', label: 'Story (Markdown)', type: 'md' }, imagesField(), { key: 'is_published', label: 'Published', type: 'bool' }, { key: 'sort_order', label: 'Sort order', type: 'number' }],
    before: (row) => { if (!row.slug) row.slug = slugify(row.title); },
    view: (row) => `/portfolio/${row.slug}`,
  },
  templates: {
    label: 'Notification Templates', singular: 'Template', table: 'notification_templates', minRole: 'manager', order: ['event', 'asc'],
    columns: [{ key: 'event', label: 'Event' }, { key: 'channel', label: 'Channel', type: 'badge' }, { key: 'audience', label: 'To' }, { key: 'description', label: 'When', type: 'clip' }, { key: 'is_active', label: 'On', type: 'bool' }],
    filters: [{ key: 'channel', options: ['email', 'sms', 'inapp'] }, { key: 'audience', options: ['customer', 'admin'] }],
    fields: [{ key: 'event', label: 'Event key', type: 'text', required: true }, { key: 'channel', label: 'Channel', type: 'select', options: ['email', 'sms', 'inapp'] }, { key: 'audience', label: 'Audience', type: 'select', options: ['customer', 'admin'] }, { key: 'description', label: 'When it is sent', type: 'text' }, { key: 'subject', label: 'Subject / title', type: 'text' }, { key: 'body', label: 'Body — Markdown for email, plain text for SMS. Use {{variables}}.', type: 'code' }, { key: 'is_active', label: 'Active', type: 'bool' }],
    test: true,
  },
  users: {
    label: 'Staff Users', singular: 'Staff user', table: 'admin_users', minRole: 'owner', order: ['name', 'asc'],
    columns: [{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'role', label: 'Role', type: 'badge' }, { key: 'is_active', label: 'Active', type: 'bool' }, { key: 'last_login_at', label: 'Last sign-in', type: 'datetime' }],
    fields: [{ key: 'name', label: 'Name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'text', required: true }, { key: 'phone', label: 'Mobile', type: 'text' }, { key: 'role', label: 'Role', type: 'select', options: ['staff', 'manager', 'owner'] }, { key: 'password', label: 'Password (leave blank to keep)', type: 'password', virtual: true }, { key: 'is_active', label: 'Active', type: 'bool' }],
    before: async (row, body, isNew) => {
      row.email = String(row.email || '').toLowerCase();
      if (body.password) row.password_hash = await hash(body.password);
      else if (isNew) throw err('Set a password for the new user.');
    },
    hide: ['password_hash'],
  },
};

async function lookups(res) {
  const out = {};
  for (const f of res.fields.concat(res.columns || [])) {
    const t = f.lookup || (f.type === 'lookup' ? (f.key === 'category_id' ? 'categories' : 'spaces') : null);
    if (t && !out[f.key]) out[f.key] = await knex(t).select('id', 'name').orderBy('name');
  }
  return out;
}

function toForm(r, row) {
  const data = { ...row };
  for (const f of r.fields) {
    if (f.json) data[f.key] = parseJson(row[f.key], f.type === 'list' || f.type === 'images' || f.type === 'lines' ? [] : null);
    if (f.type === 'datetime' && row[f.key]) data[f.key] = DateTime.fromISO(row[f.key]).setZone(TZ).toFormat("yyyy-LL-dd'T'HH:mm");
  }
  return data;
}

function fromForm(r, data) {
  const row = {};
  for (const f of r.fields) {
    if (f.virtual) continue;
    let v = data[f.key];
    if (f.type === 'bool') v = Boolean(v);
    else if (f.type === 'number') v = v === '' || v == null ? null : Number(v);
    else if (f.type === 'select' && f.lookup) v = v ? Number(v) : null;
    else if (f.type === 'datetime') v = v ? DateTime.fromISO(v, { zone: TZ }).toUTC().toISO() : null;
    else if (typeof v === 'string') v = v.trim() === '' ? null : v;
    if (f.json) v = JSON.stringify(v ?? (f.type === 'list' || f.type === 'images' || f.type === 'lines' ? [] : null));
    if (f.required && (v === null || v === undefined || v === '')) throw err(`${f.label} is required.`);
    row[f.key] = v;
  }
  return row;
}

for (const [key, r] of Object.entries(RESOURCES)) {
  const guard = requireAdmin(r.minRole || 'manager');
  router.get(`/${key}`, guard, async (req, res, next) => {
    try {
      const q = knex(r.table).orderBy(...r.order).limit(500);
      for (const fl of r.filters || []) if (req.query[fl.key]) q.where(fl.key, req.query[fl.key]);
      if (req.query.q && r.search) q.where((w) => r.search.forEach((s, i) => (i ? w.orWhere(s, 'like', `%${req.query.q}%`) : w.where(s, 'like', `%${req.query.q}%`))));
      const rows = await q;
      res.render('admin/crud/list.njk', { title: r.label, r, key, rows, lk: await lookups(r), f: req.query });
    } catch (e) {
      next(e);
    }
  });
  router.get(`/${key}/new`, guard, async (req, res, next) => {
    try {
      res.render('admin/crud/form.njk', { title: `New ${r.singular}`, r, key, data: { is_active: true, is_visible: true, is_published: true, status: 'active', rating: 5, ...req.query }, lk: await lookups(r), isNew: true });
    } catch (e) {
      next(e);
    }
  });
  router.get(`/${key}/:id`, guard, async (req, res, next) => {
    try {
      const row = await knex(r.table).where({ id: Number(req.params.id) }).first();
      if (!row) return next();
      res.render('admin/crud/form.njk', { title: `Edit ${r.singular}`, r, key, row, data: toForm(r, row), lk: await lookups(r), isNew: false, viewUrl: r.view ? r.view(row) : null });
    } catch (e) {
      next(e);
    }
  });
  router.post(`/${key}/:id`, guard, async (req, res, next) => {
    try {
      const body = JSON.parse(req.body.__json || '{}');
      const isNew = req.params.id === 'new';
      const row = fromForm(r, body);
      if (r.before) await r.before(row, body, isNew);
      let id;
      if (isNew) id = await insert(r.table, row);
      else {
        id = Number(req.params.id);
        await knex(r.table).where({ id }).update({ ...row, updated_at: nowIso() });
      }
      await audit(req, `${key}.${isNew ? 'create' : 'update'}`, key, id);
      flash(req, 'success', `${r.singular} saved.`);
      res.redirect(`/admin/${key}/${id}`);
    } catch (e) {
      if (e.userFacing || /UNIQUE|unique/.test(e.message)) {
        flash(req, 'error', e.userFacing ? e.message : 'That value must be unique (e.g. SKU, URL or email already in use).');
        return res.redirect(req.get('referer') || `/admin/${key}`);
      }
      next(e);
    }
  });
  router.post(`/${key}/:id/delete`, requireAdmin('owner'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (key === 'users' && id === req.admin.id) throw err('You can’t delete your own account.');
      await knex(r.table).where({ id }).del();
      await audit(req, `${key}.delete`, key, id);
      flash(req, 'success', `${r.singular} deleted.`);
      res.redirect(`/admin/${key}`);
    } catch (e) {
      if (e.userFacing || /FOREIGN|foreign/.test(e.message)) {
        flash(req, 'error', e.userFacing ? e.message : 'This record is in use (orders or bookings reference it). Hide or deactivate it instead.');
        return res.redirect(`/admin/${key}/${req.params.id}`);
      }
      next(e);
    }
  });
}

module.exports = router;
module.exports.RESOURCES = RESOURCES;
