import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: { rejectUnauthorized: false } });
const { rows } = await pool.query(`SELECT data FROM centers WHERE code='DNJETF'`);
const doc = rows[0].data;
const out = [];
for (const g of doc.groups || []) {
  const sessions = doc.sessions[g.id] || {};
  const dates = Object.keys(sessions).sort();
  if (!dates.length) continue;
  const last = dates[dates.length - 1];
  const hist = dates.filter(d => d < last).slice(-8).reverse();
  const students = sessions[last] || [];
  let best = { name: null, streak: 0 };
  for (const st of students) {
    let streak = 0, counting = true;
    for (const d of hist) {
      const r = (sessions[d] || []).find(x => x.student_id === st.student_id);
      const s = r ? r.status : '';
      const away = s === 'absent' || s === 'excused';
      if (counting && away) streak++; else counting = false;
    }
    if (streak > best.streak) best = { name: st.name, streak };
  }
  out.push({ group: g.name, sessions: dates.length, last, students: students.length, best });
}
out.sort((a, b) => b.best.streak - a.best.streak);
console.log(JSON.stringify(out.slice(0, 8), null, 1));
await pool.end();
