#!/usr/bin/env node
/*
 * Copy every image/video the site still loads from the old website (1homeoffice.com /
 * NetSuite file cabinet) into public/uploads/site/ and point the database at the local copy.
 *
 * Run this BEFORE you switch the domain's DNS to the new server — once DNS moves, the old
 * URLs stop working and those images would break.
 *
 *   npm run import-images              # download + rewrite
 *   npm run import-images -- --dry-run # just list what would be downloaded
 *
 * Safe to run more than once: files already downloaded are skipped.
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { knex } = require('../src/db');

const DRY = process.argv.includes('--dry-run');
const OUT_DIR = path.join(__dirname, '..', 'public', 'uploads', 'site');
const PUBLIC_PREFIX = '/uploads/site/';
const OLD_HOSTS = (process.env.OLD_SITE_HOSTS || '1homeoffice.com,www.1homeoffice.com,6389585.app.netsuite.com,6389585.secure.netsuite.com').split(',').map((h) => h.trim()).filter(Boolean);
const MIRRORS = ['https://1homeoffice.com', 'https://6389585.app.netsuite.com'];
const MEDIA_EXT = /\.(png|jpe?g|webp|gif|svg|avif|mp4|webm|mov|pdf)(\?|$)/i;

// content tables only — orders, notifications etc. are history and stay untouched
const TABLES = ['pages', 'page_blocks', 'menus', 'media', 'reviews', 'projects', 'categories', 'products', 'plans', 'spaces', 'settings', 'notification_templates'];

const URL_RE = /https?:\/\/[^\s"'<>\\]+?\.(?:png|jpe?g|webp|gif|svg|avif|mp4|webm|mov|pdf)(?:\?[^\s"'<>\\)]*)?(?![a-z0-9])/gi;

const isOld = (u) => { try { return OLD_HOSTS.includes(new URL(u).hostname); } catch { return false; } };

function localName(u) {
  const clean = u.split('?')[0];
  const ext = (clean.match(/\.([a-z0-9]+)$/i) || [, 'bin'])[1].toLowerCase().replace('jpeg', 'jpg');
  const base = decodeURIComponent(clean.split('/').pop()).replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 50).toLowerCase() || 'file';
  return `${base}-${crypto.createHash('md5').update(clean).digest('hex').slice(0, 8)}.${ext}`;
}

async function download(u, dest) {
  const p = new URL(u).pathname + new URL(u).search;
  const candidates = [u, ...MIRRORS.map((m) => m + p)].filter((v, i, a) => a.indexOf(v) === i);
  for (const c of candidates) {
    try {
      const res = await fetch(c, { headers: { 'user-agent': 'Mozilla/5.0 (1HomeOffice image import)' }, redirect: 'follow' });
      const type = res.headers.get('content-type') || '';
      if (!res.ok || type.includes('text/html')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100) continue;
      fs.writeFileSync(dest, buf);
      return { ok: true, bytes: buf.length, from: c };
    } catch { /* try next mirror */ }
  }
  return { ok: false };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // 1. collect URLs
  const found = new Map(); // url -> [{table, id, column}]
  for (const t of TABLES) {
    if (!(await knex.schema.hasTable(t))) continue;
    const rows = await knex(t).select('*');
    for (const r of rows) {
      for (const [col, val] of Object.entries(r)) {
        if (typeof val !== 'string' || !val.includes('http')) continue;
        const text = val.replace(/\\\//g, '/');
        for (const m of text.matchAll(URL_RE)) {
          const u = m[0];
          if (!isOld(u) || !MEDIA_EXT.test(u.split('?')[0] + '?')) continue;
          if (!found.has(u)) found.set(u, []);
          found.get(u).push({ table: t, key: r.id !== undefined ? 'id' : 'key', id: r.id !== undefined ? r.id : r.key, col });
        }
      }
    }
  }
  console.log(`Found ${found.size} media URLs on the old site.`);
  if (DRY) { for (const u of found.keys()) console.log('  ' + u); await knex.destroy(); return; }

  // 2. download
  const map = new Map();
  let ok = 0, skipped = 0, failed = [];
  for (const u of found.keys()) {
    const name = localName(u);
    const dest = path.join(OUT_DIR, name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 100) { map.set(u, PUBLIC_PREFIX + name); skipped++; continue; }
    const r = await download(u, dest);
    if (r.ok) { map.set(u, PUBLIC_PREFIX + name); ok++; process.stdout.write('.'); }
    else failed.push(u);
  }
  console.log(`\nDownloaded ${ok}, already had ${skipped}, failed ${failed.length}.`);

  // 3. rewrite the database (exact string replacement, JSON-escaped forms included)
  const touched = new Map();
  for (const [u, refs] of found) {
    const local = map.get(u);
    if (!local) continue;
    for (const ref of refs) touched.set(`${ref.table}|${ref.key}|${ref.id}|${ref.col}`, ref);
  }
  let updates = 0;
  for (const ref of touched.values()) {
    const row = await knex(ref.table).where({ [ref.key]: ref.id }).first();
    let val = row[ref.col];
    for (const [u, local] of map) {
      if (!val.includes(u) && !val.includes(u.replace(/\//g, '\\/'))) continue;
      val = val.split(u).join(local).split(u.replace(/\//g, '\\/')).join(local.replace(/\//g, '\\/'));
    }
    if (val !== row[ref.col]) { await knex(ref.table).where({ [ref.key]: ref.id }).update({ [ref.col]: val }); updates++; }
  }
  // register downloaded files in the Media Library so staff can reuse them
  if (await knex.schema.hasTable('media')) {
    for (const local of new Set(map.values())) {
      if (await knex('media').where({ url: local }).first()) continue;
      const file = path.join(OUT_DIR, path.basename(local));
      const ext = path.extname(local).slice(1);
      const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf' }[ext] || 'application/octet-stream';
      await knex('media').insert({ url: local, filename: path.basename(local), mime, size: fs.statSync(file).size, alt: '', created_at: new Date().toISOString() }).catch(() => {});
    }
  }
  console.log(`Updated ${updates} database fields to use local copies.`);
  if (failed.length) {
    console.log('\nCould not download (check these by hand, then re-run):');
    failed.forEach((u) => console.log('  ' + u));
  }
  await knex.destroy();
})().catch(async (e) => { console.error(e); await knex.destroy(); process.exit(1); });
