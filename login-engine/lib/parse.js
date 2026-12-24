'use strict';

/**
 * 解析一行账号数据：
 *   邮箱----密码----当前 2FA 密钥
 * 也支持：邮箱----密码（没写密钥，用「2FA 网站」取码）
 * 还支持：制表符分隔、| 分隔；行首 # 视为注释。
 */

function parseAccountLine(raw) {
  let s = String(raw || '').trim().replace(/^\uFEFF/, '');
  if (!s) return null;
  if (s.startsWith('#')) return null;

  let parts = s.split(/\s*(?:-{4,}|\t+|\s*\|\s*)\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  let email = parts[0];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const m = s.match(/[^\s@]+@[^\s@]+\.[^\s@]+/);
    if (!m) return null;
    email = m[0];
  }

  const password = parts[1];
  if (!password) return null;

  let secret = '';
  if (parts.length >= 3) {
    const rawSecret = String(parts[2] || '').trim();
    if (/^otpauth:\/\//i.test(rawSecret)) secret = rawSecret;
    else secret = rawSecret.replace(/\s+/g, '').toUpperCase();
    if (secret && !/^[A-Z2-7]{16,}$/.test(secret) && !/^otpauth:\/\//i.test(secret)) return null;
  }

  return { email, password, secret };
}

/** 解析多行文本 → { items: [...], errors: [...] } */
function parseAccountLines(text) {
  const lines = String(text || '').split(/\r?\n/);
  const items = [];
  const errors = [];
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const p = parseAccountLine(t);
    if (!p) { errors.push('第 ' + (i + 1) + ' 行格式不对：' + t.slice(0, 80)); return; }
    items.push(p);
  });
  return { items, errors };
}

module.exports = { parseAccountLine, parseAccountLines };
