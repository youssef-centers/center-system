/* Multiple-choice exams: write the questions once, then the score lands in the record by itself. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* one question per line:  نص السؤال | اختيار | اختيار | اختيار | رقم الاختيار الصح */
  function parseQuestions(text) {
    const out = [];
    String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length < 4) throw new Error('السطر ' + (i + 1) + ': لازم سؤال واختيارين على الأقل ورقم الاختيار الصح.');
      const answer = Number(parts[parts.length - 1]);
      const choices = parts.slice(1, parts.length - 1);
      if (!(answer >= 1 && answer <= choices.length)) throw new Error('السطر ' + (i + 1) + ': رقم الاختيار الصح لازم يكون بين 1 و' + choices.length + '.');
      out.push({ text: parts[0], choices, answer });
    });
    if (!out.length) throw new Error('اكتب سؤال واحد على الأقل.');
    return out;
  }

  async function paint() {
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.exm-panel')) return;
    let d;
    try { d = await call('/api/exams'); } catch (e) { return; }
    if (state.page !== 'reports') return;
    const groups = (d.groups || []).map((g) => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join('');
    const students = (d.students || []).map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' — ' + esc(s.code) + '</option>').join('');
    const exams = (d.exams || []).map((x) => '<option value="' + esc(x.id) + '">' + esc(x.title) + ' · ' + esc(x.group_name) + ' · ' + x.questions + ' سؤال</option>').join('');
    const rows = (d.exams || []).map((x) => [esc(x.title), esc(x.group_name), esc(x.month), String(x.questions),
      '<button class="link-btn" data-take-exam="' + esc(x.id) + '">صحّح طالب</button>']);
    const month = (state.reportMonth || new Date().toISOString().slice(0, 7));
    const html = '<div class="panel exm-panel"><div class="panel-head"><div><h2>امتحانات اختيار من متعدد</h2>' +
      '<p class="small muted">اكتب الأسئلة مرة واحدة، والدرجة بتنزل في سجل الدرجات لوحدها.</p></div></div>' +
      (rows.length ? '<div class="table-wrap" style="margin-bottom:14px">' + table(['الامتحان', 'المجموعة', 'الشهر', 'عدد الأسئلة', ''], rows, '', 't-exams') + '</div>' : '') +
      '<form id="exam-form"><div class="form-grid">' +
      '<div class="field"><label>المجموعة *</label><select name="group_id" required><option value="">اختر المجموعة</option>' + groups + '</select></div>' +
      '<div class="field"><label>اسم الامتحان *</label><input name="title" required placeholder="امتحان الوحدة الأولى"></div>' +
      '<div class="field"><label>الشهر *</label><input name="month" type="month" required value="' + esc(month) + '"></div>' +
      '<div class="field span-2"><label>الأسئلة * — سؤال في كل سطر: النص | اختيار | اختيار | اختيار | رقم الصح</label>' +
      '<textarea name="questions" required placeholder="عاصمة مصر؟ | القاهرة | الإسكندرية | أسوان | 1"></textarea></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary">حفظ الامتحان</button></div></form>' +
      '<div class="divider"></div><form id="exam-grade-form"><div class="form-grid">' +
      '<div class="field"><label>الامتحان</label><select name="exam_id" required>' + (exams || '<option value="">مفيش امتحانات لسه</option>') + '</select></div>' +
      '<div class="field"><label>الطالب</label><select name="student_id" required><option value="">اختر الطالب</option>' + students + '</select></div>' +
      '<div class="field span-2"><label>إجابات الطالب — رقم الاختيار في كل سطر، بالترتيب</label><textarea name="answers" required placeholder="1&#10;2&#10;3"></textarea></div>' +
      '</div><div class="form-actions"><button class="btn btn-secondary">صحّح وسجّل الدرجة</button></div></form></div>';
    const box = document.createElement('div');
    box.innerHTML = html;
    host.appendChild(box.firstElementChild);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target) return;
    if (e.target.id === 'exam-form') {
      e.preventDefault();
      const f = e.target;
      try {
        const questions = parseQuestions(f.questions.value);
        await call('/api/exams', { method: 'POST', body: JSON.stringify({ group_id: f.group_id.value, title: f.title.value, month: f.month.value, questions }) });
        toast('تم حفظ الامتحان');
        await renderPage();
      } catch (err) { toast(err.message || 'مش عارف أحفظ الامتحان', true); }
      return;
    }
    if (e.target.id === 'exam-grade-form') {
      e.preventDefault();
      const f = e.target;
      const answers = String(f.answers.value || '').split('\n').map((l) => l.trim()).filter(Boolean).map(Number);
      try {
        const r = await call('/api/exams/' + encodeURIComponent(f.exam_id.value) + '/submit', { method: 'POST', body: JSON.stringify({ student_id: f.student_id.value, answers }) });
        toast('الدرجة ' + r.correct + ' من ' + r.max + ' (' + r.percentage + '%) — اتسجلت في سجل الدرجات');
        f.answers.value = '';
      } catch (err) { toast(err.message || 'مش عارف أصحح', true); }
    }
  });

  document.addEventListener('click', function (e) {
    const t = e.target.closest && e.target.closest('[data-take-exam]');
    if (!t) return;
    const f = document.getElementById('exam-grade-form');
    if (!f) return;
    f.exam_id.value = t.getAttribute('data-take-exam');
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('اختار الطالب واكتب إجاباته');
  });

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();
