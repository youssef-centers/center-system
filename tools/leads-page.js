/* New-student follow-up: who called, who came for a trial, who still has not enrolled. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATUS = {
    new: { label: 'جديد', cls: 'lead-new' },
    contacted: { label: 'اتصلنا', cls: 'lead-contacted' },
    trial: { label: 'حضر تجريبي', cls: 'lead-trial' },
    enrolled: { label: 'سجّل', cls: 'lead-enrolled' },
    lost: { label: 'مش مهتم', cls: 'lead-lost' },
  };
  const SOURCE = { call: 'تليفون', walkin: 'جه السنتر', referral: 'ترشيح', whatsapp: 'واتساب', facebook: 'فيسبوك', other: 'أخرى' };
  let filter = 'waiting';

  function fmtDate(v) {
    if (!v) return '—';
    const p = String(v).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : String(v);
  }

  function rowHtml(l) {
    const st = STATUS[l.status] || STATUS.new;
    const due = l.overdue
      ? '<span class="lead-due lead-due-late">متأخر ' + esc(l.days_since_contact != null ? '' : '') + '</span>'
      : l.due_today
        ? '<span class="lead-due lead-due-today">المتابعة النهاردة</span>'
        : '';
    return '<tr data-lead="' + esc(l.id) + '">' +
      '<td><strong>' + esc(l.name) + '</strong>' + (l.note ? '<div class="small muted">' + esc(l.note) + '</div>' : '') + '</td>' +
      '<td dir="ltr" class="lead-phone">' + esc(l.phone) + '</td>' +
      '<td class="small">' + esc(SOURCE[l.source] || l.source || '—') + '</td>' +
      '<td><select class="lead-status ' + st.cls + '" data-lead-status="' + esc(l.id) + '">' +
        Object.keys(STATUS).map(function (k) {
          return '<option value="' + k + '"' + (k === l.status ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
        }).join('') + '</select></td>' +
      '<td class="small">' + fmtDate(l.last_contact) + (l.days_since_contact != null ? ' <span class="muted">(' + l.days_since_contact + ' يوم)</span>' : '') + '</td>' +
      '<td><input type="date" class="lead-next" data-lead-next="' + esc(l.id) + '" value="' + esc(l.next_follow_up || '') + '">' + due + '</td>' +
      '<td class="lead-actions">' +
        (l.status === 'enrolled' && l.student_code
          ? '<span class="badge badge-green">طالب ' + esc(l.student_code) + '</span>'
          : '<button type="button" class="btn btn-secondary btn-sm" data-lead-convert="' + esc(l.id) + '">سجّله طالب</button>') +
        '<button type="button" class="link-btn danger" data-lead-delete="' + esc(l.id) + '">حذف</button>' +
      '</td></tr>';
  }

  async function leadsPage() {
    const d = await call('/api/leads');
    const list = (d.leads || []).filter(function (l) {
      if (filter === 'waiting') return l.status !== 'enrolled' && l.status !== 'lost';
      if (filter === 'all') return true;
      return l.status === filter;
    });

    const chip = (key, label, n, tone) => '<button type="button" class="lead-chip' + (filter === key ? ' on' : '') + (tone ? ' ' + tone : '') + '" data-lead-filter="' + key + '">' + label + ' <strong>' + n + '</strong></button>';

    const head = '<div class="page-head"><div><h1>متابعة الطلاب الجدد</h1>' +
      '<p>مين اتصل، مين حضر حصة تجريبية، ومين لسه ما سجّلش. المتابعات المتأخرة بتبان الأول.</p></div>' +
      '<div class="head-actions"><button class="btn btn-primary" data-lead-toggle>+ طالب جديد</button></div></div>';

    const stats = '<div class="lead-stats">' +
      '<div class="lead-stat"><span>في المتابعة</span><strong>' + Number(d.waiting || 0) + '</strong></div>' +
      '<div class="lead-stat lead-stat-warn"><span>متابعة متأخرة</span><strong>' + Number(d.overdue || 0) + '</strong></div>' +
      '<div class="lead-stat"><span>متابعة النهاردة</span><strong>' + Number(d.due_today || 0) + '</strong></div>' +
      '<div class="lead-stat lead-stat-ok"><span>سجّلوا</span><strong>' + Number((d.counts || {}).enrolled || 0) + '</strong></div>' +
      '</div>';

    const form = '<form id="lead-form" class="lead-form" hidden><div class="form-grid">' +
      '<div class="field"><label>اسم الطالب *</label><input name="name" required placeholder="مثال: أحمد محمد"></div>' +
      '<div class="field"><label>تليفون ولي الأمر *</label><input name="phone" required inputmode="tel" placeholder="01xxxxxxxxx"></div>' +
      '<div class="field"><label>اسم ولي الأمر</label><input name="guardian_name" placeholder="اختياري"></div>' +
      '<div class="field"><label>جاي منين</label><select name="source">' +
        Object.keys(SOURCE).map(function (k) { return '<option value="' + k + '">' + SOURCE[k] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>متابعة في</label><input name="next_follow_up" type="date"></div>' +
      '<div class="field"><label>ملاحظة</label><input name="note" placeholder="مثال: عايز مجموعة السبت الصبح"></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary" type="submit">أضف للمتابعة</button>' +
      '<button class="btn btn-ghost" type="button" data-lead-toggle>إلغاء</button></div></form>';

    const chips = '<div class="lead-chips">' +
      chip('waiting', 'لسه في المتابعة', d.waiting || 0) +
      chip('new', 'جديد', (d.counts || {}).new || 0) +
      chip('contacted', 'اتصلنا', (d.counts || {}).contacted || 0) +
      chip('trial', 'حضر تجريبي', (d.counts || {}).trial || 0) +
      chip('enrolled', 'سجّل', (d.counts || {}).enrolled || 0) +
      chip('lost', 'مش مهتم', (d.counts || {}).lost || 0) +
      chip('all', 'الكل', (d.leads || []).length) +
      '</div>';

    const table = list.length
      ? '<div class="table-wrap"><table class="t-leads"><thead><tr><th>الطالب</th><th>التليفون</th><th>جاي منين</th><th>الحالة</th><th>آخر تواصل</th><th>متابعة في</th><th></th></tr></thead><tbody>' +
        list.map(rowHtml).join('') + '</tbody></table></div>'
      : '<div class="empty">' + (filter === 'waiting' ? 'مفيش طلبة جداد في المتابعة دلوقتي. أول ما تسجل واحد هيظهر هنا.' : 'مفيش حد في الحالة دي.') + '</div>';

    return head + stats + form + '<div class="panel">' + chips + table + '</div>';
  }

  async function refresh() {
    const main = document.getElementById('main');
    if (!main || state.page !== 'leads') return;
    main.innerHTML = await leadsPage();
  }

  function toastMsg(text, bad) {
    if (typeof toast === 'function') toast(text, bad);
    else if (typeof showToast === 'function') showToast(text, bad);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target.matches('#lead-form')) return;
    e.preventDefault();
    const f = e.target;
    const payload = {};
    new FormData(f).forEach(function (v, k) { payload[k] = String(v || ''); });
    try {
      const r = await call('/api/leads', { method: 'POST', body: JSON.stringify(payload) });
      toastMsg('اتضاف ' + r.lead.name + ' للمتابعة.');
      await refresh();
    } catch (err) { toastMsg(uiError(err), true); }
  });

  document.addEventListener('click', async function (e) {
    if (e.target.closest('[data-lead-toggle]')) {
      e.preventDefault();
      const f = document.getElementById('lead-form');
      if (f) { f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input[name=name]').focus(); }
      return;
    }
    const chipBtn = e.target.closest('[data-lead-filter]');
    if (chipBtn) {
      e.preventDefault();
      filter = chipBtn.dataset.leadFilter;
      await refresh();
      return;
    }
    const conv = e.target.closest('[data-lead-convert]');
    if (conv) {
      e.preventDefault();
      conv.disabled = true;
      try {
        const r = await call('/api/leads/' + encodeURIComponent(conv.dataset.leadConvert) + '/convert', { method: 'POST', body: '{}' });
        toastMsg('اتعمل ملف طالب لـ ' + r.student.name + ' بكود ' + r.student.code + '. كمّل بياناته من ملف الطالب.');
        await refresh();
      } catch (err) { conv.disabled = false; toastMsg(uiError(err), true); }
      return;
    }
    const del = e.target.closest('[data-lead-delete]');
    if (del) {
      e.preventDefault();
      if (!window.confirm('تحذف الطالب من قايمة المتابعة؟')) return;
      try {
        await call('/api/leads/' + encodeURIComponent(del.dataset.leadDelete), { method: 'DELETE' });
        await refresh();
      } catch (err) { toastMsg(uiError(err), true); }
    }
  });

  document.addEventListener('change', async function (e) {
    const sel = e.target.closest('[data-lead-status]');
    if (sel) {
      try {
        await call('/api/leads/' + encodeURIComponent(sel.dataset.leadStatus), { method: 'POST', body: JSON.stringify({ status: sel.value, touched: true }) });
        await refresh();
      } catch (err) { toastMsg(uiError(err), true); }
      return;
    }
    const next = e.target.closest('[data-lead-next]');
    if (next) {
      try {
        await call('/api/leads/' + encodeURIComponent(next.dataset.leadNext), { method: 'POST', body: JSON.stringify({ next_follow_up: next.value }) });
        await refresh();
      } catch (err) { toastMsg(uiError(err), true); }
    }
  });

  /* the page itself: a sidebar entry plus its own renderer */
  const _renderPage = renderPage;
  renderPage = async function () {
    if (state.page !== 'leads') return _renderPage();
    try {
      shell(await leadsPage());
    } catch (err) {
      shell('<div class="panel"><h2>تعذر تحميل الشاشة</h2><p class="muted">' + esc(uiError(err)) + '</p></div>');
    }
    ensureNav();
  };

  function ensureNav() {
    const list = document.querySelector('.nav-list');
    if (!list || list.querySelector('[data-page=leads]')) return;
    const anchor = list.querySelector('[data-page=groups]') || list.querySelector('[data-page=students]');
    if (!anchor) return;
    const b = document.createElement('button');
    b.className = 'nav-btn';
    b.dataset.page = 'leads';
    b.innerHTML = '<span class="nav-icon">' + anchor.querySelector('.nav-icon').innerHTML + '</span>متابعة الطلاب الجدد';
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
  }

  const _shell = shell;
  shell = function (html) {
    const out = _shell(html);
    ensureNav();
    return out;
  };
})();
