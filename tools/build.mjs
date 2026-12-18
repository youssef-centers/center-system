// Builds the server-backed app from the v1.13 single-file demo:
//  - core/engine.js   : the demo's API logic, wrapped in a factory (server side)
//  - public/index.html: the same UI, with the fake backend replaced by fetch() to /api
import fs from 'node:fs';
import { createHash } from 'node:crypto';

import { existsSync } from 'node:fs';
const LOCAL = '/downloads/center-system/tools/source-v1.13.html';
const SRC = existsSync(LOCAL) ? LOCAL : '/downloads/v1.13.html';
const src = fs.readFileSync(SRC, 'utf8');
let work = src;

function must(cond, msg) {
  if (!cond) throw new Error('build failed: ' + msg);
}

const BUILD_ID = 'secure-2026-12-18d';

/* ---------------- 1. engine ---------------- */
const engineStart = work.indexOf('/* Demo API: serves the recorded data');
must(engineStart > 0, 'engine start');
const exportAt = work.indexOf('  window.DEMO = Object.assign(', engineStart);
must(exportAt > engineStart, 'engine export');
const engineEnd = work.indexOf('})();', exportAt) + '})();'.length;
let block = work.slice(engineStart, engineEnd);

const headOld = `/* Demo API: serves the recorded data in fixtures.js and keeps in-page changes in memory. */
(function () {
  const DB = window.DEMO_DB;`;
must(block.includes(headOld), 'engine head');
block = block.replace(headOld, '');

// --- auth block: real sessions and password hashing come from the server layer
const authStart = block.indexOf('  // ---------- demo session, ready-made accounts and role permissions');
const authEnd = block.indexOf('  const myGroups = (u) =>');
must(authStart > 0 && authEnd > authStart, 'auth block');
const AUTH_BLOCK = `  // ---------- session and permissions (the server owns login and password hashing)
  const PASSWORDS = {};
  const passwordFor = () => null;
  const userById = (id) => DB.users.find((u) => u.id === id) || null;
  const currentUser = () => (sessionId ? userById(sessionId) : null);
  const actorName = () => (currentUser() || DB.me.user).name;
  function requireUser() {
    const u = currentUser();
    if (!u) { const e = new Error('يجب تسجيل الدخول أولًا.'); e.status = 401; throw e; }
    return u;
  }
  const ROLE_PAGES = {
    owner: ['dashboard', 'students', 'groups', 'attendance', 'finance', 'wallet', 'expenses', 'inventory', 'users', 'messages', 'audit', 'reports', 'settings'],
    secretary: ['dashboard', 'students', 'groups', 'attendance', 'finance', 'wallet', 'expenses', 'inventory', 'messages'],
    teacher: ['dashboard', 'groups', 'attendance', 'wallet', 'grades'],
    student: ['my-grades'],
    parent: ['parent'],
  };
  function requirePage(page) {
    const u = requireUser();
    if ((ROLE_PAGES[u.role] || []).indexOf(page) < 0)
      throw new Error('هذا الحساب لا يملك صلاحية الوصول إلى هذه الشاشة.');
    return u;
  }
  function canManage() {
    const u = requireUser();
    if (u.role !== 'owner' && u.role !== 'secretary')
      throw new Error('هذا الحساب لا يملك صلاحية التعديل هنا.');
    return u;
  }
`;
block = block.slice(0, authStart) + AUTH_BLOCK + block.slice(authEnd);

// --- ids must be unique across requests (each request builds a fresh engine)
const nidOld = '  const nid = (p) => p + (++seq);';
must(block.includes(nidOld), 'nid line');
block = block.replace(nidOld, "  const nid = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);");

// --- demo chrome / window.DEMO export: client-only, drop it
const chromeStart = block.indexOf('  // ---------- demo chrome:');
must(chromeStart > 0, 'chrome block');
block = block.slice(0, chromeStart);

