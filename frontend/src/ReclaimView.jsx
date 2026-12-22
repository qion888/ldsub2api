import React, {useEffect, useId, useMemo, useState} from 'react';
import {
  Activity, AlertCircle, Check, ChevronDown, Download, KeyRound, ReceiptText, Search, X,
  RefreshCw, Save, ShieldCheck, TriangleAlert, Upload, Zap,
} from './AtlasGlyphs.jsx';
import {AtlasPagination, AtlasProvider} from './atlas.js';
import {clampProductPage, productPageCount} from './productPagination.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import {normalizeSub2ApiRecoveryResult} from './sub2apiRecoveryModel.js';
import {reviveReceiptModel, reviveSignal, reviveStateMeta, selectableReviveEmails} from './reviveModel.js';
import ReviveTaskLog from './ReviveTaskLog.jsx';
import './dispatchStudio.css';
import './blankServiceStates.css';

// Shared by the two intake desks. Never use the display string as a request or clipboard value.
export function maskedCard(code) {
  const value = String(code ?? '').trim();
  return value.length > 6 ? `•••• ${value.slice(-4)}` : '••••';
}

export function maskKnownCards(text, codes) {
  let display = String(text ?? '');
  for (const code of codes) {
    if (code && display.includes(code)) display = display.replaceAll(code, () => maskedCard(code));
  }
  return display;
}

export function cardInputStats(codes) {
  const entries = codes.split(/[\s,，]+/).filter(Boolean);
  const count = new Set(entries).size;
  return {count, duplicates: entries.length - count};
}

// The two intake desks share the same input rules. Never infer a receipt from this draft.
export function cardInputReadings({count, duplicates}, groups) {
  const total = count + duplicates;
  return {
    readings: [
      {label: '输入总数', value: total},
      groups === undefined ? {label: '重复张数', value: duplicates} : {label: '已选分组', value: groups},
      {label: '去重张数', value: count, accent: true},
    ],
    scale: {label: '去重保留占比', value: count, total, empty: '等待输入'},
  };
}

export function reportedCount(value) {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function DispatchEmpty({kind, size = 152, title, children = null, busy = false}) {
  return <div className="ds-empty" role="status">
    <div className="ds-empty-art" style={{width: size}} aria-hidden="true">
      {busy ? <RefreshCw className="spin" size={22}/> : <AtlasBlank kind={kind} size={size}/>}
    </div>
    <strong>{title}</strong>{children && <div>{children}</div>}
  </div>;
}

export function SaveButton({onSave, label, children = '保存'}) {
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await onSave(); } finally { setSaving(false); }
  };
  return <button className="ds-btn" type="button" onClick={save} disabled={saving} aria-label={saving ? '保存中' : label}>
    {saving ? <RefreshCw size={15} className="spin"/> : <Save size={15}/>}{saving ? '保存中' : children}
  </button>;
}

export function ServiceAddress({label, config, setConfig, onSave, canConfigure = true, children = null}) {
  const id = useId();
  return <div className="ds-field">
    <div className="ds-between"><label htmlFor={id}>{label}</label>{children}</div>
    <div className="ds-service">
      <input id={id} value={config.base_url} onChange={event => setConfig({...config, base_url: event.target.value})}
        placeholder="https://" disabled={!canConfigure} spellCheck={false} inputMode="url"/>
      {canConfigure && <SaveButton onSave={onSave} label={`保存${label}`}>保存地址</SaveButton>}
    </div>
  </div>;
}

export function CardCodeField({codes, onCodes, stats, testId = undefined, rows = 5}) {
  const id = useId();
  const {count, duplicates} = stats;
  return <div className="ds-field ds-codes">
    <div className="ds-between"><label htmlFor={id}>卡密列表</label>
      <span className="ds-count" data-tone={count > 100 ? 'danger' : undefined} aria-live="polite">
        {duplicates > 0 && `已去重 ${duplicates} 张 · `}<b>{count}</b> / 100
      </span>
    </div>
    <textarea id={id} data-testid={testId} value={codes} onChange={event => onCodes(event.target.value)}
      autoComplete="off" autoCapitalize="off" spellCheck={false} rows={rows} placeholder="每行输入一个卡密"
      aria-describedby={`${id}-hint`} aria-invalid={count > 100}/>
    <small id={`${id}-hint`} data-tone={count > 100 ? 'danger' : undefined}>
      {count > 100 ? `超出 ${count - 100} 张，请分批处理。` : '支持换行、空格或逗号分隔，提交时自动去重。'}
    </small>
  </div>;
}

