'use strict';

/**
 * 隐身浏览器封装。
 *
 * 目标：不给网站看到"我是自动化"的痕迹，尽量像正常 Chrome 用户。
 * - 使用系统安装的真 Chrome（channel: 'chrome'），不是 Playwright 自带 Chromium。
 * - 用普通 browse 方式（不走 CDP 的自动化默认参数）：去掉 --enable-automation。
 * - 每次任务都 newContext（内存态，绝不落盘）→ 相当于无痕窗口，关掉即清空。
 * - viewport 设为 null：窗口大小跟着真实窗口走，不做固定视口。
 * - addInitScript 抹掉 navigator.webdriver 等痕迹。
 * - 不启用下载、不保留 cookie。
 */

// 必须在 require('playwright-core') 之前打补丁：
// 让 Playwright 新建的每个临时 profile 预先写上「Windows 密码已检查过」的标记，
// 否则 Chrome 会拿空密码调一次 LogonUser，被 Windows 记成一次登录失败。
const guard = require('./windows-guard');
guard.patchPlaywrightProfileSeeding();

const { chromium } = require('playwright-core');
const { sleep, rand } = require('./util');
const { execFile, spawn } = require('child_process');
const path = require('path');

const STEALTH_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-crash-restore-bubble',
  '--disable-features=ChromeWhatsNewUI,Translate',
  '--disable-popup-blocking',
];

// ---- Chrome 窗口隐藏守护 ----
// 窗口坐标不能说明窗口属于谁。常驻和单次调用都传入当前 Node 的进程 ID，
// 让守护脚本跳过其他程序的窗口，包括 Windows 移到屏幕外的最小化窗口。
const WATCHER = { proc: null, ready: false, pendingLog: null, hiddenCount: 0 };

function startChromeWindowWatcher() {
  if (process.env.CHROME_SHOW_WINDOW === '1') return;
  if (process.platform !== 'win32') return;
  if (WATCHER.proc) return;
  try {
    const proc = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'hide-chrome-window.ps1'),
      '-ParentPid', String(process.pid),
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    WATCHER.proc = proc;
    proc.stdout.setEncoding('utf8');
    let buf = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        if (line === 'READY') {
          WATCHER.ready = true;
          if (WATCHER.pendingLog) { try { WATCHER.pendingLog('Chrome 窗口隐藏守护已就绪'); } catch {} WATCHER.pendingLog = null; }
        } else if (line.startsWith('HIDDEN')) {
          WATCHER.hiddenCount++;
        }
      }
    });
    proc.on('exit', () => { WATCHER.proc = null; WATCHER.ready = false; });
    proc.on('error', () => { WATCHER.proc = null; WATCHER.ready = false; });
  } catch {}
}

function stopChromeWindowWatcher() {
  try { if (WATCHER.proc) WATCHER.proc.kill(); } catch {}
  WATCHER.proc = null; WATCHER.ready = false;
}

/** 兼容旧调用：守护已在常驻运行（server.js 启动时就拉起），这里只在需要时补拉一次。 */
function scheduleHideChromeWindow(ctl) {
  if (process.env.CHROME_SHOW_WINDOW === '1') return;
  if (!WATCHER.proc) startChromeWindowWatcher();
  if (!WATCHER.ready && ctl && typeof ctl.log === 'function') WATCHER.pendingLog = (m) => ctl.log(m);
}

/** 立刻扫一次（给刚启动 / 守护重启时用；返回隐藏的窗口数）。 */
function hideOffscreenChromeWindows() {
  return new Promise((resolve) => {
    execFile('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'hide-chrome-window.ps1'),
      '-ParentPid', String(process.pid), '-Once',
    ], { timeout: 10000, windowsHide: true }, (err, stdout) => {
      const m = String(stdout || '').match(/HIDDEN\s+(\d+)/);
      resolve(m ? parseInt(m[1], 10) : 0);
    });
  });
}