// --- password storage -> server hooks
const passPatches = [
  ['if (!u || password !== passwordFor(u)) throw new Error', 'if (!u || !hooks.checkPassword(u, password)) throw new Error'],
  ['if (current !== passwordFor(u)) throw new Error', 'if (!hooks.checkPassword(u, current)) throw new Error'],
  ['      PASSWORDS[u.username] = next;', '      hooks.setPassword(u, next);'],
  ['      if (body.password) PASSWORDS[u.username] = String(body.password);', '      if (body.password) hooks.setPassword(u, String(body.password));'],
  ['      if (pwChanged) PASSWORDS[u.username] = String(body.password);', '      if (pwChanged) hooks.setPassword(u, String(body.password));'],
  ['if (target.id === me.id && String(body.current_password || \'\') !== passwordFor(me))', 'if (target.id === me.id && !hooks.checkPassword(me, String(body.current_password || \'\')))'],
  ['if (next === passwordFor(target)) throw new Error', 'if (hooks.checkPassword(target, next)) throw new Error'],
  ['      PASSWORDS[target.username] = next;', '      hooks.setPassword(target, next);'],
  ['      if (created) PASSWORDS[u.username] = pw;', '      if (created) hooks.setPassword(u, pw);'],
];
for (const [from, to] of passPatches) {
  must(block.includes(from), 'password patch: ' + from.slice(0, 50));
  block = block.replace(from, to);
}

// --- numbering comes from each centre's own settings
const codePatches = [
  ["code: 'S' + String(DB.students.length + 1).padStart(5, '0')", "code: hooks.studentCode(DB.students.length + 1)"],
  ["number: 'INV-' + String(max + 1).padStart(4, '0')", "number: hooks.invoiceNumber(max + 1)"],
];
for (const [from, to] of codePatches) {
  must(block.includes(from), 'code patch: ' + from.slice(0, 40));
  block = block.replace(from, to);
}

// --- demo seeding: never run it against a real centre
const seedPatches = [
  ['  seedWallet();\n', ''],
  ['  restore();\n', ''],
  ['  seedStudentAccount();\n', ''],
  ['if (!Array.isArray(DB.grades)) DB.grades = seedGrades();', 'if (!Array.isArray(DB.grades)) DB.grades = [];'],
];
for (const [from, to] of seedPatches) {
  must(block.includes(from), 'seed patch: ' + from.slice(0, 40));
  block = block.replace(from, to);
}

const engine =
  '// Generated by tools/build.mjs from the v1.13 single-file app. Do not edit by hand.\n' +
  "'use strict';\n\n" +
  'function createEngine(DB, sessionId, hooks) {\n' +
  block +
  '\n  return { api: api, entityLabels: ENTITY_LABELS, migrate: migrateDB };\n' +
  '}\n\nmodule.exports = { createEngine };\n';
fs.writeFileSync('/downloads/center-system/core/engine.cjs', engine);

/* ---------------- 2. client shim ---------------- */
const labelsStart = block.indexOf('  const ENTITY_LABELS = {');
const labelsEnd = block.indexOf('};', labelsStart) + 2;
must(labelsStart > 0 && labelsEnd > labelsStart + 2, 'entity labels');
const entityLabels = block.slice(labelsStart, labelsEnd).replace(/^ {2}/gm, '');

