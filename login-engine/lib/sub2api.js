'use strict';

/**
 * 把 ChatGPT Web session（/api/auth/session 的 JSON）转成 sub2api「导入数据」可用的账号对象。
 * 结构参考 gtxx3600/GPTSession2CPAandSub2API：
 *   { exported_at, proxies: [], accounts: [ { platform:"openai", type:"oauth", credentials:{ access_token,... } } ] }
 *
 * 注意：ChatGPT Web session 通常没有 refresh_token，生成的账号只能靠 access_token，
 * 到期后 sub2api 无法自动刷新（sub2api 的 auto_pause_on_expired 会把它暂停）。
 */

function firstNonEmpty(...values) {
  for (const v of values) {
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
  }
  return undefined;
}

function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(b64, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch { return null; }
}

function toEmailKey(email) {
  if (typeof email !== 'string') return undefined;
  return email.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function clean(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

function buildSub2apiAccount(session, options = {}) {
  if (!session || typeof session !== 'object') throw new Error('ChatGPT session 不是 JSON 对象');
  const accessToken = firstNonEmpty(session.accessToken, session.access_token);
  if (!accessToken) throw new Error('ChatGPT session 中没有 accessToken，无法生成 sub2api 账号');

  const payload = decodeJwtPayload(accessToken);
  if (!payload) throw new Error('accessToken 不是有效 JWT，无法读取过期时间/账号信息');
  const auth = (payload['https://api.openai.com/auth'] && typeof payload['https://api.openai.com/auth'] === 'object')
    ? payload['https://api.openai.com/auth'] : {};
  const profile = (payload['https://api.openai.com/profile'] && typeof payload['https://api.openai.com/profile'] === 'object')
    ? payload['https://api.openai.com/profile'] : {};

  const refreshToken = firstNonEmpty(session.refreshToken, session.refresh_token);
  const idToken = firstNonEmpty(session.idToken, session.id_token);
  const email = firstNonEmpty(session.user && session.user.email, session.email, payload.email, profile.email);
  const accountId = firstNonEmpty(
    session.account && session.account.id,
    auth.chatgpt_account_id,
    profile.chatgpt_account_id,
  );
  const userId = firstNonEmpty(
    session.user && session.user.id,
    auth.chatgpt_user_id,
    auth.user_id,
    profile.chatgpt_user_id,
  );
  const planType = firstNonEmpty(
    session.account && (session.account.planType || session.account.plan_type),
    auth.chatgpt_plan_type,
    profile.chatgpt_plan_type,
  );
  const organizationId = firstNonEmpty(
    auth.organization_id,
    Array.isArray(auth.organizations) && auth.organizations[0] && auth.organizations[0].id,
  );
  const expNum = Number(payload.exp);
  const hasExp = Number.isFinite(expNum) && expNum > 0;
  const expiresAtSec = hasExp ? Math.trunc(expNum) : undefined;
  const expiresAtIso = hasExp ? new Date(expiresAtSec * 1000).toISOString() : undefined;
  const now = options.now ? new Date(options.now) : new Date();
  const exportedAt = now.toISOString();
  const hasRefresh = Boolean(refreshToken);
  const expiresIn = hasExp ? Math.max(0, Math.floor((expiresAtSec * 1000 - now.getTime()) / 1000)) : undefined;
  const name = firstNonEmpty(options.name, email, 'ChatGPT Account');

  const credentials = clean({
    access_token: accessToken,
    refresh_token: refreshToken,
    id_token: idToken,
    chatgpt_account_id: accountId,
    chatgpt_user_id: userId,
    organization_id: organizationId,
    email,
    // 有 refresh_token 时参考转换器不写 access token 的过期时间，让 sub2api 以 refresh 为准；
    // Web session 没有 refresh_token，则写入 access token 的过期时间（ISO）。
    expires_at: hasRefresh ? undefined : expiresAtIso,
    expires_in: hasRefresh ? undefined : expiresIn,
    plan_type: planType,
  });

  const account = clean({
    name,
    platform: 'openai',
    type: 'oauth',
    expires_at: hasRefresh ? undefined : expiresAtSec,
    auto_pause_on_expired: hasRefresh ? undefined : (expiresAtSec ? true : undefined),
    concurrency: 10,
    priority: 1,
    credentials,
    extra: clean({
      email,
      email_key: toEmailKey(email),
      name,
      auth_provider: firstNonEmpty(session.authProvider, session.auth_provider),
      source: 'chatgpt_web_session',
      last_refresh: exportedAt,
    }),
  });
  return account;
}

function buildSub2apiDocument(accountsOrSessions, now = new Date()) {
  const accounts = (Array.isArray(accountsOrSessions) ? accountsOrSessions : [accountsOrSessions]).map((item) => {
    if (item && item.platform === 'openai' && item.type === 'oauth' && item.credentials) return item;
    return buildSub2apiAccount(item, { now });
  });
  return {
    exported_at: new Date(now).toISOString(),
    proxies: [],
    accounts,
  };
}

/** 从 OAuth tokens / ChatGPT session 里提取会员等级与到期时间（用于账号仓库展示）。 */
function planInfoFromTokens(tokens) {
  const idPayload = decodeJwtPayload((tokens && (tokens.id_token || tokens.idToken)) || '') || {};
  const atPayload = decodeJwtPayload((tokens && (tokens.access_token || tokens.accessToken)) || '') || {};
  const idAuth = idPayload['https://api.openai.com/auth'] || {};
  const atAuth = atPayload['https://api.openai.com/auth'] || {};
  return {
    planType: firstNonEmpty(idAuth.chatgpt_plan_type, atAuth.chatgpt_plan_type, tokens && tokens.plan_type) || '',
    planExpiresAt: firstNonEmpty(idAuth.chatgpt_subscription_active_until, atAuth.chatgpt_subscription_active_until) || '',
  };
}
function planInfoFromSession(session) {
  const atPayload = decodeJwtPayload((session && (session.accessToken || session.access_token)) || '') || {};
  const atAuth = atPayload['https://api.openai.com/auth'] || {};
  const acct = (session && session.account) || {};
  return {
    planType: firstNonEmpty(acct.planType, acct.plan_type, atAuth.chatgpt_plan_type) || '',
    planExpiresAt: firstNonEmpty(atAuth.chatgpt_subscription_active_until) || '',
  };
}

/**
 * 用 OAuth token（authorization_code + PKCE 换到的，含 refresh_token）生成 sub2api 账号对象。
 * sub2api 会用 refresh_token 自动刷新 access_token → 这才是能长期保活的账号。
 */
function buildSub2apiAccountFromOAuth(tokens, options = {}) {
  if (!tokens || !tokens.access_token) throw new Error('OAuth token 响应里没有 access_token');
  const accessToken = String(tokens.access_token);
  const refreshToken = tokens.refresh_token ? String(tokens.refresh_token) : '';
  const idToken = tokens.id_token ? String(tokens.id_token) : '';
  const atPayload = decodeJwtPayload(accessToken) || {};
  const idPayload = decodeJwtPayload(idToken) || {};
  const auth = (atPayload['https://api.openai.com/auth'] && typeof atPayload['https://api.openai.com/auth'] === 'object')
    ? atPayload['https://api.openai.com/auth'] : {};
  const idAuth = (idPayload['https://api.openai.com/auth'] && typeof idPayload['https://api.openai.com/auth'] === 'object')
    ? idPayload['https://api.openai.com/auth'] : {};

  const email = firstNonEmpty(options.email, idPayload.email, atPayload.email);
  const accountId = firstNonEmpty(idAuth.chatgpt_account_id, auth.chatgpt_account_id, options.accountId);
  const userId = firstNonEmpty(idAuth.chatgpt_user_id, idAuth.user_id, auth.chatgpt_user_id, auth.user_id);
  const planType = firstNonEmpty(idAuth.chatgpt_plan_type, auth.chatgpt_plan_type, options.planType);
  const orgId = firstNonEmpty(
    auth.organization_id,
    auth.poid,
    idAuth.organization_id,
    (Array.isArray(idAuth.organizations) && idAuth.organizations[0] && idAuth.organizations[0].id) || undefined,
  );
  const now = options.now ? new Date(options.now) : new Date();
  const nowSec = Math.floor(now.getTime() / 1000);
  const expNum = Number(tokens.expires_at) || (Number(atPayload.exp) > 0 ? Number(atPayload.exp) : (Number(tokens.expires_in) > 0 ? nowSec + Number(tokens.expires_in) : 0));
  const hasRefresh = Boolean(refreshToken);
  const name = firstNonEmpty(options.name, email, 'ChatGPT Account');
  const clientId = firstNonEmpty(tokens.client_id, atPayload.client_id, options.clientId, 'app_EMoamEEZ73f0CkXaXp7hrann');

  const credentials = clean({
    access_token: accessToken,
    refresh_token: refreshToken,
    id_token: idToken,
    chatgpt_account_id: accountId,
    chatgpt_user_id: userId,
    organization_id: orgId,
    client_id: clientId,
    email,
    expires_at: expNum > 0 ? new Date(expNum * 1000).toISOString() : undefined,
    plan_type: planType,
    subscription_expires_at: firstNonEmpty(tokens.subscription_expires_at),
  });

  // 有这个账号在 sub2api 已有导出的原样字段可参考：expires_at 毫秒/秒由 sub2api 自身管理，
  // 有 refresh_token 时不让账号因 access_token 过期被自动暂停。
  const account = clean({
    name,
    platform: 'openai',
    type: 'oauth',
    concurrency: 10,
    priority: 1,
    credentials,
    extra: clean({
      email,
      email_key: toEmailKey(email),
      name,
      auth_provider: 'oauth',
      source: 'codex_oauth',
      last_refresh: now.toISOString(),
    }),
  });
  if (!hasRefresh) {
    // 没有 refresh_token 时只能靠 access_token 本身；过期后 sub2api 自动暂停该账号
    if (expNum > 0) { account.expires_at = expNum; }
    account.auto_pause_on_expired = true;
  }
  return account;
}

module.exports = { decodeJwtPayload, toEmailKey, buildSub2apiAccount, buildSub2apiDocument, buildSub2apiAccountFromOAuth, planInfoFromTokens, planInfoFromSession };
