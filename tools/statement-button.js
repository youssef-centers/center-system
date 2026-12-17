/* "كشف حساب" button on the student file: opens the parent statement page. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});

  document.addEventListener('click', async function (e) {
    const btn = e.target.closest('[data-statement-open]');
    if (!btn) return;
    e.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const r = await call('/api/report-link', { method: 'POST', body: JSON.stringify({ student_id: btn.dataset.statementOpen }) });
      const url = r.statementUrl || (r.url || '').replace('/r/', '/s/');
      if (!url) throw new Error('تعذر إنشاء رابط الكشف.');
      window.open(url, '_blank', 'noopener');
      if (typeof toast === 'function') toast('كشف الحساب اتفتح في تاب جديد. تقدر تطبعه أو تحفظه PDF.');
    } catch (err) {
      if (typeof toast === 'function') toast(uiError(err), true);
    } finally {
      btn.disabled = false;
    }
  });

  const _profile = studentProfilePage;
  studentProfilePage = async function () {
    const html = await _profile();
    setTimeout(function () {
      if (state.page !== 'student' || !state.studentId) return;
      const head = document.querySelector('.head-actions');
      if (!head || head.querySelector('[data-statement-open]')) return;
      const b = document.createElement('button');
      b.className = 'btn btn-secondary';
      b.dataset.statementOpen = state.studentId;
      b.textContent = 'كشف حساب';
      head.appendChild(b);
    }, 0);
    return html;
  };
})();