const SHIM = `<script>
/* The brand block always comes from the centre's own settings. Signed out there is
   no centre yet, so it shows the product mark instead of a made-up centre name. */
window.brandInitials = function () {
  var s = (window.DEMO && window.DEMO.getSettings && window.DEMO.getSettings()) || {};
  var name = String(s.center_name || '').trim();
  if (!name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:58%;height:58%"><path d="M3.5 20.5h17"/><path d="M5.5 20.5V9.5l6.5-4 6.5 4v11"/><path d="M9.5 20.5v-5h5v5"/></svg>';
  }
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('');
};
/* Server-backed API: same calls the app always made, now over HTTP. */
window.DEMO = (function () {
  let settings = {};
  const NET_DOWN = 'مفيش اتصال بالنت. اللي عملته مش محفوظ، جرّب تاني لما الشبكة ترجع.';
  async function api(path, opts) {
    opts = opts || {};
    let res;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const off = new Error(NET_DOWN); off.status = 0; off.offline = true; throw off;
      }
      res = await fetch(path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: opts.body,
        credentials: 'same-origin',
      });
    } catch (e) {
      if (e && e.offline) throw e;
      const err = new Error(NET_DOWN);
      err.status = 0; err.offline = true;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const fallback = res.status >= 500
        ? 'السيرفر مش رادّ دلوقتي. جرّب تاني بعد لحظات.'
        : 'تعذر تنفيذ الطلب. جرّب تاني.';
      const err = new Error((data && data.error) || fallback);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  ${entityLabels}
  return {
    api: api,
    entityLabels: ENTITY_LABELS,
    hasStorage: true,
    getSettings: function () { return settings; },
    centerName: function () { return settings.center_name || 'نظام إدارة السنتر'; },
    loadSettings: async function () {
      try { settings = await api('/api/settings'); } catch (e) { settings = {}; }
      return settings;
    },
    saveSettings: async function (patch) {
      settings = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
      return settings;
    },
  };
})();
</script>`;

// swap the demo data script + the fake backend for the shim
const dbScriptStart = work.indexOf('<script>\nwindow.DEMO_DB = {');
must(dbScriptStart > 0, 'demo db script');
const dbScriptEnd = work.indexOf('</script>', dbScriptStart) + '</script>'.length;
const backendStart = work.indexOf('<script>', dbScriptEnd);
const backendEnd = work.indexOf('</script>', work.indexOf('})();', exportAt)) + '</script>'.length;
must(backendStart > dbScriptEnd && work.slice(dbScriptEnd, backendStart).trim() === '', 'script order');
work = work.slice(0, dbScriptStart) + SHIM + work.slice(backendEnd);

// banner text + titles
work = work.replace("? 'نسخة تجريبية — البيانات محفوظة على المتصفح'", "? 'نظام إدارة السنتر — البيانات محفوظة على السيرفر'");
work = work.replace(": 'نسخة تجريبية — البيانات وهمية والتغييرات مؤقتة';", ": 'نظام إدارة السنتر';");
work = work.split('سنتر الدحيح').join('نظام إدارة السنتر');
// the brand block must come from the centre's own settings, never a hard-coded mark
must(work.includes('`<div class="brand-mark"${st}>SC</div>`'), 'brand mark');
work = work.replace('`<div class="brand-mark"${st}>SC</div>`', '`<div class="brand-mark"${st}>${brandInitials()}</div>`');
work = work.replace('نسخة تجريبية 1.13 · البيانات محفوظة على هذا المتصفح', 'نظام السنتر · البيانات محفوظة على السيرفر');
work = work.replace('<title>تجربة برنامج السنتر</title>', '<title>نظام إدارة السنتر</title>');

