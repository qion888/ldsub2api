'use strict';

/**
 * Sub2API 管理 API 客户端。
 * 只做 HTTP / 鉴权 / 超时 / 错误归一化，不懂 ChatGPT 凭证结构。
 */

const DEFAULT_TIMEOUT = 15000;

function normalizeBaseUrl(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw) throw new Error('请填写 Sub2API 网站地址');
  let u;
  try { u = new URL(raw); } catch { throw new Error('Sub2API 网站地址不是合法的 URL'); }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    throw new Error('Sub2API 网站地址必须使用 HTTPS（本地 localhost 测试可用 http）');
  }
  if (u.username || u.password) throw new Error('Sub2API 网站地址不要带用户名或密码');
  return u.origin;
}

function resolveApiKey(cfg) {
  const c = cfg || {};
  const envName = String(c.apiKeyEnv || '').trim();
  const envKey = envName ? String(process.env[envName] || '').trim() : '';
  const key = envKey || String(c.apiKeyStored || '').trim();
  if (!key) {
    throw new Error(envName
      ? `未配置管理员密钥：请设置环境变量 ${envName}，或在设置页填写密钥`
      : '未配置管理员密钥：请在设置页填写');
  }
  return key;
}

function authHeaders(cfg, key) {
  if ((cfg && cfg.authMode) === 'jwt') return { Authorization: 'Bearer ' + key };
  return { 'x-api-key': key };
}

function redact(text, key) {
  let out = String(text == null ? '' : text);
  const k = String(key || '');
  if (k) out = out.split(k).join('admin-***');
  return out.slice(0, 600);
}

function normalizeError(status, data, key) {
  const code = data && (data.code || data.error || '');
  const msg = data && (data.message || data.msg || '');
  const map = {
    UNAUTHORIZED: '未提供认证信息',
    INVALID_ADMIN_KEY: '管理员密钥无效、已过期或被撤销',
    ADMIN_API_KEY_SCOPE_REQUIRED: '管理员密钥缺少该接口需要的权限（scope）',
    FORBIDDEN: '当前账号不是管理员或没有权限',
    ADMIN_COMPLIANCE_ACK_REQUIRED: 'Sub2API 后台尚未确认部署/运营合规承诺',
    ADMIN_KEY_CONFLICT: '密钥配置被并发修改，请重新读取后再保存',
  };
  const detail = map[code] || msg || code || 'HTTP ' + status;
  return new Error(redact(`${detail}${code && msg && code !== msg ? '（' + code + '）' : ''}`, key));
}

function isSuccess(data) {
  if (!data || typeof data !== 'object') return true;
  const code = data.code;
  return code === undefined || code === 0 || code === '0' || code === 'success' || code === 'OK';
}

async function request(method, apiPath, options = {}) {
  const cfg = options.cfg || {};
  const base = normalizeBaseUrl(cfg.baseUrl);
  const key = options.key || resolveApiKey(cfg);
  const timeout = Math.min(120000, Math.max(3000, parseInt(cfg.timeoutMs, 10) || DEFAULT_TIMEOUT));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const headers = Object.assign({ Accept: 'application/json' }, authHeaders(cfg, key));
  const init = { method, headers, signal: controller.signal };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  try {
    const res = await fetch(base + apiPath, init);
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!res.ok || !isSuccess(data)) throw normalizeError(res.status, data, key);
    return data && data.data !== undefined ? data.data : data;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('请求 Sub2API 超时（' + timeout + 'ms）');
    if (e && e.message && /^https?:/i.test(e.message)) throw new Error(redact(e.message, key));
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeList(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value.items)) return value.items;
  if (Array.isArray(value.groups)) return value.groups;
  if (Array.isArray(value.accounts)) return value.accounts;
  return [];
}

function encodeQuery(params) {
  const pairs = [];
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    pairs.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
  }
  return pairs.length ? '?' + pairs.join('&') : '';
}

function normalizePage(value) {
  if (Array.isArray(value)) return { items: value, total: value.length, page: 1, pageSize: value.length, pages: 1 };
  const data = value && typeof value === 'object' ? value : {};
  return {
    items: normalizeList(data),
    total: Number(data.total) || 0,
    page: Number(data.page) || 1,
    pageSize: Number(data.page_size || data.pageSize) || 0,
    pages: Number(data.pages) || 0,
  };
}

