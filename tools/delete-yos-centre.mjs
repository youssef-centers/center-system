// Delete one centre and prove the other still works: KEEP_CODE / DROP_CODE.
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const KEEP = String(process.env.KEEP_CODE || '').trim().toUpperCase();
const DROP = String(process.env.DROP_CODE || '').trim().toUpperCase();
if (!KEEP || !DROP) { console.error('set KEEP_CODE and DROP_CODE'); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const before = await pool.query('SELECT code, name, id FROM centers ORDER BY created_at');
console.log('before:', before.rows.map((r) => `${r.code} (${r.name})`).join(' | '));

const target = before.rows.find((r) => String(r.code).toUpperCase() === DROP);
if (!target) { console.log('target centre not found, nothing deleted'); }
else {
  const s = await pool.query('DELETE FROM sessions WHERE center_id = $1', [target.id]);
  const l = await pool.query('DELETE FROM logins WHERE center_id = $1', [target.id]);
  const c = await pool.query('DELETE FROM centers WHERE id = $1', [target.id]);
  console.log(`deleted ${target.code}: centre rows=${c.rowCount}, sessions=${s.rowCount}, login-index rows=${l.rowCount}`);
}

const after = await pool.query('SELECT code, name, id, data FROM centers ORDER BY created_at');
console.log('after:', after.rows.map((r) => `${r.code} (${r.name})`).join(' | ') || 'none');

const kept = after.rows.find((r) => String(r.code).toUpperCase() === KEEP);
if (!kept) { console.log('WARNING: the kept centre is missing'); process.exit(1); }
const doc = typeof kept.data === 'string' ? JSON.parse(kept.data) : kept.data;
console.log('kept centre users:', (doc.users || []).map((u) => `${u.username}(${u.role}, active=${u.active})`).join(', '));
console.log('kept centre password hashes present:', (doc.users || []).every((u) => !!u.password_hash));

// prove the kept centre still authenticates end to end
const owner = (doc.users || []).find((u) => u.role === 'owner');
const token = `verify-${randomUUID()}`;
await pool.query(`INSERT INTO sessions (token, center_id, user_id, expires_at) VALUES ($1, $2, $3, now() + interval '10 minutes')`, [token, kept.id, owner.id]);
const base = 'https://center-system-r1ck.onrender.com';
const me = await fetch(`${base}/api/auth/me`, { headers: { Cookie: `sc_session=${token}` } });
const meBody = await me.json();
console.log('kept centre /api/auth/me:', me.status, '|', meBody.user?.username, meBody.user?.role, '|', meBody.center?.name, meBody.center?.center_code);
const dash = await fetch(`${base}/api/dashboard`, { headers: { Cookie: `sc_session=${token}` } });
const dashBody = await dash.json();
console.log('kept centre /api/dashboard:', dash.status, JSON.stringify(dashBody).slice(0, 140));
const users = await fetch(`${base}/api/users`, { headers: { Cookie: `sc_session=${token}` } });
const usersBody = await users.json();
console.log('kept centre /api/users:', users.status, Array.isArray(usersBody) ? usersBody.map((u) => `${u.username}(${u.role})`).join(', ') : JSON.stringify(usersBody).slice(0, 120));
await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
console.log('verification session removed');

const logins = await pool.query('SELECT username, center_id FROM logins ORDER BY username');
console.log('login index now:', logins.rows.map((r) => r.username).join(', '));
const sessions = await pool.query('SELECT count(*)::int n FROM sessions');
console.log('sessions remaining:', sessions.rows[0].n);
await pool.end();