/* ---------------- 3. client overrides: settings, register screen ---------------- */
const OVERRIDES = `<script>
/* Server-mode additions: settings load, centre sign-up screen. */
(function () {
  const _renderLogin = renderLogin;
  renderLogin = function () {
    _renderLogin();
    const card = document.querySelector('.login-card');
    if (card && !card.querySelector('#goto-register')) {
      card.insertAdjacentHTML('beforeend',
        '<p class="small muted" style="margin-top:16px;text-align:center">ما عندكش حساب؟ ' +
        '<a href="#" id="goto-register" style="font-weight:700">اعمل حساب سنتر جديد</a></p>');
      document.getElementById('goto-register').addEventListener('click', function (e) {
        e.preventDefault();
        renderRegister();
      });
    }
  };

  window.renderRegister = function () {
    document.getElementById('app').innerHTML =
      '<div class="login-shell"><section class="login-visual">' + brandMark() +
      '<h1>ابدأ سنترك<br>في دقيقة.</h1><p>اعمل حساب سنترك، وادخل بيه من أي جهاز. بيانات سنترك بتتحفظ على السيرفر ومحدش تاني بيشوفها.</p></section>' +
      '<section class="login-panel"><form class="login-card" id="register-form">' + brandMark('margin-bottom:22px') +
      '<h2>حساب سنتر جديد</h2><p>اكتب بيانات السنتر وحساب المدير.</p>' +
      '<div class="field"><label for="r-center-name">اسم السنتر</label><input id="r-center-name" name="center_name" required placeholder="مثال: سنتر النخبة" autofocus></div>' +
      '<div class="field"><label for="r-owner-name">اسمك</label><input id="r-owner-name" name="owner_name" required placeholder="اسم مدير السنتر"></div>' +
      '<div class="field"><label for="r-phone">رقم الموبايل (اختياري)</label><input id="r-phone" name="phone" inputmode="tel" placeholder="01xxxxxxxxx"></div>' +
      '<div class="field"><label for="r-username">اسم المستخدم</label><input id="r-username" name="username" required autocomplete="username" placeholder="حروف إنجليزي وأرقام" dir="ltr"></div>' +
      '<div class="field"><label for="r-password">كلمة المرور</label><input id="r-password" name="password" type="password" required autocomplete="new-password" placeholder="8 حروف على الأقل" dir="ltr"></div>' +
      '<div class="field"><label for="r-code">كود السنتر (اختياري)</label><input id="r-code" name="center_code" placeholder="لو سيبته فاضي هنعملك واحد" dir="ltr"></div>' +
      '<button class="btn btn-primary" style="width:100%;margin-top:12px" type="submit">إنشاء الحساب</button>' +
      '<p class="small muted" style="margin-top:16px;text-align:center"><a href="#" id="goto-login" style="font-weight:700">رجوع لتسجيل الدخول</a></p>' +
      '</form></section></div>';
    document.getElementById('goto-login').addEventListener('click', function (e) {
      e.preventDefault();
      renderLogin();
    });
  };

  document.addEventListener('submit', async function (e) {
    const f = e.target;
    if (!f || f.id !== 'register-form') return;
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(f);
    const payload = {
      center_name: String(fd.get('center_name') || '').trim(),
      owner_name: String(fd.get('owner_name') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      username: String(fd.get('username') || '').trim(),
      password: String(fd.get('password') || ''),
      center_code: String(fd.get('center_code') || '').trim() || null,
    };
    try {
      const r = await window.DEMO.api('/api/auth/register-center', { method: 'POST', body: JSON.stringify(payload) });
      state.user = r.user; state.csrf = r.csrf_token; state.center = r.center;
      state.page = 'dashboard';
      await window.DEMO.loadSettings();
      await renderPage();
      toast('تم إنشاء حساب السنتر. أهلاً بيك.');
    } catch (err) {
      toast(uiError(err), true);
    }
  }, true);

  const _boot = boot;
  boot = async function () {
    try {
      const me = await api('/api/auth/me');
      state.user = me.user; state.center = me.center; state.csrf = me.csrf_token;
      state.page = state.user.role === 'parent' ? 'parent' : (state.user.role === 'student' ? 'my-grades' : 'dashboard');
      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) {
      if (isNetErr(e) && window.OfflineAtt && window.OfflineAtt.restoreSession()) { await renderPage(); return; }
      renderLogin();
    }
  };

  const _login = login;
  login = async function (form) {
    const fd = new FormData(form);
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({
        username: fd.get('username'), password: fd.get('password'),
        center_code: (fd.get('center_code') || '').trim() || null }) });
      state.user = r.user; state.csrf = r.csrf_token;
      state.page = state.user.role === 'parent' ? 'parent' : (state.user.role === 'student' ? 'my-grades' : 'dashboard');
      const m = await api('/api/auth/me'); state.center = m.center;
      if (window.OfflineAtt) window.OfflineAtt.saveSession({ user: r.user, center: m.center });
      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) { toast(uiError(e), true); }
  };

  const _logout = logout;
  logout = async function () {
    try { await window.DEMO.api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (e) {}
    if (window.OfflineAtt) window.OfflineAtt.clearSession();
    state.user = null; state.csrf = '';
    renderLogin();
  };
})();
</script>
`;
must(work.includes('</body>'), 'body end');
work = work.replace('</body>', OVERRIDES + '</body>');

