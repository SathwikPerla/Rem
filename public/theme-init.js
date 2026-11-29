// Runs before first paint (a plain file, not inline, so the CSP allows it): sets html.dark from the saved choice or the system setting.
(function () {
  var t = 'system';
  try { t = localStorage.getItem('rem-theme') || 'system'; } catch (e) { /* storage blocked: follow the system */ }
  var dark = t === 'dark' || (t !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
