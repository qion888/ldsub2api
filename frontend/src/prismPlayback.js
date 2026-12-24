// D14 / 07 棱帆 · 2026-12-22 · one fill pass per entrance or deliberate replay.
import {motionAllowed} from './appearance.js';

export function bindPrismPlayback(button) {
  const swell = button.querySelector('.prism-swell');
  const doc = button.ownerDocument;
  const root = doc.documentElement;
  const reduced = doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
  const controller = new AbortController();
  const {signal} = controller;
  let pendingEntry = true;
  let pass;

  function play(delay = 0) {
    if (doc.hidden || button.disabled || !button.getClientRects().length) return;
    // Allow input to skip the entrance delay, but never rewind a visible wave.
    if (pass?.playState === 'running' && pass.effect.getComputedTiming().progress != null) return;
    pass?.cancel();
    // I13's cadence and envelope, adapted to a single moving fill. No stop-by-stop
    // repaint, layout reads during playback, separate timers or stroke animations.
    pass = swell.animate([
      {transform:'translate3d(0,-94%,0)', opacity:0},
      {opacity:.94, offset:.14},
      {opacity:.94, offset:.78},
      {transform:'translate3d(0,39%,0)', opacity:0},
    ], {duration:2100, delay, easing:'cubic-bezier(.32,.2,.68,.9)'});
  }
  function syncMotion() {
    button.disabled = !motionAllowed('icon') || !swell.animate || !CSS.supports('clip-path', 'url(#prism-a-emblem)');
    if (button.disabled) pass?.cancel();
  }
  function onVisibility() {
    if (doc.hidden) return pass?.cancel();
    if (!pendingEntry) return;
    pendingEntry = false;
    if (root.dataset.transition !== 'off') {
      const sceneMs = parseFloat(getComputedStyle(root).getPropertyValue('--scene-time')) || 0;
      play(sceneMs * .8);
    }
  }
  // Expanding the rail can move the button under a stationary cursor. That produces
  // pointerenter too; wait for real movement, once per visit to the entire lockup.
  let hovering = false;
  button.addEventListener('pointermove', event => {
    if (hovering || event.pointerType !== 'mouse') return;
    hovering = true;
    if (motionAllowed('pointer')) play();
  }, {signal});
  button.addEventListener('pointerleave', () => { hovering = false; }, {signal});
  button.addEventListener('click', () => play(), {signal});
  reduced.addEventListener('change', syncMotion, {signal});
  const observer = new MutationObserver(syncMotion);
  observer.observe(root, {attributeFilter:['data-motion', 'data-icon-motion']});
  doc.addEventListener('visibilitychange', onVisibility, {signal});
  syncMotion();
  onVisibility();
  return () => {
    controller.abort();
    observer.disconnect();
    pass?.cancel();
  };
}