/* ---------------- 4. per-centre manifest + report/excel/whatsapp screens ---------------- */
const manifestTag = /<link[^>]+rel="manifest"[^>]*>/;
must(manifestTag.test(work), 'manifest link');
const manifestData = /rel="manifest" href="data:application\/manifest\+json;charset=utf-8,([^"]+)"/.exec(work);
must(manifestData, 'manifest payload');
const manifestJson = decodeURIComponent(manifestData[1]);
JSON.parse(manifestJson);
fs.writeFileSync('/downloads/center-system/public/manifest-base.json', manifestJson);
work = work.replace(manifestTag, '<link rel="manifest" href="/manifest.webmanifest">');

const ADDITIONS = fs.readFileSync('/downloads/center-system/tools/client-additions.js', 'utf8');
work = work.replace('</body>', '<script>\n' + ADDITIONS + '\n</script>\n</body>');

const POLISH = fs.readFileSync('/downloads/center-system/tools/polish.js', 'utf8');
work = work.replace('</body>', '<script>\n' + POLISH + '\n</script>\n</body>');

const GROUP_ADD = fs.readFileSync('/downloads/center-system/tools/group-add.js', 'utf8');
work = work.replace('</body>', '<script>\n' + GROUP_ADD + '\n</script>\n</body>');

const TODAY_PANEL = fs.readFileSync('/downloads/center-system/tools/today-panel.js', 'utf8');
work = work.replace('</body>', '<script>\n' + TODAY_PANEL + '\n</script>\n</body>');

const LEADS_PAGE = fs.readFileSync('/downloads/center-system/tools/leads-page.js', 'utf8');
work = work.replace('</body>', '<script>\n' + LEADS_PAGE + '\n</script>\n</body>');

const TV_PANEL = fs.readFileSync('/downloads/center-system/tools/tv-panel.js', 'utf8');
work = work.replace('</body>', '<script>\n' + TV_PANEL + '\n</script>\n</body>');

const STUDENT_NOTES = fs.readFileSync('/downloads/center-system/tools/student-notes.js', 'utf8');
work = work.replace('</body>', '<script>\n' + STUDENT_NOTES + '\n</script>\n</body>');

const EXAMS_PANEL = fs.readFileSync('/downloads/center-system/tools/exams-panel.js', 'utf8');
work = work.replace('</body>', '<script>\n' + EXAMS_PANEL + '\n</script>\n</body>');

const MAKEUPS_PAGE = fs.readFileSync('/downloads/center-system/tools/makeups-page.js', 'utf8');
work = work.replace('</body>', '<script>\n' + MAKEUPS_PAGE + '\n</script>\n</body>');

const TEACHER_PERF = fs.readFileSync('/downloads/center-system/tools/teacher-performance.js', 'utf8');
work = work.replace('</body>', '<script>\n' + TEACHER_PERF + '\n</script>\n</body>');

const TODAY_BOARD = fs.readFileSync('/downloads/center-system/tools/today-board.js', 'utf8');
work = work.replace('</body>', '<script>\n' + TODAY_BOARD + '\n</script>\n</body>');

const STATEMENT_BUTTON = fs.readFileSync('/downloads/center-system/tools/statement-button.js', 'utf8');
work = work.replace('</body>', '<script>\n' + STATEMENT_BUTTON + '\n</script>\n</body>');

const GROUP_VIEW = fs.readFileSync('/downloads/center-system/tools/group-view.js', 'utf8');
work = work.replace('</body>', '<script>\n' + GROUP_VIEW + '\n</script>\n</body>');

const MOBILE_NAV = fs.readFileSync('/downloads/center-system/tools/mobile-nav.js', 'utf8');
work = work.replace('</body>', '<script>\n' + MOBILE_NAV + '\n</script>\n</body>');

const THEME_PANEL = fs.readFileSync('/downloads/center-system/tools/theme-panel.js', 'utf8');
work = work.replace('</body>', '<script>\n' + THEME_PANEL + '\n</script>\n</body>');

