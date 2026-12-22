import {clampProductPage, paginateProducts, productPageCount} from './productPagination.js';

export class MigrationInputError extends Error {}

export function migrationError(error, fallback) {
  if (error instanceof MigrationInputError) return error.message;
  const normalized = error?.payload?.error;
  const text = typeof normalized === 'string' ? normalized : normalized?.message;
  // Only the migration API's standardized error, never detail, stack or the original input.
  if (typeof text === 'string' && text.trim() && text.length <= 180 &&
      !/https?:|@|----|bearer |(?:password|token|secret|密码|验证码)["'\s]*[:=：]|[\r\n]/i.test(text)) return text.trim();
  if (error?.status === 403) return '需要管理员权限。';
  if (error?.status === 409) return '任务状态已变更，请刷新后重试。';
  if (error?.status === 413) return '提交内容过大，请减小文件或分批操作。';
  return fallback;
}

const isEmail = value => typeof value === 'string' && /^[^\s@\x00-\x1f]+@[^\s@]+\.[^\s@]+$/.test(value);

export function parseMigrationAccounts(text, {emailsOnly = false, single = false} = {}) {
  const accounts = [];
  const seen = new Set();
  for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue;
    const parts = line.split('----');
    const email = parts[0].trim();
    const password = parts[1];
    const twofaSecret = parts[2]?.trim();
    if (parts.length > (emailsOnly ? 1 : 3) || !isEmail(email) || email.length > 254 ||
        !/^[a-z0-9_+.%~-]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(email) || email.includes('..') ||
        (parts.length > 1 && !password && !twofaSecret)) {
      throw new MigrationInputError(`第 ${index + 1} 行格式不正确，${emailsOnly ? '请只填邮箱' : '请检查邮箱和分隔符'}。`);
    }
    if (seen.has(email.toLowerCase())) throw new MigrationInputError(`第 ${index + 1} 行邮箱重复。`);
    seen.add(email.toLowerCase());
    const account = {email};
    if (password?.trim()) account.password = password.trim();
    if (twofaSecret) account.twofaSecret = twofaSecret;
    accounts.push(account);
  }
  if (!accounts.length) throw new MigrationInputError('请先选择或填写账号。');
  if (single && accounts.length !== 1) throw new MigrationInputError('本次操作只能选择一个账号。');
  if (accounts.length > 100) throw new MigrationInputError('每次最多提交 100 个账号。');
  return accounts;
}

export function vaultEmails(data) {
  if (!Array.isArray(data?.accounts)) throw new Error();
  const emails = data.accounts.map(account => account?.email);
  if (!emails.every(isEmail)) throw new Error();
  return [...new Set(emails)];
}

function validLink(link, httpsOnly = false) {
  try {
    const parsed = new URL(link);
    return /^https?:\/\//i.test(link) && (!httpsOnly || parsed.protocol === 'https:') &&
      !/[\s\\\x00-\x1f]/.test(link) && !parsed.username && !parsed.password && parsed.port !== '0';
  } catch { return false; }
}

export function migrationPayload(kind, {text, mode, split, slots, url, smsLinks}) {
  const single = kind === 'codex' || kind === 'phone';
  const accounts = parseMigrationAccounts(text, {single, emailsOnly: single || kind === 'export'});
  if (kind === 'vaultAdd') return {accounts};
  if (kind === 'phone') {
    const links = smsLinks?.trim().split(/\s+/);
    if (!links || links.length > 20 || !links.every(link => validLink(link))) {
      throw new MigrationInputError('请填写有效的短信链接，多个链接以空格或换行分隔，最多 20 个。');
    }
    return {email: accounts[0].email, smsLinks: smsLinks.trim()};
  }
  if (kind === 'codex') {
    const link = url?.trim();
    if (!validLink(link, true)) {
      throw new MigrationInputError('请填写完整的 HTTPS 授权链接，不要填写回调地址。');
    }
    return {email: accounts[0].email, url: link};
  }
  if (!Number.isInteger(slots) || slots < 1 || slots > 5) throw new MigrationInputError('并发数应为 1 到 5。');
  if (kind === 'rotate2fa') return {accounts, slots, logoutOthers: false};
  if (kind === 'export' && ['oauth', 'session'].includes(mode) && ['merged', 'single'].includes(split)) {
    return {emails: accounts.map(item => item.email), mode, split, slots, importToSub2: false};
  }
  throw new MigrationInputError('请重新选择操作和导出方式。');
}

const statuses = {
  queued: '排队中', pending: '等待启动', starting: '正在启动', running: '进行中',
  waiting: '等待处理', waiting_input: '等待输入', waiting_user: '等待操作',
  paused: '已暂停', pausing: '正在暂停', resuming: '正在继续',
  cancelling: '正在取消', canceling: '正在取消', stopping: '正在停止',
};
const endings = {
  done: '已结束', finished: '已结束', complete: '已完成', completed: '已完成',
  success: '成功', succeeded: '成功', partial: '部分完成', failed: '失败', error: '出错',
  canceled: '已取消', cancelled: '已取消', stopped: '已停止', aborted: '已中止',
  timeout: '已超时', timed_out: '已超时', expired: '已过期',
};

const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const instant = n => count(n) && n > 0 && n <= 8640000000000000;

// 导出任务用明确动作词，不显示泛化的「进行中 / 已结束」或「迁移任务」。
const exportLabels = {
  queued: '等待导出', pending: '等待导出', starting: '正在启动导出',
  running: '导出中', waiting: '导出中', waiting_input: '等待输入', waiting_user: '等待操作',
  paused: '导出已暂停', pausing: '正在暂停导出', resuming: '正在继续导出',
  cancelling: '正在取消导出', canceling: '正在取消导出', stopping: '正在停止导出',
  done: '导出完成', finished: '导出完成', complete: '导出完成', completed: '导出完成',
  success: '导出成功', succeeded: '导出成功', partial: '部分完成', failed: '导出失败', error: '导出出错',
  canceled: '导出已取消', cancelled: '导出已取消', stopped: '导出已停止', aborted: '导出已中止',
  timeout: '导出超时', timed_out: '导出超时', expired: '导出已过期',
};

// 只保留已知字段与真实步骤文本；过滤异常时间/空消息，限制条数与长度。
function exportLines(rows, kind, startedAt, finishedAt) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows.slice(-120)) {
    const time = Date.parse(row?.t);
    const msg = typeof row?.msg === 'string' ? row.msg.slice(0, 400) : '';
    // A task snapshot must never relabel another source as export.
    if (!instant(time) || !msg.trim() || taskKind(row?.source) !== kind ||
        (instant(startedAt) && time < startedAt) || (instant(finishedAt) && time > finishedAt)) continue;
    out.push({time, msg, source: kind});
  }
  return out.slice(-40);
}

