// Storage: one Postgres database, one row per centre holding that centre's document.
// Locally it runs on PGlite (Postgres compiled to WASM); in production it points at a
// managed Postgres through DATABASE_URL. Same SQL both places.
import { randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS centers (
  id text PRIMARY KEY,
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY,
  center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS logins (
  username text PRIMARY KEY,
  center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  user_id text NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);
CREATE TABLE IF NOT EXISTS report_links (
  token text PRIMARY KEY,
  center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  student_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS report_links_student_idx ON report_links (center_id, student_id);
CREATE TABLE IF NOT EXISTS tv_links (
  token text PRIMARY KEY,
  center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash text PRIMARY KEY,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS wa_queue (
  id bigserial PRIMARY KEY,
  center_id text NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  kind text NOT NULL,
  to_phone text NOT NULL,
  student_name text,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  mode text NOT NULL DEFAULT 'dry',
  payload jsonb,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS wa_queue_status_idx ON wa_queue (status, created_at);
`;

// Added after the first release: every centre carries a plan and an expiry.
// A NULL expiry means unlimited (the platform owner's own centre).
const MIGRATIONS = `
ALTER TABLE centers ADD COLUMN IF NOT EXISTS plan text;
ALTER TABLE centers ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;
ALTER TABLE centers ADD COLUMN IF NOT EXISTS plan_note text;
-- the centre document is stored gzipped in this text column: it is what the app
-- reads and writes, and it is a fifth of the size of the jsonb on the wire
ALTER TABLE centers ADD COLUMN IF NOT EXISTS data_z text;
-- the TV link now comes in two shapes: the attendance screen and the honour board
ALTER TABLE tv_links ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'attendance';
`;

export async function openStore(opts = {}) {
  let q;
  let close;
  const url = opts.databaseUrl || process.env.DATABASE_URL;
  if (url) {
    const pg = await import('pg');
    const Pool = pg.default ? pg.default.Pool : pg.Pool;
    const pool = new Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX || 5),
      ssl: /sslmode=(require|verify)/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
    q = (sql, params) => pool.query(sql, params);
    close = () => pool.end();
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = opts.pgliteDir || process.env.PGLITE_DIR || './data/pg';
    let db;
    if (dir === 'memory://') {
      db = new PGlite();
    } else {
      const { mkdirSync } = await import('node:fs');
      mkdirSync(dir, { recursive: true });
      db = new PGlite(dir);
    }
    q = async (sql, params) => {
      const r = await db.query(sql, params);
      return { rows: r.rows, rowCount: typeof r.affectedRows === 'number' ? r.affectedRows : r.rows.length };
    };
    close = () => db.close();
  }

  for (const stmt of SCHEMA.split(';')) {
    if (stmt.trim()) await q(stmt);
  }
  for (const stmt of MIGRATIONS.split(';')) {
    if (stmt.trim()) await q(stmt);
  }

  const asDoc = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  // the document travels to the database gzipped, base64 in a text column, so a
  // two megabyte centre costs about three hundred kilobytes instead of two.
  const packDoc = (doc) => gzipSync(Buffer.from(JSON.stringify(doc), 'utf8'), { level: 6 }).toString('base64');
  const unpackDoc = (z) => JSON.parse(gunzipSync(Buffer.from(String(z), 'base64')).toString('utf8'));

  // Every API call used to pull the whole centre document out of the database.
  // With a real centre that is a couple of megabytes a request, and it is what
  // ran the managed Postgres out of its monthly transfer allowance. The document
  // is now kept in this process and re-read only when updated_at moves, which a
  // stamp query answers in a few bytes. Each caller gets its own copy so two
  // requests can never write through the same object.
  // A document carries the stamp of the row version it was read from. A save
  // writes only if the row is still that version, so a writer holding an older
  // copy can never overwrite a newer one: it gets a conflict instead of silently
  // dropping someone else's invoice or payment.
  const stampDoc = (doc, stamp) => {
    if (!doc || typeof doc !== 'object') return doc;
    try {
      Object.defineProperty(doc, '__stamp', { value: String(stamp), enumerable: false, writable: true, configurable: true });
    } catch (e) { /* frozen document: it simply saves unconditionally */ }
    return doc;
  };
  const docCache = new Map();
  const CACHE_MAX = 40;
  const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  const CACHE_TTL_MS = 30000;
  const cachePut = (id, stamp, doc) => {
    if (docCache.size >= CACHE_MAX) docCache.delete(docCache.keys().next().value);
    docCache.set(id, { stamp, doc, at: Date.now() });
  };
  const readDoc = async (id, stamp) => {
    const hit = docCache.get(id);
    if (hit && hit.stamp === stamp && Date.now() - (hit.at || 0) < CACHE_TTL_MS) return clone(hit.doc);
    const r = await q('SELECT data_z, data FROM centers WHERE id = $1', [id]);
    const row = r.rows[0] || {};
    const doc = row.data_z ? unpackDoc(row.data_z) : asDoc(row.data);
    cachePut(id, stamp, doc);
    return clone(doc);
  };

  return {
    async getCenterByCode(code) {
      const r = await q('SELECT id, code, name, updated_at::text AS stamp FROM centers WHERE lower(code) = lower($1)', [String(code || '').trim()]);
      if (!r.rows.length) return null;
      const row = r.rows[0];
      const data = await readDoc(row.id, String(row.stamp));
      return { id: row.id, code: row.code, name: row.name, data: stampDoc(data, row.stamp) };
    },
    async getCenterById(id) {
      const r = await q('SELECT id, code, name, updated_at::text AS stamp FROM centers WHERE id = $1', [id]);
      if (!r.rows.length) return null;
      const row = r.rows[0];
      const data = await readDoc(row.id, String(row.stamp));
      return { id: row.id, code: row.code, name: row.name, data: stampDoc(data, row.stamp) };
    },
    async createCenter({ id, code, name, data }) {
      const centerId = id || `ctr-${randomUUID()}`;
      const r = await q(`INSERT INTO centers (id, code, name, data, data_z) VALUES ($1, $2, $3, '{}'::jsonb, $4)
        RETURNING updated_at::text AS stamp`, [centerId, code, name, packDoc(data)]);
      cachePut(centerId, String(r.rows[0] && r.rows[0].stamp), clone(data));
      return { id: centerId, code, name, data };
    },
    async saveCenter(id, data) {
      const name = (data.me && data.me.center && data.me.center.name) || 'السنتر';
      const expect = data && data.__stamp;
      const r = expect
        ? await q(`UPDATE centers SET data_z = $2, data = '{}'::jsonb, name = $3, updated_at = now()
            WHERE id = $1 AND updated_at = $4::timestamptz RETURNING updated_at::text AS stamp`, [id, packDoc(data), name, String(expect)])
        : await q(`UPDATE centers SET data_z = $2, data = '{}'::jsonb, name = $3, updated_at = now()
            WHERE id = $1 RETURNING updated_at::text AS stamp`, [id, packDoc(data), name]);
      if (!r.rows.length) {
        const err = new Error('حد تاني كان بيحفظ نفس البيانات في نفس اللحظة، فالتعديل ده ما اتحفظش. جرّب تاني.');
        err.status = 409;
        err.conflict = true;
        throw err;
      }
      const stamp = String(r.rows[0].stamp);
      cachePut(id, stamp, clone(data));
      stampDoc(data, stamp);
      return stamp;
    },
    async listCenters() {
      const r = await q(`SELECT c.id, c.code, c.name, c.created_at, c.plan, c.plan_expires_at,
        (SELECT count(*) FROM logins l WHERE l.center_id = c.id) AS users
        FROM centers c ORDER BY c.created_at DESC`);
      return r.rows;
    },
    async getPlan(centerId) {
      const r = await q('SELECT plan, plan_expires_at, plan_note FROM centers WHERE id = $1', [centerId]);
      return r.rows[0] || null;
    },
    async setPlan(centerId, { plan, expiresAt, note }) {
      await q('UPDATE centers SET plan = $2, plan_expires_at = $3, plan_note = $4 WHERE id = $1',
        [centerId, plan || null, expiresAt || null, note || null]);
    },
    async createSession(centerId, userId, days = 30) {
      const token = `sess_${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '')}`;
      await q(`INSERT INTO sessions (token, center_id, user_id, expires_at)
        VALUES ($1, $2, $3, now() + ($4 || ' days')::interval)`, [token, centerId, userId, String(days)]);
      return token;
    },
    async getSession(token) {
      if (!token) return null;
      const r = await q('SELECT token, center_id, user_id FROM sessions WHERE token = $1 AND expires_at > now()', [token]);
      if (!r.rows.length) return null;
      return { token: r.rows[0].token, center_id: r.rows[0].center_id, user_id: r.rows[0].user_id };
    },
    async deleteSession(token) {
      if (!token) return;
      await q('DELETE FROM sessions WHERE token = $1', [token]);
    },
    async deleteSessionsForUser(userId, keepToken) {
      if (!userId) return 0;
      const r = keepToken
        ? await q('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [userId, keepToken])
        : await q('DELETE FROM sessions WHERE user_id = $1', [userId]);
      return r.rowCount || 0;
    },
    async getLogin(username) {
      const r = await q('SELECT username, center_id, user_id FROM logins WHERE username = $1', [String(username || '').toLowerCase()]);
      return r.rows[0] || null;
    },
    async replaceLogins(centerId, users) {
      await q('DELETE FROM logins WHERE center_id = $1', [centerId]);
      for (const u of users) {
        if (!u || !u.username) continue;
        await q(`INSERT INTO logins (username, center_id, user_id) VALUES ($1, $2, $3)
          ON CONFLICT (username) DO NOTHING`, [String(u.username).toLowerCase(), centerId, u.id]);
      }
    },
    /* ---- report card links (one live link per student) ---- */
    async ensureReportLink(centerId, studentId) {
      const found = await q(`SELECT token FROM report_links
        WHERE center_id = $1 AND student_id = $2 AND revoked = false
        ORDER BY created_at DESC LIMIT 1`, [centerId, studentId]);
      if (found.rows.length) return found.rows[0].token;
      const token = `rc_${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '').slice(0, 8)}`;
      await q('INSERT INTO report_links (token, center_id, student_id) VALUES ($1, $2, $3)', [token, centerId, studentId]);
      return token;
    },
    async getReportLink(token) {
      if (!token) return null;
      const r = await q('SELECT token, center_id, student_id, created_at FROM report_links WHERE token = $1 AND revoked = false', [token]);
      return r.rows[0] || null;
    },
    async revokeReportLinks(centerId, studentId) {
      const r = await q('UPDATE report_links SET revoked = true WHERE center_id = $1 AND student_id = $2 AND revoked = false', [centerId, studentId]);
      return r.rowCount || 0;
    },

    /* ---- the centre's TV screen links: attendance screen and honour board, one each ---- */
    async ensureTvLink(centerId, kind) {
      const k = kind === 'top' ? 'top' : 'attendance';
      const found = await q('SELECT token FROM tv_links WHERE center_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 1', [centerId, k]);
      if (found.rows.length) return found.rows[0].token;
      const token = `tv_${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '').slice(0, 8)}`;
      await q('INSERT INTO tv_links (token, center_id, kind) VALUES ($1, $2, $3)', [token, centerId, k]);
      return token;
    },
    async revokeTvLinks(centerId, kind) {
      const k = kind === 'top' ? 'top' : 'attendance';
      const r = await q('DELETE FROM tv_links WHERE center_id = $1 AND kind = $2', [centerId, k]);
      return r.rowCount || 0;
    },
    async getTvLink(token) {
      if (!token) return null;
      const r = await q('SELECT token, center_id, created_at, kind FROM tv_links WHERE token = $1', [token]);
      return r.rows[0] || null;
    },

    /* ---- WhatsApp outbox ---- */
    async enqueueWa({ centerId, kind, toPhone, studentName, body, payload }) {
      const r = await q(`INSERT INTO wa_queue (center_id, kind, to_phone, student_name, body, payload)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id`,
      [centerId, kind, String(toPhone), studentName || '', body, JSON.stringify(payload || {})]);
      return r.rows[0].id;
    },
    async waDuplicate(centerId, kind, toPhone, body) {
      const r = await q(`SELECT 1 FROM wa_queue WHERE center_id = $1 AND kind = $2 AND to_phone = $3
        AND body = $4 AND created_at > now() - interval '2 days' LIMIT 1`, [centerId, kind, String(toPhone), body]);
      return r.rows.length > 0;
    },
    async takeWa(limit = 20) {
      const r = await q(`SELECT id, center_id, kind, to_phone, student_name, body, payload, attempts
        FROM wa_queue WHERE status = 'pending' ORDER BY created_at LIMIT $1`, [limit]);
      return r.rows;
    },
    async finishWa(id, { status, mode, error }) {
      await q(`UPDATE wa_queue SET status = $2, mode = $3, last_error = $4, attempts = attempts + 1,
        processed_at = now() WHERE id = $1`, [id, status, mode || 'dry', error || null]);
    },
    async waLog(centerId, limit = 30) {
      const r = await q(`SELECT id, kind, to_phone, student_name, body, status, mode, last_error, created_at
        FROM wa_queue WHERE center_id = $1 ORDER BY created_at DESC LIMIT $2`, [centerId, limit]);
      return r.rows;
    },
    async waCounts(centerId) {
      const r = await q(`SELECT status, count(*)::int AS n FROM wa_queue WHERE center_id = $1 GROUP BY status`, [centerId]);
      const out = { pending: 0, dry: 0, sent: 0, failed: 0 };
      for (const row of r.rows) out[row.status] = Number(row.n);
      return out;
    },
    async adminSessionCreate(tokenHash, fingerprint, expiresAt) {
      await q(`INSERT INTO admin_sessions (token_hash, fingerprint, expires_at) VALUES ($1, $2, $3)`,
        [tokenHash, fingerprint, expiresAt]);
      await q(`DELETE FROM admin_sessions WHERE expires_at <= now()`);
    },
    async adminSessionAlive(tokenHash, fingerprint) {
      const r = await q(`SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND fingerprint = $2
        AND expires_at > now() LIMIT 1`, [tokenHash, fingerprint]);
      return r.rows.length > 0;
    },
    async adminSessionDrop(tokenHash) {
      await q(`DELETE FROM admin_sessions WHERE token_hash = $1`, [tokenHash]);
    },
    async adminSessionsClear() {
      await q(`DELETE FROM admin_sessions`);
    },
    async close() { await close(); },
  };
}
