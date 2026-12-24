import {AtlasMore} from './AtlasActions.jsx';
import {AtlasPagination, AtlasSegments} from './AtlasCatalogControls.jsx';
import {AtlasCheckbox, AtlasSelect} from './AtlasChoice.jsx';
import {AccountHeader, AccountInspector, AccountSelection, useAccountSelection} from './AccountListTools.jsx';
import {ACCOUNT_PAGE_SIZES, PAGE_FILTERS, accountPageScope, accountReadings, accountWindow, groupChoices, meterValues, pageForSize, pageMatches, usageWindow} from './accountLists.js';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Activity, AlertCircle, ArrowDown, ArrowDownUp, ArrowUp, ArrowUpRight, Check, ChevronDown,
  Clipboard, Clock3, Database, Download, FileUp, Gauge, History, KeyRound, Layers3, ListFilter,
  RefreshCw, Save, Search, Send, Settings2, ShieldCheck, TimerReset, Trash2, TriangleAlert, Upload,
} from './AtlasGlyphs.jsx';
import {AtlasConfirm, AtlasProvider, AtlasSwitch} from './atlas.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import {groupReading} from './workspaceSignal.js';
import {CARD_RECLAIM_POLL_INTERVAL_MS, CARD_RECLAIM_POLL_TIMEOUT_SECONDS} from './sub2apiCardPolling.js';
import {
  CardCodeField, DispatchEmpty, RecoveryReceipt, ReviveReceipt, SaveButton, ServiceAddress,
  cardInputReadings, cardInputStats, maskedCard, maskKnownCards, reportedCount,
} from './ReclaimView.jsx';
import {normalizeSub2ApiRecoveryResult} from './sub2apiRecoveryModel.js';
import {isReviveResult, reviveOutcomeLabel} from './reviveModel.js';
import {SUB2API_SECTIONS, normalizeSub2ApiSection} from './sub2apiNavigation.js';
import {ConfigPanel, LoginPanel, VaultPanel, ActivityLogPanel} from './LoginPanels.jsx';
import GptMigrationPanel from './GptMigrationPanel.jsx';
import JsonImportJournal, {JsonImportPreview} from './JsonImportJournal.jsx';
import './dispatchStudio.css';
import './blankServiceStates.css';

function compactTime(value) {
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

function intervalLabel(value) {
  const seconds = Number(value || 0);
  if (seconds < 60) return `${seconds}秒`;
  if (seconds % 60 === 0) return `${seconds / 60}分钟`;
  return `${seconds}秒`;
}

function IconButton({label, children, tone = undefined, ...props}) {
  return <button type="button" className="ds-icon" data-tone={tone} aria-label={label} title={label} {...props}>{children}</button>;
}

// Local waypoints never trigger a loader, navigation change, or business action.
function locate(id) {
  const target = document.getElementById(id);
  if (!target) return;
  target.focus({preventScroll: true});
  target.scrollIntoView({block: 'start', inline: 'nearest'});
}

function Jump({to, children, back = false}) {
  return <button type="button" className="ds-link" onClick={() => locate(to)} aria-controls={to}>
    {children}{back ? <ArrowUp size={13}/> : <ArrowDown size={13}/>}
  </button>;
}

function Pager({page, pages, total, busy, onPage, pageSize, onPageSize, pageSizeOptions, pageSizeLimit, label = '列表', children}) {
  return <div className="ds-pager">
    {children}
    <AtlasPagination page={page} pageCount={pages} total={total} pageSize={Number(pageSize ?? 10)}
      pageSizeOptions={pageSizeOptions} pageSizeLimit={pageSizeLimit} label={label} disabled={busy}
      onPageChange={onPage} onPageSizeChange={onPageSize || (() => {})}/>
  </div>;
}

function formatSub2ApiNumber(value, maximumFractionDigits = 2) {
  if (value === null || value === undefined || value === '') return '--';
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('zh-CN', {maximumFractionDigits})
    : String(value);
}

function formatSub2ApiCompactNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  return new Intl.NumberFormat('zh-CN', {notation: 'compact', maximumFractionDigits: 1}).format(number);
}

