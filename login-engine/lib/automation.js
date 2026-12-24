'use strict';

/**
 * ChatGPT 自动化核心：登录 → 改 2FA → 本地保存 → 退出所有会话 → Codex 登录链接授权。
 *
 * 所有页面操作用「模拟点击 / 模拟输入」完成：
 *   - 系统真 Chrome（channel: chrome）
 *   - 独立无痕 context（内存态，关闭即清）
 *   - 去掉 --enable-automation，navigator.webdriver 抹掉
 *   - 逐字输入、随机停顿
 */

const { launchStealth, newIncognitoContext, humanClick, humanType, scheduleHideChromeWindow } = require('./browser');
const { sleep, firstVisible, brief } = require('./util');
const { fetch: undiciFetch } = require('undici');
const { liveDispatcher } = require('./live-proxy');

// 出海的 Node 原生请求统一走实时系统代理（与换 token / 检查代理同一出口）。
// 页面内的 page.evaluate fetch 走浏览器网络栈，不在这里；Sub2API 是国内地址，也不走代理。
async function externalFetch(url, init) {
  const live = await liveDispatcher();
  try {
    return await undiciFetch(url, Object.assign({}, init, { dispatcher: live.dispatcher }));
  } finally {
    live.close();
  }
}

/** 卡住探查：给某个步骤加超时，超时就抛错，让上层重试循环接管。只用于登录回传，不动 2FA 流程。 */
function withTimeout(promise, ms, label) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error((label || '步骤') + '超时（' + Math.round(ms / 1000) + 's 无进展，可能网络卡住）')), ms);
  });
  return Promise.race([promise, guard]).finally(() => { if (timer) clearTimeout(timer); });
}
const totp = require('./totp');
const store = require('./store');

// 快速失败时读取页面可选项：无论页面返回什么，都归一成短字符串数组，避免文案拼接二次抛错。
async function visibleOptions(page) {
  try {
    const raw = await page.evaluate(() => {
      try { return [...document.querySelectorAll('button,[role="button"],a,[role="radio"],label')]
        .map(n => (n.innerText || n.textContent || '').trim()).filter(Boolean).slice(0, 12); } catch { return []; }
    });
    return Array.isArray(raw) ? raw.filter(x => typeof x === 'string').map(x => x.slice(0, 40)) : [];
  } catch { return []; }
}

// ---------- 元素查找 ----------

async function vis(scope, selectors) {
  for (const sel of selectors) {
    try {
      const loc = typeof sel === 'string' ? scope.locator(sel) : sel;
      const el = await firstVisible(loc);
      if (el) return el;
    } catch {}
  }
  return null;
}

async function findRole(scope, names, roles = ['button', 'link', 'menuitem', 'tab', 'radio', 'option']) {
  for (const name of names) {
    for (const role of roles) {
      try {
        const el = await firstVisible(scope.getByRole(role, { name }));
        if (el) return el;
      } catch {}
    }
  }
  return null;
}

async function pageBodyText(page) {
  try { return await page.locator('body').innerText({ timeout: 3000 }); } catch { return ''; }
}

async function isChatGptLoggedIn(page) {
  try {
    if (!page.url().startsWith('https://chatgpt.com')) return false;
    if (page.url().includes('/auth/')) return false;
    return await page.evaluate(() => {
      try {
        // 登录成功后 /backend-api/me 仍返回匿名 ua- 用户，不能作为判据。
        // 可靠判据：sessionStorage 的 chatgpt.client-session.isAuthenticated，
        // 或 chatgpt.com 的 oai-client-auth-info cookie（含 user.email）。
        const raw = sessionStorage.getItem('chatgpt.client-session');
        if (raw) {
          const j = JSON.parse(raw);
          if (j && j.identity && j.identity.isAuthenticated === true) return true;
        }
        const m = document.cookie.match(/(?:^|; )oai-client-auth-info=([^;]+)/);
        if (m) {
          const j = JSON.parse(decodeURIComponent(m[1]));
          if (j && j.user && j.user.email) return true;
        }
        return false;
      } catch { return false; }
    });
  } catch { return false; }
}

/** 同 isChatGptLoggedIn，但返回详细信息方便排查。 */
async function loggedInDiag(page) {
  try {
    const url = page.url();
    const info = await page.evaluate(async () => {
      try {
        const r = await fetch('/backend-api/me', { credentials: 'include' });
        const t = await r.text();
        return { ok: r.ok, status: r.status, body: t.slice(0, 300) };
      } catch (e) { return { err: String(e).slice(0, 200) }; }
    });
    return { url, ...info };
  } catch (e) { return { err: String(e).slice(0, 200) }; }
}

async function submitInput(input) {
  await input.press('Enter').catch(() => {});
  await sleep(600);
}

function trackAttempt(ctl, key, max = 3) {
  const n = (ctl.attempts.get(key) || 0) + 1;
  ctl.attempts.set(key, n);
  if (n > max) {
    throw new Error('这一步连续提交了 ' + n + ' 次仍未通过，已停止（请检查账号、密码或旧 2FA 是否正确）。');
  }
}

// ---------- 2FA 取码 ----------

/**
 * 验证码来源：
 *  1) 直接给了 TOTP 密钥 → 本地生成（RFC6238）
 *  2) 给了「2FA 网站」→ 用同一个无痕浏览器打开该网站，自动登录/填密钥，从页面读 6 位码
 */
class CodeProvider {
  constructor(context, creds, ctl) {
    this.context = context;
    this.creds = creds;
    this.ctl = ctl;
    this.sitePage = null;
  }

  async getCode() {
    if (this.creds.secret) {
      return await totp.freshCode(this.creds.secret, { digits: 6, period: 30 });
    }
    if (this.creds.twofaSiteUrl) {
      const fromSite = await this.getCodeFromSite();
      if (fromSite) return fromSite;
    }
    throw new Error('没有可用的 2FA 验证码来源（没有密钥，2FA 网站也没读到验证码）。');
  }

  async getCodeFromSite() {
    const c = this.creds;
    try {
      if (!this.sitePage) {
        this.sitePage = await this.context.newPage();
        this.ctl.log('打开 2FA 网站：' + c.twofaSiteUrl);
        await this.sitePage.goto(c.twofaSiteUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await sleep(1500);

        // 需要登录 2FA 网站的话，尝试自动填
        if (c.siteEmail || c.sitePassword) {
          const userInput = await vis(this.sitePage, [
            'input[type="email"]', 'input[name*="user" i]', 'input[name*="email" i]', 'input[name*="account" i]', 'input[type="text"]',
          ]);
          if (userInput && c.siteEmail) {
            await humanType(userInput, c.siteEmail);
            const pw2 = await vis(this.sitePage, ['input[type="password"]']);
            if (pw2 && c.sitePassword) await humanType(pw2, c.sitePassword);
            await submitInput(userInput);
            await sleep(2000);
          }
        }
      }

      // 找一个可填的输入框，尝试填入旧密钥（如果用户给了）
      if (c.secret) {
        const box = await vis(this.sitePage, ['input[type="text"]', 'input:not([type])', 'textarea']);
        if (box) { await humanType(box, c.secret); await box.press('Enter').catch(() => {}); await sleep(1200); }
      }

      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const text = await pageBodyText(this.sitePage);
        const m = text.match(/(?:^|[^\d])(\d{6})(?:[^\d]|$)/);
        if (m) { this.ctl.log('已从 2FA 网站读到验证码：' + m[1]); return m[1]; }
        const btn = await findRole(this.sitePage, [/生成|获取|验证|确定|提交|Generate|Get code|Submit|Continue/i], ['button', 'link']);
        if (btn) await humanClick(btn);
        await sleep(800);
      }
      this.ctl.log('2FA 网站没有出现 6 位验证码。页面：' + brief(await pageBodyText(this.sitePage), 200));
      return null;
    } catch (e) {
      this.ctl.log('2FA 网站取码失败：' + brief(e.message, 200));
      return null;
    }
  }
}


// ---------- 接码链接（绑定手机号时自动读号、收短信验证码） ----------

function parsePhoneFromText(text) {
  const t = String(text || '');
  let dial = '';
  const dm = t.match(/国家前缀\s*[：:]?\s*\+?\s*(\d{1,4})/);
  if (dm) dial = dm[1];
  let country = '';
  const nm = t.match(/流向\s*([^\n\/]+?)\s*\/\s*([^\n]+)/);
  if (nm) country = (nm[1] || nm[2] || '').trim();
  let line = '';
  for (const l of t.split(/\n+/)) {
    const x = l.trim();
    if (/^\+\s*\d[\d\s\-()]{5,}$/.test(x)) { line = x; break; }
  }
  if (!line) {
    const m = t.match(/\+\s*\d[\d\s\-()]{5,}\d/);
    if (m) line = m[0].trim();
  }
  if (!line) return null;
  const digits = line.replace(/\D/g, '');
  if (digits.length < 6) return null;
  let national = digits;
  if (dial && digits.startsWith(dial) && digits.length > dial.length) national = digits.slice(dial.length);
  return { display: line, digits, dial, national, country };
}

function parseSmsCode(text) {
  const t = String(text || '');
  const lines = t.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^\d{4,8}$/.test(line)) return line;
    const m = line.match(/^(\d{3})[\s-](\d{3})$/);
    if (m) return m[1] + m[2];
  }
  const i = t.lastIndexOf('短信验证码');
  if (i >= 0) {
    const m = t.slice(i, i + 200).match(/(?<!\d)(\d{4,8})(?!\d)/);
    if (m) return m[1];
  }
  const m6 = t.match(/(?<![\d:])(\d{6})(?![\d:])/);
  return m6 ? m6[1] : '';
}

