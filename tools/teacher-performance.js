/* How each teacher's groups are doing: attendance, marks average and collection.
   Sits at the bottom of the reports screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
  const pct = (v) => (v == null ? '—' : v + '%');

  function tone(v) {
    if (v == null) return 'badge-gray';
    return v >= 75 ? 'badge-green' : v >= 50 ? 'badge-amber' : 'badge-red';
  }

  function render(d) {
    const rows = (d.teachers || []).map((t) => '<tr>' +
      '<td><strong>' + esc(t.name) + '</strong>' + (t.subject ? '<div class="small muted">' + esc(t.subject) + '</div>' : '') + '</td>' +
      '<td>' + t.groups + '</td><td>' + t.students + '</td>' +
      '<td><span class="badge ' + tone(t.attendance_pct) + '">' + pct(t.attendance_pct) + '</span><div class="small muted">' + t.attendance_sessions + ' تسجيل</div></td>' +
      '<td><span class="badge ' + tone(t.marks_pct) + '">' + pct(t.marks_pct) + '</span><div class="small muted">' + t.marks_count + ' درجة</div></td>' +
      '<td><span class="badge ' + tone(t.collection_pct) + '">' + pct(t.collection_pct) + '</span><div class="small muted">' + money(t.paid) + ' من ' + money(t.billed) + '</div></td>' +
      '<td>' + (t.unpaid ? money(t.unpaid) : '—') + '</td>' +
      '</tr>').join('');
    return '<div class="panel tp-panel"><div class="panel-head"><div><h2>أداء المعلمين</h2>' +
      '<p class="small muted">آخر ' + esc(d.days) + ' يوم · نسبة الحضور، متوسط درجات مجموعاته، ونسبة التحصيل</p></div></div>' +
      (rows ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>المعلم</th><th>المجموعات</th><th>الطلاب</th><th>الحضور</th><th>متوسط الدرجات</th><th>التحصيل</th><th>متبقي</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">مفيش معلمين عليهم بيانات لسه.</div>') + '</div>';
  }

  async function paint() {
    if (state.page !== 'reports') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.tp-panel')) return;
    let data;
    try { data = await call('/api/teachers/performance'); } catch (e) { return; }
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.tp-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    host.appendChild(box.firstElementChild);
  }

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();
