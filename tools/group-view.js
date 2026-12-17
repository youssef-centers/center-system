/* One group, opened from the groups table: who is in it, and where each student
   stands on money. The state is read from the student's invoice, never typed by
   hand: مدفوع، دفع جزء من المبلغ (with what is left)، لم يدفع، أو مفيش فاتورة. */
(function () {
  const call = (p) => window.DEMO.api(p);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t12 = window.t12 || ((v) => String(v || ''));
  const money = (n) => Number(n || 0).toLocaleString('en-US');

  let data = null;
  let filter = 'all';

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
    document.documentElement.classList.remove('gv-open');
  }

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
    return 'مفيش فاتورة على المجموعة دي' + (row.cycle !== 'monthly' && row.remaining_sessions != null ? '' : '');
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
      '</li>';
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
          '<div class="gv-tabs">' + tabHtml + '</div>' +
          (shown.length ? '<ul class="gv-list">' + shown.map(studentRow).join('') + '</ul>'
            : '<div class="empty">مفيش طلاب في الحالة دي.</div>') +
        '</div>' +
      '</div>';
    document.documentElement.classList.add('gv-open');
  }

  async function open(id) {
    host().innerHTML = '<div class="gv-sheet"><div class="gv-head"><div class="gv-title"><h2>بفتح المجموعة…</h2></div></div></div>';
    try {
      data = await call('/api/group-overview/' + encodeURIComponent(id));
      filter = 'all';
      render();
    } catch (e) {
      host().innerHTML = '<div class="gv-sheet"><div class="gv-head"><button type="button" class="gv-close" data-gv-close aria-label="إغلاق">✕</button>' +
        '<div class="gv-title"><h2>تعذر فتح المجموعة</h2><div class="small muted">' + esc(e.message || '') + '</div></div></div></div>';
    }
  }

  document.addEventListener('click', function (e) {
    const el = e.target;
    if (!el || !el.closest) return;
    const openBtn = el.closest('[data-group-view]');
    if (openBtn) { e.preventDefault(); open(openBtn.dataset.groupView); return; }
    const tab = el.closest('[data-gv-filter]');
    if (tab) { filter = tab.dataset.gvFilter; render(); return; }
    if (el.closest('[data-gv-close]')) { e.preventDefault(); close(); return; }
    if (el.classList && el.classList.contains('gv-sheet')) close();
  }, true);

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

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
