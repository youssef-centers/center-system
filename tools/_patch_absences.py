import io
p = 'tools/source-v1.13.html'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

# --- engine: the last absences before the session being recorded
rep("""  function attendanceRowsFor(groupId, date) {""",
"""  function sessionDatesBefore(sessions, day) {
    return Object.keys(sessions || {})
      .filter((d) => String(d).slice(0, 10) < String(day))
      .sort()
      .slice(-8)
      .reverse();
  }
  function absenceHistory(sessions, history, studentId) {
    let last = null;
    let streak = 0;
    let counting = true;
    for (const d of history) {
      const row = (sessions[d] || []).find((r) => r.student_id === studentId);
      const st = row ? String(row.status || '') : '';
      const away = st === 'absent' || st === 'excused';
      if (away && !last) last = { date: d, status: st };
      if (counting && away) streak += 1;
      else counting = false;
    }
    return { last: last, streak: streak };
  }
  function attendanceRowsFor(groupId, date) {""", 'engine helpers')

rep("""    const mark = (row) => {
      const b = blocks[row.student_id] || null;
      const out = !!(b && b.exhausted);
      return Object.assign(row, { outside_block: out, block: out ? b : null,
        block_bought: b ? b.bought : null,
        sub_note: out ? null : lastOfMonthNote(b, days, day, !!(row && row.status)) });
    };""",
"""    const history = sessionDatesBefore(sessions, day);
    const mark = (row) => {
      const b = blocks[row.student_id] || null;
      const out = !!(b && b.exhausted);
      return Object.assign(row, { outside_block: out, block: out ? b : null,
        block_bought: b ? b.bought : null,
        sub_note: out ? null : lastOfMonthNote(b, days, day, !!(row && row.status)),
        abs: absenceHistory(sessions, history, row.student_id) });
    };""", 'engine mark')

# --- client: a short Arabic day + the absence line
rep("function isNetErr(e){",
"""function arDayShort(iso){const d=new Date(String(iso||'').slice(0,10)+'T00:00:00');if(isNaN(d.getTime()))return String(iso||'');const days=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];return days[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1);}
function absChip(r){
  const a=r&&r.abs;
  if(!a||!a.last)return '';
  if(a.streak>=2)return `<span class="badge badge-red att-abs">غايب ${a.streak} حصص ورا بعض — آخرها ${arDayShort(a.last.date)}</span>`;
  return `<span class="small muted att-abs">غايب ${arDayShort(a.last.date)}${a.last.status==='excused'?' (بعذر)':''}</span>`;
}
function isNetErr(e){""", 'client helpers')

# --- the attendance row shows it under the student's name
rep("""${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}""",
"""${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}${absChip(r)}""", 'row absence chip')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
