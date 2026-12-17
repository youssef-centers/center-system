import io
p = 'tools/source-v1.13.html'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

# the engine already says «دي آخر حصة في الشهر» (lastOfMonthNote) — drop the duplicate
rep("""  const WEEKDAY_NUM = { 'السبت': 6, 'الأحد': 0, 'الاحد': 0, 'الاثنين': 1, 'الإثنين': 1,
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
""", '', 'drop month helper')
rep("""    const history = sessionDatesBefore(sessions, day);
    const monthLast = isLastSessionOfMonth(g, day);""",
"""    const history = sessionDatesBefore(sessions, day);""", 'drop month flag')
rep("""        month_last: monthLast,
""", '', 'drop month field')
rep("""function monthChip(r){
  return r&&r.month_last ? '<span class="small muted att-month">آخر حصة في الشهر</span>' : '';
}
""", '', 'drop client chip')
rep("""${absChip(r)}${monthChip(r)}""", """${absChip(r)}""", 'drop row chip')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
