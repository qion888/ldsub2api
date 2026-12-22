'use strict';

/**
 * Sub2API 一键导入编排层。
 * 负责：建任务 → 调用 client → 回写账号/任务状态。不操作浏览器，不写 UI。
 */

const fs = require('fs');
const path = require('path');
const store = require('../lib/store');
const client = require('../lib/sub2api-client');
const adapter = require('../lib/sub2api-adapter');

const EVENT = { lines: [], subs: new Set() };
let logger = null;

function setLogger(fn) { logger = typeof fn === 'function' ? fn : null; }

function event(msg, kind) {
  const line = { t: new Date().toISOString(), msg: String(msg), kind: kind || 'log' };
  EVENT.lines.push(line);
  if (EVENT.lines.length > 400) EVENT.lines.splice(0, EVENT.lines.length - 400);
  for (const fn of EVENT.subs) { try { fn(line); } catch {} }
  try { if (logger) logger(line.msg, kind); } catch {}
}

function snapshot() { return { lines: EVENT.lines.slice(-300) }; }

// 后端是 Sub2API 配置的唯一真源：每个代理请求用请求头带来一次性连接信息（进程内、不落盘）。
// 用 AsyncLocalStorage 按请求隔离，避免并发请求互相污染；没有头时回落到本机 settings。
const { AsyncLocalStorage } = require('async_hooks');
const requestConfigStore = new AsyncLocalStorage();
function runWithConfig(value, fn) {
  const cfg = value && Object.keys(value).length ? value : null;
  return requestConfigStore.run(cfg, fn);
}
function config() { return requestConfigStore.getStore() || store.loadSettings().sub2api; }

function assertConfig() {
  const cfg = config();
  if (!cfg.enabled) throw new Error('请先在「设置 → Sub2API 连接」里启用并保存配置');
  client.normalizeBaseUrl(cfg.baseUrl);
  client.resolveApiKey(cfg);
  return cfg;
}

function jobId() {
  return 'imp_' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '_' + Math.random().toString(36).slice(2, 7);
}

function makeJobs(accounts, mode, sourceFile) {
  return adapter.asArray(accounts).map((a) => store.addImportJob({
    id: jobId(),
    email: adapter.accountEmail(a),
    mode,
    status: 'running',
    sourceFile: sourceFile || '',
  }));
}

function finishJobs(jobs, result, remoteId, cfg) {
  for (const job of jobs) {
    const ok = !!(result && result.ok);
    store.updateImportJob(job.id, {
      status: ok ? 'succeeded' : 'failed',
      remoteAccountId: ok ? String(remoteId || '') : '',
      error: ok ? '' : String((result && result.error) || '导入失败'),
    });
    if (ok && job.email) {
      try {
        store.markAccountImported(job.email, {
          remoteAccountId: String(remoteId || ''),
          mode: job.mode,
          groupIds: cfg.groupIds || [],
          status: 'active',
          lastError: '',
        });
      } catch {}
    } else if (job.email) {
      try { store.markAccountImported(job.email, { lastError: String((result && result.error) || '导入失败') }); } catch {}
    }
  }
}

