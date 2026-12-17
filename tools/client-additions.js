/* Server-mode additions: report card links, Excel import/export, WhatsApp outbox screen.
   Loaded after the app script; wraps the page renderers and adds its own handlers. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---- expired subscription: one clear screen instead of broken pages ---- */
  function planBlocked(message) {
    const app = document.getElementById('app');
    if (!app || document.getElementById('plan-blocked')) return;
    app.innerHTML = '<div class="login-shell"><section class="login-panel"><div class="login-card" id="plan-blocked">' +
      brandMark('margin-bottom:18px') +
      '<h2>الاشتراك محتاج تجديد</h2>' +
      '<p style="line-height:1.9">' + esc(message) + '</p>' +
      '<button class="btn btn-primary" style="width:100%;margin-top:14px" data-action="plan-refresh">تحديث بعد التجديد</button>' +
      '</div></section></div>';
  }

  const rawApi = window.DEMO.api;
  window.DEMO.api = async function (path, opts) {
    try {
      return await rawApi(path, opts);
    } catch (err) {
      if (err && err.status === 402) planBlocked(uiError(err));
      throw err;
    }
  };

  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-action="plan-refresh"]')) {
      e.preventDefault();
      window.location.reload();
    }
  });

  function card(title, body, hint) {
    return '<div class="panel"><h2>' + title + '</h2>' + body + (hint ? '<p class="small muted" style="margin-top:10px">' + hint + '</p>' : '') + '</div>';
  }

  function importInput(kind, label, primary) {
    return '<label class="btn ' + (primary ? 'btn-primary' : 'btn-secondary') + '" for="xl-import-' + kind + '">' + label + '</label>' +
      '<input type="file" id="xl-import-' + kind + '" class="visually-hidden" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-import-kind="' + kind + '">';
  }

  function excelPanel(cfg) {
    const buttons = cfg.exports.map((x) => '<a class="btn btn-secondary" href="' + x.href + '">' + x.label + '</a>').join('') +
      cfg.imports.map((x) => importInput(x.kind, x.label, false)).join('');
    return card(cfg.title, '<div class="settings-actions" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' + buttons + '</div>', cfg.hint);
  }

  /* ---- page wrappers ---- */
  const _studentsPage = studentsPage;
  studentsPage = async function () {
    const html = await _studentsPage();
    if (!isManager()) return html;
    return html + excelPanel({
      title: 'Excel',
      exports: [{ label: 'تصدير الطلاب', href: '/api/export/students' }],
      imports: [{ kind: 'students', label: 'استيراد طلاب من ملف' }],
      hint: 'أعمدة الاستيراد: اسم الطالب، ولي الأمر، واتساب ولي الأمر، الصف الدراسي، المجموعة، ملاحظات. الطالب الموجود بنفس الاسم والرقم بيتخطى.',
    });
  };

  const _financePage = financePage;
  financePage = async function () {
    const html = await _financePage();
    if (!isManager()) return html;
    return html + excelPanel({
      title: 'Excel',
      exports: [
        { label: 'تصدير الفواتير', href: '/api/export/invoices' },
        { label: 'تصدير المدفوعات', href: '/api/export/payments' },
      ],
      imports: [
        { kind: 'invoices', label: 'استيراد فواتير' },
        { kind: 'payments', label: 'استيراد مدفوعات' },
      ],
      hint: 'الفواتير: الطالب (أو الكود)، المجموعة، الفترة، المبلغ، تاريخ الاستحقاق. المدفوعات: الطالب، المبلغ، طريقة الدفع، الفترة أو رقم الفاتورة.',
    });
  };

  const _attendancePage = attendancePage;
  attendancePage = async function () {
    const html = await _attendancePage();
    if (!isManager() && !(state.user && state.user.role === 'teacher')) return html;
    const gid = state.attendanceGroup || '';
    const month = String(state.attendanceDate || '').slice(0, 7);
    return html + excelPanel({
      title: 'Excel',
      exports: [{ label: 'تصدير حضور الشهر', href: '/api/export/attendance?group_id=' + encodeURIComponent(gid) + '&month=' + encodeURIComponent(month) }],
      imports: isManager() ? [{ kind: 'attendance', label: 'استيراد حضور' }] : [],
      hint: 'الاستيراد: صف لكل طالب — المجموعة، التاريخ، الطالب (أو الكود)، الحالة (حاضر / غائب / متأخر / غياب بعذر).',
    });
  };

  const _studentProfilePage = studentProfilePage;
  studentProfilePage = async function () {
    const html = await _studentProfilePage();
    const id = state.studentId;
    if (!id || !isManager()) return html;
    const buttons = '<button class="btn btn-secondary" data-report-card="' + id + '">كارت التقرير / لينك ولي الأمر</button>' +
      '<button class="btn btn-ghost" data-report-revoke="' + id + '">إلغاء اللينك</button>';
    if (html.indexOf('<div class="head-actions">') >= 0) {
      return html.replace('<div class="head-actions">', '<div class="head-actions">' + buttons);
    }
    return html;
  };

  /* ---- report card link ---- */
  document.addEventListener('click', async function (e) {
    const mk = e.target.closest('[data-report-card]');
    if (mk) {
      e.preventDefault();
      const id = mk.dataset.reportCard;
      const win = window.open('', '_blank');
      try {
        const r = await call('/api/report-link', { method: 'POST', body: JSON.stringify({ student_id: id }) });
        if (win) win.location = r.url; else window.location = r.url;
        toast('اللينك جاهز — ابعته لولي الأمر.');
      } catch (err) {
        if (win) win.close();
        toast(uiError(err), true);
      }
      return;
    }
    const rv = e.target.closest('[data-report-revoke]');
    if (rv) {
      e.preventDefault();
      if (!demoConfirm('إلغاء لينك كارت التقرير؟ اللينك القديم هيقف عن الشغل.')) return;
      try {
        await call('/api/report-link/revoke', { method: 'POST', body: JSON.stringify({ student_id: rv.dataset.reportRevoke }) });
        toast('تم إلغاء اللينك.');
      } catch (err) { toast(uiError(err), true); }
    }
  });

  /* ---- excel import ---- */
  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let out = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(out);
  }

  document.addEventListener('change', async function (e) {
    const input = e.target.closest('[data-import-kind]');
    if (!input || !input.files || !input.files[0]) return;
    const file = input.files[0];
    const kind = input.dataset.importKind;
    input.value = '';
    if (file.size > 6 * 1024 * 1024) { toast('الملف كبير جدًا (الحد ٦ ميجا).', true); return; }
    toast('جاري قراءة الملف...');
    try {
      const b64 = toBase64(await file.arrayBuffer());
      const r = await call('/api/import/' + kind, { method: 'POST', body: JSON.stringify({ filename: file.name, data_base64: b64 }) });
      const errs = (r.errors || []).length
        ? '<div class="notice" style="margin-top:10px"><strong>ملاحظات (' + r.errors.length + '):</strong><ul style="margin:6px 18px 0;padding:0;font-size:12.5px">' +
          r.errors.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>'
        : '';
      modal('نتيجة الاستيراد',
        '<div class="profile-grid">' +
        '<div class="info-line"><span>صفوف في الملف</span><strong>' + Number(r.total || 0).toLocaleString('en-US') + '</strong></div>' +
        '<div class="info-line"><span>تم تسجيلها</span><strong>' + Number(r.created || 0).toLocaleString('en-US') + '</strong></div>' +
        '<div class="info-line"><span>متخطية (موجودة)</span><strong>' + Number(r.skipped || 0).toLocaleString('en-US') + '</strong></div>' +
        '</div>' + errs,
        '<button class="btn btn-primary" data-action="close-modal">تمام</button>');
      await renderPage();
    } catch (err) {
      toast(uiError(err), true);
    }
  });

  /* ---- whatsapp outbox (dry until credentials are entered) ---- */
  function waPanel() {
    return '<div id="wa-panel"><div class="panel"><h2>واتساب تلقائي</h2>' +
      '<p class="small muted">لما تتحط بيانات واتساب الرسمية (Meta) وتتشغّل، البرنامج يبعت تلقائيًا: إشعار غياب، فاتورة مستحقة، وإيصال دفع. من غير البيانات دي كل الرسائل بتتسجل هنا في السجل بس ومبتتبعتش.</p>' +
      '<form id="wa-form" class="form-grid">' +
      '<div class="field span-2"><label class="check-row"><input type="checkbox" name="wa_enabled" id="wa-enabled"> تشغيل الإرسال الفعلي</label></div>' +
      '<div class="field"><label>Phone number ID</label><input name="wa_phone_id" dir="ltr" placeholder="من WhatsApp Manager"></div>' +
      '<div class="field"><label>WhatsApp Business Account ID</label><input name="wa_waba_id" dir="ltr" placeholder="اختياري"></div>' +
      '<div class="field span-2"><label>Access token (دائم)</label><input name="wa_token" type="password" dir="ltr" placeholder="سيبه فاضي لو مش عايز تغيّره"><p class="small muted" id="wa-token-state" style="margin:4px 0 0"></p></div>' +
      '<div class="field"><label>اسم قالب الغياب</label><input name="wa_tpl_absence" dir="ltr" value="absence_notice"></div>' +
      '<div class="field"><label>اسم قالب الفاتورة</label><input name="wa_tpl_invoice_due" dir="ltr" value="invoice_due"></div>' +
      '<div class="field"><label>اسم قالب الإيصال</label><input name="wa_tpl_receipt" dir="ltr" value="payment_receipt"></div>' +
      '<div class="field"><label>لغة القوالب</label><input name="wa_lang" dir="ltr" value="ar"></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">حفظ إعدادات واتساب</button></div>' +
      '</form>' +
      '<div class="divider"></div>' +
      '<div class="inline-form"><div class="field"><label>رقم للتجربة</label><input id="wa-test-phone" dir="ltr" placeholder="01xxxxxxxxx"></div>' +
      '<button class="btn btn-secondary" type="button" data-action="wa-test">إرسال رسالة تجريبية</button></div>' +
      '<div id="wa-templates" style="margin-top:12px"></div>' +
      '</div>' +
      '<div class="panel"><h2>سجل الرسائل</h2><div id="wa-log"><p class="small muted">جاري التحميل...</p></div></div></div>';
  }

  const WA_STATUS = { pending: 'في الانتظار', dry: 'مسجلة (وضع تجريبي)', sent: 'اتبعتت', failed: 'فشلت' };
  const WA_KIND = { absence: 'غياب', invoice_due: 'فاتورة مستحقة', receipt: 'إيصال دفع' };

  async function loadWa() {
    const host = document.getElementById('wa-log');
    if (!host) return;
    let data;
    try { data = await call('/api/wa/log'); } catch (err) { host.innerHTML = '<p class="small muted">' + esc(uiError(err)) + '</p>'; return; }
    const s = window.DEMO.getSettings() || {};
    const set = (name, v) => { const el = document.querySelector('#wa-form [name="' + name + '"]'); if (el && v != null && v !== '') el.value = v; };
    set('wa_phone_id', s.wa_phone_id); set('wa_waba_id', s.wa_waba_id); set('wa_lang', s.wa_lang || 'ar');
    set('wa_tpl_absence', s.wa_tpl_absence || 'absence_notice');
    set('wa_tpl_invoice_due', s.wa_tpl_invoice_due || 'invoice_due');
    set('wa_tpl_receipt', s.wa_tpl_receipt || 'payment_receipt');
    const en = document.getElementById('wa-enabled');
    if (en) en.checked = !!s.wa_enabled;
    const stateEl = document.getElementById('wa-token-state');
    if (stateEl) stateEl.textContent = s.wa_token_set ? 'فيه توكن محفوظ. لو كتبت واحد جديد هيحل محل القديم.' : 'مفيش توكن محفوظ لسه.';

    const c = data.counts || {};
    const status = data.ready
      ? '<span class="badge badge-green">الإرسال شغال</span>'
      : (data.enabled ? '<span class="badge badge-amber">متشغّل بس ناقص بيانات</span>' : '<span class="badge badge-gray">وضع تجريبي — مش بيبعت</span>');
    const rows = (data.rows || []).map((r) => [
      '<strong>' + esc(WA_KIND[r.kind] || r.kind) + '</strong>',
      esc(r.student_name || '—'),
      '<span dir="ltr">' + esc(r.to_phone) + '</span>',
      '<span class="small">' + esc(String(r.body || '').slice(0, 70)) + '</span>',
      r.status === 'sent' ? badge('اتبعتت', 'green') : r.status === 'failed' ? badge('فشلت', 'red') : r.status === 'dry' ? badge('تجريبي', 'gray') : badge('في الانتظار', 'amber'),
      '<span class="small muted">' + esc(fmtTime(r.created_at)) + (r.last_error ? ' · ' + esc(r.last_error) : '') + '</span>',
    ]);
    host.innerHTML = '<div class="inline-form" style="margin-bottom:10px;align-items:center">' + status +
      '<span class="small muted">في الانتظار: ' + Number(c.pending || 0) + ' · مسجلة تجريبي: ' + Number(c.dry || 0) + ' · اتبعتت: ' + Number(c.sent || 0) + ' · فشلت: ' + Number(c.failed || 0) + '</span></div>' +
      table(['النوع', 'الطالب', 'الرقم', 'النص', 'الحالة', 'الوقت'], rows, 'مفيش رسائل مسجلة بعد.');

    const tpl = document.getElementById('wa-templates');
    if (tpl && data.templates) {
      tpl.innerHTML = '<h3 style="font-size:13px;margin:0 0 8px">القوالب اللي لازم تتوافق عليها في Meta (نوع utility)</h3>' +
        data.templates.map((t) =>
          '<div class="notice" style="margin-bottom:8px"><strong>' + esc(t.title) + '</strong> · <span dir="ltr">' + esc(t.template) + '</span>' +
          '<div class="small" style="margin-top:4px;direction:rtl">' + esc(t.body) + '</div>' +
          '<div class="small muted">المتغيرات بالترتيب: ' + t.params.map(esc).join('، ') + '</div></div>').join('');
    }
  }

  /* ---- look and feel: font, text size, hidden screens, numbering prefixes ---- */
  const HIDEABLE = [['inventory', 'المخزون والجرد'], ['expenses', 'المصروفات'], ['wallet', 'محافظ المعلمين'],
    ['messages', 'رسائل واتساب'], ['audit', 'سجل المراقبة'], ['reports', 'التقارير']];

  function opt(value, label, current) {
    return '<option value="' + value + '"' + (String(current) === String(value) ? ' selected' : '') + '>' + label + '</option>';
  }

  function lookPanel() {
    const s = window.DEMO.getSettings() || {};
    const hidden = Array.isArray(s.hidden_sections) ? s.hidden_sections : [];
    const font = s.font_family || 'plex';
    const scale = String(s.font_scale || '1');
    return '<div class="panel"><h2>الشكل والعرض</h2>' +
      '<p class="small muted">الخط وحجم الكتابة، وإخفاء الشاشات اللي مش بتستخدمها من القائمة، وشكل أكواد الطلاب وأرقام الفواتير.</p>' +
      '<form id="look-form" class="form-grid">' +
      '<div class="field"><label>الخط</label><select name="font_family">' +
        opt('plex', 'خط عربي حديث (الافتراضي)', font) + opt('system', 'خط الجهاز', font) + opt('serif', 'خط نسخي رسمي', font) + '</select></div>' +
      '<div class="field"><label>حجم الكتابة</label><select name="font_scale">' +
        opt('0.9', 'صغير', scale) + opt('1', 'عادي', scale) + opt('1.1', 'كبير', scale) + '</select></div>' +
      '<div class="field span-2"><label>شاشات مخفية من القائمة</label><div class="check-grid">' +
        HIDEABLE.map(function (x) {
          return '<label class="check-row"><input type="checkbox" name="hide_' + x[0] + '"' + (hidden.indexOf(x[0]) >= 0 ? ' checked' : '') +
            '><span class="check-body"><strong>' + x[1] + '</strong></span></label>';
        }).join('') +
      '</div><p class="small muted">الإخفاء من القائمة بس — البيانات والصلاحيات زي ما هي.</p></div>' +
      '<div class="field"><label>بادئة كود الطالب</label><input name="code_prefix" dir="ltr" maxlength="6" value="' + esc(s.code_prefix || 'S') + '"></div>' +
      '<div class="field"><label>بادئة رقم الفاتورة</label><input name="invoice_prefix" dir="ltr" maxlength="8" value="' + esc(s.invoice_prefix || 'INV-') + '"></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">حفظ الشكل</button>' +
      '<span class="small muted" style="align-self:center">البادئة بتأثر على الأكواد الجديدة بس.</span></div>' +
      '</form></div>';
  }

  function applyPrefs() {
    const s = window.DEMO.getSettings() || {};
    const root = document.documentElement;
    root.setAttribute('data-font', s.font_family || 'plex');
    root.setAttribute('data-scale', String(s.font_scale || '1'));
    const hidden = Array.isArray(s.hidden_sections) ? s.hidden_sections : [];
    document.querySelectorAll('.nav-btn[data-page]').forEach(function (b) {
      b.style.display = hidden.indexOf(b.dataset.page) >= 0 ? 'none' : '';
    });
  }

  document.addEventListener('submit', async function (e) {
    const form = e.target;
    if (!form || form.id !== 'look-form') return;
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(form);
    const hidden = HIDEABLE.map(function (x) { return x[0]; }).filter(function (id) { return !!fd.get('hide_' + id); });
    try {
      await window.DEMO.saveSettings({
        font_family: String(fd.get('font_family') || 'plex'),
        font_scale: String(fd.get('font_scale') || '1'),
        hidden_sections: hidden,
        code_prefix: String(fd.get('code_prefix') || 'S').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 6) || 'S',
        invoice_prefix: String(fd.get('invoice_prefix') || 'INV-').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8) || 'INV-',
      });
      applyPrefs();
      toast('تم حفظ الشكل.');
      await renderPage();
    } catch (err) { toast(uiError(err), true); }
  }, true);

  const _settingsPage = settingsPage;
  settingsPage = async function () {
    const html = await _settingsPage();
    if (!state.user || state.user.role !== 'owner') return html;
    return html + lookPanel() + waPanel();
  };

  const _renderPage = renderPage;
  renderPage = async function () {
    await _renderPage();
    try { applyPrefs(); } catch (e) {}
    try { if (state.page === 'settings' && state.user && state.user.role === 'owner') await loadWa(); } catch (e) {}
  };

  document.addEventListener('submit', async function (e) {
    const form = e.target;
    if (!form || form.id !== 'wa-form') return;
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(form);
    const patch = {
      wa_enabled: !!document.getElementById('wa-enabled').checked,
      wa_phone_id: String(fd.get('wa_phone_id') || '').trim(),
      wa_waba_id: String(fd.get('wa_waba_id') || '').trim(),
      wa_token: String(fd.get('wa_token') || '').trim(),
      wa_lang: String(fd.get('wa_lang') || 'ar').trim() || 'ar',
      wa_tpl_absence: String(fd.get('wa_tpl_absence') || '').trim(),
      wa_tpl_invoice_due: String(fd.get('wa_tpl_invoice_due') || '').trim(),
      wa_tpl_receipt: String(fd.get('wa_tpl_receipt') || '').trim(),
    };
    try {
      await window.DEMO.saveSettings(patch);
      form.querySelector('[name="wa_token"]').value = '';
      toast('تم حفظ إعدادات واتساب.');
      await loadWa();
    } catch (err) { toast(uiError(err), true); }
  }, true);

  document.addEventListener('click', async function (e) {
    const t = e.target.closest('[data-action="wa-test"]');
    if (!t) return;
    e.preventDefault();
    const phone = (document.getElementById('wa-test-phone') || {}).value || '';
    try {
      const r = await call('/api/wa/test', { method: 'POST', body: JSON.stringify({ phone: phone }) });
      toast('اتسجلت رسالة تجريبية للرقم ' + r.phone + '. شوف السجل تحت.');
      await loadWa();
    } catch (err) { toast(uiError(err), true); }
  });

  /* ---- typing a package of sessions fills the fee with sessions x session price ---- */
  document.addEventListener('input', function (e) {
    const inp = e.target.closest ? e.target.closest('.en-sessions') : null;
    if (!inp) return;
    const gid = inp.getAttribute('data-group');
    const rate = Number(inp.getAttribute('data-rate') || 0);
    const n = Number(inp.value || 0);
    const feeField = document.querySelector('.en-fee[data-group="' + gid + '"]');
    if (feeField && rate > 0 && n > 0) feeField.value = String(rate * n);
  });
})();
