'use strict';

/**
 * 本地控制台（只监听 127.0.0.1:8787）。
 * 网页界面：http://127.0.0.1:8787
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const { runPhase1, runCodexLink, runCodexStandalone, captureWebSession, captureCodexOAuth, runCodexOAuthOnPage, sendChatMessage, chatProbeWithToken } = require('./lib/automation');
const totp = require('./lib/totp');
const store = require('./lib/store');
const sub2apiConv = require('./lib/sub2api');
const sessionConverter = require('./lib/session-converter');
const sub2apiClient = require('./lib/sub2api-client');
const importService = require('./services/import-service');
const accountsService = require('./services/sub2api-accounts-service');
const oauthLib = require('./lib/oauth');
const { parseAccountLines } = require('./lib/parse');
const { sleep } = require('./lib/util');
const { createMigrationApi, legacyBusy } = require('./lib/migrationApi');
const browserActions = require('./lib/migrationBrowser');

const PORT = Number(process.env.PORT || 8787);
const HOST = '127.0.0.1';
const PUBLIC = path.join(__dirname, 'public');

// 让访问 Sub2API 的请求绕过代理：Node 的 --use-env-proxy 会让 fetch 走 HTTP_PROXY，
// 但 Sub2API 通常是国内/内网地址，走代理反而连不上（"fetch failed"）。
// 换 token（auth.openai.com）仍需走代理出海，所以不能用全局关闭，只能按域名豁免。
// 运行时改 NO_PROXY 对 undici 的 EnvHttpProxyAgent 生效（已实测）。
function addNoProxyHost(baseUrl) {
  try {
    if (!baseUrl) return;
    const host = new URL(baseUrl).hostname;
    if (!host) return;
    const existing = String(process.env.NO_PROXY || process.env.no_proxy || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!existing.includes(host)) {
      const next = existing.concat([host]).join(',');
      process.env.NO_PROXY = next;
      process.env.no_proxy = next;
    }
  } catch {}
}
try {
  const settingsPath = path.join(__dirname, 'data', 'settings.json');
  if (fs.existsSync(settingsPath)) {
    const cfg = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    addNoProxyHost(cfg && cfg.sub2api && cfg.sub2api.baseUrl);
  }
} catch {}

const STEP_NAMES = ['login', 'security', 'mfa', 'save', 'logoutother', 'codex'];

const S = {
  id: null,
  phase: 'idle', // idle | phase1 | ready | codex | done | error | cancelled | queue
  steps: Object.fromEntries(STEP_NAMES.map((k) => [k, 'pending'])),
  logs: [],
  email: '',
  newSecret: '',
  otpauth: '',
  codexCallback: '',
  error: '',
  browser: null,
  context: null,
  page: null,
  startedAt: 0,
  ctl: null,
  exportCtl: null, // 当前登录/导出任务的 ctl，供取消时强制关闭浏览器中断卡住操作
  codexAccount: '',
  // 队列（持久化在 data/queue.json）：
  // { running, stopRequested, items:[{id,email,password,secret,status,step,error,newSecret,addedAt}] }
  queue: null,
  currentItem: null,
  codexBusy: false,
  sub2ExportBusy: false,
  phoneBusy: false,
  phoneEmail: '',
  phoneError: '',
  phoneDoneAt: 0,
  deadline: 0, // 单账号「待回传」倒计时截止时间（ms）
};

// 队列并发池：槽位上限来自设置 data/settings.json 的 queueSlots（默认 5）。
// 槽位状态：running（改2FA中）→ ready（待回传，倒计时保留浏览器）→ codex（正在回传）→ 关闭后抽新号。
// 倒计时结束（默认 30 分钟）→ 自动关闭该槽位浏览器并释放槽位。
const Q = { workers: [] };
// Windows 登录失败计数接近阈值时暂停抽号，等计数清零后自动继续
let guardPauseUntil = 0;
let guardPauseTimer = null;
function pauseQueueForWindowsGuard(waitMs) {
  guardPauseUntil = Date.now() + waitMs;
  if (guardPauseTimer) clearTimeout(guardPauseTimer);
  guardPauseTimer = setTimeout(() => {
    guardPauseTimer = null; guardPauseUntil = 0;
    const q = queueObj();
    if (q.running && !q.stopRequested) { pushLog('Windows 登录失败计数等待结束，队列继续抽取账号…'); fillQueueSlots(); }
  }, waitMs + 800);
  if (guardPauseTimer.unref) guardPauseTimer.unref();
}
function queueLimit() {
  return parseInt(store.loadSettings().queueSlots, 10) || 5;
}
function keepAliveMs() {
  return (parseInt(store.loadSettings().keepAliveMinutes, 10) || 30) * 60000;
}
function exportLimit() {
  return parseInt(store.loadSettings().exportSlots, 10) || 5;
}

// ---- 「待回传/待导出」保留倒计时：到点自动关闭浏览器并释放槽位 ----
function clearSingleDeadline() {
  if (S._deadlineTimer) { clearTimeout(S._deadlineTimer); S._deadlineTimer = null; }
  S.deadline = 0;
}
function armSingleDeadline() {
  clearSingleDeadline();
  S.deadline = Date.now() + keepAliveMs();
  S._deadlineTimer = setTimeout(async () => {
    if (S.phase !== 'ready') return;
    pushLog('保留倒计时结束：自动关闭浏览器（' + S.email + '；2FA 已改好，可稍后重新登录做回传/导出）');
    S.phase = 'expired';
    S.deadline = 0;
    await cleanupBrowser();
  }, keepAliveMs());
}
function armWorkerDeadline(w) {
  if (w._timer) clearTimeout(w._timer);
  if (!w.deadline) return;
  const wait = Math.max(0, w.deadline - Date.now());
  w._timer = setTimeout(async () => {
    if (!Q.workers.includes(w)) return;
    if (w.status === 'running' || w.status === 'codex') { w.deadline = Date.now() + 5000; armWorkerDeadline(w); return; }
    pushLog('[槽位' + w.slot + '] 保留倒计时结束：自动关闭浏览器并释放槽位（' + w.email + '）');
    if (w.item) {
      if (w.item.status !== 'failed') { w.item.status = 'expired'; w.item.step = 'expired'; }
      w.item.deadline = 0; w.item.slot = 0;
    }
    await closeQueueWorker(w);
    persistQueue();
    fillQueueSlots();
    maybeFinishQueue();
  }, wait);
}

// 内嵌浏览器画面：按槽位缓存截图（JPEG），同一时间只允许一张截图在跑。
const frameCache = new Map();

function queueObj() {
  if (!S.queue) {
    const q = store.loadQueue();
    q.items = (q.items || []).map((x) => {
      if (x.status === 'running') { x.status = 'pending'; x.step = ''; x.slot = 0; }
      else if (x.status === 'codex' || x.status === 'done') x.status = 'waiting';
      // 进程重启后，浏览器都没了：等待回传的槽位已不存在 → 标记为「已过期（未回传）」，可重新加入
      if (x.status === 'waiting' || x.status === 'exporting') { x.status = 'expired'; x.step = 'expired'; x.slot = 0; x.deadline = 0; }
      x.slot = 0; x.deadline = 0;
      return x;
    });
    q.running = false;
    q.stopRequested = false;
    S.queue = q;
  }
  return S.queue;
}

function persistQueue() {
  try { store.saveQueue({ items: S.queue.items }); } catch {}
}

// 日志来源分类：各任务入口用 setLogSource 标记当前来源，pushLog/sub2Event 自动带上。
// 前端据此给日志显示彩色标签并可筛选，区分 2FA修改/批量2FA/单账号登录/批量登录/导出/复活/Codex回传。
let LOG_SOURCE = 'system';
const LOG_SOURCE_LABEL = {
  system: '系统', '2fa': '改2FA', '2fa-batch': '批量2FA',
  login: '登录', 'login-batch': '批量登录', export: '导出',
  revive: '复活', codex: 'Codex回传', phone: '手机验证', import: '导入',
};
function setLogSource(source) { LOG_SOURCE = String(source || 'system'); }
function pushLog(msg, source) {
  const line = { t: new Date().toISOString(), msg: String(msg), source: source || LOG_SOURCE };
  S.logs.push(line);
  if (S.logs.length > 600) S.logs.splice(0, S.logs.length - 600);
  console.log('[log][' + line.source + ']', line.msg);
}

/** 运行日志：按来源筛选 + 可配置最大条数（供 LDXP 运行日志页使用）。 */
function handleLogs(req, res, u) {
  const limit = Math.max(1, Math.min(2000, Number(u.query.limit || 200) || 200));
  const source = String(u.query.source || '');
  let lines = S.logs;
  if (source) lines = lines.filter((line) => line && line.source === source);
  lines = lines.slice(-limit);
  json(res, 200, { ok: true, total: S.logs.length, lines, sources: LOG_SOURCE_LABEL });
}

function makeCtl() {
  return {
    attempts: new Map(),
    codeProvider: null,
    browser: null,
    log: (m) => pushLog(m),
    step: (name, v) => {
      if (S.steps[name] !== undefined) S.steps[name] = v;
      if (v === 'active' && S.currentItem) { S.currentItem.step = name; persistQueue(); }
      pushLog('STEP ' + name + ' -> ' + v);
    },
  };
}

function makeWorkerCtl(w) {
  return {
    attempts: new Map(),
    codeProvider: null,
    browser: null,
    log: (m) => pushLog('[槽位' + w.slot + '] ' + m),
    step: (name, v) => {
      if (v === 'active') { w.item.step = name; persistQueue(); }
      pushLog('[槽位' + w.slot + '] STEP ' + name + ' -> ' + v);
    },
  };
}

function freeWorkerSlot() {
  const lim = queueLimit();
  for (let i = 1; i <= lim; i++) if (!Q.workers.some((w) => w.slot === i)) return i;
  return 0;
}
function workerBySlot(slot) {
  return Q.workers.find((w) => w.slot === Number(slot)) || null;
}
function workerByEmail(email) {
  const key = String(email || '').toLowerCase();
  return Q.workers.find((w) => String(w.email || '').toLowerCase() === key) || null;
}

function queueSummary() {
  const q = queueObj();
  const items = q.items || [];
  const cnt = { pending: 0, running: 0, waiting: 0, codex: 0, consumed: 0, failed: 0, expired: 0, returned: 0 };
  for (const it of items) { if (cnt[it.status] !== undefined) cnt[it.status]++; else cnt.pending++; }
  return {
    running: !!q.running, stopRequested: !!q.stopRequested,
    limit: queueLimit(), active: Q.workers.length,
    guardPauseUntil: guardPauseUntil || 0,
    total: items.length,
    pending: cnt.pending, inProgress: cnt.running, waiting: cnt.waiting,
    codex: cnt.codex, consumed: cnt.consumed, failed: cnt.failed, expired: cnt.expired, returned: cnt.returned,
    workers: Q.workers.map((w) => ({ slot: w.slot, email: w.email, status: w.status, error: w.error || '', itemId: w.itemId,
      deadline: w.deadline || 0, remainingMs: w.deadline ? Math.max(0, w.deadline - Date.now()) : 0,
      url: (() => { try { const pg = w.page || (w.ctl && w.ctl.page); return pg ? pg.url() : ''; } catch { return ''; } })() })),
    items: items.map((it) => ({
      id: it.id, email: it.email, status: it.status, step: it.step || '', error: it.error || '',
      newSecret: it.newSecret || '', addedAt: it.addedAt || '', slot: it.slot || 0,
      deadline: it.deadline || 0, remainingMs: it.deadline ? Math.max(0, it.deadline - Date.now()) : 0,
      via: it.via || '',
    })),
  };
}

function snapshot() {
  const qs = store.quotaState();
  return {
    id: S.id, phase: S.phase, steps: S.steps, logs: S.logs.slice(-200),
    email: S.email, newSecret: S.newSecret, otpauth: S.otpauth,
    codexCallback: S.codexCallback, error: S.error, startedAt: S.startedAt,
    codexBusy: !!S.codexBusy,
    sub2ExportBusy: !!S.sub2ExportBusy,
    phoneVerify: { busy: !!S.phoneBusy, email: S.phoneEmail || '', error: S.phoneError || '', doneAt: S.phoneDoneAt || 0 },
    browserOpen: browserIsOpen(),
    url: (() => { try { return S.page ? S.page.url() : ''; } catch { return ''; } })(),
    queue: queueSummary(),
    codexAccount: S.codexAccount,
    deadline: S.deadline || 0,
    remainingMs: S.deadline ? Math.max(0, S.deadline - Date.now()) : 0,
    limits: limitsSnapshot(),
    export: exportSnapshot(),
    // 兼容旧字段（已不再作为门槛）：仅表示「已改 2FA / 曾经回传或导出」
    quota: {
      availableCount: qs.available.length,
      usedCount: qs.used.length,
      available: qs.available.map((a) => ({ email: a.email, twofaChangedAt: a.twofaChangedAt })),
      used: qs.used.map((a) => ({ email: a.email, quotaUsedAt: a.quotaUsedAt })),
    },
  };
}

function limitsSnapshot() {
  const st = store.loadSettings();
  return { queueSlots: st.queueSlots, exportSlots: st.exportSlots, keepAliveMinutes: st.keepAliveMinutes };
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.once('aborted', () => reject(new Error('请求中止')));
    req.on('data', (c) => (data += c));
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); } });
  });
}

function serveStatic(res, file) {
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) { res.writeHead(404); res.end('not found'); return; }
  const ext = path.extname(full).toLowerCase();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
}

async function cleanupBrowser() {
  try { if (S.browser) await S.browser.close(); } catch {}
  try { if (S.ctl && S.ctl.browser) await S.ctl.browser.close(); } catch {}
  // 登录/导出任务的浏览器在局部 ctl 里；关闭它才能中断卡住的页面操作（如 mfa-choice 空转）。
  try { if (S.exportCtl && S.exportCtl.browser) await S.exportCtl.browser.close(); } catch {}
  S.browser = null; S.context = null; S.page = null; S.ctl = null; S.exportCtl = null;
  frameCache.clear();
}

function browserAlive(b) {
  try { return !!(b && typeof b.isConnected === 'function' ? b.isConnected() : b); } catch { return false; }
}

function browserIsOpen() {
  return browserAlive(S.browser) || browserAlive(S.ctl && S.ctl.browser) ||
    Q.workers.some((w) => browserAlive(w.browser) || browserAlive(w.ctl && w.ctl.browser));
}

