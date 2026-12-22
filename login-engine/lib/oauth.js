'use strict';

/**
 * OpenAI / Codex CLI OAuth（与 sub2api 的 openai OAuth 参数保持一致）：
 *   client_id     = app_EMoamEEZ73f0CkXaXp7hrann
 *   redirect_uri  = http://localhost:1455/auth/callback
 *   scope         = openid profile email offline_access
 *   PKCE S256 + state
 * 走完授权拿到的 token 里带 refresh_token —— 这才是 sub2api 里能自动续期、长期保活的账号。
 */

const crypto = require('crypto');
const { outboundFetch } = require('./live-proxy');

// 换 token 与「检查代理」共用同一个实时出口：后端每次请求注入 winreg 实时读取的
// 系统代理，undici 经代理失败时由同代理的系统 curl 兜底，不绕过用户梯子。
async function tokenFetch(url, init) {
  return outboundFetch(url, init);
}

const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
const TOKEN_URL = 'https://auth.openai.com/oauth/token';
const REDIRECT_URI = 'http://localhost:1455/auth/callback';
const SCOPE = 'openid profile email offline_access';

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generatePkce() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  return { verifier, challenge, state };
}

function buildAuthUrl({ state, challenge }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    id_token_add_organizations: 'true',
    codex_cli_simplified_flow: 'true',
  });
  return AUTHORIZE_URL + '?' + params.toString();
}

function extractCodeFromCallback(callbackUrl) {
  try {
    const u = new URL(callbackUrl);
    const err = u.searchParams.get('error');
    if (err) return { error: err, description: u.searchParams.get('error_description') || '' };
    return { code: u.searchParams.get('code') || '', state: u.searchParams.get('state') || '' };
  } catch (e) {
    return { error: 'bad_callback', description: String(e && e.message || e) };
  }
}

/** 用授权码换 token（authorization_code + PKCE）。返回 token JSON（含 refresh_token）。 */
async function exchangeCode({ code, verifier }) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  // 不做内层循环重试：tokenFetch 已按「系统代理 → 直连」兜底，
  // 外层导出队列的 login_retries 负责重试，避免两层叠乘成过多请求。
  const res = await tokenFetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    throw new Error('换取 token 失败：HTTP ' + res.status + ' ' + text.slice(0, 300));
  }
  if (!json || !json.access_token) throw new Error('token 响应里没有 access_token：' + text.slice(0, 200));
  return json;
}

function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return null;
    return JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch { return null; }
}

/** 用 refresh_token 换新的 access_token（免登录续期）。返回 token JSON 或抛错。 */
async function refreshAccessToken(refreshToken, clientId) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: String(refreshToken || ''),
    client_id: String(clientId || CLIENT_ID),
  });
  let res = null, lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      res = await tokenFetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(30000),
      });
      break;
    } catch (e) {
      lastErr = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
  if (!res) throw lastErr || new Error('刷新 token 失败：网络错误');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error('刷新 token 失败：HTTP ' + res.status + ' ' + text.slice(0, 300));
  if (!json || !json.access_token) throw new Error('刷新响应里没有 access_token：' + text.slice(0, 200));
  return json;
}

module.exports = { CLIENT_ID, AUTHORIZE_URL, TOKEN_URL, REDIRECT_URI, SCOPE, generatePkce, buildAuthUrl, extractCodeFromCallback, exchangeCode, refreshAccessToken, decodeJwtPayload };
