// Reset an owner password. Set CENTRE_CODE and OWNER_USERNAME; nothing about a
// real centre belongs in the repository.
// The new password is generated here, written to a private file, hashed into the
// database, and verified with a real login. It is never printed.
import { randomBytes } from 'node:crypto';
import { writeFileSync, chmodSync } from 'node:fs';
import pg from 'pg';
import { hashPassword } from '../core/auth.mjs';

const CENTRE_CODE = String(process.env.CENTRE_CODE || '').trim().toUpperCase();
const USERNAME = String(process.env.OWNER_USERNAME || '').trim().toLowerCase();
if (!CENTRE_CODE || !USERNAME) { console.error('set CENTRE_CODE and OWNER_USERNAME'); process.exit(1); }
const PW_FILE = '/downloads/.yos_pw';
const BASE = 'https://center-system-r1ck.onrender.com';

const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makePassword(len = 20) {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out + '!7aZ';
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const { rows } = await pool.query('SELECT id, code, data FROM centers WHERE upper(code) = $1', [CENTRE_CODE]);
if (!rows.length) throw new Error('centre not found');
const doc = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
const user = (doc.users || []).find((u) => String(u.username || '').toLowerCase() === USERNAME);
if (!user) throw new Error('user not found in that centre');
if (user.role !== 'owner') throw new Error('that user is not the owner: ' + user.role);

const pw = makePassword();
writeFileSync(PW_FILE, pw, { mode: 0o600 });
chmodSync(PW_FILE, 0o600);

user.password_hash = hashPassword(pw);
const before = JSON.stringify(user).length;
await pool.query('UPDATE centers SET data = $2::jsonb, updated_at = now() WHERE id = $1', [rows[0].id, JSON.stringify(doc)]);
await pool.query('DELETE FROM sessions WHERE center_id = $1 AND user_id = $2', [rows[0].id, user.id]);
console.log('password hash updated for', user.username, 'in', rows[0].code, '(user record bytes:', before, ')');

// verify with a real login against the live app
const res = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: USERNAME, password: pw }),
});
const login = await res.json();
console.log('login status:', res.status, '| user:', login.user?.username, '| role:', login.user?.role, '| centre:', login.center?.name, login.center?.center_code);
const cookie = res.headers.get('set-cookie');
if (cookie) {
  const me = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie.split(';')[0] } });
  const meBody = await me.json();
  console.log('authenticated /api/auth/me:', me.status, '| centre:', meBody.center?.name, '| role:', meBody.user?.role);
  const dash = await fetch(`${BASE}/api/dashboard`, { headers: { Cookie: cookie.split(';')[0] } });
  const dashBody = await dash.json();
  console.log('authenticated /api/dashboard:', dash.status, JSON.stringify(dashBody).slice(0, 160));
}
await pool.end();
console.log('password file ready for the vault:', PW_FILE);
