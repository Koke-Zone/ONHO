#!/usr/bin/env node
/*
 * Back up the database and uploaded files.
 *
 *   npm run backup
 *
 * Writes to ./backups (or BACKUP_DIR):
 *   - SQLite:   onho-db-YYYYMMDD-HHMM.sqlite   (online, consistent copy — safe while the site runs)
 *   - Postgres: onho-db-YYYYMMDD-HHMM.dump     (pg_dump custom format; needs pg_dump installed)
 *   - Files:    onho-uploads-YYYYMMDD-HHMM.tar.gz (public/uploads + private uploads)
 * Keeps the newest BACKUP_KEEP sets (default 14) and deletes older ones.
 * Schedule it daily with cron, e.g.  15 3 * * *  cd /srv/onho && npm run backup >> logs/backup.log 2>&1
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIR = path.resolve(ROOT, process.env.BACKUP_DIR || 'backups');
const KEEP = Number(process.env.BACKUP_KEEP || 14);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  const client = process.env.DB_CLIENT || 'better-sqlite3';
  if (client === 'pg') {
    const out = path.join(DIR, `onho-db-${stamp}.dump`);
    execFileSync('pg_dump', ['--format=custom', '--no-owner', '--file', out, process.env.DATABASE_URL], { stdio: 'inherit' });
    console.log('Database →', out);
  } else {
    const Database = require('better-sqlite3');
    const src = process.env.SQLITE_FILE || path.join(ROOT, 'data/onho.sqlite');
    const out = path.join(DIR, `onho-db-${stamp}.sqlite`);
    const db = new Database(src, { readonly: true, fileMustExist: true });
    await db.backup(out);
    db.close();
    console.log('Database →', out);
  }
  const uploads = ['public/uploads', 'uploads'].filter((p) => fs.existsSync(path.join(ROOT, p)));
  if (uploads.length) {
    const out = path.join(DIR, `onho-uploads-${stamp}.tar.gz`);
    execFileSync('tar', ['-czf', out, '-C', ROOT, ...uploads]);
    console.log('Files    →', out);
  }
  // retention
  const sets = fs.readdirSync(DIR).filter((f) => /^onho-(db|uploads)-\d{8}-\d{4}\./.test(f)).map((f) => f.match(/(\d{8}-\d{4})/)[1]);
  const stamps = [...new Set(sets)].sort().reverse();
  for (const old of stamps.slice(KEEP)) {
    for (const f of fs.readdirSync(DIR)) if (f.includes(old)) fs.unlinkSync(path.join(DIR, f));
    console.log('Removed old backup set', old);
  }
})().catch((e) => { console.error('Backup failed:', e.message); process.exit(1); });
