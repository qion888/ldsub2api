import {playTideMark} from './tideMarks.js';

const REST_MS = 6000;

// Only the mounted page title repeats. Atlas previews and the underlying drawing stay single-shot.
export function startTitlePlayback(svg, flight, entrance, allowed) {
  const doc = svg.ownerDocument;
  const trace = svg.querySelector('[data-stroke]');
  const light = svg.querySelector('circle');
  if (!trace?.animate || !light?.animate || !trace.getAnimations || !light.getAnimations) return;

  let timer, sweep;
  let inView = true;
  function stop() {
    clearTimeout(timer);
    if (!sweep) return;
    sweep.onfinish = null;
    sweep.cancel();
    trace.getAnimations().forEach(animation => animation.cancel());
    sweep = null;
  }
  function rest() {
    sweep = null;
    timer = setTimeout(replay, REST_MS);
  }
  function replay(delay = 0) {
    if (doc.hidden || !inView || !allowed()) return;
    stop();
    playTideMark(svg, flight, delay);
    // Both layers finish together. Count silence from the actual landing, not the scheduled start.
    sweep = light.getAnimations()[0];
    if (sweep) sweep.onfinish = rest;
  }
  function visibilityChanged() {
    stop();
    if (inView && !doc.hidden) rest();
  }
  const Observer = doc.defaultView?.IntersectionObserver;
  const observer = Observer && new Observer(entries => {
    const visible = entries.at(-1).isIntersecting;
    if (visible === inView) return;
    inView = visible;
    visibilityChanged();
  });
  observer?.observe(svg);
  doc.addEventListener('visibilitychange', visibilityChanged);
  if (!doc.hidden) {
    if (entrance === null) rest();
    else replay(entrance);
  }

  function dispose() {
    observer?.takeRecords();
    observer?.disconnect();
    doc.removeEventListener('visibilitychange', visibilityChanged);
    stop();
  }
  return {replay, dispose};
}