async function listAccounts(cfg, params = {}) {
  const query = encodeQuery({
    page: params.page || 1,
    page_size: params.pageSize || params.page_size || 50,
    sort_by: params.sortBy || 'name',
    sort_order: params.sortOrder || 'asc',
    lite: params.lite === true ? 1 : undefined,
    search: params.search,
    platform: params.platform,
    type: params.type,
    status: params.status,
    group: params.group,
    privacy_mode: params.privacyMode,
  });
  return normalizePage(await request('GET', '/api/v1/admin/accounts' + query, { cfg }));
}

async function getAccount(id, cfg) {
  return request('GET', '/api/v1/admin/accounts/' + encodeURIComponent(String(id)), { cfg });
}

async function updateAccount(id, patch, cfg) {
  return request('PUT', '/api/v1/admin/accounts/' + encodeURIComponent(String(id)), { cfg, body: patch });
}

async function accountAction(id, action, cfg, body) {
  const allowed = ['schedulable', 'clear-error', 'clear-rate-limit', 'recover-state', 'reset-quota', 'refresh', 'test', 'models/sync-upstream'];
  if (!allowed.includes(action)) throw new Error('不支持的账号操作：' + action);
  return request('POST', '/api/v1/admin/accounts/' + encodeURIComponent(String(id)) + '/' + action, {
    cfg,
    body: body === undefined ? undefined : body,
  });
}

async function bulkUpdate(ids, patch, cfg) {
  return request('POST', '/api/v1/admin/accounts/bulk-update', {
    cfg,
    body: Object.assign({ account_ids: ids.map(Number).filter((n) => Number.isFinite(n)) }, patch || {}),
  });
}

async function listProxies(cfg, params = {}) {
  const query = encodeQuery({
    page: params.page || 1,
    page_size: params.pageSize || params.page_size || 100,
    search: params.search,
  });
  return normalizePage(await request('GET', '/api/v1/admin/proxies' + query, { cfg }));
}

async function listGroups(cfg) {
  const data = await request('GET', '/api/v1/admin/groups/all', { cfg });
  return normalizeList(data).map((g) => ({
    id: Number(g.id || g.group_id || 0),
    name: String(g.name || g.groupName || ('分组 ' + (g.id || ''))),
    platform: String(g.platform || ''),
    status: String(g.status || ''),
  })).filter((g) => g.id > 0);
}

async function testConnection(cfg) {
  const key = resolveApiKey(cfg);
  const accounts = await request('GET', '/api/v1/admin/accounts?page=1&page_size=1', { cfg, key });
  let groups = [];
  let groupError = '';
  try { groups = await listGroups(cfg); } catch (e) { groupError = redact(e.message, key); }
  return {
    ok: true,
    baseUrl: normalizeBaseUrl(cfg.baseUrl),
    accountsTotal: Number(accounts && accounts.total) || 0,
    groups: groups.length,
    groupPreview: groups.slice(0, 12),
    groupError,
  };
}

/**
 * 降智测试：调用 Sub2API 的账号测试端点（SSE），给账号发一条 prompt 并汇总返回内容。
 * Sub2API 后台测试接口 POST /api/v1/admin/accounts/:id/test 返回 SSE：
 *   data: {"type":"test_start","model":"..."}
 *   data: {"type":"content","text":"..."}
 *   data: {"type":"test_complete","success":true}
 *   data: {"type":"error","error":"..."}
 * 这里读取完整流并汇总为结构化结果，前端拿到后渲染成结果卡片。
 */
