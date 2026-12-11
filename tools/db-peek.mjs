import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const r = await pool.query("SELECT code, name, data, created_at FROM centers ORDER BY created_at");
for (const row of r.rows) {
  const d = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
  const counts = {};
  for (const k of ['users','teachers','groups','students','enrollments','invoices','payments','expenses','inventory','attendanceRows','grades','wallet_accruals','wallet_withdrawals','templates','audit']) {
    counts[k] = Array.isArray(d[k]) ? d[k].length : 0;
  }
  const users = (d.users || []).map((u) => `${u.username}(${u.role})`).join(', ');
  console.log(`code=${row.code} name=${row.name} created=${new Date(row.created_at).toISOString().slice(0,16)}`);
  console.log('  users:', users);
  console.log('  counts:', JSON.stringify(counts));
}
await pool.end();