function recoveryCount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
}

function ReceiptFigures({items}) {
  return <dl className="ds-figures">{items.map(([label, value, tone]) =>
    <div key={label}><dt>{label}</dt><dd data-tone={tone}>{value ?? '—'}</dd></div>)}</dl>;
}

function FailureList({failures}) {
  const [expanded, setExpanded] = useState(false);
  return <div className="ds-failures">
    <div className="ds-between"><strong>待处理明细</strong><small>{failures.length} 条</small></div>
    <ul>{(expanded ? failures : failures.slice(0, 20)).map((failure, index) => {
      const retryable = Boolean(failure.retryable);
      const limited = ['attempt_limit', 'attempts_exhausted'].includes(String(failure.failure_bucket || failure.status || '').toLowerCase());
      const subject = failure.card_code ? maskedCard(failure.card_code) : failure.order_no || failure.name || `项目 ${index + 1}`;
      const reason = failure.reason || failure.message || '未返回具体原因';
      return <li className="ds-line" key={index} data-tone={retryable ? 'warning' : 'danger'}>
        {retryable ? <RefreshCw size={14}/> : <TriangleAlert size={14}/>}
        <div><strong>{subject}</strong><small>{maskKnownCards(reason, [failure.card_code])}
          {failure.provider_status ? ` · HTTP ${failure.provider_status}` : ''}</small></div>
        <span>{retryable ? '可重试' : limited ? '已达上限' : '无法找回'}</span>
      </li>;
    })}</ul>
    {failures.length > 20 && <button type="button" className="ds-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? '仅显示前 20 条' : `展开其余 ${failures.length - 20} 条`}<ChevronDown size={13}/>
    </button>}
  </div>;
}

// The caller owns the retry target: legacy codes, a direct scan, or the automation result.
export function RecoveryReceipt({model, busy, onRetry, retrying, showImport = false, testId}) {
  const {summary, failures, retryCodes, retryAvailable, outcomeMeta, importMeta} = model;
  const unrecoverable = recoveryCount(summary.unreclaimable) + recoveryCount(summary.not_owned) + recoveryCount(summary.skipped);
  const failed = recoveryCount(summary.failed) || retryCodes.length;
  const codes = [...retryCodes, ...failures.map(item => item.card_code)];
  const hasReport = model.outcome !== 'error' || failures.length || failed || unrecoverable || model.updated || model.noAction || summary.downloaded;
  return <section className="ds-receipt" data-testid={testId}>
    <div className="ds-between">
      <div role="status">
        <strong className="ds-signal" data-tone={outcomeMeta.tone}>{outcomeMeta.label}</strong>
        {model.recoveryMessage !== outcomeMeta.label && <p>{maskKnownCards(model.recoveryMessage, codes)}</p>}
      </div>
      {retryAvailable && onRetry && <button type="button" className="ds-btn" disabled={busy} onClick={onRetry}
        title={`仅重新提交 ${retryCodes.length} 个可重试项目`}>
        <RefreshCw size={14} className={retrying ? 'spin' : ''}/>{retrying ? '重新找回中' : `重新找回（${retryCodes.length}）`}
      </button>}
    </div>
    {hasReport ? <ReceiptFigures items={[
      ['已更新', model.updated, model.updated ? 'success' : undefined], ['本来正常', model.noAction],
      ['无法找回', unrecoverable, unrecoverable ? 'danger' : undefined], ['失败', failed, failed ? 'warning' : undefined],
      ['已下载', recoveryCount(summary.downloaded)],
    ]}/> : null}
    {showImport && <div className="ds-note" data-tone={importMeta.tone}><Upload size={15}/>
      <span>{importMeta.label}{model.importError && `：${maskKnownCards(model.importError, codes)}`}</span></div>}
    {failures.length ? <FailureList failures={failures}/> : model.recoveryOk && !failed && !unrecoverable
      ? <small className="ds-inline"><Check size={14}/>没有需要人工处理的找回项目</small>
      : <small>{model.outcome === 'pending' ? '等待任务完成后查看明细。' : '服务未返回逐项失败明细。'}</small>}
  </section>;
}

