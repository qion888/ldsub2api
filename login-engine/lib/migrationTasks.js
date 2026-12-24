'use strict';

const { randomUUID } = require('node:crypto');
const { check, fields, items, email, identifier, text } = require('./migrationChecks');
const { browserRequest } = require('./migrationBrowser');

// Only fixed automation.js signals become public progress. Never forward log text.
const LOGIN_STAGES = new Map([
  ['email', '登录页：填写邮箱'], ['password', '登录页：填写密码'],
  ['code', '登录页：处理验证码'], ['consent', '登录页：确认授权'],
  ['cookie', '登录页：处理 Cookie 提示'], ['choose-account', '登录页：选择账户'],
  ['use-password', '登录页：切换密码登录'], ['mfa-choice', '登录页：选择验证方式'],
  ['login-link', '登录页：打开登录入口'], ['security-page', '登录页：安全验证'],
  ['add-phone', '登录页：手机验证'], ['phone-code', '登录页：短信验证'],
  ['phone-method', '登录页：选择手机验证方式'], ['app-error', '登录页：页面异常'],
  ['net-error', '登录页：网络异常'], ['account-gone', '登录页：账户不可用'],
]);
const AUTOMATION_STAGES = new Map([
  ['OAuth 导出：用无痕浏览器登录账号（不改 2FA）…', 'OAuth 导出：登录准备'],
  ['OAuth 导出：登录成功…', '登录完成'],
  ['OAuth 导出：打开 Codex 授权链接…', '打开授权页'],
  ['OAuth 导出：已拿到授权码，换取 token …', '处理授权结果'],
  ['导出：用无痕浏览器登录账号（不改 2FA、不退出会话）…', 'Session 导出：登录准备'],
  ['导出：登录成功，读取 /api/auth/session …', '登录完成，读取会话信息'],
  ['输入密码并提交', '登录页：填写密码'],
  ['在登录页输入 2FA 验证码', '登录页：处理验证码'],
  ['Codex 授权页：点击「Authorize」', '处理授权确认'],
]);
const AUTOMATION_PREFIXES = [
  ['已用账号登录，准备处理 Codex 链接：', '登录完成，准备处理 Codex 授权'],
  ['输入邮箱：', '登录页：填写邮箱'],
  ['账户选择页：点击账号 ', '登录页：选择账户'],
];
function automationStage(message) {
  if (typeof message !== 'string') return;
  if (message.startsWith('登录页状态：')) return LOGIN_STAGES.get(message.slice('登录页状态：'.length));
  if (AUTOMATION_STAGES.has(message)) return AUTOMATION_STAGES.get(message);
  return AUTOMATION_PREFIXES.find(([prefix]) => message.startsWith(prefix))?.[1];
}

function exportOptions(b) {
  fields(b, ['emails', 'mode', 'split', 'slots', 'importToSub2']);
  const emails = items(b.emails).map(email);
  check(new Set(emails.map(e => e.toLowerCase())).size === emails.length);
  check(['oauth', 'session'].includes(b.mode) && ['merged', 'single'].includes(b.split) &&
    Number.isInteger(b.slots) && b.slots >= 1 && b.slots <= 5 && b.importToSub2 === false);
  return { emails, mode: b.mode, split: b.split === 'single', slots: b.slots };
}

