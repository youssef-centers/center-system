// Storage: one Postgres database, one row per centre holding that centre's document.
// Locally it runs on PGlite (Postgres compiled to WASM); in production it points at a
// managed Postgres through DATABASE_URL. Same SQL both places.
import { randomUUID } from 'node:crypto';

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
      return { rows: r.rows };
    };
    close = () => db.close();
  }

  for (const stmt of SCHEMA.split(';')) {
    if (stmt.trim()) await q(stmt);
  }

  const asDoc = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

  return {
    async getCenterByCode(code) {
      const r = await q('SELECT id, code, name, data FROM centers WHERE lower(code) = lower($1)', [String(code || '').trim()]);
      if (!r.rows.length) return null;
      const row = r.rows[0];
      return { id: row.id, code: row.code, name: row.name, data: asDoc(row.data) };
    },
    async getCenterById(id) {
      const r = await q('SELECT id, code, name, data FROM centers WHERE id = $1', [id]);
      if (!r.rows.length) return null;
      const row = r.rows[0];
      return { id: row.id, code: row.code, name: row.name, data: asDoc(row.data) };
    },
    async createCenter({ id, code, name, data }) {
      const centerId = id || `ctr-${randomUUID()}`;
      await q('INSERT INTO centers (id, code, name, data) VALUES ($1, $2, $3, $4::jsonb)', [
        centerId, code, name, JSON.stringify(data),
      ]);
      return { id: centerId, code, name, data };
    },
    async saveCenter(id, data) {
      await q('UPDATE centers SET data = $2::jsonb, name = $3, updated_at = now() WHERE id = $1', [
        id, JSON.stringify(data), (data.me && data.me.center && data.me.center.name) || 'السنتر',
      ]);
    },
    async listCenters() {
      const r = await q(`SELECT c.id, c.code, c.name, c.created_at,
        (SELECT count(*) FROM logins l WHERE l.center_id = c.id) AS users
        FROM centers c ORDER BY c.created_at DESC`);
      return r.rows;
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
    async close() { await close(); },
  };
}
