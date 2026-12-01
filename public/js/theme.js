// Loaded synchronously in <head> so the right theme is applied before the first paint.
// (An external file rather than an inline script, to keep the `script-src 'self'` CSP.)
(function () {
  'use strict';
  const KEY = 'docflow-theme';
  const CHOICES = ['light', 'dark', 'system'];
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  function read() {
    try {
      const saved = window.localStorage.getItem(KEY);
      return CHOICES.includes(saved) ? saved : 'system';
    } catch {
      return 'system'; // storage can be blocked; the app still works
    }
  }

  let choice = read();
  const resolve = () => (choice === 'system' ? (media.matches ? 'dark' : 'light') : choice);

  function apply() {
    document.documentElement.dataset.theme = resolve();
    document.dispatchEvent(new CustomEvent('themechange', { detail: { choice, theme: resolve() } }));
  }

  function set(next) {
    if (!CHOICES.includes(next)) return;
    choice = next;
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* not persisted */
    }
    apply();
  }

  media.addEventListener('change', apply);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { choice = read(); apply(); } // keep other tabs in step
  });
  apply();

  window.DocFlowTheme = {
    get: () => choice,
    resolved: resolve,
    set,
    toggle: () => set(resolve() === 'dark' ? 'light' : 'dark'),
  };
})();
