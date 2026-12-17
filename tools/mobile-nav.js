/* The phone drawer: it opens over the page, and tapping the page behind it or
   choosing an item puts it away. It is never part of the layout, so opening it
   cannot push the content sideways. */
(function () {
  const narrow = () => window.matchMedia('(max-width:760px)').matches;

  function placeBackdrop() {
    const open = narrow() && document.querySelector('.sidebar.open');
    let bd = document.querySelector('.nav-backdrop');
    if (!open) { if (bd) bd.remove(); return; }
    if (!bd) {
      bd = document.createElement('div');
      bd.className = 'nav-backdrop';
      bd.setAttribute('aria-hidden', 'true');
      bd.addEventListener('click', close);
      document.body.appendChild(bd);
    }
  }

  function close() {
    if (!state.mobileNav) return;
    state.mobileNav = false;
    renderPage();
  }

  const _shell = shell;
  shell = function (content) {
    const html = _shell(content);
    setTimeout(placeBackdrop, 0);
    return html;
  };

  const _render = renderPage;
  renderPage = async function () {
    await _render();
    setTimeout(placeBackdrop, 0);
  };

  window.addEventListener('resize', function () {
    if (!narrow() && state.mobileNav) { state.mobileNav = false; renderPage(); }
    placeBackdrop();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.mobileNav) close();
  });
})();
