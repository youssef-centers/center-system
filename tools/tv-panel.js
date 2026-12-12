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
      '<p class="small muted">افتح اللينك على شاشة السنتر: أوائل الطلبة وعدد غياب النهاردة (من غير أسماء)، وبيتحدث لوحده كل دقيقة. اللينك ده بيتفتح لأي حد معاه، فتقدر تلغيه وتطلع واحد جديد في أي وقت.</p></div></div>' +
      '<div class="form-actions" style="margin-top:0"><button class="btn btn-secondary" data-action="make-tv">هات لينك الشاشة</button>' +
      '<button class="btn btn-ghost" data-action="revoke-tv">إلغاء اللينك وإصدار جديد</button></div>' +
      '<p class="small" id="tv-link-out" style="margin:12px 0 0;word-break:break-all"></p></div>';
    host.appendChild(box.firstElementChild);
  }

  async function show(url, note) {
    const out = document.getElementById('tv-link-out');
    if (out) out.innerHTML = 'لينك الشاشة: <a href="' + esc(url) + '" target="_blank" rel="noopener" dir="ltr">' + esc(url) + '</a>' +
      (note ? '<div class="small muted" style="margin-top:6px">' + esc(note) + '</div>' : '');
    try { await navigator.clipboard.writeText(url); toast('اللينك اتنسخ'); } catch (err) { toast('اللينك جاهز تحت'); }
  }

  document.addEventListener('click', async function (e) {
    const mk = e.target.closest && e.target.closest('[data-action="make-tv"]');
    if (mk) {
      try { await show((await call('/api/tv-link', { method: 'POST' })).url, ''); }
      catch (err) { toast(err.message || 'مش عارف أجيب اللينك', true); }
      return;
    }
    const rv = e.target.closest && e.target.closest('[data-action="revoke-tv"]');
    if (rv) {
      if (!window.confirm('اللينك القديم هيقف عن الشغل على طول. نكمل؟')) return;
      try { await show((await call('/api/tv-link/revoke', { method: 'POST' })).url, 'اللينك القديم بقى ملغي — ده لينك جديد.'); }
      catch (err) { toast(err.message || 'مش عارف ألغي اللينك', true); }
    }
  });

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();
