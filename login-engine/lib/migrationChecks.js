'use strict';

// Only locally authored diagnostics may cross this boundary. Never forward a
// parser error, an automation message or a remote response body.
class MigrationError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function check(ok, status = 400, message = '迁移请求字段无效') {
  if (!ok) throw new MigrationError(status, message);
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value, required, optional = []) {
  check(object(value) && required.every(k => Object.hasOwn(value, k)) &&
    Object.keys(value).every(k => required.includes(k) || optional.includes(k)));
}

function items(value, max = 100) {
  check(Array.isArray(value) && value.length > 0);
  check(value.length <= max, 413, '条目过多');
  return value;
}

function text(value, max, spaces = false) {
  check(typeof value === 'string' && (spaces ? value : value.trim()) && !value.includes('\0'));
  check(Buffer.byteLength(value) <= max, 413, '字段过长');
  return value;
}

function email(value) {
  check(/^[a-z0-9_+.%~-]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(text(value, 254)) && !value.includes('..'));
  return value;
}

function identifier(value) {
  check(/^[a-zA-Z0-9_-]+$/.test(text(value, 128)));
  return value;
}

function download(name, content) {
  const result = { ok: true, name, content, mime: 'application/json' };
  check(Buffer.byteLength(JSON.stringify(result)) <= 4 * 1024 * 1024, 413, '文件超过下载限制');
  return result;
}

module.exports = { MigrationError, check, object, fields, items, text, email, identifier, download };
