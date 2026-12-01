const knexLib = require('knex');
const config = require('../../knexfile');

const knex = knexLib(config);

const nowIso = () => new Date().toISOString();

function parseJson(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
}

/** Insert and return the new id on both SQLite and PostgreSQL. */
async function insert(table, row, trx) {
  const q = (trx || knex)(table);
  const data = { created_at: nowIso(), ...row };
  const res = await q.insert(data).returning('id');
  const first = Array.isArray(res) ? res[0] : res;
  return typeof first === 'object' && first !== null ? first.id : first;
}

async function update(table, where, row, trx) {
  return (trx || knex)(table).where(where).update({ ...row, updated_at: nowIso() });
}

/** settings are stored as JSON values keyed by string */
async function getSetting(key, fallback = null) {
  const row = await knex('settings').where({ key }).first();
  return row ? parseJson(row.value, fallback) : fallback;
}

async function getSettings() {
  const rows = await knex('settings');
  const out = {};
  for (const r of rows) out[r.key] = parseJson(r.value);
  return out;
}

async function setSetting(key, value) {
  const exists = await knex('settings').where({ key }).first();
  const payload = { value: JSON.stringify(value), updated_at: nowIso() };
  if (exists) await knex('settings').where({ key }).update(payload);
  else await knex('settings').insert({ key, ...payload });
}

module.exports = { knex, nowIso, parseJson, insert, update, getSetting, getSettings, setSetting };
