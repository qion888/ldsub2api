// Shared product display and availability rules for the overview, drawers and monitor.
export function money(value) {
  if (value == null || String(value).trim() === '') return '--';
  const number = Number(value);
  return Number.isFinite(number) ? `¥${number.toFixed(2)}` : '--';
}

export function compactTime(value) {
  if (!value) return '尚未抓取';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function intervalLabel(value) {
  const seconds = Number(value || 0);
  const normalizedSeconds = Number.isFinite(seconds) ? seconds : 60;
  return `${Math.max(1, Math.ceil(normalizedSeconds / 60))}分钟`;
}

function itemSpecValue(item, matcher) {
  const specs = item?.latest?.specs;
  if (!specs || typeof specs !== 'object') return '';
  const key = Object.keys(specs).find(value => matcher.test(value));
  return key ? String(specs[key] ?? '') : '';
}

export function itemCategory(item) {
  return itemSpecValue(item, /分类|category/i) || '未分类';
}

export function itemShopName(item) {
  return item?.shops?.[0]?.name || item?.shops?.[0]?.token || itemSpecValue(item, /店铺|seller|shop/i) || '独立商品';
}

export function itemPrice(item) {
  const raw = item?.latest?.price;
  if (raw == null || String(raw).trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export const UNLISTED_ERROR_MARKERS = ['商品未上架', '商品不存在', '已下架', '已不在店铺列表'];

export function itemIsUnlisted(item) {
  if (item?.latest?.sale_status === 'off_sale') return true;
  const error = String(item?.last_attempt?.error || '');
  return item?.last_attempt?.status === 'error' && UNLISTED_ERROR_MARKERS.some(marker => error.includes(marker));
}

export function itemStock(item) {
  if (itemIsUnlisted(item)) return {key: 'off', label: '未上架', value: null};
  const raw = item?.latest?.stock;
  if (raw === null || raw === undefined || raw === '') return {key: 'unknown', label: '库存未知', value: null};
  const value = Number(raw);
  if (!Number.isFinite(value)) return {key: 'unknown', label: item?.latest?.stock_label || '库存未知', value: null};
  return value > 0 ? {key: 'in', label: '有货', value} : {key: 'out', label: '缺货', value: 0};
}

export function itemPurchasable(item) {
  const stock = itemStock(item);
  return !itemIsUnlisted(item) && item?.latest?.sale_status === 'on_sale' && stock.key !== 'out';
}

export function itemStockLabel(item) {
  const stock = itemStock(item);
  return `${stock.label}${stock.value !== null ? ` · ${stock.value}` : ''}`;
}

export const DEFAULT_FILTERS = Object.freeze({
  query: '', shop: 'all', category: 'all', price: 'all', stock: 'all', sort: 'stable',
});

// Source totals and category floors are catalog-wide, even on a filtered page.
export function buildCatalog(items, shops) {
  const categories = new Map();
  const sources = new Map(shops.map(shop => [String(shop.id), {
    value: String(shop.id), label: shop.name || shop.token, count: 0, available: 0,
  }]));
  const standalone = {value: 'standalone', label: '独立监控', count: 0, available: 0};
  let lastAttempt = 0;
  const rows = items.map(item => {
    const category = itemCategory(item);
    const price = itemPrice(item);
    const stock = itemStock(item);
    const shopName = itemShopName(item);
    const title = item.latest?.title || item.name || '';
    const group = categories.get(category) ?? {value: category, label: category, count: 0, floor: null};
    group.count++;
    if (stock.key !== 'off' && price !== null && (group.floor === null || price < group.floor)) group.floor = price;
    categories.set(category, group);

    const shopIds = item.shops?.length ? [...new Set(item.shops.map(shop => String(shop.id)))] : ['standalone'];
    for (const id of shopIds) {
      const source = id === 'standalone' ? standalone : sources.get(id);
      if (!source) continue;
      source.count++;
      if (stock.key === 'in') source.available++;
    }
    const time = new Date(item.last_attempt?.fetched_at || 0).getTime() || 0;
    lastAttempt = Math.max(lastAttempt, time);
    const search = [title, item.name, item.url, shopName, category].filter(Boolean).join(' ').toLowerCase();
    return {item, title, category, price, stock, shopName, shopIds, search, updated: time || new Date(item.last_run || 0).getTime() || 0};
  });
  if (standalone.count) sources.set('standalone', standalone);
  const groups = [...categories.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
  const ranking = [...groups].sort((a, b) => b.count - a.count).slice(0, 5);
  return {rows, categories, groups, ranking, sources: [...sources.values()], lastAttempt};
}

export function filterCatalog(catalog, filters, stableOrder) {
  const {shop, category, price, stock, sort} = filters;
  const needle = filters.query.trim().toLowerCase();
  const counts = {all: 0, in: 0, out: 0, unknown: 0, off: 0};
  let quoted = 0, lowest = null;
  const rows = catalog.rows.filter(row => {
    if (needle && !row.search.includes(needle)) return false;
    if (shop !== 'all' && !row.shopIds.includes(shop)) return false;
    if (category !== 'all' && row.category !== category) return false;
    if (price === 'quoted' && row.price === null) return false;
    if (price === 'unquoted' && row.price !== null) return false;
    // Stock tabs show the number that clicking each tab would return.
    counts.all++;
    counts[row.stock.key]++;
    if (stock !== 'all' && row.stock.key !== stock) return false;
    if (row.price !== null) {
      quoted++;
      if (row.stock.key !== 'off' && (lowest === null || row.price < lowest)) lowest = row.price;
    }
    return true;
  });
  rows.sort((a, b) => {
    if (sort === 'name') return a.title.localeCompare(b.title, 'zh-CN');
    if (sort === 'updated') return b.updated - a.updated;
    if (sort === 'price-asc' || sort === 'price-desc') {
      if (a.price === null || b.price === null) return Number(a.price === null) - Number(b.price === null);
      return sort === 'price-asc' ? a.price - b.price : b.price - a.price;
    }
    return (stableOrder.get(a.item.id) ?? Number.MAX_SAFE_INTEGER) - (stableOrder.get(b.item.id) ?? Number.MAX_SAFE_INTEGER);
  });
  return {rows, counts, quoted, lowest};
}
