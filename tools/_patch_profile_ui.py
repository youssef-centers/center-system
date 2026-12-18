import io
p = 'tools/group-view.js'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

# 1) a «ملف» button on every student row
rep("""      actionBtn(row) +
      '</li>';""",
"""      '<div class="gv-acts">' + actionBtn(row) +
        '<button type="button" class="gv-act gv-act-file" data-gv-act="profile" data-gv-student="' + esc(row.id) + '">ملف</button>' +
      '</div>' +
      '</li>';""", 'profile button')

# 2) the profile panel
rep("""  function dialogHtml() {
    if (!dialog) return '';""",
"""  const STATUS_AR = { present: 'حاضر', absent: 'غايب', late: 'متأخر', excused: 'غياب بعذر' };
  function dayShort(iso) {
    const d = new Date(String(iso || '').slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return String(iso || '');
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }

  function profileHtml(p) {
    const s = p.student;
    const a = p.attendance;
    const m = p.money;
    const listRow = (label, value, cls) => '<li><span>' + label + '</span><b class="' + (cls || '') + '">' + value + '</b></li>';
    const recent = a.recent.length
      ? a.recent.map((h) => listRow(esc(dayShort(h.date)), esc(STATUS_AR[h.status] || h.status), 'gv-st-' + h.status)).join('')
      : '<li class="gv-pf-empty">مفيش حصص مسجلة</li>';
    const absences = a.absences.length
      ? a.absences.map((h) => listRow(esc(dayShort(h.date)), esc(STATUS_AR[h.status] || ''), 'gv-st-' + h.status)).join('')
      : '<li class="gv-pf-empty">مفيش غياب — منتظم</li>';
    const grades = p.grades.length
      ? p.grades.map((g) => listRow(esc(g.title) + (g.month ? ' · ' + esc(g.month) : ''),
          esc(String(g.score)) + ' / ' + esc(String(g.max_score)))).join('')
      : '<li class="gv-pf-empty">مفيش درجات في المجموعة دي</li>';
    const invoices = m.invoices.length
      ? m.invoices.map((i) => listRow(esc(i.period || i.number) + (i.late ? ' · <span class="gv-late-note">متأخرة</span>' : ''),
          i.open ? 'فاضل ' + money(i.balance) : 'مدفوعة', i.open ? 'gv-st-unpaid' : '')).join('')
      : '<li class="gv-pf-empty">مفيش فواتير على المجموعة دي</li>';
    const row = dialog.row;
    const actBtn = (p.can_manage && row && row.state !== 'paid')
      ? '<button type="button" class="btn btn-primary" data-gv-act="' + (row.state === 'none' ? 'invoice' : 'pay') +
        '" data-gv-student="' + esc(row.id) + '">' +
        (row.state === 'none' ? 'إصدار فاتورة' : 'تحصيل ' + money(row.remaining) + ' ج.م') + '</button>'
      : '';
    return '<div class="gv-modal-back" data-gv-dialog-back><div class="gv-modal gv-profile" role="dialog" aria-label="ملف الطالب">' +
      '<div class="gv-pf-head">' +
        '<div><h3>' + esc(s.name) + '</h3><div class="small muted" dir="ltr">' + esc(s.code) + '</div></div>' +
        (s.guardian_phone ? '<a class="btn btn-secondary btn-sm" href="tel:' + esc(s.guardian_phone) + '">اتصال بولي الأمر</a>' : '') +
      '</div>' +
      '<div class="gv-pf-sub small muted">' + esc(p.group.name) + ' · ' + esc(p.group.days_label) +
        ' · ' + t12(p.group.starts_at) + ' – ' + t12(p.group.ends_at) +
        (p.group.teacher_name ? ' · م. ' + esc(p.group.teacher_name) : '') +
        (s.guardian_name ? ' · ولي الأمر: ' + esc(s.guardian_name) : '') + '</div>' +
      '<div class="gv-pf-nums">' +
        '<div><b>' + a.present + '</b><span>حضر</span></div>' +
        '<div class="bad"><b>' + a.absent + '</b><span>غاب</span></div>' +
        '<div><b>' + a.late + '</b><span>تأخر</span></div>' +
        '<div><b>' + a.excused + '</b><span>بعذر</span></div>' +
        (a.rate != null ? '<div><b>' + a.rate + '%</b><span>نسبة الحضور</span></div>' : '') +
      '</div>' +
      '<div class="gv-pf-sec"><h4>آخر الحصص</h4><ul class="gv-pf-list">' + recent + '</ul></div>' +
      '<div class="gv-pf-sec"><h4>الغياب</h4><ul class="gv-pf-list">' + absences + '</ul></div>' +
      '<div class="gv-pf-sec"><h4>الدرجات</h4><ul class="gv-pf-list">' + grades + '</ul></div>' +
      '<div class="gv-pf-sec"><h4>الفلوس في المجموعة دي</h4>' +
        '<div class="gv-pf-money">' +
          '<span>اتحسب <b>' + money(m.billed) + '</b></span>' +
          '<span>اتدفع <b>' + money(m.paid) + '</b></span>' +
          '<span' + (m.open ? ' class="bad"' : '') + '>فاضل <b>' + money(m.open) + '</b></span>' +
        '</div>' +
        '<ul class="gv-pf-list">' + invoices + '</ul>' +
        (m.payments.length ? '<div class="small muted" style="margin-top:8px">آخر دفعة: ' + esc(dayShort(m.payments[0].at)) +
          ' · ' + money(m.payments[0].amount) + ' ج.م' + (m.payments[0].receipt ? ' · إيصال ' + esc(m.payments[0].receipt) : '') + '</div>' : '') +
      '</div>' +
      '<div class="gv-modal-foot">' + actBtn +
        '<button type="button" class="btn btn-ghost" data-gv-dialog-close>رجوع</button>' +
      '</div>' +
    '</div></div>';
  }

  async function openProfile(sid) {
    if (!data) return;
    dialog = { kind: 'loading' };
    render();
    try {
      const p = await call('/api/group-student/' + encodeURIComponent(data.group.id) + '/' + encodeURIComponent(sid));
      dialog = { kind: 'profile', profile: p, row: data.students.find((r) => r.id === sid) || null };
      render();
    } catch (e) {
      dialog = null;
      render();
      say(uiError(e, 'تعذر فتح ملف الطالب'), true);
    }
  }

  function dialogHtml() {
    if (!dialog) return '';
    if (dialog.kind === 'loading') {
      return '<div class="gv-modal-back" data-gv-dialog-back><div class="gv-modal"><h3>بفتح ملف الطالب…</h3></div></div>';
    }
    if (dialog.kind === 'profile') return profileHtml(dialog.profile);""", 'profile panel')

# 3) wire the click
rep("""      if (act.dataset.gvAct === 'bulk') {""",
"""      if (act.dataset.gvAct === 'profile') { openProfile(act.dataset.gvStudent); return; }
      if (act.dataset.gvAct === 'bulk') {""", 'profile click')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