function formatSub2ApiDateTime(value) {
  if (!value) return '未记录';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function formatSub2ApiResetCountdown(value, remainingSeconds) {
  const hasRemainingSeconds = remainingSeconds !== null && remainingSeconds !== undefined && remainingSeconds !== '';
  const providedSeconds = hasRemainingSeconds ? Number(remainingSeconds) : NaN;
  const resetTimestamp = value ? new Date(value).getTime() : NaN;
  const seconds = Number.isFinite(providedSeconds) && providedSeconds >= 0
    ? providedSeconds
    : Number.isFinite(resetTimestamp) ? Math.max(0, (resetTimestamp - Date.now()) / 1000) : NaN;
  if (!Number.isFinite(seconds)) return '未提供重置时间';
  if (seconds <= 0) return '即将重置';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `剩余 ${days} 天 ${hours} 小时`;
  if (hours > 0) return `剩余 ${hours} 小时 ${minutes} 分钟`;
  if (minutes > 0) return `剩余 ${minutes} 分钟`;
  return `剩余 ${Math.max(1, Math.ceil(seconds))} 秒`;
}

function sub2ApiFutureTime(value, now = Date.now()) {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp > now;
}

function sub2ApiQuotaExceeded(account) {
  const quotas = [
    ['总额度', account.quota_used, account.quota_limit],
    ['日额度', account.quota_daily_used, account.quota_daily_limit],
    ['周额度', account.quota_weekly_used, account.quota_weekly_limit],
  ];
  return quotas.find(([, used, limit]) => Number(limit) > 0 && Number(used) >= Number(limit));
}

function sub2ApiAccountState(account) {
  if (sub2ApiFutureTime(account.rate_limit_reset_at)) {
    return {key: 'limited', label: '限流中', tone: 'warning', detail: `429 · ${formatSub2ApiDateTime(account.rate_limit_reset_at)} 恢复`};
  }
  if (sub2ApiFutureTime(account.overload_until)) {
    return {key: 'overloaded', label: '上游过载', tone: 'danger', detail: `529 · ${formatSub2ApiDateTime(account.overload_until)} 后重试`};
  }
  if (sub2ApiFutureTime(account.temp_unschedulable_until)) {
    const reason = account.temp_unschedulable_reason ? `${String(account.temp_unschedulable_reason).slice(0, 80)} · ` : '';
    return {key: 'temporary', label: '暂不可用', tone: 'warning', detail: `${reason}${formatSub2ApiDateTime(account.temp_unschedulable_until)} 恢复`};
  }
  if (account.status === 'error' || account.error_message) {
    return {key: 'error', label: '异常', tone: 'danger', detail: String(account.error_message || 'Sub2API 标记账号异常').slice(0, 120)};
  }
  const exceeded = sub2ApiQuotaExceeded(account);
  if (exceeded) {
    return {key: 'quota', label: '额度耗尽', tone: 'warning', detail: `${exceeded[0]}已达到上限`};
  }
  if (account.schedulable === false) {
    return {key: 'paused', label: '暂停调度', tone: 'muted', detail: 'Sub2API 当前不会为该账号分配请求'};
  }
  if (account.status === 'active') {
    return {key: 'active', label: '正常', tone: 'success', detail: '状态正常，可参与调度'};
  }
  if (account.status === 'inactive') {
    return {key: 'inactive', label: '已停用', tone: 'muted', detail: '账号已在 Sub2API 停用'};
  }
  return {key: 'unknown', label: account.status || '未知', tone: 'muted', detail: '等待 Sub2API 返回明确状态'};
}

function Meter({label, value}) {
  return <div className="ds-meter" data-tone={value.tone} role="progressbar" aria-label={`${label}使用率`}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={value.percent == null ? undefined : Math.min(100, Math.round(value.percent))}
    aria-valuetext={value.percent == null ? '暂无使用率' : value.text}>
    {value.percent != null && <i style={{width: `${Math.min(100, value.percent)}%`}}/>}
  </div>;
}

function Sub2ApiProgress({label, used, limit, resetsAt = undefined, testId}) {
  const value = meterValues(used, limit);
  return <div className="ds-local-quota" data-testid={testId}>
    <div className="ds-between"><strong>{label}</strong><b>{Number(limit) > 0
      ? `${formatSub2ApiNumber(used)} / ${formatSub2ApiNumber(limit)}` : '未设置'}</b></div>
    <Meter label={label} value={value}/>
    <div className="ds-between"><small>{value.text}</small><small>{resetsAt ? `${compactTime(resetsAt)} 重置` : '无重置时间'}</small></div>
  </div>;
}

function Sub2ApiQuotaStack({account}) {
  return <div className="ds-quotas">
    <h3>本地额度</h3>
    <Sub2ApiProgress label="总额度" used={account.quota_used} limit={account.quota_limit} testId={`quota-total-${account.id}`}/>
    <Sub2ApiProgress label="日额度" used={account.quota_daily_used} limit={account.quota_daily_limit} resetsAt={account.quota_daily_reset_at} testId={`quota-daily-${account.id}`}/>
    <Sub2ApiProgress label="周额度" used={account.quota_weekly_used} limit={account.quota_weekly_limit} resetsAt={account.quota_weekly_reset_at} testId={`quota-weekly-${account.id}`}/>
  </div>;
}

function Sub2ApiUsageWindow({label, window, testId}) {
  const stats = window?.window_stats && typeof window.window_stats === 'object' ? window.window_stats : {};
  const value = usageWindow(window);
  const hasNumber = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const requests = hasNumber(stats.requests) ? stats.requests : hasNumber(window?.used_requests) ? window.used_requests : null;
  const requestValue = hasNumber(requests)
    ? hasNumber(window?.limit_requests) && Number(window.limit_requests) > 0
      ? `${formatSub2ApiCompactNumber(requests)} / ${formatSub2ApiCompactNumber(window.limit_requests)}`
      : formatSub2ApiCompactNumber(requests)
    : null;
  const detailItems = [
    requestValue && {key: 'requests', fullLabel: '请求数', value: requestValue},
    hasNumber(stats.tokens) && {key: 'tokens', fullLabel: 'Token 数', value: formatSub2ApiCompactNumber(stats.tokens)},
    hasNumber(stats.cost) && {key: 'account-cost', fullLabel: '账号费用', value: `$${Number(stats.cost).toFixed(2)}`},
    hasNumber(stats.user_cost) && {key: 'user-cost', fullLabel: '用户费用', value: `$${Number(stats.user_cost).toFixed(2)}`},
  ].filter(Boolean);
  const resetsAt = window?.resets_at ?? window?.reset_at;
  const resetLabel = formatSub2ApiResetCountdown(resetsAt, window?.remaining_seconds);
  const stateLabel = {danger: '已满', warning: '预警', success: '正常', neutral: '未知'}[value.tone];
  return <section className="ds-usage-window" data-testid={testId}>
    <div className="ds-between"><h3>{label}</h3><b data-tone={value.tone}>{stateLabel} · {value.text}</b></div>
    <Meter label={label} value={value}/>
    <small className="ds-inline"><TimerReset size={13}/>{resetLabel}{resetsAt && ` · ${formatSub2ApiDateTime(resetsAt)}`}</small>
    {detailItems.length > 0 ? <dl className="ds-facts">{detailItems.map(item =>
      <div key={item.key}><dt>{item.fullLabel}</dt><dd>{item.value}</dd></div>)}</dl> : <p>暂无请求与费用明细</p>}
    {hasNumber(stats.standard_cost) && <small>标准费用 ${Number(stats.standard_cost).toFixed(2)}，不含账号倍率。</small>}
  </section>;
}

function accountEntry(account, data) {
  const usage = data.usage?.[account.id] || {};
  const usageError = Boolean(data.usage_errors?.[account.id] || data.usage_errors?._ || usage.error || usage.error_code);
  const state = sub2ApiAccountState(account);
  const groups = groupChoices(account);
  const {window:fiveHour, reading:five, fallback:oldFive} = accountWindow(usage.five_hour, account.five_hour);
  const {window:sevenDay, reading:week, fallback:oldWeek} = accountWindow(usage.seven_day, account.seven_day);
  const snapshot = [oldFive && '5 小时', oldWeek && '7 天'].filter(Boolean).join('、');
  const name = maskKnownCards(account.name || `账号 ${account.id}`, [account.card_code]);
  const concurrency = [account.current_concurrency, account.concurrency]
    .map(value => value == null || value === '' ? '—' : formatSub2ApiNumber(value, 0)).join(' / ');
  return {account, name, groups, state, usage, usageError, fiveHour, sevenDay, five, week, concurrency, snapshot,
    ...accountReadings(state, five.percent, week.percent, usageError)};
}

function accountSummary({account, name, groups, state, usageError, five, week, concurrency, snapshot}) {
  return {key: account.id, title: `#${account.id} · ${name}`, fields: {
    '平台': account.platform, '类型': account.type, '调度状态': state.label, '分组': [...groups.values()].join('、') || '未分组',
    '优先级': account.priority, '并发 / 上限': concurrency, '5 小时用量': five.text, '7 天用量': week.text,
    '采样': usageError ? '采样异常' : five.percent == null || week.percent == null ? '缺少读数' : '有读数', '使用账号快照': snapshot || '—',
    '最近使用': formatSub2ApiDateTime(account.last_used_at), '更新时间': formatSub2ApiDateTime(account.updated_at),
    '创建时间': formatSub2ApiDateTime(account.created_at),
  }};
}

function AccountEntry({entry, actions, test, locked, checked, onCheck, expanded, onExpand, onInspect, onType, onTest, onDelete, onCopyName}) {
  const {account, name: accountName, groups, state, usage, usageError, fiveHour, sevenDay, five, week, concurrency} = entry;
  const id = Number(account.id);
  const actionTarget = {id, name: accountName};
  const knownCodes = [account.card_code];
  const accountGroups = [...groups.values()].join('、');
  const accountProxy = account.proxy?.name || (account.proxy_id ? `代理 #${account.proxy_id}` : '无代理');
  const multiplier = account.rate_multiplier == null || account.rate_multiplier === '' ? NaN : Number(account.rate_multiplier);
  const source = {active: '主动查询', live: '主动查询', passive: '被动采样'}[String(usage.source || '').toLowerCase()]
    || (Object.keys(usage).length ? '上游数据' : entry.snapshot ? '账号快照' : '暂无用量采样');
  const updatedAt = usage.updated_at;
  const testing = actions[id] === 'test';
  const deleting = actions[id] === 'delete';
  return <article id={`ds-account-${id}`} className="ds-entry" data-account-state={state.key} data-checked={checked} tabIndex={-1}
    aria-label={`账号 #${id}，${state.label}`}>
    <div className="ds-account-grid">
      <div className="ds-identity">
        <AtlasCheckbox checked={checked} label={`选择账号 #${id}`} onChange={onCheck}/>
        <div><div className="ds-inline"><strong>{accountName}</strong>
          <IconButton label={`复制账号名称：${accountName}`} onClick={() => onCopyName(actionTarget)}><Clipboard size={14}/></IconButton>
        </div>
        <small>#{id} · {account.platform || '—'} / {account.type || '—'}</small></div>
      </div>
      <div className="ds-state"><b className="ds-signal" data-tone={state.tone}>{state.label}</b><small>{maskKnownCards(state.detail, knownCodes)}</small></div>
      <div className="ds-windows">
        {[[5, '5 小时', five], [7, '7 天', week]].map(([key, label, value]) => {
          return <div key={key}><span>{label}</span><Meter label={label} value={value}/><b data-tone={value.tone}>{value.text}</b></div>;
        })}
        {usageError && <small data-tone="warning">采样异常，展开查看</small>}
        {entry.snapshot && <small>{entry.snapshot} 为账号快照</small>}
      </div>
      <div className="ds-routing"><strong>{accountProxy}</strong><small>{accountGroups || '未分组'}</small></div>
      <div className="ds-entry-tools">
        <button type="button" className="ds-link" aria-expanded={expanded} aria-label={`${expanded ? '收起' : '展开'}账号 #${id} 明细`}
          aria-controls={`ds-account-detail-${id}`} onClick={onExpand}>
          {expanded ? '收起' : '明细'}<ChevronDown size={13}/>
        </button>
        <IconButton label="测试并更新状态" aria-label={`测试并更新状态：账号 #${id}`} onClick={() => onTest(actionTarget)} disabled={locked || testing || deleting} tone={test?.ok ? 'success' : undefined}>
          {testing ? <RefreshCw size={15} className="spin"/> : test?.ok ? <Check size={15}/> : <Activity size={15}/>}
        </IconButton>
        <AtlasMore iconOnly label={`更多操作：账号 #${id}`} items={[
          {label:'查看账号摘要', icon:<Layers3/>, onClick:onInspect},
          ...(account.type ? [{label:'本页筛选同类型', icon:<ListFilter/>, onClick:onType}] : []),
          {label:'删除远端账号', icon:<Trash2/>, danger:true, disabled:locked || testing || deleting, onClick:() => onDelete(actionTarget)},
        ]}/>
      </div>
    </div>
    {(test || testing || deleting) && <small className="ds-test" role="status" data-tone={testing || deleting ? 'accent' : test.ok ? 'success' : 'danger'}>
      {testing ? '正在刷新状态…' : deleting ? '正在删除…' : test.ok ? `测试通过 · ${compactTime(test.tested_at)}` : maskKnownCards(test.message || '测试失败', knownCodes)}
    </small>}
    <div id={`ds-account-detail-${id}`} hidden={!expanded}>
      {expanded && <div className="ds-account-detail">
        <div className="ds-source">
          <span>{!Number.isFinite(multiplier) ? '未提供计费倍率' : multiplier === 0 ? '免费计费' : `计费倍率 × ${multiplier.toFixed(2)}`}</span>
          <span>并发 {concurrency}</span><span>优先级 {account.priority ?? '—'}</span><span>创建 {formatSub2ApiDateTime(account.created_at)}</span>
          <span>{account.last_used_at ? `最近使用 ${compactTime(account.last_used_at)}` : `更新于 ${compactTime(account.updated_at)}`}</span>
          <span>{source}{updatedAt && ` · ${formatSub2ApiDateTime(updatedAt)}`}</span>
        </div>
        {usageError && <div className="ds-note" data-tone="warning"><AlertCircle size={14}/>上游用量采样异常。已有读数可能来自旧快照，刷新本页可重新读取。</div>}
        <Sub2ApiQuotaStack account={account}/>
        <Sub2ApiUsageWindow label="5 小时窗口" window={fiveHour} testId={`usage-5h-${id}`}/>
        <Sub2ApiUsageWindow label="7 天窗口" window={sevenDay} testId={`usage-7d-${id}`}/>
      </div>}
    </div>
  </article>;
}

const ACCOUNT_FOCUS = [['', '本页'], ['attention', '需关注'], ['high', '≥ 80%'], ['missing', '缺读数']];
const ACCOUNT_ORDER = [['', '默认顺序'], ['peak', '用量从高到低'], ['updated', '最近更新'], ['name', '按名称排序']]
  .map(([value,label]) => ({value,label}));

function localChoices(choices, current, label) {
  const options = [{value:'', label}, ...Array.from(choices, ([value, name]) => ({value, label:name}))];
  if (current && !choices.has(current)) options.push({value:current, label:`${current} · 本页无`, disabled:true});
  return options;
}

function Sub2ApiAccountsPanel({data, filters, onFiltersChange, busy, error, actions, tested, refreshProgress, onRefresh, onReload, onTest, onDelete, onCopyName, onPage, onPageSize, configured, onConfigure}) {
  const searchInput = useRef(null);
  const [local, setLocal] = useState(PAGE_FILTERS);
  const [inspect, setInspect] = useState(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [expanded, setExpanded] = useState([]);
  const page = Number(data?.page || 1);
  const pageSize = Number(data?.page_size || 10);
  const total = Number(data?.total || 0);
  const pages = Number(data?.pages || 1);
  const entries = useMemo(() => configured && Array.isArray(data?.items)
    ? data.items.map(account => accountEntry(account, data)) : [], [configured, data]);
  const ids = useMemo(() => entries.map(row => row.account.id), [entries]);
  const selection = useAccountSelection(ids, data?.scope);
  useEffect(() => { setExpanded([]); setInspect(null); setConfirmAll(false); }, [data?.scope, configured]);
  const types = new Map();
  const groups = new Map();
  for (const {account, groups: names} of entries) {
    if (account.type) types.set(account.type, account.type === 'oauth' ? 'OAuth' : account.type === 'apikey' ? 'API Key' : account.type);
    for (const [id, name] of names) groups.set(id, name);
  }
  const subset = pageMatches(entries, {...local, focus:''}, selection.only ? selection.selected : null);
  const visible = local.focus ? subset.filter(row => row[local.focus]) : subset;
  const attention = visible.filter(row => row.attention);
  const allExpanded = visible.length > 0 && visible.every(({account}) => expanded.includes(account.id));
  const toggleExpanded = () => setExpanded(allExpanded ? [] : visible.map(row => row.account.id));
  const filtered = Boolean(filters.search || filters.status || filters.platform);
  const pageFiltered = selection.only || Object.values(local).some(Boolean);
  const change = patch => setLocal(current => ({...current, ...patch}));
  const clearPage = () => { setLocal(PAGE_FILTERS); selection.setOnly(false); };
  const clear = () => { clearPage(); if (filtered) onFiltersChange({search: '', status: '', platform: ''}); };
  const refreshing = refreshProgress?.running;
  const collecting = refreshProgress?.phase === 'collecting';
  // A failed page change can be retried at the pager. A different search cannot use the old page count.
  const pagingLocked = busy || !configured || data?.scope !== accountPageScope(page, pageSize, filters);
  const locked = pagingLocked || !!error;
  const testingBlocked = locked || !onRefresh || Object.values(actions).some(Boolean);
  useEffect(() => { if (testingBlocked) setConfirmAll(false); }, [testingBlocked]);
  const summary = !configured ? '尚未连接' : refreshing ? '正在测试全部账号' : busy ? '正在读取…' :
    error ? data?.scope ? '上次结果' : '读取失败' : !data?.scope ? '等待读取' : `本页显示 ${visible.length} / ${entries.length}`;
  const changePageSize = nextSize => {
    const size = Number(nextSize);
    if (!ACCOUNT_PAGE_SIZES.includes(size) || size === pageSize) return;
    onPageSize?.(size, pageForSize(page, pageSize, size));
  };
  return <section className="ds-sheet ds-register" aria-label="账号与用量">
    <div id="ds-search" tabIndex={-1}>
      <AccountHeader icon={Database} title="账号与用量" total={configured && data?.scope ? total : null} summary={summary}
        localLabel="仅筛选和排序本页"
        search={filters.search} searchLabel="搜索账号名称" inputRef={searchInput} onSearch={search => onFiltersChange({search})}
        refreshLabel="重新读取当前账号列表" onRefresh={onReload} loading={busy && !refreshing} disabled={!configured || refreshing}
        dirty={filtered || pageFiltered} reset={clear} queryControls={<>
          <AtlasSelect label="账号状态" value={filters.status} onChange={status => onFiltersChange({status})}
            options={[{value:'', label:'全部状态'}, {value:'active', label:'启用'}, {value:'inactive', label:'停用'}, {value:'error', label:'异常'}]}/>
          <AtlasSelect label="账号平台" value={filters.platform} onChange={platform => onFiltersChange({platform})}
            options={[{value:'', label:'全部平台'}, {value:'openai', label:'OpenAI'}, {value:'anthropic', label:'Anthropic'},
              {value:'google', label:'Google'}, {value:'gemini', label:'Gemini'}, {value:'grok', label:'Grok'}]}/>
        </>} extra={<AtlasMore iconOnly label="更多账号列表操作" items={[
          {label:allExpanded ? '收起可见明细' : '展开可见明细', icon:<Layers3/>, disabled:!visible.length, onClick:toggleExpanded},
          {label:'测试全部账号状态', icon:<Activity/>, disabled:testingBlocked, onClick:() => setConfirmAll(true)},
          {label:'连接设置', icon:<Settings2/>, onClick:onConfigure},
        ]}/>}>
        <AtlasSegments label="仅筛选本页用量和调度状态" value={local.focus} onChange={focus => change({focus})}
          options={ACCOUNT_FOCUS.map(([value,label]) => ({value, label, count: data?.scope && configured
            ? value ? subset.filter(row => row[value]).length : subset.length : undefined}))}/>
        <AtlasSelect label="本页账号类型" value={local.type} options={localChoices(types, local.type, '全部类型')} onChange={type => change({type})}/>
        <AtlasSelect label="本页分组" value={local.group} options={localChoices(groups, local.group, '全部分组')} onChange={group => change({group})}/>
        <AtlasSelect label="本页排序" icon={<ArrowDownUp size={14}/>} value={local.sort} options={ACCOUNT_ORDER} onChange={sort => change({sort})}/>
      </AccountHeader>
    </div>
    {entries.length > 0 && <AccountSelection keys={visible.map(row => row.account.id)} selection={selection}
      onOnly={() => selection.setOnly(!selection.only)} onClear={selection.clear}
      onInspect={() => setInspect(entries.filter(row => selection.selected.has(row.account.id)).map(accountSummary))}>
        <span className="al-hint">类型、分组、用量及排序仅作用于本页</span>
        <div className="ds-inline ds-jump-select"><ListFilter size={14}/>
          <AtlasSelect label="定位本页需关注的账号" value="" disabled={!attention.length}
            onChange={id => { if (id) locate(id); }}
            options={[{value: '', label: `定位需关注 · ${attention.length}`}, ...attention.map(({account, state, usageError, high}) => ({
              value: `ds-account-${Number(account.id)}`, label: `#${account.id} · ${['danger','warning'].includes(state.tone) ? state.label : usageError ? '采样异常' : high ? '高用量' : state.label}`,
            }))]}/>
        </div>
        <button type="button" className="ds-link" aria-pressed={allExpanded} disabled={!visible.length} onClick={toggleExpanded}>
          {allExpanded ? '收起本页明细' : '展开本页明细'}<ChevronDown size={14}/>
        </button>
    </AccountSelection>}
    {(refreshing || refreshProgress?.phase === 'complete') && <div className="ds-note" role="status"
      data-tone={refreshProgress.failed ? 'warning' : refreshing ? 'accent' : 'success'}>
      {collecting ? '正在读取全部账号…' : <>{refreshing ? '测试状态' : '上次全量测试'} {refreshProgress.completed} / {refreshProgress.total}
        {refreshProgress.failed ? ` · 失败 ${refreshProgress.failed}` : ''}
        {refreshing && refreshProgress.total > 0 && <progress aria-label="刷新全部账号" value={refreshProgress.completed} max={refreshProgress.total}/>}</>}
    </div>}
    {error && <div className="ds-note" role="alert" data-tone="danger"><AlertCircle size={16}/>{error}{entries.length > 0 && ' · 下方保留上次列表'}
      <button type="button" className="al-link" disabled={busy || !configured} onClick={onReload}>重新读取</button></div>}
    {!configured && <div className="ds-note" data-tone="warning">先保存 Sub2API 管理员密钥，再读取账号。
      <button type="button" className="ds-link" onClick={onConfigure}>前往设置<ArrowUpRight size={13}/></button></div>}
    <div aria-busy={busy}>
      {visible.length ? <>
        <div className="ds-account-grid ds-labels" aria-hidden="true">
          <span>账号 / 平台</span><span>调度状态</span><span>上游用量</span><span>代理 / 分组</span><span>操作</span>
        </div>
        {visible.map(entry => <AccountEntry key={entry.account.id} entry={entry} actions={actions}
          test={tested[Number(entry.account.id)]} locked={locked} expanded={expanded.includes(entry.account.id)}
          checked={selection.selected.has(entry.account.id)} onCheck={() => selection.toggle([entry.account.id])}
          onInspect={() => setInspect([accountSummary(entry)])} onType={() => change({type:entry.account.type})}
          onExpand={() => setExpanded(current => current.includes(entry.account.id)
            ? current.filter(id => id !== entry.account.id) : [...current, entry.account.id])}
          onTest={onTest} onDelete={onDelete} onCopyName={onCopyName}/>)}
      </> : entries.length ? <DispatchEmpty kind="filter" title="本页没有符合条件的账号">
        可翻页继续查找，或<button type="button" className="al-link" onClick={clearPage}>清除本页筛选</button>
      </DispatchEmpty> : <DispatchEmpty busy={busy}
        kind={error ? 'error' : !configured ? 'credentials' : filters.search ? 'search' : filtered ? 'filter' : 'watchlist'}
        title={busy ? '正在加载账号列表' : error ? '账号列表未加载' : !configured ? '等待连接 Sub2API' : filtered ? '暂无匹配账号' : '暂无账号'}>
        {!busy && configured && (error ? '请检查连接与管理员密钥。' : filtered ? <button type="button" className="al-link" onClick={clear}>清除筛选</button> : '账号成功导入后可在这里查看用量和调度状态。')}
      </DispatchEmpty>}
    </div>
    <Pager page={page} pages={pages} total={configured ? total : 0} busy={pagingLocked} onPage={onPage}
      pageSize={pageSize} onPageSize={changePageSize} pageSizeOptions={ACCOUNT_PAGE_SIZES} label="账号">
      {error && entries.length ? <button type="button" className="ds-link" onClick={onReload} disabled={busy}>
        <RefreshCw size={13}/>读取失败，重试</button> : <Jump to="ds-search" back>返回筛选</Jump>}
    </Pager>
    <span aria-hidden="true" className="atlas-frame-corner bl"/>
    {inspect && <AccountInspector records={inspect} onClose={() => setInspect(null)}/>}
    <AtlasConfirm open={confirmAll && !testingBlocked} title="测试全部账号状态？" confirmText="开始全量测试"
      description="将逐个请求远端测试并更新账号状态，包含其他页面和筛选范围外的账号。只想重新读取本页时，请取消并使用刷新。"
      onCancel={() => setConfirmAll(false)} onConfirm={() => { setConfirmAll(false); if (!testingBlocked) onRefresh(); }}/>
  </section>;
}

function CardImportHistoryPanel({data, filter, onFilter, page, pageSize, onPage, onPageSize, busy, actions, onRefresh, onRetry, onDelete, onCopyCode}) {
  const items = Array.isArray(data?.items) ? data.items : [];
  const [selectedIds, setSelectedIds] = useState([]);
  const summary = data?.summary || {};
  const filters = [
    {value: 'all', label: '全部', count: summary.total},
    {value: 'success', label: '成功', count: summary.success},
    {value: 'failed', label: '失败', count: summary.failed},
    {value: 'pending', label: '待推送', count: summary.pending},
  ];
  const statusMeta = {
    success: {label: '推送成功', icon: Check},
    failed: {label: '推送失败', icon: TriangleAlert},
    pending: {label: '等待推送', icon: Clock3},
    running: {label: '正在处理', icon: RefreshCw},
  };
  const pages = Math.max(1, Number(data?.pages || 1));
  const currentPage = Math.min(pages, Math.max(1, Number(data?.page || page || 1)));
  const total = Number(data?.total || 0);
  const pageStart = total ? ((currentPage - 1) * Number(data?.page_size || pageSize || 10)) + 1 : 0;
  const pageEnd = Math.min(total, currentPage * Number(data?.page_size || pageSize || 10));
  const pageIds = items.map(record => Number(record.id)).filter(Number.isInteger);
  const allSelected = pageIds.length > 0 && pageIds.every(recordId => selectedIds.includes(recordId));
  const batchDeleting = actions?.batchDelete === 'delete';
  useEffect(() => {
    setSelectedIds(current => current.filter(recordId => pageIds.includes(recordId)));
  }, [data]);
  const selected = items.filter(record => selectedIds.includes(Number(record.id)));
  const toggleRecord = recordId => setSelectedIds(current => current.includes(recordId) ? current.filter(value => value !== recordId) : [...current, recordId]);
  const togglePage = () => setSelectedIds(allSelected ? [] : pageIds);
  const deleteRecords = async records => {
    const deleted = await onDelete(records);
    if (deleted) setSelectedIds([]);
  };
  const recordDetail = record => {
    const accountIds = Array.isArray(record.details?.new_account_ids) ? record.details.new_account_ids : [];
    const missing = Array.isArray(record.details?.missing_accounts) ? record.details.missing_accounts : [];
    if (record.status === 'success' && accountIds.length) return `新增账号 #${accountIds.slice(0, 6).join('、#')}`;
    if (record.status === 'failed' && missing.length) return `未确认：${missing.slice(0, 3).map(item => item.name || item.platform || '账号').join('、')}`;
    return '';
  };

  return <section id="ds-history" className="ds-sheet ds-ledger" tabIndex={-1} data-testid="card-import-history">
    <div className="ds-heading"><History/><h2>导入记录</h2><small>最近 500 次</small>
      <div className="ds-actions"><Jump back to="ds-compose">回到输入</Jump>
        <IconButton label="刷新导入记录" onClick={onRefresh} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''}/></IconButton>
      </div>
    </div>
    <div className="ds-filters" role="group" aria-label="导入记录状态筛选">
      {filters.map(item => <button type="button" key={item.value} aria-pressed={filter === item.value} onClick={() => onFilter(item.value)}>
        {item.label} <b>{item.count ?? '—'}</b>
      </button>)}
      {summary.total > 0 && <small>账号：成功 {summary.successful_accounts ?? '—'} · 失败 {summary.failed_accounts ?? '—'}</small>}
    </div>
    <div className="ds-between ds-batch">
      <label className="ds-inline"><input type="checkbox" checked={allSelected} onChange={togglePage}
        ref={node => { if (node) node.indeterminate = selected.length > 0 && !allSelected; }}
        disabled={busy || !pageIds.length} aria-label="选择当前页全部导入记录"/>本页全选</label>
      <small role="status">{busy ? '读取中…' : selected.length ? `已选 ${selected.length} 条` : total ? `${pageStart}–${pageEnd} / ${total} 条` : '暂无记录'}</small>
      {selected.length > 0 && <div className="ds-actions">
        <button type="button" className="ds-link" onClick={() => setSelectedIds([])} disabled={busy || batchDeleting}>取消选择</button>
        <button className="ds-btn" data-tone="danger" type="button" onClick={() => deleteRecords(selected)} disabled={busy || batchDeleting}>
          {batchDeleting ? <RefreshCw size={14} className="spin"/> : <Trash2 size={14}/>}{batchDeleting ? '正在删除' : '批量删除'}
        </button>
      </div>}
    </div>
    <div aria-label="卡密导入记录" aria-busy={busy} role="region">
      {items.length ? items.map(record => {
        const meta = record.status === 'pending' && record.stage === 'waiting'
          ? {icon: Clock3, label: '等待后续查询'} : statusMeta[record.status] || {icon: Clock3, label: '状态未知'};
        const StatusIcon = meta.icon;
        const codes = Array.isArray(record.card_codes) ? record.card_codes : [];
        const retryVisible = ['failed', 'pending'].includes(record.status);
        const retryBusy = actions?.[record.id] === 'retry';
        const deleteBusy = actions?.[record.id] === 'delete';
        const disabled = busy || retryBusy || deleteBusy || batchDeleting;
        const checked = selectedIds.includes(Number(record.id));
        const detail = recordDetail(record);
        const tone = {success: 'success', failed: 'danger', running: 'accent', pending: 'warning'}[record.status];
        return <article key={record.id} className="ds-record" data-checked={checked} aria-label={`导入记录 #${record.id}`}>
          <label className="ds-inline"><input type="checkbox" checked={checked} onChange={() => toggleRecord(Number(record.id))}
            disabled={disabled} aria-label={`选择导入记录 #${record.id}`}/><b>#{record.id}</b></label>
          <div className="ds-record-state">
            <strong className="ds-inline" data-tone={tone}><StatusIcon size={14} className={record.status === 'running' ? 'spin' : ''}/>{meta.label}</strong>
            <small>{record.mode === 'auto' ? '自动' : '手动'} · {compactTime(record.completed_at || record.updated_at || record.started_at)}</small>
          </div>
          <div className="ds-record-counts">
            <span>核验 {record.verified_count ?? '—'}/{record.card_count ?? '—'} 张 · {record.downloaded_files ?? '—'} 个文件</span>
            <small>{record.account_count ?? '—'} 个账号 · 成功 {record.success_count ?? '—'} · 失败 {record.failed_count ?? '—'}</small>
            {record.status === 'pending' && record.account_count > 0 && <small>待推送 {Math.max(0, record.account_count - Number(record.success_count || 0))}</small>}
          </div>
          <div className="ds-record-message">
            <span>{maskKnownCards(record.message || meta.label, codes)}</span>{detail && <small>{maskKnownCards(detail, codes)}</small>}
            {retryVisible && !record.retryable && <small>未保存可重推的账号数据</small>}
            {codes.length ? <details className="ds-code-list">
              <summary><ChevronDown size={13}/>复制卡密 · {codes.length} 张</summary>
              <div>{codes.map((code, index) => <button className="ds-link" type="button" key={index} onClick={() => onCopyCode(code)}
                aria-label={`复制第 ${index + 1} 张卡密 ${maskedCard(code)}`}><Clipboard size={12}/><code>{maskedCard(code)}</code></button>)}</div>
            </details> : <small>旧记录未保存卡密</small>}
          </div>
          <div className="ds-actions">
            {retryVisible && <button className="ds-btn" type="button" onClick={() => onRetry(record)} disabled={disabled || !record.retryable}
              title={record.retryable ? '使用原导入参数重新推送' : '该记录尚未保存可重推的账号数据'}>
              {retryBusy ? <RefreshCw size={13} className="spin"/> : <Send size={13}/>}{retryBusy ? '推送中' : '重新推送'}
            </button>}
            <IconButton tone="danger" label={`删除导入记录 #${record.id}`} onClick={() => deleteRecords(record)} disabled={disabled}>
              {deleteBusy ? <RefreshCw size={14} className="spin"/> : <Trash2 size={14}/>}
            </IconButton>
          </div>
        </article>;
      }) : <DispatchEmpty busy={busy} kind={filter === 'all' ? 'import-log' : 'filter'}
        title={busy ? '正在读取导入记录' : filter === 'all' ? '暂无导入记录' : '当前筛选下暂无导入记录'}>
        {!busy && (filter === 'all' ? '核验后可在这里查看下载、推送结果和可重推的记录。' :
          <button type="button" className="ds-link" onClick={() => onFilter('all')}>查看全部记录</button>)}
      </DispatchEmpty>}
    </div>
    <Pager page={currentPage} pages={pages} total={total} onPage={onPage} busy={busy}
      pageSize={pageSize} onPageSize={onPageSize} pageSizeOptions={ACCOUNT_PAGE_SIZES} pageSizeLimit={50} label="导入记录"/>
  </section>;
}

const fingerprintModes = [
  {value: 'off', label: '透传'}, {value: 'device', label: '设备'},
  {value: 'session', label: '设备 + 会话'}, {value: 'full', label: '完全'},
];

function proxyOptions(proxies, {scheduled = false, latency = true} = {}) {
  return [
    {value: 'json', label: `JSON 自带代理${scheduled ? '（仅手动导入）' : ''}`},
    {value: 'none', label: '不绑定代理'},
    ...proxies.map(proxy => ({
      value: `proxy:${proxy.id}`,
      label: `${proxy.name ?? ''} · ${proxy.status || 'unknown'}${latency && proxy.latency_ms != null ? ` · ${proxy.latency_ms}ms` : ''}`,
    })),
  ];
}

function AssignmentEditor({scheduled = false, options, optionsBusy, onLoadOptions, proxyChoice, groupIds,
  codexFingerprintMode, onProxyChoice, onCodexFingerprintMode, onToggleGroup}) {
  const selectedProxy = options.proxies.find(proxy => `proxy:${proxy.id}` === proxyChoice);
  // 2026-12-23 · 分组改为 AtlasSelect 下拉，不再用卡片网格挤压策略区布局。
  const selectedGroup = groupIds.length === 1 ? String(groupIds[0]) : '';
  const groupOptions = [
    {value: '', label: groupIds.length > 1 ? `已选 ${groupIds.length} 个分组` :
      !options.loaded ? '连接后加载分组' : optionsBusy ? '读取分组中…' : '不选择分组',
      disabled: !options.loaded && !options.groups.length},
    ...options.groups.map(group => ({
      value: String(group.id),
      label: `${group.name} · ${group.platform || '通用'} · ${group.account_count} 个账号`,
    })),
  ];
  const changeGroup = value => {
    groupIds.forEach(groupId => onToggleGroup?.(groupId));
    if (value !== '') onToggleGroup?.(Number(value));
  };
  return <section className="ds-sheet ds-assignment" id={scheduled ? 'ds-scheduled-assignment' : 'ds-card-assignment'} tabIndex={-1}>
    <div className="ds-heading"><Layers3/><h2>{scheduled ? '自动化分配策略' : '卡密导入分配策略'}</h2>
      <IconButton label={`刷新${scheduled ? '自动化' : '卡密导入'}代理和分组`} onClick={onLoadOptions} disabled={optionsBusy}>
        <RefreshCw size={15} className={optionsBusy ? 'spin' : ''}/>
      </IconButton>
    </div>
    <p>{scheduled ? '仅用于定时找回后的自动导入。' : '与账号 JSON 导入共用，不影响定时找回。'}</p>
    <div className="ds-assignment-grid">
      <div className="ds-stack">
        <div className="ds-field"><span>固定代理</span>
          <AtlasSelect label="固定代理" value={proxyChoice} options={proxyOptions(options.proxies, {scheduled})}
            onChange={value => onProxyChoice?.(value)}/>
        </div>
        {selectedProxy && <small>{selectedProxy.protocol}://{selectedProxy.host}:{selectedProxy.port} · {selectedProxy.account_count} 个账号
          {scheduled && ` · ${selectedProxy.quality_grade || selectedProxy.country_code || '未评级'}`}</small>}
        {groupIds.length > 0 && <small>切换到 JSON 自带代理会清空已选分组。</small>}
        <div className="ds-field">
          <strong>Codex 指纹收敛</strong>
          <div className="ds-segments" role="group" aria-label="Codex 指纹收敛"
            data-testid={scheduled ? 'codex-fingerprint-mode' : 'card-codex-fingerprint-mode'}>
            {fingerprintModes.map(item => <button type="button" aria-pressed={codexFingerprintMode === item.value}
              key={item.value} onClick={() => onCodexFingerprintMode?.(item.value)}>{item.label}</button>)}
          </div>
        </div>
      </div>
      <div className="ds-groups">
        <div className="ds-field"><span>导入分组 · 已选 {groupIds.length}</span>
          <AtlasSelect label="导入分组" value={selectedGroup} options={groupOptions} onChange={changeGroup}/>
        </div>
        {groupIds.length > 1 && <small>已选多个分组，选择下拉中的单个分组即可收敛。</small>}
      </div>
    </div>
  </section>;
}

// An unprinted stack on registration tracks. It carries no stage, count or activity data.
function BlankCardStack() {
  const outline = 'M6 0H131L142 11V78Q142 82 138 82H0V6Z';
  return <div className="ds-imprint" aria-hidden="true">
    <svg viewBox="0 0 412 164" fill="none" focusable="false" strokeLinecap="round" strokeLinejoin="round">
      <g stroke="var(--soft)" strokeWidth=".75">
        <g transform="rotate(-13 209 85)" opacity=".56">
          <ellipse cx="209" cy="85" rx="182" ry="47" strokeDasharray="2 5"/>
          <path d="M35 100C69 129 232 147 346 115M54 62C96 43 167 37 211 38"/>
          <path d="M11 85H400M84 40V130M334 40V130" opacity=".42"/>
        </g>
        <path d="M6 118H88L133 73H174M272 98H316L363 51H403" opacity=".6"/>
        <path d="M42 41h10m-5-5v10M337 131h8m-4-4v8M68 126v5m7-5v5m7-5v5"/>
      </g>
      <g className="ds-paper" strokeWidth="1">
        <g transform="translate(126 60) rotate(1)">
          <path d={outline} fill="var(--ds-back)" stroke="var(--line)"/>
          <path d="M8 76H134" stroke="var(--line)" strokeDasharray="1 3"/>
        </g>
        <g transform="translate(131 57) rotate(-6)">
          <path d={outline} fill="var(--ds-wash)" stroke="var(--soft)" strokeOpacity=".54"/>
          <path d="M4 72H138" stroke="var(--accent)" strokeOpacity=".45"/>
        </g>
        <g transform="translate(135 52) rotate(-14)">
          <path d={outline} fill="var(--ds-board)" stroke="var(--soft)"/>
          <path d="M0 6L6 0H54L19 82H0Z" fill="var(--accent)" opacity=".08"/>
          <path d="M84 82L119 0H131L142 11V82Z" fill="var(--line2)"/>
          <path d="M1 6L6 1H47M130 1L141 12V28" stroke="var(--accent)" strokeWidth="2"/>
          <g stroke="var(--ds-key)" strokeWidth=".9">
            <rect x="15" y="18" width="25" height="18" rx="3" fill="var(--ds-wash)"/>
            <path d="M15 24H21L24 21V18M40 30H34L31 33V36M15 30H21L24 33V36M40 24H34L31 21V18M21 24V30M34 24V30"/>
          </g>
          <path d="M16 56H34M41 56H59M66 56H84M91 56H109" stroke="var(--soft)" strokeWidth="2.5" opacity=".66"/>
          <path d="M16 67H56M119 64H128" stroke="var(--soft)" opacity=".6"/>
          <circle cx="110" cy="24" r="9" stroke="var(--accent)"/><circle cx="120" cy="24" r="9" fill="var(--accent)" opacity=".64"/>
        </g>
      </g>
      <path d="M54 118H88L119 87M294 98H316L352 62" stroke="var(--accent)" strokeWidth="1"/>
      <g fill="var(--accent)"><circle cx="54" cy="118" r="2.5"/><circle cx="352" cy="62" r="3"/></g>
      <circle cx="352" cy="62" r="7" stroke="var(--accent)" strokeOpacity=".5"/>
    </svg>
  </div>;
}

// 批次输入 + 批次进度整块卡片：临时隐藏（保留代码与状态读取，改回 false 即恢复显示）。
const HIDE_CARD_IMPORT = true;

function Sub2ApiCardImportPanel({redeemConfig, setRedeemConfig, onSaveRedeem, codes, onCodes, stats, mode, onMode, busy,
  importing, flow, payload, canAutoPush, canConfigure, importEnabled, fileName, onRun, onPush, assignment}) {
  const stageLabel = {
    idle: '等待输入',
    verify: '正在核验',
    reclaim: '正在提交',
    poll: '正在轮询',
    download: '正在下载',
    stage: '正在整理',
    waiting: '等待后续查询',
    ready: flow.pushResult ? '推送未确认' : '等待推送',
    push: '正在推送',
    done: '推送完成',
    error: '处理异常',
  }[flow.stage] || '等待输入';
  const verification = flow.pushResult?.import_verification;
  const pushConfirmed = Boolean(verification?.confirmed || flow.pushed);
  const isActive = busy || importing || flow.stage === 'push';
  const waitingForInput = !stats.count && flow.stage === 'idle' && !isActive;
  const configuredRedeemUrl = /^https?:\/\//i.test(redeemConfig.base_url || '') ? redeemConfig.base_url : '';
  const polling = flow.stage === 'poll';
  const staged = Boolean(canAutoPush && flow.accounts && payload && !pushConfirmed);
  const timeout = flow.pollTimeoutSeconds || CARD_RECLAIM_POLL_TIMEOUT_SECONDS;
  const auto = mode === 'auto';
  const tone = flow.stage === 'error' ? 'danger' : pushConfirmed ? 'success' :
    ['waiting', 'ready'].includes(flow.stage) ? 'warning' : flow.stage === 'idle' ? 'neutral' : 'accent';
  const steps = [
    ['核验卡密', flow.health ? `${flow.health.total ?? flow.cardCount ?? '—'} 张已核验` : '查询卡密状态',
      flow.health, flow.stage === 'verify'],
    ['找回下载', flow.downloaded ? `${flow.downloaded} 个文件` : flow.stage === 'waiting' ? '可稍后重试' : '账号 JSON',
      flow.downloaded && flow.accounts, ['reclaim', 'poll', 'download', 'stage', 'waiting'].includes(flow.stage)],
    ['推送核验', pushConfirmed ? 'Sub2API 已核验' : flow.pushResult ? '尚未确认' : auto ? '下载后执行' : '确认后执行',
      pushConfirmed, ['ready', 'push'].includes(flow.stage)],
  ];
  return <section className="ds-compose ds-sheet" data-testid="sub2api-card-import" id="ds-compose" tabIndex={-1} hidden={HIDE_CARD_IMPORT}>
    <div className="ds-intake">
      <div className="ds-heading"><KeyRound/><h2>批次输入</h2>
        <div className="ds-actions"><Jump to="ds-card-assignment">分配策略</Jump><Jump to="ds-history">导入记录</Jump></div>
      </div>
      <ServiceAddress label="核验下载服务地址" config={redeemConfig} setConfig={setRedeemConfig} onSave={onSaveRedeem}>
        <a className="ds-link" href={configuredRedeemUrl} target="_blank" rel="noreferrer">打开服务<ArrowUpRight size={13}/></a>
      </ServiceAddress>
      <CardCodeField codes={codes} onCodes={onCodes} stats={stats} testId="sub2api-card-codes"/>
      <div className="ds-segments ds-mode" role="group" aria-label="卡密推送模式">
        <button type="button" aria-pressed={!auto} onClick={() => onMode('manual')} data-testid="card-mode-manual"><Download size={15}/>手动推送</button>
        <button type="button" aria-pressed={auto} onClick={() => onMode('auto')} data-testid="card-mode-auto"><Send size={15}/>自动推送</button>
      </div>
      <small>{auto ? '下载后直接推送，请先核对分配策略。' : '只核验并下载，确认账号文件后再推送。'}</small>
      {auto && !canAutoPush && <div className="ds-note" role="status" data-tone="warning"><AlertCircle size={15}/>
        <span>{importEnabled ? '自动推送需要先保存 Sub2API 管理员密钥。' : '当前账号没有导入权限。'}</span>
        {canConfigure && importEnabled && <Jump to="ds-connect">连接配置</Jump>}
      </div>}
      <button className="ds-btn ds-primary" type="button" onClick={onRun} data-testid="run-card-import"
        disabled={isActive || !stats.count || (auto && !canAutoPush)}>
        {busy ? <RefreshCw size={15} className="spin"/> : auto ? <Send size={15}/> : <Download size={15}/>}
        {busy ? '正在处理批次' : auto ? '核验、下载并推送' : '核验并下载'}
      </button>
    </div>
    <div className="ds-route" data-waiting={waitingForInput}>
      <div className="ds-heading"><Activity/><h2>批次进度</h2>
        <strong className="ds-signal" data-tone={tone} role="status">{flow.stage === 'idle' && stats.count ? '等待核验' : stageLabel}</strong>
      </div>
      <ol className="ds-steps" aria-label="卡密直导进度">
        {steps.map(([label, detail, done, active], index) => <li key={label} data-stage={done ? 'done' : active ? 'current' : 'idle'}
          aria-current={active && !done ? 'step' : undefined}>
          <span>{done ? <Check size={14}/> : `0${index + 1}`}</span><strong>{label}</strong><small>{detail}</small>
        </li>)}
      </ol>
      {waitingForInput ? <BlankCardStack/> : <div className="ds-assignment-note">
        <span>当前分配</span><strong>{assignment}</strong>
      </div>}
      {flow.stage !== 'idle' && <div className="ds-source">
        {flow.recordId && <b>#{flow.recordId}</b>}{flow.startedAt && <span>开始 {compactTime(flow.startedAt)}</span>}
        {flow.accounts != null && <span>{flow.accounts} 个账号</span>}
        {flow.pollElapsedSeconds != null && <span>轮询 {flow.pollAttempts || 0} 次 · {flow.pollElapsedSeconds}s / {timeout}s</span>}
      </div>}
      {polling && <div className="ds-stack">
        <progress aria-label="轮询已用时间" value={flow.pollElapsedSeconds ?? 0} max={timeout}/>
        <small>每 {CARD_RECLAIM_POLL_INTERVAL_MS / 1000} 秒查询一次。中途出现失败计数仍会继续查询，直到取齐文件或超时。</small>
      </div>}
      {flow.stage === 'ready' && flow.pushResult && !pushConfirmed && <div className="ds-note" data-tone="warning" role="status">
        推送未完全确认{verification ? ` · 已核验 ${verification.matched ?? '—'}/${verification.expected ?? '—'}` : ''}，重推前请先核对账号列表。
      </div>}
      {flow.notice && <div className="ds-note" role="status" data-tone="warning"><Clock3 size={14}/>{maskKnownCards(flow.notice, codes.split(/[\s,，]+/))}</div>}
      {flow.error && <div className="ds-note" role="alert" data-tone="danger"><TriangleAlert size={14}/>{maskKnownCards(flow.error, codes.split(/[\s,，]+/))}</div>}
      {staged && <div className="ds-stage-file">
        <small>当前文件 · {fileName || '账号 JSON'} · {payload.accounts?.length ?? '—'} 个账号</small>
        {flow.filename && fileName !== flow.filename && <small data-tone="warning">文件名与本批次下载记录不同，请先核对。</small>}
        <button className="ds-btn ds-primary" type="button" onClick={onPush} disabled={isActive}>
          <Upload size={15}/>{flow.stage === 'push' ? '正在推送' : '手动推送当前 JSON'}
        </button>
      </div>}
    </div>
  </section>;
}

function JsonImport({fileName, payload, busy, reading = false, onFiles, onFile, options, cardProxyChoice = 'json', cardGroupIds = [],
  cardCodexFingerprintMode = 'off', onCardProxyChoice, onCardGroupsChange, onCardCodexFingerprintMode, onImport, result, source}) {
  const [dragging, setDragging] = useState(false);
  const accountCount = Array.isArray(payload?.accounts) ? payload.accounts.length : 0;
  const jsonProxyCount = Array.isArray(payload?.proxies) ? payload.proxies.length : 0;
  const verification = result?.import_verification;
  return <section className="ds-sheet ds-stack ds-json" id="ds-json" tabIndex={-1}>
    <div className="ds-heading"><FileUp/><h2>账号导入</h2><small>JSON · data / bundle</small></div>
    <label className="ds-drop" data-dragging={dragging}
      onDragEnter={event => { event.preventDefault(); setDragging(true); }} onDragOver={event => event.preventDefault()}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); onFiles(event.dataTransfer.files); }}>
      <input type="file" accept="application/json,.json" multiple onChange={onFile} aria-label="选择账号 JSON 文件"/>
      <FileUp size={22}/><strong>{fileName || '选择或拖入账号 JSON'}</strong>
      <small>{accountCount ? `${accountCount} 个账号 · ${jsonProxyCount} 个代理` : '支持多文件合并'}</small>
    </label>
    {reading && <p className="ds-note" role="status">正在读取并校验 JSON，完成后再确认导入。</p>}
    {payload && <JsonImportPreview key={fileName} payload={payload} source={source}/>}
    <div className="ds-json-fields">
      <div className="ds-field"><span>代理</span>
        <AtlasSelect label="代理" value={cardProxyChoice} options={proxyOptions(options.proxies, {latency: false})}
          onChange={value => onCardProxyChoice?.(value)}/>
      </div>
      <div className="ds-field"><span>分组</span>
        <AtlasSelect label="分组" value={cardGroupIds.length === 1 ? String(cardGroupIds[0]) : cardGroupIds.length > 1 ? '__multiple__' : ''}
          onChange={value => onCardGroupsChange?.(value)} options={[
            {value: '', label: '未分组'},
            ...(cardGroupIds.length > 1 ? [{value: '__multiple__', label: `${cardGroupIds.length} 个已选分组`, disabled: true}] : []),
            ...options.groups.map(group => ({value: String(group.id), label: `${group.name ?? ''} · ${group.account_count ?? ''} 个账号`})),
          ]}/>
      </div>
      <div className="ds-field"><span>指纹</span>
        <AtlasSelect label="指纹" value={cardCodexFingerprintMode} options={fingerprintModes}
          onChange={value => onCardCodexFingerprintMode?.(value)}/>
      </div>
    </div>
    <button className="ds-btn" type="button" onClick={onImport} disabled={!payload || busy || reading}>
      <Upload size={15}/>{busy ? '处理中' : accountCount ? `导入 ${accountCount} 个账号` : '导入账号'}
    </button>
    {verification && <div role="status" className="ds-note" data-tone={verification.confirmed ? 'success' : 'warning'}>
      {verification.confirmed ? '导入已确认' : '导入未完全确认'} · 已核验 {verification.matched ?? '—'} / {verification.expected ?? '—'}
    </div>}
  </section>;
}

