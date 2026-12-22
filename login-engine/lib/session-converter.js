'use strict';

/**
 * 把外部工具导出的 session JSON 转换成 sub2api 可导入的账号文档。
 * 参考 gtxx3600/GPTSession2CPAandSub2API 的转换思路，复用本项目 sub2api.js 的构造器。
 *
 * 支持输入（可单个对象 / 数组 / 嵌套对象）：
 *  - ChatGPT Web session：{ user.email, accessToken, sessionToken, expires, account.id/planType }
 *  - 9router OAuth：{ accessToken, refreshToken, expiresAt, providerSpecificData.chatgptAccountId }
 *  - Codex 原生 auth.json：{ auth_mode, tokens.access_token/refresh_token/id_token/account_id, last_refresh }
 *  - AxonHub auth.json：{ tokens.access_token/refresh_token/id_token, last_refresh }
 *  - Codex-Manager：{ tokens.access_token/refresh_token/id_token, meta.label }
 */

const sub2api = require('./sub2api');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function firstNonEmpty(...values) {
  for (const v of values) {
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string' && !v.trim()) continue;
    return v;
  }
  return undefined;
}

/** 递归收集所有「看起来像 session」的对象（含 token + 身份信息） */
function collectSessions(value, sourceName = 'pasted-json') {
  const found = [];
  const visited = new WeakSet();
  function visit(item, path) {
    if (!isPlainObject(item) && !Array.isArray(item)) return;
    if (isPlainObject(item)) {
      if (visited.has(item)) return;
      visited.add(item);
      const token = firstNonEmpty(
        item.accessToken, item.access_token,
        item.tokens && item.tokens.accessToken, item.tokens && item.tokens.access_token,
        item.token && item.token.accessToken, item.token && item.token.access_token,
        item.credentials && item.credentials.accessToken, item.credentials && item.credentials.access_token,
      );
      const identity = isPlainObject(item.user)
        || firstNonEmpty(item.email, item.name, item.label, item.meta && item.meta.label,
          item.tokens && (item.tokens.accountId || item.tokens.account_id),
          item.providerSpecificData && item.providerSpecificData.chatgptAccountId,
          item.id);
      if (token && identity) { found.push({ value: item, sourceName, path }); return; }
      for (const [k, child] of Object.entries(item)) {
        if (k === 'accessToken' || k === 'access_token' || k === 'sessionToken' || k === 'session_token') continue;
        visit(child, path + '.' + k);
      }
    } else if (Array.isArray(item)) {
      item.forEach((child, i) => visit(child, path + '[' + i + ']'));
    }
  }
  visit(value, '$');
  return found;
}

function normalizeTime(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'number') return v > 1e12 ? v : (v > 1e9 ? v * 1000 : v * 1000);
  const n = Number(v);
  if (Number.isFinite(n)) return n > 1e12 ? n : (n > 1e9 ? n * 1000 : n * 1000);
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : undefined;
}

/**
 * 把一个 session 对象转换为 sub2api 账号对象。
 * 复用 sub2api.buildSub2apiAccountFromOAuth，它接受 { access_token, refresh_token, id_token, ... }。
 */
