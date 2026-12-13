/* Today's sessions on the home screen: which ones have attendance recorded and
   which are still waiting, so a missing register is visible at a glance. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE = {
    closed: { label: 'تم التسجيل', cls: 'ses-closed', note: 'الغياب والحضور متسجلين' },
    partial: { label: 'تسجيل ناقص', cls: 'ses-partial', note: 'اتسجل جزء من الطلاب' },
    open: { label: 'لسه ما اتسجلش', cls: 'ses-open', note: 'مفيش غياب ولا حضور' },
    empty: { label: 'مفيش طلاب', cls: 'ses-empty', note: 'المجموعة فاضية' },
  };

  function minutes(t) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  function clockNow() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }

  function rowState(s) {
    const start = minutes(s.starts_at);
    const end = minutes(s.ends_at);
    const now = clockNow();
    if (s.state !== 'closed' && start != null && end != null) {
      if (now >= start && now <= end) return { extra: 'بتشتغل دلوقتي', cls: 'ses-live' };
      if (now > end) return { extra: 'وقتها فات', cls: 'ses-late' };
      if (now >= start - 60 && now < start) return { extra: 'بعد شوية', cls: 'ses-soon' };
    }
    return { extra: '', cls: '' };
  }

  function count(n, one, two, few) {
    if (n === 1) return one;
    if (n === 2) return two;
    return n + ' ' + few;
  }

  function render(data) {
    const list = data.sessions || [];
    const openCount = Number(data.open || 0);
    const head = '<div class="ses-head">' +
      '<div><h3>حصص النهاردة · ' + esc(data.day || '') + '</h3>' +
      '<p class="small muted">' + (list.length ? (count(list.length, 'حصة واحدة', 'حصتين', 'حصص') + ' في الجدول · ' + count(Number(data.closed || 0), 'واحدة متسجلة', 'اتنين متسجلين', 'متسجلة')) : 'مفيش حصص في جدول النهاردة') + '</p></div>' +
      (openCount
        ? '<div class="ses-alert"><span class="ses-dot"></span>فاضل <strong>' + openCount + '</strong> ' + (openCount === 1 ? 'حصة' : openCount === 2 ? 'حصتين' : 'حصص') + ' من غير تسجيل</div>'
        : '<div class="ses-done">كل حصص النهاردة متسجلة</div>') +
      '</div>';

    const rows = list.map(function (s) {
      const st = STATE[s.state] || STATE.open;
      const live = rowState(s);
      const pct = s.students ? Math.round((s.recorded / s.students) * 100) : 0;
      return '<button type="button" class="ses-row ' + live.cls + '" data-session-group="' + esc(s.id) + '" data-session-date="' + esc(s.date || '') + '">' +
        '<span class="ses-code"><strong dir="ltr">' + esc(s.code) + '</strong><span class="small muted">حصة ' + esc(s.number) + '</span></span>' +
        '<span class="ses-main"><strong>' + esc(s.name) + '</strong><span class="small muted">' + esc(s.teacher || 'بدون معلم') + '</span></span>' +
        '<span class="ses-time"><span><bdi>' + esc(window.t12(s.starts_at)) + '</bdi> - <bdi>' + esc(window.t12(s.ends_at)) + '</bdi></span>' +
          '<span class="small muted">' + (s.duration ? s.duration + ' دقيقة' : '') + '</span></span>' +
        '<span class="ses-state">' +
          '<span class="ses-chip ' + st.cls + '">' + esc(st.label) + '</span>' +
          (live.extra ? '<span class="ses-when">' + esc(live.extra) + '</span>' : '<span class="ses-when muted">' + esc(st.note) + '</span>') +
        '</span>' +
        '<span class="ses-bar"><span style="width:' + pct + '%"></span></span>' +
        '<span class="ses-go">' + (s.state === 'closed' ? 'مراجعة' : 'سجّل') + '</span>' +
        '</button>';
    }).join('');

    return '<div class="panel ses-panel">' + head + (list.length ? '<div class="ses-list">' + rows + '</div>' : '') + '</div>';
  }

  async function paint() {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.ses-panel')) return;
    let data;
    try { data = await call('/api/today-sessions'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.ses-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    const first = host.querySelector('.grid.stats-grid');
    const el = box.firstElementChild;
    if (first) first.parentNode.insertBefore(el, first);
    else host.appendChild(el);
  }

  document.addEventListener('click', function (e) {
    const row = e.target.closest('[data-session-group]');
    if (!row) return;
    e.preventDefault();
    state.attendanceGroup = row.dataset.sessionGroup;
    if (row.dataset.sessionDate) state.attendanceDate = row.dataset.sessionDate;
    navigate('attendance');
  });

  const _dashboardPage = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboardPage();
    setTimeout(paint, 0);
    return html;
  };
})();