function taskKind(kind) {
  if (kind === 'rotate-2fa') return 'rotate2fa';
  if (kind === 'vault/add') return 'vaultAdd';
  return kind;
}

// Only known active states can be controlled. Unknown states are not successful completion.
export function taskSnapshot(result, previous = null) {
  const {task, taskId, state, lines} = result ?? {};
  if (result?.ok !== true || !validId(task?.id) || (taskId != null && task.id !== taskId) ||
      (previous && (task.id !== previous.id || previous.ended))) return null;
  const kind = taskKind(task.kind ?? previous?.kind);
  if (previous && previous.kind !== kind) return null;
  const status = String(task.status ?? '').trim().toLowerCase();
  const ended = Object.hasOwn(endings, status);
  const active = Object.hasOwn(statuses, status);
  const interactive = ['running', 'waiting', 'waiting_input', 'waiting_user'].includes(status);
  const paused = status === 'paused';
  const controls = [];
  if (interactive && (state?.canPause ?? (kind === 'export')) === true) controls.push('pause');
  if (paused && (state?.canResume ?? (kind === 'export')) === true) controls.push('resume');
  if ((interactive || paused || ['queued', 'pending', 'starting'].includes(status)) &&
      (state?.canCancel ?? true) === true) controls.push('cancel');
  const events = Array.isArray(lines) ? exportLines(lines, kind, state?.startedAt, state?.finishedAt) : previous?.lines ?? [];
  const counts = state ?? previous;
  return {
    id: task.id, kind, status, active, ended, controls,
    label: kind === 'export' && exportLabels[status] ? exportLabels[status] :
      ended ? endings[status] : active ? statuses[status] : '状态待核实',
    canView: (interactive || paused) && (state?.browserOpen ?? previous?.canView ?? true) === true,
    // Project only counts and task-owned events; never include account credentials or callback URLs.
    total: count(counts?.total), completed: count(counts?.completed), failed: count(counts?.failed),
    succeeded: count(counts?.succeeded), fileCount: count(counts?.fileCount),
    lineCount: Array.isArray(lines) ? lines.filter(line => taskKind(line?.source) === kind).length : previous?.lineCount ?? null,
    lines: events,
    closeUnconfirmed: events.some(line => line.msg === '浏览器关闭未确认，请人工核对'),
  };
}