function normalizeSmsLinks(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/\s+/);
  return arr.map((x) => String(x || '').trim()).filter((x) => /^https?:\/\//i.test(x));
}

/** 多条接码链接共用一个池：每用一条就 next++，用完/超时自动换下一条。 */
function getSmsLinkPool(creds, ctl) {
  if (creds.smsPool && Array.isArray(creds.smsPool.links)) { ctl.smsLinkPool = creds.smsPool; return creds.smsPool; }
  const links = normalizeSmsLinks(creds.smsLinks && creds.smsLinks.length ? creds.smsLinks : creds.smsLink);
  if (!ctl.smsLinkPool || ctl.smsLinkPool.links.join('\n') !== links.join('\n')) ctl.smsLinkPool = { links, next: 0 };
  return ctl.smsLinkPool;
}

async function dropSmsSession(ctl) {
  if (ctl.sms && ctl.sms.page) { try { await ctl.sms.page.close(); } catch {} }
  ctl.sms = null;
}

async function ensureSmsSession(page, creds, ctl) {
  const pool = getSmsLinkPool(creds, ctl);
  if (!pool.links.length) {
    throw new Error('Codex 授权要求先添加并验证电话号码（auth.openai.com/add-phone）。把买到的接码链接填进「接码链接」再提交一次，就会自动读号、收码。');
  }
  if (ctl.sms && ctl.sms.page) return ctl.sms;
  if (pool.next >= pool.links.length) {
    throw new Error('这 ' + pool.links.length + ' 条接码链接都用完了，请再买几条填进来。');
  }
  const link = pool.links[pool.next++];
  const smsPage = await page.context().newPage();
  ctl.sms = { page: smsPage, link, linkNo: pool.next, linkCount: pool.links.length, startedAt: Date.now(), phone: null, readTries: 0 };
  ctl.log('需要手机验证 → 打开接码链接（第 ' + pool.next + '/' + pool.links.length + ' 条）');
  try { await smsPage.goto(link, { waitUntil: 'domcontentloaded', timeout: 60000 }); }
  catch (e) { ctl.log('接码链接打开慢：' + brief(e.message, 140)); }
  await sleep(1200);
  return ctl.sms;
}

async function choosePhoneCountry(page, phone, ctl) {
  if (!phone.dial) return false;
  try {
    const selects = page.locator('select');
    const n = await selects.count();
    for (let i = 0; i < n; i++) {
      const sel = selects.nth(i);
      if (!(await sel.isVisible().catch(() => false))) continue;
      const opts = await sel.evaluate((el) => [...el.options].map((o) => ({ value: o.value, text: (o.textContent || '').trim() })));
      let hit = opts.find((o) => o.text.includes('+' + phone.dial));
      if (!hit && phone.country) hit = opts.find((o) => o.text.includes(phone.country));
      if (hit) {
        await sel.selectOption(hit.value).catch(() => {});
        ctl.log('国家/地区选择：' + hit.text);
        return true;
      }
    }
  } catch {}
  return false;
}

async function pickSmsChannel(page, ctl) {
  try {
    const info = await page.evaluate(() => {
      const out = [];
      for (const r of document.querySelectorAll('input[type="radio"]')) {
        let lab = r.closest('label');
        if (!lab && r.id) { try { lab = document.querySelector('label[for="' + CSS.escape(r.id) + '"]'); } catch {} }
        const text = lab ? (lab.innerText || '') : (r.getAttribute('aria-label') || '');
        out.push({ text: String(text).trim(), value: String(r.value || ''), checked: !!r.checked });
      }
      return out;
    });
    const idx = info.findIndex((x) => /短信|SMS/i.test(x.text) || /sms/i.test(x.value));
    if (idx < 0) return false;
    if (info[idx].checked) return true;
    const byRole = page.getByRole('radio', { name: /短信|SMS/i }).first();
    if (await byRole.isVisible().catch(() => false)) {
      await byRole.check({ timeout: 5000 }).catch(async () => { await humanClick(byRole).catch(() => {}); });
    } else {
      await page.locator('input[type="radio"]').nth(idx).evaluate((el) => el.click());
    }
    await sleep(400);
    const now = await page.evaluate(() => {
      for (const r of document.querySelectorAll('input[type="radio"]')) {
        if (!r.checked) continue;
        const lab = r.closest('label') || (r.id ? document.querySelector('label[for="' + CSS.escape(r.id) + '"]') : null);
        const text = lab ? (lab.innerText || '') : (r.getAttribute('aria-label') || '');
        if (/短信|SMS/i.test(text) || /sms/i.test(String(r.value || ''))) return true;
      }
      return false;
    }).catch(() => false);
    ctl.log('验证方式选择「短信」' + (now ? ' ✓' : '（没确认到选中状态）'));
    return true;
  } catch (e) {
    ctl.log('选择短信验证方式失败：' + brief(e.message, 100));
    return false;
  }
}

async function waitSmsCode(s, ctl) {
  const deadline = Date.now() + 240000;
  let lastLog = 0;
  while (Date.now() < deadline) {
    const text = await pageBodyText(s.page);
    const code = parseSmsCode(text);
    if (code && !(s.phone && s.phone.digits.includes(code))) return code;
    if (Date.now() - lastLog > 20000) {
      ctl.log('等短信验证码… 页面全文：' + brief(text.replace(/\s+/g, ' '), 600));
      lastLog = Date.now();
    }
    if (!s.lastReload || Date.now() - s.lastReload > 8000) {
      s.lastReload = Date.now();
      await s.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    }
    await sleep(1200);
  }
  try {
    await s.page.screenshot({ path: require('path').join(__dirname, '..', 'data', 'sms-timeout.png'), timeout: 10000 });
    ctl.log('等短信验证码超时；已保存接码页面截图 data/sms-timeout.png');
  } catch {}
  return '';
}

async function tryRenewSmsNumber(s, ctl, text) {
  if ((s.renewTries || 0) >= 5) return false;
  if (s.renewAt && Date.now() - s.renewAt < 12000) return false;
  if (!/已失效|已过期|过期|失效|已回收/.test(text)) return false;
  const btn = await findRole(s.page, [/^获取号码$/, /重新获取号码|换号码|换一个号码|换号|获取新号码/], ['button', 'link']);
  if (!btn) return false;
  s.renewTries = (s.renewTries || 0) + 1;
  s.renewAt = Date.now();
  ctl.log('接码号码已失效 → 点「获取号码」换一个号（第 ' + s.renewTries + ' 次）');
  await humanClick(btn).catch(() => {});
  await sleep(1200);
  try {
    const dlg = s.page.locator('[role="dialog"]').first();
    if (await dlg.isVisible().catch(() => false)) {
      const ok = await findRole(dlg, [/确认|确定|换号|获取/], ['button']);
      if (ok) { ctl.log('确认换号'); await humanClick(ok).catch(() => {}); await sleep(800); }
    }
  } catch {}
  return true;
}

async function handleAddPhoneState(page, creds, ctl) {
  const s = await ensureSmsSession(page, creds, ctl);
  if (!s.phone) {
    const text = await pageBodyText(s.page);
    const ph = parsePhoneFromText(text);
    if (ph) {
      s.phone = ph;
      ctl.log('接码手机号：' + ph.display + (ph.dial ? '（区号 +' + ph.dial + '）' : ''));
    } else {
      if (await tryRenewSmsNumber(s, ctl, text)) return false;
      s.readTries = (s.readTries || 0) + 1;
      if (s.readTries > 15) {
        const pool = getSmsLinkPool(creds, ctl);
        if (pool.next < pool.links.length) {
          ctl.log('这条接码链接读不到手机号 → 换下一条链接');
          await dropSmsSession(ctl);
          return false;
        }
        throw new Error('接码链接里没读到手机号（链接可能已失效）。页面：' + brief(text, 160));
      }
      if (s.readTries % 3 === 0) await s.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await sleep(800);
      return false;
    }
  }
  const phoneInput = await vis(page, [
    'input[type="tel"]', 'input[autocomplete="tel"]', 'input[name*="phone" i]', 'input[inputmode="tel"]', 'input[placeholder*="电话"]',
  ]);
  if (phoneInput) {
    if (s.phoneSent) {
      s.waitTicks = (s.waitTicks || 0) + 1;
      if (s.waitTicks === 6) ctl.log('提交手机号后页面没变：' + brief((await pageBodyText(page)).replace(/\s+/g, ' '), 200));
      if (s.waitTicks > 30) {
        const pool = getSmsLinkPool(creds, ctl);
        if (pool.next < pool.links.length) {
          ctl.log('提交手机号后页面没有继续 → 换下一条接码链接');
          await dropSmsSession(ctl);
          return false;
        }
        throw new Error('提交手机号后页面没有继续，可能号码被拒绝：' + brief((await pageBodyText(page)).replace(/\s+/g, ' '), 200));
      }
      await sleep(700);
      return false;
    }
    const chosen = await choosePhoneCountry(page, s.phone, ctl);
    await humanType(phoneInput, chosen ? s.phone.national : s.phone.digits);
    if (!(await pickSmsChannel(page, ctl))) ctl.log('页面上没找到「短信」选项（将用页面默认发送方式）');
    s.phoneSent = true;
    ctl.log('填入手机号并提交（' + s.phone.display + '）…');
    const cont = await findRole(page, [/^继续$|^Continue$/i, /^发送验证码$|^Send code$/i], ['button']);
    if (cont) { await humanClick(cont).catch(() => {}); } else { await submitInput(phoneInput); }
    return true;
  }
  return false;
}