async function testAccountStream(id, options = {}, cfg) {
  const started = Date.now();
  const base = normalizeBaseUrl((cfg || {}).baseUrl);
  const key = resolveApiKey(cfg || {});
  const timeout = Math.min(120000, Math.max(5000, parseInt((cfg || {}).timeoutMs, 10) || 30000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const headers = Object.assign({ Accept: 'text/event-stream' }, authHeaders(cfg, key), { 'Content-Type': 'application/json' });
  const body = {};
  if (options.prompt) body.prompt = String(options.prompt);
  if (options.modelId) body.model_id = String(options.modelId);
  if (options.mode) body.mode = String(options.mode);
  let text = '';
  let success = false;
  let errorMsg = '';
  let model = '';
  let tokenInfo = '';
  try {
    const res = await fetch(base + '/api/v1/admin/accounts/' + encodeURIComponent(String(id)) + '/test', {
      method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) {
      let detail = 'HTTP ' + res.status;
      try { const j = JSON.parse(raw); detail = (j.message || j.msg || j.error || j.code || detail); } catch {}
      throw new Error(redact(detail, key));
    }
    // 解析 SSE：按空行分段，每段取 data: 行
    for (const block of raw.split(/\r?\n\r?\n/)) {
      let payload = '';
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('data:')) payload += line.slice(5).trimStart();
      }
      if (!payload) continue;
      let ev;
      try { ev = JSON.parse(payload); } catch { continue; }
      const type = String(ev.type || '');
      if (type === 'content') text += String(ev.text || '');
      else if (type === 'test_start') model = String(ev.model || '');
      else if (type === 'test_complete') success = success || ev.success === true;
      else if (type === 'error') errorMsg = String(ev.error || '');
      else if (type === 'status') { if (ev.status) tokenInfo = String(ev.status); }
      if (ev.data && typeof ev.data === 'object') {
        // 兼容把 token 用量塞在 data 里的实现
        try {
          const d = ev.data;
          if (d.usage || d.tokens || d.token) tokenInfo = JSON.stringify(d.usage || d.tokens || d.token);
        } catch {}
      }
      // JSON 错误响应（非 SSE）
      if (!type && (ev.message || ev.error)) errorMsg = String(ev.error || ev.message || '');
    }
    if (errorMsg && !success) return { ok: false, text: text.trim(), error: redact(errorMsg, key), success: false, model, tokenInfo, elapsedMs: Date.now() - started };
    return { ok: true, text: text.trim(), success: true, model, tokenInfo, elapsedMs: Date.now() - started };
  } catch (e) {
    if (e && e.name === 'AbortError') e = new Error('测试超时（' + timeout + 'ms）');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** 获取账号可用测试模型列表：GET /api/v1/admin/accounts/:id/models */
async function listAccountModels(id, cfg) {
  const data = await request('GET', '/api/v1/admin/accounts/' + encodeURIComponent(String(id)) + '/models', { cfg });
  const list = Array.isArray(data) ? data : (data && (data.models || data.items || data.data)) || [];
  return (list || []).map((m) => ({
    id: String(m && (m.id || m.model_id || m.name) || ''),
    displayName: String(m && (m.display_name || m.displayName || m.name || m.id) || ''),
  })).filter((m) => m.id);
}

async function importData(doc, options = {}, cfg) {
  return request('POST', '/api/v1/admin/accounts/data', {
    cfg,
    body: {
      data: doc,
      skip_default_group_bind: !!options.skipDefaultGroupBind,
    },
  });
}

function buildCodexSessionPayload(account, options = {}) {
  const credentials = (account && account.credentials) || {};
  const email = String(credentials.email || (account && account.name) || '');
  // Sub2API 的 /import/codex-session 期望 content 是「顶层就带 access_token」的 session JSON
  // （如 Codex auth.json：{access_token, refresh_token, id_token, chatgpt_account_id, ...}），
  // 不是 {platform,type,credentials:{...}} 这种嵌套文档。后者会被判「缺少 accessToken/access_token」，
  // 但接口仍返回 HTTP 200 + failed:1 —— 曾导致「显示成功但账号没进 sub2api」的假成功。
  // 这里把凭证字段提到顶层；不传 expires_at，让 sub2api 从 access_token(JWT) 自行解析过期时间，
  // 避免旧的毫秒时间戳被误判为已过期。
  const flat = {};
  const copy = (to, from) => {
    const v = credentials[to] !== undefined && credentials[to] !== null && credentials[to] !== ''
      ? credentials[to] : credentials[from];
    if (v !== undefined && v !== null && v !== '') flat[to] = v;
  };
  // sub2api 首选 snake_case；这些字段在它的 normalizeCodexImportEntry 里都是顶层可读的。
  copy('access_token', 'accessToken');
  copy('refresh_token', 'refreshToken');
  copy('id_token', 'idToken');
  copy('email', 'email');
  copy('chatgpt_account_id', 'chatgptAccountId');
  copy('chatgpt_user_id', 'chatgptUserId');
  copy('account_id', 'accountId');
  copy('organization_id', 'orgId');
  copy('plan_type', 'planType');
  copy('auth_provider', 'authProvider');
  copy('client_id', 'clientId');
  const content = JSON.stringify(flat);
  const payload = {
    content,
    name: String(options.name || email || 'ChatGPT Account'),
    group_ids: (options.groupIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0),
    update_existing: options.updateExisting !== false,
    proxy_mode: options.proxyMode === 'bound' ? 'bound' : 'direct',
  };
  if (payload.proxy_mode === 'bound' && Number(options.proxyId) > 0) payload.proxy_id = Number(options.proxyId);
  if (Number.isInteger(options.priority) && options.priority >= 0 && options.priority <= 100) {
    payload.priority = options.priority;
  }
  if (Number.isInteger(options.concurrency) && options.concurrency >= 1 && options.concurrency <= 100) {
    payload.concurrency = options.concurrency;
  }
  return payload;
}

async function importCodexSession(account, options = {}, cfg) {
  return request('POST', '/api/v1/admin/accounts/import/codex-session', {
    cfg,
    body: buildCodexSessionPayload(account, options),
  });
}

/**
 * 刷新额度采样（向上游查询并持久化快照，只读、不消耗重置卡）。
 * Sub2API 账号页的「查询」和「次数」按钮共用此接口：
 *  - 用量窗口读 5h/7d 用量与采样时间
 *  - 重置次数卡读 rate_limit_reset_credits.available_count 与点数
 * 掉授权时这里会返回 401 —— 这正是主动感知账号失效的信号。
 */
async function refreshQuota(id, cfg) {
  return request('POST', '/api/v1/admin/openai/accounts/' + encodeURIComponent(String(id)) + '/quota/refresh', { cfg });
}

async function remoteAccountStatus(cfg) {
  return request('GET', '/api/v1/admin/accounts?lite=1&page=1&page_size=100', { cfg });
}

/**
 * 拉取 Sub2API 远端账号，按账号名（通常就是邮箱）建索引，用于导入前去重。
 * 返回 { byName: Map<lowername, {id,name,status}>, names: string[] }。
 */
async function listExistingAccountNames(cfg) {
  const r = await listAccounts(cfg, { page: 1, pageSize: 200, lite: true });
  const items = normalizeList(r);
  const byName = new Map();
  for (const a of items) {
    const name = String(a && a.name || '').trim().toLowerCase();
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, { id: a.id, name: a.name, status: a.status, platform: a.platform, type: a.type });
  }
  return { byName, names: Array.from(byName.keys()) };
}

/**
 * 校验导入接口「业务层」是否真的成功。
 * sub2api 的 /accounts/data 与 /import/codex-session 在账号校验失败时仍返回 HTTP 200 + code=0，
 * 只在响应体里用 account_failed / failed / errors 标记失败。只看 HTTP 会误报「成功但没账号」。
 * 返回 { ok, created, updated, failed, errors:[string], summary }。
 */
function checkImportResult(response, mode) {
  const r = response || {};
  if (mode === 'codex-session') {
    const created = Number(r.created) || 0;
    const updated = Number(r.updated) || 0;
    const failed = Number(r.failed) || 0;
    const skipped = Number(r.skipped) || 0;
    const errors = [];
    for (const e of (Array.isArray(r.errors) ? r.errors : [])) errors.push(String(e && e.message || e));
    for (const it of (Array.isArray(r.items) ? r.items : [])) {
      if (it && it.action === 'failed' && it.message) errors.push(String(it.message));
    }
    const ok = (created + updated) > 0 && failed === 0;
    const summary = '新建 ' + created + '，更新 ' + updated + (skipped ? '，跳过 ' + skipped : '') + '，失败 ' + failed;
    return { ok, created, updated, failed, skipped, errors, summary };
  }
  // data 模式
  const created = Number(r.account_created) || 0;
  const failed = Number(r.account_failed) || 0;
  const errors = [];
  for (const e of (Array.isArray(r.errors) ? r.errors : [])) {
    errors.push(String((e && (e.message || e.name)) || e));
  }
  const ok = created > 0 && failed === 0;
  const summary = '新建 ' + created + '，失败 ' + failed;
  return { ok, created, failed, errors, summary };
}

function extractRemoteId(response) {
  if (!response) return '';
  if (typeof response === 'number') return response;
  if (typeof response === 'string') return response;
  if (response.id) return response.id;
  if (response.account_id) return response.account_id;
  if (response.accountId) return response.accountId;
  if (Array.isArray(response)) return response.map(extractRemoteId).filter(Boolean).join(',');
  if (response.accounts) return extractRemoteId(response.accounts);
  if (response.created && Array.isArray(response.created)) return extractRemoteId(response.created);
  if (response.results) return extractRemoteId(response.results);
  return '';
}

module.exports = {
  normalizeBaseUrl, resolveApiKey, redact, request, encodeQuery, normalizeList, normalizePage,
  listGroups, testConnection, listAccounts, getAccount, updateAccount, accountAction, bulkUpdate, listProxies,
  importData, importCodexSession, buildCodexSessionPayload, checkImportResult, listExistingAccountNames, refreshQuota, remoteAccountStatus, extractRemoteId, testAccountStream, listAccountModels,
};