function LegacyRecoveryResult({result, busy, onRetry, retrying}) {
  const modelInput = result && !result.result
    && (Array.isArray(result.all_tasks) || result.failed !== undefined || result.unreclaimable !== undefined)
    ? {...result, result}
    : result;
  const model = normalizeSub2ApiRecoveryResult(modelInput);
  return <RecoveryReceipt model={model} busy={busy} retrying={retrying}
    onRetry={onRetry && (() => onRetry(model))} testId="legacy-recovery-result"/>;
}

function DownloadTask({task, index, onDownload}) {
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try { await onDownload(task); } finally { setDownloading(false); }
  };
  const label = task.card_code ? maskedCard(task.card_code) : task.order_no || `任务 ${index + 1}`;
  const message = task.message || task.status || '处理中';
  return <li className="ds-line">
    <b className="ds-serial">{String(index + 1).padStart(2, '0')}</b>
    <div><strong>{label}</strong><small>{maskKnownCards(message, [task.card_code])}</small></div>
    {task.download_token && task.order_no && <button type="button" className="ds-btn" onClick={download}
      disabled={downloading} aria-label={`下载任务 ${index + 1} 的恢复 JSON`}>
      {downloading ? <RefreshCw size={14} className="spin"/> : <Download size={14}/>}{downloading ? '下载中' : '下载 JSON'}
    </button>}
  </li>;
}

function RecoveryTasks({tasks, available, onDownload}) {
  const [onlyFiles, setOnlyFiles] = useState(false);
  const filtered = onlyFiles && available > 0;
  return <div className="ds-tasks">
    <div className="ds-between"><h3>任务明细 <small>{tasks.length} 条</small></h3>
      {available > 0 && <button className="ds-link" type="button" aria-pressed={filtered} onClick={() => setOnlyFiles(!filtered)}>
        <Download size={14}/>{filtered ? '查看全部' : `只看可下载 · ${available}`}
      </button>}
    </div>
    {tasks.length > 0 && <ul>{tasks.map((task, index) => (!filtered || (task.download_token && task.order_no)) &&
      <DownloadTask key={`${task.order_no || 'task'}-${index}`} task={task} index={index} onDownload={onDownload}/>)}</ul>}
    {!available && <div className="ds-task-empty" role="status"><AtlasBlank kind="reclaim" size={116}/><p>当前没有可下载任务。</p></div>}
  </div>;
}

const reclaimActions = {
  health: ['检测 401', '正在检测', '检测结果', Activity],
  reclaim: ['只找回 401', '正在提交', '找回结果', Zap],
  progress: ['刷新进度', '正在查询', '进度回执', RefreshCw],
};

function reclaimReadings(result, stats, busy, health, available) {
  // A request error may carry fields from an earlier successful submission.
  const error = result?.ok === false || result?.outcome === 'error' || result?.recovery_status === 'error';
  if (!result || error) {
    const overLimit = stats.count > 100;
    return {
      status: busy ? '处理中 · 当前输入' : error ? '请求失败 · 当前输入' : overLimit ? '输入超限' : stats.count ? '等待检测' : '等待输入',
      tone: overLimit || (error && !busy) ? 'warn' : 'neutral',
      ...cardInputReadings(stats),
    };
  }

  const failed = reportedCount(result.failed ?? result.reclaim_summary?.failed);
  const status = `${busy ? '处理中 · ' : ''}${health ? '上次检测' : '上次回执'}`;
  if (health) {
    const total = reportedCount(result.total ?? result.requested_cards);
    const needed = reportedCount(result.need_reclaim ?? result.queued);
    return {
      status, tone: needed || failed ? 'warn' : needed === 0 && failed === 0 ? 'good' : 'neutral',
      readings: [
        {label: '检测总数', value: total}, {label: '检测失败', value: failed}, {label: '需找回数', value: needed, accent: true},
      ],
      scale: {label: '需找回占比', value: needed, total, empty: total === 0 ? '无检测项' : '数据不全'},
    };
  }

  const listed = Array.isArray(result.all_tasks);
  const total = listed ? result.all_tasks.length : reportedCount(result.total);
  const value = listed ? available : reportedCount(result.done ?? result.reclaim_summary?.done);
  const submitted = reportedCount(result.requested_cards ?? result.reclaim_summary?.submitted);
  return {
    status, tone: failed || reportedCount(result.unreclaimable ?? result.reclaim_summary?.unreclaimable) ? 'warn' : 'neutral',
    readings: [
      total === null && submitted !== null ? {label: '提交张数', value: submitted} : {label: listed ? '任务明细' : '任务总数', value: total},
      {label: '失败数量', value: failed},
      {label: listed ? '可下载数' : '完成数量', value, accent: true},
    ],
    scale: {label: listed ? '可下载任务占比' : '任务完成占比', value, total, empty: total === 0 ? '暂无明细' : '数据不全'},
  };
}

