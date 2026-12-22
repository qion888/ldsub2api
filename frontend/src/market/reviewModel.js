// 5214 · 2026-12-22 · Read-only review model for already loaded observations.
// Counts here describe the returned range only. No raw response, capacity, or
// deletion estimate is inferred from a price/stock/status point.
import {observedTime} from '../workspaceSignal.js';
import {toMicroTrendPrice} from '../microTrend.js';

import {calendar as dayKey, dayStart} from './observations.js';
export const reviewWindows = [7, 30, 90, 180];

const countable = point => point && !point.error && (!point.status || point.status === 'success');
const priceOf = point => countable(point) && ['number','string'].includes(typeof point.price)
  ? toMicroTrendPrice(point.price) : null;
const readingTime = point => observedTime(point?.fetched_at);
const startOfWindow = (end, days) => end === null ? null : dayStart(dayKey(end) - days + 1);

export const formatCount = value => Number(value || 0).toLocaleString('zh-CN');

export function formatReadingTime(value) {
  const time = typeof value === 'number' ? value : observedTime(value);
  if (time === null || time === undefined) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(time));
}

export function formatDay(value) {
  const time = typeof value === 'number' ? value : observedTime(value);
  if (time === null || time === undefined) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
  }).format(new Date(time));
}

export function reviewRange(points, days = 30) {
  const source = Array.isArray(points) ? points : [];
  const readings = source.filter(Boolean);
  const times = readings.map(readingTime).filter(time => time !== null);
  const rangeStart = times.length ? Math.min(...times) : null;
  const rangeEnd = times.length ? Math.max(...times) : null;
  const cutoff = startOfWindow(rangeEnd, days);
  const inWindow = cutoff === null ? 0 : times.filter(time => time >= cutoff).length;
  const outsideWindow = cutoff === null ? 0 : times.filter(time => time < cutoff).length;
  const daysCovered = new Set(times.map(dayKey)).size;
  const retainedDays = new Set(times.filter(time => cutoff === null || time >= cutoff).map(dayKey)).size;
  const errors = readings.filter(point => !countable(point)).length;
  const quoted = readings.filter(point => priceOf(point) !== null && readingTime(point) !== null).length;
  return {
    records: readings.length, slots: source.length, missing: source.length - readings.length,
    invalidTime: readings.length - times.length, errors, quoted, rangeStart, rangeEnd, cutoff,
    inWindow, outsideWindow, daysCovered, retainedDays,
  };
}

export function batchRange(items, rows, days = 30, listedOnly = false) {
  const itemList = Array.isArray(items) ? items : [];
  const itemIds = new Set(itemList.map(item => item?.id).filter(id => id != null).map(String));
  const source = Array.isArray(rows) ? rows : [];
  const selected = new Map();
  for (const row of source) {
    if (row?.id != null && itemIds.has(String(row.id))) selected.set(String(row.id),row);
  }
  const total = itemIds.size;
  const result = {
    total, observed: 0, records: 0, slots: 0, missing: 0, errors: 0, quoted: 0,
    rangeStart: null, rangeEnd: null, cutoff: null, inWindow: 0, outsideWindow: 0,
    daysCovered: 0, retainedDays: 0, inScope: 0,
  };
  const dayKeys = new Set(), retainedDayKeys = new Set();
  for (const row of selected.values()) {
    // The six leading samples only warm up the moving average, and nulls
    // stand for empty dates rather than missing capture logs.
    const points = (row.points ?? []).slice(row.daily ? -row.daily.length : 0)
      .filter(p => p && (p.watch_id == null || String(p.watch_id) === String(row.id)));
    const range = reviewRange(points, days);
    if (range.records) result.observed++;
    if (points.some(p => readingTime(p) !== null && readingTime(p) >= range.cutoff &&
      (!listedOnly || p.sale_status === 'on_sale'))) result.inScope++;
    for (const key of ['records', 'slots', 'missing', 'errors', 'quoted', 'inWindow', 'outsideWindow']) result[key] += range[key];
    if (range.rangeStart !== null) result.rangeStart = result.rangeStart === null ? range.rangeStart : Math.min(result.rangeStart, range.rangeStart);
    if (range.rangeEnd !== null) result.rangeEnd = result.rangeEnd === null ? range.rangeEnd : Math.max(result.rangeEnd, range.rangeEnd);
    for (const point of points) {
      const time = readingTime(point);
      if (time !== null) {
        dayKeys.add(dayKey(time));
        if (time >= range.cutoff && (!listedOnly || point.sale_status === 'on_sale')) {
          retainedDayKeys.add(`${row.id}:${dayKey(time)}`);
        }
      }
    }
  }
  result.daysCovered = dayKeys.size;
  result.retainedDays = retainedDayKeys.size;
  result.cutoff = startOfWindow(result.rangeEnd, days);
  return result;
}

// Points may arrive in either order. Invalid readings break the line; they are
// not bridged or converted into a guessed price.
export function historyProfile(points, {cutoff = null, daily = false} = {}) {
  const source = Array.isArray(points) ? points : [];
  // An unreadable timestamp is a break, not permission to join its neighbours.
  let group = 0;
  const sorted = [];
  for (const point of source) {
    const time = readingTime(point);
    if (time === null) { group++; continue; }
    if (cutoff !== null && time < cutoff) continue;
    sorted.push({time, group, id: Number(point.id) || 0, price: priceOf(point)});
  }
  sorted.sort((a,b) => a.time - b.time || a.id - b.id);
  const entries = [];
  for (const entry of sorted) {
    const last = entries.at(-1);
    if (last && (last.time === entry.time || (daily && dayKey(last.time) === dayKey(entry.time)))) {
      if (last.price === null || last.breakBefore || last.group !== entry.group) entry.breakBefore = true;
      entries.pop();
    }
    entries.push(entry);
  }
  const separated = (a,b) => !a || !b || a.price === null || b.price === null || b.breakBefore ||
    a.group !== b.group || dayKey(b.time) - dayKey(a.time) > 1;
  const valid = entries.filter(entry => entry.price !== null);
  const low = valid.reduce((value, entry) => Math.min(value, entry.price), Infinity);
  const high = valid.reduce((value, entry) => Math.max(value, entry.price), -Infinity);
  const first = entries[0]?.time ?? null;
  const last = entries.at(-1)?.time ?? null;
  const markers = [];
  let path = '', changes = 0, comparisons = 0, previous = null;
  for (const [index, entry] of entries.entries()) {
    if (entry.price === null) { previous = null; continue; }
    const x = first === last ? '228.00' : (4 + 448 * (entry.time - first) / (last - first)).toFixed(2);
    const y = high === low ? '31.00' : (54 - 45 * (entry.price - low) / (high - low)).toFixed(2);
    const next = entries[index + 1];
    if (separated(previous, entry)) previous = null;
    if (previous) comparisons++;
    const changed = previous !== null && entry.price !== previous.price;
    if (previous === null) path += `M${x} ${y}`;
    else if (changed) { path += `H${x}V${y}`; changes++; }
    else if (separated(entry, next)) path += `H${x}`;
    if (changed || separated(entry, next)) markers.push([x, y]);
    previous = entry;
  }
  const readings = source.filter(Boolean);
  return {
    path, markers, first, last, changes, comparisons, quoted: valid.length,
    latest: valid.at(-1)?.price, previous: valid.at(-2)?.price,
    errors: readings.filter(point => !countable(point)).length,
    count: readings.length, slots: source.length, missing: source.length - readings.length,
    invalidTime: readings.filter(point => readingTime(point) === null).length,
  };
}
