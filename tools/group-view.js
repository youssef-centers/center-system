/* One group, opened from the groups table: who is in it, where each student
   stands on money, and the buttons that issue the invoice and take the payment
   right there. The state is read from the invoice, never typed by hand:
   مدفوع، دفع جزء من المبلغ (with what is left)، لم يدفع، أو مفيش فاتورة. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t12 = window.t12 || ((v) => String(v || ''));
  const money = (n) => Number(n || 0).toLocaleString('en-US');
  const say = (m, bad) => { try { if (window.toast) window.toast(m, !!bad); } catch (e) { /* no toast */ } };

  let data = null;
  let filter = 'all';
  let dialog = null; // { kind: 'pay'|'invoice'|'bulk', row, ids }
  let busy = false;

  function host() {
    let h = document.getElementById('gv-host');
    if (!h) {
      h = document.createElement('div');
      h.id = 'gv-host';
      document.body.appendChild(h);
    }
    return h;
  }

  function close() {
    const h = document.getElementById('gv-host');
    if (h) h.innerHTML = '';
    data = null;
    dialog = null;
    document.documentElement.classList.remove('gv-open');
  }

  const monthLabel = () => {
    const d = new Date();
    return d.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long' }) + ' ' + d.getFullYear();
  };
  const defaultPeriod = (row) => (row && row.cycle !== 'monthly'
    ? 'باقة ' + (row.sessions_bought || 8) + ' حصص — ' + monthLabel()
    : 'اشتراك ' + monthLabel());
  const todayISO = () => new Date().toISOString().slice(0, 10);

  function moneyLine(row) {
    const lateNote = row.late ? ' · <span class="gv-late-note">متأخر ' + row.days_late + ' يوم</span>' : '';
    if (row.state === 'paid') {
      return 'دفع ' + money(row.paid_amount || row.invoice_amount) + ' ج.م' + (row.period ? ' · ' + esc(row.period) : '') + (row.paid_at ? ' · ' + esc(row.paid_at) : '');
    }
    if (row.state === 'partial') {
      return 'دفع ' + money(row.paid_amount) + ' من ' + money(row.invoice_amount) + ' ج.م · <b>فاضل ' + money(row.remaining) + ' ج.م</b>' + lateNote;
    }
    if (row.state === 'unpaid') {
      return 'المطلوب <b>' + money(row.remaining) + ' ج.م</b>' + (row.period ? ' · ' + esc(row.period) : '') + lateNote;
    }
    return 'مفيش فاتورة على المجموعة دي';
  }

  function sessionsLine(row) {
    if (row.cycle !== 'monthly' && row.sessions_bought != null) {
      if (row.sessions_used > row.sessions_bought) {
        return 'حضر ' + row.sessions_used + ' حصة · الباقة (' + row.sessions_bought + ') خلصت';
      }
      return 'حضر ' + row.sessions_used + ' من ' + row.sessions_bought + ' حصة' + (row.remaining_sessions ? ' · باقي ' + row.remaining_sessions : '');
    }
    return 'حضر ' + row.attended_month + ' حصة الشهر ده' + (row.absent_month ? ' · غاب ' + row.absent_month : '');
  }

  function actionBtn(row) {
    if (!data || !data.can_manage || row.state === 'paid') return '';
    const label = row.state === 'none' ? 'فاتورة' : 'تحصيل';
    const kind = row.state === 'none' ? 'invoice' : 'pay';
    return '<button type="button" class="gv-act" data-gv-act="' + kind + '" data-gv-student="' + esc(row.id) + '">' + label + '</button>';
  }

  function studentRow(row) {
    return '<li class="gv-row gv-r-' + row.state + '">' +
      '<div class="gv-top">' +
        '<div class="gv-who"><strong>' + esc(row.name) + '</strong>' +
          '<span class="small muted" dir="ltr">' + esc(row.code) + '</span>' +
          (row.guardian_phone ? '<span class="small muted gv-phone" dir="ltr">' + esc(row.guardian_phone) + '</span>' : '') +
        '</div>' +
        '<span class="gv-badge gv-' + row.state + '">' + esc(row.label.split(' — ')[0]) + '</span>' +
      '</div>' +
      '<div class="gv-line">' + moneyLine(row) + '</div>' +
      '<div class="gv-line small muted">' + sessionsLine(row) + '</div>' +
      (row.last_followup ? '<div class="gv-line small muted gv-fu-last">آخر متابعة: ' + esc(dayShort(row.last_followup.at)) + ' · ' + esc(FU_LABELS[row.last_followup.result] || '') + '</div>' : '') +
      '<div class="gv-acts">' + actionBtn(row) +
        '<button type="button" class="gv-act gv-act-file" data-gv-act="profile" data-gv-student="' + esc(row.id) + '">ملف</button>' +
        ((row.absent_month > 0 || row.followup_count > 0)
          ? '<button type="button" class="gv-act gv-act-file" data-gv-act="follow" data-gv-student="' + esc(row.id) + '">متابعة</button>'
          : '') +
      '</div>' +
      '</li>';
  }

  const STATUS_AR = { present: 'حاضر', absent: 'غايب', late: 'متأخر', excused: 'غياب بعذر' };
  const FU_LABELS = { answered: 'ردّ', no_answer: 'مردش', promise: 'وعد', wrong_number: 'الرقم غلط' };
  const FU_ORDER = ['answered', 'no_answer', 'promise', 'wrong_number'];

  function followHtml(d) {
    const r = d.row;
    const items = d.items || [];
    const picks = FU_ORDER.map(function (k, i) {
      return '<label class="gv-fu-pick"><input type="radio" name="gv-result" value="' + k + '"' + (i === 0 ? ' checked' : '') + '> <span>' + esc(FU_LABELS[k]) + '</span></label>';
    }).join('');
    const history = items.length
      ? items.map(function (f) {
          return '<li><span>' + esc(dayShort(f.at)) + (f.note ? ' · ' + esc(f.note) : '') + '</span><b>' + esc(FU_LABELS[f.result] || '') + '</b></li>';
        }).join('')
      : '<li class="gv-pf-empty">مفيش متابعات مسجلة قبل كده</li>';
    return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
      '<h3>متابعة ولي أمر ' + esc(r.name) + '</h3>' +
      '<p class="small muted">' + (r.guardian_phone ? 'الرقم: <span dir="ltr">' + esc(r.guardian_phone) + '</span> · ' : '') +
        (function () {
          const n = r.absent_month || 0;
          const word = n === 1 ? 'حصة واحدة' : n === 2 ? 'حصتين' : n + ' حصص';
          return 'غاب ' + word + ' الشهر ده';
        })() + '</p>' +
      '<div class="gv-fu-picks">' + picks + '</div>' +
      '<label class="gv-field"><span>ملاحظة (اختياري)</span><input id="gv-follow-note" placeholder="اتكلمت معاه ووعد يبعت بكرة"></label>' +
      '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>تسجيل المتابعة</button>' +
      '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
      '<div class="gv-pf-sec"><h4>آخر المتابعات</h4><ul class="gv-pf-list">' + history + '</ul></div>' +
      '</form></div>';
  }

  async function openFollow(sid) {
    if (!data) return;
    const row = data.students.find(function (r) { return r.id === sid; }) || null;
    if (!row) return;
    dialog = { kind: 'follow', row: row, items: [] };
    render();
    try {
      const res = await call('/api/followups/' + encodeURIComponent(data.group.id) + '/' + encodeURIComponent(sid));
      if (dialog && dialog.kind === 'follow') { dialog.items = (res && res.items) || []; render(); }
    } catch (e) { /* the list is optional; the form still works */ }
  }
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
    if (dialog.kind === 'profile') return profileHtml(dialog.profile);
    if (dialog.kind === 'follow') return followHtml(dialog);
    const g = data.group;
    const method = '<select id="gv-method"><option value="cash">نقدي</option><option value="instapay">إنستاباي</option>' +
      '<option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="other">أخرى</option></select>';
    if (dialog.kind === 'pay') {
      const r = dialog.row;
      return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
        '<h3>تحصيل من ' + esc(r.name) + '</h3>' +
        '<p class="small muted">فاضل عليه ' + money(r.remaining) + ' ج.م' + (r.period ? ' · ' + esc(r.period) : '') + '</p>' +
        '<label class="gv-field"><span>المبلغ المسدد (جنيه)</span><input id="gv-amount" type="number" min="1" max="' + r.remaining + '" step="1" value="' + r.remaining + '" required></label>' +
        '<label class="gv-field"><span>طريقة الدفع</span>' + method + '</label>' +
        '<label class="gv-field"><span>ملاحظة</span><input id="gv-note" placeholder="اختياري"></label>' +
        '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>تسجيل الدفعة</button>' +
        '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
        '</form></div>';
    }
    if (dialog.kind === 'invoice') {
      const r = dialog.row;
      const amount = r.remaining || g.default_fee || 0;
      return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
        '<h3>فاتورة لـ ' + esc(r.name) + '</h3>' +
        '<label class="gv-field"><span>المبلغ (جنيه)</span><input id="gv-amount" type="number" min="1" step="1" value="' + amount + '" required></label>' +
        '<label class="gv-field"><span>عن</span><input id="gv-period" value="' + esc(defaultPeriod(r)) + '" required></label>' +
        '<label class="gv-field"><span>تاريخ الاستحقاق</span><input id="gv-due" type="date" value="' + todayISO() + '" required></label>' +
        '<label class="gv-check"><input type="checkbox" id="gv-paynow" checked> <span>سجّل الدفع كامل الآن</span></label>' +
        '<label class="gv-field" id="gv-method-wrap"><span>طريقة الدفع</span>' + method + '</label>' +
        '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>إصدار الفاتورة</button>' +
        '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
        '</form></div>';
    }
    // bulk: everyone in the group with no invoice for this period
    const rows = data.students.filter((r) => dialog.ids.indexOf(r.id) >= 0);
    const total = rows.reduce((a, r) => a + (Number(r.remaining) || Number(g.default_fee) || 0), 0);
    return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
      '<h3>فواتير لـ ' + rows.length + ' طالب</h3>' +
      '<p class="small muted">الإجمالي ' + money(total) + ' ج.م — ' + esc(defaultPeriod(rows[0])) + '</p>' +
      '<ul class="gv-bulk">' + rows.map((r) => '<li><label class="gv-check"><input type="checkbox" class="gv-bulk-pick" value="' + esc(r.id) + '" checked> <span>' + esc(r.name) + '</span></label>' +
        '<input class="gv-bulk-amount" data-for="' + esc(r.id) + '" type="number" min="1" step="1" value="' + (Number(r.remaining) || Number(g.default_fee) || 0) + '"></li>').join('') + '</ul>' +
      '<label class="gv-check"><input type="checkbox" id="gv-paynow"> <span>سجّل الدفع كامل الآن للكل</span></label>' +
      '<label class="gv-field" id="gv-method-wrap"><span>طريقة الدفع</span>' + method + '</label>' +
      '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>إصدار الفواتير</button>' +
      '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
      '</form></div>';
  }

  function render() {
    if (!data) return;
    const g = data.group;
    const t = data.totals;
    const shown = data.students.filter((r) => filter === 'all' || r.state === filter);
    const tabs = [['all', 'الكل', t.students], ['unpaid', 'لم يدفع', t.unpaid], ['partial', 'دفع جزء', t.partial], ['paid', 'مدفوع', t.paid], ['none', 'مفيش فاتورة', t.none]];
    const tabHtml = tabs.map(([k, label, n]) =>
      '<button type="button" class="gv-tab' + (filter === k ? ' active' : '') + '" data-gv-filter="' + k + '">' + label + ' <b>' + n + '</b></button>').join('');
    const info = [
      g.subject ? esc(g.subject) : '', g.grade ? esc(g.grade) : '', g.teacher_name ? 'م. ' + esc(g.teacher_name) : '',
      (g.days_label ? esc(g.days_label) + ' · ' : '') + t12(g.starts_at) + ' – ' + t12(g.ends_at),
      g.room ? (/^قاعة/.test(g.room) ? esc(g.room) : 'قاعة ' + esc(g.room)) : '', 'الاشتراك ' + money(g.default_fee) + ' ج.م',
      g.billing_cycle === 'monthly' ? 'تحصيل شهري' : 'باقة حصص',
    ].filter(Boolean);
    const withoutInvoice = data.students.filter((r) => r.state === 'none');

    host().innerHTML =
      '<div class="gv-sheet" role="dialog" aria-modal="true" aria-label="تفاصيل المجموعة">' +
        '<div class="gv-head">' +
          '<button type="button" class="gv-close" data-gv-close aria-label="إغلاق">✕</button>' +
          '<div class="gv-title"><h2>' + esc(g.name) + '</h2><div class="small muted">' + info.join(' · ') + '</div></div>' +
        '</div>' +
        '<div class="gv-body">' +
          '<div class="gv-stats">' +
            '<div class="gv-stat"><b>' + t.students + '</b><span>طالب</span></div>' +
            '<div class="gv-stat gv-s-paid"><b>' + t.paid + '</b><span>مدفوع</span></div>' +
            '<div class="gv-stat gv-s-partial"><b>' + t.partial + '</b><span>دفع جزء</span></div>' +
            '<div class="gv-stat gv-s-unpaid"><b>' + t.unpaid + '</b><span>لم يدفع</span></div>' +
          '</div>' +
          '<div class="gv-money">' +
            '<span>فاضل على المجموعة <b>' + money(t.open_amount) + ' ج.م</b></span>' +
            (t.overdue_amount ? '<span class="gv-late-note">متأخر <b>' + money(t.overdue_amount) + ' ج.م</b></span>' : '') +
            '<span>محصّل الشهر <b>' + money(t.collected_month) + ' ج.م</b></span>' +
          '</div>' +
          (data.can_manage && withoutInvoice.length
            ? '<button type="button" class="gv-bulk-btn" data-gv-act="bulk">فاتورة للكل — ' + withoutInvoice.length + ' طالب من غير فاتورة</button>'
            : '') +
          '<div class="gv-tabs">' + tabHtml + '</div>' +
          (shown.length ? '<ul class="gv-list">' + shown.map(studentRow).join('') + '</ul>'
            : '<div class="empty">مفيش طلاب في الحالة دي.</div>') +
        '</div>' +
      '</div>' + dialogHtml();
    document.documentElement.classList.add('gv-open');
  }

  async function refresh() {
    if (!data) return;
    const id = data.group.id;
    data = await call('/api/group-overview/' + encodeURIComponent(id));
    dialog = null;
    render();
  }

  async function submit(form) {
    if (busy) return;
    if (dialog && dialog.kind === 'follow') {
      const picked = form.querySelector('input[name="gv-result"]:checked');
      if (!picked) { say('اختار نتيجة المتابعة', true); return; }
      const note = ((form.querySelector('#gv-follow-note') || {}).value || '').trim();
      busy = true;
      try {
        await call('/api/followups', { method: 'POST', body: JSON.stringify({
          group_id: data.group.id, student_id: dialog.row.id, result: picked.value, note: note }) });
        say('اتسجلت المتابعة');
        await refresh();
      } catch (e) {
        say(uiError(e, 'تعذر تسجيل المتابعة'), true);
      }
      busy = false;
      return;
    }
    const amount = Number((form.querySelector('#gv-amount') || {}).value || 0);
    const methodEl = form.querySelector('#gv-method');
    const method = methodEl ? methodEl.value : 'cash';
    const note = ((form.querySelector('#gv-note') || {}).value || '').trim();
    busy = true;
    try {
      if (dialog.kind === 'pay') {
        const r = dialog.row;
        const res = await call('/api/finance/payments', { method: 'POST', body: JSON.stringify({ invoice_id: r.invoice_id, amount, method, note }) });
        say('تم تسجيل الدفعة · إيصال ' + (res.receipt_no || ''));
      } else if (dialog.kind === 'invoice') {
        const r = dialog.row;
        const period = form.querySelector('#gv-period').value.trim();
        const due = form.querySelector('#gv-due').value || todayISO();
        const payNow = form.querySelector('#gv-paynow').checked;
        const inv = await call('/api/finance/invoices', { method: 'POST', body: JSON.stringify({
          student_id: r.id, group_id: data.group.id, period_label: period, due_date: due,
          items: [{ kind: 'subscription', label: period, amount }],
        }) });
        if (payNow) {
          await call('/api/finance/payments', { method: 'POST', body: JSON.stringify({ invoice_id: inv.id, amount, method, note }) });
          say('فاتورة ' + inv.number + ' ودفعة ' + money(amount) + ' ج.م');
        } else {
          say('فاتورة ' + inv.number + ' اتصدرت');
        }
      } else if (dialog.kind === 'bulk') {
        const picks = [...form.querySelectorAll('.gv-bulk-pick')].filter((c) => c.checked).map((c) => c.value);
        const payNow = form.querySelector('#gv-paynow').checked;
        let made = 0;
        for (const sid of picks) {
          const amtEl = form.querySelector('.gv-bulk-amount[data-for="' + sid + '"]');
          const amt = Number((amtEl || {}).value || 0);
          if (!(amt > 0)) continue;
          const row = data.students.find((x) => x.id === sid) || {};
          const period = defaultPeriod(row);
          const inv = await call('/api/finance/invoices', { method: 'POST', body: JSON.stringify({
            student_id: sid, group_id: data.group.id, period_label: period, due_date: todayISO(),
            items: [{ kind: 'subscription', label: period, amount: amt }],
          }) });
          made += 1;
          if (payNow) {
            await call('/api/finance/payments', { method: 'POST', body: JSON.stringify({ invoice_id: inv.id, amount: amt, method }) });
          }
        }
        say('اتعملت ' + made + ' فاتورة' + (payNow ? ' واتسجل دفعها' : ''));
      }
      await refresh();
    } catch (e) {
      say(uiError(e, 'تعذر تنفيذ العملية'), true);
      busy = false;
      return;
    }
    busy = false;
  }

  async function open(id) {
    host().innerHTML = '<div class="gv-sheet"><div class="gv-head"><div class="gv-title"><h2>بفتح المجموعة…</h2></div></div></div>';
    try {
      data = await call('/api/group-overview/' + encodeURIComponent(id));
      filter = 'all';
      dialog = null;
      render();
    } catch (e) {
      host().innerHTML = '<div class="gv-sheet"><div class="gv-head"><button type="button" class="gv-close" data-gv-close aria-label="إغلاق">✕</button>' +
        '<div class="gv-title"><h2>تعذر فتح المجموعة</h2><div class="small muted">' + esc(uiError(e)) + '</div></div></div></div>';
    }
  }

  document.addEventListener('click', function (e) {
    const el = e.target;
    if (!el || !el.closest) return;
    const openBtn = el.closest('[data-group-view]');
    if (openBtn) { e.preventDefault(); open(openBtn.dataset.groupView); return; }
    const tab = el.closest('[data-gv-filter]');
    if (tab) { filter = tab.dataset.gvFilter; render(); return; }
    const act = el.closest('[data-gv-act]');
    if (act) {
      e.preventDefault();
      if (act.dataset.gvAct === 'profile') { openProfile(act.dataset.gvStudent); return; }
      if (act.dataset.gvAct === 'follow') { openFollow(act.dataset.gvStudent); return; }
      if (act.dataset.gvAct === 'bulk') {
        dialog = { kind: 'bulk', ids: data.students.filter((r) => r.state === 'none').map((r) => r.id) };
        render();
      } else {
        const row = data.students.find((r) => r.id === act.dataset.gvStudent);
        if (row) { dialog = { kind: act.dataset.gvAct, row }; render(); }
      }
      return;
    }
    if (el.closest('[data-gv-dialog-close]') || el.classList.contains('gv-modal-back')) { dialog = null; render(); return; }
    if (el.closest('[data-gv-close]')) { e.preventDefault(); close(); return; }
    if (el.classList && el.classList.contains('gv-sheet')) close();
  }, true);

  document.addEventListener('submit', function (e) {
    if (e.target && e.target.id === 'gv-form') { e.preventDefault(); submit(e.target); }
  }, true);

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'gv-paynow') {
      const wrap = document.getElementById('gv-method-wrap');
      if (wrap) wrap.style.display = e.target.checked ? '' : 'none';
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (dialog) { dialog = null; render(); return; }
    close();
  });

  /* the button sits first in the actions column of every group row */
  const _groupsPage = groupsPage;
  groupsPage = async function () {
    const html = await _groupsPage();
    setTimeout(function () {
      document.querySelectorAll('[data-edit-group]').forEach(function (btn) {
        const cell = btn.parentNode;
        if (!cell || cell.querySelector('[data-group-view]')) return;
        const b = document.createElement('button');
        b.className = 'link-btn';
        b.dataset.groupView = btn.dataset.editGroup;
        b.textContent = 'تفاصيل';
        cell.insertBefore(b, cell.firstChild);
      });
    }, 0);
    return html;
  };
})();
