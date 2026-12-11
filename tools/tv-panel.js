/* The centre's TV screen: a link the owner can open on the screen in the centre. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function paint() {
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.tv-panel')) return;
    if (!state.user || state.user.role !== 'owner') return;
    const box = document.createElement('div');
    box.innerHTML = '<div class="panel tv-panel"><div class="panel-head"><div><h2>شاشة التلفزيون</h2>' +
      '<p class="small muted">افتح اللينك على شاشة السنتر: أوائل الطلبة وغياب النهاردة، وبيتحدث لوحده كل دقيقة.</p></div></div>' +
      '<div class="form-actions" style="margin-top:0"><button class="btn btn-secondary" data-action="make-tv">هات لينك الشاشة</button></div>' +
      '<p class="small" id="tv-link-out" style="margin:12px 0 0;word-break:break-all"></p></div>';
    host.appendChild(box.firstElementChild);
  }

  document.addEventListener('click', async function (e) {
    const b = e.target.closest && e.target.closest('[data-action="make-tv"]');
    if (!b) return;
    try {
      const r = await call('/api/tv-link', { method: 'POST' });
      const out = document.getElementById('tv-link-out');
      if (out) out.innerHTML = 'لينك الشاشة: <a href="' + esc(r.url) + '" target="_blank" rel="noopener" dir="ltr">' + esc(r.url) + '</a>';
      try { await navigator.clipboard.writeText(r.url); toast('اللينك اتنسخ'); } catch (err) { toast('اللينك جاهز تحت'); }
    } catch (err) { toast(err.message || 'مش عارف أجيب اللينك', true); }
  });

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();
