// D20 · 潮标信号台 / 2026-12-20. Read-only projections; never infer samples from totals.

export function observedTime(value) {
  if (!(value instanceof Date) && !['number', 'string'].includes(typeof value)) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

// One column per real, listed product, newest at the right. A failed refresh is not a new stock sample.
export function monitorSnapshot(items, shops) {
  let stamp = null;
  const samples = [];
  const note = value => {
    const time = observedTime(value);
    if (time != null && (stamp == null || time > stamp)) stamp = time;
    return time;
  };
  for (const shop of shops) note(shop.last_attempt?.fetched_at);
  for (const item of items) {
    note(item.last_attempt?.fetched_at);
    const time = note(item.latest?.fetched_at);
    if (time == null || item.id == null || item.latest.sale_status !== 'on_sale' || item.last_attempt?.status === 'error') continue;
    // The catalog treats negative stock as sold out. A measured bar must reject it instead.
    const raw = item.latest.stock;
    if (!['number','string'].includes(typeof raw) || !String(raw).trim()) continue;
    const stock = Number(raw);
    if (!Number.isFinite(stock) || stock < 0) continue;
    samples.push({id:item.id, name:item.latest.title || item.name || `商品 #${item.id}`, time, stock});
  }
  samples.sort((a,b) => a.time - b.time);
  return {stamp, samples:samples.slice(-36)};
}

// Missing, contradictory or zero denominators are not a 0% result.
export function signalRatio(value, total) {
  return Number.isFinite(total) && total > 0 && Number.isFinite(value) && value >= 0 && value <= total
    ? 100 * value / total : null;
}

export function priceReading(value) {
  if (!['number', 'string'].includes(typeof value) || !String(value).trim()) return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? `¥${price.toFixed(2).replace(/\.00$/, '')}` : null;
}

// Match the identifiers used by the selector without touching persisted group membership.
export function groupReading(options, selected) {
  const keys = list => new Set(list.filter(id => id != null && String(id).trim()).map(String));
  const wanted = keys(Array.isArray(selected) ? selected : []);
  if (!options?.loaded || !Array.isArray(options.groups)) return {count:wanted.size,total:null,stale:0};
  const available = keys(options.groups.map(group => group?.id));
  const count = [...wanted].filter(id => available.has(id)).length;
  return {count,total:available.size,stale:wanted.size-count};
}
