/* The phone drawer: it opens over the page, and tapping the page behind it, the
   Escape key, or choosing an item puts it away. It is never part of the layout,
   so opening it cannot push the content sideways. The app toggles the class on
   the sidebar itself, so we watch that rather than re-rendering behind it. */
(function () {
  const narrow = () => window.matchMedia('(max-width:760px)').matches;
  const sidebar = () => document.querySelector('.sidebar');

  function sync() {
    const sb = sidebar();
    const open = narrow() && !!sb && sb.classList.contains('open');
    let bd = document.querySelector('.nav-backdrop');
    if (!open) {
      // fade the dim away instead of yanking it, then drop it
      if (bd && !bd.classList.contains('closing')) {
        bd.classList.add('closing');
        window.setTimeout(function () { if (bd.parentNode) bd.remove(); }, 190);
      }
      return;
    }
    if (!bd) {
      bd = document.createElement('div');
      bd.className = 'nav-backdrop';
      bd.setAttribute('aria-hidden', 'true');
      bd.addEventListener('click', close);
      document.body.appendChild(bd);} else {
      bd.classList.remove('closing');
    }
  }

  function close() {
    const sb = sidebar();
    if (sb && sb.classList.contains('open')) {
      sb.classList.add('closing');
      sb.classList.remove('open');
      window.setTimeout(() => sb.classList.remove('closing'), 200);
    }
    if (state.mobileNav) state.mobileNav = false;
    sync();
  }

  // opening always starts at the top of the list, never where it was left
  function resetScroll() {
    const sb = sidebar();
    if (!sb) return;
    sb.scrollTop = 0;
    const list = sb.querySelector('.nav-list');
    if (list) list.scrollTop = 0;
  }

  function watch() {
    const sb = sidebar();
    if (sb && !sb.__lookWatched) {
      sb.__lookWatched = true;
      new MutationObserver(function () {
        if (sb.classList.contains('open')) resetScroll();
        sync();
      }).observe(sb, { attributes: true, attributeFilter: ['class'] });
    }
    sync();
  }

  const _shell = shell;
  shell = function (content) {
    const html = _shell(content);
    setTimeout(watch, 0);
    return html;
  };

  const _render = renderPage;
  renderPage = async function () {
    await _render();
    setTimeout(watch, 0);
  };

  document.addEventListener('click', function (e) {
    const el = e.target;
    if (el && el.closest && el.closest('.nav-btn') && narrow()) {
      const sb = sidebar();
      if (sb) sb.classList.remove('open');
      sync();
    }
  }, true);

  // the ✕ in the drawer header does the same job as the backdrop
  document.addEventListener('click', function (e) {
    const el = e.target;
    if (el && el.closest && el.closest('.drawer-close')) { e.preventDefault(); close(); }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
  });

  window.addEventListener('resize', function () {
    if (!narrow()) close();
    sync();
  });

  setTimeout(watch, 0);
})();
