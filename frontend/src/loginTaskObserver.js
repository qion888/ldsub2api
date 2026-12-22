// 2026-12-23 · Shared login / revive status observer. Uses the read-only snapshot, not /events
// (the backend /events proxy also mirrors records into the activity store).
import {taskObservation} from './loginObservations.js';

export function observeLoginTask(request, mode, {onStatus, onError, delay = 3000,
  schedule = setTimeout, cancel = clearTimeout} = {}) {
  let stopped = false;
  let timer = null;
  let pending = null;
  let controller = null;
  const refresh = () => {
    if (stopped) return Promise.resolve();
    if (pending) return pending;
    if (timer !== null) { cancel(timer); timer = null; }
    controller = new AbortController();
    const signal = controller.signal;
    pending = Promise.resolve().then(() => {
      if (!stopped) return request('/sub2api/login/status', {cache: 'no-store', signal});
    }).then(data => {
      if (!stopped && !signal.aborted) onStatus(taskObservation(data, mode));
    }).catch(() => {
      // Keep the previous view on temporary network / invalid-snapshot errors.
      if (!stopped && !signal.aborted) onError();
    }).finally(() => {
      pending = null;
      if (!stopped) timer = schedule(refresh, delay);
    });
    return pending;
  };
  refresh();
  return {refresh, stop() {
    stopped = true;
    if (timer !== null) cancel(timer);
    timer = null;
    controller?.abort();
  }};
}
