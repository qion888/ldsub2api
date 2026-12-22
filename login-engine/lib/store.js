'use strict';

/**
 * 本地账号仓库（data/accounts.json）
 * 存：邮箱、密码、当前 TOTP 密钥（Base32）、otpauth 链接、时间。
 * 只在 127.0.0.1 的本地界面里显示，不联网上传。
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'accounts.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const QUEUE_FILE = path.join(DATA_DIR, 'queue.json');
const PENDING_FILE = path.join(DATA_DIR, 'pending-enroll.json');
const IMPORTS_FILE = path.join(DATA_DIR, 'imports.json');

/** Sub2API 连接配置默认值（与 2FA 网站设置同存在 settings.json，但独立命名空间）。 */
function defaultSub2Config() {
  return {
    enabled: false,
    baseUrl: '',
    authMode: 'admin-key', // admin-key | jwt
    apiKeyEnv: 'SUB2API_ADMIN_API_KEY',
    apiKeyStored: '',
    apiKeyMasked: '',
    groupIds: [],
    importMode: 'data', // data | codex-session
    skipDefaultGroupBind: false,
    dedupeOnImport: true, // 导入/登录回传前检测 sub2api 是否已有同名账号，避免重复
    proxyMode: 'direct',
    proxyId: 0,
    concurrency: 10,
    priority: 1,
    autoImportAfter2fa: false,
    keepLocalExport: true,
    verifyTls: true,
    timeoutMs: 15000,
  };
}

function normalizeSub2Config(raw) {
  const d = defaultSub2Config();
  if (!raw || typeof raw !== 'object') return d;
  const out = Object.assign({}, d, raw);
  out.groupIds = Array.isArray(raw.groupIds)
    ? raw.groupIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)
    : [];
  out.timeoutMs = Math.min(120000, Math.max(3000, parseInt(raw.timeoutMs, 10) || d.timeoutMs));
  out.concurrency = Math.min(100, Math.max(1, parseInt(raw.concurrency, 10) || d.concurrency));
  out.priority = Math.min(100, Math.max(0, parseInt(raw.priority, 10) || d.priority));
  out.enabled = !!raw.enabled;
  out.autoImportAfter2fa = !!raw.autoImportAfter2fa;
  out.keepLocalExport = raw.keepLocalExport !== false;
  out.verifyTls = raw.verifyTls !== false;
  out.skipDefaultGroupBind = !!raw.skipDefaultGroupBind;
  out.dedupeOnImport = raw.dedupeOnImport !== false; // 默认开启，只有显式 false 才关闭
  out.authMode = raw.authMode === 'jwt' ? 'jwt' : 'admin-key';
  out.importMode = raw.importMode === 'codex-session' ? 'codex-session' : 'data';
  out.proxyMode = ['direct', 'specified', 'random', 'least_used'].includes(raw.proxyMode) ? raw.proxyMode : 'direct';
  return out;
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function load() {
  try {
    if (!fs.existsSync(FILE)) return { version: 2, accounts: [] };
    const raw = fs.readFileSync(FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.accounts)) return { version: 2, accounts: [] };
    return data;
  } catch {
    return { version: 2, accounts: [] };
  }
}

function save(data) {
  ensureDir();
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2), 'utf8');
}

function find(email) {
  const data = load();
  const key = String(email || '').trim().toLowerCase();
  return data.accounts.find((a) => String(a.email || '').toLowerCase() === key) || null;
}

