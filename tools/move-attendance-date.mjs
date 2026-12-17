// Moves attendance that was saved on the wrong day to the day it belongs to.
// Dry run by default; pass --apply to write. It moves the attendance rows and the
// matching rows inside the session map, keeps every status as it was, and refuses
// if the target day already has a row for the same student in the same group.
//
//   FROM=2026-12-13 TO=2026-12-12 SEED_CENTER_CODE=<centre code> node tools/move-attendance-date.mjs
//   ... --apply
import { openStore } from '../core/store.mjs';

const CODE = process.env.SEED_CENTER_CODE || '';
const FROM = String(process.env.FROM || '').trim();
const TO = String(process.env.TO || '').trim();
const APPLY = process.argv.includes('--apply');
if (!CODE || !FROM || !TO) { console.error('set SEED_CENTER_CODE, FROM and TO'); process.exit(1); }

const store = await openStore({});
const center = await store.getCenterByCode(CODE);
if (!center) { console.error('centre not found: ' + CODE); process.exit(1); }
const doc = center.data;
const sess = doc.sessions || {};
const groupOf = (name) => (doc.groups || []).find((g) => g.name === name) || {};
const studentOf = (id) => (doc.students || []).find((s) => s.id === id) || {};

const rows = (doc.attendanceRows || []).filter((a) => String(a.session_date).slice(0, 10) === FROM);
if (!rows.length) { console.log('nothing to move: no attendance on ' + FROM); process.exit(0); }

// --- refuse if the target day already has a row for the same student in the same group
const clashes = rows.filter((r) => (doc.attendanceRows || []).some((a) =>
  a.student_id === r.student_id && a.group_name === r.group_name &&
  String(a.session_date).slice(0, 10) === TO));
if (clashes.length) {
  console.log('REFUSING: ' + clashes.length + ' row(s) already exist on ' + TO);
  clashes.forEach((r) => console.log('  ' + r.group_name + ' | ' + (studentOf(r.student_id).name || r.student_id)));
  process.exit(1);
}

const usedDates = (en) => {
  const g = (doc.groups || []).find((x) => x.id === en.group_id) || {};
  const from = String(en.block_started_at || en.start_date || '').slice(0, 10);
  const fromTs = en.block_started_ts || null;
  const seen = {};
  (doc.attendanceRows || []).forEach((a) => {
    if (a.student_id !== en.student_id || a.group_name !== g.name || !a.status) return;
    if (String(a.session_date).slice(0, 10) < from) return;
    if (fromTs && a.created_at && String(a.created_at) < fromTs) return;
    seen[String(a.session_date).slice(0, 10)] = 1;
  });
  return Object.keys(seen).sort();
};

console.log((APPLY ? 'APPLYING' : 'DRY RUN') + ': move ' + rows.length + ' row(s) from ' + FROM + ' to ' + TO);
rows.forEach((r) => {
  const g = groupOf(r.group_name);
  const en = (doc.enrollments || []).find((e) => e.student_id === r.student_id && e.group_id === g.id);
  const before = en ? usedDates(en) : [];
  console.log('  ' + r.group_name + ' | ' + (studentOf(r.student_id).name || r.student_id) + ' | status ' + r.status +
    ' | package dates before ' + before.length + ' ' + JSON.stringify(before));
});

if (!APPLY) { console.log('nothing written. re-run with --apply'); process.exit(0); }

// --- move the attendance rows
rows.forEach((r) => { r.session_date = TO; });

// --- move the matching rows inside the session map, and drop the empty source day
Object.keys(sess).forEach((gid) => {
  const fromDay = (sess[gid] || {})[FROM];
  if (!Array.isArray(fromDay) || !fromDay.length) return;
  const moved = [];
  const keep = [];
  fromDay.forEach((row) => {
    const hit = rows.find((r) => r.student_id === row.student_id && groupOf(r.group_name).id === gid);
    if (hit) moved.push(row); else keep.push(row);
  });
  if (!moved.length) return;
  sess[gid][TO] = (sess[gid][TO] || []).concat(moved);
  if (keep.length) sess[gid][FROM] = keep; else delete sess[gid][FROM];
});

doc.audit = doc.audit || [];
doc.audit.unshift({
  actor_name: 'النظام',
  action: 'تصحيح تاريخ حضور',
  entity_type: 'attendance',
  entity_id: '',
  created_at: new Date().toISOString(),
  before_json: null,
  after_json: JSON.stringify({ moved_from: FROM, moved_to: TO, rows: rows.length }),
});

await store.saveCenter(center.id, doc);

const after = (doc.attendanceRows || []).filter((a) => String(a.session_date).slice(0, 10) === TO);
console.log('done. rows now on ' + TO + ': ' + after.length + ' | rows left on ' + FROM + ': ' +
  (doc.attendanceRows || []).filter((a) => String(a.session_date).slice(0, 10) === FROM).length);
