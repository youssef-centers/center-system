// Inspect / clean the production database.
// usage: node tools/db-admin.mjs list
//        node tools/db-admin.mjs delete CODE1,CODE2,...
import { openStore } from '../core/store.mjs';

const store = await openStore({ databaseUrl: process.env.DATABASE_URL });
const cmd = process.argv[2] || 'list';
const rows = await store.listCenters();

if (cmd === 'list') {
  console.log('centres:', rows.length);
  for (const r of rows) {
    console.log(`- code=${r.code} name=${r.name} users=${r.users} created=${new Date(r.created_at).toISOString().slice(0, 16)}`);
  }
  const db = await import('pg');
  const Pool = db.default ? db.default.Pool : db.Pool;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  const s = await pool.query('SELECT count(*)::int AS n FROM sessions');
  console.log('sessions:', s.rows[0].n);
  await pool.end();
} else if (cmd === 'delete') {
  const codes = String(process.argv[3] || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!codes.length) throw new Error('no codes given');
  const db = await import('pg');
  const Pool = db.default ? db.default.Pool : db.Pool;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  for (const code of codes) {
    const found = rows.find((r) => String(r.code).toUpperCase() === code);
    if (!found) { console.log('skip (not found):', code); continue; }
    await pool.query('DELETE FROM sessions WHERE center_id = $1', [found.id]);
    await pool.query('DELETE FROM logins WHERE center_id = $1', [found.id]);
    const res = await pool.query('DELETE FROM centers WHERE id = $1', [found.id]);
    console.log(`deleted ${code} (${found.name}) rows=${res.rowCount}`);
  }
  await pool.end();
}
await store.close();
