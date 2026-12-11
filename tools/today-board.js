/* The secretary's board: who was absent today, who owes money, and which
   make-up sessions are still owed. Sits under today's sessions on the home screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
  const MAX = 6;

  function who(r, sub) {
    return '<div style="min-width:0"><strong>' + esc(r.name) + '</strong>' +
      '<div class="small muted" dir="ltr">' + esc(r.code || '') + (sub ? ' · ' + esc(sub) : '') + '</div></div>';
  }

  function col(title, tone, count, rows, empty) {
    const shown = rows.slice(0, MAX).map((r) => '<div class="ren-row" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)">' + r + '</div>').join('');
    const more = rows.length > MAX ? '<p class="small muted" style="margin:8px 0 0">و' + (rows.length - MAX) + ' كمان</p>' : '';
    return '<div style="flex:1 1 240px;min-width:0">' +
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span class="badge ' + tone + '">' + count + '</span><strong style="font-size:13px">' + title + '</strong></div>' +
      (shown || '<p class="small muted" style="margin:0">' + empty + '</p>') + more + '</div>';
  }

  function render(d) {
    const c = d.counts || {};
    const absRows = (d.absences || []).map((r) => who(r, r.group_name));
    const dueRows = (d.dues || []).map((r) => who(r, r.invoices + ' فاتورة') + '<strong style="white-space:nowrap">' + money(r.balance) + '</strong>');
    const mkRows = (d.makeups || []).map((r) => who(r, r.group_name) + '<span class="small muted" style="white-space:nowrap">' + r.absences + ' غياب</span>');
    const streakRows = (d.streaks || []).map((r) => who(r, r.group_name) + '<span class="badge badge-red" style="white-space:nowrap">' + r.streak + ' غياب ورا بعض</span>');
    const quiet = !c.absences && !c.dues && !c.makeups && !c.streaks;
    return '<div class="panel ren-panel"><div class="ses-head"><div><h3>لوحة النهاردة</h3>' +
      '<p class="small muted">' + (quiet ? 'مفيش حاجة محتاجة تدخّل منك النهاردة' :
        'غياب ' + (c.absences || 0) + ' · متأخرات ' + (c.dues || 0) + ' طالب بـ ' + money(c.dues_total) + ' · تعويض مستحق ' + (c.makeups || 0) + (c.streaks ? ' · ' + c.streaks + ' غياب متكرر' : '')) + '</p></div>' +
      (quiet ? '<div class="ses-done">كله تمام</div>' : '<div class="ses-alert"><span class="ses-dot"></span>محتاج متابعة</div>') + '</div>' +
      '<div style="display:flex;gap:22px;flex-wrap:wrap">' +
      col('غياب النهاردة', 'badge-red', c.absences || 0, absRows, 'مفيش غياب متسجل النهاردة') +
      col('متأخرات', 'badge-amber', c.dues || 0, dueRows, 'مفيش متأخرات') +
      col('حصص تعويض مستحقة', 'badge-blue', c.makeups || 0, mkRows, 'مفيش تعويضات مستحقة') +
      col('غياب متكرر', 'badge-red', c.streaks || 0, streakRows, 'مفيش حد غايب 3 مرات ورا بعض') +
      '</div></div>';
  }

  async function paint() {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.tb-panel')) return;
    let data;
    try { data = await call('/api/today-board'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.tb-panel')) return;
    const box = document.createElement('div');
    box.className = 'tb-panel';
    box.innerHTML = render(data);
    const anchor = host.querySelector('.ren-panel');
    if (anchor) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else host.appendChild(box);
  }

  const _dashboard = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboard();
    setTimeout(paint, 0);
    return html;
  };
})();
