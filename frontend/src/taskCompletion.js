// 2026-12-23 · Observe existing receipts only. No requests, credentials or persistence.
import {finishJsonImportRecord} from './jsonImportHistory.js';

const count = value => Number.isSafeInteger(value) && value >= 0;
const instant = value => count(value) && value > 0 && value <= 8640000000000000;
const activeStates = new Set(['queued','pending','starting','running','waiting','waiting_input','waiting_user','paused','pausing','resuming','cancelling','canceling','stopping']);
const successStates = new Set(['done','finished','complete','completed','success','succeeded']);
const failureStates = new Set(['failed','error','timeout','timed_out','expired']);
const cancelStates = new Set(['canceled','cancelled','stopped','aborted']);
const kinds = new Set(['export','codex','rotate2fa','phone','vaultAdd']);
const startModes = new Map([
  ['/sub2api/login/start','login'], ['/sub2api/login/batch','login-batch'],
  ['/sub2api/revive/one','revive'], ['/sub2api/revive/batch','revive'],
]);
const migrationStarts = new Set(['export','codex','rotate-2fa','phone','vault/add']);
const migrationRoot = '/sub2api/login/migration/';
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
function outcome(total, done, succeeded, failed) {
  if (![total,done,succeeded,failed].every(count) || !total || done !== total || succeeded + failed !== total) return null;
  return failed === 0 ? 'success' : succeeded === 0 ? 'failure' : 'partial';
}

export function createTaskCompletionObserver(notify) {
  let sequence = 0, epoch = 0, statusOrder = 0;
  const tasks = new Map(), pending = new Map(), latestLogin = new Map();
  function remember(key, value) {
    tasks.delete(key); tasks.set(key,value);
    if (tasks.size > 256) tasks.delete(tasks.keys().next().value);
  }
  function finish(key, eligible, terminal, result, order) {
    const previous = tasks.get(key);
    if (previous?.terminal || (previous && order < previous.order)) return;
    if (!terminal) { remember(key,{eligible:eligible || previous?.eligible === true,terminal:false,order}); return; }
    remember(key,{terminal:true,order});
    if ((eligible || previous?.eligible) && result) {
      // Audio is an optional view effect and may never turn a successful request into an error.
      try { notify(key,result); } catch { /* keep the receipt unchanged */ }
    }
  }
  return {
    begin(path, method = 'GET') {
      return {path:String(path).split('?')[0], method:String(method).toUpperCase(), order:++sequence, epoch};
    },
    reset() { epoch++; tasks.clear(); pending.clear(); latestLogin.clear(); statusOrder = 0; },
    observe(context, data) {
      if (!context || context.epoch !== epoch || !data || data.ok === false || data.preview === true) return;
      const {path, method, order} = context;
      const mode = method === 'POST' && startModes.get(path);
      if (mode && data.ok === true && data.started === true) {
        pending.set(mode,{order,previous:latestLogin.get(mode)});
        return;
      }
      if (method === 'POST' && path === '/sub2api/import') {
        const result = finishJsonImportRecord({status:'running'},data).status;
        const tone = {success:'success',partial:'partial',failed:'failure'}[result];
        if (tone) finish('import:' + epoch + ':' + order,true,true,tone,order);
        return;
      }
      if (method === 'GET' && path === '/sub2api/login/status') {
        if (order < statusOrder) return;
        statusOrder = order;
        const task = data.export;
        if (!task || !['login','login-batch','revive'].includes(task.source) || typeof task.running !== 'boolean' || !instant(task.startedAt)) return;
        const source = task.source;
        const key = 'login:' + source + ':' + task.startedAt;
        const launch = pending.get(source);
        // Ignore a status request already in flight when this task was accepted.
        if (launch && order <= launch.order) return;
        const launched = !!launch && launch.previous !== key;
        const terminal = !task.running && instant(task.finishedAt) && task.finishedAt >= task.startedAt;
        if (!task.running && !terminal) return;
        latestLogin.set(source,key);
        if (launched) pending.delete(source);
        finish(key,task.running || launched,terminal,
          terminal ? outcome(task.total,task.done,task.succeeded,task.failed) : null,order);
        return;
      }
      if (!path.startsWith(migrationRoot)) return;
      const action = path.slice(migrationRoot.length);
      if (!(method === 'GET' && action === 'state') && !(method === 'POST' && migrationStarts.has(action))) return;
      const task = data.task;
      if (data.ok !== true || !validId(task?.id) || (data.taskId != null && task.id !== data.taskId) || !kinds.has(task.kind)) return;
      const status = typeof task.status === 'string' ? task.status.toLowerCase().trim() : '';
      const active = activeStates.has(status);
      const terminal = successStates.has(status) || failureStates.has(status) || cancelStates.has(status) || status === 'partial';
      if (!active && !terminal) return;
      const state = data.state;
      let tone = failureStates.has(status) ? 'failure' : outcome(state?.total,state?.completed,state?.succeeded,state?.failed);
      if (cancelStates.has(status)) tone = null;
      // An explicit failure must not be turned into a success by an inconsistent count.
      if (status === 'partial' && tone !== 'partial') tone = null;
      finish('migration:' + task.kind + ':' + task.id,
        active || (method === 'POST' && migrationStarts.has(action)), terminal,tone,order);
    },
  };
}
