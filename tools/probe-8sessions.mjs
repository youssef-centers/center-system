// Probe: does an "8 sessions" subscription actually count sessions?
// Creates a throwaway centre, a group billed every 8 sessions, one student, then
// marks attendance session by session and prints what the system reports each time.
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.env.LIVE_BASE || 'https://center-system-r1ck.onrender.com';
const STAMP = Date.now().toString(36).slice(-5);

function client() {
  let cookie = '';
  return async function call(path, { method = 'GET', body } = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { data = text; }
    return { status: res.status, data };
  };
}

const A = client();
const out = [];

const reg = await A('/api/auth/register-center', { method: 'POST', body: { center_name: 'سنتر تجربة 8 حصص', owner_name: 'تجربة', username: 'eight_' + STAMP, password: 'Demo!pass2026' } });
out.push(['register centre', reg.status, reg.data && reg.data.center ? reg.data.center.center_code : reg.data]);

const me = await A('/api/auth/me');
const teacher = await A('/api/users', { method: 'POST', body: { name: 'مستر تجربة', username: 't8_' + STAMP, role: 'teacher', password: 'teacher1234', subject: 'كيمياء' } });
const group = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة 8 حصص', teacher_id: teacher.data.id, weekdays: ['السبت'], starts_at: '16:00', ends_at: '18:00', default_fee: 800, billing_cycle: '8_sessions', center_percent: 25 } });
out.push(['group created', group.status, group.data && group.data.billing_cycle]);

const student = await A('/api/students', { method: 'POST', body: { name: 'طالب 8 حصص', guardian_name: 'ولي الأمر', guardian_phone: '01000000001' } });
out.push(['student created', student.status, student.data && student.data.code]);

const days = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const enr = await A('/api/groups/' + encodeURIComponent(group.data.id) + '/students', { method: 'POST', body: { student_ids: [student.data.id], start_date: days(45) } });
out.push(['enrolled', enr.status, enr.data && enr.data.added]);

const readState = async (label) => {
  const ren = await A('/api/renewals');
  const pool = (ren.data.all || ren.data.rows || []);
  const row = pool.find((r) => r.student_id === student.data.id) || null;
  const inv = await A('/api/finance/invoices');
  const invList = Array.isArray(inv.data) ? inv.data : (inv.data && Array.isArray(inv.data.invoices) ? inv.data.invoices : []);
  const mine = invList.filter((i) => i.student_id === student.data.id);
  out.push([label, {
    renewals_row: row ? { cycle: row.cycle, remaining_sessions: row.remaining_sessions, due: row.due, next_date: row.next_date } : null,
    invoices: mine.map((i) => ({ number: i.number, amount: i.amount, status: i.status })),
  }]);
};

await readState('before any session');

const SESSIONS = Number(process.argv[2] || 3);
for (let i = 1; i <= SESSIONS; i++) {
  const mark = await A('/api/attendance/' + encodeURIComponent(group.data.id), { method: 'POST', body: { session_date: days(40 - i * 3), records: [{ student_id: student.data.id, status: 'present' }] } });
  out.push(['mark session ' + i + ' present', mark.status, mark.data && mark.data.saved]);
  await readState('after session ' + i);
}

const absent = await A('/api/attendance/' + encodeURIComponent(group.data.id), { method: 'POST', body: { session_date: days(42), records: [{ student_id: student.data.id, status: 'absent' }] } });
out.push(['mark one session absent', absent.status, absent.data && absent.data.saved]);
await readState('after an absence');

const enrs = await A('/api/students/' + student.data.id);
const raw = enrs.data && enrs.data.enrollments ? enrs.data.enrollments : [];
out.push(['enrollment record fields', raw.length ? Object.keys(raw[0]).sort() : []]);

writeFileSync('/tmp/probe-8sessions.json', JSON.stringify({ base: BASE, centre: reg.data && reg.data.center ? reg.data.center.center_code : null, rows: out }, null, 1));
for (const r of out) console.log(JSON.stringify(r));
