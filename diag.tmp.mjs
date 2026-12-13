import { openStore } from '/downloads/center-system/core/store.mjs';
const store = await openStore({});
const c = await store.getCenterByCode('CODE-REDACTED');
const d = c.data;
console.log('doc.today =', d.today);
console.log('server now UTC:', new Date().toISOString(), '| Cairo:', new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }));
const sess = d.sessions || {};
const dates = {};
Object.keys(sess).forEach((gid) => Object.keys(sess[gid] || {}).forEach((day) => { dates[day] = (dates[day] || 0) + 1; }));
console.log('session-map dates:', JSON.stringify(Object.entries(dates).sort().slice(-8)));
const ar = {};
(d.attendanceRows || []).forEach((a) => { ar[a.session_date] = (ar[a.session_date] || 0) + 1; });
console.log('attendanceRows by date (last 8):', JSON.stringify(Object.entries(ar).sort().slice(-8)));
const AR = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
for (const day of ['2026-12-12','2026-12-13']) {
  const p = day.split('-'); const dow = new Date(Date.UTC(+p[0], +p[1]-1, +p[2])).getUTCDay();
  const dayName = AR[dow];
  const groups = (d.groups||[]).filter(g=>g.active!==0).filter(g=>(Array.isArray(g.weekdays)&&g.weekdays.length?g.weekdays:[g.weekday]).includes(dayName));
  let closed = 0, open = 0, partial = 0;
  groups.forEach((g)=>{
    const enrolled = (d.enrollments||[]).filter(e=>e.group_id===g.id && e.status!=='dropped');
    const rows = ((sess[g.id]||{})[day])||[];
    const recorded = rows.filter(r=>r.status).length;
    const legacy = (d.attendanceRows||[]).some(a=>a.group_name===g.name && a.session_date===day);
    const total = Math.max(rows.length, enrolled.length);
    const state = total===0?'empty':(legacy||recorded>=total)?'closed':recorded>0?'partial':'open';
    if (state==='closed') closed++; else if (state==='partial') partial++; else open++;
  });
  console.log(day, '('+dayName+')', 'groups:', groups.length, '| closed:', closed, '| partial:', partial, '| open/empty:', open);
}
