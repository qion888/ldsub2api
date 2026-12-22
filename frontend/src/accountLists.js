// 2026-12-21 · Two different scopes: the entire vault, or a single remote page.
export const ACCOUNT_PAGE_SIZES = [10, 20, 50, 100];
export const VAULT_FILTERS = {search: '', status: '', plan: '', record: '', sort: 'updated', expiry: '', transfer: '', login: ''};
export const PAGE_FILTERS = {type: '', group: '', focus: '', sort: ''};

export function pageForSize(page, oldSize, newSize) {
  return Math.floor((Math.max(1, page) - 1) * oldSize / newSize) + 1;
}

export function accountPageScope(page, pageSize, filters) {
  return JSON.stringify([page, pageSize, filters.search.trim(), filters.status, filters.platform]);
}

// The upstream contract has no type/group/usage filters. Do not transmit local filters or selection.
export async function readAccountPage(request, {page, pageSize, filters}, current) {
  const params = new URLSearchParams({page: String(page), page_size: String(pageSize),
    search: filters.search.trim(), status: filters.status, platform: filters.platform});
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await request(`/sub2api/accounts?${params}`);
    if (!current()) return null;
    if (result?.ok === false || !Array.isArray(result?.items) || !Number.isInteger(result.total) || result.total < 0 ||
      !Number.isInteger(result.pages) || result.pages < 1 || !Number.isInteger(result.page) || result.page < 1 || result.page_size !== pageSize) {
      throw new Error('账号分页数据不完整，请重新读取');
    }
    if (result.page <= result.pages) {
      return {...result, scope: accountPageScope(result.page, result.page_size, filters)};
    }
    // A deletion can shrink the last page. Retry that page once, not an unbounded loop.
    params.set('page', String(result.pages));
  }
  throw new Error('账号页数已变化，请重新读取');
}

const text = value => typeof value === 'string' ? value.trim() : '';
const timestamp = value => Number.isFinite(Date.parse(text(value))) ? value : '';
const collator = new Intl.Collator('zh-CN', {numeric: true, sensitivity: 'base'});

// A missing inventory flag is not evidence of an empty field. Older responses only
// supply the fields themselves; reduce to presence at the projection boundary.
function recorded(item, flag, field) {
  if (Object.hasOwn(item, flag)) return typeof item[flag] === 'boolean' ? item[flag] : null;
  if (!Object.hasOwn(item, field) || typeof item[field] !== 'string') return null;
  return /\S/.test(item[field]);
}

// This is a read-only review, not input for a task or a credentials form.
export function vaultReview(rows, selected) {
  return rows.filter(row => selected.has(row.email)).map(row => {
    const name = row.email.split('@')[0];
    const alias = /^[\w.+-]{5,}$/.test(name) ? `${name[0]}•••${name.slice(-3)}` : '••••';
    return {alias, label: row.label};
  });
}

// Project immediately. Never keep the engine response, credential material, or raw errors in React state.
export function vaultRecords(response) {
  if (!Array.isArray(response?.accounts) || response.ok === false) throw new Error('仓库响应格式无效');
  return response.accounts.map(item => {
    const email = text(item?.email);
    if (!email) throw new Error('仓库记录缺少邮箱');
    const importedAt = timestamp(item.sub2api?.importedAt || item.importedAt);
    const legacy = item.import_status ?? item.imported;
    const remoteId = Number(item.sub2api?.remoteAccountId);
    const linked = Number.isSafeInteger(remoteId) && remoteId > 0;
    // The engine stamps importedAt even on failure and may keep the previous remote ID.
    const failed = !!item.sub2api?.lastError || ['failed', '导入失败', 'error'].includes(legacy);
    const imported = (importedAt && (linked || item.sub2api?.status === 'active')) ||
      legacy === true || ['已导入', 'success', 'imported'].includes(legacy);
    const status = failed ? 'failed' : imported ? 'imported' : 'unconfirmed';
    const label = failed ? '导入失败' : imported ? '已导入' :
      legacy === false ? '未导入' : ['待导入', '仅归档', '未导入'].includes(legacy) ? legacy : '无回执';
    const key = recorded(item, 'hasSecret', 'secret');
    const link = key ? null : recorded(item, 'hasOtpAuth', 'otpauth');
    return {email, status, label, importedAt,
      passwordSaved: recorded(item, 'hasPassword', 'password'),
      factor: key ? 'key' : link ? 'link' : key === false && link === false ? 'none' : 'unknown',
      remoteId: linked ? remoteId : null,
      needsLogin: typeof item.needsLogin === 'boolean' ? item.needsLogin : null,
      plan: text(item.planType) || text(item.membership), planExpiresAt: timestamp(item.planExpiresAt),
      updatedAt: timestamp(item.updatedAt || item.updated_at), createdAt: timestamp(item.createdAt),
      changedAt: timestamp(item.twofaChangedAt), verifiedAt: timestamp(item.phoneVerifiedAt),
      exportedAt: timestamp(item.exportedAt), returnedAt: timestamp(item.quotaUsedAt)};
  });
}

