// 2026-12-21 · Read-only projection for the two login dashboards. No raw logs,
// account records, configuration addresses or free-form upstream errors in the view model.
const count = n => Number.isSafeInteger(n) && n >= 0;
const instant = n => count(n) && n > 0 && n <= 8640000000000000;
// 系统代理地址只接受 host:port 字面量，不展示用户名/密码或任意文本。
const proxyAddress = value => {
  if (typeof value !== 'string' || value.length > 120 || /[^\w.:-]/.test(value)) return null;
  const parts = value.split(':');
  if (parts.length !== 2) return null;
  const port = Number(parts[1]);
  if (!parts[0] || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return value;
};
const egressState = (value, validIp) => {
  const state = ['measured', 'failed', 'unavailable'].includes(value) ? value : null;
  if (state === 'measured' && !validIp) return null;
  return validIp ? 'measured' : state;
};
// 白名单状态码 → 简短中文含义。上游 HTML/自由文本不进视图。
const codeMeanings = new Map([
  ['site_ok', '官网首页可访问'],
  ['site_blocked', '访问被拒（403）'],
]);

function address(value) {
  if (typeof value !== 'string' || !value || value.length > 45) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return value.split('.').every(s => String(Number(s)) === s && Number(s) <= 255) ? value : null;
  }
  if (!value.includes(':') || !/^[\da-f:]+$/i.test(value)) return null;
  try { return new URL(`http://[${value}]/`).hostname.slice(1, -1); } catch { return null; }
}

export function httpObservation(data) {
  if (data?.ok === false) throw new Error('检查服务未能完成采样');
  if (data?.ok !== true || !Array.isArray(data.results) || !data.results.length || data.results.length > 100) {
    throw new Error('未收到有效的采样明细');
  }
  const results = data.results.map(sample => {
    const {status, ms, code} = sample ?? {};
    const valid = count(status) && (status === 0 || (status >= 100 && status <= 599));
    const view = {status: valid ? status : null, ms: count(ms) ? ms : null};
    const meaning = codeMeanings.get(code);
    if (meaning) { view.code = code; view.meaning = meaning; }
    return view;
  });
  const bins = {response: 0, denied: 0, failed: 0, other: 0, missing: 0};
  for (const {status} of results) {
    if (status === 200) bins.response++;
    else if (status === 403) bins.denied++;
    else if (status === 0) bins.failed++;
    else if (status === null) bins.missing++;
    else bins.other++;
  }
  const ms = results.map(sample => sample.ms);
  const complete = ms.every(count);
  const average = complete ? Math.round(ms.reduce((n, t) => n + t, 0) / ms.length) : null;
  const partial = !complete || bins.missing > 0 || data.samples !== results.length ||
    data.summary?.avgMs !== average || data.summary?.ok !== bins.response ||
    data.summary?.blocked !== bins.denied || data.summary?.failed !== bins.failed;
  const denial = results.find(sample => sample.code === 'site_blocked')?.meaning ?? null;
  const codeDenial = codeMeanings.get(data.denialCode) ?? null;
  const reason = denial ?? codeDenial;
  const reached = results.find(sample => sample.code === 'site_ok')?.meaning ?? null;
  const message = bins.denied ? `${bins.denied} 次 HTTP 403，${reason ?? '拒绝原因未确定'}` :
    bins.failed ? `${bins.failed} 次未收到 HTTP 响应` : partial ? '采样信息不完整' :
      reached ? `${bins.response} 次官网首页可访问（HTTP 200）` : `已收到 ${results.length} 次 HTTP 响应`;
  // Only explicitly measured fields can populate either line. Never parse the proxy URI as an exit IP.
  const directIp = address(data.directIp);
  const proxyIp = address(data.proxyIp);
  const systemProxy = proxyAddress(data.systemProxy);
  return {results, bins, average, partial, message, preview: data.preview === true,
    configured: typeof data.proxyConfigured === 'boolean' ? data.proxyConfigured :
      typeof data.proxy === 'string' ? Boolean(data.proxy.trim()) : null,
    systemProxy,
    directIp, proxyIp,
    directState: egressState(data.directState, directIp),
    proxyState: egressState(data.proxyState, proxyIp),
    denialReason: reason};
}

const eventLabels = new Map([['error', '错误'], ['warning', '提醒'], ['success', '成功'], ['log', '进度']]);

