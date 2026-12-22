import {useLayoutEffect, useRef} from 'react';
import {motionAllowed} from './appearance.js';
import './workspaceMotion.css';

// Atlas D15 · 2026-12-20 · one arrival per navigation, also playable in ThemeStudio.
const playing = new WeakMap();
const idle = () => {};

export function playWorkspaceMotion(element) {
  if (!element?.getAnimations) return idle;
  playing.get(element)?.();
  const {transition} = element.ownerDocument.documentElement.dataset;
  if (transition === 'off' || !motionAllowed()) return idle;

  // Only the mast can travel. Capture it once: a lazy view replacing its placeholder
  // during this take must not start another slide, or move fixed / sticky controls.
  const mast = transition === 'glide' && element.querySelector(
    ':scope > .wh-heading, :scope > .atlas-overview > .catalog-mast, :scope > .workspace-load > .wl-mast',
  );
  if (mast) mast.dataset.workspaceGlide = '';
  element.dataset.workspaceEnter = ['glide', 'fade', 'tide'].includes(transition) ? transition : 'trace';

  // Observe only our own sheet, never descendant spinners, dialogs or hover effects.
  const entry = element.getAnimations().find(a => a.animationName === 'atlas-scene-enter');
  function stop() {
    if (playing.get(element) !== stop) return;
    playing.delete(element);
    delete element.dataset.workspaceEnter;
    if (mast) delete mast.dataset.workspaceGlide;
    // Resolve removal before a same-frame replay, even at the finish boundary.
    if (entry) element.getAnimations();
  }
  playing.set(element, stop);
  if (entry) entry.finished.then(stop, stop);
  else stop(); // Hidden proof or a disabled animation has no finish event.
  return stop;
}

export function useWorkspaceMotion(ref, routeKey) {
  const previous = useRef(routeKey);
  useLayoutEffect(() => {
    if (Object.is(previous.current, routeKey)) return;
    previous.current = routeKey;
    return playWorkspaceMotion(ref.current);
  }, [ref, routeKey]);
}
