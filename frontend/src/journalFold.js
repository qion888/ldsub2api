import {observedTime} from './workspaceSignal.js';

function reading(value) {
  if (typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) value = Number(value);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function capture(point) {
  if (point.status !== 'success' || point.error || point.price_changed) return null;
  if (point.sale_status !== 'on_sale' && point.sale_status !== 'off_sale') return null;
  const price = reading(point.price);
  const stock = reading(point.stock);
  const time = observedTime(point.fetched_at);
  if (price === null || !Number.isSafeInteger(stock) || time === null) return null;
  return {price, stock, time, sale: point.sale_status, watch: point.watch_id};
}

// One unfiltered page, newest first. Keep the *oldest* row of each run: it
// owns the transition and delta already computed from the unabridged page.
export function foldJournalPage(entries, filtered) {
  if (filtered || entries.length < 2) return entries;
  const result = [];
  let newer = null;
  for (const entry of entries) {
    const current = capture(entry.point);
    if (newer && current && newer.time > current.time && newer.watch === current.watch
      && newer.price === current.price && newer.stock === current.stock && newer.sale === current.sale) {
      const head = result.pop();
      result.push({...entry, through: head.through ?? head.point.fetched_at, repeats: (head.repeats ?? 1) + 1});
    } else result.push(entry);
    newer = current;
  }
  return result;
}