function ConnectionEditor({config, setConfig, adminKey, setAdminKey, onSave, onTest, busy, retryBusy, result, options, automationState}) {
  return <section className="ds-sheet ds-stack" id="ds-connect" tabIndex={-1}>
    <div className="ds-heading"><Settings2/><h2>连接配置</h2><small>后端代理 · x-api-key</small></div>
    <label className="ds-field"><span>服务地址</span><input value={config.base_url} onChange={event => setConfig({...config, base_url: event.target.value})}
      placeholder="http://127.0.0.1:8080" spellCheck={false}/></label>
    <label className="ds-field"><span>管理员密钥 {config.admin_key_set && <small>{config.admin_key_mask}</small>}</span>
      <input type="password" value={adminKey} onChange={event => setAdminKey(event.target.value)}
        placeholder={config.admin_key_set ? '留空保留现有密钥' : '输入管理员密钥'} autoComplete="off"/>
    </label>
    <div className="ds-actions">
      <SaveButton onSave={onSave} label="保存连接配置"/>
      <button type="button" className="ds-btn" onClick={onTest} disabled={busy || retryBusy}><Activity size={15}/>测试</button>
    </div>
    {result && !result.mode && !result.import_verification && <div role="status" className="ds-note" data-tone={result.ok ? 'success' : 'danger'}>
      {result.ok ? `连接成功${result.account_count == null ? '' : ` · ${result.account_count} 个账号`}` : (result.detail || `上游 HTTP ${result.upstream_status}`)}
    </div>}
    <div className="ds-source">
      <span>账号读取 {options.loaded ? '已同步' : '待同步'}</span>
      <span>代理资源 {options.proxy_service_available ? `${options.proxy_count} 个` : '待同步'}</span>
      <span>自动化 {automationState ? '已连接' : '待同步'}</span>
    </div>
  </section>;
}

