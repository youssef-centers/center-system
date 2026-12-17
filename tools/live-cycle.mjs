// Live end-to-end check on the deployed app: seed a throwaway centre, make a
// report link, then (with --cycle) lapse it, prove the login is blocked, prove the
// data survived, extend it, prove it opens again, and delete it.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const BASE = process.env.LIVE_BASE || 'https://center-system-r1ck.onrender.com';
const STATE = '/tmp/live-centre.json';
const STAMP = Date.now().toString(36).slice(-5);
// The throwaway centre's passwords are generated per run: no fixed password
// belongs in the repository, not even for a demo account.
const PW = randomBytes(12).toString('base64url') + '!7aZ';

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

const adminAuth = () => 'Basic ' + Buffer.from(`${process.env.PLATFORM_ADMIN_USER}:${process.env.PLATFORM_ADMIN_PASSWORD}`).toString('base64');

async function adminPost(path, form) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { Authorization: adminAuth(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    redirect: 'manual',
  });
  return { status: res.status, location: res.headers.get('location') };
}

async function adminPage() {
  const res = await fetch(BASE + '/admin', { headers: { Authorization: adminAuth() } });
  return { status: res.status, html: await res.text() };
}

const mode = process.argv[2] || 'seed';

if (mode === 'seed') {
  const A = client();
  const owner = 'demo_' + STAMP;
  const reg = await A('/api/auth/register-center', {
    method: 'POST',
    body: { center_name: 'دحيح', owner_name: 'تجربة', username: owner, password: PW },
  });
  if (reg.status !== 200) { console.error('register failed', reg); process.exit(1); }
  const code = reg.data.center.center_code;
  const centerId = reg.data.center.id;

  const teacher = await A('/api/users', { method: 'POST', body: { name: 'مستر حسام عبد الفتاح', username: 'hossam_' + STAMP, role: 'teacher', password: PW + 't', subject: 'كيمياء' } });
  const g1 = await A('/api/groups', { method: 'POST', body: { name: 'كيمياء السبت - ثالثة ثانوي', teacher_id: teacher.data.id, weekdays: ['السبت'], starts_at: '16:00', ends_at: '18:00', default_fee: 600, center_percent: 30 } });
  const g2 = await A('/api/groups', { method: 'POST', body: { name: 'فيزياء الأحد - ثالثة ثانوي', teacher_id: teacher.data.id, weekdays: ['الأحد'], starts_at: '18:00', ends_at: '20:00', default_fee: 500, center_percent: 30 } });

  const kids = [
    { name: 'أحمد محمد عبد الرحمن', guardian: 'محمد عبد الرحمن', phone: '01234567890' },
    { name: 'مريم سيد إبراهيم', guardian: 'سيد إبراهيم', phone: '01098765432' },
    { name: 'يوسف طارق حسن', guardian: 'طارق حسن', phone: '01122334455' },
  ];
  const made = [];
  for (const k of kids) {
    const s = await A('/api/students', {
      method: 'POST',
      body: { name: k.name, guardian_name: k.guardian, guardian_phone: k.phone, grade: 'ثالثة ثانوي', groups: [{ group_id: g1.data.id, fee: 600 }, { group_id: g2.data.id, fee: 500 }] },
    });
    made.push(s.data);
  }

  const now = new Date();
  const months = [];
  for (let i = 2; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const chem = [[46, 44, 48], [38, 41, 44], [29, 33, 36]];
  const phys = [[37, 39, 38], [31, 34, 36], [22, 26, 29]];
  for (const month of months) {
    const r1 = await A('/api/grades', { method: 'POST', body: { group_id: g1.data.id, exam_month: month, exam_title: 'امتحان الشهر', max_score: 50, scores: made.map((s, i) => ({ student_id: s.id, score: chem[i][months.indexOf(month)] })) } });
    const r2 = await A('/api/grades', { method: 'POST', body: { group_id: g2.data.id, exam_month: month, exam_title: 'امتحان الفيزياء', max_score: 40, scores: made.map((s, i) => ({ student_id: s.id, score: phys[i][months.indexOf(month)] })) } });
    console.log('grades', month, 'chem:', r1.status, JSON.stringify(r1.data).slice(0, 120), '| phys:', r2.status, JSON.stringify(r2.data).slice(0, 120));
  }

  const today = now.toISOString().slice(0, 10);
  const days = [0, 2, 5, 9].map((n) => new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10));
  for (const [idx, d] of days.entries()) {
    const records = made.map((s, i) => ({ student_id: s.id, status: i === 2 && idx === 1 ? 'absent' : idx === 2 && i === 1 ? 'late' : 'present', note: '' }));
    await A('/api/attendance/' + g1.data.id, { method: 'POST', body: { session_date: d, records } });
  }

  const inv = await A('/api/finance/invoices', { method: 'POST', body: { student_id: made[0].id, group_id: g1.data.id, period_label: 'ديسمبر 2026', items: [{ kind: 'subscription', label: 'اشتراك كيمياء', amount: 600 }], due_date: today } });
  await A('/api/finance/payments', { method: 'POST', body: { invoice_id: inv.data.id, amount: 600, method: 'cash' } });

  const link = await A('/api/report-link', { method: 'POST', body: { student_id: made[0].id } });

  const state = { base: BASE, centerId, code, owner, student: made[0].name, studentId: made[0].id, pw: PW, reportUrl: link.data.url, createdAt: new Date().toISOString() };
  writeFileSync(STATE, JSON.stringify(state, null, 1));
  console.log(JSON.stringify(state, null, 1));
  console.log('admin page:', (await adminPage()).status);
} else if (mode === 'cycle') {
  const st = JSON.parse(readFileSync(STATE, 'utf8'));
  const out = {};
  const admin = await adminPage();
  out.adminShowsCentre = admin.html.includes(st.code);
  out.adminShowsTrial = /تجريبي/.test(admin.html);

  out.expire = await adminPost('/admin/plan', `center_id=${encodeURIComponent(st.centerId)}&duration=expire`);

  const fresh = client();
  const blocked = await fresh('/api/auth/login', { method: 'POST', body: { username: st.owner, password: st.pw, center_code: st.code } });
  out.blockedStatus = blocked.status;
  out.blockedMessage = blocked.data && blocked.data.error;
  out.blockedFlag = blocked.data && blocked.data.plan_expired;

  const stillPublic = await fetch(st.reportUrl);
  out.reportStillOpensWhileBlocked = stillPublic.status;

  out.extend = await adminPost('/admin/plan', `center_id=${encodeURIComponent(st.centerId)}&duration=30`);

  const back = client();
  const relogin = await back('/api/auth/login', { method: 'POST', body: { username: st.owner, password: st.pw, center_code: st.code } });
  out.reloginStatus = relogin.status;
  const students = await back('/api/students');
  out.studentsAfter = Array.isArray(students.data) ? students.data.length : students.data;
  const grades = await back('/api/student/grades');
  out.gradesAfter = grades.status;
  const invs = await back('/api/finance/invoices');
  out.invoicesAfter = Array.isArray(invs.data) ? invs.data.length : invs.data;
  const dash = await back('/api/dashboard');
  out.dashboard = dash.status;
  console.log(JSON.stringify(out, null, 1));
} else if (mode === 'expire-only') {
  const st = JSON.parse(readFileSync(STATE, 'utf8'));
  console.log(JSON.stringify(await adminPost('/admin/plan', `center_id=${encodeURIComponent(st.centerId)}&duration=expire`)));
} else if (mode === 'extend') {
  const st = JSON.parse(readFileSync(STATE, 'utf8'));
  console.log(JSON.stringify(await adminPost('/admin/plan', `center_id=${encodeURIComponent(st.centerId)}&duration=${process.argv[3] || '30'}`)));
}
