/* The look of the app: five themes, plus the page and theme transitions from
   Yusuf's mockup. The light theme the system shipped with stays the default and
   is untouched unless a user picks one of these; the choice is saved on their
   own account, so it follows them and never changes anyone else's screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const KEY = 'dohih-look';
  const THEMES = ['light', 'chalk-arch', 'carbon-deep', 'volt-obsidian', 'midnight-executive', 'royal-graphite'];
  const LABELS = {
    light: 'فاتح (الأصلي)',
    'chalk-arch': 'تشوك آرك — فاتح',
    'carbon-deep': 'كربون ديب',
    'volt-obsidian': 'فولت أوبسيديان',
    'midnight-executive': 'ميدنايت إكزكيوتيف',
    'royal-graphite': 'رويال جرافيت',
  };
  const clean = (t) => (THEMES.indexOf(t) >= 0 ? t : 'light');
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function options() {
    return THEMES.map((t) => '<option value="' + t + '">' + LABELS[t] + '</option>').join('');
  }

  function paint(t, animate) {
    const theme = clean(t);
    const root = document.documentElement;
    if (animate && !reduced()) {
      root.classList.add('look-changing');
      window.clearTimeout(window.__lookTimer);
      window.__lookTimer = window.setTimeout(() => root.classList.remove('look-changing'), 260);
    }
    if (theme === 'light') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    try { localStorage.setItem(KEY, theme); } catch (e) { /* private mode */ }
    document.querySelectorAll('.look-select').forEach((s) => { s.value = theme; });
  }

  function cached() {
    try { return clean(localStorage.getItem(KEY)); } catch (e) { return 'light'; }
  }
  const current = () => clean(document.documentElement.getAttribute('data-theme') || 'light');

  // first paint from the last choice, so there is no flash before the server answers
  paint(cached(), false);

  async function choose(next) {
    paint(next, true);
    try { await call('/api/me/theme', { method: 'POST', body: JSON.stringify({ theme: clean(next) }) }); }
    catch (e) { /* keep the local choice; the server copy catches up next time */ }
  }

  document.addEventListener('change', function (e) {
    const el = e.target;
    if (el && el.classList && el.classList.contains('look-select')) choose(el.value);
  });

  function injectTopbar() {
    const bar = document.querySelector('.topbar');
    if (!bar || bar.querySelector('.look-select')) {
      if (bar) { const s = bar.querySelector('.look-select'); if (s) s.value = current(); }
      return;
    }
    const sel = document.createElement('select');
    sel.className = 'look-select';
    sel.setAttribute('aria-label', 'شكل الواجهة');
    sel.title = 'شكل الواجهة';
    sel.innerHTML = options();
    sel.value = current();
    const logout = bar.querySelector('.logout-btn');
    if (logout) bar.insertBefore(sel, logout); else bar.appendChild(sel);
  }

  function settingsPanelHtml() {
    return '<div class="panel look-panel">' +
      '<div class="panel-head"><h2>شكل الواجهة</h2></div>' +
      '<p class="small muted" style="margin:0 0 12px">اختار شكل الشاشة اللي يريحك. الاختيار بيتحفظ على حسابك، وكل واحد في السنتر بيختار شكله لوحده.</p>' +
      '<div class="field" style="max-width:320px"><label for="look-select-settings">الشكل</label>' +
      '<select id="look-select-settings" class="look-select">' + options() + '</select></div>' +
      '<p class="small muted" style="margin:12px 0 0">الأشكال الغامقة بتحدد ألوانها بنفسها، فلون السنتر اللي فوق بيظهر في الشكل الفاتح. الشاشات المطبوعة (كارت الطالب وكشف الحساب وملفات Excel) بتفضل فاتحة في كل الأشكال.</p>' +
      '</div>';
  }

  // --- the mockup's page transition: fade the old page out for 150ms, then
  //     bring the new one in over 380ms, honouring reduced motion.
  const _navigate = navigate;
  navigate = async function (page) {
    const main = document.getElementById('main');
    if (!main || reduced() || state.page === page) return _navigate(page);
    main.classList.remove('look-entering');
    main.classList.add('look-leaving');
    await new Promise((r) => setTimeout(r, 150));
    main.classList.remove('look-leaving');
    await _navigate(page);
    const fresh = document.getElementById('main') || main;
    fresh.classList.remove('look-entering');
    void fresh.offsetWidth;
    fresh.classList.add('look-entering');
    window.setTimeout(() => fresh.classList.remove('look-entering'), 420);
  };

  const _shell = shell;
  shell = function (content) {
    const html = _shell(content);
    setTimeout(function () { injectTopbar(); const s = document.querySelector('.look-select'); if (s) s.value = current(); }, 0);
    return html;
  };

  const _settingsPage = settingsPage;
  settingsPage = async function () {
    const html = await _settingsPage();
    if (!state.user || state.user.role !== 'owner') return html;
    setTimeout(function () {
      const s = document.querySelector('#look-select-settings');
      if (s) s.value = current();
    }, 0);
    return html + settingsPanelHtml();
  };

  // once the signed-in user is known, their saved choice wins over the cached one
  let tries = 0;
  const sync = setInterval(function () {
    tries += 1;
    let u = null;
    try { u = state && state.user; } catch (e) { u = null; }
    if (u) {
      clearInterval(sync);
      const wanted = clean(u.theme);
      if (wanted !== current()) paint(wanted, true);
      injectTopbar();
    } else if (tries > 40) {
      clearInterval(sync);
    }
  }, 250);
})();
