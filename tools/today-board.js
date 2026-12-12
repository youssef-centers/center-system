/* The secretary's board: who was absent today, who owes money, and which
   make-up sessions are still owed. Sits under today's sessions on the home screen.
   Every absence carries a «متابعة» follow-up that lands in the student's call log. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
  const MAX = 6;

  function who(r, sub) {
    return '<div style="min-width:0"><strong>' + esc(r.name) + '</strong>' +
      '<div class="small muted" dir="ltr">' + esc(r.code || '') + (sub ? ' · ' + esc(sub) : '') + '</div></div>';
  }

  function when(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const sameDay = d.toDateString() === new Date().toDateString();
    const t = window.t12 ? window.t12(iso) : '';
    return sameDay ? t : ((window.fmtDate ? window.fmtDate(iso) : '') + ' ' + t).trim();
  }

  function waNumber(phone) {
    const digits = String(phone || '').replace(/[^0-9]/g, '');
    return digits.indexOf('0') === 0 ? '20' + digits.slice(1) : digits;
  }

  // The follow-up state of one row: no number, already followed up, or the button.
  function followCell(r, about, groupName) {
    if (!r.guardian_phone) {
      return '<span class="small muted follow-nophone" style="white-space:nowrap">مفيش رقم ولي أمر</span>';
    }
    const f = r.follow_up;
    if (f) {
      const text = String(f.text || f.outcome || '').replace(/\s+/g, ' ').trim();
      const short = text.length > 60 ? text.slice(0, 60) + '…' : text;
      return '<span class="badge badge-green" style="white-space:nowrap">اتتابع</span>' +
        '<span class="small muted follow-done" title="' + esc(text) + '">' + esc(short) +
        (f.at ? ' · ' + esc(when(f.at)) : '') + '</span>';
    }
    return '<button type="button" class="btn btn-secondary btn-sm follow-btn" data-follow-id="' + esc(r.student_id) +
      '" data-follow-name="' + esc(r.name) + '" data-follow-phone="' + esc(r.guardian_phone) +
      '" data-follow-guardian="' + esc(r.guardian_name || '') + '" data-follow-group="' + esc(groupName || '') +
      '" data-follow-about="' + esc(about || '') + '">متابعة</button>';
  }

  function col(title, tone, count, rows, empty) {
    const shown = rows.slice(0, MAX).map((r) => '<div class="tb-row">' + r + '</div>').join('');
    const more = rows.length > MAX ? '<p class="small muted" style="margin:8px 0 0">و' + (rows.length - MAX) + ' كمان</p>' : '';
    return '<div style="flex:1 1 240px;min-width:0">' +
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span class="badge ' + tone + '">' + count + '</span><strong style="font-size:13px">' + title + '</strong></div>' +
      (shown || '<p class="small muted" style="margin:0">' + empty + '</p>') + more + '</div>';
  }

  function render(d) {
    const c = d.counts || {};
    const absRows = (d.absences || []).map((r) => who(r, r.group_name) + followCell(r, d.date, r.group_name));
    const dueRows = (d.dues || []).map((r) => who(r, r.invoices + ' فاتورة') + '<strong style="white-space:nowrap">' + money(r.balance) + '</strong>');
    const mkRows = (d.makeups || []).map((r) => who(r, r.group_name) + followCell(r, r.last_absent, r.group_name));
    const streakRows = (d.streaks || []).map((r) => who(r, r.group_name) + followCell(r, r.last_absent, r.group_name));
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

  async function paint(force) {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main) return;
    if (!force && main.querySelector('.tb-panel')) return;
    let data;
    try { data = await call('/api/today-board'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host) return;
    let box = host.querySelector('.tb-panel');
    if (box) { box.innerHTML = render(data); return; }
    box = document.createElement('div');
    box.className = 'tb-panel';
    box.innerHTML = render(data);
    const anchor = host.querySelector('.ren-panel');
    if (anchor) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else host.appendChild(box);
  }

  // One flow: the call, then the outcome, saved as a call entry on the student.
  function followUpModal(btn) {
    const d = btn.dataset;
    const name = d.followName || '';
    const phone = d.followPhone || '';
    const guardian = d.followGuardian || 'ولي الأمر';
    const group = d.followGroup || '';
    const about = d.followAbout || '';
    const wa = 'https://wa.me/' + waNumber(phone) + '?text=' +
      encodeURIComponent('السلام عليكم ' + guardian + '، بنطمن على ' + name +
        (group ? ' في ' + group : '') + '. عايزين نعرف لو في حاجة ونسجل السبب.');
    const body =
      '<div class="notice">' + esc(name) + (group ? ' — ' + esc(group) : '') +
      '<br>اتغاب عن حصة ' + (window.fmtDate ? esc(window.fmtDate(about)) : esc(about)) + '</div>' +
      '<div class="follow-contact">' +
      '<a class="btn btn-primary" href="tel:' + esc(phone) + '" dir="ltr">' + esc(phone) + '</a>' +
      '<a class="btn btn-secondary" href="' + esc(wa) + '" target="_blank" rel="noopener">واتساب</a>' +
      '<span class="small muted">' + esc(guardian) + '</span>' +
      '</div>' +
      '<form id="followup-form"><input type="hidden" name="about" value="' + esc(about) + '">' +
      '<div class="field"><label>نتيجة المتابعة *</label>' +
      '<textarea name="text" required rows="3" placeholder="اتصلت، ولي الأمر قال إنه كان تعبان وهيتعوض"></textarea></div>' +
      '<p class="small muted" style="margin:6px 0 0">بتتسجل في ملف الطالب تحت «ملاحظات وسجل مكالمات».</p></form>';
    window.modal('متابعة غياب', body,
      '<button class="btn btn-ghost" data-action="close-modal">إلغاء</button>' +
      '<button class="btn btn-primary" data-followup-save>حفظ المتابعة</button>');
  }

  let pendingStudentId = '';
  async function saveFollowUp() {
    const form = document.getElementById('followup-form');
    if (!form) return;
    const text = String(form.text.value || '').trim();
    if (!text) { window.toast('اكتب نتيجة المتابعة الأول.', true); return; }
    const saveBtn = document.querySelector('[data-followup-save]');
    if (saveBtn) saveBtn.disabled = true;
    try {
      await call('/api/students/' + encodeURIComponent(pendingStudentId) + '/notes', {
        method: 'POST',
        body: JSON.stringify({ kind: 'call', text: text, about: form.about.value || '' }),
      });
      window.closeModal();
      window.toast('اتسجلت المتابعة في ملف الطالب');
      await paint(true);
    } catch (e) {
      window.toast((e && e.message) || 'تعذر حفظ المتابعة.', true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-follow-id]');
    if (open) { pendingStudentId = open.dataset.followId; followUpModal(open); return; }
    if (e.target.closest('[data-followup-save]')) saveFollowUp();
  });

  const _dashboard = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboard();
    setTimeout(paint, 0);
    return html;
  };
})();
