/**
 * Notification engine — email (SMTP via Nodemailer), SMS (Twilio REST) and in-app.
 * Every message is rendered from an admin-editable template and written to the
 * `notifications` table, so the admin portal has a full delivery log.
 * Without SMTP/Twilio credentials messages are logged with status "simulated".
 */
const nodemailer = require('nodemailer');
const { knex, insert, getSetting, nowIso } = require('../db');
const { render, escapeHtml } = require('./util');
const { md } = require('./md');

let transporter = null;
function mailer() {
  if (transporter !== null) return transporter;
  if (process.env.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  } else transporter = false;
  return transporter;
}

const emailConfigured = () => Boolean(process.env.SMTP_HOST);
const smsConfigured = () => Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);

function normalizePhone(p) {
  if (!p) return null;
  const digits = String(p).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return digits.length >= 10 ? '+' + digits : null;
}

async function baseVars() {
  const site = (await getSetting('site')) || {};
  const url = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  return {
    site_name: site.name || '1HomeOffice',
    site_phone: site.phone || '(800) 860-6947',
    site_email: site.email || 'info@1homeoffice.com',
    site_address: site.address || '245 8th Avenue, New York, NY 10011',
    site_url: url,
    portal_url: url + '/account',
    bookings_url: url + '/account/bookings',
    book_url: url + '/account/book',
    review_url: site.review_url || 'https://g.page/r/CTxqNJD9EL7aEBM/review',
  };
}

async function emailHtml(subject, bodyMd, vars) {
  const brand = (await getSetting('branding')) || {};
  const orange = brand.primary || '#F7980D';
  const logo = brand.logo_url || '';
  return `<!doctype html><html><body style="margin:0;background:#f6f4f1;font-family:Outfit,Helvetica,Arial,sans-serif;color:#2b2b2b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="padding:22px 28px;border-bottom:4px solid ${orange}">${logo ? `<img src="${logo}" alt="${escapeHtml(vars.site_name)}" height="34">` : `<strong style="font-size:20px">${escapeHtml(vars.site_name)}</strong>`}</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6">
<h1 style="font-size:21px;margin:0 0 14px;color:#111">${escapeHtml(subject)}</h1>
${md(bodyMd).replace(/<a /g, `<a style="color:${orange};font-weight:600" `)}
</td></tr>
<tr><td style="padding:18px 28px;background:#faf8f5;font-size:12px;color:#77797c;line-height:1.5">
${escapeHtml(vars.site_name)} · ${escapeHtml(vars.site_address)} · ${escapeHtml(vars.site_phone)}<br>
You can change your email and text preferences any time in your account under <a href="${vars.portal_url}/settings" style="color:${orange}">Notification Settings</a>.
</td></tr></table></td></tr></table></body></html>`;
}

async function deliverEmail(to, subject, html, text) {
  const t = mailer();
  if (!t) return { status: 'simulated' };
  await t.sendMail({ from: process.env.MAIL_FROM || '1HomeOffice <info@1homeoffice.com>', to, subject, html, text });
  return { status: 'sent' };
}

async function deliverSms(to, body) {
  if (!smsConfigured()) return { status: 'simulated' };
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: body }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { status: 'sent' };
}

async function alreadySent(key) {
  if (!key) return false;
  return Boolean(await knex('notifications').where({ dedupe_key: key }).first('id'));
}

async function logRow(row) {
  try {
    return await insert('notifications', row);
  } catch (e) {
    if (/unique|UNIQUE/.test(e.message)) return null; // dedupe race
    throw e;
  }
}

// Security / transactional events that ignore the opt-out toggles
const ALWAYS_EMAIL = new Set(['password_reset', 'account_welcome', 'order_confirmation']);

/**
 * Send an event to a customer across every active channel template.
 * @param {string} event
 * @param {object} opts { customer, vars, related:{type,id}, dedupe, channels }
 */