// 逐账号结果：只接受合法邮箱；失败原因取单行并截断，不引入原始长文本/凭据/HTML。
const emailOf = value => typeof value === 'string' && value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
const reasonOf = value => {
  if (typeof value !== 'string') return '';
  return value.split(/\r?\n/)[0].replace(/<[^>]*>/g, '').replace(/&[a-z]+;/gi, '')
    .slice(0, 120).trim();
};
function accountResults(rows) {
  if (!Array.isArray(rows)) return [];
  const byEmail = new Map();
  for (const row of rows.slice(-200)) {
    const email = emailOf(row?.email);
    // 测试消息也会带 ok:true，但不是这个账号的登录结果。
    if (!email || typeof row.ok !== 'boolean' || row.mode === 'dumbtest') continue;
    // 同一邮箱多次记录只留最后一条（最终结果），保持引擎顺序。
    byEmail.set(email, {email, ok: row.ok,
      reason: row.ok ? '' : reasonOf(row.error),
      mode: ['oauth', 'import'].includes(row.mode) ? row.mode : null});
  }
  // 保留状态快照原有的失败优先顺序；卡片的展示顺序与筛选独立。
  return [...byEmail.values()].sort((a, b) => Number(a.ok) - Number(b.ok));
}

// 账号卡只统计可见的最终结果。任务汇总可能涵盖最近 200 条之外的回执，不能反推邮箱。
export function accountResultList(status, dismissed, filter) {
  const accounts = status?.accounts ?? [];
  const success = [], failed = [];
  let reported = 0;
  for (const row of accounts) {
    if (row.ok) reported++;
    if (dismissed.has(row.email)) continue;
    if (row.ok) success.push(row);
    else failed.push(row);
  }
  const groups = {all: [...success, ...failed], success, failed};
  const active = groups[filter]?.length ? filter : 'all';
  return {active, rows: groups[active], total: groups.all.length, failed,
    options: [
      {value:'all', label:'全部', count:groups.all.length},
      {value:'success', label:'成功', count:success.length, disabled:!success.length},
      {value:'failed', label:'失败', count:failed.length, disabled:!failed.length},
    ],
    summary: status?.succeeded > reported
      ? `任务成功 ${status.succeeded} 个，${reported ? `仅收到 ${reported} 个成功账号的明细` : '暂未收到成功账号明细'}。` : '',
  };
}

export function taskObservation(data, mode) {
  const task = data?.export;
  if (data?.ok === false || typeof task?.running !== 'boolean') throw new Error('无法读取任务状态');
  const preview = data.preview === true;
  const busy = task.running || data.busy === true;
  const base = {preview, busy, active: false, lines: [], accounts: []};
  if (task.source !== mode || !['login', 'login-batch', 'revive'].includes(mode)) {
    return {...base, label: busy ? '其他任务' : '空闲'};
  }
  if (!instant(task.startedAt)) {
    if (!busy && !task.total) return {...base, label: '空闲'};
    throw new Error('缺少任务时间');
  }
  const {running, startedAt, finishedAt, total, done, succeeded, failed} = task;
  const ended = !running && instant(finishedAt) && finishedAt >= startedAt;
  const label = running ? task.paused === true ? '已暂停' : '运行中' : ended ? '已结束' : '未运行';
  const valid = [total, done, succeeded, failed].every(count) && done <= total && succeeded + failed <= done;
  const progress = valid ? {total, done, succeeded, failed, percent: total ? Math.round(done * 100 / total) : null} : {};
  const lines = [];
  if (Array.isArray(data.lines)) {
    for (const row of data.lines.slice(-300)) {
      if (row?.source !== mode || typeof row.t !== 'string') continue;
      const time = Date.parse(row.t);
      if (!instant(time) || time < startedAt || (ended && time > finishedAt)) continue;
      const msg = typeof row.msg === 'string' ? row.msg.slice(0, 400) : '';
      if (!msg) continue;
      lines.push({time, kind: ['error','warning','success','log'].includes(row.kind) ? row.kind : 'log',
        label: eventLabels.get(row.kind) || '进度', text: msg});
    }
  }
  return {...base, ...progress, active: running, startedAt, label,
    lines: lines.slice(-40), accounts: accountResults(task.results)};
}
