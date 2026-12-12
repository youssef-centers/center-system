import { createRequire } from 'node:module';
import { openStore } from '/downloads/center-system/core/store.mjs';
const require = createRequire(import.meta.url);
const { createEngine } = require('/downloads/center-system/core/engine.cjs');
const store = await openStore({});
const c = await store.getCenterByCode('CODE-REDACTED');
const d = JSON.parse(JSON.stringify(c.data));
const admin = (d.users || []).find((u) => ['owner','admin'].includes(u.role)) || d.users[0];
const eng = createEngine(d, admin.id, { checkPassword: () => true });
const pull = (res) => (Array.isArray(res) ? res : (res && (res.rows || res.students)) || []);
for (const g of d.groups) {
  const res = await eng.api('/api/attendance/' + g.id + '?session_date=2026-12-26', { method: 'GET' });
  const rows = pull(res);
  const notes = rows.filter((r) => r.sub_note).length;
  if (notes) console.log(g.id, g.name, '| teacher', g.teacher_name, '| days', (g.weekdays || []).join('+'), '| notes', notes, 'of', rows.length, '|', rows.filter(r=>r.sub_note).map(r=>r.name).join(','));
}
