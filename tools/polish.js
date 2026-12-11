/* Polish: a consistent icon on every page head, panel, empty state and action,
   plus restrained motion. Icons are inline SVG from the app's own set — no
   network requests, no emoji, one stroke weight. */
(function () {
  const S = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  Object.assign(ICONS, {
    plus: S('<path d="M12 5.5v13M5.5 12h13"/>'),
    check: S('<path d="m4.5 12.5 5 5 10-10.5"/>'),
    download: S('<path d="M12 3.5v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4.5 20.5h15"/>'),
    upload: S('<path d="M12 20.5v-11"/><path d="m7.5 13.5 4.5-4.5 4.5 4.5"/><path d="M4.5 3.5h15"/>'),
    print: S('<path d="M7 8V3.5h10V8"/><rect x="3.5" y="8" width="17" height="8" rx="2.4"/><path d="M7 14h10v6.5H7z"/>'),
    teacher: S('<circle cx="12" cy="7.5" r="3.2"/><path d="M4.5 20.5c0-3.6 3.3-6.4 7.5-6.4s7.5 2.8 7.5 6.4"/><path d="M3 5.5 12 2l9 3.5"/>'),
    clock: S('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>'),
    edit: S('<path d="M4.5 19.5h4l10-10a2.1 2.1 0 0 0-3-3l-10 10v3Z"/><path d="m14 6.5 3 3"/>'),
    trash: S('<path d="M4.5 7h15"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l.8 12.5h9.4L17.5 7"/>'),
    mail: S('<rect x="3" y="5.5" width="18" height="13" rx="2.6"/><path d="m3.8 7 8.2 6 8.2-6"/>'),
    refresh: S('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.5 4v4.5H16"/>'),
    inbox: S('<path d="M3.5 13.5 6 5.5h12l2.5 8v4a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2v-4Z"/><path d="M3.5 13.5H9l1 2.5h4l1-2.5h5.5"/>'),
    cash: S('<path d="M3 7.5h18v9H3z"/><circle cx="12" cy="12" r="2.4"/><path d="M6 12h.01M18 12h.01"/>'),
    book: S('<path d="M4 5.5c2.5-1 5.5-1 8 0v13c-2.5-1-5.5-1-8 0v-13Z"/><path d="M12 5.5c2.5-1 5.5-1 8 0v13c-2.5-1-5.5-1-8 0"/>'),
    filter: S('<path d="M3.5 5.5h17l-6.5 7.5v6l-4-2v-4L3.5 5.5Z"/>'),
    user: S('<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c0-3.4 2.9-6.1 6.5-6.1s6.5 2.7 6.5 6.1"/>')
  });


/* The brand block always comes from the centre's own settings. Signed out there is
   no centre yet, so it shows the product mark instead of a made-up centre name. */
window.brandInitials = function () {
  const s = (window.DEMO && window.DEMO.getSettings && window.DEMO.getSettings()) || {};
  const name = String(s.center_name || (window.state && window.state.center && window.state.center.name) || '').trim();
  if (!name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:58%;height:58%"><path d="M3.5 20.5h17"/><path d="M5.5 20.5V9.5l6.5-4 6.5 4v11"/><path d="M9.5 20.5v-5h5v5"/></svg>';
  }
  const parts = name.split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((w) => w[0]).join('');
};

  const PAGE_ICON = {
    dashboard: 'dashboard', students: 'students', student: 'students', groups: 'groups',
    attendance: 'attendance', grades: 'reports', 'my-grades': 'trend', finance: 'finance',
    wallet: 'wallet', expenses: 'expenses', inventory: 'inventory', users: 'teacher',
    messages: 'messages', audit: 'audit', reports: 'reports', settings: 'settings', parent: 'parent'
  };

  const HEAD_KEYS = [
    ['المعلم', 'teacher'], ['طلاب', 'students'], ['الطلاب', 'students'], ['الطالب', 'students'],
    ['المجموعات', 'groups'], ['المجموعة', 'groups'], ['الحضور', 'attendance'], ['الدرجات', 'reports'],
    ['الفواتير', 'finance'], ['المتأخرات', 'finance'], ['التحصيل', 'finance'], ['المدفوعات', 'wallet'],
    ['الإيصالات', 'wallet'], ['محافظ', 'wallet'], ['المصروفات', 'expenses'], ['المخزون', 'inventory'],
    ['الجرد', 'inventory'], ['الأصناف', 'inventory'], ['المستخدمون', 'teacher'], ['الحسابات', 'teacher'],
    ['رسائل', 'messages'], ['واتساب', 'messages'], ['القوالب', 'messages'], ['سجل', 'audit'],
    ['التقارير', 'reports'], ['تقرير', 'reports'], ['الإعدادات', 'settings'], ['ولي الأمر', 'parent'],
    ['الأبناء', 'parent'], ['أبنائي', 'parent'], ['بيانات', 'user'], ['المديونية', 'alert']
  ];

  const BTN_KEYS = [
    ['حفظ', 'check'], ['تحديث', 'refresh'], ['إضافة', 'plus'], ['جديد', 'plus'], ['تسجيل', 'plus'],
    ['تصدير', 'download'], ['استيراد', 'upload'], ['طباعة', 'print'], ['إصدار', 'finance'],
    ['دفع', 'wallet'], ['إرسال', 'mail'], ['تعديل', 'edit'], ['حذف', 'trash'], ['بحث', 'search'],
    ['تجديد', 'refresh'], ['رجوع', 'refresh'], ['كارت', 'reports'], ['لينك', 'mail']
  ];

  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function iconFor(list, label) {
    for (const [key, icon] of list) if (label.indexOf(key) >= 0) return icon;
    return null;
  }

  function countUp(el) {
    if (el.dataset.counted) return;
    el.dataset.counted = '1';
    if (reduced()) return;
    const raw = el.textContent.trim();
    const m = /^([^\d\-]*)(-?[\d,]+(?:\.\d+)?)([\s\S]*)$/.exec(raw);
    if (!m) return;
    const target = Number(m[2].replace(/,/g, ''));
    if (!isFinite(target) || Math.abs(target) < 3) return;
    const prefix = m[1], suffix = m[3];
    const started = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - started) / 620);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = prefix + Math.round(target * eased).toLocaleString('en-US') + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function enhance() {
    const main = document.getElementById('main');
    if (!main) return;

    const head = main.querySelector('.page-head');
    if (head && !head.querySelector('.ph-icon')) {
      const h1 = head.querySelector('h1');
      const icon = PAGE_ICON[state.page] || 'dashboard';
      if (h1) h1.insertAdjacentHTML('afterbegin', '<span class="ph-icon">' + ico(icon) + '</span>');
    }

    main.querySelectorAll('.panel h2, .panel-head h2').forEach((h2) => {
      if (h2.dataset.ic) return;
      h2.dataset.ic = '1';
      const icon = iconFor(HEAD_KEYS, h2.textContent);
      if (icon) h2.insertAdjacentHTML('afterbegin', '<span class="h2-ico">' + ico(icon) + '</span>');
    });

    main.querySelectorAll('.empty').forEach((el) => {
      if (el.dataset.ic || el.children.length) return;
      el.dataset.ic = '1';
      el.insertAdjacentHTML('afterbegin', '<span class="empty-ico">' + ico('inbox') + '</span>');
    });

    // only real buttons: row actions are dense and an icon there squeezes them
    main.querySelectorAll('.btn').forEach((b) => {
      if (b.dataset.ic || b.querySelector('svg')) return;
      const label = (b.textContent || '').trim();
      if (!label || label.length > 26) return;
      const icon = iconFor(BTN_KEYS, label);
      if (!icon) return;
      b.dataset.ic = '1';
      b.insertAdjacentHTML('afterbegin', ico(icon));
      b.classList.add('has-ico');
    });

    main.querySelectorAll('.stat-value').forEach(countUp);

    main.classList.remove('enter');
    void main.offsetWidth;
    main.classList.add('enter');
  }

  const _renderPage = renderPage;
  renderPage = async function () {
    await _renderPage();
    try { enhance(); } catch (e) { /* polish must never break a screen */ }
  };
})();
