import { createRequire } from 'node:module';
import { openStore } from '/downloads/center-system/core/store.mjs';
const require = createRequire(import.meta.url);
const { createEngine } = require('/downloads/center-system/core/engine.cjs');

const store = await openStore({});
const c = await store.getCenterByCode('CODE-REDACTED');
const d = JSON.parse(JSON.stringify(c.data));
const admin = (d.users || []).find((u) => ['owner', 'admin'].includes(u.role)) || (d.users || [])[0];
const eng = createEngine(d, admin.id, { checkPassword: () => true });

for (const day of ['2026-12-26', '2026-12-27']) {
  const rows = [];
  for (const g of (d.groups || [])) {
    if (!g.demo) continue;
    const res = await eng.api('/api/attendance/' + g.id + '?session_date=' + day, { method: 'GET' });
    const list = (res && (res.rows || res.students)) || (Array.isArray(res) ? res : []);
    if (!list.length) continue;
    const noted = list.filter((r) => r.sub_note).length;
    const outside = list.filter((r) => r.outside_block).length;
    if (noted) rows.push({ group: g.name, teacher: g.teacher_name, username: (d.users.find((u) => u.teacher_id === g.teacher_id) || {}).username || '', noted, outside, total: list.length });
  }
  console.log('=== ' + day + ' (' + rows.length + ' groups with a note)');
  rows.sort((a, b) => (b.total - b.noted) - (a.total - a.noted)).slice(0, 6).forEach((r) => console.log('  ' + r.group + ' | teacher=' + r.teacher + ' | user=' + r.username + ' | note=' + r.noted + ' outside=' + r.outside + ' of ' + r.total));
}