function codexLink(value, oauth) {
  check(text(value, 8192).startsWith(oauth.AUTHORIZE_URL + '?') && !/[\s\\#\x00-\x1f]/.test(value));
  const params = new URL(value).searchParams;
  const allowed = ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge',
    'code_challenge_method', 'id_token_add_organizations', 'codex_cli_simplified_flow', 'originator'];
  for (const [key, v] of params) {
    check(allowed.includes(key) && params.getAll(key).length === 1 && !/[\x00-\x1f]/.test(v));
  }
  check(params.get('client_id') === oauth.CLIENT_ID && params.get('redirect_uri') === oauth.REDIRECT_URI &&
    params.get('response_type') === 'code' && params.get('code_challenge_method') === 'S256' &&
    /^[\w-]{43}$/.test(params.get('code_challenge') || '') && /^[\w.~+-]{16,256}$/.test(params.get('state') || ''));
  const scopes = (params.get('scope') || '').split(' ');
  check(scopes.includes('openid') && scopes.every(s => oauth.SCOPE.split(' ').includes(s)));
  for (const k of ['id_token_add_organizations', 'codex_cli_simplified_flow']) {
    if (params.has(k)) check(['true', 'false'].includes(params.get(k)));
  }
  if (params.has('originator')) check(/^[\w.-]{1,64}$/.test(params.get('originator')));
  return params.get('state');
}

function migrationTasks({ runExportPool, runCodexStandalone, captureCodexOAuth, markPhoneVerified, oauth, store }, files) {
  let active = null;
  const finished = new Map();
  const descriptor = job => ({ id: job.id, kind: job.kind, status: job.status });
  const receipt = job => ({ ok: true, taskId: job.id, task: descriptor(job) });

  function current(id) {
    check(active?.id === identifier(id), 409, '没有可控制的当前任务');
    return active;
  }

  function view(job) {
    const p = job.pool.state;
    const state = { total: job.total, completed: p.done, succeeded: p.succeeded, failed: p.failed,
      active: p.active, paused: job.status === 'paused', startedAt: job.startedAt,
      finishedAt: job.finishedAt || 0, fileCount: p.files.length,
      browserOpen: !!job.page(), canPause: job.kind === 'export' && job.status === 'running',
      canResume: job.status === 'paused', canCancel: job === active && !p.cancel };
    return { ...receipt(job), state, lines: job.lines.slice() };
  }

  function state(id) {
    identifier(id);
    if (active?.id === id) return view(active);
    check(finished.has(id), 404, '任务不存在或已过期');
    return finished.get(id);
  }

  function line(job, msg) {
    job.lines.push({ t: new Date().toISOString(), source: job.kind, msg });
    if (job.lines.length > 100) job.lines.shift();
  }

  function wake(p) {
    p.paused = false;
    const next = p._resume;
    p._resume = null;
    if (next) next();
  }

  // A cancellation is not completion. The lock lasts until the engine and
  // its browser teardown have settled, even if launch is still in progress.
  function cancel(job, timedOut = false) {
    job.status = 'cancelling';
    job.timedOut = timedOut;
    job.pool.state.cancel = true;
    wake(job.pool.state);
    for (const ctl of job.controllers) job.close(ctl.browser);
    line(job, timedOut ? '任务超时，正在关闭' : '已请求取消，等待在途操作结束');
  }

  function control(action, id) {
    const job = current(id);
    const p = job.pool.state;
    check(!p.cancel && !job.closing, 409, '任务正在结束');
    if (action === 'cancel') cancel(job);
    else {
      check(job.kind === 'export' && p.paused === (action === 'resume'), 409, '当前任务不支持该操作');
      if (action === 'pause') {
        p.paused = true;
        job.status = 'paused';
        line(job, '已暂停抽取，等待在途操作结束');
      } else {
        job.status = 'running';
        line(job, '已继续');
        wake(p);
      }
    }
    return receipt(job);
  }

  function start(kind, total, execute) {
    check(!active, 409, '任务忙');
    const job = { id: randomUUID(), kind, total, status: 'running', startedAt: Date.now(),
      controllers: new Set(), lines: [] };
    const closing = new Map();
    job.close = browser => {
      if (!browser || closing.has(browser)) return;
      closing.set(browser, Promise.resolve().then(() => browser.close()).catch(() => { job.closeFailed = true; }));
    };
    // 浏览器画面：不再限制单账号。多账号导出时挑选一个仍在打开的页面，
    // 并缓存到它关闭为止，保证一次画面请求期间 currentPage() 始终返回同一页。
    let viewed = null;
    const pageAlive = ctl => {
      const page = ctl && ctl.page;
      return page && !page.isClosed() && job.controllers.has(ctl);
    };
    job.page = () => {
      if (active !== job || job.closing || job.pool.state.cancel) return null;
      if (viewed && pageAlive(viewed)) return viewed.page;
      viewed = null;
      for (const ctl of job.controllers) {
        if (pageAlive(ctl)) { viewed = ctl; return ctl.page; }
      }
      return null;
    };
    const p = { total, running: true, done: 0, succeeded: 0, failed: 0, active: 0, cancel: false,
      paused: false, files: [], results: [], errors: [] };
    let logged = 0, sessionNumber = 0;
    job.pool = {
      state: p, write: files.write,
      // Do not ingest raw events, legacy snapshots, per-account results or exceptions.
      event() {
        if (p.done !== logged) {
          logged = p.done;
          line(job, `已处理 ${p.done}/${total}，成功 ${p.succeeded}，失败 ${p.failed}`);
        }
      },
      attach(ctl) {
        const session = ++sessionNumber;
        const originalLog = ctl.log;
        let browser, lastStage, browserLogged = false, attached = true;
        const stage = message => {
          if (!attached || p.cancel || job.closing || !message || message === lastStage) return;
          lastStage = message;
          line(job, `会话 ${session}：${message}`);
        };
        ctl.log = function (...args) {
          stage(automationStage(args[0]));
          if (typeof originalLog === 'function') return Reflect.apply(originalLog, this, args);
        };
        Object.defineProperty(ctl, 'browser', {
          get: () => browser,
          set(value) {
            browser = value;
            if (p.cancel || job.closing) job.close(value);
            else if (value && !browserLogged && value.isConnected?.() !== false) {
              browserLogged = true;
              stage('浏览器已连接');
            }
          },
        });
        job.controllers.add(ctl);
        return () => {
          attached = false;
          job.controllers.delete(ctl);
          if (browser && browser.isConnected?.() !== false) job.close(browser);
        };
      },
    };
    active = job;
    line(job, '任务已启动');
    const timer = setTimeout(() => { if (!p.cancel) cancel(job, true); }, 30 * 60 * 1000);
    timer.unref();
    (async () => {
      let failed = false;
      try { await execute(job.pool); } catch { failed = true; }
      clearTimeout(timer);
      job.closing = true;
      for (const ctl of job.controllers) job.close(ctl.browser);
      await Promise.all(closing.values());
      p.active = 0;
      if (job.closeFailed) job.status = 'failed';
      else if (p.cancel) job.status = job.timedOut ? 'timeout' : 'cancelled';
      else if (failed || p.done !== total || !p.succeeded) job.status = 'failed';
      else job.status = p.failed ? 'partial' : 'done';
      line(job, job.closeFailed ? '浏览器关闭未确认，请人工核对' : `任务结束：${job.status}`);
      job.finishedAt = Date.now();
      active = null;
      if (finished.size >= 16) finished.delete(finished.keys().next().value);
      finished.set(job.id, view(job)); // keep only the public projection
    })();
    return receipt(job);
  }

  function beginExport(body) {
    const { emails, mode, split, slots } = exportOptions(body);
    return start('export', emails.length, pool => {
      pool.slots = slots;
      // Use the engine pool directly: the legacy HTTP starter can turn on
      // autoImportAfter2fa even when its caller explicitly requested false.
      return runExportPool(emails, mode, split, [], null, false, null, pool);
    });
  }

  function beginPhone(b) {
    fields(b, ['email', 'smsLinks']);
    const address = email(b.email);
    const links = text(b.smsLinks, 16384, true).split(/\s+/).filter(Boolean);
    check(links.length > 0 && links.length <= 20);
    for (const link of links) {
      let parsed;
      try { parsed = new URL(link); } catch { parsed = null; }
      check(parsed && parsed.protocol === 'https:' && parsed.hostname && !parsed.username && !parsed.password);
    }
    const record = store.find(address);
    check(record?.password && record.secret && record.email.toLowerCase() === address.toLowerCase(), 409,
      '指定仓库账号缺少密码或 2FA 密钥');
    check(typeof captureCodexOAuth === 'function', 501, '手机验证任务不可用');
    return start('phone', 1, async pool => {
      const ctl = { attempts: new Map(), codeProvider: null, log() {}, step() {} };
      const detach = pool.attach(ctl);
      const p = pool.state;
      p.active = 1;
      try {
        await captureCodexOAuth({ email: address, password: record.password, secret: record.secret, smsLinks: links }, ctl, oauth, { logoutOthers: false });
        if (!p.cancel) {
          if (typeof markPhoneVerified === 'function') markPhoneVerified(ctl, address);
          p.succeeded = 1;
        }
      } finally {
        if (!p.cancel) { p.done = 1; p.failed = 1 - p.succeeded; pool.event(); }
        detach();
      }
    });
  }

  function beginCodex(b) {
    fields(b, ['email', 'url']);
    const state = codexLink(b.url, oauth);
    const record = store.find(email(b.email));
    check(record?.password && record.secret && record.email.toLowerCase() === b.email.toLowerCase(),
      409, '指定仓库账号不可用');
    return start('codex', 1, async pool => {
      const ctl = { attempts: new Map(), codeProvider: null, log() {}, step() {} };
      const detach = pool.attach(ctl);
      const p = pool.state;
      p.active = 1;
      try {
        const { email, password, secret } = record;
        const result = await runCodexStandalone(b.url, { email, password, secret, newSecret: secret, smsLinks: [] }, ctl);
        if (p.cancel) return;
        const callback = new URL(result.callback);
        const q = callback.searchParams;
        check(callback.origin + callback.pathname === oauth.REDIRECT_URI && !callback.username && !callback.password &&
          !callback.hash && q.getAll('state').length === 1 && q.get('state') === state && !q.has('error') &&
          q.getAll('code').length === 1 && q.get('code'));
        p.succeeded = 1; // observed a matching callback, not proof of token exchange
      } finally {
        if (!p.cancel) { p.done = 1; p.failed = 1 - p.succeeded; pool.event(); }
        detach();
      }
    });
  }

  async function browser(route, b) {
    const job = current(b.taskId);
    check(!job.browserBusy && job.page(), 409, '浏览器不可用或正在操作');
    job.browserBusy = true;
    try { return await browserRequest(route, b, job.page); }
    finally { job.browserBusy = false; }
  }

  return { busy: () => !!active, state, beginExport, beginCodex, beginPhone, control, browser };
}

module.exports = { migrationTasks };
