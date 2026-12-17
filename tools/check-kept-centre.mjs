// Prove the platform owner's own centre still opens after the deploy:
// a short-lived session is created directly in the database, used once, then removed.
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const CODE = String(process.env.KEEP_CODE || '').trim().toUpperCase();
if (!CODE) { console.error('set KEEP_CODE to the centre code to check'); process.exit(1); }
const BASE = process.env.LIVE_BASE || 'https://center-system-r1ck.onrender.com';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const r = await pool.query('SELECT id, code, name, plan, plan_expires_at, data FROM centers WHERE upper(code) = $1', [CODE]);
if (!r.rows.length) { console.error('kept centre missing'); process.exit(1); }
const c = r.rows[0];
const doc = typeof c.data === 'string' ? JSON.parse(c.data) : c.data;
console.log('centre:', c.code, '|', c.name, '| plan:', c.plan || '(none = unlimited)', '| expires:', c.plan_expires_at ? new Date(c.plan_expires_at).toISOString().slice(0, 10) : 'unlimited');
console.log('users:', (doc.users || []).map((u) => `${u.username}(${u.role},active=${u.active})`).join(', '));
console.log('students:', (doc.students || []).length, '| groups:', (doc.groups || []).length);

const owner = (doc.users || []).find((u) => u.role === 'owner');
const token = `verify-${randomUUID()}`;
await pool.query(`INSERT INTO sessions (token, center_id, user_id, expires_at) VALUES ($1, $2, $3, now() + interval '10 minutes')`, [token, c.id, owner.id]);
const cookie = `sc_session=${token}`;

const me = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } });
const meBody = await me.json();
console.log('GET /api/auth/me ->', me.status, meBody.user && meBody.user.username, meBody.center && meBody.center.name);

const dash = await fetch(`${BASE}/api/dashboard`, { headers: { Cookie: cookie } });
console.log('GET /api/dashboard ->', dash.status, (await dash.text()).slice(0, 120));

const man = await fetch(`${BASE}/manifest.webmanifest`, { headers: { Cookie: cookie } });
const manJson = await man.json();
console.log('GET /manifest.webmanifest ->', man.status, man.headers.get('content-type'), '| name:', manJson.name, '| short:', manJson.short_name, '| icons:', (manJson.icons || []).length);

const rep = await fetch(`${BASE}/r/rc_definitelynotreal`);
console.log('GET /r/<bad token> ->', rep.status);

await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
console.log('verification session removed');
await pool.end();
