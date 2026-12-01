require('dotenv').config({ quiet: true });
const path = require('path');

const client = process.env.DB_CLIENT || 'better-sqlite3';
const sqliteFile = path.resolve(__dirname, process.env.SQLITE_FILE || 'data/onho.sqlite');
if (client !== 'pg') require('fs').mkdirSync(path.dirname(sqliteFile), { recursive: true });

const base = {
  migrations: { directory: path.join(__dirname, 'src/db/migrations') },
};

module.exports =
  client === 'pg'
    ? {
        ...base,
        client: 'pg',
        connection: process.env.DATABASE_URL,
        pool: { min: 1, max: 10 },
      }
    : {
        ...base,
        client: 'better-sqlite3',
        connection: { filename: sqliteFile },
        useNullAsDefault: true,
        pool: {
          afterCreate: (conn, cb) => {
            conn.pragma('journal_mode = WAL');
            conn.pragma('foreign_keys = ON');
            cb();
          },
        },
      };