async function handlePhoneMethodState(page, creds, ctl) {
  const s = await ensureSmsSession(page, creds, ctl);
  await pickSmsChannel(page, ctl);
  const smsBtn = await findRole(page, [/^短信$|^短信验证码$|^SMS$/i], ['button', 'radio', 'tab', 'link']);
  if (smsBtn && !s.smsChosen) {
    ctl.log('验证方式选择「短信」');
    await humanClick(smsBtn).catch(() => {});
    s.smsChosen = true;
    await sleep(500);
  }
  const cont = await findRole(page, [/^继续$|^Continue$/i, /^发送验证码$|^Send code$/i], ['button']);
  if (cont) { ctl.log('点「继续」发送短信验证码…'); await humanClick(cont).catch(() => {}); return true; }
  return false;
}

async function handlePhoneCodeState(page, creds, ctl) {
  const s = ctl.sms;
  if (!s) throw new Error('需要短信验证码，但这次没有接码链接（把买到的链接填进「接码链接」再提交）。');
  const codeInput = await vis(page, [
    'input[name="code"]', 'input[autocomplete="one-time-code"]', 'input[name="verification-code"]', 'input[inputmode="numeric"]',
  ]);
  if (!codeInput) return false;
  if (s.codeSent) {
    s.codeWait = (s.codeWait || 0) + 1;
    if (s.codeWait > 20) throw new Error('短信验证码提交后页面没有通过：' + brief((await pageBodyText(page)).replace(/\s+/g, ' '), 200));
    await sleep(700);
    return false;
  }
  if (!s.code) {
    ctl.log('等待接码页面出现短信验证码…');
    const code = await waitSmsCode(s, ctl);
    if (!code) {
      const pool = getSmsLinkPool(creds, ctl);
      if (pool.next < pool.links.length) {
        ctl.log('这条接码链接没等到短信验证码 → 换下一条链接，回到添加手机号页重试');
        await dropSmsSession(ctl);
        await page.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await sleep(1000);
        return true;
      }
      throw new Error('等短信验证码超时（4 分钟），' + pool.links.length + ' 条接码链接都用完了。可以到接码页面看看，或重新买链接后再试。');
    }
    s.code = code;
  }
  ctl.log('收到短信验证码 → 填入页面并提交');
  await humanType(codeInput, s.code);
  await submitInput(codeInput);
  s.codeSent = true;
  // 短信码已提交；只有整个流程成功结束才会调用 markPhoneVerified 落盘
  ctl.phoneVerified = true;
  return true;
}

// ---------- 登录：页面状态机（自动等待，不靠死睡） ----------

/**
 * 在页面里判断「现在是什么界面」。返回状态字符串，'' 表示还没加载出来。
 * 会被 page.waitForFunction 用 rAF 轮询反复调用 —— DOM 一变就会立刻返回，
 * 比固定 sleep + 看一次就报错稳得多（加载慢多久都没事）。
 */
