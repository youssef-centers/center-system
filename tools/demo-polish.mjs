// Makes the showcase centre read like a real one: no "[تجريبي]" in group names,
// no "(تجريبي)" on teachers, real-looking student codes, plus expenses, a stock
// room and a few make-up bookings so those screens are not empty.
// Runs as the third step of tools/demo-reset.mjs.
import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const CODE = String(process.env.SEED_CENTER_CODE || '').trim().toUpperCase();
if (!CODE) { console.error('set SEED_CENTER_CODE'); process.exit(1); }
const { rows } = await pool.query('SELECT id, data FROM centers WHERE upper(code)=$1', [CODE]);
if (!rows.length) { console.error('centre not found: ' + CODE); process.exit(1); }
const r = rows[0];
const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;

// 1. names a prospect reads: no "[تجريبي]" on groups, no "(تجريبي)" on teachers
for (const g of d.groups || []) g.name = String(g.name).replace(/^\[تجريبي\]\s*/, '');
for (const t of d.teachers || []) t.name = String(t.name).replace(/\s*\(تجريبي\)\s*$/, '');

// 2. student codes that look like a real centre's
let n = 0;
for (const s of d.students || []) {
  if (/^DEMO-/.test(String(s.code || ''))) { n += 1; s.code = 'S' + String(n).padStart(5, '0'); }
}

// 2b. the same two labels can sit anywhere in the data (a group's teacher label,
// a session's title): strip them wherever they are
const clean = (v) => {
  if (typeof v === 'string') return v.replace(/^\[تجريبي\]\s*/, '').replace(/\s*\(تجريبي\)/g, '').replace(/\s*\[تجريبي\]/g, '')
    .replace(/DEMO-(\d+)/g, (m, d) => 'S' + String(d).padStart(5, '0'));
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = clean(v[k]); return o; }
  return v;
};
const cleaned = clean(d);
for (const k of Object.keys(d)) delete d[k];
Object.assign(d, cleaned);

// 3. expenses for the month, so المصروفات is not empty
d.expenses = d.expenses || [];
const haveExpenses = d.expenses.length > 0;
const today = new Date();
const day = (back) => new Date(today.getTime() - back * 86400000).toISOString().slice(0, 10);
const owner = (d.users || []).find((u) => u.role === 'owner') || {};
const seedExpenses = [
  ['إيجار القاعة', 'إيجار', 4500, 6],
  ['فاتورة الكهرباء', 'فواتير', 820, 4],
  ['طباعة مذكرات', 'مستلزمات', 1250, 9],
  ['بوفيه المدرسين', 'ضيافة', 340, 2],
];
for (const [title, category, amount, back] of (haveExpenses ? [] : seedExpenses)) {
  d.expenses.push({ title, category, amount, expense_date: day(back), method: 'cash', note: '', created_by_name: owner.name || 'حساب العرض', created_by: owner.id, demo: true });
}

// 4. a small stock room
d.inventory = d.inventory || [];
if (!d.inventory.length) {
  const items = [['مذكرات العربي', 'نسخة', 20, 180], ['أقلام سبورة', 'علبة', 5, 24], ['ورق A4', 'رزمة', 4, 30], ['كتب المراجعة', 'نسخة', 10, 65]];
  for (const [name, unit, min, qty] of items) {
    d.inventory.push({ id: 'inv-' + Math.random().toString(36).slice(2, 10), name, unit, min_quantity: min, active: 1, quantity: qty, demo: true });
  }
}

// 5. a few make-up and one-to-one bookings
d.makeups = d.makeups || [];
if (!d.makeups.length) {
  const groups = (d.groups || []).slice(0, 3);
  const made = [];
  groups.forEach((g, i) => {
    const en = (d.enrollments || []).filter((e) => e.group_id === g.id).slice(0, 1)[0];
    if (!en) return;
    const when = day(-(i + 1));
    made.push({ id: 'mku-' + Math.random().toString(36).slice(2, 10), student_id: en.student_id, group_id: g.id,
      type: i === 2 ? 'one_to_one' : 'makeup', date: when, time: i === 1 ? '18:00' : '16:00', duration_min: 60,
      absence_date: day(6 + i), note: i === 2 ? 'مراجعة فردية قبل الامتحان' : 'تعويض حصة فاتت',
      status: i === 0 ? 'done' : 'booked', created_at: new Date().toISOString(), created_by: owner.name || 'حساب العرض', demo: true });
  });
  d.makeups = made;
}

await pool.query('UPDATE centers SET data=$2::jsonb, updated_at=now() WHERE id=$1', [r.id, JSON.stringify(d)]);
const c = (k) => (d[k] || []).length;
console.log('after polish: groups', c('groups'), 'students', c('students'), 'expenses', c('expenses'), 'inventory', c('inventory'), 'makeups', c('makeups'), 'invoices', c('invoices'), 'payments', c('payments'));
console.log('group sample:', (d.groups || []).slice(0, 3).map((g) => g.name).join(' | '));
console.log('teacher sample:', (d.teachers || []).slice(0, 3).map((t) => t.name).join(' | '));
console.log('student sample:', (d.students || []).slice(0, 3).map((s) => s.code + ' ' + s.name).join(' | '));
await pool.end();
