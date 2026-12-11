/* Subscriptions that run out within the next week, right on the home screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function rowHtml(r) {
    const when = r.next_date
      ? (r.days_left === 0 ? 'بينتهي النهاردة' : r.days_left === 1 ? 'بينتهي بكرة' : 'بينتهي بعد ' + r.days_left + ' يوم')
      : (r.remaining_sessions === 0
        ? 'خلصت — محتاج تجديد'
        : 'فاضل ' + r.remaining_sessions + (r.sessions_bought ? ' من ' + r.sessions_bought : '') + ' حصة');
    const tone = r.days_left === 0 || r.remaining_sessions === 0 ? 'ren-now' : 'ren-soon';
    return '<div class="ren-row">' +
      '<div class="ren-who"><strong>' + esc(r.name) + '</strong><span class="small muted" dir="ltr">' + esc(r.code) + '</span></div>' +
      '<div class="ren-group small muted">' + esc(r.group_name) + '</div>' +
      '<div class="ren-when ' + tone + '">' + esc(when) + '<span class="small muted">' + esc(r.cycle === 'monthly' ? 'شهري' : (r.sessions_bought ? 'باقة ' + r.sessions_bought + ' حصص' : 'كل 8 حصص')) + '</span></div>' +
      '<div class="ren-actions small muted" dir="ltr">' + esc(r.guardian_phone || '—') + '</div></div>';
  }

  function render(d) {
    const rows = (d.rows || []).map(rowHtml).join('');
    return '<div class="panel ren-panel"><div class="ses-head">' +
      '<div><h3>اشتراكات بتنتهي خلال ' + esc(d.days) + ' يوم</h3>' +
      '<p class="small muted">' + (d.count ? d.count + ' اشتراك محتاج متابعة من ' + d.watched + ' اشتراك نشط' : 'مفيش اشتراكات قربت تخلص') + '</p></div>' +
      (d.count ? '<div class="ses-alert"><span class="ses-dot"></span>ابعتلهم قبل ما يخلص</div>' : '<div class="ses-done">كله متجدد</div>') +
      '</div>' + (rows ? '<div class="ren-list">' + rows + '</div>' : '') + '</div>';
  }

  async function paint() {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.ren-panel')) return;
    let data;
    try { data = await call('/api/renewals'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.ren-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    const anchor = host.querySelector('.ses-panel');
    if (anchor && anchor.nextSibling) anchor.parentNode.insertBefore(box.firstElementChild, anchor.nextSibling);
    else if (anchor) anchor.parentNode.appendChild(box.firstElementChild);
    else {
      const first = host.querySelector('.grid.stats-grid');
      if (first) first.parentNode.insertBefore(box.firstElementChild, first);
      else host.appendChild(box.firstElementChild);
    }
  }

  const _dashboard = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboard();
    setTimeout(paint, 0);
    return html;
  };
})();
