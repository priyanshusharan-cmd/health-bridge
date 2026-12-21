(function () {
  var choice = 'system';
  try { choice = localStorage.getItem('hb-theme') || 'system'; } catch { /* storage is blocked: follow the system */ }
  var dark = choice === 'dark' || (choice === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