function verificationReadings(verification, source) {
  const total = reportedCount(verification.expected);
  const matched = reportedCount(verification.matched);
  const remaining = total !== null && matched !== null && matched <= total ? total - matched : null;
  const confirmed = verification.confirmed === true;
  return {
    status: `上次${source}${confirmed ? '已确认' : '未确认'}`, tone: confirmed ? 'good' : 'warn',
    readings: [
      {label: '应核验数', value: total}, {label: '未确认数', value: remaining}, {label: '已核验数', value: matched, accent: true},
    ],
    scale: {label: '核验匹配占比', value: remaining === null ? null : matched, total, empty: total === 0 ? '无核验项' : '数据不全'},
  };
}

function cardsHeadingSignal(props, {canUseReclaim, canUseImport, canConfigure, cardStats}) {
  if (canUseReclaim) {
    const action = {label: '导入记录', icon: History, onClick: () => locate('ds-history'), disabled: false};
    const flow = props.cardFlow;
    // While a new record is being created, the flow may still belong to the last batch.
    const settled = ['ready', 'done', 'waiting', 'error'].includes(flow.stage);
    if (flow.stage === 'idle' || (props.cardBusy && settled)) {
      const overLimit = cardStats.count > 100;
      return {
        action, tone: overLimit ? 'warn' : 'neutral',
        status: props.cardBusy ? '处理中 · 当前输入' : overLimit ? '输入超限' : cardStats.count ? '等待核验' : '等待输入',
        ...cardInputReadings(cardStats, Array.isArray(props.cardGroupIds) ? props.cardGroupIds.length : 0),
      };
    }

    // A retry keeps the old verification while pushing. Only report a settled receipt.
    if (canUseImport && ['ready', 'done'].includes(flow.stage) && flow.pushResult?.import_verification) {
      return {action, ...verificationReadings(flow.pushResult.import_verification, '推送')};
    }
    const total = reportedCount(flow.cardCount);
    const verified = reportedCount(flow.health?.total);
    let status = settled ? '上批回执' : '批次处理中';
    if (flow.stage === 'error') status = '上批处理异常';
    else if (flow.stage === 'waiting') status = '上批待查询';
    else if (canUseImport && settled) status = flow.stage === 'ready' && !flow.pushResult ? '上批待推送' : '上批待核对';
    return {
      action, status, tone: flow.stage === 'error' || flow.stage === 'waiting' || (canUseImport && settled) ? 'warn' : 'neutral',
      readings: [
        {label: '批次张数', value: total}, {label: '核验张数', value: verified},
        {label: '下载文件', value: reportedCount(flow.downloaded)},
      ],
      scale: {label: '批次核验占比', value: verified, total, empty: settled ? '数据不全' : '等待核验'},
    };
  }

  if (canUseImport) {
    const action = {label: '导入区域', icon: FileUp, onClick: () => locate('ds-json'), disabled: false};
    const verification = props.result?.import_verification;
    if (verification) return {action, ...verificationReadings(verification, '导入')};
    const {count, total, stale} = groupReading(props.options, props.cardGroupIds);
    return {
      action, status: stale ? `${stale} 个分组待核对` : props.payload ? '当前文件' : '等待选择文件', tone: stale ? 'warn' : 'neutral',
      readings: [
        {label: '文件账号', value: Array.isArray(props.payload?.accounts) ? props.payload.accounts.length : null},
        {label: '文件代理', value: Array.isArray(props.payload?.proxies) ? props.payload.proxies.length : null},
        {label: total == null ? '配置分组' : '已选分组', value: count},
      ],
      scale: {label: '分组选中占比', value: count, total, empty: total == null ? '尚未同步' : '暂无分组'},
    };
  }

  return {
    status: canConfigure ? '仅连接配置' : '无可用权限', tone: 'warn',
    action: {label: '连接配置', icon: Settings2, onClick: () => { if (canConfigure) locate('ds-connect'); }, disabled: !canConfigure},
    readings: [
      {label: '卡密核验', value: '未授权'}, {label: '文件导入', value: '未授权'},
      {label: '连接配置', value: canConfigure ? '可用' : '未授权'},
    ],
    scale: {label: '功能可用范围', value: canConfigure ? 1 : 0, total: 3, empty: '暂无权限'},
  };
}

