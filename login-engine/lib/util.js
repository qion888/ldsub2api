'use strict';

/** 小工具集合：延时、随机数、轮询等待。 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

/**
 * 反复执行 fn，直到返回真值或超时。
 * fn 抛错会被吞掉，继续重试。
 */
async function waitUntil(fn, timeout = 30000, interval = 500, label = '') {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(interval);
  }
  const suffix = label ? `（${label}）` : '';
  const detail = lastError ? `；最后一次错误：${lastError.message}` : '';
  throw new Error(`等待超时${suffix}${detail}`);
}

/** 在多个 locator 里找到第一个可见的元素。 */
async function firstVisible(locator) {
  try {
    const count = await locator.count();
    for (let i = 0; i < count; i++) {
      const item = locator.nth(i);
      if (await item.isVisible().catch(() => false)) return item;
    }
  } catch {}
  return null;
}

/** 截断文本，避免日志太长。 */
function brief(text, max = 300) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

/** 生成短的唯一 id。 */
function newId(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** 北京时间字符串。 */
function nowCN() {
  return new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

module.exports = { sleep, rand, waitUntil, firstVisible, brief, newId, nowCN };