// Only this tab's opaque task identity is retained. Restoring is not permission to control it.
export const MIGRATION_BINDING_KEY = 'ldxp.migration.task.v1';
const bindingKinds = new Set(['export', 'codex', 'rotate2fa', 'phone', 'vaultAdd']);
export function readMigrationBinding(storage) {
  try {
    const binding = JSON.parse(storage?.getItem(MIGRATION_BINDING_KEY) ?? 'null');
    if (!validId(binding?.id) || !bindingKinds.has(binding?.kind)) return null;
    return {...taskSnapshot({ok:true, taskId:binding.id, task:{id:binding.id,kind:binding.kind,status:'restoring'}}), label:'正在恢复任务'};
  } catch { return null; }
}
export function saveMigrationBinding(storage, task) {
  try {
    if (!task) storage?.removeItem(MIGRATION_BINDING_KEY);
    else if (validId(task.id) && bindingKinds.has(task.kind) && task.status !== 'restoring')
      storage?.setItem(MIGRATION_BINDING_KEY, JSON.stringify({id:task.id,kind:task.kind}));
  } catch { /* A blocked session store must not break the active task. */ }
}

// Sequential polling; a stopped generation cannot deliver even if request ignores abort.
export function watchMigrationTask(task, read, onUpdate, onError, interval = 1800) {
  const controller = new AbortController();
  const {signal} = controller;
  let timer, failures = 0;
  async function poll() {
    try {
      const result = await read(task.id, signal);
      if (signal.aborted) return;
      const next = taskSnapshot(result, task);
      if (!next) throw new Error();
      failures = 0;
      onUpdate(next);
      if (next.active && !signal.aborted) timer = setTimeout(poll, interval);
    } catch (error) {
      if (!signal.aborted) {
        onError(error);
        // Temporary transport failures keep observing the same binding; permission/expired tasks stop.
        if (![400, 401, 403, 404, 409, 410].includes(error?.status))
          timer = setTimeout(poll, Math.min(12000, interval * 2 ** Math.min(++failures, 3)));
      }
    }
  }
  if (!task.ended) poll();
  return () => { controller.abort(); clearTimeout(timer); };
}

export function migrationPage(rows, requested, size = 6) {
  const page = clampProductPage(requested, rows.length, size);
  return {page, pages: productPageCount(rows.length, size), rows: paginateProducts(rows, page, size)};
}

// A name must be a single Windows-safe JSON basename. Never rewrite a deletion target.
export function isJsonName(name) {
  return typeof name === 'string' && new TextEncoder().encode(name).length <= 200 &&
    /^[\p{L}\p{N}_-][\p{L}\p{N}_.@+() -]*\.json$/iu.test(name) && !name.includes('..') &&
    !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *\./i.test(name);
}

export function migrationFiles(data) {
  if (!Array.isArray(data?.files)) throw new Error();
  const seen = new Set();
  return data.files.map(file => {
    if (!isJsonName(file?.name) || seen.has(file.name)) throw new Error();
    seen.add(file.name);
    return {name: file.name, size: count(file.size), modifiedAt: file.modifiedAt};
  });
}

export function deletionOutcome(names, result) {
  const listed = items => new Set(Array.isArray(items) ? items.map(item => typeof item === 'string' ? item : item?.name) : []);
  const deleted = listed(result?.deleted);
  const failed = listed(result?.failed);
  const allCounted = result?.ok === true && result.deleted === names.length && (!result.failed || result.failed.length === 0);
  const confirmed = names.filter(name => !failed.has(name) && (deleted.has(name) || allCounted));
  return {confirmed, remaining: names.filter(name => !confirmed.includes(name))};
}

export function conversionPreview(result) {
  const {conversionId, preview} = result ?? {};
  if (!validId(conversionId) || !Array.isArray(preview?.accounts) || count(preview.count) == null ||
      preview.count < preview.accounts.length) throw new Error();
  const label = value => typeof value === 'string' ? value.slice(0, 120) : '';
  return {conversionId, count: preview.count, accounts: preview.accounts.map(account => ({
    name: label(account?.name), email: isEmail(account?.email) ? account.email : '', type: label(account?.type),
  }))};
}

export function framePoint(frame, rect, clientX, clientY) {
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return null;
  return {x: Math.floor(x * frame.width), y: Math.floor(y * frame.height)};
}
