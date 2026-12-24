'use strict';

/**
 * Windows 账户锁定防护（重要！）
 *
 * 背景：Chrome 在一个全新 profile 上启动时，会调用
 *   LogonUser(user, ".", "", LOGON32_LOGON_INTERACTIVE, ...)
 * 来“试探 Windows 密码是不是空的”（CheckBlankPasswordWithPrefs）。
 * 空密码必然失败 —— Windows 会在安全日志里记一条 4625（登录类型 2，
 * 子状态 0xc000006a），并给该账户的失败计数 +1。连续 10 次 / 10 分钟
 * 就触发账户锁定（0xc0000234），连正确 PIN 都进不去。
 *
 * Playwright 的 chromium.launch() 每次都 mkdtemp 一个全新 profile
 * （%TEMP%\playwright_chromiumdev_profile-XXXXXX），所以每次启动都会重问一遍。
 *
 * 对策（两件事）：
 *  A. 在 Playwright 创建出临时 profile 之后、Chrome 启动之前，
 *     往它的 Local State 预置：
 *       password_manager.os_password_blank = false
 *       password_manager.os_password_last_changed = <当前 Chrome 时间>
 *     这样 Chrome 认为“这台电脑的密码已经检查过了”，直接跳过 LogonUser。
 *  B. 启动前读 Windows 的 BadPasswordAttempts（ADSI 属性，纯本地读取，
 *     不会产生任何登录事件）。只要不是 0，就拒绝启动 Chrome（刹车）。
 *     启动后再核对一次；如果计数仍然涨了，立刻关掉浏览器并报错。
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const CHROME_EPOCH_OFFSET_MS = 11644473600000; // 1601-01-01 → 1970-01-01 的毫秒差
const PROFILE_PREFIX_RE = /playwright_chrom\w*dev_profile-/;

let logger = null;
function log(msg) {
  if (logger) { try { logger(msg); } catch {} }
}

function chromeTimeNow() {
  // Chrome 用「1601 纪元起的微秒数」，并且 prefs JSON 里存成字符串
  return String((Date.now() + CHROME_EPOCH_OFFSET_MS) * 1000);
}

/** 给一个全新的 Chrome profile 目录写 Local State 预置（跳过空密码探测）。 */
function seedProfile(dir) {
  const file = path.join(dir, 'Local State');
  let data = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object') data = parsed;
  } catch {}

  data.password_manager = Object.assign({}, data.password_manager || {}, {
    os_password_blank: false,
    os_password_last_changed: chromeTimeNow(),
  });

  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
}

let patched = false;
let seededCount = 0;

/**
 * 打补丁：包一层 fs.promises.mkdtemp。
 * 必须在 require('playwright-core') 之前调用（Playwright 在启动时调用它建 profile）。
 */
function patchPlaywrightProfileSeeding() {
  if (patched) return;
  const orig = fs.promises.mkdtemp;
  fs.promises.mkdtemp = async function (prefix, ...rest) {
    const dir = await orig.call(this, prefix, ...rest);
    if (PROFILE_PREFIX_RE.test(String(prefix))) {
      try {
        seedProfile(dir);
        seededCount++;
        log('已为新建的 Chrome 临时配置写入防锁预置（跳过空密码探测）');
      } catch (e) {
        try { await fs.promises.rm(dir, { recursive: true, force: true }); } catch {}
        throw new Error('给 Chrome 临时配置预置防锁参数失败，已取消启动：' + e.message);
      }
    }
    return dir;
  };
  patched = true;
}

function runPowerShell(script, timeout = 20000) {
  return new Promise((resolve, reject) => {
    cp.execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(String(stderr || err.message || err).trim().slice(0, 300)));
        else resolve(String(stdout));
      }
    );
  });
}

/** 当前账户的 Windows 登录失败计数（ADSI 读属性，不会触发登录）。 */
async function getBadPasswordAttempts() {
  const out = await runPowerShell(
    "$u=[ADSI]('WinNT://./' + $env:USERNAME + ',user'); if($u){ [Console]::Out.Write([string]$u.BadPasswordAttempts.Value) }"
  );
  const n = Number.parseInt(out.trim(), 10);
  if (!Number.isFinite(n)) throw new Error('读不到 BadPasswordAttempts（输出：' + out.trim().slice(0, 120) + '）');
  return n;
}

/** 读本机的账户锁定策略（阈值）。读不到就用 10（Win11 默认）。 */
async function getLockoutThreshold() {
  try {
    const out = await runPowerShell('net accounts');
    const m = /(?:Lockout threshold|锁定阈值)\s*[:：]?\s*(\S+)/i.exec(out);
    if (m) {
      if (/never|从不|永不/i.test(m[1])) return Infinity;
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
  } catch {}
  return 10;
}

/**
 * 启动 Chrome 前的检查（刹车）。
 * 失败计数离锁定阈值还有余量时正常启动；接近阈值了才拦，抛出带 winGuard 标记的错误。
 */
async function assertSafeToLaunch() {
  let attempts;
  try {
    attempts = await getBadPasswordAttempts();
  } catch (e) {
    // 读不到失败计数（例如受限进程里 PowerShell 子进程被拦截）时降级放行：
    // 这个守卫只是刹车，不该让登录整体失败。记录一次提醒即可。
    if (typeof logger === 'function') logger('无法读取 Windows 登录失败计数，跳过锁定保护：' + String(e && e.message || e).slice(0, 80), 'warning');
    return { attempts: null, threshold: null, skipped: true };
  }
  const threshold = await getLockoutThreshold();
  // threshold === Infinity 表示本机「从不锁定」，那就不用拦。
  const left = threshold - attempts;
  if (Number.isFinite(threshold) && attempts > 0 && left <= 2) {
    const e = new Error(
      'Windows 登录失败计数当前是 ' + attempts + '（阈值 ' + threshold + '），剩余余量不足，这次不启动 Chrome。等计数清零后会自动重试。'
    );
    e.winGuard = true;
    e.attempts = attempts;
    e.threshold = threshold;
    e.waitMs = 10 * 60 * 1000;
    throw e;
  }
  return { attempts, threshold };
}

/** 启动后核对：如果计数涨了，说明防护失败了 → 立刻关浏览器并抛错。 */
async function assertCountUnchanged(before) {
  // 之前实测：4625 发生在 Chrome 启动后 0.5~0.7 秒。这里轮询 5 秒。
  const deadline = Date.now() + 5000;
  let after = before;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 700));
    try { after = await getBadPasswordAttempts(); } catch { return; /* 读不到就不影响 */ }
    if (after > before) {
      throw new Error(
        '防护失败：启动 Chrome 后 Windows 登录失败计数从 ' + before + ' 变成 ' + after +
        '。已立即关闭 Chrome，请停止重试并等计数清零。'
      );
    }
  }
  return after;
}

module.exports = {
  patchPlaywrightProfileSeeding,
  seedProfile,
  getBadPasswordAttempts,
  getLockoutThreshold,
  assertSafeToLaunch,
  assertCountUnchanged,
  setLogger: (fn) => { logger = fn; },
  getStats: () => ({ seededCount }),
};
