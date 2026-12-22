// 2026-12-22 · Sequential task picture observation; input is serialized with capture.
export function watchMigrationFrames(read, onUpdate, onError, {
  interval = 900,
  enabled = () => true,
  retryable = error => ![401,403,404,410].includes(error?.status),
  visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  subscribe = listener => {
    if (typeof document === 'undefined') return () => {};
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
  schedule = (fn, delay) => setTimeout(fn, delay),
  unschedule = timer => clearTimeout(timer),
} = {}) {
  const controller = new AbortController();
  let timer, pending = null, suspended = false, immediate = false, halted = false, failures = 0;
  function poll() {
    if (controller.signal.aborted || pending || suspended || halted || !enabled() || !visible()) return;
    pending = Promise.resolve().then(() => { controller.signal.throwIfAborted(); return read(controller.signal); }).then(result => {
      if (!controller.signal.aborted && visible() && enabled()) { onUpdate(result); failures = 0; }
    }).catch(error => {
      if (!controller.signal.aborted) { failures++; halted = !retryable(error); onError(error); }
    }).finally(() => {
      pending = null;
      if (!controller.signal.aborted && visible() && enabled() && !suspended && !halted) {
        timer = schedule(poll, immediate ? 0 : Math.min(6000, interval * 2 ** Math.min(failures, 3)));
        immediate = false;
      }
    });
  }
  function refresh() {
    halted = false;
    unschedule(timer);
    if (pending || suspended) immediate = true;
    else poll();
  }
  const unsubscribe = subscribe(() => {
    unschedule(timer);
    if (visible() && enabled() && !halted) refresh();
  });
  poll();
  const stop = () => { controller.abort(); unschedule(timer); unsubscribe(); };
  stop.refresh = refresh;
  stop.sync = () => { unschedule(timer); if (visible() && enabled() && !halted) refresh(); };
  // A screenshot is allowed to settle before an explicit browser operation begins.
  stop.run = async operation => {
    if (suspended) throw new Error('Browser observation is busy');
    suspended = true;
    unschedule(timer);
    try {
      await pending;
      controller.signal.throwIfAborted();
      if (halted || !enabled() || !visible()) throw new Error('Frame permission is unconfirmed');
      return await operation();
    } finally {
      suspended = false;
      if (!controller.signal.aborted && visible() && enabled() && !halted) refresh();
    }
  };
  return stop;
}
