// Delete one centre by code (default: the throwaway used for a test), then show
// what is left. Refuses to delete the centre that is passed as KEEP.
import pg from 'pg';

const DROP = String(process.env.DROP_CODE || '').trim().toUpperCase();
const KEEP = String(process.env.KEEP_CODE || '').trim().toUpperCase();
if (!KEEP) { console.error('set KEEP_CODE to the centre code that must survive'); process.exit(1); }
if (!DROP) { console.error('set DROP_CODE'); process.exit(1); }
if (DROP === KEEP) { console.error('refusing to delete the protected centre'); process.exit(1); }

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const before = await pool.query('SELECT code, name, id, plan, plan_expires_at FROM centers ORDER BY created_at');
console.log('before:', before.rows.map((r) => `${r.code} (${r.name})`).join(' | '));

const target = before.rows.find((r) => String(r.code).toUpperCase() === DROP);
if (!target) {
  console.log('target centre not found, nothing deleted');
} else {
  const s = await pool.query('DELETE FROM sessions WHERE center_id = $1', [target.id]);
  const l = await pool.query('DELETE FROM logins WHERE center_id = $1', [target.id]);
  const rl = await pool.query('DELETE FROM report_links WHERE center_id = $1', [target.id]);
  const wq = await pool.query('DELETE FROM wa_queue WHERE center_id = $1', [target.id]);
  const c = await pool.query('DELETE FROM centers WHERE id = $1', [target.id]);
  console.log(`deleted ${target.code}: centres=${c.rowCount} sessions=${s.rowCount} logins=${l.rowCount} report_links=${rl.rowCount} wa_queue=${wq.rowCount}`);
}

const after = await pool.query('SELECT code, name, plan, plan_expires_at FROM centers ORDER BY created_at');
console.log('after:', after.rows.map((r) => `${r.code} (${r.name}) plan=${r.plan || 'مفتوح'} expires=${r.plan_expires_at ? new Date(r.plan_expires_at).toISOString().slice(0, 10) : '—'}`).join(' | ') || 'none');
console.log('sessions remaining:', (await pool.query('SELECT count(*)::int n FROM sessions')).rows[0].n);
await pool.end();