function CardsWorkspace(props) {
  const {canConfigure, canUseReclaim, canUseImport, config, options, optionsBusy, onLoadOptions,
    cardFlow, cardBusy, cardMode, cardCodes, onCardCodes, onCardMode, redeemConfig, setRedeemConfig, onSaveRedeem,
    payload, fileName, busy, onRunCardImport, onPushCards, cardProxyChoice = 'json', cardGroupIds = [], cardCodexFingerprintMode = 'off',
    onCardProxyChoice, onCardCodexFingerprintMode, onCardToggleGroup, cardHistory, cardHistoryFilter, onCardHistoryFilter,
    cardHistoryPage, cardHistoryPageSize, onCardHistoryPage, onCardHistoryPageSize, cardHistoryBusy, cardHistoryActions,
    onRefreshCardHistory, onRetryCardHistory, onDeleteCardHistory, onCopyCardCode} = props;
  const proxyLabel = cardProxyChoice === 'json' ? 'JSON 自带代理' : cardProxyChoice === 'none' ? '不绑定代理'
    : options.proxies.find(proxy => `proxy:${proxy.id}` === cardProxyChoice)?.name || '固定代理待同步';
  const fingerprint = fingerprintModes.find(item => item.value === cardCodexFingerprintMode)?.label || '未配置';
  const assignment = `${proxyLabel} · ${cardGroupIds.length ? `${cardGroupIds.length} 个分组` : '未分组'} · 指纹${fingerprint}`;
  return <AtlasProvider className="dispatch-studio ds-cards">
    <div className="ds-context">
      <div className="ds-inline">
        {canConfigure ? <>
          <span className="ds-signal" data-tone={config.admin_key_set ? 'success' : 'neutral'}>
            {config.admin_key_set ? '已配置密钥' : '待配置密钥'}</span>
          <span>{config.base_url || '未设置服务地址'}</span>
          {options.loaded && <small>代理 {options.proxy_count ?? '—'} · 分组 {options.group_count ?? '—'}</small>}
        </> : <span className="ds-signal">使用服务端配置</span>}
      </div>
      <div className="ds-actions">
        {canUseImport && <Jump to="ds-json">{payload ? '当前 JSON' : '账号导入'}</Jump>}
        {canConfigure && <Jump to="ds-connect">连接配置</Jump>}
        <IconButton label="刷新 Sub2API 状态" onClick={onLoadOptions} disabled={optionsBusy || !config.admin_key_set}>
          <RefreshCw size={15} className={optionsBusy ? 'spin' : ''}/></IconButton>
      </div>
    </div>
    {canUseReclaim && <>
      <Sub2ApiCardImportPanel redeemConfig={redeemConfig} setRedeemConfig={setRedeemConfig} onSaveRedeem={onSaveRedeem}
        codes={cardCodes} onCodes={onCardCodes} stats={props.cardStats} mode={cardMode} onMode={onCardMode} busy={cardBusy} importing={busy}
        flow={cardFlow} payload={props.jsonSource ? null : payload} fileName={fileName} canAutoPush={Boolean(config.admin_key_set && canUseImport)}
        importEnabled={canUseImport} canConfigure={canConfigure} onRun={onRunCardImport} onPush={onPushCards} assignment={assignment}/>
      {/* 卡密页不再展示账号导入分配器；定时自动化页仍保留。 */}
    </>}
    {(canUseImport || canConfigure) && <div className="ds-duo">
      {canUseImport && <JsonImport fileName={fileName} payload={payload} busy={busy || cardBusy} reading={props.jsonReading} onFiles={props.onFiles} onFile={props.onFile}
        options={options} cardProxyChoice={cardProxyChoice} cardGroupIds={cardGroupIds} cardCodexFingerprintMode={cardCodexFingerprintMode}
        onCardProxyChoice={onCardProxyChoice} onCardGroupsChange={props.onCardGroupsChange} onCardCodexFingerprintMode={onCardCodexFingerprintMode}
        onImport={props.onImport} result={props.result} source={props.jsonSource}/>}
      {canConfigure && <ConnectionEditor config={config} setConfig={props.setConfig} adminKey={props.adminKey} setAdminKey={props.setAdminKey}
        onSave={props.onSave} onTest={props.onTest} busy={busy} retryBusy={props.retryBusy} result={props.result}
        options={options} automationState={props.automationState}/>}
    </div>}
    {canUseImport && <JsonImportJournal records={props.jsonImportHistory} stored={props.jsonHistoryStored}/>}
    {canUseReclaim && <CardImportHistoryPanel data={cardHistory} filter={cardHistoryFilter} onFilter={onCardHistoryFilter}
      page={cardHistoryPage} pageSize={cardHistoryPageSize} onPage={onCardHistoryPage} onPageSize={onCardHistoryPageSize}
      busy={cardHistoryBusy} actions={cardHistoryActions} onRefresh={onRefreshCardHistory} onRetry={onRetryCardHistory}
      onDelete={onDeleteCardHistory} onCopyCode={onCopyCardCode}/>}
    {!canUseReclaim && !canUseImport && !canConfigure && <DispatchEmpty kind="denied" title="当前账号没有可用的导入权限"/>}
  </AtlasProvider>;
}

