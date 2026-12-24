import {useCallback, useLayoutEffect, useRef} from 'react';

// The app entry has no doctype. In quirks mode scrollingElement can be null
// and documentElement.scrollTop ignores writes. Scroll the viewport itself,
// never the viewport behind a drawer (even when its last page fits).
function scrollOwner(pager) {
  return pager.closest('.qo-scroll') ?? pager.ownerDocument.defaultView;
}

function center(control) {
  const box = control.getBoundingClientRect();
  return box.top + box.height / 2;
}

// Use the actual post-layout delta: the browser may already have anchored the
// list or clamped scrollTop. Only an unreachable position needs temporary room.
function align(host, pager, control, y) {
  const move = () => {
    const delta = center(control) - y;
    if (Math.abs(delta) >= 1) host.scrollBy({top: delta, behavior: 'instant'});
  };
  move();
  const rest = center(control) - y;
  if (Math.abs(rest) < 1) return;

  const doc = pager.ownerDocument;
  const viewport = host === doc.defaultView;
  const height = viewport ? host.innerHeight : host.clientHeight;
  const content = viewport ? Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight) : host.scrollHeight;
  const side = rest < 0 ? 'marginBlockStart' : 'marginBlockEnd';
  let room = Math.abs(rest);
  if (rest > 0 && content <= height) {
    const top = viewport ? 0 : host.getBoundingClientRect().top + host.clientTop;
    room += Math.max(0, top + height - pager.getBoundingClientRect().bottom);
  }
  const original = pager.style[side];
  const margin = parseFloat(doc.defaultView.getComputedStyle(pager)[side]) || 0;
  pager.style[side] = `${margin + Math.min(height, Math.ceil(room))}px`;
  move();
  return () => { pager.style[side] = original; };
}

function startAnchor(pager, pending, busy) {
  const doc = pager.ownerDocument;
  const win = doc.defaultView;
  const host = scrollOwner(pager);
  const focused = pager.contains(doc.activeElement);
  const source = focused ? doc.activeElement : pager.querySelector('button:hover') ?? pager.querySelector('[aria-current="page"]');
  const label = source?.getAttribute('aria-label');
  const y = center(source ?? pager);
  // A second click can land on a temporarily spaced short page. Measure first.
  pending.current?.cancel();

  const controller = new win.AbortController();
  const options = {capture: true, passive: true, signal: controller.signal};
  let waiting = busy, settled = false;
  let timer, frame, observer, clearRoom;

  function pause() {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(frame);
    observer?.disconnect();
    clearRoom?.();
    clearRoom = null;
  }
  function cancel() {
    if (controller.signal.aborted) return;
    controller.abort();
    pause();
    pending.current = null;
  }
  function commit(bar, loading) {
    // Size and page can commit separately, and an effect can start a fetch
    // just after either one. A busy -> idle cycle ends even on same-page errors.
    if (settled) return cancel();
    pause();
    if (loading) { waiting = true; return; }
    settled = waiting;
    if (!bar || scrollOwner(bar) !== host || bar.closest('[inert], [hidden], [aria-hidden="true"]')) return cancel();

    const current = bar.querySelector('[aria-current="page"]');
    const trigger = bar.contains(source) ? source : label && Array.from(bar.querySelectorAll('button'))
      .find(button => button.getAttribute('aria-label') === label);
    const control = trigger ?? current ?? bar;
    // Disabling the button during loading or at a page boundary can blur it.
    if (focused && (doc.activeElement === doc.body || doc.activeElement === source)) {
      const target = trigger && !trigger.disabled ? trigger : current ?? trigger?.parentElement.querySelector('button:enabled');
      if (target && target !== doc.activeElement) target.focus({preventScroll: true});
    }

    function correct() {
      if (controller.signal.aborted || !bar.isConnected || !control.getClientRects().length) return cancel();
      if (Math.abs(center(control) - y) < 1) return;
      clearRoom?.();
      clearRoom = align(host, bar, control, y);
    }
    correct();
    if (controller.signal.aborted) return;
    const schedule = () => {
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(correct);
    };
    schedule();
    // Observe only the local list/board, briefly, for wrapped text and late rows.
    if (win.ResizeObserver) {
      observer = new win.ResizeObserver(schedule);
      for (const node of [bar, bar.previousElementSibling, bar.parentElement, bar.closest('.atlas')]) {
        if (node) observer.observe(node);
      }
    }
    timer = win.setTimeout(() => {
      settled = true;
      observer?.disconnect();
      // Do not move a short page out from under a stationary pointer on a timer.
      // Release any added room on the next gesture, resize, page change or unmount.
      if (!clearRoom) cancel();
    }, 1000);
  }

  // Never follow a user's own navigation, including during a slow request.
  doc.addEventListener('wheel', cancel, options);
  doc.addEventListener('touchmove', cancel, options);
  const leave = event => {
    if (event.type === 'focusin' && event.target === doc.body) return;
    if (!pager.contains(event.target) && !event.target.closest?.('[role="listbox"]')) cancel();
  };
  doc.addEventListener('pointerdown', leave, options);
  doc.addEventListener('focusin', leave, options);
  doc.addEventListener('keydown', event => {
    if (!pager.contains(event.target) || ['Tab', 'Escape', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) cancel();
  }, {signal: controller.signal}); // D11 consumes its own navigation keys before they bubble.
  win.addEventListener('resize', cancel, options);
  pending.current = {commit, cancel};
  // A portal can close before the page update commits. Do not cancel it on the
  // first paint; expire ignored actions only if no page/size/busy change follows.
  if (!busy) timer = win.setTimeout(cancel, 1000);
}

// Attach pagerRef to a stable local wrapper; wrap only explicit paging actions.
export function usePagerAnchor({page, pageSize, busy = false}) {
  const pagerRef = useRef(null);
  const pending = useRef(null);
  const anchorPage = useCallback(callback => {
    if (pagerRef.current) startAnchor(pagerRef.current, pending, busy);
    try { return callback(); }
    catch (error) { pending.current?.cancel(); throw error; }
  }, [busy]);

  useLayoutEffect(() => {
    pending.current?.commit(pagerRef.current, busy);
  }, [page, pageSize, busy]);
  useLayoutEffect(() => () => pending.current?.cancel(), []);
  return {pagerRef, anchorPage};
}