async function groupLabel(cfg, groupIds) {
  const ids = (Array.isArray(groupIds) ? groupIds : []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (!ids.length) return '默认分组';
  const names = new Map();
  try {
    for (const group of await client.listGroups(cfg)) names.set(group.id, group.name);
  } catch {}
  return ids.map((id) => names.has(id) ? `${names.get(id)}（${id}）` : `分组 #${id}`).join('、');
}

function accountSettings(cfg) {
  const patch = {};
  const priority = Number(cfg && cfg.priority);
  const concurrency = Number(cfg && cfg.concurrency);
  if (Number.isInteger(priority) && priority >= 0 && priority <= 100) patch.priority = priority;
  if (Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 100) patch.concurrency = concurrency;
  const proxyId = Number(cfg && cfg.proxyId);
  if (cfg && cfg.proxyMode === 'bound' && Number.isInteger(proxyId) && proxyId > 0) patch.proxy_id = proxyId;
  return patch;
}

function applyAccountSettings(doc, patch) {
  if (!Object.keys(patch).length || !doc || !Array.isArray(doc.accounts)) return doc;
  return Object.assign({}, doc, {
    accounts: doc.accounts.map((account) => Object.assign({}, account, patch)),
  });
}

async function enforceAccountSettings(remoteId, patch, cfg) {
  if (!remoteId || !Object.keys(patch).length) return;
  try { await client.updateAccount(remoteId, patch, cfg); }
  catch (e) { event('账号代理/并发/优先级同步未成功（不影响导入结果）：' + e.message, 'warning'); }
}

async function importAccounts(accounts, options = {}) {
  const cfg = assertConfig();
  let list = adapter.asArray(accounts);
  if (!list.length) throw new Error('没有可导入的账号');

  const mode = options.importMode === 'codex-session' || (!options.importMode && cfg.importMode === 'codex-session')
    ? 'codex-session' : 'data';
  const groupIds = (options.groupIds || cfg.groupIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const sourceFile = options.sourceFile || '';
  const results = [];
  const dupSkipped = []; // 因去重被跳过的账号

  // 去重：导入前检测 Sub2API 是否已有同名账号（name 通常就是邮箱），避免重复账号。
  // 仅 data 模式跳过（data 接口只能新建，无法按名更新）；codex-session 走 update_existing 原地更新，不跳过。
  const dedupe = cfg.dedupeOnImport !== false && options.dedupe !== false;
  if (dedupe && mode === 'data') {
    try {
      const remote = await client.listExistingAccountNames(cfg);
      const before = list.length;
      list = list.filter((a) => {
        const email = String(adapter.accountEmail(a) || '').trim().toLowerCase();
        const exists = email && remote.byName.has(email);
        if (exists) dupSkipped.push({ email, remote: remote.byName.get(email) });
        return !exists;
      });
      if (dupSkipped.length) {
        event('去重：跳过 ' + dupSkipped.length + ' 个 Sub2API 已存在的账号：' + dupSkipped.map((d) => d.email).join('、'), 'warning');
      }
    } catch (e) {
      event('去重检查失败（仍继续导入）：' + e.message, 'warning');
    }
  }

  const jobs = makeJobs(list, mode, sourceFile);
  const settings = accountSettings(cfg);
  const groupText = await groupLabel(cfg, groupIds);
  event('开始导入 Sub2API：' + list.length + ' 个账号' + (dupSkipped.length ? '（已去重跳过 ' + dupSkipped.length + ' 个）' : '') + '；方式=' + (mode === 'data' ? '通用数据导入' : 'Codex 会话导入') + '；分组=' + groupText, 'info');

  // 全部因去重被跳过：没有真正要导入的账号，直接返回。
  if (!list.length) {
    if (dupSkipped.length) {
      event('导入结束：全部账号已存在，跳过 ' + dupSkipped.length + ' 个（未新建任何账号）', 'success');
      return { mode, total: dupSkipped.length, succeeded: dupSkipped.length, failed: 0, deduped: dupSkipped.length, results: dupSkipped.map((d) => ({ email: d.email, ok: true, mode, deduped: true, error: '' })) };
    }
    throw new Error('没有可导入的账号');
  }

  if (mode === 'data') {
    let remoteId = '';
    let result;
    try {
      const doc = applyAccountSettings(adapter.buildDataDocument(list), settings);
      const response = await client.importData(doc, { skipDefaultGroupBind: cfg.skipDefaultGroupBind }, cfg);
      const check = client.checkImportResult(response, 'data');
      remoteId = client.extractRemoteId(response);
      // 必须校验业务层返回：sub2api 在账号校验失败时仍返回 HTTP 200 + code=0，
      // 只在 account_created/account_failed/errors 里体现，不能只看 HTTP 成功就报成功。
      if (!check.ok) {
        const detail = check.errors.length ? '：' + check.errors.join('；').slice(0, 300) : '';
        result = { ok: false, error: '通用数据导入未成功（' + check.summary + '）' + detail };
        event('✗ ' + result.error, 'error');
      } else {
        result = { ok: true, remoteAccountId: String(remoteId || '') };
        event('✓ 通用数据导入成功（' + check.summary + (remoteId ? '，远端 ID ' + remoteId : '') + '）', 'success');
        await enforceAccountSettings(remoteId, settings, cfg);
      }
    } catch (e) {
      result = { ok: false, error: e.message };
      event('✗ 通用数据导入失败：' + e.message, 'error');
    }
    finishJobs(jobs, result, remoteId, cfg);
    results.push({ email: jobs.map((j) => j.email).join(','), ok: result.ok, mode, error: result.error || '', remoteAccountId: String(remoteId || '') });
  } else {
    const codexAccounts = adapter.buildCodexAccounts(list);
    const skipped = list.filter((a) => !adapter.buildCodexAccounts([a]).length);
    for (const job of jobs) {
      const account = list.find((a) => adapter.accountEmail(a) === job.email) || {};
      if (!adapter.buildCodexAccounts([account]).length) {
        const bad = { ok: false, error: '缺少 refresh_token，无法用 Codex 会话导入；请改用通用数据导入或重新做 Codex OAuth 导出' };
        finishJobs([job], bad, '', cfg);
        results.push({ email: job.email, ok: false, mode, error: bad.error });
      }
    }
    for (const account of codexAccounts) {
      const email = adapter.accountEmail(account);
      const job = jobs.find((j) => j.email === email);
      let remoteId = '';
      let result;
      try {
        const response = await client.importCodexSession(account, {
          name: email,
          groupIds,
          updateExisting: true,
          proxyMode: cfg.proxyMode,
          proxyId: cfg.proxyId,
          ...settings,
        }, cfg);
        // 校验业务层：/import/codex-session 失败时仍返回 HTTP 200 + failed:1 + errors，
        // 之前只看 HTTP 导致「显示成功但账号没进 sub2api」的假成功。
        const check = client.checkImportResult(response, 'codex-session');
        remoteId = client.extractRemoteId(response);
        if (!check.ok) {
          const detail = check.errors.length ? '：' + check.errors.join('；').slice(0, 300) : '';
          result = { ok: false, error: 'Codex 会话导入未成功（' + check.summary + '）' + detail };
          event('✗ ' + email + '：' + result.error, 'error');
        } else {
          result = { ok: true, remoteAccountId: String(remoteId || '') };
          event('✓ ' + email + '：Codex 会话导入成功（' + check.summary + '）', 'success');
          await enforceAccountSettings(remoteId, settings, cfg);
        }
      } catch (e) {
        result = { ok: false, error: e.message };
        event('✗ ' + email + '：Codex 会话导入失败：' + e.message, 'error');
      }
      if (job) finishJobs([job], result, remoteId, cfg);
      results.push({ email, ok: result.ok, mode, error: result.error || '', remoteAccountId: String(remoteId || '') });
    }
    if (skipped.length) event('跳过 ' + skipped.length + ' 个没有 refresh_token 的账号', 'warning');
  }

  const succeeded = results.filter((r) => r.ok).length;
  event('导入结束：成功 ' + succeeded + '，失败 ' + (results.length - succeeded), succeeded === results.length ? 'success' : 'warning');
  return { mode, total: results.length, succeeded, failed: results.length - succeeded, results };
}

function exportsDir() {
  const dir = path.join(store.DATA_DIR, 'exports');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return dir;
}

function readExportFile(fileName) {
  const name = path.basename(String(fileName || ''));
  if (!/^sub2api.*\.json$/i.test(name)) throw new Error('导出文件名不合法');
  const full = path.join(exportsDir(), name);
  if (!fs.existsSync(full)) throw new Error('导出文件不存在：' + name);
  const doc = JSON.parse(fs.readFileSync(full, 'utf8'));
  return { name, doc };
}

/** 直接导入一份 sub2api 文档（如从粘贴 JSON 转换而来），走通用数据导入。 */
async function importDocument(doc, options = {}) {
  const cfg = assertConfig();
  let list = adapter.asArray(doc);
  if (!list.length) throw new Error('文档里没有可导入的账号');
  const jobs = makeJobs(list, 'data', options.sourceFile || 'pasted-json');
  let remoteId = '';
  let result;
  const deduped = [];

  // 去重：粘贴 JSON 转换导入同样检测 Sub2API 已有同名账号，避免重复。
  if (cfg.dedupeOnImport !== false && options.dedupe !== false) {
    try {
      const remote = await client.listExistingAccountNames(cfg);
      const before = list.length;
      list = list.filter((a) => {
        const email = String(adapter.accountEmail(a) || '').trim().toLowerCase();
        const exists = email && remote.byName.has(email);
        if (exists) deduped.push(email);
        return !exists;
      });
      if (deduped.length) event('去重：跳过 ' + deduped.length + ' 个已存在的账号：' + deduped.join('、'), 'warning');
    } catch (e) {
      event('去重检查失败（仍继续导入）：' + e.message, 'warning');
    }
  }

  if (!list.length) {
    if (deduped.length) {
      event('导入结束：全部账号已存在，跳过 ' + deduped.length + ' 个（未新建任何账号）', 'success');
      for (const j of jobs) {
        try { store.updateImportJob(j.id, { status: 'succeeded', error: '已存在，去重跳过' }); } catch {}
      }
      return { ok: true, mode: 'data', total: deduped.length, succeeded: deduped.length, failed: 0, deduped: deduped.length, error: '', results: deduped.map((e) => ({ email: e, ok: true, deduped: true, error: '' })) };
    }
    throw new Error('文档里没有可导入的账号');
  }

  // 用去重后的账号重建文档（data 接口需要 {exported_at,proxies,accounts} 结构）
  const importDoc = Object.assign({}, doc, { accounts: list });
  try {
    const response = await client.importData(applyAccountSettings(importDoc, accountSettings(cfg)), { skipDefaultGroupBind: cfg.skipDefaultGroupBind }, cfg);
    const check = client.checkImportResult(response, 'data');
    remoteId = client.extractRemoteId(response);
    if (!check.ok) {
      const detail = check.errors.length ? '：' + check.errors.join('；').slice(0, 300) : '';
      result = { ok: false, error: '粘贴 JSON 转换导入未成功（' + check.summary + '）' + detail };
      event('✗ ' + result.error, 'error');
    } else {
      result = { ok: true, remoteAccountId: String(remoteId || '') };
      event('✓ 粘贴 JSON 转换导入成功（' + check.summary + (deduped.length ? '，去重跳过 ' + deduped.length : '') + '）', 'success');
      await enforceAccountSettings(remoteId, accountSettings(cfg), cfg);
    }
  } catch (e) {
    result = { ok: false, error: e.message };
    event('✗ 粘贴 JSON 转换导入失败：' + e.message, 'error');
  }
  finishJobs(jobs.filter((j) => !deduped.includes(String(j.email || '').toLowerCase())), result, remoteId, cfg);
  for (const j of jobs) {
    if (deduped.includes(String(j.email || '').toLowerCase())) {
      try { store.updateImportJob(j.id, { status: 'succeeded', error: '已存在，去重跳过' }); } catch {}
    }
  }
  return { ok: result.ok, mode: 'data', total: list.length + deduped.length, succeeded: (result.ok ? list.length : 0) + deduped.length, failed: result.ok ? 0 : list.length, deduped: deduped.length, error: result.error || '', results: [{ email: jobs.map((j) => j.email).join(','), ok: result.ok, error: result.error || '' }] };
}

async function importFromFile(fileName, emails, options = {}) {
  const { name, doc } = readExportFile(fileName);
  const accounts = adapter.filterAccounts(doc, emails);
  if (!accounts.length) throw new Error('导出文件里没有匹配的账号');
  return importAccounts(accounts, Object.assign({}, options, { sourceFile: name }));
}

async function importFromLatest(emails, options = {}) {
  const files = fs.readdirSync(exportsDir())
    .filter((f) => /^sub2api.*\.json$/i.test(f))
    .map((f) => ({ f, m: fs.statSync(path.join(exportsDir(), f)).mtimeMs }))
    .sort((a, b) => b.m - a.m)
    .map((x) => x.f);
  if (!files.length) throw new Error('没有本机导出文件可导入');
  for (const f of files) {
    try {
      const { doc } = readExportFile(f);
      const accounts = adapter.filterAccounts(doc, emails);
      if (accounts.length) return importFromFile(f, emails, options);
    } catch {}
  }
  throw new Error('最近的导出文件里没有找到所选账号，请重新导出');
}

async function retryJob(id) {
  const job = store.getImportJob(String(id || ''));
  if (!job) throw new Error('找不到这条导入记录');
  if (!job.sourceFile) throw new Error('这条记录没有保留导出文件，无法直接重试；请重新导出并导入');
  return importFromFile(job.sourceFile, [job.email], { importMode: job.mode, isRetry: true });
}

module.exports = {
  setLogger, event, snapshot, config, runWithConfig, groupLabel, importAccounts, importDocument, importFromFile, importFromLatest, retryJob,
  remoteAccountStatus: (cfg) => client.remoteAccountStatus(cfg || config()),
};
