import { createRequire } from 'node:module';
import { openStore } from '/downloads/center-system/core/store.mjs';
const require = createRequire(import.meta.url);
const { createEngine } = require('/downloads/center-system/core/engine.cjs');

const store = await openStore({});
const c = await store.getCenterByCode('CODE-REDACTED');
const d = c.data;

const usedFor = (en) => {
  const g = (d.groups || []).find((x) => x.id === en.group_id) || {};
  const from = String(en.block_started_at || en.start_date || '').slice(0, 10);
  const seen = {};
  (d.attendanceRows || []).forEach((a) => {
    if (a.student_id !== en.student_id || a.group_name !== g.name || !a.status) return;
    const day = String(a.session_date).slice(0, 10);
    if (day < from) return;
    seen[day] = 1;
  });
  return Object.keys(seen).length;
};

// demo data only: give the synthetic students a live subscription again (a mix of 1..6 sessions left)
const demoStudents = new Set((d.students || []).filter((s) => String(s.code || '').startsWith('DEMO-')).map((s) => s.id));
let touched = 0;
let i = 0;
(d.enrollments || []).forEach((en) => {
  if (!demoStudents.has(en.student_id)) return;
  const used = usedFor(en);
  const left = (i % 6) + 1;
  i++;
  en.sessions_bought = used + left;
  touched++;
});
await store.saveCenter(c.id, d);
console.log('demo enrollments refreshed:', touched);

const admin = (d.users || []).find((u) => ['owner', 'admin'].includes(u.role)) || (d.users || [])[0];
const eng = createEngine(JSON.parse(JSON.stringify(d)), admin.id, { checkPassword: () => true });
for (const day of ['2026-12-12', '2026-12-23', '2026-12-24', '2026-12-26', '2026-12-29', '2026-12-31']) {
  let noted = 0;
  const samples = [];
  for (const g of (d.groups || [])) {
    if (!g.demo) continue;
    const res = await eng.api('/api/attendance/' + g.id + '?session_date=' + day, { method: 'GET' });
    const rows = (res && (res.rows || res.students)) || (Array.isArray(res) ? res : []);
    const hits = rows.filter((r) => r.sub_note);
    noted += hits.length;
    if (hits.length && samples.length < 2) samples.push({ group: g.name, rows: hits.slice(0, 3).map((r) => r.name + ' :: ' + r.sub_note) });
  }
  console.log('=== ' + day + ' rows with the note: ' + noted);
  samples.forEach((s) => console.log('   ' + s.group + ' -> ' + s.rows.join(' | ')));
}