/**
 * 出错时把报错里带的 browser/context/page 接回全局状态。
 * 探索阶段：流程没走到最后一步就失败时，浏览器保持打开，留给人工查看/接手。
 */
function retainBrowser(e) {
  const ctl = S.ctl || {};
  const b = (e && e.browser) || ctl.browser;
  if (browserAlive(b)) S.browser = b;
  const c = (e && e.context) || ctl.context;
  if (c) S.context = c;
  const p = (e && e.page) || ctl.page;
  if (p) S.page = p;
}

function retainWorkerBrowser(w, e) {
  const ctl = w.ctl || {};
  const b = (e && e.browser) || ctl.browser || w.browser;
  if (browserAlive(b)) w.browser = b;
  const c = (e && e.context) || ctl.context || w.context;
  if (c) w.context = c;
  const p = (e && e.page) || ctl.page || w.page;
  if (p) w.page = p;
}

/** 关闭并移除一个队列槽位；只动这个槽位自己的浏览器，不影响其他槽位。 */
async function closeQueueWorker(w) {
  if (w._timer) { clearTimeout(w._timer); w._timer = null; }
  try { if (w.browser) await w.browser.close(); } catch {}
  try { if (w.ctl && w.ctl.browser && w.ctl.browser !== w.browser) await w.ctl.browser.close(); } catch {}
  Q.workers = Q.workers.filter((x) => x !== w);
  frameCache.delete(String(w.slot));
  frameCache.delete(w.slot);
  if (w.item && w.item.slot === w.slot) { w.item.slot = 0; persistQueue(); }
}

async function resetAll() {
  clearSingleDeadline();
  for (const w of [...Q.workers]) await closeQueueWorker(w);
  await cleanupBrowser();
  S.id = null; S.phase = 'idle';
  for (const k of STEP_NAMES) S.steps[k] = 'pending';
  S.logs = []; S.email = ''; S.newSecret = ''; S.otpauth = ''; S.codexCallback = ''; S.error = ''; S.startedAt = 0;
  S.creds = null;
  S.currentItem = null;
  S.codexAccount = '';
}

function queueRunning() {
  return !!(S.queue && S.queue.running);
}

// ---------------- 长期设置：2FA 网站 ----------------

function settingsSnapshot() {
  return store.settingsForUi();
}

async function handleSettingsSave(req, res) {
  const b = await readBody(req);
  const patch = {
    twofaSiteUrl: b.twofaSiteUrl !== undefined ? String(b.twofaSiteUrl).trim() : undefined,
    siteEmail: b.siteEmail !== undefined ? String(b.siteEmail).trim() : undefined,
    sitePassword: b.sitePassword !== undefined ? String(b.sitePassword) : undefined,
    queueSlots: b.queueSlots !== undefined ? b.queueSlots : undefined,
    exportSlots: b.exportSlots !== undefined ? b.exportSlots : undefined,
    keepAliveMinutes: b.keepAliveMinutes !== undefined ? b.keepAliveMinutes : undefined,
    dumbTest: b.dumbTest !== undefined ? b.dumbTest : undefined,
  };
  if (b.sub2api && typeof b.sub2api === 'object') {
    const s = Object.assign({}, b.sub2api);
    // 前端留空表示保留原密钥；显式传 __CLEAR__ 才会清除。
    if (s.apiKeyStored === '__CLEAR__') s.apiKeyStored = '';
    else if (s.apiKeyStored !== undefined && !String(s.apiKeyStored).trim()) delete s.apiKeyStored;
    if (s.apiKeyMasked !== undefined) delete s.apiKeyMasked;
    patch.sub2api = s;
  }
  const cur = store.saveSettings(patch);
  if (patch.sub2api && patch.sub2api.baseUrl) addNoProxyHost(patch.sub2api.baseUrl);
  json(res, 200, { ok: true, settings: store.settingsForUi() });
}

// ---------------- 单账号 ----------------

async function handleStart(req, res) {
  setLogSource('2fa');
  const b = await readBody(req);
  const email = String(b.email || '').trim();
  const password = String(b.password || '');
  const oldSecret = String(b.oldSecret || '').trim();
  const st = store.loadSettings();
  const useSite = b.useTwofaSite !== undefined ? !!b.useTwofaSite : true;
  const twofaSiteUrl = String(b.twofaSiteUrl || '').trim() || (useSite ? st.twofaSiteUrl : '');
  const siteEmail = String(b.siteEmail || '').trim() || (useSite ? st.siteEmail : '');
  const sitePassword = String(b.sitePassword || '') || (useSite ? st.sitePassword : '');

  if (!email || !password) return json(res, 400, { error: '请填写账号（邮箱）和密码' });

  const oldSecretNorm = oldSecret ? totp.normalizeSecret(oldSecret) : '';
  if (!oldSecretNorm && !twofaSiteUrl) {
    return json(res, 400, { error: '请填写当前的 2FA 密钥，或填写 2FA 网站地址。' });
  }
  if (oldSecretNorm) {
    try { totp.generate(oldSecretNorm); } catch (e) { return json(res, 400, { error: '当前 2FA 密钥无效：' + e.message }); }
  }

  if (S.phase === 'phase1' || S.phase === 'codex') return json(res, 409, { error: '当前有任务在进行，请稍候或先取消。' });
  if (queueRunning()) return json(res, 409, { error: '队列正在执行，请等它结束或先停止。' });
  if (S.sub2ExportBusy) return json(res, 409, { error: '正在导出 sub2api JSON，请稍候。' });
  if (Q.workers.length) return json(res, 409, { error: '队列还有 ' + Q.workers.length + ' 个活跃浏览器槽位（等待回传或出错保留）；请使用队列或先点「取消并关闭浏览器（手动）」。' });

  await resetAll();

  // 把「邮箱 + 密码 + 当前密钥」记进本地仓库
  try { store.addOrUpdate({ email, password, secret: oldSecretNorm || undefined }); } catch {}

  S.id = 't' + Date.now().toString(36);
  S.phase = 'phase1';
  S.email = email;
  S.newSecret = '';
  S.otpauth = '';
  S.startedAt = Date.now();
  S.logs = [];
  S.ctl = makeCtl();

  pushLog('开始：' + email + '（登录成功后通过 mfa/enroll 生成并激活新 TOTP；旧验证器会在新验证器激活后自动被替换）');

  S.creds = { email, password, secret: oldSecretNorm, twofaSiteUrl, siteEmail, sitePassword };

  const releasePhase = migration.enterLegacy();
  (async () => {
    try {
      const r = await runPhase1(S.creds, S.ctl);
      S.browser = r.browser; S.context = r.context; S.page = r.page;
      S.newSecret = r.newSecret;
      S.otpauth = store.buildOtpauth(email, S.newSecret);
      S.phase = 'ready';
      armSingleDeadline();
      pushLog('第一阶段完成 ✅ 浏览器保留 ' + store.loadSettings().keepAliveMinutes + ' 分钟倒计时（到点自动关闭）；可去 Codex 回传，或直接到 sub2api 导出。');
    } catch (e) {
      retainBrowser(e);
      S.error = e.message;
      S.phase = 'error';
      pushLog('出错：' + e.message);
      if (browserIsOpen()) {
        pushLog('浏览器保持打开（停在出错页面）—— 可手动查看/操作；确认结束后点「取消并关闭浏览器」。');
      }
    }
  })().finally(releasePhase);

  json(res, 200, { ok: true, id: S.id });
}

// ---------------- 队列 ----------------

const QUEUE_ID = () => 'q' + Math.random().toString(36).slice(2, 10);

async function handleQueueAdd(req, res) {
  const b = await readBody(req);
  const text = String(b.text || '');
  const parsed = parseAccountLines(text);
  if (!parsed.items.length) {
    return json(res, 400, { error: '没有可解析的账号行。每行格式：邮箱----密码----2FA密钥（没密钥时可只写 邮箱----密码，用 2FA 网站取码）' });
  }

  const q = queueObj();
  // 已结束（回传/导出/失败/过期）的同名账号允许重新加入队列（取代旧记录），等待中/进行中的算重复
  const known = new Map();
  for (const x of q.items) known.set(String(x.email || '').toLowerCase(), x);
  let added = 0, dup = 0, replaced = 0;
  for (const it of parsed.items) {
    const key = it.email.toLowerCase();
    const prev = known.get(key);
    if (prev && !['consumed', 'failed', 'expired', 'returned'].includes(prev.status)) { dup++; continue; }
    if (prev) { q.items = q.items.filter((x) => x !== prev); replaced++; }
    q.items.push({
      id: QUEUE_ID(), email: it.email, password: it.password,
      secret: it.secret ? totp.normalizeSecret(it.secret) : '',
      status: 'pending', step: '', error: '', newSecret: '', addedAt: new Date().toISOString(), slot: 0,
    });
    known.set(key, q.items[q.items.length - 1]);
    added++;
  }
  persistQueue();
  pushLog('队列：新增 ' + added + ' 个账号' + (dup ? '（跳过重复 ' + dup + ' 个）' : '') + (replaced ? '（替换已结束记录 ' + replaced + ' 个）' : ''));
  json(res, 200, { ok: true, added, dup, total: q.items.length, errors: parsed.errors });
}

function startQueueWorker(item) {
  const slot = freeWorkerSlot();
  if (!slot) return false;
  const st = store.loadSettings();
  item.status = 'running'; item.step = 'login'; item.error = ''; item.newSecret = ''; item.slot = slot;
  persistQueue();

  const creds = {
    email: item.email, password: item.password, secret: item.secret || '',
    twofaSiteUrl: st.twofaSiteUrl, siteEmail: st.siteEmail, sitePassword: st.sitePassword,
  };
  const w = {
    slot, itemId: item.id, item, email: item.email, status: 'running', error: '',
    startedAt: Date.now(), updatedAt: Date.now(), creds,
    browser: null, context: null, page: null, ctl: null,
  };
  w.ctl = makeWorkerCtl(w);
  Q.workers.push(w);
  pushLog('[槽位' + slot + '] 抽取新账号开始：' + item.email + '（当前槽位 ' + Q.workers.length + '/' + queueLimit() + '）');

  const releaseWorker = migration.enterLegacy();
  (async () => {
    try {
      const r = await runPhase1(creds, w.ctl);
      w.browser = r.browser; w.context = r.context; w.page = r.page;
      w.updatedAt = Date.now(); w.status = 'ready'; w.error = '';
      w.deadline = Date.now() + keepAliveMs();
      armWorkerDeadline(w);
      item.status = 'waiting'; item.step = 'waiting'; item.newSecret = r.newSecret; item.slot = slot; item.error = '';
      item.deadline = w.deadline;
      persistQueue();
      pushLog('[槽位' + slot + '] ✅ ' + item.email + ' 已完成改 2FA；浏览器保留 ' + store.loadSettings().keepAliveMinutes + ' 分钟，倒计时结束自动关闭');
    } catch (e) {
      if (e && e.winGuard) {
        // 不是账号的问题：Windows 失败计数偏高，Chrome 还没启动。把账号放回待执行，等计数消了自动重试。
        if (w._timer) { clearTimeout(w._timer); w._timer = null; }
        Q.workers = Q.workers.filter((x) => x !== w);
        frameCache.delete(String(slot));
        item.status = 'pending'; item.step = ''; item.error = ''; item.slot = 0; item.deadline = 0;
        persistQueue();
        pushLog('[槽位' + slot + '] ⏸ ' + item.email + ' 暂未启动：' + e.message + ' 已放回队列，约 ' +
          Math.round((e.waitMs || 600000) / 60000) + ' 分钟后自动继续。');
        pauseQueueForWindowsGuard(e.waitMs || 600000);
        return;
      }
      retainWorkerBrowser(w, e);
      w.status = 'error'; w.error = String((e && e.message) || e); w.updatedAt = Date.now();
      item.status = 'failed'; item.step = 'failed'; item.error = w.error; persistQueue();
      // 出错也保留浏览器一会儿方便手动接手，但要设倒计时：到点自动关闭并释放槽位（避免槽位被永久占住）
      w.deadline = Date.now() + keepAliveMs();
      armWorkerDeadline(w);
      pushLog('[槽位' + slot + '] ❌ ' + item.email + ' 失败：' + w.error + '（浏览器保留 ' + store.loadSettings().keepAliveMinutes + ' 分钟供手动处理，到点自动关闭并释放槽位）');
    }
    fillQueueSlots();
    maybeFinishQueue();
  })().finally(releaseWorker);
  return true;
}

function fillQueueSlots() {
  const q = queueObj();
  if (!q.running) return;
  if (Date.now() < guardPauseUntil) return;
  if (!q.stopRequested) {
    const lim = queueLimit();
    let guard = 0;
    while (Q.workers.length < lim && guard++ < lim) {
      const it = q.items.find((x) => x.status === 'pending');
      if (!it) break;
      if (!startQueueWorker(it)) break;
    }
  }
  maybeFinishQueue();
}

function maybeFinishQueue() {
  const q = queueObj();
  if (!q.running) return;
  const pending = q.items.some((x) => x.status === 'pending');
  const anyRunning = Q.workers.some((w) => w.status === 'running');
  if (q.stopRequested && !anyRunning) {
    q.running = false; persistQueue();
    if (S.phase === 'queue') S.phase = 'idle';
    pushLog('队列已停止抽取新账号' + (Q.workers.length ? '；仍有 ' + Q.workers.length + ' 个槽位保留（倒计时结束自动关闭）' : ''));
    return;
  }
  if (!pending && Q.workers.length === 0) {
    q.running = false; q.stopRequested = false; persistQueue();
    if (S.phase === 'queue') S.phase = 'idle';
    pushLog('队列全部完成 ✅');
  }
}

