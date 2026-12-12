/* Make-up and one-to-one sessions: what is owed, and what is booked with a time. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const typeLabel = (t) => (t === 'one_to_one' ? 'فردية' : 'تعويض');

  async function makeupsPage() {
    const d = await call('/api/makeups');
    const students = (d.students || []).map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' — ' + esc(s.code) + '</option>').join('');
    const groups = (d.groups || []).map((g) => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join('');
    const owedRows = (d.owed || []).map((r) => [
      '<div class="row-person">' + esc(r.student_name) + '<div class="small muted" dir="ltr">' + esc(r.student_code) + '</div></div>',
      esc(r.group_name), String(r.absences), esc(r.last_absent),
      '<button class="link-btn" data-book-owed="' + esc(r.student_id) + '|' + esc(r.group_id) + '|' + esc(r.absence_date) + '">احجز تعويض</button>',
    ]);
    const bookedRows = (d.booked || []).map((m) => [
      esc(m.student_name) + '<div class="small muted" dir="ltr">' + esc(m.student_code) + '</div>',
      esc(m.group_name),
      typeLabel(m.type),
      esc(m.date) + ' · ' + esc(window.t12(m.time)) + ' (' + m.duration_min + ' د)',
      m.status === 'done' ? '<span class="badge badge-green">اتعملت</span>' : (m.past ? '<span class="badge badge-amber">فاتت</span>' : '<span class="badge badge-blue">محجوزة</span>'),
      '<div class="actions">' + (m.status !== 'done' ? '<button class="link-btn" data-makeup-status="' + esc(m.id) + '|done">تم</button>' : '') +
        '<button class="link-btn danger-link" data-makeup-status="' + esc(m.id) + '|cancelled">إلغاء</button></div>',
    ]);
    const form = '<form id="makeup-form"><div class="form-grid">' +
      '<div class="field"><label>الطالب *</label><select name="student_id" required><option value="">اختر الطالب</option>' + students + '</select></div>' +
      '<div class="field"><label>المجموعة *</label><select name="group_id" required><option value="">اختر المجموعة</option>' + groups + '</select></div>' +
      '<div class="field"><label>نوع الحصة</label><select name="type"><option value="makeup">تعويض غياب</option><option value="one_to_one">حصة فردية</option></select></div>' +
      '<div class="field"><label>المدة (دقيقة)</label><input name="duration_min" type="number" min="15" max="240" value="60"></div>' +
      '<div class="field"><label>التاريخ *</label><input name="date" type="date" required value="' + esc(d.date) + '"></div>' +
      '<div class="field"><label>الوقت *</label><input name="time" type="time" required value="16:00"><span class="small muted time-hint">' + esc(window.t12('16:00')) + '</span></div>' +
      '<div class="field span-2"><label>ملاحظة</label><input name="note" placeholder="مثال: تعويض غياب السبت"></div>' +
      '<input type="hidden" name="absence_date">' +
      '</div><div class="form-actions"><button class="btn btn-primary">حجز الحصة</button></div></form>';
    return pageHead('حصص التعويض والفردية', 'الغياب اللي لسه محتاج تعويض، والحصص المحجوزة بمواعيدها.') +
      panel('محتاجين تعويض (' + (d.owed || []).length + ')', table(['الطالب', 'المجموعة', 'غيابات', 'آخر غياب', ''], owedRows, 'مفيش غياب محتاج تعويض.', 't-owed')) +
      panel('الحصص المحجوزة (' + (d.booked || []).length + ')', table(['الطالب', 'المجموعة', 'النوع', 'الموعد', 'الحالة', 'إجراءات'], bookedRows, 'مفيش حصص محجوزة لسه.', 't-booked')) +
      panel('حجز حصة جديدة', form);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target || e.target.id !== 'makeup-form') return;
    e.preventDefault();
    const f = e.target;
    const body = {
      student_id: f.student_id.value, group_id: f.group_id.value, type: f.type.value,
      duration_min: Number(f.duration_min.value || 60), date: f.date.value, time: f.time.value,
      note: f.note.value, absence_date: f.absence_date.value || null,
    };
    try {
      await call('/api/makeups', { method: 'POST', body: JSON.stringify(body) });
      toast('تم حجز الحصة');
      await renderPage();
    } catch (err) { toast(err.message || 'مش عارف أحجز الحصة', true); }
  });

  document.addEventListener('click', async function (e) {
    const owed = e.target.closest && e.target.closest('[data-book-owed]');
    if (owed) {
      const [sid, gid, absence] = owed.getAttribute('data-book-owed').split('|');
      const f = document.getElementById('makeup-form');
      if (f) {
        f.student_id.value = sid; f.group_id.value = gid; f.absence_date.value = absence || '';
        f.type.value = 'makeup';
        f.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast('اتظبطت خانة الحجز — اختار التاريخ والوقت');
      }
      return;
    }
    const st = e.target.closest && e.target.closest('[data-makeup-status]');
    if (st) {
      const [id, status] = st.getAttribute('data-makeup-status').split('|');
      try {
        await call('/api/makeups/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ status }) });
        toast(status === 'done' ? 'تم تسجيل الحصة' : 'اتلغى الحجز');
        await renderPage();
      } catch (err) { toast(err.message || 'مش عارف أعدّل الحجز', true); }
    }
  });

  window.makeupsPage = makeupsPage;
})();