function list() {
  const data = load();
  return data.accounts.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

/**
 * 新增或更新一条。
 * password / secret 传 undefined 表示「不知道，保留原值」；传 '' 才会清空。
 */
function addOrUpdate(account) {
  const data = load();
  const key = String(account.email || '').trim().toLowerCase();
  const existing = data.accounts.find((a) => String(a.email || '').toLowerCase() === key);
  const now = new Date().toISOString();
  const record = existing
    ? existing
    : { email: account.email, password: '', secret: '', otpauth: '', createdAt: now, updatedAt: now };

  record.email = account.email;
  record.updatedAt = now;
  if (account.password !== undefined) record.password = String(account.password);
  if (account.secret !== undefined) {
    record.secret = account.secret;
    record.otpauth = account.otpauth || buildOtpauth(account.email, account.secret);
  }
  // 会员信息（导出 sub2api / 登录时顺带获取；不是必填）
  if (account.planType !== undefined) record.planType = String(account.planType || '');
  if (account.planExpiresAt !== undefined) record.planExpiresAt = String(account.planExpiresAt || '');
  if (account.planType !== undefined || account.planExpiresAt !== undefined) record.planUpdatedAt = now;
  if (account.phoneVerifiedAt !== undefined) record.phoneVerifiedAt = String(account.phoneVerifiedAt || '');
  // OAuth token（仅存 accounts.json，不写进 2fa-*.txt 文本备份）：用于降智测试免登录直连
  if (account.accessToken !== undefined) record.accessToken = String(account.accessToken || '');
  if (account.refreshToken !== undefined) record.refreshToken = String(account.refreshToken || '');
  if (account.tokenExpiresAt !== undefined) record.tokenExpiresAt = String(account.tokenExpiresAt || '');
  if (account.chatgptAccountId !== undefined) record.chatgptAccountId = String(account.chatgptAccountId || '');
  if (account.clientId !== undefined) record.clientId = String(account.clientId || '');
  // 授权异常标记（查询返回 401 / invalidated 等）：供「一键复活」识别可复活账号
  if (account.authProblem !== undefined) {
    if (account.authProblem) record.authProblem = typeof account.authProblem === 'object'
      ? account.authProblem
      : { reason: String(account.authProblem), at: now };
    else delete record.authProblem;
  }
  if (account.sub2api && typeof account.sub2api === 'object') {
    record.sub2api = Object.assign({}, record.sub2api || {}, account.sub2api);
  }
  if (!record.otpauth && record.secret) record.otpauth = buildOtpauth(record.email, record.secret);

  if (!existing) data.accounts.push(record);
  save(data);

  // 再存一份好读的文本备份，方便人工查看/导入
  try {
    const safe = String(account.email).replace(/[^a-zA-Z0-9@._-]/g, '_');
    fs.writeFileSync(
      path.join(DATA_DIR, `2fa-${safe}.txt`),
      [
        'ChatGPT 账号（本机保存）',
        '邮箱: ' + record.email,
        '密码: ' + (record.password || ''),
        '2FA 密钥: ' + (record.secret || ''),
        'otpauth: ' + (record.otpauth || ''),
        '保存时间: ' + record.updatedAt,
        '',
      ].join('\n'),
      'utf8'
    );
  } catch {}

  return record;
}

function remove(email) {
  const data = load();
  const key = String(email || '').trim().toLowerCase();
  const before = data.accounts.length;
  data.accounts = data.accounts.filter((a) => String(a.email || '').toLowerCase() !== key);
  if (data.accounts.length === before) return false;
  save(data);
  try {
    const safe = String(email).replace(/[^a-zA-Z0-9@._-]/g, '_');
    const f = path.join(DATA_DIR, `2fa-${safe}.txt`);
    if (fs.existsSync(f)) fs.unlinkSync(f);
  } catch {}
  return true;
}

function buildOtpauth(email, secret) {
  return (
    'otpauth://totp/' +
    encodeURIComponent('OpenAI:' + email) +
    '?secret=' + secret +
    '&issuer=OpenAI'
  );
}

// ---------------- 回传额度 ----------------
// 一个账号完成「改 2FA + 退出所有会话」= 1 个额度；每成功回传一次 Codex 授权链接，消耗 1 个。

function markTwofaChanged(email) {
  const data = load();
  const key = String(email || '').trim().toLowerCase();
  const rec = data.accounts.find((a) => String(a.email || '').toLowerCase() === key);
  if (!rec) return false;
  rec.twofaChangedAt = new Date().toISOString();
  rec.quotaUsedAt = '';
  save(data);
  return true;
}

function markQuotaUsed(email) {
  const data = load();
  const key = String(email || '').trim().toLowerCase();
  const rec = data.accounts.find((a) => String(a.email || '').toLowerCase() === key);
  if (!rec) return false;
  rec.quotaUsedAt = new Date().toISOString();
  save(data);
  return true;
}

/** 标记账号授权异常（查询 401/invalidated 等），供一键复活识别。reason 为简短原因。 */
function markAuthProblem(email, reason) {
  const data = load();
  const key = String(email || '').trim().toLowerCase();
  const rec = data.accounts.find((a) => String(a.email || '').toLowerCase() === key);
  if (!rec) return false;
  rec.authProblem = { reason: String(reason || '查询返回 401').slice(0, 300), at: new Date().toISOString() };
  save(data);
  return true;
}

/** 清除账号授权异常标记（复活成功 / 查询恢复正常时）。 */
function clearAuthProblem(email) {
  const data = load();
  const key = String(email || '').trim().toLowerCase();
  const rec = data.accounts.find((a) => String(a.email || '').toLowerCase() === key);
  if (!rec || !rec.authProblem) return false;
  delete rec.authProblem;
  save(data);
  return true;
}

function quotaState() {
  const accounts = load().accounts;
  const pick = (a) => ({
    email: a.email, password: a.password || '', secret: a.secret || '',
    twofaChangedAt: a.twofaChangedAt || '', quotaUsedAt: a.quotaUsedAt || '',
  });
  const ready = accounts.filter((a) => a.twofaChangedAt && !a.quotaUsedAt).map(pick)
    .sort((a, b) => String(a.twofaChangedAt).localeCompare(String(b.twofaChangedAt)));
  const used = accounts.filter((a) => a.quotaUsedAt).map(pick)
    .sort((a, b) => String(b.quotaUsedAt).localeCompare(String(a.quotaUsedAt)));
  return { available: ready, used };
}

// ---------------- 长期设置（2FA 网站默认值） ----------------

const DEFAULT_DUMB_PRESETS = ['Ciallo', 'hi', 'Hello, who are you?', '用一句话介绍你自己'];

function normalizeDumbTest(j) {
  const raw = (j && typeof j === 'object') ? j : {};
  let presets = Array.isArray(raw.presets) ? raw.presets.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 50) : [];
  if (!presets.length) presets = DEFAULT_DUMB_PRESETS.slice();
  return { prompt: String(raw.prompt || 'Ciallo'), model: String(raw.model || ''), presets };
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const j = JSON.parse(raw) || {};
    return {
      twofaSiteUrl: String(j.twofaSiteUrl || ''),
      siteEmail: String(j.siteEmail || ''),
      sitePassword: String(j.sitePassword || ''),
      queueSlots: clampInt(j.queueSlots, 5, 1, 10),
      exportSlots: clampInt(j.exportSlots, 5, 1, 10),
      keepAliveMinutes: clampInt(j.keepAliveMinutes, 30, 1, 240),
      sub2api: normalizeSub2Config(j.sub2api),
      dumbTest: normalizeDumbTest(j.dumbTest),
    };
  } catch {
    return { twofaSiteUrl: '', siteEmail: '', sitePassword: '', queueSlots: 5, exportSlots: 5, keepAliveMinutes: 30, sub2api: defaultSub2Config(), dumbTest: normalizeDumbTest(null) };
  }
}