// 存量卡密视图：主流程已改为一键复活，本组件与下方工具函数保留以便回退和 Sub2API 旧分区复用。
export function LegacyReclaimView({config, setConfig, cardCodes, setCardCodes, result, busy, onSave, onRun, onDownload, onImport, onRetry, canConfigure = true, canImport = true, renderHeading}) {
  const [action, setAction] = useState('');
  const stats = cardInputStats(cardCodes);
  const tasks = Array.isArray(result?.all_tasks) ? result.all_tasks : [];
  const available = tasks.filter(task => task.download_token && task.order_no).length;
  const health = result?.reclaim_action === 'health';
  const title = reclaimActions[result?.reclaim_action]?.[2] || '任务结果';
  const pending = action === 'retry' ? '正在重新找回' : reclaimActions[action]?.[1] || '处理中';
  const focusResult = () => document.getElementById('ds-reclaim-result')?.focus();
  const signal = {
    ...reclaimReadings(result, stats, busy, health, available),
    action: {label: '任务结果', icon: ReceiptText, onClick: focusResult, disabled: false},
  };
  return <>
    {renderHeading?.(signal)}
    <AtlasProvider className="dispatch-studio ds-reclaim">
    <div className="ds-ticket">
      <section className="ds-sheet ds-intake">
        <div className="ds-heading"><KeyRound/><h2>检测范围</h2><span className="ds-signal">仅 401</span></div>
        <ServiceAddress label="服务地址" config={config} setConfig={setConfig} onSave={onSave} canConfigure={canConfigure}/>
        <small className="ds-inline"><ShieldCheck size={14}/>卡密只发送到配置的服务地址</small>
        <CardCodeField codes={cardCodes} onCodes={setCardCodes} stats={stats} rows={8}/>
        <div className="ds-actions">
          {Object.entries(reclaimActions).map(([key, [label, running, , Icon]]) => <button key={key} type="button"
            className={`ds-btn ${key === 'reclaim' ? 'ds-primary' : ''}`} disabled={busy}
            onClick={() => { setAction(key); onRun(key); }}>
            {busy && action === key ? <RefreshCw className="spin" size={15}/> : <Icon size={15}/>}
            {busy && action === key ? running : label}
          </button>)}
        </div>
        <p>检测只查询状态。提交找回后，保留原卡密列表再刷新进度。</p>
        {result && <button type="button" className="ds-link ds-to-result" aria-controls="ds-reclaim-result"
          onClick={focusResult}>查看任务结果<ChevronDown size={14}/></button>}
      </section>
      <section className="ds-sheet ds-ticket-output" aria-label="任务结果" id="ds-reclaim-result" tabIndex={-1}>
        <div className="ds-heading"><ReceiptText/><h2>{result && busy ? `上次${title}` : title}</h2>
          <span role="status">{busy ? pending : !result ? '等待检测' : null}</span>
        </div>
        {!result ? <DispatchEmpty busy={busy} kind="reclaim" size={188} title={busy ? pending : '还没有检测结果'}>
          {busy ? '正在等待服务返回。' : '输入卡密并检测 401，在这里查看需要找回的数量。'}
        </DispatchEmpty> : <>
          {health && result.ok !== false ? <div className="ds-health" role="status">
            <ReceiptFigures items={[
              ['总数', result.total ?? result.requested_cards], ['需找回', result.need_reclaim ?? result.queued, 'accent'],
              ['已完成', result.done], ['失败', result.failed, result.failed ? 'danger' : undefined],
            ]}/>
            {(result.need_reclaim ?? result.queued) > 0 && <div className="ds-note" data-tone="warning">
              <AlertCircle size={14}/>已发现需要找回的项目，确认后选择「只找回 401」。
            </div>}
          </div> : <LegacyRecoveryResult result={result} busy={busy} retrying={busy && action === 'retry'}
            onRetry={onRetry && (model => { setAction('retry'); onRetry(model); })}/>}
          <RecoveryTasks tasks={tasks} available={available} onDownload={onDownload}/>
          {canImport && !health && result.ok && <div className="ds-transfer">
            <small>先下载所需 JSON，再到导入区核对文件与分配策略。</small>
            <button type="button" className="ds-btn" onClick={onImport}><Upload size={15}/>转到 Sub2API 导入</button>
          </div>}
        </>}
      </section>
    </div>
    </AtlasProvider>
  </>;
}

