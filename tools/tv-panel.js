/* The centre's TV screens: two links the owner can open on the screen in the centre. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SCREENS = [
    { kind: 'attendance', title: 'شاشة الحضور', what: 'نسبة الحضور النهاردة وعدد الغياب — من غير أسماء.' },
    { kind: 'top', title: 'شاشة الأوائل', what: 'أسماء الأوائل وترتيبهم ونسبتهم — من غير غياب ولا فلوس ولا أرقام أولياء أمور.' },
  ];

  function boxHtml(s) {
    return '<div class="tv-link-box"><h3>' + esc(s.title) + '</h3><p class="small muted">' + esc(s.what) + '</p>' +
      '<div class="form-actions" style="margin-top:0">' +
      '<button class="btn btn-secondary" data-action="make-tv" data-kind="' + s.kind + '">هات لينك الشاشة</button>' +
      '<button class="btn btn-ghost" data-action="revoke-tv" data-kind="' + s.kind + '">إلغاء اللينك وإصدار جديد</button>' +
      '</div><p class="small tv-out" id="tv-out-' + s.kind + '" style="margin:12px 0 0;word-break:break-all"></p></div>';
  }

  async function paint() {
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.tv-panel')) return;
    if (!state.user || state.user.role !== 'owner') return;
    const box = document.createElement('div');
    box.innerHTML = '<div class="panel tv-panel"><div class="panel-head"><div><h2>شاشة التلفزيون</h2>' +
      '<p class="small muted">افتح اللينك على شاشة السنتر، وبيتحدث لوحده كل دقيقة. كل لينك بيتفتح لأي حد معاه، فتقدر تلغيه وتطلع واحد جديد في أي وقت — وكل شاشة ليها لينكها لوحده.</p></div></div>' +
      '<div class="tv-links">' + SCREENS.map(boxHtml).join('') + '</div></div>';
    host.appendChild(box.firstElementChild);
  }

  async function show(kind, url, note) {
    const out = document.getElementById('tv-out-' + kind);
    if (out) out.innerHTML = 'لينك الشاشة: <a href="' + esc(url) + '" target="_blank" rel="noopener" dir="ltr">' + esc(url) + '</a>' +
      (note ? '<div class="small muted" style="margin-top:6px">' + esc(note) + '</div>' : '');
    try { await navigator.clipboard.writeText(url); toast('اللينك اتنسخ'); } catch (err) { toast('اللينك جاهز تحت'); }
  }

  document.addEventListener('click', async function (e) {
    const mk = e.target.closest && e.target.closest('[data-action="make-tv"]');
    if (mk) {
      const kind = mk.dataset.kind === 'top' ? 'top' : 'attendance';
      try { await show(kind, (await call('/api/tv-link', { method: 'POST', body: JSON.stringify({ kind: kind }) })).url, ''); }
      catch (err) { toast(err.message || 'مش عارف أجيب اللينك', true); }
      return;
    }
    const rv = e.target.closest && e.target.closest('[data-action="revoke-tv"]');
    if (rv) {
      const kind = rv.dataset.kind === 'top' ? 'top' : 'attendance';
      if (!window.confirm('اللينك القديم بتاع الشاشة دي هيقف عن الشغل على طول. نكمل؟')) return;
      try {
        const r = await call('/api/tv-link/revoke', { method: 'POST', body: JSON.stringify({ kind: kind }) });
        await show(kind, r.url, 'اللينك القديم بقى ملغي — ده لينك جديد.');
      } catch (err) { toast(err.message || 'مش عارف ألغي اللينك', true); }
    }
  });

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();
