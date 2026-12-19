// Build a load-test centre: 500 students, 40 groups, a month of attendance,
// invoices and some payments. Created through the real sign-up endpoint, then
// filled directly in the database so setup takes seconds.
import pg from 'pg';
import { gzipSync, gunzipSync } from 'node:zlib';

const B = 'https://center-system-r1ck.onrender.com';
const N_STUDENTS = Number(process.argv[2] || 500);
const N_GROUPS = Number(process.argv[3] || 40);
const N_TEACHERS = Number(process.argv[4] || 6);
const CODE = process.argv[5] || ('LOAD' + N_STUDENTS);
const USER = 'load' + Math.random().toString(36).slice(2, 6);
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: { rejectUnauthorized: false } });

const existing = await db.query(`SELECT id FROM centers WHERE code = $1`, [CODE]);
if (existing.rows.length) {
  console.log('centre already exists:', existing.rows[0].id);
  await db.end();
  process.exit(0);
}

const reg = await fetch(B + '/api/auth/register-center', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ center_name: 'سنتر اختبار الحمل', owner_name: 'مالك الاختبار', username: USER, password: 'loadtest12345' }),
});
if (reg.status !== 200) { console.log('register failed', reg.status, await reg.text()); process.exit(1); }

// the sign-up gives the centre its own code; this test wants a known one
await db.query(`UPDATE centers SET code = $1 WHERE id = (SELECT id FROM centers ORDER BY created_at DESC LIMIT 1)`, [CODE]);
const found = await db.query(`SELECT id FROM centers WHERE code = $1`, [CODE]);
if (!found.rows.length) { console.log('centre not found after signup'); process.exit(1); }
const { rows } = await db.query(`SELECT id, data_z FROM centers WHERE code = $1`, [CODE]);
const id = rows[0].id;
const doc = JSON.parse(gunzipSync(Buffer.from(rows[0].data_z, 'base64')).toString('utf8'));

const rid = (p) => p + '-' + Math.random().toString(36).slice(2, 10);
const subjects = ['انجليزي', 'رياضيات', 'علوم', 'عربي', 'دراسات', 'فرنساوي'];
const grades = ['أولى اعدادي', 'ثانية اعدادي', 'ثالثة اعدادي', 'أولى ثانوي', 'ثانية ثانوي'];
const days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const firstNames = ['أحمد', 'محمد', 'مصطفى', 'كريم', 'يوسف', 'عمر', 'زياد', 'مريم', 'سارة', 'نور', 'هبة', 'جميلة', 'أميرة', 'فاطمة', 'ياسمين', 'علي', 'حسن', 'حسين', 'إبراهيم', 'خالد', 'طارق', 'شريف', 'أيمن', 'أسامة', 'بسملة', 'ريم', 'سلمى', 'مروة', 'دعاء', 'أسماء'];
const lastNames = ['العشري', 'الهواري', 'السيد', 'جابر', 'عبد الرحمن', 'النجار', 'الصعيدي', 'الحلواني', 'فتحي', 'سليمان', 'شلبي', 'محمود', 'زهران', 'الشريف', 'عبد الله', 'العاطفي', 'مرسي', 'سعيد', 'فهمي', 'قنديل'];

doc.teachers = [];
doc.groups = [];
doc.students = [];
doc.enrollments = [];
doc.sessions = {};
doc.attendanceRows = [];
doc.invoices = [];
doc.payments = [];
doc.grades = [];
doc.expenses = [];
doc.audit = [];

