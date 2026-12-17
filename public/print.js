/* The report card and the parent statement are plain pages with no other
   script. This is the one file they load, so their buttons work while the CSP
   keeps script-src at 'self' (inline handlers are discarded by the browser). */
document.addEventListener('click', function (e) {
  var el = e.target;
  while (el && el !== document.body && !(el.dataset && (el.dataset.print !== undefined || el.dataset.copy !== undefined))) {
    el = el.parentElement;
  }
  if (!el || !el.dataset) return;
  if (el.dataset.print !== undefined) {
    e.preventDefault();
    window.print();
    return;
  }
  if (el.dataset.copy !== undefined) {
    e.preventDefault();
    var done = function () { el.textContent = 'تم نسخ اللينك'; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(location.href).then(done, function () {});
    } else {
      var t = document.createElement('textarea');
      t.value = location.href;
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); done(); } catch (err) { /* nothing to do */ }
      document.body.removeChild(t);
    }
  }
});
