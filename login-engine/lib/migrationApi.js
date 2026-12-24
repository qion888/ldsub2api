'use strict';

const { MigrationError, check, fields, items, email, text } = require('./migrationChecks');
const { migrationTasks } = require('./migrationTasks');
const { migrationFiles } = require('./migrationFiles');
const { migrationConversions } = require('./migrationConvert');

const PREFIX = '/api/migration/';
const GET = new Set(['capabilities', 'state', 'frame', 'files']);
const POST = new Set(['vault/add', 'export', 'codex', 'rotate-2fa', 'phone', 'cancel', 'pause', 'resume',
  'browser/input', 'browser/nav', 'convert', 'convert/import', 'convert/download', 'files/download', 'files/delete']);

function legacyBusy(S, Q, exporting, testing, browserOpen) {
  return !!(S.sub2ExportBusy || S.phoneBusy || S.codexBusy || S.queue?.running || Q.workers.length ||
    exporting.running || testing.running || testing.paused || browserOpen || S.page || S.ctl?.page ||
    ['phase1', 'ready', 'codex', 'queue'].includes(S.phase));
}

function addAccounts(accounts, store, totp) {
  const seen = new Set();
  const records = items(accounts).map(a => {
    fields(a, ['email'], ['password', 'twofaSecret']);
    const record = { email: email(a.email) };
    const key = a.email.toLowerCase();
    check(!seen.has(key));
    seen.add(key);
    if ('password' in a) record.password = text(a.password, 1024, true);
    if ('twofaSecret' in a) {
      const secret = totp.normalizeSecret(text(a.twofaSecret, 512));
      check(/^[A-Z2-7]{16,256}$/.test(secret));
      record.secret = secret;
    }
    return record; // do not clear an existing field when the client omitted it
  });
  for (const record of records) store.addOrUpdate(record);
  return { ok: true, added: records.length };
}

async function readJson(req, limit) {
  check(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''), 415, '仅接受 JSON');
  const size = Number(req.headers['content-length'] || 0);
  check(Number.isSafeInteger(size) && size >= 0 && size <= limit, 413, '请求体过大');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    check(bytes <= limit, 413, '请求体过大');
    chunks.push(chunk);
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { check(false, 400, '请求不是有效 JSON'); }
}

function createMigrationApi(deps) {
  const files = migrationFiles(deps.store.DATA_DIR);
  const conversions = migrationConversions(deps.importDocument, deps.now);
  const tasks = migrationTasks(deps, files);
  const features = Object.freeze({
    export: typeof deps.runExportPool === 'function', codex: !!(deps.runCodexStandalone && deps.oauth && deps.store.find),
    // Phase 1 always logs out other sessions. The SMS handler navigates to
    // untrusted links in the login context. Neither satisfies this API.
    rotate2fa: false, phone: typeof deps.captureCodexOAuth === 'function' && !!(deps.store.find && deps.store.addOrUpdate), convert: typeof deps.importDocument === 'function', files: true,
    browser: !!(deps.runExportPool || deps.runCodexStandalone), vaultAdd: !!(deps.store.addOrUpdate && deps.totp),
  });
  let legacy = 0, importing = false, generation = 0;
  const occupied = () => importing || tasks.busy();
  const busy = () => occupied() || legacy > 0 || deps.isLegacyBusy();

  // Cover the interval *before* a legacy handler has read its body and set
  // its busy flag, as well as detached phase-1 work surviving an old reset.
  function enterLegacy(method, path) {
    // 只读 GET（状态、日志、仓库、画面、设置等）不启动浏览器、不改数据，
    // 导出/迁移期间也应放行，避免其他页面被 409 挡住。
    if (method === 'GET') return () => {};
    if (occupied()) return null;
    legacy++;
    return () => { legacy--; };
  }

  async function dispatch(route, b) {
    if (route === 'capabilities' || route === 'files') {
      fields(b, []);
      if (route === 'capabilities') return { ok: true, features, busy: busy() };
      return { ok: true, files: files.list() };
    }
    if (route === 'state' || route === 'frame' || ['pause', 'resume', 'cancel'].includes(route)) {
      fields(b, ['taskId']);
      if (route === 'state') return tasks.state(b.taskId);
      if (route === 'frame') return tasks.browser(route, b);
      return tasks.control(route, b.taskId);
    }
    if (route === 'browser/input' || route === 'browser/nav') return tasks.browser(route, b);
    if (route === 'convert') {
      fields(b, ['files']);
      return conversions.convert(b.files);
    }
    if (route === 'convert/download') {
      fields(b, ['conversionId']);
      return conversions.read(b.conversionId);
    }
    if (route === 'files/download') {
      fields(b, ['name']);
      return files.read(b.name);
    }

    // No await between the two-sided lock check and acquisition.
    check(!busy(), 409, '已有任务在运行或保留浏览器');
    switch (route) {
      case 'vault/add':
        fields(b, ['accounts']);
        return addAccounts(b.accounts, deps.store, deps.totp);
      case 'files/delete':
        fields(b, ['names']);
        return files.remove(b.names);
      case 'convert/import':
        fields(b, ['conversionId']);
        generation++;
        importing = true;
        try { return await conversions.commit(b.conversionId); }
        finally { importing = false; }
      case 'export':
      case 'codex': {
        check(features[route], 501, '任务不可用');
        const receipt = route === 'export' ? tasks.beginExport(b) : tasks.beginCodex(b);
        generation++;
        return receipt;
      }
      case 'rotate-2fa': check(false, 501, '现有引擎无法保留其他会话或自动回退，未启动轮换'); break;
      case 'phone':
        check(features.phone, 501, '手机验证任务不可用');
        fields(b, ['email', 'smsLinks']);
        email(b.email);
        text(b.smsLinks, 16384, true);
        return tasks.beginPhone(b);
      default: check(false, 404, '未知迁移接口');
    }
  }

  async function handle(req, res, u) {
    let status = 200, result;
    try {
      // This loopback service is for the authenticated backend proxy, not
      // direct browser requests (including cross-site form POSTs and rebinding).
      const h = req.headers;
      check(/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(h.host || '') &&
        !('origin' in h) && !('sec-fetch-site' in h), 403, '仅允许本机代理访问');
      const route = u.pathname.slice(PREFIX.length);
      check(GET.has(route) || POST.has(route), 404, '未知迁移接口');
      check(req.method === (GET.has(route) ? 'GET' : 'POST'), 405, '请求方法无效');
      if (req.method === 'POST') fields(u.query, []);
      const b = req.method === 'GET' ? u.query : await readJson(req, route === 'convert' ? 4 * 1024 * 1024 : 256 * 1024);
      fields(b, [], Object.keys(b || {}));
      result = await dispatch(route, b);
    } catch (error) {
      req.resume();
      const safe = error instanceof MigrationError;
      status = safe ? error.status : 500;
      result = { ok: false, error: safe ? error.message : '迁移操作未完成，请核对本机状态' };
    }
    deps.json(res, status, result);
  }

  return { handle, enterLegacy, generation: () => generation, importing: () => importing };
}

module.exports = { createMigrationApi, legacyBusy };