for (let t = 0; t < N_TEACHERS; t += 1) {
  doc.teachers.push({ id: rid('tch'), name: 'مدرس ' + firstNames[t], phone: '0100000' + (1000 + t), subject: subjects[t % subjects.length], center_percent: 50, active: 1 });
}
for (let g = 0; g < N_GROUPS; g += 1) {
  const d1 = days[g % 7];
  const d2 = days[(g + 3) % 7];
  doc.groups.push({
    id: rid('grp'), name: subjects[g % 6] + ' — ' + grades[g % 5] + ' ' + (g + 1),
    teacher_id: doc.teachers[g % N_TEACHERS].id, default_fee: 300 + (g % 4) * 50,
    weekdays: [d1, d2], weekday: d1,
    starts_at: String(9 + (g % 9)).padStart(2, '0') + ':00', ends_at: String(10 + (g % 9)).padStart(2, '0') + ':30',
    active: 1,
  });
}
for (let s = 0; s < N_STUDENTS; s += 1) {
  const name = firstNames[s % firstNames.length] + ' ' + lastNames[(s * 7) % lastNames.length];
  doc.students.push({
    id: rid('stu'), code: 'L' + String(s + 1).padStart(5, '0'), name,
    phone: '', guardian_name: 'ولي أمر ' + name.split(' ')[0], guardian_phone: '010' + String(10000000 + s * 137).slice(0, 8),
    grade: grades[s % 5], status: 'active', created_at: new Date().toISOString(),
  });
}
doc.students.forEach((st, i) => {
  const g = doc.groups[i % N_GROUPS];
  doc.enrollments.push({ enrollment_id: rid('enr'), student_id: st.id, group_id: g.id, status: 'active',
    sessions_bought: 8, block_started_at: '2026-11-20', created_at: new Date().toISOString() });
});

// a month of sessions: each group's two weekdays, four weeks back
const today = new Date('2026-12-19T00:00:00Z');
const arDay = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
let attRows = 0;
for (let back = 28; back >= 0; back -= 1) {
  const d = new Date(today.getTime() - back * 86400000);
  const iso = d.toISOString().slice(0, 10);
  const name = arDay[d.getUTCDay()];
  doc.groups.forEach((g) => {
    if (!(g.weekdays || []).includes(name)) return;
    const members = doc.enrollments.filter((e) => e.group_id === g.id);
    const session = members.map((e) => {
      const st = doc.students.find((x) => x.id === e.student_id);
      const roll = Math.random();
      const status = roll > 0.88 ? 'absent' : roll > 0.84 ? 'late' : roll > 0.82 ? 'excused' : 'present';
      if (status !== 'present') {
        doc.attendanceRows.push({ student_id: st.id, session_date: iso, group_name: g.name, status,
          note: '', created_at: new Date().toISOString() });
        attRows += 1;
      }
      return { student_id: st.id, name: st.name, status };
    });
    doc.sessions[g.id] = doc.sessions[g.id] || {};
    doc.sessions[g.id][iso] = session;
  });
}
// invoices for the month, half of them paid
doc.students.forEach((st, i) => {
  const g = doc.groups[i % N_GROUPS];
  const amount = g.default_fee;
  const inv = { id: rid('inv'), student_id: st.id, enrollment_id: doc.enrollments[i].enrollment_id,
    group_name: g.name, period_label: 'ديسمبر 2026', kind: 'subscription', amount,
    issued_at: '2026-12-01T09:00:00Z', created_at: '2026-12-01T09:00:00Z', status: 'unpaid' };
  if (i % 2 === 0) {
    inv.status = 'paid';
    doc.payments.push({ id: rid('pay'), invoice_id: inv.id, student_id: st.id, amount, method: 'cash',
      paid_at: '2026-12-05T10:00:00Z', collected_by: 'مالك الاختبار', receipt_no: 'R' + (1000 + i) });
  }
  doc.invoices.push(inv);
});

const packed = gzipSync(Buffer.from(JSON.stringify(doc), 'utf8'), { level: 6 });
await db.query(`UPDATE centers SET data_z = $2, name = $3, updated_at = now() WHERE id = $1`,
  [id, packed.toString('base64'), doc.me.center.name]);
console.log(JSON.stringify({ centre: id, code: CODE, students: doc.students.length, groups: doc.groups.length,
  teachers: doc.teachers.length, attendance_rows: attRows, sessions: Object.keys(doc.sessions).length,
  invoices: doc.invoices.length, payments: doc.payments.length,
  doc_kb: Math.round(JSON.stringify(doc).length / 1024), packed_kb: Math.round(packed.length / 1024) }));
await db.end();
