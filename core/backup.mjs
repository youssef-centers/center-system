// Nightly encrypted backup of the whole database.
// The dump is JSON, encrypted with AES-256-GCM (fresh random nonce per file,
// auth tag stored with the file), then pushed as ciphertext to a dedicated
// branch of the repository. The passphrase never leaves the environment.
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';

const MAGIC = Buffer.from('CSBK1');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const TABLES = ['centers', 'sessions', 'logins', 'report_links', 'wa_queue'];
const KEEP = 14;
const BRANCH = process.env.BACKUP_BRANCH || 'backups';
// Backups never go to the public app repo. The nightly job now runs in the
// private repo's GitHub Actions; this module stays for manual runs from the
// server and points at the same private repo.
const REPO = process.env.BACKUP_REPO || 'youssef-centers/center-system-backups';

function key(passphrase, salt) {
  return scryptSync(String(passphrase), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
}

export function encryptBuffer(plain, passphrase) {
  if (!passphrase || String(passphrase).length < 16) throw new Error('backup: passphrase too short');
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, body]);
}

export function decryptBuffer(buf, passphrase) {
  if (buf.length < MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN) throw new Error('backup: file too small');
  if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('backup: not a backup file');
  let o = MAGIC.length;
  const salt = buf.subarray(o, (o += SALT_LEN));
  const iv = buf.subarray(o, (o += IV_LEN));
  const tag = buf.subarray(o, (o += TAG_LEN));
  const body = buf.subarray(o);
  const decipher = createDecipheriv('aes-256-gcm', key(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

async function withPool(fn) {
  const pg = await import('pg');
  const Pool = pg.default ? pg.default.Pool : pg.Pool;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    return await fn(pool);
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function collectDump() {
  return withPool(async (pool) => {
    const tables = {};
    for (const t of TABLES) {
      const r = await pool.query(`SELECT * FROM ${t}`);
      tables[t] = r.rows;
    }
    return { version: 1, created_at: new Date().toISOString(), tables };
  });
}

async function gh(method, path, body) {
  const token = process.env.BACKUP_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) throw new Error('backup: no github token');
  const res = await fetch('https://api.github.com' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'center-system-backup',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  return { status: res.status, json };
}

async function ensureBranch() {
  const head = await gh('GET', `/repos/${REPO}/git/ref/heads/${BRANCH}`);
  if (head.status === 200) return;
  if (head.status === 401 || head.status === 403) throw new Error('backup: token refused by GitHub (' + head.status + ') for ' + REPO);
  if (head.status !== 404) throw new Error('backup: cannot read branch (' + head.status + ')');
  const main = await gh('GET', `/repos/${REPO}/git/ref/heads/main`);
  if (main.status === 404) {
    const info = await gh('GET', `/repos/${REPO}`);
    throw new Error(info.status === 404
      ? 'backup: the token cannot see ' + REPO + ' (404). It needs a token with repo scope, or a fine-grained token with access to that repository.'
      : 'backup: ' + REPO + ' has no main branch yet (' + main.status + ')');
  }
  if (main.status !== 200) throw new Error('backup: cannot read main of ' + REPO + ' (' + main.status + ')');
  const sha = main.json.object.sha;
  const made = await gh('POST', `/repos/${REPO}/git/refs`, { ref: 'refs/heads/' + BRANCH, sha });
  if (made.status >= 300) throw new Error('backup: cannot create branch (' + made.status + ')');
}

async function listBackups() {
  const r = await gh('GET', `/repos/${REPO}/contents/backups?ref=${BRANCH}`);
  if (r.status === 404) return [];
  if (r.status !== 200) throw new Error('backup: cannot list (' + r.status + ')');
  return (r.json || []).filter((f) => f.name.endsWith('.enc')).map((f) => ({ name: f.name, sha: f.sha }));
}

export async function runBackupOnce(log = () => {}) {
  const passphrase = process.env.BACKUP_PASSPHRASE;
  if (!passphrase) throw new Error('backup: BACKUP_PASSPHRASE is not set');
  const dump = await collectDump();
  const counts = Object.fromEntries(Object.entries(dump.tables).map(([k, v]) => [k, v.length]));
  const plain = Buffer.from(JSON.stringify(dump), 'utf8');
  const enc = encryptBuffer(plain, passphrase);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `center-system-${stamp}.enc`;
  await ensureBranch();
  const put = await gh('PUT', `/repos/${REPO}/contents/backups/${name}`, {
    message: 'backup ' + stamp,
    content: enc.toString('base64'),
    branch: BRANCH,
  });
  if (put.status >= 300) throw new Error('backup: upload failed (' + put.status + ')');
  log('backup written: ' + name + ' (' + enc.length + ' bytes) rows=' + JSON.stringify(counts));
  const files = (await listBackups()).sort((a, b) => a.name.localeCompare(b.name));
  for (const old of files.slice(0, Math.max(0, files.length - KEEP))) {
    const del = await gh('DELETE', `/repos/${REPO}/contents/backups/${old.name}`, {
      message: 'prune ' + old.name,
      sha: old.sha,
      branch: BRANCH,
    });
    if (del.status < 300) log('pruned ' + old.name);
  }
  return { name, bytes: enc.length, rows: counts };
}

// Runs a little after 03:00 Cairo time, once a day, only when enabled.
export function startBackupSchedule(log = console.log) {
  if (process.env.BACKUP_ENABLED !== '1') return;
  let lastDay = '';
  const tick = async () => {
    try {
      const now = new Date();
      const cairo = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
      const day = cairo.toISOString().slice(0, 10);
      const h = cairo.getHours();
      if (h < 3 || h > 4 || lastDay === day) return;
      lastDay = day;
      await runBackupOnce(log);
    } catch (e) {
      log('backup failed: ' + (e && e.message ? e.message : 'unknown'));
    }
  };
  setInterval(tick, 30 * 60 * 1000);
  setTimeout(tick, 90 * 1000);
}