// ---------------------------------------------------------------------------
// 2026-12-22 · 401 找回改造为「登录一键复活」工作台
// 视觉与交互完全复用本项目的 Atlas 组件与 dispatchStudio 样式体系。
// ---------------------------------------------------------------------------

function reviveHeadingSignal(accounts, summary, busy, loading) {
  return {
    ...reviveSignal(accounts, summary, busy, loading),
    action: {label: '复活回执', icon: ReceiptText, onClick: () => document.getElementById('ds-revive-result')?.focus(), disabled: false},
  };
}

function ReviveAccountRow({item, checked, busy, onCheck, onRevive}) {
  const meta = reviveStateMeta(item.reviveState);
  const remote = item.remote && typeof item.remote === 'object' ? item.remote : {};
  const reason = String(remote.errorMessage || (item.authProblem && item.authProblem.reason) || '').slice(0, 220);
  return <li className="ds-line ds-revive-row">
    <input type="checkbox" checked={checked} disabled={!item.canRevive}
      onChange={event => onCheck(item.email, event.target.checked)}
      aria-label={`选择 ${item.email} 进行一键复活`}/>
    <div>
      <strong>{item.email}</strong>
      <small>{item.canRevive ? '本地凭证齐全' : '缺少密码或 2FA，请到账号仓库补充'}
        {remote.id ? ` · 远端 ID ${remote.id}` : ''}</small>
      {reason && <small data-tone="danger">{reason}</small>}
    </div>
    <div className="ds-revive-row-end">
      <span className="ds-signal" data-tone={meta.tone}>{meta.label}</span>
      <button type="button" className="ds-btn" disabled={busy || !item.canRevive || item.reviveState !== 'error'}
        onClick={() => onRevive(item)}>
        {busy ? <RefreshCw size={14} className="spin"/> : <Zap size={14}/>}复活
      </button>
    </div>
  </li>;
}

export function ReviveReceipt({result, busy, onRefresh, testId}) {
  if (!result) return <DispatchEmpty kind="reclaim" size={168} title={busy ? '正在执行复活' : '还没有复活回执'}>
    {busy ? '正在等待引擎受理，完成后查看逐账号结果。' : '选择异常账号执行一键复活，这里显示续期与登录结果。'}
  </DispatchEmpty>;
  const model = reviveReceiptModel(result);
  const {label, tone, message, revived, started, failed, skipped, figures} = model;
  return <section className="ds-receipt" data-testid={testId || 'revive-result'}>
    <div className="ds-between">
      <div role="status">
        <strong className="ds-signal" data-tone={tone}>{label}</strong>
        {message && <p>{message}</p>}
      </div>
      {onRefresh && <button type="button" className="ds-btn" disabled={busy} onClick={onRefresh}>
        <RefreshCw size={14} className={busy ? 'spin' : ''}/>刷新状态
      </button>}
    </div>
    <ReceiptFigures items={figures}/>
    {failed.length > 0 && <div className="ds-failures"><div className="ds-between"><strong>逐账号原因</strong><small>{failed.length} 条</small></div>
      <ul>{failed.map((item, index) => <li className="ds-line" key={`${item.email || 'item'}-${index}`} data-tone="danger">
        <TriangleAlert size={14}/><div><strong>{item.email || `账号 ${index + 1}`}</strong>
          <small>{item.reason || '未返回具体原因'}</small></div>
        <span>{item.fatal ? '需补充凭证' : '可重试'}</span>
      </li>)}</ul>
    </div>}
    {(revived.length > 0 || started.length > 0) && <div className="ds-note" data-tone="success">
      <Check size={15}/><span>{[...revived, ...started].map(item => item.email).filter(Boolean).join('、')}
        {started.length ? ' 已转入后台登录复活，进度见运行日志。' : ' 已通过 Sub2API 续期原地更新。'}</span>
    </div>}
    {skipped.length > 0 && <small className="ds-inline"><AlertCircle size={14}/>
      以下账号缺少本地密码或 2FA，已跳过：{skipped.join('、')}</small>}
  </section>;
}

