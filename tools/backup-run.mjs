// Nightly encrypted backup of the whole database, written outside the app.
// Runs from a scheduled wake, so it does not depend on the web service being awake.
//
//   node tools/backup-run.mjs            # dump, encrypt, verify, keep the last 14
//   node tools/backup-run.mjs --verify-only <file.enc>
//
// The passphrase comes from BACKUP_PASSPHRASE, or from the 0600 key file below.
// The ciphertext lands in /downloads/backups/; nothing readable is ever written.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { collectDump, encryptBuffer, decryptBuffer } from '../core/backup.mjs';

const KEY_FILE = process.env.BACKUP_KEY_FILE || '/home/sandbox/.doh-backup-key';
const OUT_DIR = process.env.BACKUP_OUT_DIR || '/downloads/backups';
const KEEP = Number(process.env.BACKUP_KEEP || 14);
const TABLES = ['centers', 'sessions', 'logins', 'report_links', 'wa_queue'];

const passphrase = process.env.BACKUP_PASSPHRASE || readFileSync(KEY_FILE, 'utf8').trim();
if (!passphrase || passphrase.length < 16) { console.error('no usable passphrase'); process.exit(1); }

const verifyOnly = process.argv[2] === '--verify-only';
const target = verifyOnly ? process.argv[3] : null;

if (!verifyOnly) {
  const dump = await collectDump();
  const rows = Object.fromEntries(Object.entries(dump.tables).map(([k, v]) => [k, v.length]));
  const plain = Buffer.from(JSON.stringify(dump), 'utf8');
  const enc = encryptBuffer(plain, passphrase);
  mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `center-system-${stamp}.enc`;
  const path = `${OUT_DIR}/${name}`;
  writeFileSync(path, enc, { mode: 0o600 });
  console.log(JSON.stringify({ wrote: path, bytes: enc.length, sha256: createHash('sha256').update(enc).digest('hex'),
    rows, created_at: dump.created_at, kept: KEEP }));
}

// Prove the file opens and holds what the dump says it holds.
const file = target || readdirSync(OUT_DIR).filter((f) => f.endsWith('.enc')).sort().pop();
const full = target || `${OUT_DIR}/${file}`;
const dump = JSON.parse(decryptBuffer(readFileSync(full), passphrase).toString('utf8'));
const expected = Object.fromEntries(Object.entries(dump.tables).map(([k, v]) => [k, v.length]));
const { PGlite } = await import('@electric-sql/pglite');
const db = new PGlite();
await db.exec(`
CREATE TABLE centers (id text PRIMARY KEY, code text UNIQUE NOT NULL, name text NOT NULL, data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  plan text, plan_expires_at timestamptz, plan_note text, data_z text);
CREATE TABLE sessions (token text PRIMARY KEY, center_id text NOT NULL, user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE logins (username text PRIMARY KEY, center_id text NOT NULL, user_id text NOT NULL);
CREATE TABLE report_links (token text PRIMARY KEY, center_id text NOT NULL, student_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), revoked boolean NOT NULL DEFAULT false);
CREATE TABLE wa_queue (id bigserial PRIMARY KEY, center_id text NOT NULL, kind text NOT NULL, to_phone text NOT NULL,
  student_name text, body text NOT NULL, status text NOT NULL DEFAULT 'pending', mode text NOT NULL DEFAULT 'dry',
  payload jsonb, attempts integer NOT NULL DEFAULT 0, last_error text, created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz);`);
for (const t of TABLES) {
  for (const row of dump.tables[t] || []) {
    const cols = Object.keys(row);
    await db.query(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT DO NOTHING`,
      cols.map((c) => row[c]));
  }
}
const got = {};
for (const t of TABLES) got[t] = Number((await db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n);
// a centre's document lives gzipped in data_z once it has been saved by the app;
// the older jsonb copy is empty then, so count whichever one holds the document
const spot = await db.query(`SELECT code, name,
  CASE WHEN data_z IS NOT NULL THEN -1 ELSE jsonb_array_length(data->'students') END AS students,
  CASE WHEN data_z IS NOT NULL THEN -1 ELSE jsonb_array_length(data->'groups') END AS groups
  FROM centers ORDER BY code`);
await db.close();
const countsOk = TABLES.every((t) => got[t] === Number(expected[t] || 0));
console.log(JSON.stringify({ verified_file: full, dump_created_at: dump.created_at, expected, got, counts_ok: countsOk,
  centres: spot.rows }, null, 1));
if (!countsOk) process.exit(2);

// Prune old files.
if (!verifyOnly) {
  const files = readdirSync(OUT_DIR).filter((f) => f.endsWith('.enc')).sort();
  const drop = files.slice(0, Math.max(0, files.length - KEEP));
  drop.forEach((f) => { unlinkSync(`${OUT_DIR}/${f}`); });
  console.log(JSON.stringify({ pruned: drop, kept_files: readdirSync(OUT_DIR).filter((f) => f.endsWith('.enc')).length,
    newest: readdirSync(OUT_DIR).filter((f) => f.endsWith('.enc')).sort().pop(),
    newest_bytes: statSync(`${OUT_DIR}/${readdirSync(OUT_DIR).filter((f) => f.endsWith('.enc')).sort().pop()}`).size }));
}
