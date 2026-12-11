/* Notes and a call log on the student's file: what was said, and what was agreed next. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (iso) => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

  async function paint() {
    if (state.page !== 'student' || !state.studentId) return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.sn-panel')) return;
    let d;
    try { d = await call('/api/students/' + encodeURIComponent(state.studentId) + '/notes'); } catch (e) { return; }
    if (state.page !== 'student') return;
    const rows = (d.notes || []).map((n) => [
      n.kind === 'call' ? '<span class="badge badge-blue">مكالمة</span>' : '<span class="badge badge-gray">ملاحظة</span>',
      esc(when(n.at)),
      esc(n.text) + (n.outcome ? '<div class="small muted">النتيجة: ' + esc(n.outcome) + '</div>' : '') +
        (n.next_follow_up ? '<div class="small muted">متابعة: ' + esc(n.next_follow_up) + '</div>' : ''),
      esc(n.by || ''),
      '<button class="link-btn danger-link" data-del-note="' + esc(n.id) + '">حذف</button>',
    ]);
    const last = d.last_call ? 'آخر مكالمة: ' + esc(when(d.last_call.at)) + ' — ' + esc(d.last_call.text) : 'مفيش مكالمات مسجلة';
    const form = '<form id="note-form"><div class="form-grid">' +
      '<div class="field"><label>النوع</label><select name="kind"><option value="note">ملاحظة</option><option value="call">مكالمة مع ولي الأمر</option></select></div>' +
      '<div class="field"><label>متابعة في تاريخ</label><input name="next_follow_up" type="date"></div>' +
      '<div class="field span-2"><label>اللي اتقال *</label><textarea name="text" required placeholder="مثال: ولي الأمر طلب تأجيل الدفعة لأول الشهر"></textarea></div>' +
      '<div class="field span-2"><label>نتيجة المكالمة (لو مكالمة)</label><input name="outcome" placeholder="مثال: وافق يدفع السبت"></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary">حفظ</button></div></form>';
    const box = document.createElement('div');
    box.innerHTML = '<div class="panel sn-panel"><div class="panel-head"><div><h2>ملاحظات وسجل مكالمات</h2>' +
      '<p class="small muted">' + (d.counts || {}).notes + ' ملاحظة · ' + (d.counts || {}).calls + ' مكالمة · ' + last + '</p></div></div>' +
      table(['النوع', 'التاريخ', 'التفاصيل', 'بواسطة', ''], rows, 'مفيش ملاحظات لسه على الطالب ده.', 't-notes') + form + '</div>';
    host.appendChild(box.firstElementChild);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target || e.target.id !== 'note-form') return;
    e.preventDefault();
    const f = e.target;
    try {
      await call('/api/students/' + encodeURIComponent(state.studentId) + '/notes', { method: 'POST',
        body: JSON.stringify({ kind: f.kind.value, text: f.text.value, outcome: f.outcome.value, next_follow_up: f.next_follow_up.value }) });
      toast('اتحفظت');
      await renderPage();
    } catch (err) { toast(err.message || 'مش عارف أحفظ', true); }
  });

  document.addEventListener('click', async function (e) {
    const del = e.target.closest && e.target.closest('[data-del-note]');
    if (!del) return;
    try {
      await call('/api/students/' + encodeURIComponent(state.studentId) + '/notes?id=' + encodeURIComponent(del.getAttribute('data-del-note')), { method: 'DELETE' });
      toast('اتمسحت');
      await renderPage();
    } catch (err) { toast(err.message || 'مش عارف أمسح', true); }
  });

  const _profile = studentProfilePage;
  studentProfilePage = async function () {
    const html = await _profile();
    setTimeout(paint, 0);
    return html;
  };
})();