async function handleQueueStart(req, res) {
  setLogSource('2fa-batch');
  const q = queueObj();
  if (q.running) return json(res, 409, { error: '队列已经在执行。' });
  if (S.phase === 'phase1' || S.phase === 'codex') return json(res, 409, { error: '当前有单账号任务在进行。' });
  if (S.sub2ExportBusy) return json(res, 409, { error: '正在导出 sub2api JSON，请稍候。' });
  const pending = q.items.filter((x) => x.status === 'pending');
  if (!pending.length) return json(res, 400, { error: '队列里没有待抽取的账号（已处理过的账号不会被重复抽取）。' });

  const st = store.loadSettings();
  const needSite = pending.filter((x) => !x.secret);
  if (needSite.length && !st.twofaSiteUrl) {
    return json(res, 400, { error: '有 ' + needSite.length + ' 个账号没填 2FA 密钥，且没有配置「2FA 网站」。请在「2FA 网站（长期保留）」里填地址。' });
  }

  await cleanupBrowser(); // 关闭单账号流程遗留的浏览器（不动队列槽位；额度仍在仓库里）
  S.phase = 'queue'; S.error = ''; S.codexAccount = ''; S.codexCallback = ''; S.startedAt = Date.now();
  for (const k of STEP_NAMES) S.steps[k] = 'pending';
  q.running = true; q.stopRequested = false; persistQueue();
  pushLog('队列开始执行：最多同时 ' + queueLimit() + ' 个槽位（设置里可改），待抽取 ' + pending.length + ' 个账号；每个账号改完 2FA 后浏览器保留 ' + store.loadSettings().keepAliveMinutes + ' 分钟倒计时，到点自动关闭并补位。');
  fillQueueSlots();
  json(res, 200, { ok: true, maxWorkers: queueLimit() });
}

async function handleQueueStop(req, res) {
  const q = queueObj();
  if (q.running) {
    q.stopRequested = true; persistQueue();
    pushLog('已请求停止队列：不再抽取新账号；已开始的会继续到“待回传/失败”。');
    maybeFinishQueue();
  }
  json(res, 200, { ok: true });
}

async function handleQueueClear(req, res) {
  const q = queueObj();
  if (q.running) return json(res, 409, { error: '队列正在执行，请先停止。' });
  if (Q.workers.length) return json(res, 409, { error: '还有活跃的浏览器槽位（' + Q.workers.length + ' 个），请先等回传消耗或点「取消并关闭浏览器」。' });
  const mode = String((await readBody(req)).mode || 'all');
  if (mode === 'done') q.items = q.items.filter((x) => !['consumed', 'failed', 'expired', 'returned'].includes(x.status));
  else q.items = [];
  persistQueue();
  json(res, 200, { ok: true, total: q.items.length });
}

async function handleQueueRemove(req, res) {
  const b = await readBody(req);
  const q = queueObj();
  const id = String(b.id || '');
  if (Q.workers.some((w) => w.itemId === id)) return json(res, 409, { error: '该账号正在浏览器槽位中，不能移除。' });
  const before = q.items.length;
  q.items = q.items.filter((x) => x.id !== id);
  persistQueue();
  json(res, 200, { ok: q.items.length !== before });
}

// ---------------- 账号仓库 ----------------

function vaultSnapshot() {
  return {
    accounts: store.list().map((a) => ({
      email: a.email, password: a.password || '', secret: a.secret || '',
      otpauth: a.otpauth || '', createdAt: a.createdAt || '', updatedAt: a.updatedAt || '',
      twofaChangedAt: a.twofaChangedAt || '', quotaUsedAt: a.quotaUsedAt || '',
      planType: a.planType || '', planExpiresAt: a.planExpiresAt || '', planUpdatedAt: a.planUpdatedAt || '',
      phoneVerifiedAt: a.phoneVerifiedAt || '',
      hasToken: !!a.accessToken,
      hasRefresh: !!a.refreshToken,
      tokenExpiresAt: a.tokenExpiresAt || '',
      // 与后端 getValidToken 一致：无 token，或 token 过期且无 refresh 可续期 → 需登录
      needsLogin: (() => {
        if (!a.accessToken) return true;
        const expMs = a.tokenExpiresAt ? Date.parse(a.tokenExpiresAt) : 0;
        const stillValid = expMs > Date.now() + 60 * 1000;
        if (stillValid) return false;
        return !a.refreshToken; // 过期：有 refresh 可续期则免登录，否则需登录
      })(),
      sub2api: a.sub2api || null,
      exportedAt: (store.exportInfo(a.email) || {}).exportedAt || '',
      exportedMode: (store.exportInfo(a.email) || {}).mode || '',
    })),
  };
}

/** 只把账号行存进仓库（不执行任何浏览器操作）。 */
async function handleVaultAdd(req, res) {
  const b = await readBody(req);
  const text = String(b.text || '');
  const parsed = parseAccountLines(text);
  if (!parsed.items.length) return json(res, 400, { error: '没有可解析的账号行（邮箱----密码----2FA密钥）' });
  let added = 0;
  for (const it of parsed.items) {
    try { store.addOrUpdate({ email: it.email, password: it.password, secret: totp.normalizeSecret(it.secret) }); added++; } catch {}
  }
  json(res, 200, { ok: true, added, errors: parsed.errors });
}

async function handleVaultDelete(req, res) {
  const b = await readBody(req);
  const email = String(b.email || '').trim();
  if (!email) return json(res, 400, { error: '缺少邮箱' });
  const ok = store.remove(email);
  json(res, 200, { ok });
}

/** 「接码链接」可以填多条：每行/空白分隔一个 URL。返回 null 表示有不合法的。 */
function parseSmsLinksInput(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/\s+/);
  const out = [];
  for (const part of arr) {
    const t = String(part || '').trim();
    if (!t) continue;
    if (!/^https?:\/\//i.test(t)) return null;
    out.push(t);
  }
  return out;
}

/** 这次流程真的走过了手机验证（提交短信码后离开了验证码页）→ 记录 phoneVerifiedAt。 */
function markPhoneVerified(ctl, email) {
  if (!ctl || !ctl.phoneVerified) return;
  try { store.addOrUpdate({ email, phoneVerifiedAt: new Date().toISOString() }); } catch {}
}

