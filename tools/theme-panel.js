/* The look of the app: light (the default, untouched) or Carbon Deep.
   The choice belongs to the signed-in user and is saved on their account, so it
   follows them to another phone and never changes anyone else's screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const KEY = 'dohih-look';
  const clean = (t) => (t === 'carbon' ? 'carbon' : 'light');

  function apply(t) {
    const theme = clean(t);
    if (theme === 'carbon') document.documentElement.setAttribute('data-theme', 'carbon');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem(KEY, theme); } catch (e) { /* private mode */ }
  }

  function cached() {
    try { return clean(localStorage.getItem(KEY)); } catch (e) { return 'light'; }
  }

  // paint the last choice straight away so there is no white flash before the server answers
  apply(cached());

  function current() {
    return document.documentElement.getAttribute('data-theme') === 'carbon' ? 'carbon' : 'light';
  }

  function inject() {
    const bar = document.querySelector('.topbar');
    if (!bar || bar.querySelector('.look-select')) return;
    const sel = document.createElement('select');
    sel.className = 'look-select';
    sel.setAttribute('aria-label', 'شكل الواجهة');
    sel.innerHTML = '<option value="light">فاتح</option><option value="carbon">كربون</option>';
    sel.value = current();
    sel.addEventListener('change', async function () {
      const next = clean(sel.value);
      apply(next);
      try { await call('/api/me/theme', { method: 'POST', body: JSON.stringify({ theme: next }) }); }
      catch (e) { /* keep the local choice; the server copy catches up next time */ }
    });
    const logout = bar.querySelector('.logout-btn');
    if (logout) bar.insertBefore(sel, logout); else bar.appendChild(sel);
  }

  const _shell = shell;
  shell = function (content) {
    const html = _shell(content);
    setTimeout(inject, 0);
    return html;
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
      if (wanted !== current()) apply(wanted);
      inject();
    } else if (tries > 40) {
      clearInterval(sync);
    }
  }, 250);
})();
