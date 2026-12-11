/* Sibling discount: set it once, and the second child's invoice comes out discounted. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function paint() {
    if (state.page !== 'settings') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.sib-panel')) return;
    if (!state.user || state.user.role !== 'owner') return;
    let d;
    try { d = await call('/api/settings/siblings'); } catch (e) { return; }
    const box = document.createElement('div');
    box.innerHTML = '<div class="panel sib-panel"><div class="panel-head"><div><h2>خصم الأخوات</h2>' +
      '<p class="small muted">بيتطبق لوحده على أي طالب عنده أخ أو أخت مسجلين بنفس رقم ولي الأمر، وقت إصدار الفاتورة.</p></div></div>' +
      '<form id="sib-form" class="settings-row"><div class="field" style="flex:1 1 220px;margin:0"><label for="sib-input">نسبة الخصم (٪)</label>' +
      '<input id="sib-input" name="sibling_discount" type="number" min="0" max="100" step="0.5" value="' + esc(d.sibling_discount || 0) + '"></div>' +
      '<button class="btn btn-primary">حفظ</button></form>' +
      '<p class="small muted" style="margin:10px 0 0">صفر = مفيش خصم. الخصم بيتحسب على إجمالي الفاتورة قبل المتأخرات.</p></div>';
    host.appendChild(box.firstElementChild);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target || e.target.id !== 'sib-form') return;
    e.preventDefault();
    const v = e.target.sibling_discount.value;
    try {
      await call('/api/settings/siblings', { method: 'PUT', body: JSON.stringify({ sibling_discount: v }) });
      toast('اتحفظ خصم الأخوات');
    } catch (err) { toast(err.message || 'مش عارف أحفظ', true); }
  });

  const _settings = settingsPage;
  settingsPage = async function () {
    const html = await _settings();
    setTimeout(paint, 0);
    return html;
  };
})();