function detectUiState() {
  try {
    const isVis = (el) => {
      if (!el) return false;
      if (el.getClientRects().length === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const q = (s) => {
      for (const el of document.querySelectorAll(s)) if (isVis(el)) return el;
      return null;
    };
    const text = document.body ? (document.body.innerText || '') : '';

    if (q('#cookie-consent')) return 'cookie';
    // OpenAI 的 React 路由崩溃页（如 auth.openai.com/log-in/password 偶发 500）：
    // 页面上只有「糟糕，出错了！ / Route Error (500 Internal Server Error)」+ 一个「重试」按钮。
    if (/Route Error|Internal Server Error/i.test(text) || (/糟糕，出错了/.test(text) && /重试/.test(text))) return 'app-error';
    // Chrome 的网络错误页（auth.openai.com 偶发 ERR_CONNECTION_CLOSED）：整页刷新即可恢复。
    if (/ERR_CONNECTION_(CLOSED|RESET|REFUSED|TIMED_OUT)|ERR_TIMED_OUT|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_EMPTY_RESPONSE|ERR_HTTP2_PROTOCOL_ERROR|ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED/i.test(text) ||
        /无法访问此网站|This site can.t be reached|网页无法正常运作/i.test(text)) return 'net-error';
    if (location.pathname.includes('sign-in-with-chatgpt/codex/consent')) return 'consent';
    if (location.pathname.includes('/add-phone')) {
      if (q('input[name="code"], input[autocomplete="one-time-code"], input[name="verification-code"], input[inputmode="numeric"]')) return 'phone-code';
      if (q('input[type="tel"], input[autocomplete="tel"], input[name*="phone" i], input[inputmode="tel"], input[placeholder*="电话"]')) return 'add-phone';
      if (/通过以下方式发送验证码|Choose (how|a method|how to send)/i.test(text)) return 'phone-method';
      return 'add-phone';
    }
    if (location.pathname.includes('/choose-an-account') || /选择一个账户以继续|Choose an account to continue/i.test(text)) return 'choose-account';

    if (q('input[type="password"]')) return 'password';

    if (q('input[name="code"], input[autocomplete="one-time-code"], input[name="verification-code"], input[inputmode="numeric"]')) {
      if (/检查你的收件箱|查看收件箱|Check your inbox|请输入我们刚刚发送到|Enter the code we just sent/i.test(text)) return 'use-password';
      return 'code';
    }

    if (q('input[name="login_hint"], input[name="email"], input[type="email"]')) return 'email';

    if (/使用密码继续|Use password/i.test(text)) return 'use-password';
    if (/多因素身份验证|Multi-factor authentication/i.test(text)) return 'security-page';
    // 账号不可用/被删/被停用页：OpenAI 会显示「诊断信息 / 复制诊断信息」等按钮，
    // 且路径常落在 mfa-challenge，容易被误判成正常 MFA 选择。必须在 mfa-choice 之前识别。
    if (/诊断信息|复制诊断信息|diagnostic info|copy diagnostic|account (?:has been )?(?:deleted|suspended|disabled|removed)|账号(?:已|被)?(?:删除|停用|封禁|注销)|账户(?:已|被)?(?:删除|停用|封禁|注销)/i.test(text)) return 'account-gone';
    if (location.pathname.includes('mfa-challenge')) return 'mfa-choice';
    if (location.hostname.includes('chatgpt.com') && /(^|\n)\s*(登录|Log in|登录或注册|Log in or sign up)\s*(\n|$)/i.test(text)) return 'login-link';

    return '';
  } catch {
    return '';
  }
}

/** 等页面进入某个可识别状态（waitForFunction：DOM 事件驱动，超时才返回 ''）。 */
async function waitForUiState(page, timeoutMs = 30000) {
  try {
    const h = await page.waitForFunction(detectUiState, null, { timeout: Math.max(1000, timeoutMs), polling: 'raf' });
    return String(await h.jsonValue());
  } catch {
    return '';
  }
}

/** 等状态从 oldState 变成别的（点完按钮后别重复点同一个东西）。 */
async function waitForStateChange(page, oldState, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(250);
    const st = await page.evaluate(detectUiState).catch(() => '');
    if (st !== oldState) return true;
  }
  return false;
}

/** 等某个元素消失（提交后等页面跳转，别瞎 sleep）。 */
async function waitUntilGone(page, selector, timeoutMs = 25000) {
  try {
    await page.waitForFunction((sel) => !document.querySelector(sel), selector, { timeout: Math.max(1000, timeoutMs), polling: 'raf' });
    return true;
  } catch { return false; }
}

/** 等页面正文出现某段文字（DOM 事件驱动）。 */
async function waitForText(page, re, timeoutMs = 30000) {
  try {
    const h = await page.waitForFunction(
      (pat) => new RegExp(pat, 'i').test(document.body ? document.body.innerText : ''),
      re.source,
      { timeout: Math.max(1000, timeoutMs), polling: 'raf' }
    );
    return !!(await h.jsonValue());
  } catch { return false; }
}

/** 遇到 Cookie 弹窗就点掉（不等待，看到就点）。 */
async function dismissCookie(page, ctl) {
  try {
    const cc = page.locator('#cookie-consent');
    if (await cc.count() && await cc.first().isVisible().catch(() => false)) {
      const b = await findRole(cc.first(), [/拒绝非必需|Reject non-essential/i, /全部接受|Accept all/i], ['button']);
      if (b) { if (ctl) ctl.log('关闭 Cookie 弹窗'); await humanClick(b); return true; }
    }
  } catch {}
  return false;
}

/** 按状态做对应动作。返回 true = 做了一件事，应继续下一轮。 */
// 账号不可用（被删/停用/封禁）：不可重试，标记 fatal 让上层直接判失败、不再重试该账号。
class AccountGoneError extends Error {
  constructor(email) {
    super('账号不可用：页面显示账号已被删除/停用或诊断信息（' + (email || '当前账号') + '），已停止重试，请核对该账号状态。');
    this.name = 'AccountGoneError';
    this.fatal = true;
  }
}

// 凭据错误（密码/2FA 密钥不对）：重试无用，标记 fatal 直接判失败、执行下一个账号。
// 文案只给受控提示，不带页面原文，避免把邮箱/输入内容带进日志。
class CredentialError extends Error {
  constructor(kind) {
    super((kind === 'password' ? '登录密码不正确' : '2FA 验证码不正确（密钥可能错误或已失效）') +
      '，已停止重试，请核对该账号的凭据。');
    this.name = 'CredentialError';
    this.fatal = true;
  }
}

async function actOnUiState(page, state, creds, ctl) {
  if (state === 'account-gone') throw new AccountGoneError(creds && creds.email);

  if (state === 'cookie') {
    const b = await findRole(page, [/拒绝非必需|Reject non-essential/i, /全部接受|Accept all/i], ['button']);
    if (b) { ctl.log('关闭 Cookie 弹窗'); await humanClick(b); return true; }
    return false;
  }

  if (state === 'app-error') {
    // OpenAI 前端偶发的 Route Error(500)：点页面上的「重试」；没有按钮或点了没用就整页重新加载。
    const n = (ctl.attempts.get('app-error') || 0) + 1;
    ctl.attempts.set('app-error', n);
    if (n > 8) throw new Error('OpenAI 页面连续 8 次出现「糟糕，出错了！Route Error (500)」，重试/刷新都没恢复，已停止。');
    const retry = await findRole(page, [/^重试$|^Retry$|重试|Try again/i], ['button', 'link']);
    if (retry) {
      ctl.log('页面出现 Route Error（OpenAI 前端 500）→ 点击「重试」');
      await humanClick(retry);
    } else {
      ctl.log('页面出现 Route Error（OpenAI 前端 500）→ 重新加载当前页');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    }
    await sleep(800);
    return true;
  }

  if (state === 'net-error') {
    // 网络抽风（auth.openai.com ERR_CONNECTION_CLOSED 等）：等一会儿整页重新加载，逐步退避。
    const n = (ctl.attempts.get('net-error') || 0) + 1;
    ctl.attempts.set('net-error', n);
    if (n > 12) throw new Error('页面连续 12 次打不开（网络错误：ERR_CONNECTION_CLOSED 等），请检查网络/代理后重试。');
    ctl.log('页面打不开（网络错误）→ 第 ' + n + ' 次重新加载当前页…');
    await sleep(Math.min(5000, 800 * n));
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await sleep(800);
    return true;
  }

  if (state === 'consent') {
    const authorize = await findRole(page, [/^Authorize$|^授权$|Authorize Codex/i], ['button']);
    if (authorize) { ctl.log('Codex 授权页：点击「Authorize」'); await humanClick(authorize); return true; }
    return false;
  }

  if (state === 'choose-account') {
    // 登录后 OpenAI 会先出「选择一个账户以继续前往 Codex」页：点包含本账号邮箱的那一行。
    let hit = null;
    try { hit = await firstVisible(page.getByRole('button').filter({ hasText: creds.email })); } catch {}
    if (!hit) { try { hit = await firstVisible(page.getByText(creds.email, { exact: false })); } catch {} }
    if (!hit) { try { hit = await firstVisible(page.locator('button, a, [role="button"]').filter({ hasText: creds.email })); } catch {} }
    if (hit) {
      ctl.log('账户选择页：点击账号 ' + creds.email);
      await humanClick(hit);
      return true;
    }
    ctl.log('账户选择页：没找到包含 ' + creds.email + ' 的账户按钮');
    return false;
  }

  if (state === 'add-phone') {
    return await handleAddPhoneState(page, creds, ctl);
  }

  if (state === 'phone-method') {
    return await handlePhoneMethodState(page, creds, ctl);
  }

  if (state === 'phone-code') {
    return await handlePhoneCodeState(page, creds, ctl);
  }

  if (state === 'mfa-choice') {
    // 优先身份验证器应用；其次其它常见验证方式。都找不到时记录页面选项，交由上层快速失败。
    const choices = [
      {re: [/身份验证器应用|Authenticator app/i], label: '身份验证器应用'},
      {re: [/短信|SMS|Text message/i], label: '短信'},
      {re: [/电子邮件|Email|邮箱/i], label: '电子邮件'},
      {re: [/安全密钥|Security key|Passkey/i], label: '安全密钥'},
    ];
    for (const choice of choices) {
      const opt = await findRole(page, choice.re, ['button', 'link', 'radio', 'menuitem', 'option']);
      if (opt) {
        ctl.log('MFA 选择：选择了「' + choice.label + '」');
        await humanClick(opt);
        return true;
      }
    }
    return false;
  }

  if (state === 'use-password') {
    const usePw = await findRole(page, [/使用密码继续|Use password/i], ['link', 'button']);
    if (usePw) { ctl.log('邮箱验证码页：点「使用密码继续」'); await humanClick(usePw); return true; }
    return false;
  }

  if (state === 'login-link') {
    const loginLink = await findRole(page, [/^登录$|^Log in$|^登录或注册$|^Log in or sign up$/], ['link', 'button']);
    if (loginLink) { ctl.log('点击「登录」'); await humanClick(loginLink); return true; }
    return false;
  }

  if (state === 'email') {
    const emailInput = await vis(page, ['input[name="login_hint"]', 'input[name="email"]', 'input[type="email"]']);
    if (!emailInput) return false;
    const cur = await emailInput.inputValue().catch(() => '');
    if (String(cur).trim().toLowerCase() !== creds.email.toLowerCase()) {
      ctl.log('输入邮箱：' + creds.email);
      await humanType(emailInput, creds.email);
    }
    trackAttempt(ctl, 'email-step');
    await submitInput(emailInput);
    return true;
  }

  if (state === 'password') {
    const pw = await vis(page, ['input[type="password"]']);
    if (!pw) return false;
    const text = await pageBodyText(page);
    if (/密码不正确|密码错误|incorrect password|wrong password|the password you entered/i.test(text)) {
      throw new CredentialError('password');
    }
    ctl.log('输入密码并提交');
    await humanType(pw, creds.password);
    trackAttempt(ctl, 'password-step');
    await submitInput(pw);
    return true;
  }

  if (state === 'code') {
    if (ctl.sms && ctl.sms.phoneSent) return await handlePhoneCodeState(page, creds, ctl);
    // 验证码输错后页面仍停在 code 并显示错误提示：凭据错误，不再重复输入/重试。
    const otpText = await pageBodyText(page);
    if (/验证码不正确|验证码错误|代码不正确|invalid code|incorrect code|wrong code|code is invalid|that code|try again.*code|authentication failed/i.test(otpText) &&
        !/检查你的收件箱|请输入我们刚刚发送到/i.test(otpText)) {
      throw new CredentialError('totp');
    }
    const codeInput = await vis(page, [
      'input[name="code"]', 'input[autocomplete="one-time-code"]', 'input[name="verification-code"]', 'input[inputmode="numeric"]',
    ]);
    if (!codeInput) return false;
    ctl.log('在登录页输入 2FA 验证码');
    const code = await ctl.codeProvider.getCode();
    await humanType(codeInput, code);
    trackAttempt(ctl, 'totp-step');
    await submitInput(codeInput);
    return true;
  }

  return false;
}

async function driveLogin(page, creds, ctl, timeoutMs = 600000) {
  const deadline = Date.now() + timeoutMs;
  let lastState = '';
  let noProgress = 0; // 同一状态连续无进展次数：认不出的 MFA 分支不再空转到超时
  const NO_PROGRESS_LIMIT = 12; // 约 12 轮（每轮至少 300ms），足够慢页面但快速失败
  while (Date.now() < deadline) {
    if (typeof ctl.cancelled === 'function' && ctl.cancelled()) throw new Error('任务已取消');
    if (await isChatGptLoggedIn(page)) return true;

    // Cookie 弹窗随时可能冒出来（会挡住点击）→ 每轮先看有没有，有就点掉
    if (await dismissCookie(page, ctl)) { await sleep(300); continue; }

    // 先同步看一眼当前状态（毫秒级）；没状态才进入 DOM 事件驱动的等待
    let state = await page.evaluate(detectUiState).catch(() => '');
    if (!state) {
      state = await waitForUiState(page, Math.min(15000, Math.max(1000, deadline - Date.now())));
      if (!state) continue;
    }

    if (state !== lastState) { ctl.log('登录页状态：' + state); lastState = state; }
    if (await dismissCookie(page, ctl)) { await sleep(200); continue; }

    // 凭据错误统一兜底：密码/验证码页的错误提示不应重试（重试同样错），直接判定失败。
    if (state === 'password' || state === 'code') {
      const t = await pageBodyText(page);
      if (/密码不正确|密码错误|incorrect password|wrong password/i.test(t)) throw new CredentialError('password');
      if (/验证码不正确|验证码错误|代码不正确|invalid code|incorrect code|wrong code|authentication failed/i.test(t)) throw new CredentialError('totp');
    }

    const did = await actOnUiState(page, state, creds, ctl);
    if (!did) {
      noProgress++;
      if (noProgress >= NO_PROGRESS_LIMIT) {
        const options = await visibleOptions(page);
        throw new Error('停留在「' + state + '」页无法继续（可选项：' + (options.join(' / ') || '未识别') +
          '）；该账号的验证方式可能不被支持，请手动检查后重试。');
      }
      await sleep(300); continue;
    }
    noProgress = 0; // 有进展就清零

    // 动作做完 → 等状态真的变了再继续（不要立刻重读旧状态、重复点同一个按钮）
    const until = Date.now() + Math.min(20000, Math.max(1000, deadline - Date.now()));
    while (Date.now() < until) {
      await sleep(300);
      if (await isChatGptLoggedIn(page)) return true;
      const s2 = await page.evaluate(detectUiState).catch(() => '');
      if (s2 !== state) break;
    }
  }
  const d = await loggedInDiag(page);
  throw new Error('登录超时：' + JSON.stringify(d).slice(0, 400) + ' | ' + brief(await pageBodyText(page), 200));
}

// ---------- 安全设置 ----------

async function gotoSecurity(page, creds, ctl) {
  await page.goto('https://chatgpt.com/settings/security', { waitUntil: 'domcontentloaded', timeout: 60000 });

  for (let i = 0; i < 30; i++) {
    await dismissCookie(page, ctl);
    // DOM 事件驱动地等设置页内容出现（最多 8s 一轮；页面慢就继续下一轮，不报错）
    if (await waitForText(page, /多因素身份验证|Multi-factor authentication/i, 8000)) return;

    if (!(await isChatGptLoggedIn(page))) {
      const state = await waitForUiState(page, 5000);
      if (state) await actOnUiState(page, state, creds, ctl);
      await driveLogin(page, creds, ctl);
      await page.goto('https://chatgpt.com/settings/security', { waitUntil: 'domcontentloaded', timeout: 60000 });
    }
  }
  throw new Error('没能打开「账户安全与登录」设置页：' + brief(await pageBodyText(page), 200));
}

/** 移除已存在的 TOTP 身份验证器。 */
async function removeExistingTotp(page, ctl) {
  let count = 0;
  for (let guard = 0; guard < 4; guard++) {
    const btn = await findRole(page, [/身份验证器应用操作|Authenticator app actions/i], ['button']);
    if (!btn) break;

    await humanClick(btn);
    const item = await findRole(page, [/移除身份验证器应用|Remove authenticator app/i], ['menuitem', 'button']);
    if (!item) break;
    await humanClick(item);

    const dialog = page.locator('[role="dialog"]').first();
    await dialog.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    const confirm = await findRole(dialog, [/^移除$|^Remove$/], ['button']);
    if (!confirm) break;
    ctl.log('确认移除旧的身份验证器');
    await humanClick(confirm);
    count++;
    await sleep(1800);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(1200);
  }
  return count;
}

function readSecretFromText(text) {
  const cands = (text.match(/[A-Z2-7]{16,64}/g) || []).filter((s) => {
    if (s.length < 16) return false;
    if (/^(ADD|ANOTHER|REMOVE|VERIFY|CONTINUE|AUTHENTICATOR|PASSKEY|SECURITY)/.test(s)) return false;
    return true;
  });
  return cands.length ? cands.sort((a, b) => b.length - a.length)[0] : null;
}

/** 处理「设置身份验证器」对话框（intro → 密钥 → 验证码 → 成功）。返回 secret。 */
async function handleTotpDialog(page, fallbackSecret, ctl) {
  const dialog = page.locator('[role="dialog"]').first();
  await dialog.waitFor({ state: 'visible', timeout: 15000 });

  let secret = null;

  for (let i = 0; i < 120; i++) {
    const text = await dialog.innerText().catch(() => '');
    if (!text) break;

    if (/已添加身份验证器应用|Authenticator app added/i.test(text)) {
      ctl.log('身份验证器添加成功');
      const done = await findRole(dialog, [/^完成$|^Done$/], ['button']);
      if (done) await humanClick(done);
      return secret;
    }

    if (/设置身份验证器应用|Set up an authenticator app/i.test(text)) {
      const cont = await findRole(dialog, [/^继续$|^Continue$/], ['button']);
      if (cont) { await humanClick(cont); await sleep(900); continue; }
    }

    if (!secret) {
      // 新版引导式对话框：有「密钥 / Key」切换按钮时先切到密钥显示
      const keyTab = await findRole(dialog, [/^密钥$|^Key$/], ['tab', 'radio', 'button']);
      if (keyTab) { await humanClick(keyTab); await sleep(500); }
      secret = readSecretFromText(await dialog.innerText().catch(() => ''));
    }

    if (!secret) {
      const show = await findRole(dialog, [/无法扫描.*手动|Can.t scan.*code manually|手动输入/i], ['button']);
      if (show) { await humanClick(show); await sleep(500); secret = readSecretFromText(await dialog.innerText().catch(() => '')); }
    }

    const codeInput = await vis(dialog, [
      'input[name="verification-code"]', 'input[name="code"]', 'input[autocomplete="one-time-code"]',
      'input[inputmode="numeric"]', 'input[type="text"]',
    ]);
    if (codeInput) {
      const useSecret = secret || fallbackSecret;
      if (!useSecret) throw new Error('对话框里没读到 2FA 密钥，无法生成验证码');
      ctl.log('在对话框里输入新的 2FA 验证码');
      await humanType(codeInput, await totp.freshCode(useSecret, { digits: 6, period: 30 }));
      const cont = await findRole(dialog, [/^继续$|^验证$|^Verify$|^Continue$/], ['button']);
      if (cont) await humanClick(cont); else await codeInput.press('Enter');
      await sleep(1200);
      continue;
    }

    if (secret) {
      const cont = await findRole(dialog, [/^继续$|^Continue$|^下一步$|^Next$/], ['button']);
      if (cont) { await humanClick(cont); await sleep(1000); continue; }
    }

    await sleep(700);
  }
  throw new Error('身份验证器设置对话框没有完成（界面可能变化了）。');
}

async function openAddTotpDialog(page, ctl) {
  let el = await findRole(page, [/使用身份验证器验证码|Use an authenticator code/i], ['button', 'link']);
  if (el) { await humanClick(el); return; }

  el = await findRole(page, [/添加其他验证方式|Add another method/i], ['button', 'link']);
  if (el) {
    await humanClick(el);
    await sleep(800);
    const opt = await findRole(page, [/使用身份验证器验证码|Use an authenticator code|身份验证器|Authenticator app/i], ['button', 'link']);
    if (opt) { await humanClick(opt); return; }
  }

  el = await findRole(page, [/添加.*身份验证器|Add.*authenticator/i], ['button', 'link']);
  if (el) { await humanClick(el); return; }

  throw new Error('在安全设置页找不到「添加身份验证器」入口。');
}

// ---------- MFA 协议（在已登录页面里 fetch，共用当前浏览器的 cookie / accessToken） ----------

async function getMfaAccessToken(page) {
  const s = await page.evaluate(async () => {
    try {
      const r = await fetch('/api/auth/session', { credentials: 'include', headers: { Accept: 'application/json' } });
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch {}
      return { status: r.status, accessToken: (data && data.accessToken) || '', err: (data && data.error) || '' };
    } catch (e) { return { error: String(e && e.message || e) }; }
  });
  if (!s || !s.accessToken) throw new Error('无法从 /api/auth/session 获取 accessToken：' + brief(JSON.stringify(s), 300));
  return s.accessToken;
}

async function mfaFetch(page, token, method, apiPath, body) {
  return await page.evaluate(async ({ token, method, apiPath, body }) => {
    try {
      const headers = { Authorization: 'Bearer ' + token, Accept: '*/*' };
      const init = { method, credentials: 'include', headers };
      if (body !== null && body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      const r = await fetch(apiPath, init);
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch {}
      return { status: r.status, text: text.slice(0, 4000), data };
    } catch (e) { return { error: String(e && e.message || e) }; }
  }, { token, method, apiPath, body: body === undefined ? null : body });
}

// ---------- 会员（订阅）信息：登录后就能拿到，不必等导出 ----------

/**
 * 在已登录页面里读取会员等级与到期时间：
 *   1) /api/auth/session → accessToken + account.id
 *   2) /backend-api/subscriptions?account_id=<id> → plan_type / active_until（权威到期时间）
 * 失败（免费号 404、接口变动等）不抛错，返回 null，由调用方决定是否写库。
 */
async function fetchPlanInfo(page, ctl) {
  try {
    const r = await page.evaluate(async () => {
      try {
        const sres = await fetch('/api/auth/session', { credentials: 'include', headers: { Accept: 'application/json' } });
        const s = await sres.json();
        const token = s && s.accessToken;
        if (!token) return { error: 'no accessToken' };
        const payload = (() => { try { return JSON.parse(atob(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } })();
        const auth = payload['https://api.openai.com/auth'] || {};
        const accountId = (s.account && s.account.id) || auth.chatgpt_account_id || '';
        let jwtPlan = auth.chatgpt_plan_type || (s.account && (s.account.planType || s.account.plan_type)) || '';
        let planType = '', activeUntil = '', subStatus = 0;
        if (accountId) {
          const p = '/backend-api/subscriptions?account_id=' + encodeURIComponent(accountId);
          const res = await fetch(p, { credentials: 'include', headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'x-openai-target-path': p, 'x-openai-target-route': p } });
          subStatus = res.status;
          if (res.ok) {
            const j = await res.json();
            planType = j.plan_type || '';
            activeUntil = j.active_until || (j.entitlement && j.entitlement.expires_at) || '';
          }
        }
        return { ok: true, planType: planType || jwtPlan, activeUntil, subStatus, jwtPlan };
      } catch (e) { return { error: String(e && e.message || e) }; }
    });
    if (!r || r.error || !r.planType) return null;
    return { planType: String(r.planType), planExpiresAt: r.activeUntil ? String(r.activeUntil) : '' };
  } catch { return null; }
}

/** 登录成功后顺手把会员等级/到期时间写进账号仓库（失败不影响主流程）。 */
async function savePlanInfo(page, email, ctl) {
  try {
    if (!store.find(email)) return null;   // 仓库里还没有这条账号记录时不新建（等密码/密钥一起写入时再补）
    const info = await fetchPlanInfo(page, ctl);
    if (!info || !info.planType) return null;
    // 到期时间拿不到（免费号 404 / 接口没返回）时保留原值，不要清掉之前记录的时间
    const patch = { email, planType: info.planType };
    if (info.planExpiresAt) patch.planExpiresAt = info.planExpiresAt;
    store.addOrUpdate(patch);
    if (ctl) ctl.log('会员信息：' + info.planType + (info.planExpiresAt ? ' · 到期 ' + info.planExpiresAt : ''));
    return info;
  } catch { return null; }
}

// ---------- 会话：只登出「其他会话」，不点「全部登出」，保留当前会话 ----------

async function countOtherSessionLogoutButtons(page) {
  return await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const visible = (el) => {
      if (!el || el.getClientRects().length === 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    return [...document.querySelectorAll('button,[role="button"]')].filter((b) => {
      if (!visible(b)) return false;
      if (b.closest('[role="dialog"]')) return false;
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const t = norm(b.innerText);
      return t === '退出登录' || /^Log out$/i.test(t);
    }).length;
  });
}

async function clickFirstOtherSessionLogout(page) {
  return await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const visible = (el) => {
      if (!el || el.getClientRects().length === 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const b = [...document.querySelectorAll('button,[role="button"]')].find((x) => {
      if (!visible(x)) return false;
      if (x.closest('[role="dialog"]')) return false;
      if (x.disabled || x.getAttribute('aria-disabled') === 'true') return false;
      const t = norm(x.innerText);
      return t === '退出登录' || /^Log out$/i.test(t);
    });
    if (!b) return false;
    b.click();
    return true;
  });
}

/**
 * 安全设置 → 活动会话：把除当前会话以外、所有能点的「退出登录」逐个点了并确认。
 * 不点「全部登出 / 在所有会话中退出登录」（会把当前会话也登出）。
 */
async function logoutOtherSessions(page, ctl) {
  await page.goto('https://chatgpt.com/settings/security?view=sessions', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitForText(page, /活动会话|Active sessions|在所有会话中退出登录|Log out of all/i, 20000).catch(() => false);
  await sleep(1200);

  let count = 0;
  for (let guard = 0; guard < 40; guard++) {
    const n = await countOtherSessionLogoutButtons(page);
    if (n === 0) break;
    if (count === 0) ctl.log('开始逐个退出其他会话（保留当前会话）…');

    const clicked = await clickFirstOtherSessionLogout(page);
    if (!clicked) break;

    // 等确认框出现
    let dialog = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 10000) {
      await sleep(250);
      dialog = await firstVisible(page.locator('[role="dialog"]'));
      if (dialog) break;
    }
    if (!dialog) throw new Error('点了「退出登录」但没出现确认框（其他会话数量：' + n + '）');

    const confirm = await findRole(dialog, [/^退出登录$/, /^Log out$/i], ['button']);
    if (!confirm) throw new Error('退出会话确认框里没找到「退出登录」按钮：' + brief(await dialog.innerText().catch(() => ''), 200));
    await humanClick(confirm);

    // 等确认框消失 + 会话数减少
    let done = false;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      await sleep(500);
      const stillDialog = await firstVisible(page.locator('[role="dialog"]'));
      const left = await countOtherSessionLogoutButtons(page);
      if (!stillDialog && left < n) { done = true; break; }
    }
    if (!done) throw new Error('确认退出后，其他会话数量没有减少（可能是请求失败/超时）');
    count++;
  }

  const left = await countOtherSessionLogoutButtons(page);
  if (left > 0) throw new Error('退出其他会话后还剩 ' + left + ' 个可点的「退出登录」按钮');
  ctl.log('会话页确认：其他会话已全部退出（剩余可点的其他会话为 0，当前会话未被登出）');
  return count;
}

function isCallbackUrl(u) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u) || /\/auth\/callback/i.test(u);
}

