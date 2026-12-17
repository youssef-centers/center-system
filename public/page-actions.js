/* The report card is a plain page with no other script. This is the one file it
   loads, so its copy-link button works while the CSP keeps script-src at 'self'
   (the browser discards inline handlers). There is no print button: a parent
   reads the card on a phone. */
document.addEventListener('click', function (e) {
  var el = e.target;
  while (el && el !== document.body && !(el.dataset && (el.dataset.copy !== undefined))) {
    el = el.parentElement;
  }
  if (!el || !el.dataset) return;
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
