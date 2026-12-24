'use strict';

const { randomUUID } = require('node:crypto');
const sessionConverter = require('./session-converter');
const { buildSub2apiDocument } = require('./sub2api');
const { MigrationError, check, object, fields, items, text, identifier, download } = require('./migrationChecks');

const MB = 1024 * 1024;
const TTL = 5 * 60 * 1000;
const tokenKeys = ['accessToken', 'access_token', 'refreshToken', 'refresh_token', 'idToken', 'id_token'];

// Only submit explicit rows to the existing converter. Its original recursive
// discovery is deliberately not a schema validator for an uploaded document.
function rowsFor(file) {
  fields(file, ['name', 'content']);
  const name = text(file.name, 200);
  check(/^[\p{L}\p{N}_-][\p{L}\p{N}_.@+() -]*\.json$/iu.test(name) && !name.includes('..') &&
    !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(name));
  let value;
  try { value = JSON.parse(text(file.content, MB)); } catch (e) {
    if (e instanceof MigrationError) throw e;
    check(false, 400, '无法解析 JSON');
  }
  const rows = Array.isArray(value) ? value : value?.accounts ?? value?.sessions ?? [value];
  for (const row of items(rows)) {
    check(object(row));
    let access = 0;
    for (const section of [row, row.tokens, row.token, row.credentials]) {
      if (section == null) continue;
      check(object(section));
      for (const key of tokenKeys) {
        if (section[key] == null || section[key] === '') continue;
        check(!/\s/.test(text(section[key], 64 * 1024)));
        if (key === 'accessToken' || key === 'access_token') access++;
      }
    }
    check(access === 1);
    for (const section of [row.user, row.account, row.meta, row.providerSpecificData]) {
      check(section == null || object(section));
    }
    const identity = row.user?.email || row.email || row.name || row.label || row.meta?.label ||
      row.tokens?.accountId || row.tokens?.account_id || row.providerSpecificData?.chatgptAccountId || row.id;
    check(!/[\r\n]/.test(text(identity, 254)));
  }
  return rows;
}

function preview(account, index) {
  const c = account.credentials;
  check(object(c) && Object.values(c).every(v => typeof v === 'string') && c.access_token);
  const address = c.email || '';
  check(!address || (address.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)));
  // Labels and filenames are user controlled too; do not echo them as names.
  return { name: `账号 ${index + 1}`, email: address ? `${address[0]}***@***.***` : '',
    type: c.refresh_token ? 'oauth' : 'session' };
}

function migrationConversions(importDocument, now = Date.now) {
  const cache = new Map();
  function expire(id) {
    clearTimeout(cache.get(id)?.timer);
    cache.delete(id);
  }
  function get(id) {
    const entry = cache.get(identifier(id));
    if (entry && now() >= entry.expires) expire(id);
    check(cache.has(id), 410, '转换结果不存在或已过期');
    return entry;
  }

  function convert(files) {
    let bytes = 0;
    const rows = [];
    for (const file of items(files, 20)) {
      const list = rowsFor(file);
      bytes += Buffer.byteLength(file.content);
      check(bytes <= 2 * MB && rows.length + list.length <= 100, 413, '转换内容过多');
      rows.push(...list);
    }
    let accounts, content;
    try {
      const result = sessionConverter.convertText(JSON.stringify(rows));
      check(!result.issues.length && result.accounts.length === rows.length &&
        result.accounts.every((item, i) => item.path === `$[${i}]`));
      accounts = result.document.accounts.map(preview);
      // The existing converter already returns the canonical Sub2API document.
      // Re-running buildSub2apiDocument here would treat canonical accounts as
      // source sessions and silently discard their credentials.
      content = JSON.stringify(result.document, null, 2);
    } catch { check(false, 400, '会话格式或身份字段无效'); }
    const name = 'sub2api-converted.json';
    download(name, content); // verify the escaped envelope fits the proxy before issuing an ID
    const id = randomUUID();
    if (cache.size >= 8) expire(cache.keys().next().value);
    const timer = setTimeout(() => expire(id), TTL);
    timer.unref();
    cache.set(id, { name, content, timer, expires: now() + TTL, used: false });
    return { ok: true, conversionId: id, preview: { accounts, count: accounts.length } };
  }

  function read(id) {
    const { name, content } = get(id);
    return download(name, content);
  }

  async function commit(id) {
    const record = get(id);
    check(!record.used, 409, '本次转换已请求导入，请核对导入记录');
    record.used = true; // even a timeout may have committed remotely
    const doc = JSON.parse(record.content);
    const result = await importDocument(doc, { sourceFile: 'migration-json' });
    check(result?.ok === true, 502, '导入未确认，请核对导入记录');
    const response = { ok: true, converted: doc.accounts.length };
    for (const k of ['total', 'succeeded', 'failed', 'deduped']) {
      if (Number.isSafeInteger(result[k]) && result[k] >= 0) response[k] = result[k];
    }
    return response;
  }

  return { convert, read, commit };
}

module.exports = { migrationConversions };