function PlanEditor({automation, monitorReady, onAutomationChange, onToggleAutomation, toggleBusy, readiness, onConfigure}) {
  const setNumber = (key, value, min, max) => onAutomationChange(current => ({...current,
    [key]: Math.max(min, Math.min(max, Number(value) || min)),
  }));
  return <section className="ds-sheet ds-stack ds-plan" id="ds-plan" tabIndex={-1}>
    <div className="ds-heading"><TimerReset/><h2>运行计划</h2><small>开关立即生效，其余设置保存后生效</small></div>
    <div className="ds-between ds-toggle">
      <div><strong>开启定时自动化</strong><small>
        {automation.enabled ? '已开启 · 自动检测 401 / 掉授权账号，优先续期，失败则用本地登录原地复活' : '自动检测 401 / 掉授权账号，按间隔执行登录一键复活'}
      </small></div>
      <AtlasSwitch label="开启定时自动化" checked={!!automation.enabled}
        disabled={toggleBusy || (!automation.enabled && !monitorReady)}
        onChange={value => onToggleAutomation?.(value)}/>
    </div>
    {!monitorReady && <div className="ds-note" data-tone="warning">请先保存管理员密钥。
      <button className="ds-link" type="button" onClick={onConfigure}>前往设置<ArrowUpRight size={13}/></button>
    </div>}
    <label className="ds-number"><span>检查间隔</span>
      <input type="number" min="10" max="86400" value={automation.interval_seconds}
        onChange={event => setNumber('interval_seconds', event.target.value, 10, 86400)} inputMode="numeric"/>秒</label>
    <div className="ds-segments" role="group" aria-label="常用检查间隔">
      {[60, 300, 900, 3600].map(seconds => <button type="button" aria-pressed={Number(automation.interval_seconds) === seconds}
        key={seconds} onClick={() => onAutomationChange(current => ({...current, interval_seconds: seconds}))}>
        {intervalLabel(seconds)}</button>)}
    </div>
    <label className="ds-number"><span>单个账号复活次数上限</span>
      <input type="number" min="1" max="20" value={automation.max_reclaim_attempts ?? 3}
        onChange={event => setNumber('max_reclaim_attempts', event.target.value, 1, 20)} inputMode="numeric"/>次</label>
    <small>达到上限后停止提交，并保留逐账号原因。</small>
    <label className="ds-check"><input type="checkbox" checked={automation.revive_on_401 !== false}
      onChange={event => { const checked = event.target.checked; onAutomationChange(current => ({...current, revive_on_401: checked})); }}/>
      <span><strong>自动复活 401 / error 账号</strong><small>仅处理凭证齐全的掉授权账号；原地更新保留分组与代理。</small></span>
    </label>
    <div className="ds-checklist" aria-label="自动复活条件">{readiness.slice(0, 1).map(item =>
      <span className="ds-inline" data-tone={item.ready ? 'success' : 'warning'} key={item.label}>
        {item.ready ? <Check size={13}/> : <AlertCircle size={13}/>}{item.label}{!item.ready && '待配置'}
      </span>)}</div>
  </section>;
}