const COMPARE_PANEL = fs.readFileSync('/downloads/center-system/tools/compare-panel.js', 'utf8');
work = work.replace('</body>', '<script>\n' + COMPARE_PANEL + '\n</script>\n</body>');

const OFFLINE_ATT = fs.readFileSync('/downloads/center-system/tools/offline-attendance.js', 'utf8');
work = work.replace('</body>', '<script>\n' + OFFLINE_ATT + '\n</script>\n</body>');

const WEEKLY_REPORT = fs.readFileSync('/downloads/center-system/tools/weekly-report.js', 'utf8');
work = work.replace('</body>', '<script>\n' + WEEKLY_REPORT + '\n</script>\n</body>');

/* ---------------- 5. split the bundle so the shell paints first ---------------- */
// something on screen before the app script runs
work = work.replace('<div id="app"></div>',
  '<div id="app"><div class="boot-splash"><div class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:26px;height:26px"><path d="M3.5 20.5h17"/><path d="M5.5 20.5V9.5l6.5-4 6.5 4v11"/><path d="M9.5 20.5v-5h5v5"/></svg></div><div>بنحمّل النظام...</div></div></div>');

const cssParts = [];
work = work.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (m, css) => { cssParts.push(css); return ''; });
const jsParts = [];
work = work.replace(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g, (m, js) => { jsParts.push(js); return ''; });
must(cssParts.length >= 1, 'style block');
must(jsParts.length >= 3, 'script blocks');

const EXTRA_CSS = fs.readFileSync('/downloads/center-system/tools/extra.css', 'utf8');
const THEME_CSS = fs.readFileSync('/downloads/center-system/tools/theme-looks.css', 'utf8');
let cssOut = cssParts.join('\n') + '\n' + EXTRA_CSS + '\n' + THEME_CSS;
// the Arabic webfonts are base64 inside the CSS: pull them into stable files so
// they are downloaded once and cached forever instead of with every build
fs.mkdirSync('/downloads/center-system/public/fonts', { recursive: true });
cssOut = cssOut.replace(/@font-face\{[^}]*\}/g, (block) => {
  const m = /url\(data:font\/woff2;base64,([A-Za-z0-9+/=]+)\)/.exec(block);
  if (!m) return block;
  const weight = (/font-weight:\s*(\d+)/.exec(block) || [, '400'])[1];
  const name = `plex-arabic-${weight}.woff2`;
  fs.writeFileSync('/downloads/center-system/public/fonts/' + name, Buffer.from(m[1], 'base64'));
  return block.replace(m[0], `url(/fonts/${name})`);
});
const jsOut = jsParts.join('\n;\n').replace(/__BUILD__/g, BUILD_ID);
fs.writeFileSync('/downloads/center-system/public/app.css', cssOut);
fs.writeFileSync('/downloads/center-system/public/app.js', jsOut);
// the one script the report card loads, so its copy button works under a CSP
// that allows same-origin scripts only
fs.copyFileSync('/downloads/center-system/tools/page-actions.js', '/downloads/center-system/public/page-actions.js');
fs.copyFileSync('/downloads/center-system/tools/sw.js', '/downloads/center-system/public/sw.js');

const stamp = createHash('sha1').update(cssOut).update(jsOut).digest('hex').slice(0, 8);
work = work.replace('</head>', '<link rel="stylesheet" href="/app.css?v=' + stamp + '">\n</head>');
work = work.replace('</body>', '<script defer src="/app.js?v=' + stamp + '"></script>\n</body>');

work = work.replace(/__BUILD__/g, BUILD_ID);
work = work.replace('</head>', '<meta name="build" content="' + BUILD_ID + '">\n</head>');

fs.writeFileSync('/downloads/center-system/public/index.html', work);
console.log('engine.js bytes:', engine.length);
console.log('index.html bytes:', work.length);
console.log('app.css bytes:', cssOut.length, '| app.js bytes:', jsOut.length, '| stamp:', stamp);
console.log('ok');