/** 处理 Codex 登录链接：登录 → 授权 → 等跳转到 localhost 回调。返回回调 URL。 */
async function runCodexLink(page, link, creds, ctl) {
  // 新的一次提交：丢弃上一次的接码会话，链接列表从头开始用
  if (ctl.sms && ctl.sms.page) { try { await ctl.sms.page.close(); } catch {} }
  ctl.sms = null; ctl.smsLinkPool = null; ctl.phoneVerified = false;
  let callback = null;
  const onReq = (req) => {
    if (!callback && req.isNavigationRequest() && isCallbackUrl(req.url())) callback = req.url();
  };
  page.on('request', onReq);

  await page.goto(link, { waitUntil: 'domcontentloaded', timeout: 60000 });

  const deadline = Date.now() + 1800000;
  try {
    while (Date.now() < deadline) {
      if (callback) return callback;
      if (isCallbackUrl(page.url())) return page.url();

      // 等页面进入可识别状态（DOM 事件驱动，慢加载也不会误判）
      const state = await waitForUiState(page, Math.min(20000, Math.max(1000, deadline - Date.now())));
      if (state) {
        const did = await actOnUiState(page, state, creds, ctl);
        if (did) {
          // 点完不要再立刻重复点同一个按钮（例如“选择账户”点一次后按钮会变 aria-busy）
          // 等页面离开这个状态；期间一旦回调请求出现，立刻返回，不要等功能超时。
          const until = Date.now() + Math.min(20000, Math.max(1000, deadline - Date.now()));
          while (Date.now() < until) {
            if (callback) return callback;
            if (isCallbackUrl(page.url())) return page.url();
            await sleep(350);
            if (callback) return callback;
            const s2 = await page.evaluate(detectUiState).catch(() => '');
            if (s2 !== state) break;
          }
          continue;
        }
      }

      // 已经在 chatgpt.com 但页面没认出登录态 → 重新打开一次 Codex 链接
      if (state === '' && page.url().includes('chatgpt.com') && !page.url().includes('/auth/')) {
        await page.goto(link, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await sleep(500);
        continue;
      }

      await sleep(300);
    }
    throw new Error('等待 Codex 回调超时。当前页面：' + page.url());
  } catch (err) {
    // 点击动作超时/元素 detached 时，回调请求可能已经发生：有 callback 就直接当成功返回。
    if (callback) return callback;
    if (isCallbackUrl(page.url())) return page.url();
    throw err;
  } finally {
    page.off('request', onReq).catch?.(() => {});
  }
}

// ---------- 主流程 ----------

/**
 * 用指定账号（已完成「改 2FA + 退出所有会话」，有回传额度）在新浏览器里
 * 登录 → 打开 Codex 登录链接 → 授权 → 拿到 localhost 回调 URL。
 * 用于队列跑完之后没有现成浏览器会话的情况。
 */
async function runCodexStandalone(link, creds, ctl) {
  const browser = await launchStealth(ctl);
  ctl.browser = browser;
  let context, page;
  try {
    context = await newIncognitoContext(browser);
    page = await context.newPage();
    scheduleHideChromeWindow(ctl);
    ctl.context = context;
    ctl.page = page;
    ctl.codeProvider = new CodeProvider(context, creds, ctl);
    await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);
    await driveLogin(page, creds, ctl);
    ctl.log('已用账号登录，准备处理 Codex 链接：' + creds.email);
    await savePlanInfo(page, creds.email, ctl);
    const callback = await runCodexLink(page, link, creds, ctl);
    return { browser, context, page, callback };
  } catch (err) {
    // 探索阶段：出错时不自动关闭浏览器，把窗口留在出错页面供人工查看/接手。
    // 浏览器引用挂到 error 上，由 server.js 接住并保留（用户点「取消并关闭浏览器」时才关）。
    const e = err instanceof Error ? err : new Error(String(err));
    e.browser = browser; e.context = context; e.page = page || ctl.page;
    throw e;
  }
}