function convertSession(item, options = {}) {
  const rec = item.value || item;
  const tokens = {
    access_token: firstNonEmpty(
      rec.accessToken, rec.access_token,
      rec.tokens && rec.tokens.accessToken, rec.tokens && rec.tokens.access_token,
      rec.token && rec.token.accessToken, rec.token && rec.token.access_token,
      rec.credentials && rec.credentials.accessToken, rec.credentials && rec.credentials.access_token,
    ),
    refresh_token: firstNonEmpty(
      rec.refreshToken, rec.refresh_token,
      rec.tokens && rec.tokens.refreshToken, rec.tokens && rec.tokens.refresh_token,
      rec.token && rec.token.refreshToken, rec.token && rec.token.refresh_token,
      rec.credentials && rec.credentials.refresh_token,
    ),
    id_token: firstNonEmpty(
      rec.idToken, rec.id_token,
      rec.tokens && rec.tokens.idToken, rec.tokens && rec.tokens.id_token,
      rec.token && rec.token.idToken, rec.token && rec.token.id_token,
      rec.credentials && rec.credentials.id_token,
    ),
  };
  if (!tokens.access_token) throw new Error('缺少 accessToken');

  const payload = sub2api.decodeJwtPayload(tokens.access_token) || {};
  const auth = (payload['https://api.openai.com/auth'] && typeof payload['https://api.openai.com/auth'] === 'object')
    ? payload['https://api.openai.com/auth'] : {};

  const email = firstNonEmpty(
    rec.user && rec.user.email, rec.email, rec.meta && rec.meta.label, rec.label,
    rec.credentials && rec.credentials.email, rec.providerSpecificData && rec.providerSpecificData.email,
    payload.email, auth.email,
  );
  const accountId = firstNonEmpty(
    rec.account && rec.account.id, rec.account_id,
    rec.tokens && (rec.tokens.accountId || rec.tokens.account_id),
    rec.chatgptAccountId, rec.chatgpt_account_id,
    rec.meta && (rec.meta.chatgptAccountId || rec.meta.chatgpt_account_id),
    rec.providerSpecificData && (rec.providerSpecificData.chatgptAccountId || rec.providerSpecificData.chatgpt_account_id),
    rec.credentials && rec.credentials.chatgpt_account_id,
    auth.chatgpt_account_id,
  );
  const userId = firstNonEmpty(
    rec.user && rec.user.id, rec.user_id, rec.chatgptUserId,
    rec.providerSpecificData && (rec.providerSpecificData.chatgptUserId || rec.providerSpecificData.chatgpt_user_id),
    auth.chatgpt_user_id, auth.user_id,
  );
  const planType = firstNonEmpty(
    rec.account && (rec.account.planType || rec.account.plan_type), rec.planType, rec.plan_type,
    rec.providerSpecificData && (rec.providerSpecificData.chatgptPlanType || rec.providerSpecificData.chatgpt_plan_type),
    rec.credentials && rec.credentials.plan_type,
    auth.chatgpt_plan_type,
  );
  const orgId = firstNonEmpty(auth.organization_id, auth.poid);
  const expNum = Number(payload.exp) || 0;
  const name = firstNonEmpty(email, rec.name, item.sourceName, 'ChatGPT Account');

  const account = sub2api.buildSub2apiAccountFromOAuth(
    Object.assign({}, tokens, {
      expires_at: expNum > 0 ? expNum : undefined,   // buildSub2apiAccountFromOAuth 按秒处理
      plan_type: planType,
      email,
      organization_id: orgId,
      chatgpt_account_id: accountId,
      chatgpt_user_id: userId,
    }),
    { name, email, accountId },
  );
  return { account, email, name, hasRefresh: !!tokens.refresh_token, sourceName: item.sourceName || 'pasted-json', path: item.path || '' };
}

/**
 * 主入口：粘贴文本 → { accounts, issues, document }
 */
function convertText(text, options = {}) {
  const s = String(text || '').trim();
  if (!s) throw new Error('请先粘贴 JSON');
  let parsed;
  try { parsed = JSON.parse(s); } catch (e) { throw new Error('JSON 解析失败：' + e.message); }
  const sessions = collectSessions(parsed);
  if (!sessions.length) throw new Error('没有在 JSON 里找到可用的 session（需要含 accessToken 和身份信息）');
  const accounts = [];
  const issues = [];
  for (const sess of sessions) {
    try { accounts.push(convertSession(sess, options)); }
    catch (e) { issues.push({ path: sess.path, error: String(e && e.message || e) }); }
  }
  const document = sub2api.buildSub2apiDocument(accounts.map((a) => a.account));
  return { accounts, issues, document };
}

module.exports = { convertText, collectSessions, convertSession };
