'use strict';

const { check, fields, text } = require('./migrationChecks');

const KEYS = new Set(['Enter', 'Tab', 'Space', 'Escape', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const NAV = new Map([['back', 'goBack'], ['forward', 'goForward'], ['reload', 'reload']]);

// Shared Playwright primitives. Page selection and validation are the caller's
// responsibility; a migration request must never resolve a legacy slot.
async function input(page, kind, data, guard = () => {}) {
  switch (kind) {
    case 'click': return page.mouse.click(data.x, data.y, { clickCount: data.clickCount === 2 ? 2 : 1 });
    case 'wheel':
      if (Number.isFinite(data.x) && Number.isFinite(data.y)) await page.mouse.move(data.x, data.y);
      guard();
      if (data.deltaX || data.deltaY) await page.mouse.wheel(data.deltaX || 0, data.deltaY || 0);
      return;
    case 'type': return page.keyboard.insertText(data.text);
    case 'key': return page.keyboard.press(data.key);
    default: check(false);
  }
}

async function navigate(page, action) {
  check(NAV.has(action));
  await page[NAV.get(action)]({ waitUntil: 'domcontentloaded', timeout: action === 'reload' ? 20000 : 15000 });
}

function validateInput(b) {
  const base = ['taskId', 'kind'];
  if (b.kind === 'click') fields(b, [...base, 'x', 'y']);
  else if (b.kind === 'wheel') {
    fields(b, base, ['x', 'y', 'deltaX', 'deltaY']);
    check(('x' in b) === ('y' in b) && ('deltaX' in b || 'deltaY' in b));
    for (const key of ['deltaX', 'deltaY']) {
      if (key in b) check(Number.isFinite(b[key]) && Math.abs(b[key]) <= 16384);
    }
  } else if (b.kind === 'type') {
    fields(b, [...base, 'text']);
    text(b.text, 4096, true);
  } else if (b.kind === 'key') {
    fields(b, [...base, 'key']);
    check(KEYS.has(b.key));
  } else check(false);
  if ('x' in b) check(Number.isFinite(b.x) && Number.isFinite(b.y) && b.x >= 0 && b.y >= 0);
}

function urlOf(page) {
  try { return new URL(page.url()).origin; } catch { return ''; }
}

function origin(page) {
  const u = new URL(page.url());
  check(!u.username && !u.password && ['https://auth.openai.com', 'https://chatgpt.com'].includes(u.origin) &&
    !/^\/(?:api|backend-api|settings|auth\/callback)(?:\/|$)/i.test(u.pathname), 409, '当前页面不可操作');
  return u.origin;
}

async function browserRequest(route, b, currentPage) {
  if (route === 'browser/input') validateInput(b);
  if (route === 'browser/nav') {
    fields(b, ['taskId', 'action']);
    check(NAV.has(b.action));
  }
  const page = currentPage();
  // 只读截图不要求页面落在 OpenAI 域名（about:blank / 加载中也要能看到画面）；
  // 输入转发与导航仍受 origin 白名单保护，避免被诱导操作外部页面。
  const interactive = route !== 'frame';
  function guard() {
    check(page && currentPage() === page && !page.isClosed(), 409, '任务浏览器不可用');
    return interactive ? origin(page) : urlOf(page);
  }
  const url = guard();
  if (route === 'frame' || 'x' in b) {
    // The engine uses a native window (viewport:null). Only this fixed size
    // probe is allowed; there is no caller-supplied expression or selector.
    const { width, height } = page.viewportSize() || await page.evaluate(() => ({
      width: window.innerWidth, height: window.innerHeight,
    }));
    guard();
    check([width, height].every(n => Number.isInteger(n) && n > 0 && n <= 16384), 409, '视口不可用');
    if (route === 'frame') {
      const image = await page.screenshot({ type: 'jpeg', scale: 'css', quality: 72, timeout: 6500,
        mask: [page.locator('input, textarea, [contenteditable=true], canvas, img[alt*="QR"]')] });
      check(guard() === url && Buffer.isBuffer(image) && image.length > 0, 409, '页面已变化');
      check(image.length < 3 * 1024 * 1024 - 512, 413, '画面过大');
      return { ok: true, image: image.toString('base64'), mime: 'image/jpeg', width, height, url };
    }
    check(b.x < width && b.y < height);
  }
  if (route === 'browser/input') await input(page, b.kind, b, guard);
  else await navigate(page, b.action);
  return { ok: true, url: guard() };
}

module.exports = { browserRequest, input, navigate };
