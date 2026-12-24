'use strict';

/**
 * Tiny dependency-free TOTP (RFC 6238) implementation.
 * Supports base32 secrets and otpauth:// URIs.
 */

const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function normalizeSecret(secret) {
  let s = String(secret || '').trim();
  // Allow full otpauth:// URIs, or "otpauth://..." copied with quotes
  if (/^otpauth:\/\//i.test(s)) {
    const parsed = parseOtpauth(s);
    return parsed ? parsed.secret : '';
  }
  // Allow "secret=XXXX&issuer=..." fragments, or just spaces/dashes
  if (/[?&]secret=/i.test(s)) {
    const m = /[?&]secret=([^&]+)/i.exec(s);
    if (m) s = decodeURIComponent(m[1]);
  }
  return s.replace(/[\s\-]/g, '').replace(/=+$/, '').toUpperCase();
}

function base32Decode(input) {
  const s = normalizeSecret(input);
  if (!s) throw new Error('空的 TOTP 密钥');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of s) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('无效的 Base32 密钥字符: ' + ch);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function parseOtpauth(uri) {
  try {
    const u = new URL(uri);
    if (u.protocol !== 'otpauth:') return null;
    const secret = (u.searchParams.get('secret') || '').replace(/\s/g, '').toUpperCase();
    const digits = parseInt(u.searchParams.get('digits') || '6', 10) || 6;
    const period = parseInt(u.searchParams.get('period') || '30', 10) || 30;
    const algorithm = (u.searchParams.get('algorithm') || 'SHA1').toUpperCase().replace('-', '');
    const label = decodeURIComponent((u.pathname || '').replace(/^\/+/, ''));
    return { secret, digits, period, algorithm, label, issuer: u.searchParams.get('issuer') || '' };
  } catch {
    return null;
  }
}

function generate(secret, opts = {}) {
  const o = typeof opts === 'number' ? { at: opts } : opts;
  const digits = o.digits || 6;
  const period = o.period || 30;
  const algorithm = (o.algorithm || 'SHA1').toUpperCase().replace('-', '').toLowerCase();
  const counter = Math.floor((o.at == null ? Date.now() : o.at) / 1000 / period);

  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  // JS number is safe for the counter here (counter is ~ 2^25 in 2025)
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac(algorithm, key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) |
      (hmac[offset + 1] << 16) |
      (hmac[offset + 2] << 8) |
      (hmac[offset + 3]);
  return String(code % 10 ** digits).padStart(digits, '0');
}

/** Seconds left in the current 30s window. */
function remaining(period = 30) {
  const ms = Date.now() % (period * 1000);
  return Math.ceil((period * 1000 - ms) / 1000);
}

/** Generate a code, waiting for a fresh window if we are about to roll over. */
async function freshCode(secret, { digits = 6, period = 30, minRemaining = 5 } = {}) {
  if (remaining(period) <= minRemaining) {
    await new Promise(r => setTimeout(r, (remaining(period) + 1) * 1000));
  }
  return generate(secret, { digits, period });
}

/** Generate a random Base32 secret (160 bit default). */
function randomSecret(bytes = 20) {
  const buf = crypto.randomBytes(bytes);
  let out = '';
  let bits = 0;
  let value = 0;
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

module.exports = { normalizeSecret, parseOtpauth, generate, remaining, freshCode, randomSecret, base32Decode };

// quick self-test when run directly
if (require.main === module) {
  const s = 'JBSWY3DPEHPK3PXP';
  console.log('now code:', generate(s, { at: 59000 * 1000 }));
  console.log('RFC vector T=59 -> 287082?', generate(s, { at: 59 * 1000 }) === '287082' ? 'NOT-RFC-SECRET' : generate(s, { at: 59 * 1000 }));
  console.log('random:', randomSecret(), 'len', randomSecret().length);
  console.log('remaining:', remaining());
  console.log('uri:', JSON.stringify(parseOtpauth('otpauth://totp/OpenAI:test@example.com?secret=' + s + '&issuer=OpenAI')));
}