function MonitorSnapshot({options, automationState}) {
  const monitor = options.monitor || {};
  const platforms = Array.isArray(monitor.platforms) ? monitor.platforms : [];
  const maxCount = Math.max(1, ...platforms.map(item => Number(item.count || 0)));
  const facts = [
    ['账号总量', monitor.total_accounts], ['可调度', monitor.schedulable_accounts], ['不可调度', monitor.unschedulable_accounts],
    ['账号异常', monitor.error_accounts, 'danger'], ['7 日内到期', monitor.expiring_accounts, 'warning'],
    ['限流 / 过载', monitor.rate_limited_accounts, 'warning'], ['活跃代理', monitor.active_proxies],
    ['代理异常', monitor.unhealthy_proxies, 'danger'], ['待复活', automationState?.last_result?.revive_summary?.candidates ?? automationState?.pending_card_codes?.length],
  ];
  return <section className="ds-sheet ds-snapshot">
    <div className="ds-heading"><Gauge/><h2>监控快照</h2><small>{monitor.fetched_at ? compactTime(monitor.fetched_at) : '尚未同步'}</small></div>
    <dl className="ds-facts">{facts.map(([label, value, tone]) => <div key={label}>
      <dt>{label}</dt><dd data-tone={value > 0 ? tone : undefined}>{value ?? '—'}</dd>
    </div>)}</dl>
    <h3>平台分布 <small>{platforms.length ? `${platforms.length} 个平台` : ''}</small></h3>
    {platforms.length ? platforms.slice(0, 5).map(item => <div className="ds-platform" key={item.platform}>
      <b>{item.platform}</b><i aria-hidden="true"><span style={{width: `${Number(item.count || 0) / maxCount * 100}%`}}/></i>
      <span>{item.count}{item.errors ? ` / ${item.errors} 异常` : ''}</span>
    </div>) : <div className="ds-snapshot-empty" role="status"><AtlasBlank kind="snapshot" size={124}/><p>暂无账号数据</p></div>}
  </section>;
}

function AutomationActivity({automationState, options, optionsBusy, onManualReclaim, retryBusy, onOpenRevive}) {
  const runHistory = Array.isArray(automationState?.run_history) ? [...automationState.run_history].reverse() : [];
  const monitor = options.monitor || {};
  const errors = Array.isArray(monitor.recent_errors) ? monitor.recent_errors : [];
  const [more, setMore] = useState(false);
  const [confirmAccount, setConfirmAccount] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const closeConfirm = () => { if (!confirming) setConfirmAccount(null); };
  const confirmRevive = async () => {
    const account = confirmAccount;
    if (!account || confirming) return;
    setConfirming(true);
    try {
      // 先提交当前账号的复活任务，接口受理后再切到工作台查看实时日志。
      await onManualReclaim?.(account);
    } finally {
      onOpenRevive?.();
      setConfirming(false);
      setConfirmAccount(null);
    }
  };
  const confirmCardCode = String(confirmAccount?.card_code || '').trim();
  const confirmName = confirmAccount ? maskKnownCards(confirmAccount.name || '当前账号', [confirmCardCode]) : '';
  const confirmError = confirmAccount ? maskKnownCards(confirmAccount.error || '未返回错误摘要', [confirmCardCode]) : '';
  return <div className="ds-activity">
    <MonitorSnapshot options={options} automationState={automationState}/>
    <section className="ds-sheet" id="ds-runs" tabIndex={-1}>
      <div className="ds-heading"><History/><h2>运行记录</h2><small>{runHistory.length} 条</small></div>
      {runHistory.length ? <ol className="ds-timeline">
        {(more ? runHistory : runHistory.slice(0, 6)).map((entry, index) => {
          const revive = isReviveResult(entry);
          const model = revive ? null : normalizeSub2ApiRecoveryResult(entry);
          const failed = entry.status === 'error';
          const tone = failed ? 'danger' : revive
            ? (entry.outcome === 'revived' ? 'success' : entry.outcome === 'no_401' ? 'neutral' : 'warning')
            : model.outcomeMeta.tone;
          return <li key={`${entry.run_at}-${index}`}>
            <div className="ds-between">
              <strong className="ds-signal" data-tone={tone}>
                {failed ? '执行失败' : revive ? reviveOutcomeLabel(entry) : model.outcomeMeta.label}
              </strong><time>{compactTime(entry.run_at)}</time>
            </div>
            <small>{failed ? entry.error || (revive ? entry.recovery_message : model.recoveryMessage)
              : revive ? (entry.recovery_message || `扫描 ${entry.scanned_accounts ?? '—'} · 401 ${entry.accounts_401 ?? '—'} · 续期 ${entry.revive_summary?.refreshed ?? 0} · 登录复活 ${entry.revive_summary?.started ?? 0}`)
              : `${model.importMeta.label} · 扫描 ${entry.scanned_accounts ?? '—'} · 401 ${entry.accounts_401 ?? '—'} · 下载 ${model.summary.downloaded}`}</small>
          </li>;
        })}
      </ol> : <DispatchEmpty kind="activity" size={128} title="暂无运行记录">执行检查后在这里核对 401 检测与复活结果。</DispatchEmpty>}
      {runHistory.length > 6 && <button className="ds-link" type="button" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? '仅看最近 6 条' : '展开全部记录'}<ChevronDown size={14}/>
      </button>}
    </section>
    <section className="ds-sheet" id="ds-alerts" tabIndex={-1}>
      <div className="ds-heading"><AlertCircle/><h2>最近账号异常</h2><small>{errors.length} 条</small></div>
      {errors.length ? <ul>{errors.map(account => {
        const cardCode = String(account.card_code || '').trim();
        const canReclaim = Boolean(account.id && onManualReclaim);
        return <li className="ds-line" key={account.id || account.name} data-tone="danger">
          <TriangleAlert size={15}/><div><strong>{maskKnownCards(account.name, [cardCode])}</strong>
            <small>{account.platform} · {maskKnownCards(account.error, [cardCode])}</small></div>
          <div><b>{account.is_401 ? '401' : account.status}</b>{canReclaim && <button className="ds-btn" type="button"
            onClick={() => setConfirmAccount(account)} disabled={retryBusy || confirming} title={`一键复活 ${maskKnownCards(account.name, [cardCode])}`}>
            {retryBusy || confirming ? <RefreshCw size={12} className="spin"/> : <KeyRound size={12}/>}一键复活</button>}</div>
        </li>;
      })}</ul> : <DispatchEmpty busy={optionsBusy} kind={options.monitor ? 'alerts' : 'snapshot'} size={128}
        title={options.monitor ? '暂无近期异常明细' : '尚未读取账号状态'}/>}
    </section>
    <AtlasConfirm open={Boolean(confirmAccount)} title="确认一键复活" confirmText={confirming ? '正在提交…' : '确认并跳转'}
      description={confirmAccount ? `将为账号「${confirmName}」提交一键复活。当前状态：${confirmAccount.is_401 ? '401' : confirmAccount.status || '异常'}；检测摘要：${confirmError}。确认后会进入一键复活工作台，并在受理后显示实时日志。流程会优先尝试续期，失败后再走本地登录复活。`
        : ''} onCancel={closeConfirm} onConfirm={confirmRevive}/>
  </div>;
}