async function runPhase1(creds, ctl) {
  const browser = await launchStealth(ctl);
  ctl.browser = browser;
  let context, page;

  try {
    context = await newIncognitoContext(browser);
    page = await context.newPage();
    scheduleHideChromeWindow(ctl);
    ctl.context = context;
    ctl.page = page;
    ctl.codeProvider = new CodeProvider(context, creds, ctl);
    ctl.log('已用系统 Chrome 启动无痕会话（不落盘）');
    await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);

    ctl.step('login', 'active');
    await driveLogin(page, creds, ctl);
    ctl.step('login', 'done');
    ctl.log('登录成功（用当前 TOTP 通过了登录）');
    // 登录成功就顺手取会员等级与到期时间（以后每次登录都会刷新账号仓库里的会员信息）
    await savePlanInfo(page, creds.email, ctl);

    // 关键：刚用 TOTP 登录成功时 recent-auth 有效。立刻用同一页面的 accessToken 调 MFA 接口：
    //   1) mfa/enroll 生成新 TOTP 密钥（此时旧验证器仍然有效）
    //   2) activate_enrollment 激活新验证器 —— 激活后旧验证器会被自动替换
    // 千万不要再「先移除旧验证器、再去界面上找添加」：那样会把唯一能用的 2FA 先弄没。
    ctl.step('security', 'active');
    const token = await getMfaAccessToken(page);
    const info = await mfaFetch(page, token, 'GET', '/backend-api/accounts/mfa_info');
    if (info.error) throw new Error('读取 mfa_info 失败：' + info.error);
    if (info.status !== 200) throw new Error('读取 mfa_info 失败：HTTP ' + info.status + ' ' + brief(info.text, 300));
    const factorsBefore = (info.data && info.data.factors && info.data.factors.totp) || [];
    ctl.log('当前 MFA 状态：' + (info.data.mfa_enabled ? '已启用' : '未启用') + '，TOTP 验证器数量：' + factorsBefore.length);
    ctl.step('security', 'done');

    ctl.step('mfa', 'active');
    ctl.log('调用 mfa/enroll 生成新的 TOTP（旧验证器先保持有效，不会先移除它）…');
    const enr = await mfaFetch(page, token, 'POST', '/backend-api/accounts/mfa/enroll', { factor_type: 'totp' });
    if (enr.error) throw new Error('mfa/enroll 调用失败：' + enr.error);
    if (enr.status !== 200 || !enr.data || !enr.data.secret || !enr.data.session_id) {
      throw new Error('mfa/enroll 失败：HTTP ' + enr.status + ' ' + brief(enr.text, 300) +
        '（如果是 recent_auth_required，说明当前会话需要近期重新验证：必须在刚登录成功后立刻执行这一步）');
    }
    const newSecret = totp.normalizeSecret(enr.data.secret);
    const enrollSessionId = String(enr.data.session_id);
    const newFactorId = String((enr.data.factor && enr.data.factor.id) || '');
    if (!newSecret) throw new Error('mfa/enroll 未返回有效的 TOTP 密钥');
    store.savePendingEnroll({
      email: creds.email, secret: newSecret, sessionId: enrollSessionId, factorId: newFactorId,
      createdAt: new Date().toISOString(),
    });
    ctl.log('mfa/enroll 成功，拿到新 TOTP 密钥（尚未生效；已存 data/pending-enroll.json 防丢）');

    ctl.log('用新密钥生成验证码并激活新验证器…');
    const code = await totp.freshCode(newSecret, { digits: 6, period: 30 });
    const act = await mfaFetch(page, token, 'POST', '/backend-api/accounts/mfa/user/activate_enrollment', {
      code, factor_type: 'totp', session_id: enrollSessionId,
    });
    if (act.error) throw new Error('activate_enrollment 调用失败：' + act.error);
    if (act.status !== 200 || !act.data || act.data.success !== true) {
      throw new Error('activate_enrollment 失败：HTTP ' + act.status + ' ' + brief(act.text, 300) +
        '（新密钥在 data/pending-enroll.json，旧验证器此时仍然有效）');
    }

    // 激活后核对 mfa_info：新 factor 在列表中，且旧 factor 已被替换
    const info2 = await mfaFetch(page, token, 'GET', '/backend-api/accounts/mfa_info');
    if (info2.error || info2.status !== 200) throw new Error('激活后读取 mfa_info 失败：' + (info2.error || ('HTTP ' + info2.status)));
    const factorsAfter = (info2.data && info2.data.factors && info2.data.factors.totp) || [];
    const idsAfter = factorsAfter.map((f) => String((f && f.id) || ''));
    if (!info2.data || info2.data.mfa_enabled !== true || idsAfter.length === 0) throw new Error('激活后 mfa_info 仍显示未启用 TOTP，已停止。');
    if (newFactorId && !idsAfter.includes(newFactorId)) throw new Error('激活后 mfa_info 里找不到刚激活的 factor id，已停止。');
    ctl.log('新验证器已激活 ✅ 当前 TOTP 验证器数量：' + factorsAfter.length + (factorsBefore.length > 0 ? '，旧验证器已被自动替换' : ''));
    ctl.step('mfa', 'done');

    ctl.step('save', 'active');
    store.addOrUpdate({ email: creds.email, password: creds.password, secret: newSecret });
    creds.secret = newSecret;   // 后续再登录时用新密钥
    store.clearPendingEnroll();
    ctl.log('新 2FA 密钥已保存到本地 data/accounts.json 和 data/2fa-<邮箱>.txt');
    // 账号刚写入仓库：顺手把会员等级/到期时间也写进去（登录时已能拿到）
    await savePlanInfo(page, creds.email, ctl);
    ctl.step('save', 'done');

    ctl.step('logoutother', 'active');
    const loggedOut = await logoutOtherSessions(page, ctl);
    ctl.log('已退出其他会话 ' + loggedOut + ' 个（保留当前会话，没有点「全部登出」）');
    ctl.step('logoutother', 'done');

    // 这个账号已完成「改 2FA + 退出其他会话」→ 获得 1 个「回传额度」
    try { store.markTwofaChanged(creds.email); } catch {}
    ctl.log('已记 1 个回传额度：' + creds.email);

    return { browser, context, page, newSecret };
  } catch (err) {
    // 探索阶段：出错时不自动关闭浏览器，把窗口留在出错页面供人工查看/接手。
    const e = err instanceof Error ? err : new Error(String(err));
    e.browser = browser; e.context = context; e.page = page || ctl.page;
    throw e;
  }
}

