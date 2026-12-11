// End-to-end proof for the first slice: two centres on one link, isolated data,
// and the teacher wallet math (500 paid, 25% centre share -> 375 to the teacher).
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PORT = Number(process.env.TEST_PORT || 8099);
// Point TEST_BASE at a deployed instance to run the same suite against it.
const EXTERNAL = process.env.TEST_BASE || '';
const BASE = EXTERNAL || `http://127.0.0.1:${PORT}`;
const PGDIR = '/tmp/cs-test-pg';
const STAMP = Date.now().toString(36);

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
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
  };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  if (!ok) throw new Error(`FAILED: ${name} :: ${JSON.stringify(detail)}`);
}

async function waitForServer(child) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(BASE + '/healthz');
      if (r.ok) return;
    } catch (e) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill('SIGKILL');
  throw new Error('server did not start');
}

let child = { kill() {} };
let serverLog = '';
if (!EXTERNAL) {
  rmSync(PGDIR, { recursive: true, force: true });
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), PGLITE_DIR: PGDIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => { serverLog += d.toString(); });
  child.stderr.on('data', (d) => { serverLog += d.toString(); });
}

try {
  await waitForServer(child);

  /* ---------------- centre A ---------------- */
  const A = client();
  const regA = await A('/api/auth/register-center', {
    method: 'POST',
    body: { center_name: 'سنتر النخبة', owner_name: 'يوسف', username: 'youssef_a_' + STAMP, password: 'Passw0rd!A', phone: '01000000001' },
  });
  check('register centre A', regA.status === 200 && regA.data.user.role === 'owner', regA);
  const codeA = regA.data.center.center_code;
  check('centre A has a code', typeof codeA === 'string' && codeA.length >= 4, codeA);

  const meA = await A('/api/auth/me');
  check('A: /api/auth/me works', meA.status === 200 && meA.data.user.username === 'youssef_a_' + STAMP, meA);

  const emptyDash = await A('/api/dashboard');
  check('A: new centre starts empty', emptyDash.data.students === 0 && emptyDash.data.groups === 0 && emptyDash.data.revenue_month === 0, emptyDash.data);

  const tA = await A('/api/users', { method: 'POST', body: { name: 'مستر حسام', username: 'hossam_a_' + STAMP, role: 'teacher', password: 'teacher1234', phone: '01000000002', subject: 'كيمياء' } });
  check('A: add teacher user', tA.status === 200 && tA.data.role === 'teacher', tA);

  const gA = await A('/api/groups', { method: 'POST', body: { name: 'كيمياء السبت', teacher_id: tA.data.id, weekdays: ['السبت'], starts_at: '10:00', ends_at: '12:00', default_fee: 500, center_percent: 25 } });
  check('A: add group', gA.status === 200 && gA.data.name === 'كيمياء السبت', gA);

  const sA = await A('/api/students', { method: 'POST', body: { name: 'أحمد محمود', guardian_name: 'محمود', guardian_phone: '01000000003', groups: [{ group_id: gA.data.id, fee: 500 }] } });
  check('A: add student', sA.status === 200 && sA.data.code === 'S00001', sA);

  const invA = await A('/api/finance/invoices', { method: 'POST', body: { student_id: sA.data.id, group_id: gA.data.id, items: [{ kind: 'subscription', label: 'اشتراك ديسمبر', amount: 500 }], period_label: 'ديسمبر 2026' } });
  check('A: issue invoice', invA.status === 200 && invA.data.amount === 500, invA);

  const payA = await A('/api/finance/payments', { method: 'POST', body: { invoice_id: invA.data.id, amount: 500, method: 'cash' } });
  check('A: record payment', payA.status === 200 && payA.data.amount === 500, payA);

  const walletA = await A(`/api/wallet?teacher_id=${encodeURIComponent(tA.data.id)}`);
  const sum = walletA.data.summary || {};
  check('A: wallet accrual = 500 gross / 375 net at 25%', sum.gross === 500 && sum.net === 375 && sum.balance === 375, sum);

  const dashA = await A('/api/dashboard');
  check('A: dashboard shows revenue 500', dashA.data.revenue_month === 500 && dashA.data.students === 1, dashA.data);

  /* ---------------- centre B ---------------- */
  const B = client();
  const regB = await B('/api/auth/register-center', {
    method: 'POST',
    body: { center_name: 'سنتر الأمل', owner_name: 'يوسف', username: 'youssef_b_' + STAMP, password: 'Passw0rd!B' },
  });
  check('register centre B', regB.status === 200, regB);
  check('centre B has a different code', regB.data.center.center_code !== codeA, { a: codeA, b: regB.data.center.center_code });

  const studentsB = await B('/api/students');
  check('B: sees no students', studentsB.status === 200 && Array.isArray(studentsB.data) && studentsB.data.length === 0, studentsB.data);

  const dashB = await B('/api/dashboard');
  check('B: dashboard is empty', dashB.data.students === 0 && dashB.data.revenue_month === 0, dashB.data);

  const leakStudent = await B(`/api/students/${sA.data.id}`);
  check('B: cannot read A student by id', leakStudent.status !== 200, leakStudent);

  const leakInvoice = await B(`/api/finance/invoices/${invA.data.id}`);
  check('B: cannot read A invoice by id', leakInvoice.status !== 200, leakInvoice);

  const studentsA = await A('/api/students');
  check('A: still sees its own student', studentsA.data.length === 1 && studentsA.data[0].name === 'أحمد محمود', studentsA.data.length);

  /* ---------------- logins ---------------- */
  const C = client();
  const loginNoCode = await C('/api/auth/login', { method: 'POST', body: { username: 'youssef_b_' + STAMP, password: 'Passw0rd!B' } });
  check('login without centre code (unique username)', loginNoCode.status === 200 && loginNoCode.data.center.name === 'سنتر الأمل', loginNoCode);

  const D = client();
  const loginWithCode = await D('/api/auth/login', { method: 'POST', body: { username: 'youssef_a_' + STAMP, password: 'Passw0rd!A', center_code: codeA } });
  check('login with centre code', loginWithCode.status === 200 && loginWithCode.data.center.name === 'سنتر النخبة', loginWithCode);

  const E = client();
  const badPass = await E('/api/auth/login', { method: 'POST', body: { username: 'youssef_a_' + STAMP, password: 'wrong-password' } });
  check('wrong password rejected', badPass.status === 400, badPass);

  const badCode = await E('/api/auth/login', { method: 'POST', body: { username: 'youssef_a_' + STAMP, password: 'Passw0rd!A', center_code: 'NOPE99' } });
  check('wrong centre code rejected', badCode.status === 400, badCode);

  const anon = client();
  const anonStudents = await anon('/api/students');
  check('no session -> 401', anonStudents.status === 401, anonStudents);

  const outA = await A('/api/auth/logout', { method: 'POST', body: {} });
  const afterLogout = await A('/api/students');
  check('logout kills the session', outA.status === 200 && afterLogout.status === 401, { outA, afterLogout });

  /* ---------------- restart: data survives ---------------- */
  if (EXTERNAL) {
    const relog = await client()('/api/auth/login', { method: 'POST', body: { username: 'youssef_a_' + STAMP, password: 'Passw0rd!A', center_code: codeA } });
    check('login works on the deployed instance', relog.status === 200, relog);
    console.log(JSON.stringify({ ok: true, external: BASE, codeA, codeB: regB.data.center.center_code, checks: results.length, results }, null, 1));
  } else {
  child.kill('SIGTERM');
  await new Promise((r) => child.once('exit', r));
  const child2 = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), PGLITE_DIR: PGDIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(child2);
  const F = client();
  const relogin = await F('/api/auth/login', { method: 'POST', body: { username: 'youssef_a_' + STAMP, password: 'Passw0rd!A', center_code: codeA } });
  check('login after restart', relogin.status === 200, relogin);
  const studentsAfter = await F('/api/students');
  check('data survived a server restart', studentsAfter.data.length === 1 && studentsAfter.data[0].name === 'أحمد محمود', studentsAfter.data);
  const walletAfter = await F(`/api/wallet?teacher_id=${encodeURIComponent(tA.data.id)}`);
  check('wallet balance survived restart', (walletAfter.data.summary || {}).balance === 375, walletAfter.data.summary);
  child2.kill('SIGTERM');

  console.log(JSON.stringify({ ok: true, codeA, codeB: regB.data.center.center_code, checks: results.length, results }, null, 1));
  }
} catch (err) {
  console.error('TEST ERROR:', err.message);
  console.error('--- server log ---\n' + serverLog.slice(-4000));
  console.log(JSON.stringify({ ok: false, results }, null, 1));
  try { child.kill('SIGKILL'); } catch (e) {}
  process.exit(1);
}