function AutomationWorkspace({config, options, optionsBusy, proxyChoice, groupIds, codexFingerprintMode, onCodexFingerprintMode,
  automation, automationState, automationRetryResult, automationBusy, onAutomationChange, onSaveAutomation, onToggleAutomation,
  onRunAutomation, onRetryAutomation, onLoadOptions, onProxyChoice, onToggleGroup, reclaimResult, canUseReclaim, reclaimBusy,
  busy, retryBusy, onReclaim401, onRetry401, onManualReclaim, onSectionChange, onOpenRevive}) {
  const monitorReady = Boolean(config.admin_key_set);
  const selectedProxy = options.proxies.find(proxy => `proxy:${proxy.id}` === proxyChoice);
  const fingerprint = fingerprintModes.find(mode => mode.value === codexFingerprintMode);
  const readiness = [
    {label: '管理员密钥', ready: monitorReady}, {label: '固定代理', ready: Boolean(selectedProxy)},
    {label: '导入分组', ready: groupIds.length > 0}, {label: `指纹策略 · ${fingerprint?.label || '透传'}`, ready: Boolean(fingerprint)},
  ];
  const missing = readiness.filter(item => !item.ready).length;
  const automationDisplayResult = automationRetryResult || automationState?.last_result;
  const model = normalizeSub2ApiRecoveryResult(automationDisplayResult);
  const nextRun = automation.enabled && automationState?.last_run
    ? new Date(new Date(automationState.last_run).getTime() + Number(automation.interval_seconds || 0) * 1000) : null;
  const [action, setAction] = useState('');
  const [retrySource, setRetrySource] = useState('');
  const retry = async (source, callback) => {
    setRetrySource(source);
    try { await callback(); } finally { setRetrySource(''); }
  };
  return <AtlasProvider className="dispatch-studio ds-automation">
    <section className="ds-clock ds-sheet" aria-label="执行时间与状态">
      <div className="ds-time-path">
        <div><span>最近运行</span><strong>{automationState?.last_run ? compactTime(automationState.last_run) : '未记录'}</strong></div>
        <div><span>当前间隔</span><strong>{intervalLabel(automation.interval_seconds)}</strong></div>
        <div><span>预计下次 · 按当前设置</span><strong>{!automation.enabled ? '未开启' : nextRun && !Number.isNaN(nextRun.getTime()) ? compactTime(nextRun) : '等待首次运行'}</strong></div>
      </div>
      <div className="ds-clock-tools">
        <div className="ds-inline" role="status"><b className="ds-signal" data-tone={automation.enabled ? 'success' : 'neutral'}>
          {automation.enabled ? '定时自动化已开启 · 自动执行中' : '定时自动化已关闭'}</b>
          <b className="ds-signal" data-tone={automationState?.last_error ? 'danger' : automationDisplayResult ? model.outcomeMeta.tone : 'neutral'}>
            {automationState?.last_error ? '最近执行异常' : automationDisplayResult ? model.outcomeMeta.label : '暂无运行结果'}</b>
          <span>自动复活 · {automation.enabled && automation.revive_on_401 !== false ? '401 / error 优先续期，失败登录复活' : '未启用 401 自动复活'}</span>
        </div>
        <div className="ds-actions"><Jump to="ds-runs">运行记录</Jump><Jump to="ds-alerts">账号异常</Jump></div>
      </div>
      {automationState?.last_error && <div role="alert" className="ds-note" data-tone="danger"><TriangleAlert size={15}/>{automationState.last_error}</div>}
    </section>
    <div className="ds-editors">
      <PlanEditor automation={automation} monitorReady={monitorReady} onAutomationChange={onAutomationChange}
        onToggleAutomation={onToggleAutomation} toggleBusy={automationBusy} readiness={readiness}
        onConfigure={() => onSectionChange?.('config')}/>
      <AssignmentEditor scheduled options={options} optionsBusy={optionsBusy} onLoadOptions={onLoadOptions}
        proxyChoice={proxyChoice} groupIds={groupIds} codexFingerprintMode={codexFingerprintMode}
        onProxyChoice={onProxyChoice} onCodexFingerprintMode={onCodexFingerprintMode} onToggleGroup={onToggleGroup}/>
    </div>
    <div className="ds-save-line">
      <div className="ds-inline"><ShieldCheck size={16}/><span>立即检查使用已保存的策略。修改后请先保存。</span></div>
      <div className="ds-actions">
        {canUseReclaim && onOpenRevive && <button type="button" className="ds-btn" onClick={onOpenRevive}>
          <KeyRound size={15}/>打开一键复活
        </button>}
        <button type="button" className="ds-btn" onClick={() => { setAction('run'); onRunAutomation(); }} disabled={automationBusy || !automation.enabled}>
          <RefreshCw size={15} className={automationBusy && action === 'run' ? 'spin' : ''}/>{automationBusy && action === 'run' ? '检查中' : '立即检查'}
        </button>
        <button type="button" className="ds-btn ds-primary" onClick={() => { setAction('save'); onSaveAutomation(); }} disabled={automationBusy}>
          <Save size={15}/>{automationBusy && action === 'save' ? '保存中' : '保存策略'}
        </button>
      </div>
    </div>
    {(reclaimResult || automationDisplayResult) && <div className="ds-duo">
      {reclaimResult && <section className="ds-sheet">
        <div className="ds-heading"><KeyRound/><h2>手动找回结果</h2></div>
        <div className="ds-source"><span>扫描 {reclaimResult.scanned_accounts ?? '—'}</span><span>401 {reclaimResult.accounts_401 ?? '—'}</span>
          <span>提交 {reclaimResult.card_code_count ?? '—'}</span><span>跳过 {reclaimResult.skipped_non_401 ?? '—'}</span></div>
        <RecoveryReceipt model={normalizeSub2ApiRecoveryResult(reclaimResult)} showImport busy={reclaimBusy || retryBusy}
          retrying={retryBusy && retrySource === 'direct'} onRetry={onRetry401 && (() => retry('direct', onRetry401))}
          testId="sub2api-recovery-result"/>
      </section>}
      {automationDisplayResult && <section className="ds-sheet">
        <div className="ds-heading"><TimerReset/><h2>{automationRetryResult ? '自动化重试结果' : '最近自动化结果'}</h2></div>
        {isReviveResult(automationDisplayResult) ? <>
          <div className="ds-source"><span>扫描 {automationDisplayResult.scanned_accounts ?? '—'}</span>
            <span>401 {automationDisplayResult.accounts_401 ?? '—'}</span>
            <span>候选 {automationDisplayResult.revive_candidates ?? '—'}</span></div>
          <ReviveReceipt result={automationDisplayResult} testId="sub2api-automation-result"/>
        </> : <>
          <div className="ds-source"><span>扫描 {model.source?.scanned_accounts ?? '—'}</span><span>401 {model.source?.accounts_401 ?? '—'}</span></div>
          <RecoveryReceipt model={model} showImport busy={automationBusy || retryBusy} retrying={retryBusy && retrySource === 'automation'}
            onRetry={onRetryAutomation && (() => retry('automation', onRetryAutomation))} testId="sub2api-automation-result"/>
        </>}
      </section>}
    </div>}
    <AutomationActivity automationState={automationState} options={options} optionsBusy={optionsBusy}
      onManualReclaim={onManualReclaim} retryBusy={retryBusy} onOpenRevive={onOpenRevive}/>
    <div className="ds-actions"><Jump back to="ds-plan">返回运行计划</Jump></div>
  </AtlasProvider>;
}

export default function Sub2ApiView(props) {
  const {section = 'cards', onSectionChange, renderHeading, canUseReclaim = true, canUseImport = true, canConfigure = true, canMigrate = false, request, notify,
    accountsData, accountFilters, onAccountFiltersChange, accountBusy, accountError, accountActions, testedAccounts,
    accountRefresh, onLoadAccounts, onRefreshAllAccounts, onTestAccount, onDeleteAccount, onCopyAccountName,
    onOpenRevive} = props;
  const activeSection = normalizeSub2ApiSection(section);
  const [review, setReview] = useState(null);
  const [loginPrefill, setLoginPrefill] = useState(null);
  const reviewing = canUseImport && activeSection === 'login-batch' && !!review;
  useEffect(() => { if (!reviewing) setReview(null); }, [reviewing]);
  const openLogin = emails => {
    if (!canUseImport || !emails.length || !onSectionChange) return;
    setLoginPrefill([...emails]);
    onSectionChange('login-batch');
  };
  const openReview = rows => {
    if (!canUseImport || !rows.length || !onSectionChange) return;
    setReview(rows);
    onSectionChange('login-batch');
  };
  const cardStats = activeSection === 'cards' && canUseReclaim ? cardInputStats(props.cardCodes) : null;
  const cards = {canConfigure, canUseImport, canUseReclaim, cardStats};
  const signal = activeSection === 'cards' && renderHeading ? cardsHeadingSignal(props, cards) : null;
  return <>
    {activeSection === 'cards' && renderHeading?.(signal)}
    <section className="sub2api-view atlas-sub2api-shell">
    <nav className="ds-section-nav" aria-label="Sub2API 子菜单">
      <Layers3 size={16}/><span>切换功能</span>
      <AtlasSelect label="Sub2API 功能" value={activeSection} onChange={value => onSectionChange?.(value)}
        options={SUB2API_SECTIONS.filter(item => !item.adminOnly || canMigrate).map(({value, shortLabel}) => ({value, label: shortLabel}))}/>
    </nav>
    {activeSection === 'cards' && <CardsWorkspace {...props} {...cards}/>}
    {activeSection === 'automation' && (canConfigure ? <AutomationWorkspace {...props} canUseReclaim={canUseReclaim}/> :
      <AtlasProvider className="dispatch-studio"><DispatchEmpty kind="denied" title="自动化功能需要管理员权限">
        请使用管理员账号配置 401 定时找回与自动导入。
      </DispatchEmpty></AtlasProvider>)}
    {activeSection === 'accounts' && <AtlasProvider className="dispatch-studio ds-accounts account-desk">
      {canConfigure ? <Sub2ApiAccountsPanel data={accountsData} filters={accountFilters}
        onFiltersChange={patch => onAccountFiltersChange({...accountFilters, ...patch})} busy={accountBusy} error={accountError}
        actions={accountActions} tested={testedAccounts} refreshProgress={accountRefresh} configured={Boolean(props.config.admin_key_set)}
        onConfigure={() => onSectionChange?.('config')} onRefresh={onRefreshAllAccounts} onReload={() => onLoadAccounts()}
        onTest={onTestAccount} onDelete={onDeleteAccount} onCopyName={onCopyAccountName}
        onPage={page => onLoadAccounts({page, pageSize:accountsData.page_size})}
        onPageSize={(pageSize, page) => onLoadAccounts({page, pageSize})}/>
        : <DispatchEmpty kind="denied" title="账号列表需要管理员权限">当前账号只允许执行授权范围内的导入操作。</DispatchEmpty>}
    </AtlasProvider>}
    {activeSection === 'config' && <div className="sub2api-section-shell atlas-sub2api-settings-shell"><ConfigPanel request={request} notify={notify} canConfigure={canConfigure}
      initialConfig={props.config} onSaveConnection={props.onSaveConnection} connectionLocked={props.connectionLocked}/></div>}
    {(activeSection === 'login' || activeSection === 'login-batch') && <LoginPanel request={request} notify={notify}
      mode={activeSection} onSectionChange={onSectionChange}
      review={reviewing ? review : null} prefill={loginPrefill}/>}
    {activeSection === 'migration' && (canMigrate ? <GptMigrationPanel request={request} notify={notify} onPrepareJsonFiles={canUseImport ? props.onPrepareJsonFiles : null}/> :
      <AtlasProvider className="dispatch-studio"><DispatchEmpty kind="denied" title="授权与转换需要管理员权限">请使用管理员账号访问该工作台。</DispatchEmpty></AtlasProvider>)}
    {(activeSection === 'vault' || reviewing) && <VaultPanel request={request} notify={notify} hidden={reviewing} canAdd={canMigrate} canReveal={canMigrate}
      onReview={canUseImport && onSectionChange ? openReview : null}
      onLogin={canUseImport && onSectionChange ? openLogin : null} onSectionChange={onSectionChange}/>}
    {activeSection === 'activity' && <div className="sub2api-section-shell atlas-sub2api-activity-shell"><ActivityLogPanel request={request}/></div>}
    </section>
  </>;
}
