/* This month against last month: collection, expenses, net, attendance, new students. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

  function value(r, v) {
    if (v == null) return '—';
    if (r.money) return money(v) + ' ج.م';
    return r.unit === '%' ? v + '%' : String(v);
  }

  function delta(r) {
    if (r.pct == null) return '<span class="cmp-delta cmp-flat">—</span>';
    if (r.pct === 0) return '<span class="cmp-delta cmp-flat">زي الشهر اللي فات</span>';
    const up = r.pct > 0;
    const good = r.key === 'expenses' || r.key === 'absences' ? !up : up;
    const arrow = up ? '▲' : '▼';
    return '<span class="cmp-delta ' + (good ? 'cmp-good' : 'cmp-bad') + '">' + arrow + ' ' + Math.abs(r.pct) + '%</span>';
  }

  function render(d) {
    const rows = (d.rows || []).map(function (r) {
      return '<div class="cmp-row">' +
        '<span class="cmp-label">' + esc(r.label) + '</span>' +
        '<span class="cmp-now">' + esc(value(r, r.now)) + '</span>' +
        '<span class="cmp-before small muted">' + esc(value(r, r.before)) + '</span>' +
        delta(r) +
        '</div>';
    }).join('');
    return '<div class="panel cmp-panel"><div class="ses-head">' +
      '<div><h3>الشهر ده مقابل اللي فات</h3>' +
      '<p class="small muted">' + esc(d.this_month.label) + ' مقابل ' + esc(d.last_month.label) + ' · الشهر لسه ماشي</p></div>' +
      '</div>' +
      '<div class="cmp-head small muted"><span>البند</span><span>' + esc(d.this_month.label) + '</span><span>' + esc(d.last_month.label) + '</span><span>التغيير</span></div>' +
      rows + '</div>';
  }

  async function paint() {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.cmp-panel')) return;
    let data;
    try { data = await call('/api/compare'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.cmp-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    const anchor = host.querySelector('.ren-panel') || host.querySelector('.ses-panel');
    if (anchor) anchor.parentNode.insertBefore(box.firstElementChild, anchor.nextSibling);
    else {
      const first = host.querySelector('.grid.stats-grid');
      if (first) first.parentNode.insertBefore(box.firstElementChild, first);
      else host.appendChild(box.firstElementChild);
    }
  }

  const _dashboard = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboard();
    // Let today's sessions and the renewals panel place themselves first, so the
    // order on the page is always the same: sessions, renewals, then this.
    setTimeout(paint, 400);
    return html;
  };
})();