export default function ReviveView({
  accounts = [], summary = {}, busy = false, loading = false, result = null,
  onlyError = true, onOnlyErrorChange, selected = [], onSelectedChange,
  onRefresh, onReviveOne, onReviveBatch, config = {}, canConfigure = true,
  onOpenSettings, renderHeading, request,
}) {
  const [smsLink, setSmsLink] = useState('');
  const [pending, setPending] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const list = Array.isArray(accounts) ? accounts : [];
  const errors = list.filter(item => item.reviveState === 'error');
  const visible = onlyError ? errors : list;
  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return visible;
    return visible.filter(item => [item.email, item.remote?.id, item.remote?.status, item.remote?.errorMessage,
      item.authProblem?.reason].some(value => String(value ?? '').toLowerCase().includes(needle)));
  }, [query, visible]);
  const pageCount = productPageCount(searched.length, pageSize);
  const currentPage = clampProductPage(page, searched.length, pageSize);
  const pageStart = (currentPage - 1) * pageSize;
  const pageRows = searched.slice(pageStart, pageStart + pageSize);
  const selectedSet = new Set(selected);
  const selectable = searched.filter(item => item.canRevive && item.reviveState === 'error');
  const pageSelectable = pageRows.filter(item => item.canRevive && item.reviveState === 'error');
  const allSelected = pageSelectable.length > 0 && pageSelectable.every(item => selectedSet.has(item.email));
  const chosen = selectable.filter(item => selectedSet.has(item.email));
  useEffect(() => { if (page !== currentPage) setPage(currentPage); }, [page, currentPage]);
  useEffect(() => { setPage(1); }, [onlyError, query]);
  const connected = Boolean(config && config.admin_key_set);

  const run = async (key, operation) => {
    setPending(key);
    try { await operation(); } finally { setPending(''); }
  };
  const toggleOne = (email, checked) => {
    const next = new Set(selected);
    if (checked) next.add(email); else next.delete(email);
    onSelectedChange?.(Array.from(next));
  };
  const toggleAll = () => {
    onSelectedChange?.(allSelected ? selected.filter(email => !pageSelectable.some(item => item.email === email)) : [...new Set([...selected, ...pageSelectable.map(item => item.email)])]);
  };

  return <>
    {renderHeading?.(reviveHeadingSignal(list, summary, busy || Boolean(pending), loading))}
    <AtlasProvider className="dispatch-studio ds-revive">
      <div className="ds-ticket">
        <section className="ds-sheet ds-intake" aria-label="一键复活账号清单">
          <div className="ds-heading"><KeyRound/><h2>一键复活</h2>
            <span className="ds-signal" data-tone={connected ? 'success' : 'warning'}>仅 401 / error</span></div>
          {!connected && <div className="ds-note" data-tone="warning"><ShieldCheck size={15}/>
            <span>尚未配置 Sub2API 管理员密钥，复活请求会被拒绝。</span>
            {canConfigure && onOpenSettings && <button type="button" className="ds-link" onClick={onOpenSettings}>去配置</button>}
          </div>}
          <div className="ds-between ds-revive-tools">
            <label className="ds-check"><input type="checkbox" checked={onlyError}
              onChange={event => onOnlyErrorChange?.(event.target.checked)}/>只看异常</label>
            <span className="ds-count">已选 <b>{chosen.length}</b> / {selectable.length}</span>
            <button type="button" className="ds-link" disabled={!selectable.length} onClick={toggleAll}>
              {allSelected ? '取消全选' : '全选可复活'}
            </button>
            <button type="button" className="ds-link" disabled={busy || Boolean(pending)} onClick={onRefresh}>
              <RefreshCw size={14} className={loading ? 'spin' : ''}/>刷新列表
            </button>
          </div>
          <label className="ds-revive-search"><Search size={15}/><input type="search" value={query} maxLength={120}
            placeholder="搜索账号邮箱、远端 ID 或错误" aria-label="搜索复活账号" onChange={event => setQuery(event.target.value)}/>
            {query && <button type="button" aria-label="清空复活账号搜索" onClick={() => setQuery('')}><X size={14}/></button>}
          </label>
          <ReceiptFigures items={[
            ['异常', errors.length, errors.length ? 'danger' : undefined],
            ['凭证齐全', errors.filter(item => item.canRevive).length],
            ['正常', list.filter(item => item.reviveState === 'ok').length],
            ['未导入', list.filter(item => item.reviveState === 'not-imported').length],
          ]}/>
          {loading && !list.length ? <DispatchEmpty kind="reclaim" size={148} busy title="正在读取账号状态">
            正在合并本地账号仓库与 Sub2API 远端状态。
          </DispatchEmpty> : visible.length === 0 ? <DispatchEmpty kind="reclaim" size={148}
            title={onlyError ? '当前没有 401 / error 账号' : '账号仓库为空'}>
            {onlyError ? '异常账号出现后可在这里一键复活。' : '请先在账号仓库登记邮箱、密码与 2FA 密钥。'}
          </DispatchEmpty> : searched.length === 0 ? <DispatchEmpty kind="search" size={128}
            title="没有匹配的账号">调整搜索词或切换「只看异常」。</DispatchEmpty> : <>
          <ul className="ds-revive-list">
            {pageRows.map(item => <ReviveAccountRow key={item.email} item={item}
              checked={selectedSet.has(item.email)} busy={busy || Boolean(pending)}
              onCheck={toggleOne}
              onRevive={account => run(`one:${account.email}`, () => onReviveOne?.(account, smsLink))}/>)}
          </ul>
          <AtlasPagination label="复活账号" page={currentPage} pageCount={pageCount} total={searched.length}
            pageSize={pageSize} pageSizeOptions={[10, 20, 50, 100]} onPageChange={setPage} onPageSizeChange={next => {
              const size = Number(next); if (![10,20,50,100].includes(size)) return;
              setPage(Math.floor(((currentPage - 1) * pageSize) / size) + 1); setPageSize(size);
            }}/>
          </>}
          <label className="ds-field atlas-hidden-link-field"><span>接码链接（可选）</span>
            <input value={smsLink} onChange={event => setSmsLink(event.target.value)}
              placeholder="需要手机验证时填写，留空则自动处理" spellCheck={false} autoComplete="off"/>
          </label>
          <div className="ds-actions">
            <button type="button" className="ds-btn ds-primary" disabled={!chosen.length || busy || Boolean(pending)}
              onClick={() => run('batch', () => onReviveBatch?.(chosen.map(item => item.email), smsLink))}>
              {pending === 'batch' ? <RefreshCw className="spin" size={15}/> : <Zap size={15}/>}
              {pending === 'batch' ? '正在提交复活' : `一键复活所选（${chosen.length}）`}
            </button>
            <button type="button" className="ds-btn" disabled={busy || Boolean(pending)} onClick={onRefresh}>
              <Activity size={15}/>重新检测
            </button>
          </div>
          <p>优先尝试 Sub2API 续期；失败时使用本地邮箱、密码与 2FA 登录并原地更新，保留分组和代理设置。</p>
        </section>
        <section className="ds-sheet ds-ticket-output" aria-label="复活回执" id="ds-revive-result" tabIndex={-1}>
          <div className="ds-heading"><ReceiptText/><h2>复活回执</h2>
            <span role="status">{busy || pending ? '处理中' : !result ? '等待操作' : null}</span></div>
          <ReviveReceipt result={result} busy={busy || Boolean(pending)} onRefresh={onRefresh}/>
          <ReviveTaskLog request={request}/>
        </section>
      </div>
    </AtlasProvider>
  </>;
}
