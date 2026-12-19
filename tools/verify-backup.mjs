// Prove a backup file: decrypt it, restore it into a throwaway PGlite database,
// and compare row counts table by table against what the dump says it holds.
// Usage: BACKUP_PASSPHRASE=... node tools/verify-backup.mjs /downloads/file.enc
import fs from 'node:fs';
import { decryptBuffer } from '../core/backup.mjs';

const file = process.argv[2];
if (!file) {
  console.error('usage: BACKUP_PASSPHRASE=... node tools/verify-backup.mjs <file.enc>');
  process.exit(1);
}
const passphrase = process.env.BACKUP_PASSPHRASE;
if (!passphrase) {
  console.error('BACKUP_PASSPHRASE is required');
  process.exit(1);
}

const raw = fs.readFileSync(file);
const dump = JSON.parse(decryptBuffer(raw, passphrase).toString('utf8'));
const expected = Object.fromEntries(Object.entries(dump.tables).map(([k, v]) => [k, v.length]));
console.log('dump created_at:', dump.created_at);

const { PGlite } = await import('@electric-sql/pglite');
const db = new PGlite();

const SCHEMA = `
CREATE TABLE centers (
  id text PRIMARY KEY, code text UNIQUE NOT NULL, name text NOT NULL, data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  plan text, plan_expires_at timestamptz, plan_note text);
CREATE TABLE sessions (
  token text PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  user_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE logins (
  username text PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE, user_id text NOT NULL);
CREATE TABLE report_links (
  token text PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  student_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked boolean NOT NULL DEFAULT false);
CREATE TABLE wa_queue (
  id bigserial PRIMARY KEY, center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  kind text NOT NULL, to_phone text NOT NULL, student_name text, body text NOT NULL,
  status text NOT NULL DEFAULT 'pending', mode text NOT NULL DEFAULT 'dry', payload jsonb,
  attempts integer NOT NULL DEFAULT 0, last_error text, created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz);
`;
await db.exec(SCHEMA);

const order = ['centers', 'sessions', 'logins', 'report_links', 'wa_queue'];
for (const t of order) {
  for (const row of dump.tables[t] || []) {
    const cols = Object.keys(row);
    const vals = cols.map((_, i) => '$' + (i + 1));
    await db.query(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${vals.join(',')}) ON CONFLICT DO NOTHING`, cols.map((c) => row[c]));
  }
}

let ok = true;
for (const t of order) {
  const r = await db.query(`SELECT count(*)::int AS n FROM ${t}`);
  const got = Number(r.rows[0].n);
  const want = Number(expected[t] || 0);
  const match = got === want;
  if (!match) ok = false;
  console.log(`${t}: dump=${want} restored=${got} ${match ? 'OK' : 'MISMATCH'}`);
}

// A restored centre must still open its own document.
const first = await db.query('SELECT name, code, data_z, jsonb_array_length(data->\'students\') AS students FROM centers LIMIT 1');
if (first.rows.length) {
  const c = first.rows[0];
  if (c.data_z) {
    const { gunzipSync } = await import('node:zlib');
    const doc = JSON.parse(gunzipSync(Buffer.from(c.data_z, 'base64')).toString('utf8'));
    console.log(`spot check: centre ${c.code} (${c.name}) has ${(doc.students || []).length} students inside its packed document`);
  } else {
    console.log(`spot check: centre ${c.code} (${c.name}) has ${c.students} students inside its document`);
  }
}
await db.close();
console.log(ok ? 'RESTORE VERIFIED' : 'RESTORE MISMATCH');
process.exit(ok ? 0 : 2);