function clampInt(v, dflt, min, max) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

function saveSettings(s) {
  ensureDir();
  // 保存前留一份备份，避免误操作把整份配置清空。
  try { if (fs.existsSync(SETTINGS_FILE)) fs.copyFileSync(SETTINGS_FILE, SETTINGS_FILE + '.bak'); } catch {}
  const cur = loadSettings();
  if (s.twofaSiteUrl !== undefined) cur.twofaSiteUrl = String(s.twofaSiteUrl || '');
  if (s.siteEmail !== undefined) cur.siteEmail = String(s.siteEmail || '');
  if (s.sitePassword !== undefined) cur.sitePassword = String(s.sitePassword || '');
  if (s.queueSlots !== undefined) cur.queueSlots = clampInt(s.queueSlots, 5, 1, 10);
  if (s.exportSlots !== undefined) cur.exportSlots = clampInt(s.exportSlots, 5, 1, 10);
  if (s.keepAliveMinutes !== undefined) cur.keepAliveMinutes = clampInt(s.keepAliveMinutes, 30, 1, 240);
  if (s.sub2api !== undefined) cur.sub2api = normalizeSub2Config(Object.assign({}, cur.sub2api || {}, s.sub2api));
  if (s.dumbTest !== undefined) cur.dumbTest = normalizeDumbTest(s.dumbTest);
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(cur, null, 2), 'utf8');
  return cur;
}

/** 只返回用于界面的配置副本：管理员密钥永远脱敏。 */
function settingsForUi() {
  const cur = loadSettings();
  const sub = Object.assign({}, cur.sub2api);
  const key = String(sub.apiKeyStored || '');
  sub.apiKeyStored = '';
  sub.apiKeyMasked = key ? maskSecret(key) : '';
  sub.hasStoredKey = !!key;
  return Object.assign({}, cur, { sub2api: sub });
}

function maskSecret(value) {
  const s = String(value || '');
  if (!s) return '';
  if (s.length <= 12) return s.slice(0, 4) + '…' + s.slice(-4);
  return s.slice(0, 8) + '…' + s.slice(-4);
}

// ---------------- 队列（持久化） ----------------

function loadQueue() {
  try {
    const raw = fs.readFileSync(QUEUE_FILE, 'utf8');
    const j = JSON.parse(raw);
    if (j && Array.isArray(j.items)) return j;
  } catch {}
  return { items: [] };
}

function saveQueue(q) {
  ensureDir();
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(q, null, 2), 'utf8');
}

// ---------------- 导出记录（data/exports.json）：每个账号 最近一次导出文件/时间/方式 ----------------