async function launchStealth(ctl) {
  // ① 启动前刹车：Windows 登录失败计数接近锁定阈值才拦（留 2 次余量）
  let before = null;
  try {
    const chk = await guard.assertSafeToLaunch();
    before = chk.attempts;
    if (chk.skipped) {
      if (ctl) ctl.log('Windows 登录失败计数读不到，跳过锁定保护，继续启动 Chrome');
    } else if (ctl) {
      ctl.log('Windows 登录失败计数：' + before + '（阈值 ' + chk.threshold + '）→ ' +
        (before > 0 ? '仍有余量，继续启动 Chrome（启动后会再核对计数没涨）' : '可以启动 Chrome'));
    }
  } catch (e) {
    throw e;   // 保留 winGuard / waitMs 等标记，给队列暂停用
  }

  // Cloudflare/OpenAI 会拦真正的 headless Chrome，所以仍用有头模式运行；
  // 默认把窗口移到屏幕外（不占桌面、不弹窗打扰），画面只通过页面里的「浏览器小窗」显示。
  // 如需看到独立 Chrome 窗口做调试，可设环境变量 CHROME_SHOW_WINDOW=1 再启动。
  const args = STEALTH_ARGS.slice();
  // 可选：显式给 Chrome 指定代理（沙箱/无 TUN 环境下访问 ChatGPT 用；本机双击 start.bat 时无需此参数，走系统 TUN）
  if (ctl && ctl.proxy) {
    const p = String(ctl.proxy).trim();
    if (p) { args.push('--proxy-server=' + p); args.push('--proxy-bypass-list=<-loopback>'); }
  }
  if (process.env.CHROME_SHOW_WINDOW !== '1') {
    args.push('--window-position=-32000,-32000', '--window-size=1280,900');
  }
  const browser = await chromium.launch({
    channel: 'chrome',           // 系统里的正牌 Chrome
    headless: false,
    ignoreDefaultArgs: ['--enable-automation'],
    args,
  });

  // ② 启动后核对：计数涨了 = 防护没生效 → 立刻关掉
  try {
    const after = await guard.assertCountUnchanged(before);
    if (ctl) ctl.log(before == null
      ? '启动前计数读不到，跳过启动后计数核对'
      : '启动 Chrome 后登录失败计数：' + after + '（没涨 ✅）');
  } catch (e) {
    await browser.close().catch(() => {});
    throw new Error(e.message);
  }

  return browser;
}

async function newIncognitoContext(browser) {
  const context = await browser.newContext({
    viewport: null,              // 用真实窗口大小
    screen: { width: 1920, height: 1080 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    colorScheme: 'light',
    acceptDownloads: false,
    extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
  });

  await context.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    } catch {}
    try {
      // Chrome 正常页面都有 window.chrome
      if (!window.chrome) window.chrome = { runtime: {} };
    } catch {}
    try {
      const orig = navigator.permissions && navigator.permissions.query;
      if (orig) {
        navigator.permissions.query = (parameters) =>
          parameters && parameters.name === 'notifications'
            ? Promise.resolve({ state: Notification.permission })
            : orig.call(navigator.permissions, parameters);
      }
    } catch {}
  });

  return context;
}

/** 像人一样点击：滚到可见 → 悬停 → 小停顿 → 点（带按下/抬起间隔）。 */
async function humanClick(locator) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await locator.hover().catch(() => {});
  await sleep(rand(120, 420));
  await locator.click({ delay: rand(20, 70) });
  await sleep(rand(250, 700));
}

/** 像人一样逐字输入。 */
async function humanType(locator, text) {
  await locator.click();
  await sleep(rand(100, 300));
  await locator.press('Control+A').catch(() => {});
  await locator.pressSequentially(String(text), { delay: rand(55, 135) });
  await sleep(rand(200, 500));
}

/** 只等一个 locator 可见（带默认处理）。 */
async function visibleOrNull(locator, timeout = 0) {
  try {
    if (timeout > 0) {
      await locator.first().waitFor({ state: 'visible', timeout });
      return await locator.first();
    }
    const first = locator.first();
    if (await first.isVisible().catch(() => false)) return first;
  } catch {}
  return null;
}

async function pageText(page) {
  try {
    return await page.locator('body').innerText({ timeout: 5000 });
  } catch {
    return '';
  }
}

module.exports = {
  launchStealth,
  newIncognitoContext,
  humanClick,
  humanType,
  visibleOrNull,
  pageText,
  scheduleHideChromeWindow,
  startChromeWindowWatcher,
  stopChromeWindowWatcher,
  hideOffscreenChromeWindows,
};