async function handleCodex(req, res) {
  setLogSource('codex');
  const b = await readBody(req);
  const link = String(b.link || '').trim();
  const wantEmail = String(b.email || '').trim().toLowerCase();
  const smsLinks = parseSmsLinksInput(b.smsLink);
  if (!smsLinks) return json(res, 400, { error: '接码链接应该以 https:// 开头（多个链接每行一个）。' });
  if (!link) return json(res, 400, { error: '请粘贴 Codex 登录链接。' });
  if (!/^https?:\/\//i.test(link)) return json(res, 400, { error: 'Codex 登录链接应该以 https:// 开头。' });
  if (S.codexBusy) return json(res, 409, { error: '正在处理上一个 Codex 链接，请稍候。' });

  // 选择账号：不再有「回传额度」门槛。优先：指定账号 → 单账号 ready → 等待回传的槽位 → 仓库里任意有密钥的账号
  let target = null;
  if (wantEmail) {
    const rec = store.find(wantEmail);
    if (!rec) return json(res, 409, { error: '账号仓库里没有 ' + wantEmail });
    target = { email: rec.email, record: rec };
  }
  if (!target && S.phase === 'ready' && S.creds) {
    const rec = store.find(S.creds.email);
    if (rec) target = { email: rec.email, record: rec };
  }
  if (!target) {
    const w = Q.workers.find((x) => x.status === 'ready' && x.page);
    if (w) { const rec = store.find(w.email); if (rec) target = { email: rec.email, record: rec }; }
  }
  if (!target) {
    const rec = store.list().find((a) => a.secret && a.password);
    if (rec) target = { email: rec.email, record: rec };
  }
  if (!target || !target.record.secret) return json(res, 409, { error: '没有可用于回传的账号（仓库里需要有密码和 2FA 密钥的账号）。' });

  const worker = workerByEmail(target.email);
  const useWorker = !!(worker && (worker.status === 'ready' || worker.status === 'exporting') && worker.page);
  const useSinglePage = !useWorker && !!(S.phase === 'ready' && S.page && S.creds &&
    String(S.creds.email).toLowerCase() === String(target.email).toLowerCase());
  const q = queueObj();

  S.codexBusy = true;
  if (S.phase !== 'queue') S.phase = 'codex';
  S.steps.codex = 'active';
  S.codexAccount = target.email;
  pushLog('收到 Codex 登录链接，用账号 ' + target.email + '（' +
    (useWorker ? '槽位' + worker.slot + ' 已登录的浏览器' : (useSinglePage ? '当前已登录的浏览器' : '新建无痕浏览器登录')) + '）…');

  (async () => {
    try {
      let cb;
      if (useWorker) {
        worker.status = 'codex'; worker.updatedAt = Date.now();
        if (worker.item) { worker.item.status = 'codex'; worker.item.step = 'codex'; persistQueue(); }
        const creds = { email: target.record.email, password: target.record.password, secret: target.record.secret, newSecret: target.record.secret, smsLinks };
        cb = await runCodexLink(worker.page, link, creds, worker.ctl);
      } else if (useSinglePage) {
        cb = await runCodexLink(S.page, link, Object.assign({}, S.creds, { smsLinks }), S.ctl);
      } else {
        const creds = { email: target.record.email, password: target.record.password, secret: target.record.secret, newSecret: target.record.secret, smsLinks };
        await cleanupBrowser();
        S.ctl = makeCtl();
        const r = await runCodexStandalone(link, creds, S.ctl);
        cb = r.callback;
        S.browser = r.browser; S.page = r.page;
      }
      S.codexCallback = cb;
      S.steps.codex = 'done';
      markPhoneVerified(useWorker ? worker.ctl : S.ctl, target.email);
      pushLog('已拿到 Codex 回调链接 ✅（' + target.email + '）');
      const qit = q.items.find((x) => String(x.email).toLowerCase() === String(target.email).toLowerCase());
      if (qit) { qit.status = 'returned'; qit.step = 'returned'; qit.error = ''; persistQueue(); }
      S.error = '';
      if (useWorker) {
        pushLog('槽位' + worker.slot + ' 回传完成 → 自动关闭该槽位浏览器并抽取下一个新账号补位。');
        await closeQueueWorker(worker);
        if (q.running) { S.phase = 'queue'; fillQueueSlots(); } else { S.phase = 'idle'; maybeFinishQueue(); }
      } else if (useSinglePage) {
        pushLog('回传完成，自动关闭浏览器。');
        await cleanupBrowser();
        clearSingleDeadline();
        S.phase = 'done';
      } else {
        pushLog('回传完成。');
        await cleanupBrowser();
        if (q.running) { S.phase = 'queue'; fillQueueSlots(); } else S.phase = 'done';
      }
    } catch (e) {
      if (useWorker) {
        retainWorkerBrowser(worker, e);
        worker.status = 'ready'; worker.error = e.message || String(e); worker.updatedAt = Date.now();
        if (worker.item) { worker.item.status = 'waiting'; worker.item.step = 'waiting'; worker.item.error = worker.error; }
        persistQueue();
        pushLog('槽位' + worker.slot + ' 的浏览器保持打开（可放大手动操作）；该账号仍为待回传。');
        if (S.phase !== 'queue') S.phase = 'error';
      } else {
        retainBrowser(e);
        if (S.phase !== 'queue') S.phase = 'error';
      }
      S.steps.codex = 'failed';
      S.error = e.message;
      pushLog('Codex 链接处理失败：' + e.message);
      if (browserIsOpen()) pushLog('浏览器保持打开（停在出错页面）—— 可手动查看/完成授权；确认结束后点「取消并关闭浏览器」。');
    } finally {
      S.codexBusy = false;
      maybeFinishQueue();
    }
  })();

  json(res, 200, { ok: true, account: target.email, slot: useWorker ? worker.slot : 0 });
}

async function handleDebug(req, res) {
  const pg = activePage();
  if (!pg) return json(res, 200, { ok: false, error: 'no page' });
  try {
    const info = await pg.evaluate(() => ({
      url: location.href,
      title: document.title,
      text: (document.body ? document.body.innerText : '').slice(0, 1500),
      inputs: [...document.querySelectorAll('input')].map((x) => ({ type: x.type, name: x.name, id: x.id, visible: !!x.offsetParent })),
      buttons: [...document.querySelectorAll('button, a[role="button"], a')].slice(0, 40).map((x) => (x.innerText || '').trim().slice(0, 40)).filter(Boolean),
      cookie: !!document.querySelector('#cookie-consent'),
    }));
    await pg.screenshot({ path: path.join(__dirname, 'data', 'debug.png') });
    json(res, 200, { ok: true, ...info, shot: 'data/debug.png' });
  } catch (e) {
    json(res, 200, { ok: false, error: e.message });
  }
}

// ---------------- 导出 sub2api 导入 JSON（批量并发池） ----------------

// 降智测试任务状态（登录账号直发测试消息，复用 automation 的登录能力）
const DUMBTEST = { running: false, done: 0, total: 0, results: [], paused: false, pending: [], current: [], _queue: null, _resumers: [] };

const SUB2_EVENT = { lines: [], subs: new Set() };
try {
  importService.setLogger((msg, kind) => {
    if (!migration.importing()) return sub2Event('[导入] ' + msg, kind);
    // import-service retains the same line object before invoking its logger.
    const line = importService.snapshot().lines.at(-1);
    if (line) line.msg = '迁移导入事件';
  });
} catch {}
function sub2Event(msg, kind) {
  const line = { t: new Date().toISOString(), msg: String(msg), kind: kind || 'log', source: (SUB2_EVENT.source || LOG_SOURCE) };
  SUB2_EVENT.lines.push(line);
  if (SUB2_EVENT.lines.length > 400) SUB2_EVENT.lines.splice(0, SUB2_EVENT.lines.length - 400);
  pushLog(line.msg, line.source);
  for (const fn of SUB2_EVENT.subs) { try { fn(line); } catch {} }
}
function sub2OutDir() {
  const dir = path.join(store.DATA_DIR, 'exports');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return dir;
}
function listSub2Exports() {
  try {
    const dir = sub2OutDir();
    return fs.readdirSync(dir).filter((f) => /^sub2api.*\.json$/i.test(f)).map((f) => {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      let accounts = 0, emails = [], mode = '';
      try {
        const j = JSON.parse(fs.readFileSync(full, 'utf8'));
        accounts = (j.accounts || []).length;
        emails = (j.accounts || []).map((x) => (x.credentials && x.credentials.email) || x.name || '').filter(Boolean);
        mode = j.accounts && j.accounts[0] && j.accounts[0].credentials && j.accounts[0].credentials.refresh_token ? 'oauth' : (j.accounts && j.accounts[0] && j.accounts[0].credentials && j.accounts[0].credentials.expires_at ? 'session' : '');
      } catch {}
      return { name: f, size: st.size, mtime: st.mtime.toISOString(), accounts, emails, mode };
    }).sort((a, b) => b.mtime.localeCompare(a.mtime));
  } catch { return []; }
}

// 导出任务状态（内存）
const EXPORT = {
  running: false, mode: 'oauth', total: 0, done: 0, succeeded: 0, failed: 0,
  startedAt: 0, finishedAt: 0, file: '', files: [], results: [], errors: [], active: 0,
  cancel: false, paused: false, revive: false, reviving: [], reviveDone: [], source: 'export',
};
function exportSnapshot() {
  return {
    running: !!EXPORT.running, mode: EXPORT.mode, total: EXPORT.total, done: EXPORT.done,
    succeeded: EXPORT.succeeded, failed: EXPORT.failed, startedAt: EXPORT.startedAt, finishedAt: EXPORT.finishedAt,
    file: EXPORT.file, files: EXPORT.files || [], active: EXPORT.active,
    source: EXPORT.source || 'export',
    revive: !!EXPORT.revive, paused: !!EXPORT.paused, reviving: (EXPORT.reviving || []).slice(), reviveDone: (EXPORT.reviveDone || []).slice(),
    pending: EXPORT.running && Array.isArray(EXPORT._queue) ? EXPORT._queue.slice() : [],
    results: EXPORT.results.slice(-200), errors: EXPORT.errors.slice(-80),
  };
}
function sub2Snapshot() {
  return { busy: !!S.sub2ExportBusy, lines: SUB2_EVENT.lines.slice(-300), files: listSub2Exports(), export: exportSnapshot() };
}

/** 日志订阅（长轮询） */
async function handleSub2Events(req, res, u) {
  const generation = migration.generation();
  const since = Number(u.query.since || 0);
  const waited = await new Promise((resolve) => {
    if (SUB2_EVENT.lines.length > since) return resolve(true);
    let done = false;
    const fn = () => { if (!done) { done = true; SUB2_EVENT.subs.delete(fn); resolve(true); } };
    SUB2_EVENT.subs.add(fn);
    setTimeout(() => { if (!done) { done = true; SUB2_EVENT.subs.delete(fn); resolve(false); } }, 15000);
  });
  if (generation !== migration.generation()) return json(res, 409, { ok: false, error: '任务已切换' });
  json(res, 200, { waited, total: SUB2_EVENT.lines.length, lines: SUB2_EVENT.lines.slice(since), state: sub2Snapshot() });
}

async function handleSub2Status(req, res) { json(res, 200, sub2Snapshot()); }

async function handleSub2ClearFile(req, res, u) {
  const name = path.basename(String(u.query.file || ''));
  if (!/^sub2api.*\.json$/i.test(name)) return json(res, 400, { error: '文件名不合法' });
  const full = path.join(sub2OutDir(), name);
  try { if (fs.existsSync(full)) fs.unlinkSync(full); return json(res, 200, { ok: true }); }
  catch (e) { return json(res, 500, { error: String(e && e.message || e) }); }
}

/** 读取已生成的导出文件（给前端下载） */
async function handleSub2Download(req, res, u) {
  const name = path.basename(String(u.query.file || ''));
  if (!/^sub2api.*\.json$/i.test(name)) return json(res, 400, { error: '文件名不合法' });
  const full = path.join(sub2OutDir(), name);
  if (!fs.existsSync(full)) return json(res, 404, { error: '文件不存在' });
  const body = fs.readFileSync(full);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

// ---------------- Sub2API 连接配置与一键导入 ----------------

function sub2ConfigForApi() {
  return importService.config();
}

async function handleSub2ConfigTest(req, res) {
  try {
    const b = await readBody(req);
    const cfg = Object.assign({}, sub2ConfigForApi(), (b && b.config) || {});
    if (b && b.apiKeyStored) cfg.apiKeyStored = String(b.apiKeyStored).trim();
    const result = await sub2apiClient.testConnection(cfg);
    json(res, 200, Object.assign({ ok: true }, result));
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2Groups(req, res) {
  try {
    const groups = await sub2apiClient.listGroups(sub2ConfigForApi());
    json(res, 200, { ok: true, groups });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2Import(req, res) {
  const b = await readBody(req);
  const emails = (Array.isArray(b.emails) ? b.emails : String(b.emails || '').split(/[\s,;]+/))
    .map((x) => String(x || '').trim()).filter(Boolean);
  const file = String(b.file || '').trim();
  const options = { importMode: b.importMode || b.mode || undefined };
  try {
    let result;
    if (file) result = await importService.importFromFile(file, emails, options);
    else if (emails.length) result = await importService.importFromLatest(emails, options);
    else throw new Error('请选择要导入的账号或导出文件');
    json(res, 200, Object.assign({ ok: true }, result));
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

/** 粘贴 session JSON → 转换为 sub2api 文档（仅预览，不导入）。 */
async function handleConvertJson(req, res) {
  try {
    const b = await readBody(req);
    const r = sessionConverter.convertText(b.text || '');
    json(res, 200, {
      ok: true,
      accounts: r.accounts.map((a) => ({
        email: a.email || '', name: a.name || '', hasRefresh: a.hasRefresh,
        sourceName: a.sourceName, path: a.path,
      })),
      issues: r.issues,
      document: r.document,
      total: r.accounts.length,
    });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

/** 粘贴 session JSON → 转换并一键导入 Sub2API。 */
async function handleConvertJsonImport(req, res) {
  try {
    const b = await readBody(req);
    const r = sessionConverter.convertText(b.text || '');
    if (!r.accounts.length) return json(res, 200, { ok: false, error: '没有成功转换的账号' });
    const result = await importService.importDocument(r.document, { sourceFile: 'pasted-json' });
    json(res, 200, Object.assign({ ok: result.ok, converted: r.accounts.length, issues: r.issues }, result));
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2ImportJobs(req, res) {
  json(res, 200, { ok: true, jobs: store.listImportJobs() });
}

async function handleSub2ImportRetry(req, res) {
  const b = await readBody(req);
  try {
    const result = await importService.retryJob(b.id);
    json(res, 200, Object.assign({ ok: true }, result));
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2ImportEvents(req, res, u) {
  const since = Number(u.query.since || 0);
  const snap = importService.snapshot();
  json(res, 200, { total: snap.lines.length, lines: snap.lines.slice(since) });
}

async function handleSub2RemoteStatus(req, res) {
  try {
    const data = await importService.remoteAccountStatus();
    json(res, 200, { ok: true, data });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

/**
 * 一键复活：本地账号仓库为主体，合并每个账号在 Sub2API 的远端状态。
 * 复活必须靠本地的邮箱/密码/2FA 登录 GPT 官网，所以以本地账号为主；
 * 远端状态只用于标注"哪些账号掉授权"，按 email / name 匹配。
 * 复活动作本身复用 /api/sub2api/export（oauth + importToSub2 + codex-session）。
 */
async function handleReviveAccounts(req, res) {
  const cfg = importService.config();
  const local = store.list().map((a) => ({
    email: String(a.email || ''),
    hasPassword: !!String(a.password || '').trim(),
    hasSecret: !!String(a.secret || '').trim(),
    planType: a.planType || '',
    importedAt: (a.sub2api && a.sub2api.importedAt) || '',
    authProblem: a.authProblem || null,
  })).filter((a) => a.email);

  if (!cfg.enabled) {
    return json(res, 200, { ok: false, error: '请先在「设置 → Sub2API 连接」启用并保存配置', accounts: local.map((a) => Object.assign({}, a, { remote: null, reviveState: 'unconfigured' })) });
  }

  // 分页拉全量远端账号（lite），按 email 建索引
  const remoteIndex = new Map();
  let page = 1, pages = 1, total = 0;
  try {
    while (page <= pages && page <= 20) {
      const data = await sub2apiClient.listAccounts(cfg, { page, pageSize: 100, lite: true });
      const items = Array.isArray(data && data.items) ? data.items : [];
      for (const r of items) {
        const c = (r && r.credentials) || {};
        const mail = String(r.name || c.email || r.email || '').trim().toLowerCase();
        if (mail && !remoteIndex.has(mail)) {
          remoteIndex.set(mail, {
            id: r.id,
            name: r.name || '',
            status: r.status || '',
            errorMessage: String(r.error_message || '').slice(0, 300),
            schedulable: !!r.schedulable,
            updatedAt: r.updated_at || '',
          });
        }
      }
      total = Number(data && data.total) || total;
      pages = Number(data && data.pages) || Math.ceil(total / 100) || 1;
      page++;
    }
  } catch (e) {
    return json(res, 200, { ok: false, error: '读取 Sub2API 账号失败：' + sub2apiClient.redact(e.message, ''), accounts: local.map((a) => Object.assign({}, a, { remote: null, reviveState: 'unknown' })) });
  }

  const accounts = local.map((a) => {
    const remote = remoteIndex.get(a.email.toLowerCase()) || null;
    // 远端 error / 有错误信息 → 掉授权
    let reviveState;
    if (!remote) reviveState = 'not-imported';
    else if (String(remote.status).toLowerCase() === 'error' || remote.errorMessage) reviveState = 'error';
    else if (String(remote.status).toLowerCase() === 'disabled' || !remote.schedulable) reviveState = 'disabled';
    else reviveState = 'ok';
    // 本地「查询返回 401/invalidated」标记：即使远端状态正常，也视为掉授权可复活
    if (a.authProblem && reviveState !== 'not-imported') {
      reviveState = 'error';
      const reason = String(a.authProblem.reason || '查询返回 401').replace(/^upstream returned\s*/i, '').slice(0, 160);
      remote.errorMessage = [remote.errorMessage, reason].filter(Boolean).join(' · ');
    }
    return Object.assign({}, a, { remote, reviveState, canRevive: a.hasPassword && a.hasSecret });
  });
  const summary = {
    total: accounts.length,
    error: accounts.filter((a) => a.reviveState === 'error').length,
    disabled: accounts.filter((a) => a.reviveState === 'disabled').length,
    ok: accounts.filter((a) => a.reviveState === 'ok').length,
    notImported: accounts.filter((a) => a.reviveState === 'not-imported').length,
  };
  json(res, 200, { ok: true, accounts, summary, remoteTotal: total });
}

/**
 * 单个账号复活（Sub2API 账号页「更多 → 一键复活」用）。
 * 策略：
 *   1) 先试 Sub2API 自己的 /refresh（用远端 refresh_token，不需要本地凭证）——成功即复活；
 *   2) /refresh 失败（refresh_token 失效）→ 需要本地密码+2FA 重新登录 GPT 官网复活；
 *      本地没凭证时明确提示去账号仓库补充。
 * 重新登录那步在后台 worker 跑（复用 export 链路），立即返回，进度走 SSE。
 */
async function handleReviveOne(req, res) {
  setLogSource('revive');
  const b = await readBody(req);
  const id = String(b.id || '').trim();
  if (!id) return json(res, 400, { error: '缺少账号 ID' });
  const cfg = importService.config();
  if (!cfg.enabled) return json(res, 409, { error: '请先在「设置 → Sub2API 连接」启用并保存配置' });

  // 1) 从远端账号详情拿 email
  let remote = null, email = '';
  try {
    remote = await sub2apiClient.getAccount(id, cfg);
    const c = (remote && remote.credentials) || {};
    email = String((remote && remote.email) || c.email || remote.name || '').trim();
  } catch (e) {
    return json(res, 200, { ok: false, error: '读取远端账号失败：' + sub2apiClient.redact(e.message, '') });
  }
  if (!email || !email.includes('@')) {
    return json(res, 200, { ok: false, error: '这个远端账号没有可用的邮箱，无法定位本地账号' });
  }

  // 2) 先试 Sub2API 自己的 refresh（不依赖本地凭证）
  try {
    sub2Event('[复活] ' + email + '：先试 Sub2API 续期（/refresh）…');
    await sub2apiClient.accountAction(id, 'refresh', cfg, {});
    // 清错误，让状态恢复正常
    try { await sub2apiClient.accountAction(id, 'clear-error', cfg, {}); } catch {}
    sub2Event('[复活] ' + email + '：续期成功，账号已复活 ✅', 'success');
    return json(res, 200, { ok: true, via: 'refresh', email });
  } catch (e) {
    sub2Event('[复活] ' + email + '：续期失败（' + String(e.message || e).split('\n')[0].slice(0, 120) + '），转重新登录方案');
  }

  // 3) refresh 失败 → 需要本地凭证重新登录
  const local = store.find(email);
  if (!local || !String(local.password || '').trim() || !String(local.secret || '').trim()) {
    return json(res, 200, {
      ok: false,
      via: 'none',
      email,
      error: '这个账号的 refresh_token 已失效，且本地仓库缺少它的密码或 2FA 密钥，无法自动重新登录。请先在「账号仓库」补充该账号（邮箱 ' + email + '）的密码和 2FA 密钥，再复活。',
    });
  }

  // 4) 有本地凭证 → 先做出海代理前置检查，再后台走重新登录复活（复用 export 链路）
  const gate = await assertOutboundProxy();
  if (!gate.ok) return json(res, gate.status, { ok: false, via: 'none', email, error: gate.error });
  const smsLink = String(b.smsLink || '').trim();
  const r = startSub2ExportTask({
    emails: [email], mode: 'oauth', importToSub2: true, importMode: 'codex-session',
    split: 'one', smsLink, revive: true,
  });
  if (r.err) return json(res, r.status, { error: r.err });
  json(res, 200, { ok: true, via: 'relogin', email, started: true, total: 1 });
}

// ---------------- Sub2API 账号列表 / 详情 / 编辑 ----------------

async function handleSub2AccountsList(req, res, u) {
  try {
    const params = {
      page: u.query.page,
      pageSize: u.query.page_size || u.query.pageSize,
      search: u.query.search,
      platform: u.query.platform,
      type: u.query.type,
      status: u.query.status,
      group: u.query.group,
      sortBy: u.query.sort_by || u.query.sortBy,
      sortOrder: u.query.sort_order || u.query.sortOrder,
      lite: u.query.lite !== undefined ? String(u.query.lite) !== '0' : false,
    };
    const data = await accountsService.list(params);
    json(res, 200, Object.assign({ ok: true }, data));
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2AccountGet(req, res, id) {
  try {
    const data = await accountsService.get(id);
    json(res, 200, { ok: true, account: data });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2AccountUpdate(req, res, id) {
  try {
    const b = await readBody(req);
    const data = await accountsService.update(id, b.patch || b);
    json(res, 200, { ok: true, account: data });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

async function handleSub2AccountAction(req, res, id, action) {
  try {
    const b = await readBody(req);
    const body = action === 'schedulable' ? { schedulable: !!b.schedulable } : undefined;
    const data = await accountsService.action(id, action, body);
    json(res, 200, { ok: true, data });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

/** 查询额度/次数（只读，不消耗重置卡）。Sub2API 的「查询」和「次数」共用此接口；掉授权时返回 401。
 * 传 email 时：401/掉授权会记到本地账号，供「一键复活」识别；查询成功则清除标记。 */
async function handleSub2QuotaRefresh(req, res, id) {
  const b = await readBody(req).catch(() => ({}));
  const email = String((b && b.email) || '').trim();
  try {
    const cfg = importService.config();
    const data = await sub2apiClient.refreshQuota(id, cfg);
    if (email) { try { store.clearAuthProblem(email); } catch {} }
    json(res, 200, { ok: true, data });
  } catch (e) {
    const msg = sub2apiClient.redact(e.message, '');
    const expired = /401|unauthorized|invalidated|token.*expired|revoke|授权|过期|revoked/i.test(msg);
    if (expired && email) {
      try { store.markAuthProblem(email, msg); } catch {}
      sub2Event('[掉授权] ' + email + '：查询返回授权异常，已标记可复活', 'warning');
    }
    json(res, 200, { ok: false, error: msg, expired });
  }
}

/** 获取账号可用测试模型列表（供降智测试弹窗下拉选择）。 */
async function handleSub2AccountModels(req, res, id) {
  try {
    const cfg = importService.config();
    const models = await sub2apiClient.listAccountModels(id, cfg);
    json(res, 200, { ok: true, models });
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

/** 降智测试：给单个 Sub2API 账号发一条 prompt（默认 Ciallo），返回回复内容/状态/耗时。 */
async function handleSub2DumbTest(req, res, id) {
  try {
    const b = await readBody(req);
    const cfg = importService.config();
    const result = await sub2apiClient.testAccountStream(id, {
      prompt: b.prompt || 'Ciallo',
      modelId: b.modelId || '',
      mode: b.mode || '',
    }, cfg);
    json(res, 200, Object.assign({ ok: true, id: String(id) }, result));
  } catch (e) {
    json(res, 200, { ok: false, id: String(id), error: sub2apiClient.redact(e.message, '') });
  }
}

/** 降智测试：启动后台任务，登录选中的本机账号并发送测试消息（默认 Ciallo）。 */
async function handleDumbTestStart(req, res) {
  const b = await readBody(req);
  const emails = (Array.isArray(b.emails) ? b.emails : String(b.emails || '').split(/[\s,;]+/))
    .map((x) => String(x || '').trim()).filter(Boolean);
  if (!emails.length) return json(res, 400, { error: '请选择要测试的账号' });
  if (DUMBTEST.running) return json(res, 409, { error: '上一次降智测试还没结束' });
  const prompt = String(b.prompt || '').trim() || 'Ciallo';
  const model = String(b.model || '').trim();
  DUMBTEST.running = true; DUMBTEST.done = 0; DUMBTEST.total = emails.length; DUMBTEST.results = [];
  // 取可用 access_token：过期则用 refresh_token 续期并存回；返回 null 表示没有可用 token
  const getValidToken = async (acc) => {
    if (!acc || !acc.accessToken) return null;
    const expMs = acc.tokenExpiresAt ? Date.parse(acc.tokenExpiresAt) : 0;
    const stillValid = expMs > Date.now() + 60 * 1000; // 留 1 分钟余量
    if (stillValid) return { token: acc.accessToken, accountId: acc.chatgptAccountId, via: 'stored' };
    if (!acc.refreshToken) return null;
    try {
      const fresh = await oauthLib.refreshAccessToken(acc.refreshToken, acc.clientId);
      store.addOrUpdate({
        email: acc.email,
        accessToken: fresh.access_token,
        refreshToken: fresh.refresh_token || acc.refreshToken,
        tokenExpiresAt: fresh.expires_in ? new Date(Date.now() + Number(fresh.expires_in) * 1000).toISOString() : '',
      });
      sub2Event('[降智测试] ' + acc.email + '：token 已续期');
      return { token: fresh.access_token, accountId: acc.chatgptAccountId, via: 'refreshed' };
    } catch (e) { sub2Event('[降智测试] ' + acc.email + '：token 续期失败，将回退登录'); return null; }
  };
  // 并发 2 个
  const queue = emails.slice();
  DUMBTEST._queue = queue;
  DUMBTEST.pending = queue.slice();
  DUMBTEST.current = [];
  DUMBTEST._resumers = [];
  const finish = (email, r) => {
    DUMBTEST.results.push(r); store.addDumbTest(r); DUMBTEST.done++;
    const ci = DUMBTEST.current.indexOf(email); if (ci >= 0) DUMBTEST.current.splice(ci, 1);
    DUMBTEST.pending = queue.slice();
  };
  const worker = async () => {
    while (true) {
      // 暂停：挂起，不抽取新账号；正在测的账号跑完当前这次后到这里等待
      if (DUMBTEST.paused) {
        await new Promise((resolve) => { DUMBTEST._resumers.push(resolve); });
        continue;
      }
      if (!queue.length) break;
      const email = queue.shift();
      DUMBTEST.pending = queue.slice();
      if (DUMBTEST.current.indexOf(email) < 0) DUMBTEST.current.push(email);
      const acc = store.find(email);
      if (!acc) {
        const r = { email, ok: false, error: '仓库里没有该账号', prompt, model };
        finish(email, r);
        continue;
      }
      let r;
      const t0 = Date.now();
      // ① 优先用已存 token 直连（免登录）
      const tk = await getValidToken(acc);
      if (tk) {
        sub2Event('[降智测试] ' + email + '：用已存 token 直连（' + tk.via + '），免登录');
        const testResult = await chatProbeWithToken(tk.token, prompt, model, tk.accountId);
        r = { email, ok: !!testResult.ok, text: testResult.text || '', error: testResult.error || '', model: testResult.model || model, prompt, responseMs: Date.now() - t0, via: 'token' };
      } else if (acc.password) {
        // ② 没有可用 token，回退登录（用浏览器）
        sub2Event('[降智测试] ' + email + '：无可用 token，回退登录（浏览器）');
        const ctl = {
          attempts: new Map(),
          codeProvider: { getCode: async () => await totp.freshCode(acc.secret) },
          log: (m) => sub2Event('[降智测试] ' + m),
          step: () => {},
          proxy: process.env.DUMBTEST_PROXY || undefined,
        };
        try {
          const testResult = await sendChatMessage({ email: acc.email, password: acc.password, secret: acc.secret }, ctl, prompt, model);
          r = { email, ok: !!testResult.ok, text: testResult.text || '', error: testResult.error || '', model: testResult.model || model, prompt, responseMs: Date.now() - t0, via: 'login' };
        } catch (e) { r = { email, ok: false, error: String(e && e.message || e), prompt, model, via: 'login' }; }
      } else {
        r = { email, ok: false, error: '仓库里既没有 token 也没有密码，无法测试', prompt, model };
      }
      finish(email, r);
    }
  };
  Promise.all([worker(), worker()]).then(() => {
    DUMBTEST.running = false; DUMBTEST.paused = false; DUMBTEST.pending = []; DUMBTEST.current = []; DUMBTEST._queue = null;
    sub2Event('[降智测试] 完成：成功 ' + DUMBTEST.results.filter(x => x.ok).length + ' / ' + DUMBTEST.total);
  }).catch((e) => { DUMBTEST.running = false; DUMBTEST.paused = false; sub2Event('[降智测试] 任务异常：' + (e && e.message || e)); });
  json(res, 200, { ok: true, started: true, total: emails.length, prompt, model });
}

/** 暂停降智测试：不再抽取新账号，正在测的账号完成后挂起。不动 2FA 队列/浏览器槽位。 */
async function handleDumbTestPause(req, res) {
  if (!DUMBTEST.running) return json(res, 200, { ok: false, error: '当前没有正在进行的降智测试' });
  DUMBTEST.paused = true;
  sub2Event('[降智测试] 已暂停：不再抽取新账号（正在测的账号完成后停止）', 'warning');
  json(res, 200, { ok: true });
}

/** 继续降智测试：可传 emails 只继续指定账号（补回队列），否则继续全部剩余账号。 */
async function handleDumbTestResume(req, res) {
  if (!DUMBTEST.running) return json(res, 200, { ok: false, error: '当前没有正在进行的降智测试' });
  const b = await readBody(req);
  const picked = Array.isArray(b.emails) ? b.emails.map(x => String(x || '').trim()).filter(Boolean) : [];
  if (picked.length && DUMBTEST._queue) {
    // 只继续所选账号：用所选账号替换剩余队列，并同步总数
    DUMBTEST._queue.length = 0;
    for (const e of picked) DUMBTEST._queue.push(e);
    DUMBTEST.total = DUMBTEST.done + DUMBTEST._queue.length + DUMBTEST.current.length;
  }
  DUMBTEST.paused = false;
  DUMBTEST.pending = DUMBTEST._queue ? DUMBTEST._queue.slice() : [];
  const kick = DUMBTEST._resumers.splice(0);
  sub2Event('[降智测试] 已继续：' + (picked.length ? ('继续 ' + picked.length + ' 个指定账号') : '恢复剩余账号'), 'success');
  for (const r of kick) { try { r(); } catch {} }
  json(res, 200, { ok: true, resumed: true, pending: DUMBTEST.pending.length });
}

async function handleDumbTestStatus(req, res) {
  json(res, 200, { ok: true, running: DUMBTEST.running, paused: !!DUMBTEST.paused, done: DUMBTEST.done, total: DUMBTEST.total, pending: (DUMBTEST.pending || []).slice(), current: (DUMBTEST.current || []).slice(), results: DUMBTEST.results, history: store.loadDumbTests() });
}

async function handleSub2Proxies(req, res, u) {
  try {
    const data = await accountsService.listProxies({
      page: u.query.page,
      pageSize: u.query.page_size || u.query.pageSize,
      search: u.query.search,
    });
    json(res, 200, Object.assign({ ok: true }, data));
  } catch (e) {
    json(res, 200, { ok: false, error: sub2apiClient.redact(e.message, '') });
  }
}

/** 把多个账号打包成一个 sub2api 导入文件（也可一个账号单独成文件） */
function writeExportFile(accountsOut, mode, singleEmail, write) {
  const doc = sub2apiConv.buildSub2apiDocument(accountsOut);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  let name;
  if (singleEmail) {
    const slug = String(singleEmail).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 48);
    name = 'sub2api-' + (mode === 'oauth' ? 'oauth-' : 'session-') + slug + '-' + stamp + '.json';
  } else {
    name = 'sub2api-import-' + (mode === 'oauth' ? 'oauth-' : 'session-') + stamp + '-' + accountsOut.length + 'acc.json';
  }
  if (write) return write(name, doc);
  const full = path.join(sub2OutDir(), name);
  fs.writeFileSync(full, JSON.stringify(doc, null, 2), 'utf8');
  return name;
}

/**
 * 导出 sub2api 导入 JSON（异步批量池）。
 * 输入：{ emails: [...], mode: 'oauth' | 'session' }
 *  - oauth  ：Codex OAuth 授权拿 access_token + refresh_token（sub2api 可自动续期保活）
 *  - session：ChatGPT Web session 的 accessToken（无 refresh_token）
 * 若该账号此刻正好在「待回传」的槽位（浏览器已登录），直接复用那个页面走授权，导出后关闭该槽位。
 */
/**
 * 启动后台导出/复活任务（异步，立即返回；进度走 SUB2_EVENT / SSE）。
 * 复活与导出共用同一套链路：登录 GPT 官网 -> OAuth -> import/codex-session 原地更新。
 * 返回 { err, status } —— err 为错误文案（此时未启动），否则成功启动。
 */
function startSub2ExportTask(opts) {
  const emails = (Array.isArray(opts.emails) ? opts.emails : String(opts.emails || '').split(/[\s,;]+/)).map((x) => String(x || '').trim()).filter(Boolean);
  if (!emails.length) return { err: '请选择要导出的账号', status: 400 };
  if (S.sub2ExportBusy) return { err: '上一次导出还没结束，请稍候。', status: 409 };
  if (S.phase === 'phase1' || S.phase === 'codex' || queueRunning()) return { err: '有任务在运行，请等它结束再导出。', status: 409 };

  const mode = String(opts.mode || 'oauth') === 'session' ? 'session' : 'oauth';
  const split = String(opts.split || 'one') === 'split';
  // 配置以请求头注入为准（后端数据库），无注入时回落到本机 settings；不写盘。
  const subCfg = importService.config();
  const effectiveCfg = subCfg;
  const importToSub2 = !!opts.importToSub2 || !!(subCfg.autoImportAfter2fa && mode === 'oauth');
  if (importToSub2 && !effectiveCfg.enabled) return { err: '请先在「设置 → Sub2API 连接」启用并保存配置后再一键导入。', status: 409 };
  if (importToSub2) {
    try { require('./lib/sub2api-client').normalizeBaseUrl(effectiveCfg.baseUrl); }
    catch { return { err: 'Sub2API 服务地址无效，请检查连接设置', status: 409 }; }
  }
  const importOptions = importToSub2 ? {
    importToSub2: true,
    importMode: String(opts.importMode || effectiveCfg.importMode || 'data'),
    keepFile: subCfg.keepLocalExport !== false,
  } : null;
  const smsLinks = parseSmsLinksInput(opts.smsLink);
  if (!smsLinks) return { err: '接码链接应该以 https:// 开头（多个链接每行一个）。', status: 400 };
  S.sub2ExportBusy = true;
  // 按任务类型标记日志来源：登录回传/复活/导出共用本池，用 opts 区分。
  // 以发起页面为准（后端按路由注入 taskMode）；无该字段时按账号数回落，兼容旧调用。
  const loginMode = opts.taskMode === 'login-batch' || opts.taskMode === 'login'
    ? opts.taskMode
    : (emails.length > 1 ? 'login-batch' : 'login');
  const taskSource = opts.logoutOthers ? loginMode
    : opts.revive ? 'revive' : 'export';
  setLogSource(taskSource);
  SUB2_EVENT.source = taskSource;
  EXPORT.source = taskSource;
  SUB2_EVENT.lines = [];
  EXPORT.running = true; EXPORT.mode = mode; EXPORT.total = emails.length; EXPORT.done = 0; EXPORT.succeeded = 0;
  EXPORT.failed = 0; EXPORT.startedAt = Date.now(); EXPORT.finishedAt = 0; EXPORT.file = ''; EXPORT.files = []; EXPORT.results = []; EXPORT.errors = []; EXPORT.active = 0;
  EXPORT.cancel = false;
  EXPORT.paused = false;
  EXPORT._resume = null;
  EXPORT.revive = !!opts.revive;
  EXPORT.reviving = opts.revive ? emails.slice() : [];
  EXPORT.reviveDone = [];
  const verb = opts.logoutOthers ? '登录回传' : (opts.revive ? '复活' : '导出');
  const startedAt = EXPORT.startedAt;
  sub2Event('开始' + verb + '：' + emails.length + ' 个账号；方式=' + (mode === 'oauth' ? 'Codex OAuth（带 refresh_token，可保活）' : 'Web session（无 refresh_token）') + '；并发上限 ' + exportLimit() + '；文件=' + (split ? '每账号单独一个' : '合并为一个'));
  // 2026-12-23 · 任务开始时把导入分组名称记入事件摘要（复活固定原地更新，不绑定新分组）。
  if (importToSub2 && !opts.revive) {
    importService.groupLabel(effectiveCfg, effectiveCfg.groupIds || []).then((label) => {
      if (EXPORT.startedAt === startedAt) sub2Event('导入分组：' + label);
    }).catch(() => {});
  }
  runExportPool(emails, mode, split, smsLinks, importOptions, !!opts.logoutOthers, opts.dumbTest).catch((e) => { sub2Event(verb + '任务异常：' + (e && e.message || e)); EXPORT.running = false; S.sub2ExportBusy = false; });
  return { emails, total: emails.length, limit: exportLimit(), mode, split, importToSub2: !!importToSub2 };
}

async function handleSub2Export(req, res) {
  const gate = await assertOutboundProxy();
  if (!gate.ok) return json(res, gate.status, { error: gate.error });
  const b = await readBody(req);
  const r = startSub2ExportTask(b);
  if (r.err) return json(res, r.status, { error: r.err });
  json(res, 200, { ok: true, started: true, total: r.total, limit: r.limit, mode: r.mode, split: r.split, importToSub2: r.importToSub2 });
}

/**
 * 登录回传：登录 GPT（不改 2FA）→ 退出其他会话（保留当前）→ Codex OAuth 拿 token → 导入 sub2api。
 * 复用导出池（并发 / SSE / 导入），只是强制 oauth + importToSub2 + logoutOthers。
 */
async function handleLoginImport(req, res) {
  const gate = await assertOutboundProxy();
  if (!gate.ok) return json(res, gate.status, { error: gate.error });
  const b = await readBody(req);
  // 支持直接粘贴账号行（邮箱----密码----2FA密钥），先存入仓库再走登录回传
  let pasted = [];
  if (Array.isArray(b.accounts) && b.accounts.length) {
    // 只填邮箱时用仓库凭证：允许无密码的账号进入任务，但绝不写回仓库。
    pasted = b.accounts.map((a) => ({
      email: String((a && a.email) || '').trim(),
      password: String((a && a.password) || '').trim(),
      secret: String((a && a.secret) || '').trim(),
    })).filter((a) => a.email);
  } else if (b.text) {
    const parsed = parseAccountLines(b.text);
    pasted = parsed.items || [];
  }
  for (const a of pasted) {
    // 只有带密码时才写入仓库；纯邮箱复用已有凭证，避免用空密码覆盖仓库记录。
    if (!a.password) continue;
    try {
      const patch = { email: a.email, password: a.password };
      if (a.secret) patch.secret = a.secret;
      store.addOrUpdate(patch);   // 存进仓库，便于复用；不动已有记录的其他字段
    } catch {}
  }
  const emails = pasted.map((a) => a.email);
  // 降智测试：登录页勾选后，用设置里配置的提示词/模型，在登录成功时顺手测试
  let dumbTest = null;
  if (b.dumbTest) {
    const cfg = store.loadSettings().dumbTest || {};
    dumbTest = { enabled: true, prompt: cfg.prompt || 'Ciallo', model: cfg.model || '' };
  }
  const opts = Object.assign({}, b, {
    emails: emails.length ? emails : b.emails,
    mode: 'oauth', importToSub2: true, importMode: 'codex-session', logoutOthers: true,
    dumbTest,
  });
  const r = startSub2ExportTask(opts);
  if (r.err) return json(res, r.status, { error: r.err });
  json(res, 200, { ok: true, started: true, total: r.total, limit: r.limit, mode: 'oauth', importToSub2: true });
}

/** 独立「手机验证」：不贴 Codex 登录链接，自己走一遍 OAuth 授权触发 add-phone，接码通过就结束。 */
async function handlePhoneVerify(req, res) {
  setLogSource('phone');
  const b = await readBody(req);
  const email = String(b.email || '').trim();
  if (!email) return json(res, 400, { error: '请先选择要验证的账号。' });
  const rec = store.find(email);
  if (!rec) return json(res, 409, { error: '账号仓库里没有 ' + email });
  if (!rec.password || !rec.secret) return json(res, 409, { error: '这个账号没有密码或 2FA 密钥，没法登录。' });
  const smsLinks = parseSmsLinksInput(b.smsLink);
  if (!smsLinks) return json(res, 400, { error: '接码链接应该以 https:// 开头（多个链接每行一个）。' });
  if (S.phoneBusy) return json(res, 409, { error: '正在做手机验证，请稍候。' });
  if (S.phase === 'phase1' || S.phase === 'codex' || queueRunning() || S.sub2ExportBusy || S.codexBusy) {
    return json(res, 409, { error: '有任务在运行，请等它结束再做手机验证。' });
  }

  S.phoneBusy = true; S.phoneEmail = rec.email; S.phoneError = ''; S.phoneDoneAt = 0;
  pushLog('开始手机验证：' + rec.email + (smsLinks.length ? '（已填 ' + smsLinks.length + ' 条接码链接）' : '（没填接码链接，遇到手机验证会报错）') + '…');
  (async () => {
    const ctl = {
      attempts: new Map(),
      codeProvider: { getCode: async () => await totp.freshCode(rec.secret) },
      log: (m) => pushLog('[手机验证] ' + m),
      step: () => {},
    };
    try {
      await captureCodexOAuth({ email: rec.email, password: rec.password, secret: rec.secret, smsLinks }, ctl, oauthLib);
      markPhoneVerified(ctl, rec.email);
      S.phoneDoneAt = Date.now();
      pushLog('✅ 手机验证完成：' + rec.email);
    } catch (e) {
      S.phoneError = String((e && e.message) || e).slice(0, 300);
      pushLog('[手机验证] ❌ ' + rec.email + '：' + S.phoneError.split('\n')[0]);
    } finally {
      S.phoneBusy = false;
    }
  })();
  json(res, 200, { ok: true, email: rec.email });
}

// Private calls supply a task-owned pool; the HTTP request body never supplies it.
const legacyPool = { state: EXPORT, event: sub2Event };
async function runExportPool(emails, mode, split, smsLinks, importOptions, logoutOthers, dumbTest, pool = legacyPool) {
  const { state: EXPORT, event: sub2Event } = pool;
  const isolated = pool !== legacyPool;
  const smsPool = { links: smsLinks || [], next: 0 };
  const limit = isolated ? pool.slots : exportLimit();
  const nowSec = () => Math.floor(Date.now() / 1000);
  const queue = emails.slice();
  EXPORT._queue = queue; // 供 resume 注入指定账号
  EXPORT._kick = null;
  EXPORT._pausedTotal = 0;
  const accountsOut = [];
  const failedEmails = [];
  const successes = [];
  let running = 0;
  await new Promise((resolve) => {
    let finished = false;
    const maybeDone = () => {
      if (finished) return;
      if (running === 0 && (queue.length === 0 || EXPORT.cancel)) { finished = true; resolve(); }
    };
    const next = () => {
      if (finished) return;
      // 暂停时挂起：等待 resume 唤醒后继续抽队列
      if (EXPORT.paused) {
        EXPORT._resume = () => next();
        return;
      }
      while (running < limit && queue.length && !EXPORT.cancel && !EXPORT.paused) {
        const email = queue.shift();
        running++; EXPORT.active = running;
        work(email).catch((e) => { try { recordFail(email, String(e && e.message || e)); } catch {} }).finally(() => {
          if (EXPORT.revive) {
            const idx = EXPORT.reviving.indexOf(email);
            if (idx >= 0) EXPORT.reviving.splice(idx, 1);
            if (EXPORT.reviveDone.indexOf(email) < 0) EXPORT.reviveDone.push(email);
          }
          running--; EXPORT.active = running; next(); maybeDone();
        });
      }
      maybeDone();
    };
    const recordFail = (email, msg) => {
      EXPORT.done++; EXPORT.failed++; failedEmails.push(email);
      EXPORT.results.push({ email, ok: false, error: String(msg).slice(0, 400) });
      sub2Event('✗ ' + email + '：' + String(msg).split('\n')[0].slice(0, 200));
    };
    const work = async (email) => {
      const rec = store.find(email);
      let target = email;
      if (!rec) {
        const hit = store.list().find((a) => String(a.email).toLowerCase() === email.toLowerCase());
        if (!hit) return recordFail(email, '账号仓库里没有这个账号（先保存账号）');
        target = hit.email;
      }
      const account = store.find(target);
      if (!account.password || !account.secret) return recordFail(target, '缺少密码或 2FA 密钥，无法登录');
      // 复用一个已登录的「待回传」槽位页面（最快，也省一次登录）
      // 登录回传模式必须完整走登录+退出会话，不能复用槽位（槽位没做过退出会话）
      const w = (!isolated && mode === 'oauth' && !logoutOthers) ? workerByEmail(target) : null;
      if (w && w.status === 'ready' && w.page) {
        try {
          sub2Event('▶ ' + target + '：复用槽位' + w.slot + ' 已登录的浏览器做 Codex OAuth 授权…');
          w.status = 'exporting'; w.updatedAt = Date.now();
          const tk = (await runCodexOAuthOnPage(w.page, w.ctl, oauthLib, { email: target, smsLinks, smsPool })).tokens || {};
          const acc = sub2apiConv.buildSub2apiAccountFromOAuth(tk, { name: target, email: target });
          accountsOut.push(acc);
          const planInfo = sub2apiConv.planInfoFromTokens(tk);
          try { store.addOrUpdate({ email: target, password: account.password, planType: planInfo.planType, planExpiresAt: planInfo.planExpiresAt }); } catch {}
          const exp = Number((sub2apiConv.decodeJwtPayload(tk.access_token) || {}).exp || 0);
          EXPORT.done++; EXPORT.succeeded++;
          EXPORT.results.push({ email: target, ok: true, mode: 'oauth', plan: (acc.credentials || {}).plan_type || '', expiresAt: exp ? new Date(exp * 1000).toISOString() : '', hasRefresh: !!acc.credentials.refresh_token, reusedSlot: w.slot });
          store.markExported(target, { mode: 'oauth' });
          try { store.clearAuthProblem(target); } catch {}
          markPhoneVerified(w.ctl, target);
          successes.push({ email: target, account: acc });
          sub2Event('✓ ' + target + '：OAuth 账号已生成（复用了槽位' + w.slot + '）');
          if (w.item) { w.item.status = 'consumed'; w.item.step = 'consumed'; w.item.error = ''; persistQueue(); }
          await closeQueueWorker(w);
          fillQueueSlots(); maybeFinishQueue();
          return;
        } catch (e) {
          // 复用失败则退回独立登录
          sub2Event('   复用槽位失败（' + String(e.message || e).split('\n')[0].slice(0, 120) + '），改为独立登录导出…');
          try { w.status = 'ready'; w.updatedAt = Date.now(); } catch {}
        }
      }
      let lastErr = '';
      // 每个账号的重试次数由设置页「登录/导出重试次数」配置（后端注入，不落盘）；
      // 未配置时按是否退出其他会话回落到原值。间隔保持原样。
      const configuredRetries = Number(importService.config()?.loginRetries);
      const maxAttempts = Number.isInteger(configuredRetries) && configuredRetries >= 1 && configuredRetries <= 10
        ? configuredRetries : (logoutOthers ? 3 : 2);
      const retryDelay = logoutOthers ? 2500 : 800;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (isolated && EXPORT.cancel) return;
        const ctl = { attempts: new Map(), codeProvider: { getCode: async () => await totp.freshCode(account.secret) }, log: (m) => sub2Event('   ' + m), step: () => {},
          // 取消能传进登录等待循环：legacy 用 EXPORT.cancel，独立池用 pool 的停止标志。
          cancelled: () => (isolated ? !!EXPORT.cancel || pool?.stopRequested : !!EXPORT.cancel) };
        S.exportCtl = ctl; // 让取消能强制关闭正在登录的浏览器，中断卡住的操作
        const detach = pool.attach?.(ctl);
        try {
          let acc, planInfo, exp = 0;
          if (mode === 'oauth') {
            sub2Event('▶ ' + target + '：Codex OAuth 授权（第 ' + attempt + ' 次）…');
            const r = await captureCodexOAuth({ email: target, password: account.password, secret: account.secret, smsLinks, smsPool }, ctl, oauthLib, { logoutOthers: !!logoutOthers, dumbTest });
            if (isolated && EXPORT.cancel) return;
            // 降智测试结果：登录时顺手测的回复，存盘并在结果里带上
            if (r.chatProbe) {
              const probe = Object.assign({ email: target, prompt: (dumbTest && dumbTest.prompt) || 'Ciallo' }, r.chatProbe);
              try { store.addDumbTest(probe); } catch {}
              sub2Event('[降智测试] ' + target + '：' + (probe.ok ? String(probe.text || '').slice(0, 160) : ('失败 ' + String(probe.error || '').slice(0, 120))));
              EXPORT.results.push({ email: target, ok: true, mode: 'dumbtest', text: probe.text || '', error: probe.error || '', probeOk: !!probe.ok });
            }
            const tk = r.tokens || {};
            acc = sub2apiConv.buildSub2apiAccountFromOAuth(tk, { name: target, email: target });
            planInfo = sub2apiConv.planInfoFromTokens(tk);
            exp = Number((sub2apiConv.decodeJwtPayload(tk.access_token) || {}).exp || 0);
            // 把 OAuth token 存到本地账号，供降智测试免登录直连（仅 accounts.json）
            const creds = acc.credentials || {};
            try {
              store.addOrUpdate({
                email: target,
                accessToken: creds.access_token || tk.access_token || '',
                refreshToken: creds.refresh_token || tk.refresh_token || '',
                tokenExpiresAt: creds.expires_at || '',
                chatgptAccountId: creds.chatgpt_account_id || '',
                clientId: creds.client_id || '',
              });
            } catch {}
          } else {
            sub2Event('▶ ' + target + '：登录并读取 Web session（第 ' + attempt + ' 次）…');
            const r = await captureWebSession({ email: target, password: account.password, secret: account.secret }, ctl);
            if (isolated && EXPORT.cancel) return;
            const sess = r.session || {};
            acc = sub2apiConv.buildSub2apiAccount(sess, { name: target });
            planInfo = sub2apiConv.planInfoFromSession(sess);
            exp = Number((sub2apiConv.decodeJwtPayload(sess.accessToken) || {}).exp || 0);
            if (!exp || exp <= nowSec()) throw new Error('拿到的 accessToken 已过期或没有 exp');
          }
          accountsOut.push(acc);
          markPhoneVerified(ctl, target);
          try { store.addOrUpdate({ email: target, password: account.password, planType: planInfo.planType, planExpiresAt: planInfo.planExpiresAt }); } catch {}
          EXPORT.done++; EXPORT.succeeded++;
          EXPORT.results.push({ email: target, ok: true, mode, plan: (acc.credentials || {}).plan_type || '', expiresAt: exp ? new Date(exp * 1000).toISOString() : '', hasRefresh: !!acc.credentials.refresh_token });
          store.markExported(target, { mode });
          try { store.clearAuthProblem(target); } catch {}
          successes.push({ email: target, account: acc });
          sub2Event('✓ ' + target + '：账号已生成（计划 ' + (acc.credentials || {}).plan_type + '，refresh_token=' + (acc.credentials.refresh_token ? '有' : '无') + '）');
          lastErr = '';
          break;
        } catch (e) {
          // 取消时无论是否独立池都直接退出：配合强制关闭浏览器，避免卡住的任务继续重试占锁。
          if (EXPORT.cancel || (isolated && pool?.stopRequested)) return;
          lastErr = String(e && e.message || e);
          sub2Event('   第 ' + attempt + ' 次失败：' + lastErr.split('\n')[0].slice(0, 200));
          // 账号被删/停用等不可恢复错误：只提示一次，不再重试该账号，直接进入下一个。
          if (e && e.fatal === true) { sub2Event('   账号不可用，不再重试该账号', 'warning'); break; }
          if (EXPORT.paused) { sub2Event('   已暂停，不再重试', 'warning'); break; }
          if (attempt < maxAttempts) sub2Event('   第 ' + attempt + ' 次失败，' + Math.round(retryDelay / 1000) + 's 后重试…');
          await sleep(retryDelay);
        } finally { detach?.(); if (S.exportCtl === ctl) S.exportCtl = null; }
      }
      if (lastErr) return recordFail(target, lastErr);
      sub2Event('进度：' + EXPORT.done + ' / ' + EXPORT.total + '（成功 ' + EXPORT.succeeded + '，失败 ' + EXPORT.failed + '）');
    };
    next();
  });

  if (isolated && EXPORT.cancel) return;
  let fileName = '';
  const keepFile = !importOptions || importOptions.keepFile !== false;
  if (accountsOut.length && keepFile) {
    if (split) {
      // 每个账号单独一个 JSON 文件
      const files = [];
      const used = new Set();
      for (const s of successes) {
        let name = writeExportFile([s.account], mode, s.email, pool.write);
        let n = 1;
        while (used.has(name)) { n++; name = name.replace(/(\.json)$/, '-' + n + '$1'); }
        used.add(name); files.push(name);
      }
      EXPORT.files = files;
      fileName = files[0] || '';
      EXPORT.file = fileName;
      sub2Event('已生成 ' + files.length + ' 个文件（每个账号单独一个）：' + files.join(', '));
    } else {
      const single = emails.length === 1 ? accountsOut[0].credentials.email || emails[0] : '';
      fileName = writeExportFile(accountsOut, mode, single, pool.write);
      EXPORT.files = [fileName];
      EXPORT.file = fileName;
      sub2Event('已生成文件：' + fileName + '（' + accountsOut.length + ' 个账号）');
    }
  } else if (accountsOut.length && !keepFile) {
    sub2Event('按设置跳过本地导出文件，直接推送 Sub2API');
  } else {
    sub2Event('没有成功生成任何账号');
  }

  if (importOptions && importOptions.importToSub2 && accountsOut.length) {
    // JSON 已在本机落盘兜底；导入 Sub2API 遇到瞬时网络/服务异常时再重试 2 次。
    let result = null, importErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        result = await importService.importAccounts(accountsOut, {
          importMode: importOptions.importMode,
          sourceFile: fileName,
        });
        importErr = null;
        break;
      } catch (e) {
        importErr = e;
        if (attempt < 3) {
          sub2Event('一键导入第 ' + attempt + ' 次失败，2s 后重试：' + String(e && e.message || e).split('\n')[0].slice(0, 160), 'warning');
          await sleep(2000 * attempt);
        }
      }
    }
    if (importErr) {
      sub2Event('一键导入失败：' + String(importErr && importErr.message || importErr).split('\n')[0], 'error');
    } else {
      sub2Event('一键导入完成：成功 ' + result.succeeded + '，失败 ' + result.failed);
    }
  }

  EXPORT.running = false; EXPORT.finishedAt = Date.now(); EXPORT.active = 0;
  EXPORT.reviving = [];
  if (!isolated) S.sub2ExportBusy = false;
  sub2Event((EXPORT.revive ? '复活' : '导出') + '结束：成功 ' + EXPORT.succeeded + '，失败 ' + EXPORT.failed);
}


// ---------------- 内嵌浏览器画面（截图 + 手动输入转发） ----------------

function activePage(slot) {
  const n = Number(slot);
  if (n > 0) {
    const w = workerBySlot(n);
    return w ? (w.page || (w.ctl && w.ctl.page) || null) : null;
  }
  if (S.page) return S.page;
  if (S.ctl && S.ctl.page) return S.ctl.page;
  const w = Q.workers.find((x) => x.page || (x.ctl && x.ctl.page));
  return w ? (w.page || (w.ctl && w.ctl.page)) : null;
}

async function captureBrowserFrame(slot) {
  const pg = activePage(slot);
  if (!pg) return null;
  const key = Number(slot) > 0 ? 'slot:' + Number(slot) : 'main';
  const ent = frameCache.get(key) || {};
  if (ent.buf && Date.now() - (ent.at || 0) < 450) return ent.buf;
  if (ent.promise) return await ent.promise;
  const promise = (async () => {
    try {
      const buf = await pg.screenshot({ type: 'jpeg', quality: 72, timeout: 8000 });
      frameCache.set(key, { buf, at: Date.now(), promise: null });
      return buf;
    } catch {
      return ent.buf || null;
    }
  })();
  frameCache.set(key, { buf: ent.buf || null, at: ent.at || 0, promise });
  try {
    return await promise;
  } finally {
    const cur = frameCache.get(key);
    if (cur && cur.promise === promise) cur.promise = null;
  }
}

async function handleBrowserFrame(req, res, u) {
  const buf = await captureBrowserFrame(u && u.query ? u.query.slot : '');
  if (!buf) { res.writeHead(204); res.end(); return; }
  res.writeHead(200, {
    'Content-Type': 'image/jpeg',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

async function handleBrowserInput(req, res, kind) {
  const b = await readBody(req);
  const pg = activePage(b.slot);
  if (!pg) return json(res, 409, { error: '当前没有打开着的浏览器页面' });
  try {
    if (kind === 'click') {
      const x = Number(b.x), y = Number(b.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return json(res, 400, { error: '点击坐标无效' });
      const clickCount = b.clickCount === 2 ? 2 : 1;
      await browserActions.input(pg, kind, { x, y, clickCount });
      return json(res, 200, { ok: true });
    }
    if (kind === 'wheel') {
      const x = Number(b.x), y = Number(b.y), deltaY = Number(b.deltaY);
      await browserActions.input(pg, kind, { x, y, deltaY: Number.isFinite(deltaY) ? deltaY : 0 });
      return json(res, 200, { ok: true });
    }
    if (kind === 'type') {
      const text = String(b.text || '');
      if (!text) return json(res, 400, { error: '没有要输入的文字' });
      await browserActions.input(pg, kind, { text });
      return json(res, 200, { ok: true });
    }
    if (kind === 'key') {
      const key = String(b.key || '');
      if (!key) return json(res, 400, { error: '缺少按键名' });
      await browserActions.input(pg, kind, { key });
      return json(res, 200, { ok: true });
    }
    return json(res, 400, { error: '未知操作' });
  } catch (e) {
    return json(res, 500, { error: String(e && e.message || e) });
  }
}

// 代理探查：与换 token 共用 lib/live-proxy 的实时系统代理出口，避免两处口径不一致。
const { fetch: undiciFetch } = require('undici');
const liveProxy = require('./lib/live-proxy');
const { liveDispatcher } = liveProxy;

const IP_ECHO_ENDPOINTS = ['https://api.ipify.org', 'https://icanhazip.com', 'https://ipinfo.io/ip'];
const PROBE_URL = 'https://auth.openai.com/';
const PROBE_CODES = {200: 'site_ok', 403: 'site_blocked'};
const PROBE_TOTAL_MS = 55000; // 检查代理整体超时；后端代理 60s，留 5s 余量确保引擎先返回

/**
 * 出海前置检查：任何登录 OpenAI / 导出并导入账号的动作都必须先过这里。
 * 每次实时读 WinINET 系统代理（开关梯子立即生效），未开启或节点被拒时直接拦下，
 * 不启动浏览器、不写导入任务，并给出可操作的出海提示。
 */
async function assertOutboundProxy() {
  const live = await liveDispatcher();
  try {
    if (!live.address) {
      return {
        ok: false, status: 409,
        error: '未检测到系统代理：登录、导出与一键复活需要访问 OpenAI / ChatGPT（出海）。请先开启梯子/系统代理，再重新操作。',
      };
    }
    let status = 0, reason = '';
    // 代理刚切换/握手偶发抖动时给 2 次快速复探（共 3 次）；403 属于节点被拒，立即返回不重试。
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await liveProxy.outboundFetch(PROBE_URL, {
          method: 'GET',
          signal: AbortSignal.timeout(8000),
        });
        await response.arrayBuffer();
        status = response.status;
        reason = '';
      } catch (e) {
        status = 0;
        reason = String(e && e.message || e).split('\n')[0].slice(0, 80);
      }
      if (status === 200 || status === 403) break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 600));
    }
    if (status === 200) return { ok: true };
    if (status === 403) {
      return {
        ok: false, status: 409,
        error: '系统代理已开启（' + live.address + '），但访问 OpenAI 被拒绝（HTTP 403 site_blocked）：当前节点可能无法出海，请切换代理节点或检查出海规则后再导入。',
      };
    }
    return {
      ok: false, status: 409,
      error: '系统代理已开启（' + live.address + '），但无法访问 OpenAI（'
        + (reason || ('HTTP ' + status)) + '）：请检查梯子/代理是否可用后再导入。',
    };
  } finally {
    live.close();
  }
}

function parseEchoIp(text) {
  const value = String(text || '').trim().slice(0, 64);
  if (!value) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return value.split('.').every((part) => String(Number(part)) === part && Number(part) <= 255) ? value : null;
  }
  if (!value.includes(':') || !/^[\da-f:]+$/i.test(value)) return null;
  try { return new URL('http://[' + value + ']/').hostname.slice(1, -1); } catch { return null; }
}

async function measureEgress(dispatcher, deadline) {
  for (const endpoint of IP_ECHO_ENDPOINTS) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null; // 整体超时：不再发新请求
    try {
      const response = await undiciFetch(endpoint, {
        dispatcher,
        signal: AbortSignal.timeout(Math.min(6000, remaining)),
      });
      if (!response.ok) continue;
      const value = parseEchoIp(await response.text());
      if (value) return value;
    } catch {}
  }
  return null;
}

/**
 * 代理探查：实时读取系统代理，5 次采样 auth.openai.com 首页。
 * 200 = 可访问；403 = 拒访；0 = 超时。出口 IP 由同一 dispatcher 实测。
 * 有系统代理走 ProxyAgent，无系统代理走直连 dispatcher；两者不互相推断。
 */
async function handleProxyCheck(req, res) {
  // 整体超时：后端 /api/sub2api/login/proxy-check 是 60s，这里留 5s 余量，
  // 保证引擎先回完整结果，而不是后端先断开让前端拿到 502。
  const deadline = Date.now() + PROBE_TOTAL_MS;
  const live = await liveDispatcher();
  const systemProxy = live.address;
  const dispatcher = live.dispatcher;
  let results = [];
  let proxyIp = null, directIp = null;
  try {
    proxyIp = dispatcher ? await measureEgress(dispatcher, deadline) : null;
    directIp = dispatcher ? null : await measureEgress(undefined, deadline);
    for (let i = 0; i < 5; i++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break; // 到点就结束，返回已采到的样本
      const t0 = Date.now();
      try {
        const response = await liveProxy.outboundFetch(PROBE_URL, {
          method: 'GET',
          signal: AbortSignal.timeout(Math.min(12000, remaining)),
        });
        await response.arrayBuffer(); // 丢弃 HTML 正文，不把上游自由文本带进结果
        results.push({ status: response.status, code: PROBE_CODES[response.status] || '', ms: Date.now() - t0 });
      } catch {
        results.push({ status: 0, code: '', ms: Date.now() - t0 });
      }
    }
  } finally {
    live.close();
  }
  const ok = results.filter((r) => r.status === 200);
  const blocked = results.filter((r) => r.status === 403);
  const failed = results.filter((r) => r.status === 0);
  const avgMs = results.length ? Math.round(results.reduce((sum, r) => sum + r.ms, 0) / results.length) : 0;
  const timedOut = results.length < 5; // 采样被整体 deadline 截断
  const healthy = !timedOut && ok.length >= 3 && blocked.length === 0;
  const denialCode = blocked.find((r) => r.code)?.code || null;
  const verdict = timedOut && !ok.length && !blocked.length ? '检查超时（约 55 秒）：出口长时间无响应，请检查梯子节点'
    : timedOut ? '检查超时（约 55 秒）：仅完成部分采样，' + (ok.length ? '出口可访问但不稳定，可重试' : '请检查梯子节点')
    : healthy ? '当前出口稳定，官网首页可访问，可以登录'
    : blocked.length ? '官网首页返回 403（访问被拒），换一个受支持地区的节点'
    : failed.length >= 3 ? '出口不稳定：多次超时/连接失败，检查梯子节点'
    : '出口不稳定：成功率偏低，建议换节点后重试';
  json(res, 200, {
    ok: true, samples: results.length, results, timedOut,
    systemProxy,                       // 实时读取的 WinINET 系统代理（可能为空）
    proxyConfigured: !!systemProxy,    // 反映系统代理开关，不是主进程启动 env
    proxyIp, directIp,
    directState: directIp ? 'measured' : dispatcher ? 'unavailable' : 'failed',
    proxyState: !systemProxy ? 'unavailable' : proxyIp ? 'measured' : 'failed',
    denialCode,
    verdict,
    summary: {
      ok: ok.length, blocked: blocked.length, failed: failed.length, avgMs,
      healthy, timedOut,
      verdict,
    },
  });
}

/**
 * 暂停导出/登录回传：只停止补位和重试，不关闭浏览器、不动 2FA 队列/任务。
 * 正在跑的账号完成当前这次尝试后停止；已导出文件保留。
 */
async function handleExportPause(req, res) {
  if (!S.sub2ExportBusy || !EXPORT.running) {
    return json(res, 200, { ok: false, error: '当前没有正在进行的导出/回传任务' });
  }
  EXPORT.paused = true;
  sub2Event('已暂停：不再抽取新账号、不再重试；正在进行的账号完成当前尝试后停止', 'warning');
  json(res, 200, { ok: true });
}

/** 继续导出：可传 emails 只继续指定账号（补回队列），否则继续全部剩余账号。不动 2FA 队列/任务。 */
async function handleExportResume(req, res) {
  if (!S.sub2ExportBusy || !EXPORT.running) {
    return json(res, 200, { ok: false, error: '当前没有正在进行的导出/回传任务' });
  }
  const b = await readBody(req);
  const picked = Array.isArray(b.emails) ? b.emails.map(x => String(x || '').trim()).filter(Boolean) : [];
  if (picked.length && Array.isArray(EXPORT._queue)) {
    // 只继续所选账号：用所选账号替换剩余队列
    EXPORT._queue.length = 0;
    for (const e of picked) EXPORT._queue.push(e);
    EXPORT.total = EXPORT.done + EXPORT._queue.length + EXPORT.active;
    sub2Event('已继续：只执行所选 ' + picked.length + ' 个账号', 'success');
  } else {
    sub2Event('已继续：恢复抽取剩余账号', 'success');
  }
  EXPORT.paused = false;
  const kick = EXPORT._resume;
  EXPORT._resume = null;
  if (typeof kick === 'function') setTimeout(kick, 0);
  json(res, 200, { ok: true, resumed: true });
}

async function handleCancel(req, res) {
  const q = queueObj();
  const wasExporting = !!S.sub2ExportBusy;
  if (wasExporting) EXPORT.cancel = true;
  if (q.running) { q.stopRequested = true; q.running = false; persistQueue(); }
  for (const w of [...Q.workers]) {
    const it = w.item;
    if (it) {
      if (it.status === 'running') { it.status = 'pending'; it.step = ''; it.error = ''; }
      else if (it.status === 'waiting' || it.status === 'exporting' || it.status === 'codex') { it.status = 'expired'; it.step = 'expired'; it.error = ''; }
      it.slot = 0;
      it.deadline = 0;
    }
    await closeQueueWorker(w);
  }
  persistQueue();
  S.phase = 'cancelled';
  pushLog('已取消，正在关闭浏览器。' + (wasExporting ? '正在进行的 sub2api 导出会被中断（已导出的文件保留）。' : '已改好的 2FA 不受影响，可稍后在「sub2api 导出」重新登录导出。'));
  await cleanupBrowser();
  json(res, 200, { ok: true });
}

/** 内嵌浏览器工具栏：后退 / 前进 / 刷新（相当于正常浏览器窗口上的按钮）。 */
async function handleBrowserNav(req, res) {
  const b = await readBody(req);
  const pg = activePage(b.slot);
  if (!pg) return json(res, 409, { error: '当前没有打开着的浏览器页面' });
  const action = String(b.action || '');
  try {
    if (!['back', 'forward', 'reload'].includes(action)) return json(res, 400, { error: '未知操作：' + action });
    await browserActions.navigate(pg, action).catch(() => {});
    return json(res, 200, { ok: true, url: (() => { try { return pg.url(); } catch { return ''; } })() });
  } catch (e) {
    return json(res, 500, { error: String(e && e.message || e) });
  }
}

async function handleReset(req, res) {
  if (queueRunning()) return json(res, 409, { error: '队列还在跑，请先点「停止队列」。' });
  await resetAll();
  json(res, 200, { ok: true });
}

const migration = createMigrationApi({
  json, store, totp, oauth: oauthLib, runExportPool, runCodexStandalone,
  captureCodexOAuth, markPhoneVerified,
  importDocument: importService.importDocument,
  isLegacyBusy: () => legacyBusy(S, Q, EXPORT, DUMBTEST, browserIsOpen()) || Date.now() < guardPauseUntil,
});

// 后端通过请求头带来一次性的 Sub2API 连接（base64 JSON，不落盘、不进日志）。
// 仅接受本机回环来源，避免外部直接向引擎注入配置。
function requestConnection(req) {
  const remote = String((req.socket && req.socket.remoteAddress) || '');
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return null;
  // 后端用 winreg 实时读取的系统代理（base64 host:port，空值即代理已关闭），
  // 仅接受本机回环来源；每次请求更新，开关梯子立即生效。
  const proxyHeader = req.headers['x-ldxp-system-proxy'];
  if (typeof proxyHeader === 'string' && proxyHeader.length <= 512) {
    try {
      liveProxy.setInjectedProxy(Buffer.from(proxyHeader, 'base64').toString('utf8'));
    } catch {}
  }
  const raw = req.headers['x-ldxp-sub2api-connection'];
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  try {
    const cfg = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    if (!cfg || typeof cfg !== 'object' || cfg.enabled !== true) return null;
    return cfg;
  } catch { return null; }
}

async function dispatchRequest(req, res) {
  const u = url.parse(req.url, true);
  let release;
  try {
    if (u.pathname.startsWith('/api/migration/')) return await migration.handle(req, res, u);
    if (u.pathname.startsWith('/api/')) {
      release = migration.enterLegacy(req.method, u.pathname);
      if (!release) return json(res, 409, { ok: false, error: '当前导出或授权任务进行中，请稍候再操作' });
    }
    if (req.method === 'GET' && u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) return serveStatic(res, 'index.html');
    if (req.method === 'GET' && u.pathname.startsWith('/public/')) return serveStatic(res, u.pathname.slice('/public/'.length));
    if (req.method === 'GET' && u.pathname === '/api/state') return json(res, 200, snapshot());
    if (req.method === 'GET' && u.pathname === '/api/logs') return handleLogs(req, res, u);
    if (req.method === 'GET' && u.pathname === '/api/debug') return await handleDebug(req, res);
    if (req.method === 'GET' && u.pathname === '/api/browser/frame') return await handleBrowserFrame(req, res, u);
    if (req.method === 'POST' && u.pathname === '/api/browser/click') return await handleBrowserInput(req, res, 'click');
    if (req.method === 'POST' && u.pathname === '/api/browser/wheel') return await handleBrowserInput(req, res, 'wheel');
    if (req.method === 'POST' && u.pathname === '/api/browser/type') return await handleBrowserInput(req, res, 'type');
    if (req.method === 'POST' && u.pathname === '/api/browser/key') return await handleBrowserInput(req, res, 'key');
    if (req.method === 'POST' && u.pathname === '/api/browser/nav') return await handleBrowserNav(req, res);
    if (req.method === 'POST' && u.pathname === '/api/start') return await handleStart(req, res);
    if (req.method === 'POST' && u.pathname === '/api/queue/add') return await handleQueueAdd(req, res);
    if (req.method === 'POST' && u.pathname === '/api/queue/start') return await handleQueueStart(req, res);
    if (req.method === 'POST' && u.pathname === '/api/queue/stop') return await handleQueueStop(req, res);
    if (req.method === 'POST' && u.pathname === '/api/queue/clear') return await handleQueueClear(req, res);
    if (req.method === 'POST' && u.pathname === '/api/queue/remove') return await handleQueueRemove(req, res);
    if (req.method === 'POST' && u.pathname === '/api/codex') return await handleCodex(req, res);
    if (req.method === 'POST' && u.pathname === '/api/cancel') return await handleCancel(req, res);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/export/pause') return await handleExportPause(req, res);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/export/resume') return await handleExportResume(req, res);
    if (req.method === 'POST' && u.pathname === '/api/reset') return await handleReset(req, res);
    if (req.method === 'GET' && u.pathname === '/api/vault') return json(res, 200, vaultSnapshot());
    if (req.method === 'POST' && u.pathname === '/api/vault/add') return await handleVaultAdd(req, res);
    if (req.method === 'POST' && u.pathname === '/api/vault/delete') return await handleVaultDelete(req, res);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/export') return await handleSub2Export(req, res);
    if (req.method === 'POST' && u.pathname === '/api/login-import') return await handleLoginImport(req, res);
    if (req.method === 'GET' && u.pathname === '/api/proxy/check') return await handleProxyCheck(req, res);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/status') return await handleSub2Status(req, res);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/events') return await handleSub2Events(req, res, u);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/download') return await handleSub2Download(req, res, u);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/clear') return await handleSub2ClearFile(req, res, u);
    if (req.method === 'POST' && u.pathname === '/api/dumb-test/start') return await handleDumbTestStart(req, res);
    if (req.method === 'GET' && u.pathname === '/api/dumb-test/status') return await handleDumbTestStatus(req, res);
    if (req.method === 'POST' && u.pathname === '/api/dumb-test/pause') return await handleDumbTestPause(req, res);
    if (req.method === 'POST' && u.pathname === '/api/dumb-test/resume') return await handleDumbTestResume(req, res);
    const dumbTestMatch = u.pathname.match(/^\/api\/sub2api\/accounts\/(\d+)\/dumb-test$/);
    if (dumbTestMatch && req.method === 'POST') return await handleSub2DumbTest(req, res, dumbTestMatch[1]);
    const modelListMatch = u.pathname.match(/^\/api\/sub2api\/accounts\/(\d+)\/models$/);
    if (modelListMatch && req.method === 'GET') return await handleSub2AccountModels(req, res, modelListMatch[1]);
    const accountMatch = u.pathname.match(/^\/api\/sub2api\/accounts\/(\d+)(?:\/(schedulable|clear-error|clear-rate-limit|recover-state|reset-quota|refresh|test))?$/);
    if (accountMatch) {
      const id = accountMatch[1], action = accountMatch[2];
      if (!action && req.method === 'GET') return await handleSub2AccountGet(req, res, id);
      if (!action && req.method === 'PUT') return await handleSub2AccountUpdate(req, res, id);
      if (action && req.method === 'POST') return await handleSub2AccountAction(req, res, id, action);
    }
    const quotaMatch = u.pathname.match(/^\/api\/sub2api\/accounts\/(\d+)\/quota\/refresh$/);
    if (quotaMatch && req.method === 'POST') return await handleSub2QuotaRefresh(req, res, quotaMatch[1]);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/accounts') return await handleSub2AccountsList(req, res, u);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/proxies') return await handleSub2Proxies(req, res, u);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/config/test') return await handleSub2ConfigTest(req, res);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/groups') return await handleSub2Groups(req, res);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/import') return await handleSub2Import(req, res);
    if (req.method === 'POST' && u.pathname === '/api/convert-json') return await handleConvertJson(req, res);
    if (req.method === 'POST' && u.pathname === '/api/convert-json/import') return await handleConvertJsonImport(req, res);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/import/jobs') return await handleSub2ImportJobs(req, res);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/import/retry') return await handleSub2ImportRetry(req, res);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/import/events') return await handleSub2ImportEvents(req, res, u);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/accounts/status') return await handleSub2RemoteStatus(req, res);
    if (req.method === 'GET' && u.pathname === '/api/sub2api/revive/accounts') return await handleReviveAccounts(req, res);
    if (req.method === 'POST' && u.pathname === '/api/sub2api/revive/one') return await handleReviveOne(req, res);
    if (req.method === 'POST' && u.pathname === '/api/phone/verify') return await handlePhoneVerify(req, res);
    if (req.method === 'GET' && u.pathname === '/api/settings') return json(res, 200, settingsSnapshot());
    if (req.method === 'POST' && u.pathname === '/api/settings') return await handleSettingsSave(req, res);
    if (req.method === 'GET' && u.pathname === '/api/preview-totp') {
      try { return json(res, 200, { code: totp.generate(totp.normalizeSecret(String(u.query.secret || ''))), remaining: totp.remaining() }); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    console.error(e);
    try { json(res, 500, { error: e.message }); } catch {}
  } finally { release?.(); }
}

const server = http.createServer((req, res) => {
  return importService.runWithConfig(requestConnection(req), () => dispatchRequest(req, res));
});

server.listen(PORT, HOST, () => {
  const address = `http://${HOST}:${PORT}`;
  console.log(`ChatGPT 2FA 工具已启动： ${address}`);
  // 常驻守护：自动化 Chrome 窗口一出现就立刻藏掉（不进任务栏 / Alt-Tab）
  try {
    const b = require('./lib/browser');
    if (b && typeof b.startChromeWindowWatcher === 'function') b.startChromeWindowWatcher();
  } catch (e) { console.log('[warn] Chrome 窗口隐藏守护启动失败：' + (e && e.message)); }
  if (process.env.NOAUTO !== '1' && process.platform === 'win32') {
    try {
      require('child_process').spawn('cmd', ['/c', 'start', '', address], { detached: true, stdio: 'ignore' }).unref();
    } catch {}
  }
});