const EXPORTS_FILE = path.join(DATA_DIR, 'exports.json');
const DUMBTEST_FILE = path.join(DATA_DIR, 'dumb-tests.json');

function loadExports() {
  try {
    const j = JSON.parse(fs.readFileSync(EXPORTS_FILE, 'utf8'));
    return (j && typeof j === 'object') ? j : {};
  } catch { return {}; }
}

function markExported(email, info) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return;
  const all = loadExports();
  all[key] = Object.assign({ email, exportedAt: new Date().toISOString() }, info || {});
  try { fs.writeFileSync(EXPORTS_FILE, JSON.stringify(all, null, 2), 'utf8'); } catch {}
}

function loadDumbTests() {
  try {
    const j = JSON.parse(fs.readFileSync(DUMBTEST_FILE, 'utf8'));
    return Array.isArray(j) ? j : (j && Array.isArray(j.results) ? j.results : []);
  } catch { return []; }
}

function saveDumbTests(results) {
  try { fs.writeFileSync(DUMBTEST_FILE, JSON.stringify(Array.isArray(results) ? results : [], null, 2), 'utf8'); } catch {}
}

function addDumbTest(result) {
  const all = loadDumbTests();
  all.unshift(Object.assign({ testedAt: new Date().toISOString() }, result || {}));
  saveDumbTests(all.slice(0, 200));
  return all.slice(0, 200);
}

function exportInfo(email) {
  return loadExports()[String(email || '').trim().toLowerCase()] || null;
}

/**
 * 新 TOTP 已经 mfa/enroll 拿到、但还没 activate 成功时，先把密钥落盘，
 * 防止中途出错丢了新密钥。激活并写入账号仓库后调用 clearPendingEnroll 删除。
 */
function savePendingEnroll(obj) {
  ensureDir();
  fs.writeFileSync(PENDING_FILE, JSON.stringify(obj, null, 2), 'utf8');
}

function loadPendingEnroll() {
  try {
    const raw = fs.readFileSync(PENDING_FILE, 'utf8');
    return JSON.parse(raw);
  } catch { return null; }
}

function clearPendingEnroll() {
  try { if (fs.existsSync(PENDING_FILE)) fs.unlinkSync(PENDING_FILE); } catch {}
}

// ---------------- Sub2API 一键导入记录（data/imports.json） ----------------

function loadImports() {
  try {
    const j = JSON.parse(fs.readFileSync(IMPORTS_FILE, 'utf8'));
    if (j && Array.isArray(j.jobs)) return j;
  } catch {}
  return { jobs: [] };
}

function saveImports(data) {
  ensureDir();
  const jobs = Array.isArray(data && data.jobs) ? data.jobs.slice(0, 500) : [];
  fs.writeFileSync(IMPORTS_FILE, JSON.stringify({ jobs }, null, 2), 'utf8');
}

function addImportJob(job) {
  const data = loadImports();
  const record = Object.assign({
    id: '', email: '', mode: 'data', status: 'running', attempts: 1,
    remoteAccountId: '', sourceFile: '', error: '', createdAt: new Date().toISOString(), finishedAt: '',
  }, job || {});
  data.jobs.unshift(record);
  saveImports(data);
  return record;
}

function updateImportJob(id, patch) {
  const data = loadImports();
  const job = data.jobs.find((x) => x.id === id);
  if (!job) return null;
  Object.assign(job, patch || {});
  if (job.status === 'succeeded' || job.status === 'failed') job.finishedAt = job.finishedAt || new Date().toISOString();
  saveImports(data);
  return job;
}

function getImportJob(id) {
  return loadImports().jobs.find((x) => x.id === id) || null;
}

function listImportJobs() {
  return loadImports().jobs.slice(0, 200);
}

function markAccountImported(email, info) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return null;
  const data = load();
  const rec = data.accounts.find((a) => String(a.email || '').toLowerCase() === key);
  if (!rec) return null;
  rec.sub2api = Object.assign({}, rec.sub2api || {}, info || {}, { importedAt: new Date().toISOString() });
  save(data);
  return rec.sub2api;
}

module.exports = { load, save, find, list, addOrUpdate, remove, buildOtpauth, DATA_DIR,
  loadSettings, saveSettings, settingsForUi, maskSecret, loadQueue, saveQueue,
  savePendingEnroll, loadPendingEnroll, clearPendingEnroll,
  loadExports, markExported, exportInfo, loadDumbTests, saveDumbTests, addDumbTest,
  markTwofaChanged, markQuotaUsed, quotaState, markAuthProblem, clearAuthProblem,
  loadImports, addImportJob, updateImportJob, getImportJob, listImportJobs, markAccountImported };