async function notifyCustomer(event, { customer, vars = {}, related = {}, dedupe = null, channels = null } = {}) {
  if (!customer) return [];
  const templates = await knex('notification_templates').where({ event, audience: 'customer', is_active: true });
  const v = { ...(await baseVars()), first_name: customer.first_name, last_name: customer.last_name || '', email: customer.email, ...vars };
  const results = [];
  for (const tpl of templates) {
    if (channels && !channels.includes(tpl.channel)) continue;
    const key = dedupe ? `${dedupe}:${tpl.channel}` : null;
    if (await alreadySent(key)) continue;
    const subject = render(tpl.subject, v);
    const body = render(tpl.body, v);
    const row = {
      customer_id: customer.id, channel: tpl.channel, event, subject, body,
      dedupe_key: key, related_type: related.type || null, related_id: related.id || null,
    };
    try {
      if (tpl.channel === 'email') {
        row.to_address = customer.email;
        if (!customer.notify_email && !ALWAYS_EMAIL.has(event)) row.status = 'skipped';
        else {
          const html = await emailHtml(subject, body, v);
          Object.assign(row, await deliverEmail(customer.email, subject, html, body));
        }
      } else if (tpl.channel === 'sms') {
        const to = normalizePhone(customer.phone);
        row.to_address = to;
        if (!to || !customer.notify_sms) row.status = 'skipped';
        else Object.assign(row, await deliverSms(to, body));
      } else {
        row.status = 'sent';
      }
    } catch (e) {
      row.status = 'failed';
      row.error = String(e.message || e).slice(0, 1000);
    }
    row.updated_at = nowIso();
    const id = await logRow(row);
    results.push({ id, channel: tpl.channel, status: row.status });
  }
  return results;
}

/** Alert staff (emails/SMS numbers configured in Settings → Notifications). */
async function notifyAdmins(event, { vars = {}, related = {}, dedupe = null } = {}) {
  const cfg = (await getSetting('notifications')) || {};
  const templates = await knex('notification_templates').where({ event, audience: 'admin', is_active: true });
  const v = { ...(await baseVars()), admin_url: (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '') + '/admin', ...vars };
  for (const tpl of templates) {
    const recipients = tpl.channel === 'email' ? cfg.admin_emails || [] : tpl.channel === 'sms' ? cfg.admin_sms || [] : ['inapp'];
    for (const to of recipients) {
      const key = dedupe ? `${dedupe}:${tpl.channel}:${to}` : null;
      if (await alreadySent(key)) continue;
      const subject = render(tpl.subject, v);
      const body = render(tpl.body, v);
      const row = { channel: tpl.channel, event, subject, body, to_address: to, dedupe_key: key, related_type: related.type || null, related_id: related.id || null };
      try {
        if (tpl.channel === 'email') Object.assign(row, await deliverEmail(to, subject, await emailHtml(subject, body, v), body));
        else if (tpl.channel === 'sms') Object.assign(row, await deliverSms(normalizePhone(to), body));
        else row.status = 'sent';
      } catch (e) {
        row.status = 'failed';
        row.error = String(e.message || e).slice(0, 1000);
      }
      await logRow(row);
    }
  }
}

/** One-off message typed by staff in the admin portal. */
async function sendCustom(customer, { channel, subject, body, adminUserId }) {
  const v = await baseVars();
  const row = { customer_id: customer.id, channel, event: 'custom_message', subject, body, related_type: 'admin', related_id: adminUserId || null };
  try {
    if (channel === 'email') {
      row.to_address = customer.email;
      Object.assign(row, await deliverEmail(customer.email, subject, await emailHtml(subject, body, v), body));
    } else if (channel === 'sms') {
      row.to_address = normalizePhone(customer.phone);
      if (!row.to_address) throw new Error('Customer has no valid mobile number');
      Object.assign(row, await deliverSms(row.to_address, body));
    } else row.status = 'sent';
  } catch (e) {
    row.status = 'failed';
    row.error = String(e.message || e);
  }
  await logRow(row);
  return row;
}

module.exports = { notifyCustomer, notifyAdmins, sendCustom, emailHtml, baseVars, emailConfigured, smsConfigured, normalizePhone };
