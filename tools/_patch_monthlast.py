import io
p = 'tools/source-v1.13.html'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

# --- engine: is the session being recorded the group's last one this month?
rep("""  function sessionDatesBefore(sessions, day) {""",
"""  const WEEKDAY_NUM = { 'السبت': 6, 'الأحد': 0, 'الاحد': 0, 'الاثنين': 1, 'الإثنين': 1,
    'الثلاثاء': 2, 'الأربعاء': 3, 'الاربعاء': 3, 'الخميس': 4, 'الجمعة': 5 };
  function isLastSessionOfMonth(group, day) {
    const names = daysOf(group) || [];
    const nums = names.map((d) => WEEKDAY_NUM[String(d || '').trim()]).filter((n) => typeof n === 'number');
    if (!nums.length) return false;
    const d = new Date(String(day).slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return false;
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    for (let i = lastDay; i >= 1; i -= 1) {
      const t = new Date(d.getFullYear(), d.getMonth(), i);
      if (nums.indexOf(t.getDay()) >= 0) return i === d.getDate();
    }
    return false;
  }
  function sessionDatesBefore(sessions, day) {""", 'engine month helper')

rep("""    const history = sessionDatesBefore(sessions, day);""",
"""    const history = sessionDatesBefore(sessions, day);
    const monthLast = isLastSessionOfMonth(g, day);""", 'engine month flag')

rep("""        sub_note: out ? null : lastOfMonthNote(b, days, day, !!(row && row.status)),
        abs: absenceHistory(sessions, history, row.student_id) });""",
"""        sub_note: out ? null : lastOfMonthNote(b, days, day, !!(row && row.status)),
        month_last: monthLast,
        abs: absenceHistory(sessions, history, row.student_id) });""", 'engine month in row')

# --- client: one quiet line, only when it applies
rep("""function absChip(r){""",
"""function monthChip(r){
  return r&&r.month_last ? '<span class="small muted att-month">آخر حصة في الشهر</span>' : '';
}
function absChip(r){""", 'client month chip')

rep("""${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}${absChip(r)}""",
"""${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}${absChip(r)}${monthChip(r)}""", 'row month chip')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
