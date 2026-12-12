// Removes everything tools/seed-demo-data.mjs wrote, and nothing else.
// It only touches records flagged demo: true, so real students, groups, teachers,
// invoices and attendance in the centre stay exactly as they are.
//
//   SEED_CENTER_CODE=<centre code> node tools/remove-demo-data.mjs
//
import { openStore } from '../core/store.mjs';

const CODE = process.env.SEED_CENTER_CODE || '';
if (!CODE) { console.error('set SEED_CENTER_CODE to the centre code this should run on'); process.exit(1); }
const store = await openStore({});
const center = await store.getCenterByCode(CODE);
if (!center) { console.error('centre not found: ' + CODE); process.exit(1); }
const doc = center.data;

const isDemo = (row) => !!(row && row.demo);
const demoGroupIds = new Set((doc.groups || []).filter(isDemo).map((g) => g.id));
const demoStudentIds = new Set((doc.students || []).filter(isDemo).map((s) => s.id));
const demoInvoiceIds = new Set((doc.invoices || []).filter(isDemo).map((i) => i.id));

const before = {};
const after = {};
const drop = (key, keep) => {
  if (!Array.isArray(doc[key])) return;
  before[key] = doc[key].length;
  doc[key] = doc[key].filter(keep);
  after[key] = doc[key].length;
};

drop('students', (s) => !isDemo(s));
drop('groups', (g) => !isDemo(g));
drop('teachers', (t) => !isDemo(t));
drop('users', (u) => !isDemo(u));
drop('enrollments', (e) => !isDemo(e) && !demoGroupIds.has(e.group_id) && !demoStudentIds.has(e.student_id));
drop('invoices', (i) => !isDemo(i) && !demoStudentIds.has(i.student_id) && !demoInvoiceIds.has(i.id));
drop('payments', (p) => !isDemo(p) && !demoInvoiceIds.has(p.invoice_id));
drop('grades', (g) => !isDemo(g) && !demoGroupIds.has(g.group_id) && !demoStudentIds.has(g.student_id));
drop('attendanceRows', (a) => !isDemo(a) && !demoStudentIds.has(a.student_id));
drop('student_notes', (n) => !isDemo(n) && !demoStudentIds.has(n.student_id));
drop('wallet_accruals', (w) => !isDemo(w) && !demoGroupIds.has(w.group_id));

let sessionDays = 0;
Object.keys(doc.sessions || {}).forEach((gid) => {
  if (demoGroupIds.has(gid)) { sessionDays += Object.keys(doc.sessions[gid] || {}).length; delete doc.sessions[gid]; }
});

if (doc.audit) {
  doc.audit = doc.audit.filter((a) => !(a && a.entity_id === 'demo-seed'));
  doc.audit.unshift({ actor_name: 'النظام', action: 'مسح البيانات التجريبية', entity_type: 'system',
    entity_id: 'demo-clear', created_at: new Date().toISOString(), before_json: null, after_json: null });
}

await store.saveCenter(center.id, doc);
await store.replaceLogins(center.id, doc.users);
await store.close();

const removed = Object.fromEntries(Object.keys(before).map((k) => [k, before[k] - after[k]]));
console.log(JSON.stringify({
  centre: { code: center.code, name: center.name },
  removed: Object.assign(removed, { session_days: sessionDays }),
  kept: Object.fromEntries(['students', 'groups', 'teachers', 'users', 'enrollments', 'invoices', 'payments', 'grades', 'attendanceRows'].map((k) => [k, (doc[k] || []).length])),
}, null, 1));
