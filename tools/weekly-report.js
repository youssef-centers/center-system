/* The owner's week, on the reports screen: who keeps missing, who is behind on
   money, and whose session block ran out. Read-only, built from records that
   already exist. */
(function () {
  const call = (p) => window.DEMO.api(p);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('en-US');
  const dayShort = (iso) => {
    const d = new Date(String(iso || '').slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return String(iso || '');
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  };
  const plural = (n, one, two, many) => (n === 1 ? one : n === 2 ? two : many);

  function list(items, empty, line) {
    if (!items.length) return '<li class="wr-empty">' + esc(empty) + '</li>';
    return items.map((r) => '<li><div class="wr-who"><strong>' + esc(r.name) + '</strong>' +
      '<span class="small muted">' + esc(r.group || '') + (r.code ? ' · ' + esc(r.code) : '') + '</span></div>' +
      '<div class="wr-fact">' + line(r) + '</div></li>').join('');
  }

  async function panelHtml() {
    const d = await call('/api/weekly-report');
    const t = d.totals;
    return '<div class="panel-head"><h2>تقرير الأسبوع</h2><span class="small muted">من ' + esc(dayShort(d.from)) + ' إلى ' + esc(dayShort(d.to)) + '</span></div>' +
      '<div class="wr-grid">' +
        '<div class="wr-col"><h3>غابوا أكتر من مرة <b>' + t.absentees + '</b></h3><ul class="wr-list">' +
          list(d.absentees, 'مفيش حد غاب أكتر من مرة الأسبوع ده', (r) =>
            '<b class="wr-bad">' + (r.count === 1 ? 'غياب واحد' : r.count === 2 ? 'غيابين' : r.count + ' غيابات') + '</b>' +
            '<span class="small muted">آخرها ' + esc(dayShort(r.dates[r.dates.length - 1])) + '</span>') +
        '</ul></div>' +
        '<div class="wr-col"><h3>متأخرين في الدفع <b>' + t.late_payers + '</b></h3><ul class="wr-list">' +
          list(d.late_payers, 'مفيش متأخرات', (r) =>
            '<b>' + money(r.amount) + ' ج.م</b><span class="small muted">متأخر ' + r.days_late + ' يوم</span>') +
        '</ul>' +
        (t.late_amount ? '<div class="wr-total">إجمالي المتأخرات <b>' + money(t.late_amount) + ' ج.م</b></div>' : '') +
        '</div>' +
        '<div class="wr-col"><h3>اشتراكهم خلص <b>' + t.exhausted + '</b></h3><ul class="wr-list">' +
          list(d.exhausted, 'مفيش اشتراكات خلصت', (r) =>
            '<b>' + r.used + ' من ' + r.bought + '</b><span class="small muted">محتاج تجديد</span>') +
        '</ul></div>' +
      '</div>';
  }

  const _reportsPage = reportsPage;
  reportsPage = async function () {
    const html = await _reportsPage();
    setTimeout(async function () {
      try {
        const st = (function () { try { return state; } catch (e) { return null; } })();
        if (!st || !st.user || (st.user.role !== 'owner' && st.user.role !== 'secretary')) return;
        const host = document.getElementById('app');
        if (!host || document.getElementById('wr-panel')) return;
        const head = host.querySelector('.page-head');
        const wrap = document.createElement('section');
        wrap.id = 'wr-panel';
        wrap.className = 'panel';
        wrap.innerHTML = '<div class="panel-head"><h2>تقرير الأسبوع</h2></div><div class="loading">بيتجهز…</div>';
        if (head && head.parentNode) head.parentNode.insertBefore(wrap, head.nextSibling);
        else host.insertBefore(wrap, host.firstChild);
        wrap.innerHTML = await panelHtml();
      } catch (e) { /* the report is extra; never break the reports screen */ }
    }, 0);
    return html;
  };
})();
