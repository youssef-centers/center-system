// Nightly encrypted backup of the centre-system database.
// Runs inside GitHub Actions on a schedule, so it does not depend on the web app
// being awake. The dump is the same JSON shape the app produces, encrypted with
// AES-256-GCM (fresh random nonce per file, auth tag stored with the file).
//
//   node nightly.mjs encrypt <passphrase>
//   node nightly.mjs verify  <passphrase>
//   node nightly.mjs prune
import { randomBytes, scryptSync, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAGIC = Buffer.from('CSBK1');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const TABLES = ['centers', 'sessions', 'logins', 'report_links', 'wa_queue'];
const KEEP = 14;
const DIR = 'backups';

function key(passphrase, salt) {
  return scryptSync(String(passphrase), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
}

function encryptBuffer(plain, passphrase) {
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

function decryptBuffer(buf, passphrase) {
  if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('not a backup file');
  let o = MAGIC.length;
  const salt = buf.subarray(o, (o += SALT_LEN));
  const iv = buf.subarray(o, (o += IV_LEN));
  const tag = buf.subarray(o, (o += TAG_LEN));
  const decipher = createDecipheriv('aes-256-gcm', key(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(o)), decipher.final()]);
}

async function dump() {
  const pg = await import('pg');
  const Pool = pg.default ? pg.default.Pool : pg.Pool;
  const pool = new Pool({ connectionString: process.env.BACKUP_DATABASE_URL, max: 2 });
  try {
    const tables = {};
    for (const t of TABLES) {
      const r = await pool.query('SELECT * FROM ' + t);
      tables[t] = r.rows;
    }
    return { version: 1, created_at: new Date().toISOString(), tables };
  } finally {
    await pool.end().catch(() => {});
  }
}

function newest() {
  if (!fs.existsSync(DIR)) return null;
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.enc')).sort();
  return files.length ? path.join(DIR, files[files.length - 1]) : null;
}

const cmd = process.argv[2];
const passphrase = process.argv[3] || process.env.BACKUP_PASSPHRASE;

if (cmd === 'encrypt') {
  if (!passphrase) throw new Error('passphrase missing');
  const data = await dump();
  const counts = Object.fromEntries(Object.entries(data.tables).map(([k, v]) => [k, v.length]));
  const plain = Buffer.from(JSON.stringify(data), 'utf8');
  const enc = encryptBuffer(plain, passphrase);
  fs.mkdirSync(DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(DIR, 'center-system-' + stamp + '.enc');
  fs.writeFileSync(file, enc);
  fs.writeFileSync('/tmp/dump-sha256', createHash('sha256').update(plain).digest('hex'));
  console.log('wrote ' + file + ' (' + enc.length + ' bytes) rows=' + JSON.stringify(counts));
} else if (cmd === 'verify') {
  if (!passphrase) throw new Error('passphrase missing');
  const file = newest();
  if (!file) throw new Error('no backup file to verify');
  const plain = decryptBuffer(fs.readFileSync(file), passphrase);
  const data = JSON.parse(plain.toString('utf8'));
  const counts = Object.fromEntries(Object.entries(data.tables).map(([k, v]) => [k, v.length]));
  const want = fs.existsSync('/tmp/dump-sha256') ? fs.readFileSync('/tmp/dump-sha256', 'utf8').trim() : '';
  const got = createHash('sha256').update(plain).digest('hex');
  if (want && want !== got) throw new Error('decrypted dump does not match the dump that was written');
  console.log('verified ' + file + ' opens with the stored key, rows=' + JSON.stringify(counts));
} else if (cmd === 'prune') {
  if (!fs.existsSync(DIR)) process.exit(0);
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.enc')).sort();
  const extra = files.slice(0, Math.max(0, files.length - KEEP));
  extra.forEach((f) => { fs.unlinkSync(path.join(DIR, f)); console.log('pruned ' + f); });
  console.log('kept ' + Math.min(files.length, KEEP) + ' files');
} else {
  console.error('usage: node nightly.mjs encrypt|verify|prune [passphrase]');
  process.exit(1);
}
