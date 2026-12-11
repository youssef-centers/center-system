// Report card links, Excel import/export, per-centre manifest and the WhatsApp outbox.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { buildXlsx, parseTable } from '../core/xlsx.mjs';

const PORT = Number(process.env.TEST_PORT || 8097);
const BASE = process.env.TEST_BASE || `http://127.0.0.1:${PORT}`;
const PGDIR = '/tmp/cs-feat-pg';
const STAMP = Date.now().toString(36);

function client() {
  let cookie = '';
  return async function call(path, { method = 'GET', body, raw = false } = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    let data = null;
    const text = await res.text();
    try { data = JSON.parse(text); } catch (e) { data = text; }
    return { status: res.status, data };
  };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: ok ? undefined : detail });
  if (!ok) throw new Error(`FAILED: ${name} :: ${JSON.stringify(detail)}`);
}

async function waitForServer() {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(BASE + '/healthz')).ok) return; } catch (e) { /* not yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('server did not start');
}

let child = { kill() {} };
let serverLog = '';
if (!process.env.TEST_BASE) {
  rmSync(PGDIR, { recursive: true, force: true });
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), PGLITE_DIR: PGDIR, PLATFORM_ADMIN_USER: 'adm', PLATFORM_ADMIN_PASSWORD: 'admpw' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => { serverLog += d.toString(); });
  child.stderr.on('data', (d) => { serverLog += d.toString(); });
}

try {
  await waitForServer();
  const A = client();
  const reg = await A('/api/auth/register-center', {
    method: 'POST',
    body: { center_name: 'سنتر التقرير', owner_name: 'مالك', username: 'owner_' + STAMP, password: 'Passw0rd!A', phone: '01111111111' },
  });
  check('register centre', reg.status === 200, reg);

  const teacher = await A('/api/users', { method: 'POST', body: { name: 'مستر كيمياء', username: 't_' + STAMP, role: 'teacher', password: 'teacher1234' } });
  const group = await A('/api/groups', { method: 'POST', body: { name: 'كيمياء السبت', teacher_id: teacher.data.id, weekdays: ['السبت'], starts_at: '10:00', ends_at: '12:00', default_fee: 400, center_percent: 25 } });
  check('group created', group.status === 200, group);

  const student = await A('/api/students', { method: 'POST', body: { name: 'أحمد محمود', guardian_name: 'محمود', guardian_phone: '01000000003', groups: [{ group_id: group.data.id, fee: 400 }] } });
  check('student created', student.status === 200, student);
  const sid = student.data.id;

  await A('/api/grades', { method: 'POST', body: { group_id: group.data.id, exam_month: new Date().toISOString().slice(0, 7), exam_title: 'امتحان الشهر', max_score: 50, scores: [{ student_id: sid, score: 45 }] } });
  await A('/api/attendance/' + group.data.id, { method: 'POST', body: { session_date: new Date().toISOString().slice(0, 10), records: [{ student_id: sid, status: 'absent', note: '' }] } });
  const inv = await A('/api/finance/invoices', { method: 'POST', body: { student_id: sid, group_id: group.data.id, period_label: 'ديسمبر 2026', items: [{ kind: 'subscription', label: 'اشتراك', amount: 400 }], due_date: new Date().toISOString().slice(0, 10) } });
  check('invoice created', inv.status === 200 && inv.data.amount === 400, inv);
  const pay = await A('/api/finance/payments', { method: 'POST', body: { invoice_id: inv.data.id, amount: 400, method: 'cash' } });
  check('payment recorded', pay.status === 200 && pay.data.receipt_no, pay);

  /* ---- whatsapp outbox fills up (dry, nothing sent) ---- */
  const waLog = await A('/api/wa/log');
  check('wa log: three messages queued', waLog.status === 200 && waLog.data.counts.pending === 3, waLog.data && waLog.data.counts);
  const kinds = (waLog.data.rows || []).map((r) => r.kind).sort();
  check('wa log: absence + invoice + receipt', JSON.stringify(kinds) === JSON.stringify(['absence', 'invoice_due', 'receipt']), kinds);
  check('wa log: not ready (dry)', waLog.data.ready === false, waLog.data.ready);
  const absenceRow = (waLog.data.rows || []).find((r) => r.kind === 'absence');
  check('wa log: absence text has the student name', absenceRow && absenceRow.body.includes('أحمد محمود'), absenceRow && absenceRow.body);
  check('wa log: phone normalised to international', absenceRow && absenceRow.to_phone === '201000000003', absenceRow && absenceRow.to_phone);

  /* ---- report card link ---- */
  const link = await A('/api/report-link', { method: 'POST', body: { student_id: sid } });
  check('report link created', link.status === 200 && /\/r\/rc_/.test(link.data.url), link);
  const link2 = await A('/api/report-link', { method: 'POST', body: { student_id: sid } });
  check('report link is reused, not duplicated', link2.data.token === link.data.token, link2.data);

  const publicRes = await fetch(link.data.url);
  const publicHtml = await publicRes.text();
  check('public report opens without a session', publicRes.status === 200, publicRes.status);
  check('report shows the student', publicHtml.includes('أحمد محمود'), 'name missing');
  check('report shows the score', publicHtml.includes('45') && publicHtml.includes('50'), 'score missing');
  check('report shows the centre name', publicHtml.includes('سنتر التقرير'), 'centre missing');
  check('report is print ready', publicHtml.includes('@media print') && publicHtml.includes('window.print'), 'no print css');
  check('report hides money', !publicHtml.includes('400') || !publicHtml.includes('فاتورة'), 'money leaked');
  check('report is not indexable', /noindex/.test(publicHtml), 'robots');

  const bad = await fetch(BASE + '/r/rc_doesnotexist');
  check('unknown link -> 404 page', bad.status === 404, bad.status);

  const revoke = await A('/api/report-link/revoke', { method: 'POST', body: { student_id: sid } });
  check('link revoked', revoke.status === 200 && revoke.data.revoked === 1, revoke);
  const afterRevoke = await fetch(link.data.url);
  check('revoked link stops working', afterRevoke.status === 404, afterRevoke.status);
  const fresh = await A('/api/report-link', { method: 'POST', body: { student_id: sid } });
  check('a new link can be issued after revoking', fresh.data.token !== link.data.token, fresh.data);

  /* ---- excel export ---- */
  const xStudents = await A('/api/export/students', { raw: true });
  check('students export is an xlsx', xStudents.status === 200 && xStudents.buf.slice(0, 2).toString() === 'PK', xStudents.status);
  const sRows = parseTable(xStudents.buf);
  check('students export has header + row', sRows.length === 2 && sRows[0][1] === 'اسم الطالب' && sRows[1][1] === 'أحمد محمود', sRows);

  const xInvoices = await A('/api/export/invoices', { raw: true });
  const iRows = parseTable(xInvoices.buf);
  check('invoices export carries the invoice', iRows.length === 2 && iRows[1].includes('INV-0001'), iRows[1]);

  const xPayments = await A('/api/export/payments', { raw: true });
  const pRows = parseTable(xPayments.buf);
  check('payments export carries the receipt', pRows.length === 2 && pRows[1][0] === pay.data.receipt_no, pRows[1]);

  const xAtt = await A('/api/export/attendance?group_id=' + encodeURIComponent(group.data.id), { raw: true });
  const aRows = parseTable(xAtt.buf);
  check('attendance export has a day column per day of month', aRows[0].includes('1') && aRows[0].includes('31'), aRows[0]);
  check('attendance export marks the absence', aRows[1].includes('غ'), aRows[1]);

  /* ---- excel import ---- */
  const sheet = buildXlsx({
    sheet: 'الطلاب',
    columns: [{ key: 'name', label: 'اسم الطالب' }, { key: 'guardian', label: 'ولي الأمر' }, { key: 'phone', label: 'واتساب ولي الأمر' }, { key: 'group', label: 'المجموعة' }],
    rows: [
      { name: 'منى سعيد', guardian: 'سعيد', phone: '01222222222', group: 'كيمياء السبت' },
      { name: 'كريم فتحي', guardian: 'فتحي', phone: '01233333333', group: 'مجموعة مش موجودة' },
      { name: 'أحمد محمود', guardian: 'محمود', phone: '01000000003', group: '' },
    ],
  });
  const imp = await A('/api/import/students', { method: 'POST', body: { filename: 'students.xlsx', data_base64: sheet.toString('base64') } });
  check('students import created 2', imp.status === 200 && imp.data.created === 2, imp.data);
  check('students import skipped the duplicate', imp.data.skipped === 1, imp.data);
  check('students import reported the missing group', (imp.data.errors || []).some((e) => e.includes('مجموعة مش موجودة')), imp.data.errors);

  const studentsNow = await A('/api/students');
  check('imported students are listed', studentsNow.data.length === 3, studentsNow.data.length);
  const mona = studentsNow.data.find((s) => s.name === 'منى سعيد');
  check('imported student joined the group by name', mona && mona.group_count === 1, mona);

  const paySheet = buildXlsx({
    sheet: 'مدفوعات',
    columns: [{ key: 'who', label: 'الطالب' }, { key: 'amount', label: 'المبلغ' }, { key: 'method', label: 'طريقة الدفع' }],
    rows: [{ who: 'أحمد محمود', amount: 100, method: 'نقدي' }],
  });
  await A('/api/finance/invoices', { method: 'POST', body: { student_id: sid, group_id: group.data.id, period_label: 'يناير 2027', items: [{ kind: 'subscription', label: 'اشتراك', amount: 400 }] } });
  const impPay = await A('/api/import/payments', { method: 'POST', body: { filename: 'pay.xlsx', data_base64: paySheet.toString('base64') } });
  check('payments import recorded one payment', impPay.status === 200 && impPay.data.created === 1, impPay.data);
  const invoices = await A('/api/finance/invoices');
  const partial = invoices.data.find((i) => i.period_label === 'يناير 2027');
  check('imported payment landed on the open invoice', partial && partial.balance === 300, partial);

  const attSheet = Buffer.from('المجموعة,التاريخ,الطالب,الحالة\nكيمياء السبت,' + new Date().toISOString().slice(0, 10) + ',منى سعيد,حاضر\n', 'utf8');
  const impAtt = await A('/api/import/attendance', { method: 'POST', body: { filename: 'att.csv', data_base64: attSheet.toString('base64') } });
  check('attendance import accepted a csv', impAtt.status === 200 && impAtt.data.created === 1, impAtt.data);

  /* ---- manifest follows the centre ---- */
  const manifest = await A('/manifest.webmanifest');
  check('manifest carries the centre name', manifest.status === 200 && String(manifest.data.name).includes('سنتر التقرير'), manifest.data && manifest.data.name);
  check('manifest keeps the icons', Array.isArray(manifest.data.icons) && manifest.data.icons.length >= 1, manifest.data && manifest.data.icons && manifest.data.icons.length);
  const anonManifest = await fetch(BASE + '/manifest.webmanifest');
  const anonJson = await anonManifest.json();
  check('anonymous manifest has no centre name', !String(anonJson.name).includes('سنتر التقرير'), anonJson.name);

  /* ---- whatsapp settings never leak the token ---- */
  const save = await A('/api/settings', { method: 'POST', body: { wa_phone_id: '123456', wa_token: 'EAAG-secret-token', wa_enabled: false } });
  check('wa settings saved without echoing the token', save.status === 200 && !JSON.stringify(save.data).includes('secret-token'), save.data);
  const settingsNow = await A('/api/settings');
  check('wa token is masked on read', !JSON.stringify(settingsNow.data).includes('secret-token') && settingsNow.data.wa_token_set === true, settingsNow.data);
  check('wa_enabled false survives a save', settingsNow.data.wa_enabled === false, settingsNow.data);
  const keepToken = await A('/api/settings', { method: 'POST', body: { wa_token: '', wa_phone_id: '123456' } });
  check('empty token field keeps the saved one', keepToken.data.wa_token_set === true, keepToken.data);

  /* ---- session blocks: buying a package and the hard stop ---- */
  const blockGroup = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة الباقات', teacher_id: teacher.data.id, weekdays: ['السبت'], starts_at: '09:00', ends_at: '11:00', default_fee: 200, session_fee: 50, capacity: 2, center_percent: 25, billing_cycle: '8_sessions' } });
  check('a group keeps a monthly price, a session price and a capacity', blockGroup.status === 200 && blockGroup.data.session_fee === 50 && blockGroup.data.capacity === 2 && blockGroup.data.package_open === true, blockGroup.data);
  check('seats left is computed from capacity', blockGroup.data.seats_left === 2, blockGroup.data.seats_left);

  const noPriceGroup = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة بلا سعر حصة', teacher_id: teacher.data.id, weekdays: ['الأحد'], starts_at: '09:00', ends_at: '11:00', default_fee: 200, center_percent: 25 } });
  check('a group without a session price closes the package flow', noPriceGroup.data.package_open === false, noPriceGroup.data);
  const badPackage = await A('/api/students', { method: 'POST', body: { name: 'طالب بلا سعر', guardian_name: 'ولي أمر', guardian_phone: '01000000002', groups: [{ group_id: noPriceGroup.data.id, sessions: 4 }] } });
  check('buying a package on a group with no session price is refused', badPackage.status === 400, badPackage.data);

  const pkgStudent = await A('/api/students', { method: 'POST', body: { name: 'طالب باقة', guardian_name: 'ولي الأمر', guardian_phone: '01000000003', groups: [{ group_id: blockGroup.data.id, sessions: 4 }] } });
  check('a student can be enrolled with a package of 4 sessions', pkgStudent.status === 200, pkgStudent.data);
  const pkgProfile = await A('/api/students/' + pkgStudent.data.id);
  const pkgEnr = (pkgProfile.data.groups || [])[0];
  check('the package price is sessions x session price', pkgEnr && Number(pkgEnr.fee) === 200, pkgEnr && pkgEnr.fee);
  check('the block starts at 4 bought and none used', pkgEnr && pkgEnr.block && pkgEnr.block.bought === 4 && pkgEnr.block.used === 0 && pkgEnr.block.exhausted === false, pkgEnr && pkgEnr.block);

  const sDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  for (let i = 1; i <= 3; i++) {
    await A('/api/attendance/' + encodeURIComponent(blockGroup.data.id), { method: 'POST', body: { session_date: sDays(i), records: [{ student_id: pkgStudent.data.id, status: 'present' }] } });
  }
  const afterThree = (await A('/api/students/' + pkgStudent.data.id)).data.groups[0].block;
  check('three recorded sessions leave one', afterThree.used === 3 && afterThree.remaining === 1 && !afterThree.exhausted, afterThree);

  await A('/api/attendance/' + encodeURIComponent(blockGroup.data.id), { method: 'POST', body: { session_date: sDays(4), records: [{ student_id: pkgStudent.data.id, status: 'absent' }] } });
  const afterFour = (await A('/api/students/' + pkgStudent.data.id)).data.groups[0].block;
  check('an absence consumes the last session', afterFour.used === 4 && afterFour.remaining === 0 && afterFour.exhausted === true, afterFour);

  const attRows = await A('/api/attendance/' + encodeURIComponent(blockGroup.data.id) + '?session_date=' + sDays(5));
  const flagged = (attRows.data || []).find((r) => r.student_id === pkgStudent.data.id);
  check('the register flags a student outside his block instead of refusing', flagged && flagged.outside_block === true, flagged);
  const stillSaved = await A('/api/attendance/' + encodeURIComponent(blockGroup.data.id), { method: 'POST', body: { session_date: sDays(5), records: [{ student_id: pkgStudent.data.id, status: 'present' }] } });
  check('attendance is still recorded after the block runs out', stillSaved.status === 200 && stillSaved.data.saved === 1, stillSaved.data);

  const renewed = await A('/api/students/' + pkgStudent.data.id, { method: 'PUT', body: { name: 'طالب باقة', guardian_name: 'ولي الأمر', guardian_phone: '01000000003', groups: [{ group_id: blockGroup.data.id, sessions: 4 }] } });
  check('a renewal is accepted', renewed.status === 200, renewed.data);
  const afterRenew = (await A('/api/students/' + pkgStudent.data.id)).data.groups[0].block;
  check('a renewal starts a fresh block from zero, no carry over', afterRenew.bought === 4 && afterRenew.used === 0 && afterRenew.exhausted === false, afterRenew);

  const overOne = await A('/api/students', { method: 'POST', body: { name: 'طالب فوق السعة', guardian_name: 'ولي أمر', guardian_phone: '01000000004', groups: [{ group_id: blockGroup.data.id, sessions: 4 }] } });
  check('a student still goes into a full group', overOne.status === 200, overOne.data && overOne.data.warnings);
  check('the full group did not warn before it was full', (overOne.data.warnings || []).length === 0, overOne.data.warnings);
  const overTwo = await A('/api/students', { method: 'POST', body: { name: 'طالب فوق السعة 2', guardian_name: 'ولي أمر', guardian_phone: '01000000005', groups: [{ group_id: blockGroup.data.id, sessions: 4 }] } });
  check('going over capacity warns and still enrols', overTwo.status === 200 && (overTwo.data.warnings || []).length === 1, overTwo.data && overTwo.data.warnings);

  const renFresh = await A('/api/renewals');
  const freshRow = (renFresh.data.all || []).find((r) => r.student_id === pkgStudent.data.id && r.group_id === blockGroup.data.id);
  check('a fresh block is not listed as needing renewal', !!freshRow && freshRow.due === false && freshRow.remaining_sessions === 4, freshRow);
  for (let i = 6; i <= 9; i++) {
    await A('/api/attendance/' + encodeURIComponent(blockGroup.data.id), { method: 'POST', body: { session_date: sDays(i), records: [{ student_id: pkgStudent.data.id, status: 'present' }] } });
  }
  const renDone = await A('/api/renewals');
  const doneRow = (renDone.data.all || []).find((r) => r.student_id === pkgStudent.data.id && r.group_id === blockGroup.data.id);
  check('a used-up block is listed as needing renewal', !!doneRow && doneRow.due === true && doneRow.remaining_sessions === 0, doneRow);
  check('the renewal row says how many sessions the block had', !!doneRow && doneRow.sessions_bought === 4, doneRow && doneRow.sessions_bought);

  /* ---- month against month ---- */
  const cmp = await A('/api/compare');
  check('compare answers with both months', cmp.status === 200 && !!cmp.data.this_month && !!cmp.data.last_month, cmp.data && cmp.data.this_month);
  check('compare carries the six rows', cmp.status === 200 && cmp.data.rows.length === 6, cmp.data && cmp.data.rows && cmp.data.rows.length);
  const revRow = (cmp.data.rows || []).find((r) => r.key === 'revenue');
  check('this month collection matches the payments recorded', revRow && revRow.now === cmp.data.this_month.revenue, revRow);
  const expRow = (cmp.data.rows || []).find((r) => r.key === 'expenses');
  const cmpExp = await A('/api/finance/expenses', { method: 'POST', body: { title: 'كهرباء', category: 'عام', amount: 100, method: 'cash' } });
  check('an expense can be recorded for the comparison', cmpExp.status === 200, cmpExp.data);
  const cmp2 = await A('/api/compare');
  const exp2 = (cmp2.data.rows || []).find((r) => r.key === 'expenses');
  check('the new expense moves this month up by exactly 100', exp2 && exp2.now === expRow.now + 100, [expRow && expRow.now, exp2 && exp2.now]);
  check('the change percentage is computed', exp2 && (exp2.pct !== null || expRow.before === 0), exp2);

  /* ---- parent account statement ---- */
  const stLink = await A('/api/report-link', { method: 'POST', body: { student_id: sid } });
  check('the report link also hands back a statement link', stLink.status === 200 && !!stLink.data.statementUrl && stLink.data.statementUrl.indexOf('/s/') > -1, stLink.data);
  const stToken = String(stLink.data.statementUrl).split('/s/')[1];
  const stPage = await fetch(BASE + '/s/' + stToken);
  const stHtml = await stPage.text();
  check('the statement page renders', stPage.status === 200 && stHtml.indexOf('كشف حساب ولي الأمر') > -1, stPage.status);
  check('it carries the student and the money totals', stHtml.indexOf('إجمالي الفواتير') > -1 && stHtml.indexOf('المتبقي') > -1, null);
  check('it lists a real invoice number', stHtml.indexOf('INV-') > -1, null);
  check('a bad statement token 404s', (await fetch(BASE + '/s/not-a-token')).status === 404);
  const stRevoke = await A('/api/report-link/revoke', { method: 'POST', body: { student_id: sid } });
  check('revoking closes the statement too', stRevoke.status === 200 && (await fetch(BASE + '/s/' + stToken)).status === 404);

  /* ---- subscriptions running out within a week ---- */
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const renewalGroup = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة التجديد', teacher_id: teacher.data.id, weekdays: ['الخميس'], starts_at: '10:00', ends_at: '12:00', default_fee: 400, center_percent: 25 } });
  const enr = await A('/api/groups/' + encodeURIComponent(renewalGroup.data.id) + '/students', { method: 'POST', body: { student_ids: [sid], start_date: daysAgo(25) } });
  check('a student can be enrolled with a start date in the past', enr.status === 200 && enr.data.added.length === 1, enr.data);
  const ren = await A('/api/renewals');
  check('renewals endpoint answers', ren.status === 200 && Array.isArray(ren.data.rows), ren.data);
  const mineRen = (ren.data.rows || []).find((r) => r.student_id === sid && r.group_id === renewalGroup.data.id);
  check('a monthly subscription started 25 days ago is flagged', !!mineRen && mineRen.due === true, mineRen);
  check('it carries the days left and the next date', mineRen && mineRen.days_left <= 7 && !!mineRen.next_date, mineRen);
  check('nothing further out than the window is listed', (ren.data.rows || []).every((r) => r.days_left == null || r.days_left <= 7), ren.data.rows);

  /* ---- per-teacher performance ---- */
  const perf = await A('/api/teachers/performance');
  check('the teacher performance report answers', perf.status === 200 && Array.isArray(perf.data.teachers), perf.data && perf.data.teachers && perf.data.teachers.length);
  const myPerf = (perf.data.teachers || []).find((r) => r.teacher_id === teacher.data.id);
  check('the teacher row carries groups, students and marks', !!myPerf && myPerf.groups >= 1 && myPerf.students >= 1, myPerf);
  check('the marks average is the recorded percentage', !!myPerf && myPerf.marks_pct !== null && myPerf.marks_pct > 0, myPerf && myPerf.marks_pct);
  check('the collection rate is computed from invoices', !!myPerf && myPerf.billed >= 400, myPerf && { billed: myPerf.billed, paid: myPerf.paid });
  check('attendance is counted from the register', !!myPerf && myPerf.attendance_sessions >= 1, myPerf && myPerf.attendance_sessions);

  /* ---- the secretary's today board ---- */
  const boardEmpty = await A('/api/today-board');
  check('the today board answers with the three lists', boardEmpty.status === 200 && Array.isArray(boardEmpty.data.absences) && Array.isArray(boardEmpty.data.dues) && Array.isArray(boardEmpty.data.makeups), boardEmpty.data && boardEmpty.data.counts);
  const todayIso = boardEmpty.data.date;
  const boardGroup = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة لوحة اليوم', teacher_id: teacher.data.id, weekdays: ['السبت'], starts_at: '08:00', ends_at: '10:00', default_fee: 250, center_percent: 25 } });
  const boardStudent = await A('/api/students', { method: 'POST', body: { name: 'طالب اللوحة', guardian_name: 'ولي اللوحة', guardian_phone: '01000000006', groups: [{ group_id: boardGroup.data.id, fee: 250 }] } });
  const attRes = await A('/api/attendance/' + encodeURIComponent(boardGroup.data.id), { method: 'POST', body: { session_date: todayIso, records: [{ student_id: boardStudent.data.id, status: 'absent' }] } });
  check('the absence is recorded', attRes.status === 200 && attRes.data.saved === 1, attRes.data);
  const boardInv = await A('/api/finance/invoices', { method: 'POST', body: { student_id: boardStudent.data.id, group_id: boardGroup.data.id, period_label: 'ديسمبر 2026', items: [{ kind: 'subscription', label: 'اشتراك', amount: 250 }], due_date: todayIso } });
  check('an invoice can be raised for the board test', boardInv.status === 200, boardInv.data);
  const board = await A('/api/today-board');
  const absRow = (board.data.absences || []).find((r) => r.student_id === boardStudent.data.id);
  check("today's absence shows on the board", !!absRow && absRow.group_name === 'مجموعة لوحة اليوم', absRow);
  const dueRow = (board.data.dues || []).find((r) => r.student_id === boardStudent.data.id);
  check('the unpaid invoice shows as owed money', !!dueRow && dueRow.balance === 250, dueRow);
  const mkRow = (board.data.makeups || []).find((r) => r.student_id === boardStudent.data.id);
  check('the absence is owed as a make-up session', !!mkRow && mkRow.absences === 1, mkRow);
  check('the board totals the money owed', board.data.counts.dues_total >= 250, board.data.counts);

  /* ---- three absences in a row ---- */
  const streakStudent = await A('/api/students', { method: 'POST', body: { name: 'طالب غياب متكرر', guardian_name: 'ولي متكرر', guardian_phone: '01000000007', groups: [{ group_id: boardGroup.data.id, fee: 250 }] } });
  const dayBack = (n) => new Date(new Date(todayIso + 'T00:00:00Z').getTime() - n * 86400000).toISOString().slice(0, 10);
  const markStreak = (date, status) => A('/api/attendance/' + encodeURIComponent(boardGroup.data.id), { method: 'POST', body: { session_date: date, records: [{ student_id: streakStudent.data.id, status: status }] } });
  await markStreak(dayBack(3), 'absent');
  await markStreak(dayBack(2), 'absent');
  const afterTwoAbs = await A('/api/today-board');
  check('two absences in a row is not a streak yet', !(afterTwoAbs.data.streaks || []).some((r) => r.student_id === streakStudent.data.id), afterTwoAbs.data.streaks);
  await markStreak(dayBack(1), 'absent');
  const afterThreeAbs = await A('/api/today-board');
  const streakRow = (afterThreeAbs.data.streaks || []).find((r) => r.student_id === streakStudent.data.id);
  check('three absences in a row raise a streak alert', !!streakRow && streakRow.streak === 3, streakRow);
  await markStreak(dayBack(1), 'present');
  const afterPresent = await A('/api/today-board');
  check('attending again clears the streak', !(afterPresent.data.streaks || []).some((r) => r.student_id === streakStudent.data.id), afterPresent.data.streaks);

  /* ---- booking a make-up session ---- */
  const mkList = await A('/api/makeups');
  check('the make-ups screen answers with owed and booked lists', mkList.status === 200 && Array.isArray(mkList.data.owed) && Array.isArray(mkList.data.booked), mkList.data && mkList.data.owed && mkList.data.owed.length);
  const mkOwed = (mkList.data.owed || []).find((r) => r.student_id === boardStudent.data.id);
  check('the unpaid absence is owed as a make-up', !!mkOwed && mkOwed.absences >= 1, mkOwed);
  const mkBook = await A('/api/makeups', { method: 'POST', body: { student_id: boardStudent.data.id, group_id: boardGroup.data.id, type: 'makeup', date: todayIso, time: '18:30', duration_min: 60, absence_date: todayIso } });
  check('a make-up session can be booked with a time', mkBook.status === 200 && mkBook.data.time === '18:30' && mkBook.data.type === 'makeup', mkBook.data);
  const mkAfter = await A('/api/makeups');
  check('the booking shows on the booked list', (mkAfter.data.booked || []).some((m) => m.id === mkBook.data.id && m.student_name === 'طالب اللوحة'), mkAfter.data.booked);
  check('booking it clears it from what is owed', !(mkAfter.data.owed || []).some((r) => r.student_id === boardStudent.data.id), mkAfter.data.owed);
  const mkOne = await A('/api/makeups', { method: 'POST', body: { student_id: boardStudent.data.id, group_id: boardGroup.data.id, type: 'one_to_one', date: todayIso, time: '20:00', duration_min: 45 } });
  check('a one-to-one session can be booked too', mkOne.status === 200 && mkOne.data.type === 'one_to_one' && mkOne.data.duration_min === 45, mkOne.data);
  const mkBad = await A('/api/makeups', { method: 'POST', body: { student_id: boardStudent.data.id, group_id: boardGroup.data.id, date: '', time: '' } });
  check('a booking without a date or time is refused', mkBad.status === 400, mkBad.data);
  const mkDone = await A('/api/makeups/' + mkBook.data.id, { method: 'PUT', body: { status: 'done' } });
  check('a booked session can be marked done', mkDone.status === 200 && mkDone.data.status === 'done', mkDone.data);

  /* ---- multiple-choice exams that grade themselves ---- */
  const exm = await A('/api/exams', { method: 'POST', body: { group_id: boardGroup.data.id, title: 'امتحان اختيار', month: todayIso.slice(0, 7),
    questions: [{ text: '٢+٢؟', choices: ['3', '4', '5'], answer: 2 }, { text: 'عاصمة مصر؟', choices: ['القاهرة', 'أسوان'], answer: 1 }] } });
  check('a multiple-choice exam can be saved', exm.status === 200 && exm.data.questions === 2, exm.data);
  const exmBad = await A('/api/exams', { method: 'POST', body: { group_id: boardGroup.data.id, title: 'ناقص', month: todayIso.slice(0, 7), questions: [{ text: 'س', choices: ['1'], answer: 1 }] } });
  check('a question with one choice is refused', exmBad.status === 400, exmBad.data);
  const exmList = await A('/api/exams');
  check('the exam shows in the list', (exmList.data.exams || []).some((x) => x.id === exm.data.id), exmList.data.exams);
  const exmTake = await A('/api/exams/' + exm.data.id);
  check('taking the exam does not hand out the answers', exmTake.status === 200 && exmTake.data.questions.length === 2 && exmTake.data.questions[0].answer === undefined, exmTake.data && exmTake.data.questions && exmTake.data.questions[0]);
  const exmGrade = await A('/api/exams/' + exm.data.id + '/submit', { method: 'POST', body: { student_id: boardStudent.data.id, answers: [2, 1] } });
  check('the exam grades itself', exmGrade.status === 200 && exmGrade.data.correct === 2 && exmGrade.data.max === 2 && exmGrade.data.percentage === 100, exmGrade.data);
  const exmHalf = await A('/api/exams/' + exm.data.id + '/submit', { method: 'POST', body: { student_id: streakStudent.data.id, answers: [2, 2] } });
  check('a half-right paper scores half', exmHalf.status === 200 && exmHalf.data.correct === 1 && exmHalf.data.percentage === 50, exmHalf.data);
  const exmGrades = await A('/api/grades?group_id=' + encodeURIComponent(boardGroup.data.id) + '&month=' + todayIso.slice(0, 7));
  check('the score lands in the grade record', (exmGrades.data.grades || []).some((g) => g.student_id === boardStudent.data.id && g.score === 2 && g.max_score === 2), exmGrades.data && exmGrades.data.grades);

  /* ---- notes and call log on a student ---- */
  const noteEmpty = await A('/api/students/' + sid + '/notes');
  check('the notes panel answers empty for a new student', noteEmpty.status === 200 && (noteEmpty.data.notes || []).length === 0, noteEmpty.data && noteEmpty.data.counts);
  const noteAdd = await A('/api/students/' + sid + '/notes', { method: 'POST', body: { kind: 'note', text: 'ولي الأمر طلب تأجيل الدفعة' } });
  check('a note can be saved', noteAdd.status === 200 && noteAdd.data.kind === 'note', noteAdd.data);
  const callAdd = await A('/api/students/' + sid + '/notes', { method: 'POST', body: { kind: 'call', text: 'اتصلت بولي الأمر', outcome: 'وافق يدفع السبت', next_follow_up: todayIso } });
  check('a call can be logged with its outcome', callAdd.status === 200 && callAdd.data.outcome === 'وافق يدفع السبت' && callAdd.data.next_follow_up === todayIso, callAdd.data);
  const noteBad = await A('/api/students/' + sid + '/notes', { method: 'POST', body: { kind: 'note', text: '   ' } });
  check('an empty note is refused', noteBad.status === 400, noteBad.data);
  const noteList = await A('/api/students/' + sid + '/notes');
  check('both entries show on the file', (noteList.data.notes || []).length === 2 && noteList.data.counts.calls === 1, noteList.data && noteList.data.counts);
  check('the last call is called out', !!noteList.data.last_call && noteList.data.last_call.text === 'اتصلت بولي الأمر', noteList.data.last_call);
  const noteDel = await A('/api/students/' + sid + '/notes?id=' + noteAdd.data.id, { method: 'DELETE' });
  const noteAfter = await A('/api/students/' + sid + '/notes');
  check('a note can be removed', noteDel.status === 200 && (noteAfter.data.notes || []).length === 1, noteAfter.data && noteAfter.data.notes.length);

  /* ---- the centre TV screen ---- */
  const tvLink = await A('/api/tv-link', { method: 'POST' });
  check('the owner can get the TV link', tvLink.status === 200 && /\/tv\//.test(tvLink.data.url), tvLink.data);
  const tvAgain = await A('/api/tv-link', { method: 'POST' });
  check('the TV link stays the same on a second ask', tvAgain.data.token === tvLink.data.token, tvAgain.data && tvAgain.data.token);
  const tvToken = String(tvLink.data.url).split('/tv/')[1];
  const tvFeed = await A('/api/tv/' + tvToken);
  check('the TV feed answers with the top list and today absences', tvFeed.status === 200 && Array.isArray(tvFeed.data.top) && Array.isArray(tvFeed.data.absences), tvFeed.data && { top: tvFeed.data.top.length, abs: tvFeed.data.absences.length });
  check('the top list is ordered by the recorded marks', (tvFeed.data.top || []).length >= 1 && tvFeed.data.top[0].pct !== null, tvFeed.data.top && tvFeed.data.top[0]);
  const tvPage = await fetch(BASE + '/tv/' + tvToken);
  const tvHtml = await tvPage.text();
  check('the TV page renders big and refreshes itself', tvPage.status === 200 && tvHtml.indexOf('أوائل الطلبة') > -1 && tvHtml.indexOf('http-equiv="refresh"') > -1, tvPage.status);
  const tvBad = await fetch(BASE + '/tv/nope-not-real');
  check('a wrong TV link shows nothing private', tvBad.status === 404, tvBad.status);
  const tvBadFeed = await A('/api/tv/nope-not-real');
  check('a wrong TV feed is refused', tvBadFeed.status === 404, tvBadFeed.data);

  /* ---- automatic sibling discount ---- */
  const sibOff = await A('/api/settings/siblings');
  check('the sibling discount starts off', sibOff.status === 200 && sibOff.data.sibling_discount === 0, sibOff.data);
  const sibSet = await A('/api/settings/siblings', { method: 'PUT', body: { sibling_discount: 10 } });
  check('the owner can set a sibling discount', sibSet.status === 200 && sibSet.data.sibling_discount === 10, sibSet.data);
  const sibBad = await A('/api/settings/siblings', { method: 'PUT', body: { sibling_discount: 150 } });
  check('a discount over 100% is refused', sibBad.status === 400, sibBad.data);
  const sibGroup = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة الأخوات', teacher_id: teacher.data.id, weekdays: ['الثلاثاء'], starts_at: '12:00', ends_at: '14:00', default_fee: 400, center_percent: 25 } });
  const sibA = await A('/api/students', { method: 'POST', body: { name: 'أخ كبير', guardian_name: 'ولي الأخوات', guardian_phone: '01111122222', groups: [{ group_id: sibGroup.data.id, fee: 400 }] } });
  const sibB = await A('/api/students', { method: 'POST', body: { name: 'أخ صغير', guardian_name: 'ولي الأخوات', guardian_phone: '01111122222', groups: [{ group_id: sibGroup.data.id, fee: 400 }] } });
  const sibInv = await A('/api/finance/invoices', { method: 'POST', body: { student_id: sibB.data.id, group_id: sibGroup.data.id, period_label: 'ديسمبر 2026', items: [{ kind: 'subscription', label: 'اشتراك', amount: 400 }] } });
  check('a sibling invoice is issued', sibInv.status === 200, sibInv.data);
  const sibInvoice = (await A('/api/finance/invoices')).data.find((i) => i.id === sibInv.data.id);
  const sibLine = (sibInvoice.items || []).find((it) => String(it.label).indexOf('خصم أخوات') > -1);
  check('the sibling discount lands on the invoice by itself', !!sibLine && sibLine.amount === -40, sibInvoice.items);
  check('the total drops by the discount', sibInvoice.amount === 360, sibInvoice.amount);
  const soloStudent = await A('/api/students', { method: 'POST', body: { name: 'طالب لوحده', guardian_name: 'ولي لوحده', guardian_phone: '01199988877', groups: [{ group_id: sibGroup.data.id, fee: 400 }] } });
  const soloInv = await A('/api/finance/invoices', { method: 'POST', body: { student_id: soloStudent.data.id, group_id: sibGroup.data.id, period_label: 'فبراير 2027', items: [{ kind: 'subscription', label: 'اشتراك', amount: 400 }] } });
  const soloInvoice = (await A('/api/finance/invoices')).data.find((i) => i.id === soloInv.data.id);
  check('a student with no sibling pays full', soloInvoice.amount === 400 && !(soloInvoice.items || []).some((it) => String(it.label).indexOf('خصم أخوات') > -1), soloInvoice.amount);
  await A('/api/settings/siblings', { method: 'PUT', body: { sibling_discount: 0 } });

  /* ---- new-student follow-up ---- */
  const leadAdd = await A('/api/leads', { method: 'POST', body: { name: 'سارة أشرف', phone: '01001112223', source: 'call', next_follow_up: '2020-01-01', note: 'عايزة مجموعة السبت' } });
  check('a lead can be added', leadAdd.status === 200 && leadAdd.data.lead.id, leadAdd.data);
  check('a lead with no phone is refused', (await A('/api/leads', { method: 'POST', body: { name: 'بدون رقم' } })).status === 400);
  const leadId = leadAdd.data.lead.id;

  const leadsNow = await A('/api/leads');
  check('the lead list answers with counts', leadsNow.status === 200 && leadsNow.data.counts.new >= 1, leadsNow.data && leadsNow.data.counts);
  const mine = (leadsNow.data.leads || []).find((l) => l.id === leadId);
  check('a past follow-up date reads as overdue', mine && mine.overdue === true, mine);
  check('overdue leads are counted', leadsNow.data.overdue >= 1, leadsNow.data.overdue);

  const moved = await A('/api/leads/' + leadId, { method: 'POST', body: { status: 'trial', next_follow_up: '2099-01-01' } });
  check('a lead moves to trial and the date can be changed', moved.status === 200 && moved.data.lead.status === 'trial' && moved.data.lead.overdue === false, moved.data);
  check('the change is written into the lead history', (moved.data.lead.history || []).some((h) => h.text.indexOf('حضر تجريبي') > -1), moved.data.lead.history);

  const converted = await A('/api/leads/' + leadId + '/convert', { method: 'POST', body: {} });
  check('a lead converts into a real student file', converted.status === 200 && converted.data.student.code, converted.data);
  const studentsAfterLead = await A('/api/students');
  const asStudent = (studentsAfterLead.data || []).find((x) => x.id === converted.data.student.id);
  check('the new student carries the lead phone as guardian phone', asStudent && asStudent.guardian_phone === '01001112223', asStudent);
  check('converting twice is refused', (await A('/api/leads/' + leadId + '/convert', { method: 'POST', body: {} })).status === 400);

  const gone = await A('/api/leads/' + leadId, { method: 'DELETE' });
  const afterDelete = await A('/api/leads');
  check('a lead can be removed', gone.status === 200 && !(afterDelete.data.leads || []).some((l) => l.id === leadId), afterDelete.data.leads);
  check('the converted student stays after the lead is deleted', (await A('/api/students')).data.some((x) => x.id === converted.data.student.id));

  /* ---- today's sessions on the home screen ---- */
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const todayName = AR_DAYS[new Date().getDay()];
  const todayGroup = await A('/api/groups', { method: 'POST', body: { name: 'مجموعة النهاردة', teacher_id: teacher.data.id, weekdays: [todayName], starts_at: '14:00', ends_at: '16:00', default_fee: 400, center_percent: 25 } });
  check('group on today weekday created', todayGroup.status === 200, todayGroup);
  await A('/api/groups/' + encodeURIComponent(todayGroup.data.id) + '/students', { method: 'POST', body: { student_ids: [sid] } });
  const today = await A('/api/today-sessions');
  check('today list answers', today.status === 200 && Array.isArray(today.data.sessions), today.data);
  const mineToday = (today.data.sessions || []).find((x) => x.name === 'مجموعة النهاردة');
  check('the new group shows in today list', !!mineToday, today.data.sessions);
  check('a fresh session reads as not recorded', mineToday && mineToday.state === 'open', mineToday);
  check('the session carries a code, a number and a duration', mineToday && mineToday.code && mineToday.number === 1 && mineToday.duration === 120, mineToday);
  check('the open count includes it', today.data.open >= 1, today.data.open);

  const mark = await A('/api/attendance/' + encodeURIComponent(todayGroup.data.id), { method: 'POST', body: { session_date: today.data.date, records: [{ student_id: sid, status: 'present' }] } });
  check('attendance saved for today', mark.status === 200, mark);
  const afterMark = await A('/api/today-sessions');
  const closedOne = (afterMark.data.sessions || []).find((x) => x.id === todayGroup.data.id);
  check('once recorded the session reads as closed', closedOne && closedOne.state === 'closed', closedOne);
  check('the recorded counts reach the row', closedOne && closedOne.recorded >= 1 && closedOne.present >= 1, closedOne);
  check('the open count drops', afterMark.data.open < today.data.open, [today.data.open, afterMark.data.open]);

  /* ---- adding students straight into a group ---- */
  const clashGroup = await A('/api/groups', { method: 'POST', body: { name: 'كيمياء السبت المتقدم', teacher_id: teacher.data.id, weekdays: ['السبت'], starts_at: '11:00', ends_at: '13:00', default_fee: 450, center_percent: 25 } });
  check('second group at an overlapping time', clashGroup.status === 200, clashGroup);

  const cand = await A('/api/groups/' + encodeURIComponent(clashGroup.data.id) + '/candidates?q=' + encodeURIComponent('أحمد'));
  check('candidates search finds the student', cand.status === 200 && cand.data.students.length >= 1, cand.data);
  const found = (cand.data.students || []).find((x) => x.name === 'أحمد محمود');
  check('candidate carries the time clash of the other group', found && found.clash && found.clash.includes('كيمياء السبت'), found);

  const addRes = await A('/api/groups/' + encodeURIComponent(clashGroup.data.id) + '/students', { method: 'POST', body: { student_ids: [sid, sid] } });
  check('adding twice in one call adds once and reports the duplicate', addRes.status === 200 && addRes.data.added.length === 1 && addRes.data.skipped.length === 1, addRes.data);
  check('the clash is reported as a warning, not silently', (addRes.data.warnings || []).some((w) => w.id === sid), addRes.data.warnings);

  const groupAfter = await A('/api/groups');
  const clashNow = groupAfter.data.find((g) => g.id === clashGroup.data.id);
  check('the group count went up', clashNow && Number(clashNow.student_count) === 1, clashNow && clashNow.student_count);

  const removeRes = await A('/api/groups/' + encodeURIComponent(clashGroup.data.id) + '/students/remove', { method: 'POST', body: { student_ids: [sid] } });
  check('undo removes the enrolment', removeRes.status === 200 && removeRes.data.removed.length === 1, removeRes.data);
  const groupAfterRemove = (await A('/api/groups')).data.find((g) => g.id === clashGroup.data.id);
  check('the group count went back down', Number(groupAfterRemove.student_count) === 0, groupAfterRemove.student_count);

  const createdInGroup = await A('/api/groups/' + encodeURIComponent(clashGroup.data.id) + '/students/new', { method: 'POST', body: { name: 'سلمى جمال' } });
  check('a brand-new student can be created from the group', createdInGroup.status === 200 && createdInGroup.data.student.code, createdInGroup.data);
  const groupWithNew = (await A('/api/groups')).data.find((g) => g.id === clashGroup.data.id);
  check('the new student is enrolled in that same step', Number(groupWithNew.student_count) === 1, groupWithNew.student_count);

  /* ---- numbering prefixes and hidden screens ---- */
  const pref = await A('/api/settings', { method: 'POST', body: { code_prefix: 'ALX-', invoice_prefix: 'F-2026-', font_family: 'system', font_scale: '1.1', hidden_sections: ['inventory', 'expenses'] } });
  check('look settings saved', pref.status === 200 && pref.data.code_prefix === 'ALX-', pref.data);
  check('hidden sections survive a save', JSON.stringify(pref.data.hidden_sections) === JSON.stringify(['inventory', 'expenses']), pref.data.hidden_sections);
  const prefStudent = await A('/api/students', { method: 'POST', body: { name: 'طالب البادئة', guardian_name: 'ولي', guardian_phone: '01000009999' } });
  check('student code uses the centre prefix', /^ALX-\d{5}$/.test(prefStudent.data.code), prefStudent.data.code);
  const prefInv = await A('/api/finance/invoices', { method: 'POST', body: { student_id: prefStudent.data.id, period_label: 'مارس 2027', items: [{ kind: 'subscription', label: 'اشتراك', amount: 200 }] } });
  check('invoice number uses the centre prefix', /^F-2026-\d{4}$/.test(prefInv.data.number), prefInv.data.number);
  await A('/api/settings', { method: 'POST', body: { code_prefix: '???' } });
  const afterBad = await A('/api/students', { method: 'POST', body: { name: 'طالب تاني', guardian_name: 'ولي', guardian_phone: '01000008888' } });
  check('a junk prefix falls back instead of breaking codes', /^S\d{5}$/.test(afterBad.data.code), afterBad.data.code);

  /* ---- a teacher cannot export money ---- */
  const T = client();
  await T('/api/auth/login', { method: 'POST', body: { username: 't_' + STAMP, password: 'teacher1234', center_code: reg.data.center.center_code } });
  const tExp = await T('/api/export/invoices', { raw: true });
  check('teacher cannot export invoices', tExp.status === 403, tExp.status);
  const tRep = await T('/api/report-link', { method: 'POST', body: { student_id: sid } });
  check('teacher can issue a card for their own student', tRep.status === 200, tRep.status);

  /* ---- subscription: lapse blocks the login, data survives, extending reopens ---- */
  const ADMIN_AUTH = 'Basic ' + Buffer.from('adm:admpw').toString('base64');
  const adminGet = async (path, init = {}) => fetch(BASE + path, { ...init, headers: { ...(init.headers || {}), Authorization: ADMIN_AUTH } });
  const centerId = reg.data.center.id;

  const adminPage = await adminGet('/admin');
  const adminHtml = await adminPage.text();
  check('admin page lists the centre', adminPage.status === 200 && adminHtml.includes('سنتر التقرير'), adminPage.status);
  check('admin page shows a trial for the new centre', adminHtml.includes('تجريبي') && adminHtml.includes('يوم'), 'no plan shown');

  const expire = await adminGet('/admin/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'center_id=' + encodeURIComponent(centerId) + '&duration=expire',
  });
  check('admin can expire a centre', expire.status === 302 || expire.status === 200, expire.status);

  const freshLogin = client();
  const blocked = await freshLogin('/api/auth/login', { method: 'POST', body: { username: 'owner_' + STAMP, password: 'Passw0rd!A', center_code: reg.data.center.center_code } });
  check('login is blocked once the plan lapses', blocked.status === 403 && blocked.data.plan_expired === true, blocked);
  check('blocked message is Arabic and mentions renewal', /انتهت مدة اشتراك/.test(blocked.data.error) && /تجديد/.test(blocked.data.error), blocked.data.error);

  const liveSession = await A('/api/students');
  check('an open session is stopped too (402)', liveSession.status === 402 && liveSession.data.plan_expired === true, liveSession);

  const logoutStillWorks = await A('/api/auth/logout', { method: 'POST', body: {} });
  check('logout still works while blocked', logoutStillWorks.status === 200, logoutStillWorks);

  const renew = await adminGet('/admin/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'center_id=' + encodeURIComponent(centerId) + '&duration=30',
  });
  check('admin can extend a centre', renew.status === 302 || renew.status === 200, renew.status);

  const backIn = client();
  const relogin = await backIn('/api/auth/login', { method: 'POST', body: { username: 'owner_' + STAMP, password: 'Passw0rd!A', center_code: reg.data.center.center_code } });
  check('extending lets the centre back in', relogin.status === 200, relogin);
  const dataAfter = await backIn('/api/students');
  check('all data is still there after the lapse', dataAfter.status === 200 && dataAfter.data.length === 15, dataAfter.data && dataAfter.data.length);
  const invoicesAfter = await backIn('/api/finance/invoices');
  check('invoices survived the lapse', invoicesAfter.status === 200 && invoicesAfter.data.length === 6, invoicesAfter.data && invoicesAfter.data.length);

  const rename = await adminGet('/admin/rename', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'center_id=' + encodeURIComponent(centerId) + '&name=' + encodeURIComponent('سنتر التقرير الجديد'),
  });
  check('admin can rename a centre', rename.status === 302 || rename.status === 200, rename.status);
  const afterRename = await backIn('/api/auth/me');
  check('the new name reaches the centre', afterRename.status === 200 && afterRename.data.center.name === 'سنتر التقرير الجديد', afterRename.data && afterRename.data.center);
  const manifestAfterRename = await backIn('/manifest.webmanifest');
  check('the installed app name follows the rename', String(manifestAfterRename.data.name).includes('سنتر التقرير الجديد'), manifestAfterRename.data && manifestAfterRename.data.name);

  const unlimited = await adminGet('/admin/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'center_id=' + encodeURIComponent(centerId) + '&duration=unlimited',
  });
  check('admin can set unlimited', unlimited.status === 302 || unlimited.status === 200, unlimited.status);
  const afterUnlimited = await backIn('/api/dashboard');
  check('unlimited plan keeps working', afterUnlimited.status === 200, afterUnlimited.status);

  const ownerCannotExtend = await backIn('/admin/plan', { method: 'POST', body: { center_id: centerId, duration: 'expire' } });
  check('a centre owner cannot reach the admin plan route', ownerCannotExtend.status !== 302, ownerCannotExtend.status);
  const stillWorks = await backIn('/api/dashboard');
  check('an unauthenticated plan change did nothing', stillWorks.status === 200, stillWorks.status);

  console.log(JSON.stringify({ ok: true, checks: results.length, results }, null, 1));
  child.kill('SIGTERM');
} catch (err) {
  console.error('TEST ERROR:', err.message);
  console.error('--- server log ---\n' + serverLog.slice(-3000));
  console.log(JSON.stringify({ ok: false, results }, null, 1));
  try { child.kill('SIGKILL'); } catch (e) {}
  process.exit(1);
}
