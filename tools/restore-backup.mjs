// Restore a backup file into a database, and prove it matches.
// Usage:
//   BACKUP_PASSPHRASE=... node tools/restore-backup.mjs /path/file.enc "postgres://scratch"
// Prints row counts per table for the dump and for the restored database.
import fs from 'node:fs';
import { decryptBuffer } from '../core/backup.mjs';

const file = process.argv[2];
const url = process.argv[3] || process.env.RESTORE_DATABASE_URL;
if (!file || !url) {
  console.error('usage: BACKUP_PASSPHRASE=... node tools/restore-backup.mjs <file.enc> <database-url>');
  process.exit(1);
}
const passphrase = process.env.BACKUP_PASSPHRASE;
if (!passphrase) {
  console.error('BACKUP_PASSPHRASE is required');
  process.exit(1);
}

const dump = JSON.parse(decryptBuffer(fs.readFileSync(file), passphrase).toString('utf8'));
const expected = Object.fromEntries(Object.entries(dump.tables).map(([k, v]) => [k, v.length]));

const pg = await import('pg');
const Pool = pg.default ? pg.default.Pool : pg.Pool;
const pool = new Pool({ connectionString: url, max: 2 });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS centers (
  id text PRIMARY KEY, code text UNIQUE NOT NULL, name text NOT NULL, data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  plan text, plan_expires_at timestamptz, plan_note text, data_z text);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  user_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS logins (
  username text PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE, user_id text NOT NULL);
CREATE TABLE IF NOT EXISTS report_links (
  token text PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  student_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS wa_queue (
  id bigserial PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  kind text NOT NULL, to_phone text NOT NULL, student_name text, body text NOT NULL,
  status text NOT NULL DEFAULT 'pending', mode text NOT NULL DEFAULT 'dry', payload jsonb,
  attempts integer NOT NULL DEFAULT 0, last_error text, created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz);
`;

await pool.query(SCHEMA);

function insertSql(table, row) {
  const cols = Object.keys(row);
  const vals = cols.map((_, i) => '$' + (i + 1));
  return { text: `INSERT INTO ${table} (${cols.join(',')}) VALUES (${vals.join(',')}) ON CONFLICT DO NOTHING`, values: cols.map((c) => row[c]) };
}

const order = ['centers', 'sessions', 'logins', 'report_links', 'wa_queue'];
for (const t of order) {
  for (const row of dump.tables[t] || []) {
    const q = insertSql(t, row);
    await pool.query(q.text, q.values);
  }
}

const got = {};
for (const t of order) {
  const r = await pool.query(`SELECT count(*)::int AS n FROM ${t}`);
  got[t] = r.rows[0].n;
}

let ok = true;
for (const t of order) {
  const match = Number(expected[t] || 0) === Number(got[t] || 0);
  if (!match) ok = false;
  console.log(`${t}: dump=${expected[t] || 0} restored=${got[t] || 0} ${match ? 'OK' : 'MISMATCH'}`);
}
await pool.end();
console.log(ok ? 'RESTORE VERIFIED' : 'RESTORE MISMATCH');
process.exit(ok ? 0 : 2);
