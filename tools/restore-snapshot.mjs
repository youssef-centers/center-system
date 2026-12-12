// Puts a centre back exactly as it was in a snapshot taken by the snapshot step.
// Writes the whole centre document back and refreshes the logins table.
//
//   SEED_CENTER_CODE=<centre code> node tools/restore-snapshot.mjs /downloads/doh-snapshot-....json
//
import { openStore } from '../core/store.mjs';
import { readFileSync } from 'node:fs';

const CODE = process.env.SEED_CENTER_CODE || '';
if (!CODE) { console.error('set SEED_CENTER_CODE to the centre code this should run on'); process.exit(1); }
const path = process.argv[2];
if (!path) { console.error('usage: node tools/restore-snapshot.mjs <snapshot.json>'); process.exit(1); }
const snap = JSON.parse(readFileSync(path, 'utf8'));
if (snap.code && snap.code !== CODE) {
  console.error(`snapshot is for centre ${snap.code}, not ${CODE} — refusing`);
  process.exit(2);
}
const store = await openStore({});
const center = await store.getCenterByCode(CODE);
if (!center) { console.error('centre not found: ' + CODE); process.exit(1); }
const current = center.data;
const counts = (d) => Object.fromEntries(['students', 'groups', 'teachers', 'users', 'enrollments', 'invoices', 'payments', 'grades', 'attendanceRows'].map((k) => [k, (d[k] || []).length]));
const before = counts(current);
await store.saveCenter(center.id, snap.doc);
await store.replaceLogins(center.id, snap.doc.users || []);
await store.close();
console.log(JSON.stringify({ restored_from: path, taken_at: snap.taken_at, before, after: counts(snap.doc) }, null, 1));
