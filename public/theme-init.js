// Runs before first paint (a plain file, not inline, so the CSP allows it): sets html.dark from the saved choice or the system setting.
/* global window, document */
(function () {
  var t = 'system';
  try { t = window.localStorage.getItem('rem-theme') || 'system'; } catch { /* storage blocked: follow the system */ }
  var dark = t === 'dark' || (t !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
