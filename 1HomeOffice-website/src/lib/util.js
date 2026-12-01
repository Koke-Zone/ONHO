const crypto = require('crypto');
const { DateTime } = require('luxon');

const TZ = process.env.BUSINESS_TZ || 'America/New_York';

/** $4.24 — standard money with cents */
function money(n) {
  const v = Number(n || 0);
  const neg = v < 0;
  const s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-$' : '$') + s;
}

/** Pass-card pricing rule: no decimals, no thousands separator ($1000, not $1,000.00) */
function moneyPlain(n) {
  const v = Math.round(Number(n || 0));
  return '$' + String(v);
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function slugify(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[×x]/g, 'x')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 150);
}

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

/** Human-friendly reference codes: BK-7F3K2Q */
function ref(prefix) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const buf = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) out += alphabet[buf[i] % alphabet.length];
  return `${prefix}-${out}`;
}

function local(iso) {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(TZ);
}

function fmtDate(iso, fmt = 'ccc, LLL d, yyyy') {
  if (!iso) return '';
  const d = iso.length <= 10 ? DateTime.fromISO(iso, { zone: TZ }) : local(iso);
  return d.isValid ? d.toFormat(fmt) : '';
}

function fmtTime(iso) {
  return iso ? local(iso).toFormat('h:mm a') : '';
}

function fmtDateTime(iso) {
  return iso ? local(iso).toFormat('ccc, LLL d · h:mm a') : '';
}

function fmtRange(startIso, endIso) {
  if (!startIso) return '';
  return `${fmtDate(startIso)} · ${fmtTime(startIso)} – ${fmtTime(endIso)}`;
}

function timeAgo(iso) {
  if (!iso) return '';
  return DateTime.fromISO(iso).toRelative() || '';
}

function titleCase(s) {
  return String(s || '').replace(/[_-]+/g, ' ').replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1));
}

/** {{var}} interpolation for notification templates */
function render(tpl, vars) {
  return String(tpl || '').replace(/{{\s*([\w.]+)\s*}}/g, (_, k) => {
    const v = k.split('.').reduce((o, p) => (o == null ? o : o[p]), vars);
    return v == null ? '' : String(v);
  });
}

function toBool(v) {
  return v === true || v === 'true' || v === 'on' || v === '1' || v === 1;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = {
  TZ, DateTime, money, moneyPlain, round2, slugify, randomToken, sha256, ref, local,
  fmtDate, fmtTime, fmtDateTime, fmtRange, timeAgo, titleCase, render, toBool, escapeHtml,
};
