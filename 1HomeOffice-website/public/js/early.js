/* Loaded in <head>: image fallbacks + small declarative behaviours (no inline handlers, CSP-safe). */
(function () {
  function fallback(img) {
    var m = img.getAttribute('data-fb'); if (!m || img.__fb) return; img.__fb = 1;
    if (m === 'wordmark') { var s = document.createElement('span'); s.className = 'wordmark'; s.innerHTML = '<b>1</b>HOME OFFICE'; img.replaceWith(s); }
    else if (m === 'hide') img.style.display = 'none';
    else if (m === 'hidev') img.style.visibility = 'hidden';
    else if (m === 'remove') img.remove();
    else if (m === 'text') img.replaceWith(document.createTextNode(img.getAttribute('data-fb-text') || img.alt || ''));
    else if (m === 'dot') { var d = document.createElement('span'); d.className = 'dot'; d.textContent = '✓'; img.replaceWith(d); }
    else { if (img.alt) { img.setAttribute('aria-label', img.alt); img.setAttribute('role', 'img'); } img.alt = ''; img.classList.add('img-missing'); img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; }
  }
  window.addEventListener('error', function (e) { var t = e.target; if (t && t.tagName === 'IMG') fallback(t); }, true);
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('img[data-fb]').forEach(function (i) { if (i.complete && i.naturalWidth === 0 && i.getAttribute('src')) fallback(i); });
  });
  document.addEventListener('change', function (e) { var t = e.target; if (t && t.hasAttribute && t.hasAttribute('data-autosubmit') && t.form) t.form.submit(); });
  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-print]'); if (t) { e.preventDefault(); window.print(); } });
})();