/**
 * 仅登录并读取 ChatGPT Web session（用于导出 sub2api 导入 JSON）。
 * 不会改 2FA、不会退出任何会话；结束后自动关闭这个临时浏览器。
 */
async function captureWebSession(creds, ctl) {
  const browser = await launchStealth(ctl);
  ctl.browser = browser;
  let context, page;
  try {
    context = await newIncognitoContext(browser);
    page = await context.newPage();
    scheduleHideChromeWindow(ctl);
    ctl.context = context; ctl.page = page;
    ctl.codeProvider = new CodeProvider(context, creds, ctl);
    ctl.log('导出：用无痕浏览器登录账号（不改 2FA、不退出会话）…');
    await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);
    await driveLogin(page, creds, ctl);
    ctl.log('导出：登录成功，读取 /api/auth/session …');
    await savePlanInfo(page, creds.email, ctl);
    const r = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/auth/session', { credentials: 'include', headers: { Accept: 'application/json' } });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch {}
        return { status: res.status, json, text: text.slice(0, 200) };
      } catch (e) { return { error: String(e && e.message || e) }; }
    });
    if (r.error) throw new Error('读取 /api/auth/session 失败：' + r.error);
    if (!r.json || !r.json.accessToken) throw new Error('没有拿到 accessToken（HTTP ' + r.status + '）' + (r.text ? ' ' + r.text : ''));
    const cookies = await context.cookies();
    return { session: r.json, cookieNames: cookies.map((c) => c.name) };
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    e.browser = browser; e.context = context; e.page = page || ctl.page;
    throw e;
  } finally {
    try { await browser.close(); } catch {}
  }
}

/**
 * 降智测试（免登录）：用 OAuth access_token 直连 Codex responses 接口发一条测试消息。
 * 不需要浏览器、不需要登录 —— token 就是凭证。Node fetch 自动走 NODE_USE_ENV_PROXY。
 * token: OAuth access_token；prompt: 测试消息；model: 可选模型；accountId: chatgpt_account_id。
 */
async function chatProbeWithToken(token, prompt, model, accountId) {
  const testModel = String(model || '').trim() || 'gpt-6.3-astra';
  const testPrompt = String(prompt || '').trim() || 'Ciallo';
  const payload = {
    model: testModel,
    instructions: 'You are a helpful assistant. Reply concisely to the user.',
    input: [{ role: 'user', content: [{ type: 'input_text', text: testPrompt }] }],
    store: false,
    stream: true,
  };
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    Authorization: 'Bearer ' + token,
    'OpenAI-Beta': 'responses=experimental',
    Originator: 'codex_cli_rs',
    'User-Agent': 'codex_cli_rs/0.104.0',
  };
  if (accountId) headers['ChatGPT-Account-ID'] = String(accountId);
  try {
    const res = await externalFetch('https://chatgpt.com/backend-api/codex/responses', {
      method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(90000),
    });
    const raw = await res.text();
    if (!res.ok) {
      let detail = 'HTTP ' + res.status;
      try { const j = JSON.parse(raw); detail = (j.detail && (j.detail.message || j.detail)) || j.error?.message || j.message || detail; } catch {}
      return { ok: false, status: res.status, error: String(detail).slice(0, 400), model: testModel };
    }
    let text = '';
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const data = t.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let ev; try { ev = JSON.parse(data); } catch { continue; }
      if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') text += ev.delta;
      else if (ev.type === 'error') return { ok: false, error: (ev.error && ev.error.message) || 'response error', model: testModel };
      else if (ev.type === 'response.failed') { const r = ev.response || {}; return { ok: false, error: (r.error && r.error.message) || 'response failed', model: testModel }; }
    }
    return { ok: true, text: text.trim(), model: testModel };
  } catch (e) { return { ok: false, error: String(e && e.message || e), model: testModel }; }
}

/**
 * 降智测试：在【已登录的页面】上发一条测试消息（如 Ciallo），返回回复文本。
 * 由 captureCodexOAuth 在登录成功后、走 OAuth 导出前调用，复用同一页面，零额外登录成本。
 * 用账号自己的 accessToken，所以能精确对应当前账号、自定义 prompt。
 * page: 已登录 chatgpt.com 的 Playwright page；prompt: 测试消息；model: 可选模型。
 */