function hasRecord(row, record) {
  switch (record) {
    case 'login': return row.needsLogin === true;
    case 'changed': return !!row.changedAt;
    case 'unchanged': return !row.changedAt;
    case 'verified': return !!row.verifiedAt;
    case 'unverified': return !row.verifiedAt;
    case 'exported': return !!(row.exportedAt || row.returnedAt);
    case 'unexported': return !(row.exportedAt || row.returnedAt);
    default: return true;
  }
}

function rank(a, b, direction = -1) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return (a - b) * direction;
}

export function vaultMatches(rows, filters, selectedOnly, now = Date.now()) {
  const search = filters.search.trim().toLowerCase();
  const counts = {'': 0, imported: 0, failed: 0, unconfirmed: 0};
  const matches = rows.filter(row => {
    if (selectedOnly && !selectedOnly.has(row.email)) return false;
    if (search && !row.email.toLowerCase().includes(search) && !(row.remoteId && `#${row.remoteId}`.includes(search))) return false;
    if ((filters.plan && row.plan !== filters.plan) || !hasRecord(row, filters.record) || !hasRecord(row, filters.transfer)) return false;
    if (filters.login === 'required' && row.needsLogin !== true) return false;
    if (filters.login === 'unknown' && row.needsLogin !== null) return false;
    if (filters.expiry) {
      const remaining = Date.parse(row.planExpiresAt) - now;
      const bucket = !Number.isFinite(remaining) ? 'unknown' : remaining <= 0 ? 'expired' : remaining <= 7 * 86400000 ? 'soon' : 'later';
      if (filters.expiry !== bucket) return false;
    }
    counts['']++;
    counts[row.status]++;
    return !filters.status || row.status === filters.status;
  });
  if (filters.sort === 'email') matches.sort((a,b) => collator.compare(a.email, b.email));
  else {
    const field = filters.sort === 'expiry' ? 'planExpiresAt' : 'updatedAt';
    const direction = filters.sort === 'updated' ? -1 : 1;
    const time = row => row[field] ? Date.parse(row[field]) : null;
    matches.sort((a, b) => rank(time(a), time(b), direction));
  }
  return {matches, counts};
}

export function groupChoices(account) {
  const groups = new Map();
  if (Array.isArray(account.group_ids)) {
    for (const id of account.group_ids) if (id != null && id !== '') groups.set(String(id), `分组 #${id}`);
  }
  if (Array.isArray(account.groups)) {
    for (const group of account.groups) {
      if (!group) continue;
      const value = String(group.id ?? group.name ?? '');
      if (value) groups.set(value, text(group.name) || `分组 #${value}`);
    }
  }
  return groups;
}

export function meterValues(used, limit, utilization) {
  const valid = value => (typeof value === 'number' || text(value) !== '') && Number.isFinite(Number(value)) && Number(value) >= 0;
  const ratio = valid(used) && valid(limit) && Number(limit) > 0 ? Number(used) / Number(limit) * 100 : null;
  const raw = valid(utilization) ? Number(utilization) : ratio;
  const percent = Number.isFinite(raw) ? raw : null;
  const tone = percent == null ? 'neutral' : percent >= 100 ? 'danger' : percent >= 80 ? 'warning' : 'success';
  return {percent, tone, text: percent == null ? '—' : `${percent.toFixed(1)}%`};
}

export function usageWindow(window) {
  return meterValues(window?.used_requests ?? window?.used, window?.limit_requests ?? window?.limit,
    window?.utilization ?? window?.used_percent);
}

// A partial sample cannot borrow a denominator (or an old percentage) from the snapshot.
export function accountWindow(sample, snapshot) {
  const fresh = usageWindow(sample);
  if (fresh.percent !== null) return {window: sample, reading: fresh, fallback: false};
  const previous = usageWindow(snapshot);
  if (previous.percent !== null) return {window: snapshot, reading: previous, fallback: true};
  return {window: sample ?? snapshot ?? {}, reading: fresh, fallback: false};
}

export function accountReadings(state, five, week, error) {
  const present = [five, week].filter(Number.isFinite);
  const peak = present.length ? Math.max(...present) : null;
  const high = peak !== null && peak >= 80;
  const missing = present.length < 2;
  const attention = !!error || high || ['warning', 'danger'].includes(state.tone);
  return {peak, high, missing, attention};
}

export function pageMatches(entries, {type, group, focus, sort}, selectedOnly) {
  const matches = entries.filter(row => (!type || row.account.type === type) &&
    (!group || row.groups.has(group)) && (!focus || row[focus]) &&
    (!selectedOnly || selectedOnly.has(row.account.id)));
  if (sort === 'peak') matches.sort((a,b) => rank(a.peak, b.peak));
  if (sort === 'name') matches.sort((a,b) => collator.compare(a.account.name || '', b.account.name || ''));
  if (sort === 'updated') {
    const time = ({account}) => timestamp(account.updated_at) ? Date.parse(account.updated_at) : null;
    matches.sort((a,b) => rank(time(a), time(b)));
  }
  return matches;
}

// Merge or remove only visible keys. Other pages in the vault remain selected.
export function toggleKeys(selected, keys) {
  const next = new Set(selected);
  const remove = keys.every(key => selected.has(key));
  for (const key of keys) remove ? next.delete(key) : next.add(key);
  return next;
}
