import {applyAppearance, resolveMode} from './appearance.js';

// Only a light/dark change needs a capture. Keep the drawer, keyboard focus and scroll position live.
export function syncAppearance(prefs, dark, reduced, doc = document) {
  const root = doc.documentElement;
  const theme = resolveMode(prefs.mode, dark);
  if (!root.dataset.theme || theme === root.dataset.theme) {
    applyAppearance(prefs, dark, root);
    return;
  }

  let active = true;
  function paint() {
    // Even a skipped View Transition can invoke its update callback later.
    if (!active) return;
    root.dataset.themeSwap = '';
    applyAppearance(prefs, dark, root);
  }
  function finish() {
    if (!active) return;
    active = false;
    delete root.dataset.themeSwap;
  }
  if (prefs.motion === 'on' && prefs.transition !== 'off' && !reduced && !doc.hidden && doc.startViewTransition) {
    try {
      const swap = doc.startViewTransition(paint);
      swap.ready.catch(() => {}); // Cancellation rejects ready, but still settles finished.
      swap.finished.then(finish, finish);
      return () => {
        if (!active) return;
        finish();
        swap.skipTransition();
      };
    } catch { /* Capture unavailable: change all surfaces in the same paint. */ }
  }
  paint();
  // Resolve the new palette with individual CSS transitions suppressed, even in older engines.
  void root.offsetWidth;
  finish();
}