async function chatProbeOnPage(page, prompt, model) {
  const testModel = String(model || '').trim() || 'gpt-6.3-astra';
  const testPrompt = String(prompt || '').trim() || 'Ciallo';
  let token = '';
  try { token = await getMfaAccessToken(page); } catch (e) { return { ok: false, error: '读取 accessToken 失败：' + (e && e.message || e) }; }
  const result = await page.evaluate(async ({ token, prompt }) => {
    const uuid = () => (crypto && crypto.randomUUID) ? crypto.randomUUID() : ('xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8); return v.toString(16); }));
    const payload = {
      action: 'next',
      messages: [{ id: uuid(), author: { role: 'user' }, content: { content_type: 'text', parts: [prompt] }, metadata: {} }],
      parent_message_id: uuid(),
      model: 'auto',
      timezone_offset_min: -480,
      suggestions: [],
      history_and_training_disabled: false,
      conversation_mode: { kind: 'primary_assistant' },
      force_paragen: false,
      force_rate_limit: false,
    };
    try {
      const res = await fetch('/backend-api/conversation', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: 'Bearer ' + token },
        body: JSON.stringify(payload),
      });
      const raw = await res.text();
      if (!res.ok) return { ok: false, status: res.status, error: raw.slice(0, 400) };
      let text = '';
      for (const line of raw.split(/\r?\n/)) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const data = t.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let ev; try { ev = JSON.parse(data); } catch { continue; }
        const msg = ev.message;
        if (msg && msg.author && msg.author.role === 'assistant' && msg.content && Array.isArray(msg.content.parts)) {
          const part = msg.content.parts.filter((p) => typeof p === 'string').join('');
          if (part) text = part; // 取最后一条最完整的 assistant 消息
        }
      }
      return { ok: true, text: text.trim() };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }, { token, prompt: testPrompt });
  return Object.assign({ model: testModel, prompt: testPrompt }, result);
}

/**
 * 独立降智测试：登录账号 → 在已登录页面发测试消息 → 返回回复。
 * 用于测试弹窗勾选账号后的独立测试（不走 OAuth 授权，不导入）。
 */
async function sendChatMessage(creds, ctl, prompt, model) {
  ctl = ctl || {};
  if (!ctl.attempts) ctl.attempts = new Map();
  if (typeof ctl.log !== 'function') ctl.log = () => {};
  if (typeof ctl.step !== 'function') ctl.step = () => {};
  const browser = await launchStealth(ctl);
  ctl.browser = browser;
  let context, page;
  try {
    context = await newIncognitoContext(browser);
    page = await context.newPage();
    scheduleHideChromeWindow(ctl);
    ctl.context = context; ctl.page = page;
    ctl.codeProvider = new CodeProvider(context, creds, ctl);
    ctl.log('降智测试：登录账号 ' + creds.email + ' …');
    await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);
    await driveLogin(page, creds, ctl);
    ctl.log('降智测试：登录成功，发送测试消息…');
    const result = await chatProbeOnPage(page, prompt, model);
    return Object.assign({ email: creds.email }, result);
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    return { ok: false, email: creds.email, error: e.message };
  } finally {
    try { await browser.close(); } catch {}
  }
}

/**
 * 登录后走 Codex OAuth 授权（PKCE），截获 localhost:1455 回调里的 code，再用 code 换 token。
 * 返回的 token 里带 refresh_token —— sub2api 导入后能自动续期保活。
 * 注意：不修改账号 2FA、不退出任何会话。
 */
/**
 * 在「已登录的页面」上走 Codex OAuth 授权（PKCE）：打开授权链接 → 点账户/授权 → 截获回调 → 换 token。
 * 用于：已登录的槽位浏览器（待回传）直接拿来导出 sub2api，或独立导出流程登录后调用。
 */
async function runCodexOAuthOnPage(page, ctl, oauth, creds) {
  if (ctl.sms && ctl.sms.page) { try { await ctl.sms.page.close(); } catch {} }
  ctl.sms = null; ctl.smsLinkPool = null; ctl.phoneVerified = false;
  const c = creds || { email: '' };
  let callbackUrl = '';
  const onReq = (req) => {
    if (!callbackUrl && req.isNavigationRequest() && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/auth\/callback/i.test(req.url())) callbackUrl = req.url();
  };
  page.on('request', onReq);
  // 让 localhost:1455 回调页不要显示"拒绝连接"：直接拦截并返回空页面（不影响回调 URL 捕获）
  await page.route(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/auth\/callback/i, (route) => {
    callbackUrl = callbackUrl || route.request().url();
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<html><body>authorized</body></html>' }).catch(() => {});
  });
  const pkce = oauth.generatePkce();
  const authUrl = oauth.buildAuthUrl(pkce);
  try {
    await page.goto(authUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const deadline = Date.now() + 1800000;
    let noProgress = 0;
    const NO_PROGRESS_LIMIT = 12;
    while (Date.now() < deadline && !callbackUrl) {
      if (typeof ctl.cancelled === 'function' && ctl.cancelled()) throw new Error('任务已取消');
      const state = await waitForUiState(page, Math.min(15000, Math.max(1000, deadline - Date.now())));
      if (callbackUrl) break;
      if (state) {
        if (state === 'choose-account' || state === 'consent' || state === 'cookie' || state === 'login-link' || state === 'email' || state === 'password' || state === 'code' || state === 'use-password' || state === 'mfa-choice') {
          const did = await actOnUiState(page, state, c, ctl);
          if (did) {
            noProgress = 0;
            const until = Date.now() + 15000;
            while (Date.now() < until) {
              if (callbackUrl) break;
              if (typeof ctl.cancelled === 'function' && ctl.cancelled()) throw new Error('任务已取消');
              await sleep(300);
              const s2 = await page.evaluate(detectUiState).catch(() => '');
              if (s2 !== state) break;
            }
          } else {
            noProgress++;
            if (noProgress >= NO_PROGRESS_LIMIT) {
              const options = await visibleOptions(page);
              throw new Error('停留在「' + state + '」页无法继续（可选项：' + (options.join(' / ') || '未识别') +
                '）；该账号的验证方式可能不被支持，请手动检查后重试。');
            }
          }
        } else {
          // 'security-page' / 'add-phone' 等：交给 actOnUiState（add-phone 会抛错说明）
          await actOnUiState(page, state, c, ctl);
        }
      }
      if (callbackUrl) break;
      if (isCallbackUrl(page.url())) { callbackUrl = page.url(); break; }
      await sleep(300);
    }
    if (!callbackUrl) throw new Error('OAuth 授权超时：没等到 localhost:1455/auth/callback 回调。当前页面：' + page.url());

    const cb = oauth.extractCodeFromCallback(callbackUrl);
    if (cb.error) throw new Error('OAuth 授权被拒绝：' + cb.error + ' ' + (cb.description || ''));
    if (!cb.code) throw new Error('OAuth 回调里没有 code：' + callbackUrl.slice(0, 200));
    if (cb.state && cb.state !== pkce.state) throw new Error('OAuth 回调 state 不匹配');
    ctl.log('OAuth 导出：已拿到授权码，换取 token …');
    const tokens = await oauth.exchangeCode({ code: cb.code, verifier: pkce.verifier });
    return { tokens, callbackUrl };
  } finally {
    try { page.off('request', onReq); } catch {}
    try { await page.unroute(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/auth\/callback/i); } catch {}
  }
}

async function captureCodexOAuth(creds, ctl, oauth, options = {}) {
  const browser = await launchStealth(ctl);
  ctl.browser = browser;
  let context, page;
  try {
    context = await newIncognitoContext(browser);
    page = await context.newPage();
    scheduleHideChromeWindow(ctl);
    ctl.context = context; ctl.page = page;
    ctl.codeProvider = new CodeProvider(context, creds, ctl);

    ctl.log('OAuth 导出：用无痕浏览器登录账号（不改 2FA）…');
    await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);
    await driveLogin(page, creds, ctl);
    ctl.log('OAuth 导出：登录成功…');
    await savePlanInfo(page, creds.email, ctl);

    // 降智测试：登录成功后复用同一页面发一条测试消息（如 Ciallo），零额外登录成本。
    // 失败不影响导出主流程，只记录结果。
    let chatProbe = null;
    if (options.dumbTest && options.dumbTest.enabled) {
      try {
        ctl.log('降智测试：发送「' + String(options.dumbTest.prompt || 'Ciallo').slice(0, 40) + '」…');
        chatProbe = await chatProbeOnPage(page, options.dumbTest.prompt, options.dumbTest.model);
        chatProbe.email = creds.email;
        ctl.log(chatProbe.ok ? ('降智测试回复：' + String(chatProbe.text || '').slice(0, 160)) : ('降智测试失败：' + String(chatProbe.error || '').slice(0, 160)));
      } catch (e) { chatProbe = { ok: false, email: creds.email, error: String(e && e.message || e) }; ctl.log('降智测试异常：' + chatProbe.error); }
    }

    // 登录回传模式：退出其他会话（保留当前会话，否则 token 会失效），不改 2FA。
    // 加卡住探查：超时抛错 → 上层 attempt 循环自动重试；不碰 2FA 流程。
    if (options.logoutOthers) {
      const n = await withTimeout(logoutOtherSessions(page, ctl), 90000, '退出其他会话');
      ctl.log('已退出其他会话 ' + n + ' 个（保留当前会话，不改 2FA）');
    }

    ctl.log('OAuth 导出：打开 Codex 授权链接…');
    const oauthResult = await runCodexOAuthOnPage(page, ctl, oauth, creds);
    if (chatProbe) oauthResult.chatProbe = chatProbe;
    return oauthResult;
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    e.browser = browser; e.context = context; e.page = page || ctl.page;
    throw e;
  } finally {
    try { await browser.close(); } catch {}
  }
}

module.exports = { runPhase1, runCodexLink, runCodexStandalone, driveLogin, isChatGptLoggedIn, loggedInDiag, detectUiState, actOnUiState, waitForUiState, logoutOtherSessions, captureWebSession, captureCodexOAuth, runCodexOAuthOnPage, chatProbeWithToken, chatProbeOnPage, sendChatMessage, parsePhoneFromText, parseSmsCode, pickSmsChannel, normalizeSmsLinks, AccountGoneError, CredentialError };
