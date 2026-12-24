import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AtlasBlank, AtlasButton, AtlasCard, AtlasCharge, AtlasCheckbox, AtlasConfirm, AtlasLead,
  AtlasPagination, AtlasProvider, AtlasSegments, AtlasSelect, AtlasSwitch, Filament, PanelKicker, SignalDot,
} from './atlas.js';
import {
  Activity, AlertCircle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Database, Download,
  Eye, EyeOff, FileUp, Image, KeyRound, Link2, MessagesSquare, Pause, Play, RefreshCw,
  Search, Send, ShieldCheck, Trash2, Upload, UserPlus, X,
} from './AtlasGlyphs.jsx';
import {
  conversionPreview, deletionOutcome, framePoint, isJsonName, migrationError, migrationFiles,
  MigrationInputError, migrationPage, migrationPayload, readMigrationBinding, saveMigrationBinding, taskSnapshot, vaultEmails, watchMigrationTask,
} from './gptMigrationModel.js';
import {handoffLocalJsonFiles, MAX_LOCAL_JSON_FILES} from './localJsonHandoff.js';
import './atlas.css';
import './gptMigrationPanel.css';
import MigrationTaskReport from './MigrationTaskReport.jsx';
import {migrationTotals} from './migrationReport.js';
import {watchMigrationFrames} from './migrationLive.js';

const ROOT = '/sub2api/login/migration/';
const ZONES = [
  {value: 'tasks', label: '授权任务', icon: ShieldCheck}, {value: 'convert', label: 'Session 转换', icon: FileUp},
  {value: 'files', label: '本机文件', icon: Database}, {value: 'browser', label: '浏览器画面', icon: Image},
];
const OPERATIONS = [
  {value: 'export', label: '授权导出', path: 'export', icon: <Download size={16}/>, action: '开始导出',
    note: '将在引擎本机生成含凭证的 JSON 文件，不自动导入或下载。'},
  {value: 'codex', label: 'Codex 授权回传', path: 'codex', icon: <Link2 size={16}/>, action: '开始授权',
    note: '将使用所填链接发起授权并回传结果。请确认链接由你本人发起。'},
  {value: 'rotate2fa', label: '轮换 2FA', path: 'rotate-2fa', icon: <KeyRound size={16}/>, action: '确认轮换',
    note: '将更改双重验证密钥，旧密钥可能失效。不主动退出其他会话，取消不会回滚已完成的更改。'},
  {value: 'phone', label: '手机验证', path: 'phone', icon: <MessagesSquare size={16}/>, action: '开始验证',
    note: '引擎将使用填写的短信链接完成手机验证，可能改变账号的验证状态。'},
  {value: 'vaultAdd', label: '新增账号', path: 'vault/add', icon: <UserPlus size={16}/>, action: '写入仓库',
    note: '将账号资料保存到引擎仓库，已有邮箱的对应字段可能被更新。页面不保存凭据。'},
];
const TASK_LABELS = {pause: '暂停', resume: '继续', cancel: '取消任务'};
const DOWNLOAD_WARNING = '文件含凭证。请仅在可信设备上下载，妥善保管，不要转发或上传到公共空间。';
const NO_AUTOFILL = {autoComplete: 'off', spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off'};

async function call(request, path, signal, payload) {
  signal.throwIfAborted();
  const options = {signal, cache: 'no-store'};
  if (payload !== undefined) {
    Object.assign(options, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)});
  }
  const vault = path === 'vault';
  const result = await request(vault ? '/sub2api/login/vault' : ROOT + path, options);
  signal.throwIfAborted();
  if (result?.ok !== true && (!vault || result?.ok === false)) throw Object.assign(new Error(), {payload: result, status:Number.isInteger(result?.engine_status) ? result.engine_status : undefined});
  return result;
}

function capabilities(data) {
  if (!data.features || typeof data.features !== 'object' || typeof data.busy !== 'boolean') throw new Error();
  return {features: data.features, busy: data.busy};
}

// Refresh in place. The last good list survives a failure, but cannot authorize a stale action.
function useRead(request, path, project, enabled = true) {
  const [view, setView] = useState({loading: enabled, data: null, error: ''});
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(n => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const {signal} = controller;
    setView(last => ({...last, loading: true, error: ''}));
    call(request, path, signal).then(result => {
      if (!signal.aborted) setView({data: project(result), error: '', loading: false});
    }).catch(error => {
      if (!signal.aborted) setView(last => ({...last, loading: false, error: migrationError(error, '读取失败，请重试。')}));
    });
    return () => controller.abort();
  }, [request, path, project, enabled, version]);
  return {...view, refresh};
}

// One click, one in-flight operation. Aborting a request never implies server-side rollback.
function useAction() {
  const current = useRef(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => () => current.current?.abort(), []);
  async function run(key, operation, fallback = '操作结果未确认，请先刷新核对。') {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(key);
    setError('');
    try {
      await operation(controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) setError(migrationError(err, fallback));
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setBusy('');
    }
  }
  return {busy, error, run, setError};
}

function Issue({children, retry}) {
  return children ? <div className="gm-issue" role="alert"><AlertCircle size={16}/><span>{children}</span>
    {retry && <button type="button" className="gm-link" onClick={retry}>重试</button>}</div> : null;
}

// Keep D08 on the same surface as the edge light, outside AtlasCard's clipping box.
function MigrationCard(props) {
  return <Filament className="gm-filament">
    <AtlasLead/>
    <AtlasCard {...props}/>
  </Filament>;
}

function Notice({kind = 'waiting', children}) {
  return <div className="gm-notice" role="status"><AtlasBlank kind={kind} size={88}/><span>{children}</span></div>;
}

function Refresh({label, read, disabled}) {
  return <AtlasCharge className="gm-refresh" aria-label={label} loading={read.loading} disabled={disabled} onClick={read.refresh}>
    <RefreshCw size={15}/>{read.loading ? '读取中' : '刷新'}
  </AtlasCharge>;
}

function Pager({label, page, pages, total, pageSize = 10, onChange, onPageSizeChange}) {
  if (!total) return null;
  return <AtlasPagination label={label} page={page} pageCount={pages} total={total} pageSize={pageSize}
    pageSizeOptions={[10, 20, 50, 100]} onPageChange={onChange} onPageSizeChange={onPageSizeChange}/>;
}

function Selection({label, items, selected, onChange, single, disabled, renderExtra, renderAction}) {
  const [filter, setFilter] = useState('');
  const [requested, setRequested] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const matches = items.filter(name => name.toLowerCase().includes(filter.trim().toLowerCase()));
  const {rows, page, pages} = migrationPage(matches, requested, pageSize);
  useEffect(() => { setRequested(page); }, [page]);
  const marked = new Set(selected);
  const selectedHere = rows.filter(name => marked.has(name)).length;
  function toggle(names, checked) {
    if (single) return onChange(checked ? names : []);
    for (const name of names) checked ? marked.add(name) : marked.delete(name);
    onChange([...marked]);
  }
  function changePageSize(size) {
    const next = Number(size);
    if (!Number.isInteger(next) || next <= 0) return;
    setRequested(current => Math.floor(((current - 1) * pageSize) / next) + 1);
    setPageSize(next);
  }
  return <div className="gm-selection">
    <label className="gm-search"><Search size={16}/>
      <input type="search" aria-label={`搜索${label}`} placeholder={`搜索${label}`} value={filter} autoComplete="off"
        onChange={e => { setFilter(e.target.value); setRequested(1); }}/></label>
    <div className="gm-line gm-band">
      {!single && <label><AtlasCheckbox label={`全选本页${label}`} disabled={disabled || !rows.length}
        checked={!!rows.length && selectedHere === rows.length} mixed={selectedHere > 0 && selectedHere < rows.length}
        onChange={e => toggle(rows, e.target.checked)}/>本页</label>}
      <span role="status">{single ? '单选' : `共 ${matches.length} 项`} · 已选 {selected.length}</span>
      <button className="gm-link" type="button" onClick={() => onChange([])} disabled={!selected.length || disabled}>清空选择</button>
    </div>
    {!rows.length && <Notice kind="search">未找到匹配的{label}，请更改搜索条件。</Notice>}
    {rows.map(name => <div key={name} className="gm-row" data-selected={marked.has(name) || undefined}>
      <label><AtlasCheckbox label={`选择 ${name}`} checked={marked.has(name)} disabled={disabled}
        onChange={e => toggle([name], e.target.checked)}/><span>{name}{renderExtra?.(name)}</span></label>
      {renderAction?.(name)}
    </div>)}
    <Pager label={label} page={page} pages={pages} total={matches.length} pageSize={pageSize}
      onChange={setRequested} onPageSizeChange={changePageSize}/>
  </div>;
}

function taskStorage() {
  try { return window.sessionStorage; } catch { return null; }
}

function useTask(request, notify, refreshFeatures) {
  const [task, setTask] = useState(() => readMigrationBinding(taskStorage()));
  useEffect(() => { saveMigrationBinding(taskStorage(), task); }, [task?.id, task?.kind, task?.status]);
  const [attempt, setAttempt] = useState(0);
  const [readError, setReadError] = useState('');
  const [bindingLost, setBindingLost] = useState(false);
  const [checking, setChecking] = useState(false);
  const stop = useRef(null);
  const action = useAction();
  const id = task?.id;
  const ended = task?.ended;
  useEffect(() => { if (ended) refreshFeatures(); }, [id, ended, refreshFeatures]);
  useEffect(() => {
    if (!id || ended || action.busy) return;
    setChecking(true);
    stop.current = watchMigrationTask(task,
      (taskId, signal) => call(request, `state?taskId=${encodeURIComponent(taskId)}`, signal),
      next => { saveMigrationBinding(taskStorage(), next); setTask(next); setReadError(''); setBindingLost(false); setChecking(false); },
      error => {
        const lost = [401, 403, 404, 409, 410].includes(error?.status);
        setBindingLost(lost);
        if (lost) saveMigrationBinding(taskStorage(), null);
        setReadError(migrationError(error, '无法核实当前任务，请重新读取。')); setChecking(false);
      });
    return stop.current;
    // Status updates on the same binding must not restart the polling timer.
  }, [request, id, ended, attempt, action.busy]);

  function start(operation, payload) {
    if (action.busy || (task && !ended)) return;
    action.run('start', async signal => {
      const result = await call(request, operation.path, signal, payload);
      if (operation.value === 'vaultAdd' && !result.task && !result.taskId) {
        if (result.added !== payload.accounts.length) throw new MigrationInputError('写入数量未确认，请刷新仓库核对。');
        notify(`仓库已写入 ${result.added} 个账号。`, 'success');
        return;
      }
      const next = taskSnapshot(result);
      if (!next || !result.taskId || next.kind !== operation.value) {
        throw new MigrationInputError('未收到匹配的任务编号或类型，请刷新引擎状态后核对。');
      }
      setReadError('');
      setChecking(!next.ended);
      setTask(next);
      notify(`${operation.label}请求已受理。`, 'info');
    });
  }
  function control(key) {
    if (!task?.controls.includes(key) || readError || checking || action.busy) return;
    stop.current?.();
    // An immediate response can batch both busy transitions into the same React commit.
    setAttempt(n => n + 1);
    action.run(key, async signal => {
      const result = await call(request, key, signal, {taskId: id});
      if (result.taskId != null && result.taskId !== id) throw new Error();
      if (result.task) {
        const next = taskSnapshot(result, task);
        if (!next) throw new Error();
        setTask(next);
      } else {
        // 取消接口只回 {ok:true}，不回 task 快照。必须主动重读一次状态，
        // 否则任务停留在取消前的 running，进度/列表不还原、编辑区一直被锁。
        try {
          const state = await call(request, `state?taskId=${encodeURIComponent(id)}`, signal);
          const next = taskSnapshot(state, task);
          if (next) setTask(next);
          else setTask(null);
        } catch { setTask(null); }
      }
      notify(`已提交${TASK_LABELS[key]}请求。`, 'info');
    });
  }
  // 结束/取消的任务保留为记录，但可关闭回到可选择列表；只清前端绑定，不动引擎。
  function dismiss() {
    if (task && !task.ended && !bindingLost) return;
    stop.current?.();
    setTask(null);
    setBindingLost(false);
    setReadError('');
    setChecking(false);
  }
  return {task, start, control, dismiss, checking, readError, bindingLost, retry: () => setAttempt(n => n + 1), ...action};
}

function TaskMonitor({job, openBrowser}) {
  const {task, control, dismiss, checking, readError, busy, error, retry} = job;
  const [cancelId, setCancelId] = useState(null);
  const totals = migrationTotals(task);
  const op = OPERATIONS.find(item => item.value === task?.kind);
  const locked = !!(checking || readError || busy);
  const allowCancel = task?.controls.includes('cancel') && !locked;
  return <MigrationCard title={<><Activity size={17}/>任务进度</>} className="gm-monitor">
    <Issue>{error}</Issue>
    {!task ? <Notice kind={busy ? 'waiting' : 'batch'}>{busy ? '正在提交任务…' : '尚未启动任务。确认后可在这里查看进度或暂停任务。'}</Notice> : <>
      <div className="gm-line gm-between"><strong>{op?.label}</strong>
        <span className="gm-status" role="status"><SignalDot active={task.active}/>{task.label}</span></div>
      <div className="gm-task-progress"><span>已处理 <b>{task.completed ?? '—'} / {task.total ?? '—'}</b></span>
        <strong>{totals.percent != null ? `${totals.percent}%` : '等待进度'}</strong></div>
      {totals.percent != null && <progress aria-label="任务完成进度" max={100} value={totals.percent}/>}
      <div className="gm-line gm-hint">
        {task.lineCount != null && <span>事件 {task.lineCount} 条</span>}
      </div>
      <Issue>{task.closeUnconfirmed && '浏览器关闭未确认，请人工核对。'}</Issue>
      <Issue retry={checking ? null : retry}>{readError || (!task.active && !task.ended && task.status !== 'restoring' && '引擎返回未知状态，控制已停用。')}</Issue>
      <div className="gm-line">
        {task.controls.map(key => <AtlasButton key={key} type="button" disabled={locked}
          onClick={() => key === 'cancel' ? setCancelId(task.id) : control(key)}>
          {key === 'pause' ? <Pause/> : key === 'resume' ? <Play/> : <X/>}{TASK_LABELS[key]}
        </AtlasButton>)}
        {openBrowser && task.canView && <button type="button" className="gm-link" disabled={locked} onClick={openBrowser}><Eye size={16}/>浏览器画面</button>}
      </div>
      <p className="gm-hint">{task.ended ? '任务已结束。已执行的外部操作不会因取消或失败而自动撤销。' :
        checking ? '正在核实任务状态…' : '本标签页保留任务关联，返回后核实并继续查看。离开不会取消引擎任务。'}</p>
      {(task.ended || job.bindingLost) && <button type="button" className="gm-link" onClick={dismiss}>{job.bindingLost ? '清除失效关联，返回选择列表' : '关闭记录，返回选择列表'}</button>}
      <AtlasConfirm open={allowCancel && cancelId === task.id} title="取消当前任务？" confirmText="确认取消"
        description={`将请求停止${op?.label}，已完成的外部操作不会回滚。`}
        onCancel={() => setCancelId(null)} onConfirm={() => { setCancelId(null); if (allowCancel && cancelId === task.id) control('cancel'); }}/>
    </>}
  </MigrationCard>;
}

function TaskComposer({request, job, unavailable, blocked}) {
  const [kind, setKind] = useState('export');
  const operation = OPERATIONS.find(item => item.value === kind);
  const issue = unavailable(kind, operation.label);
  return <MigrationCard title={<><ShieldCheck size={17}/>授权任务</>}>
    <div className="gm-field">操作类型
      <AtlasSelect label="操作类型" value={kind} onChange={setKind} disabled={!!job.busy}
        options={OPERATIONS.map(item => ({...item, detail: unavailable(item.value, item.label) ? '暂不可用' : null}))}/>
    </div>
    {issue ? <Notice kind="denied">{issue}</Notice> : <TaskFields key={kind} request={request} job={job}
      operation={operation} blocked={blocked}/>}
  </MigrationCard>;
}

function TaskFields({request, operation, job, blocked}) {
  const kind = operation.value;
  const isExport = kind === 'export';
  const isSingle = kind === 'codex' || kind === 'phone';
  const [source, setSource] = useState(kind === 'vaultAdd' ? 'manual' : 'vault');
  const fromVault = source === 'vault';
  const vault = useRead(request, 'vault', vaultEmails, fromVault);
  const [selected, setSelected] = useState([]);
  const [mode, setMode] = useState('oauth');
  const [split, setSplit] = useState('merged');
  const [slots, setSlots] = useState(1);
  const [count, setCount] = useState(0);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const accounts = useRef(null);
  const link = useRef(null);
  const running = !!(job.task?.active && !job.task.ended && job.task.kind === operation.value);
  const locked = !!(blocked || job.busy || running || (fromVault && (vault.loading || vault.error || !vault.data)));
  useEffect(() => {
    if (vault.data) setSelected(last => last.filter(email => vault.data.includes(email)));
  }, [vault.data]);

  function clear() {
    if (accounts.current) accounts.current.value = '';
    if (link.current) link.current.value = '';
    setSelected([]);
    setVisible(false);
    setError('');
  }
  function submit(confirmed = false) {
    setCount(0);
    if (locked) return;
    try {
      // Re-read only on explicit action; the dialog retains a count, not a credentials payload.
      const payload = migrationPayload(kind, {
        text: fromVault ? selected.join('\n') : accounts.current.value, mode, split, slots,
        url: kind === 'codex' ? link.current.value : undefined,
        smsLinks: kind === 'phone' ? link.current.value : undefined,
      });
      setError('');
      const total = payload.accounts?.length ?? payload.emails?.length ?? 1;
      if (!confirmed || total !== count) { setCount(total); return; }
      clear();
      job.start(operation, payload);
    } catch (err) {
      setError(migrationError(err, '请检查填写的账号资料。'));
    }
  }
  const settings = isExport ? `${mode === 'oauth' ? 'OAuth' : 'Session'} · ${split === 'merged' ? '合并文件' : '单独文件'} · ` : '';
  return <>
    {kind !== 'vaultAdd' && <div className="gm-source">
      <AtlasSegments label="账号来源" value={source}
        onChange={next => { clear(); setSource(next); }} options={[
          {value: 'vault', label: '仓库选择', icon: Database}, {value: 'manual', label: '手动填写', icon: UserPlus},
        ]}/>
      {fromVault && <div className="gm-line gm-between"><PanelKicker>{isSingle ? '选择一个账号' : '选择账号 · 可多选'}</PanelKicker>
        <Refresh read={vault} label="刷新账号仓库"/></div>}
    </div>}
    {fromVault ? <>
      <Issue retry={vault.refresh}>{vault.error}</Issue>
      {vault.data?.length ? <Selection label="账号" items={vault.data} selected={selected} onChange={setSelected}
        single={isSingle} disabled={!!(vault.loading || vault.error)}/> : vault.loading ? <Notice>正在读取仓库…</Notice> :
        !vault.error && <Notice kind="batch">仓库暂无账号，可切换到手动填写或选择「新增账号」。</Notice>}
    </> : isSingle ? <label className="gm-field">账号邮箱
      <input ref={accounts} className="gm-input" type="email" {...NO_AUTOFILL} placeholder="填写一个邮箱"/></label> :
      <div className="gm-field"><div className="gm-line gm-between"><span>{isExport ? '账号邮箱' : '账号资料'} · 每行一个</span>
        {!isExport && <button type="button" className="gm-link" aria-pressed={visible} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={15}/> : <Eye size={15}/>}{visible ? '隐藏' : '显示'}输入</button>}</div>
        <textarea className="gm-input" ref={accounts} rows={4} {...NO_AUTOFILL} aria-label={isExport ? '账号邮箱' : '账号资料'}
          data-masked={!isExport && !visible || undefined} placeholder={isExport ? '仅填写邮箱' : '邮箱 或 邮箱----密码----2FA 密钥'}/>
        {!isExport && <p className="gm-hint">邮箱 或 邮箱----密码----2FA 密钥。提交后即清空，即使请求失败。</p>}
      </div>}
    {kind === 'codex' && <label className="gm-field">Codex 授权链接
      <div className="gm-secret-input"><input ref={link} className="gm-input" type={visible ? 'text' : 'password'}
        aria-label="Codex 授权链接" {...NO_AUTOFILL} placeholder="HTTPS 授权链接"/>
        <button type="button" className="gm-link" aria-label={visible ? '隐藏授权链接' : '显示授权链接'}
          aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={15}/> : <Eye size={15}/>}</button>
      </div>
    </label>}
    {kind === 'phone' && <label className="gm-field atlas-hidden-link-field">短信链接
      <textarea ref={link} className="gm-input" data-masked="true" {...NO_AUTOFILL} rows={3} placeholder="仅填写本次验证的链接"/></label>}
    {!isSingle && kind !== 'vaultAdd' && <div className="gm-options">
      {isExport && <><div className="gm-field">导出模式<AtlasSelect label="导出模式" value={mode} onChange={setMode}
        options={[{value: 'oauth', label: 'OAuth'}, {value: 'session', label: 'Session'}]}/></div>
        <div className="gm-field">文件组织<AtlasSelect label="文件组织" value={split} onChange={setSplit}
          options={[{value: 'merged', label: '合并文件'}, {value: 'single', label: '单独文件'}]}/></div></>}
      <div className="gm-field">并发数<AtlasSelect label="并发数" value={slots} onChange={setSlots}
        options={[1, 2, 3, 4, 5].map(value => ({value, label: String(value)}))}/></div>
    </div>}
    <p className="gm-hint">{operation.note}</p>
    <Issue>{error}</Issue>
    <div className="gm-line gm-end"><span className="gm-hint">{blocked}</span>
      {(!fromVault || isSingle) && <button type="button" className="gm-link" onClick={clear}>清空输入</button>}
      <AtlasButton type="button" variant="accent" disabled={locked || (fromVault && !selected.length)} onClick={() => submit()}>
        {operation.icon}{job.busy === 'start' ? '提交中…' :
          job.task?.active && !job.task.ended && job.task.kind === operation.value ? job.task.label : operation.label}</AtlasButton>
    </div>
    <AtlasConfirm open={!!count && !locked} title={`确认${operation.label}？`} confirmText={operation.action}
      description={`${settings}本次涉及 ${count} 个账号。${operation.note} 请确认已取得相应授权。`}
      onCancel={() => setCount(0)} onConfirm={() => submit(true)}/>
  </>;
}

// The only call sites are the two explicit download confirmations. No JSON parsing or inline previews.
async function download(request, path, body, signal) {
  const {name, content, mime} = await call(request, path, signal, body);
  if (!isJsonName(name) || (body.name && name !== body.name) || mime !== 'application/json' || typeof content !== 'string' || !content) {
    throw new MigrationInputError('文件响应无效，已阻止下载。');
  }
  const href = URL.createObjectURL(new Blob([content], {type: mime}));
  const anchor = document.createElement('a');
  anchor.download = name;
  anchor.href = href;
  try { anchor.click(); } finally { setTimeout(() => URL.revokeObjectURL(href), 1000); }
}

function Conversion({request, notify, blocked}) {
  const input = useRef(null);
  const action = useAction();
  const [fileCount, setFileCount] = useState(0);
  const [preview, setPreview] = useState(null);
  const [requested, setRequested] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [confirm, setConfirm] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const {rows, page, pages} = migrationPage(preview?.accounts ?? [], requested, pageSize);
  const ready = !!preview?.count && !action.busy;
  function change() {
    setFileCount(input.current.files.length);
    setPreview(null);
    setImportNotice('');
    setRequested(1);
    setPageSize(10);
    setConfirm('');
    action.setError('');
  }
  function convert() {
    action.run('convert', async signal => {
      const chosen = Array.from(input.current.files);
      if (!chosen.length || chosen.some(file => !isJsonName(file.name) || !file.size)) {
        throw new MigrationInputError('请选择非空的 JSON 文件，名称中不能包含路径。');
      }
      if (chosen.length > 20 || chosen.some(file => file.size > 1048576) || chosen.reduce((n, file) => n + file.size, 0) > 2097152) {
        throw new MigrationInputError('一次最多 20 个文件，单个不超过 1 MiB，合计不超过 2 MiB。');
      }
      const files = await Promise.all(chosen.map(async file => ({name: file.name, content: await file.text()})));
      signal.throwIfAborted();
      input.current.value = '';
      setFileCount(0);
      const result = await call(request, 'convert', signal, {files});
      setPreview(conversionPreview(result));
    }, '未取得有效预览，请检查文件后重新选择。');
  }
  function changePageSize(size) {
    const next = Number(size);
    if (!Number.isInteger(next) || next <= 0) return;
    setRequested(current => Math.floor(((current - 1) * pageSize) / next) + 1);
    setPageSize(next);
  }
  function deliver() {
    setConfirm('');
    if (!ready) return;
    const body = {conversionId: preview.conversionId};
    if (confirm === 'download') {
      action.run('download', signal => download(request, 'convert/download', body, signal), '下载失败，请重试或重新预览。');
    } else if (confirm === 'import' && !blocked && !importNotice) {
      action.run('import', async signal => {
        // This conversion is single-use. Even a timeout may have committed remotely.
        setImportNotice('已请求导入，请先核对导入记录，不要重复提交。');
        const result = await call(request, 'convert/import', signal, body);
        const summary = Number.isSafeInteger(result.failed) && Number.isSafeInteger(result.succeeded)
          ? `导入回执：成功 ${result.succeeded}，失败 ${result.failed}。` : '导入请求已受理，请在导入记录中核对结果。';
        setImportNotice(summary);
        notify(summary, result.failed > 0 ? 'warning' : 'info');
      });
    }
  }
  return <MigrationCard title={<><FileUp size={17}/>Session 转换</>}>
    <p className="gm-hint">选择一个或多个会话 JSON。点击预览才会将原文交给引擎转换，页面不解析凭证。预览仅在引擎临时保留。</p>
    <div className="gm-line gm-file-picker">
      <input type="file" multiple accept=".json,application/json" ref={input} aria-label="选择会话 JSON 文件"
        disabled={!!action.busy} onChange={change}/>
      <AtlasCharge disabled={!fileCount || !!action.busy} loading={action.busy === 'convert'} onClick={convert}>
        <Upload size={16}/>{action.busy === 'convert' ? '转换中…' : '转换并预览'}
      </AtlasCharge>
    </div>
    <Issue>{action.error}</Issue>
    {preview ? <>
      <div className="gm-line gm-between"><PanelKicker>预览 · 共 {preview.count} 个账号</PanelKicker>
        <button type="button" className="gm-link" disabled={!!action.busy} onClick={change}>清空预览</button></div>
      {rows.length ? <div className="gm-selection">{rows.map((row, index) => <div className="gm-preview" key={index}>
        <strong>{row.name || '未命名'}</strong><span>{row.email || '未提供邮箱'}</span><span>{row.type || '—'}</span>
      </div>)}<Pager label="预览" page={page} pages={pages} total={preview.accounts.length} pageSize={pageSize}
        onChange={setRequested} onPageSizeChange={changePageSize}/></div> :
        <Notice kind="batch">{preview.count ? '引擎未提供账号明细。' : '未找到可转换的账号。'}</Notice>}
      <div className="gm-line gm-end">
        <span className="gm-hint" role="status">{importNotice || blocked}</span>
        <AtlasButton type="button" disabled={!ready} onClick={() => setConfirm('download')}><Download/>下载 JSON</AtlasButton>
        <AtlasButton type="button" variant="accent" disabled={!ready || !!importNotice || !!blocked} onClick={() => setConfirm('import')}>
          <Upload/>{action.busy === 'import' ? '提交中…' : '导入 Sub2API'}</AtlasButton>
      </div>
      <AtlasConfirm open={!!confirm} title={confirm === 'download' ? '下载含凭证的 JSON？' : '确认导入 Sub2API？'}
        description={confirm === 'download' ? DOWNLOAD_WARNING : `将向 Sub2API 提交本次转换的 ${preview.count} 个账号，可能更改服务端资料。`}
        confirmText={confirm === 'download' ? '确认下载' : '确认导入'} onCancel={() => setConfirm('')} onConfirm={deliver}/>
    </> : !action.error && <Notice kind={fileCount ? 'waiting' : 'import-log'}>{action.busy ? '正在生成预览…' :
      fileCount ? `已选 ${fileCount} 个文件，等待提交预览。` : '选择文件并转换后，这里只会显示名称、邮箱与类型。'}</Notice>}
  </MigrationCard>;
}

function fileDetails({size, modifiedAt}) {
  const date = new Date(modifiedAt);
  const time = modifiedAt != null && Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', {hour12: false}) : '时间未知';
  const bytes = size == null ? '大小未知' : size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KiB`;
  return <small>{bytes} · {time}</small>;
}

function LocalFiles({request, notify, blocked, onPrepareJsonFiles}) {
  const files = useRead(request, 'files', migrationFiles);
  const [selected, setSelected] = useState([]);
  const [confirm, setConfirm] = useState(null);
  const [report, setReport] = useState('');
  const prepareHint = React.useId();
  const action = useAction();
  const locked = !!(files.loading || files.error || action.busy);
  const prepareBlock = selected.length > MAX_LOCAL_JSON_FILES ? `一次最多导入 ${MAX_LOCAL_JSON_FILES} 个 JSON 文件。` :
    typeof onPrepareJsonFiles !== 'function' ? 'JSON 推送暂不可用。' : '';
  const canPrepareRow = !locked && !confirm && typeof onPrepareJsonFiles === 'function';
  const canPrepareBatch = canPrepareRow && selected.length > 0 && !prepareBlock;
  const index = new Map(files.data?.map(file => [file.name, file]));
  useEffect(() => {
    if (files.data) setSelected(last => last.filter(name => files.data.some(file => file.name === name)));
  }, [files.data]);

  function prepareJsonFiles(name) {
    if (name ? !canPrepareRow : !canPrepareBatch) return;
    const names = name ? [name] : selected;
    setReport('');
    action.run(name ? `prepareJson:${name}` : 'prepareJson', signal => handoffLocalJsonFiles({
      selection: names.map(item => index.get(item)), request, signal, onPrepareJsonFiles,
    }));
  }

  function execute() {
    setConfirm(null);
    if (locked || !confirm || (confirm.kind === 'delete' && blocked) || !confirm.names.every(name => index.has(name))) return;
    const {names, kind} = confirm;
    setReport('');
    action.run(kind, async signal => {
      if (kind === 'download') return download(request, 'files/download', {name: names[0]}, signal);
      let result;
      try {
        result = await call(request, 'files/delete', signal, {names});
      } catch (err) {
        if (!Array.isArray(err?.payload?.deleted)) throw err;
        result = err.payload;
      } finally {
        if (!signal.aborted) files.refresh();
      }
      signal.throwIfAborted();
      const {confirmed, remaining} = deletionOutcome(names, result);
      setSelected(remaining);
      if (remaining.length) {
        setReport(`确认删除 ${confirmed.length} 项，${remaining.length} 项失败或未确认。请核对刷新后的选中项。`);
      } else {
        notify(`已删除 ${confirmed.length} 个文件。`, 'success');
      }
    }, kind === 'download' ? '下载失败，请刷新后重试。' : '删除结果未确认，请刷新列表核对。');
  }
  const deleting = confirm?.kind === 'delete';
  return <MigrationCard title={<><Database size={17}/>本机文件</>}>
    <p className="gm-hint">这里只列出登录引擎本机的导出文件。文件含凭证，下载和删除都需要确认。行内「导入」只将该文件带到「JSON 推送」核对。</p>
    <Issue retry={files.refresh}>{files.error}</Issue>
    <Issue>{action.error || report}</Issue>
    {files.data?.length ? <>
      <Selection label="文件" items={[...index.keys()]} selected={selected} onChange={setSelected} disabled={locked}
        renderExtra={name => fileDetails(index.get(name))}
        renderAction={name => {
          const reading = action.busy === `prepareJson:${name}`;
          return <div className="gm-line gm-file-row-actions">
            <button type="button" className="gm-link" disabled={locked} aria-label={`下载 ${name}`}
              onClick={() => setConfirm({kind: 'download', names: [name]})}><Download size={16}/>下载</button>
            <AtlasCharge className="gm-file-import" disabled={!canPrepareRow} loading={reading}
              aria-label={reading ? `读取中 ${name}` : `导入 ${name} 到 Sub2API`} onClick={() => prepareJsonFiles(name)}>
              <FileUp size={16}/>{reading ? '读取中' : '导入'}
            </AtlasCharge>
          </div>;
        }}/>
      <div className="gm-line gm-end gm-file-actions">
        <span className="gm-hint">
          <span id={prepareHint}>{prepareBlock || '先到「JSON 推送」核对全部所选文件，不会自动导入。'}</span>
          {selected.length > 100 && '一次最多删除 100 个文件。'}
          {blocked && `${blocked} 暂不能删除。`}
        </span>
        <AtlasCharge disabled={!canPrepareBatch} loading={action.busy === 'prepareJson'} aria-describedby={prepareHint} onClick={() => prepareJsonFiles()}>
          <FileUp size={16}/>导入到 Sub2API
        </AtlasCharge>
        <AtlasButton type="button" data-danger="true" disabled={locked || !!blocked || !selected.length || selected.length > 100}
          onClick={() => setConfirm({kind: 'delete', names: selected})}><Trash2/>{action.busy === 'delete' ? '删除中…' : `删除所选 (${selected.length})`}</AtlasButton>
      </div>
    </> : files.loading ? <Notice>正在读取文件列表…</Notice> : !files.error && <Notice kind="import-log">暂无导出文件。</Notice>}
    <AtlasConfirm open={!!confirm} title={deleting ? `删除 ${confirm.names.length} 个本机文件？` : '下载含凭证的 JSON？'}
      description={<>{deleting ? '将永久删除以下全部选中文件，包括其他页和筛选外的选择。此操作无法撤销。' : DOWNLOAD_WARNING}
        <span className="gm-confirm-list" tabIndex={0}>{confirm?.names.join('\n')}</span></>}
      confirmText={deleting ? '确认删除' : '确认下载'} onCancel={() => setConfirm(null)} onConfirm={execute}/>
  </MigrationCard>;
}

function frameView(data) {
  const {image, mime, width, height} = data;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime) || typeof image !== 'string' || !/^[a-zA-Z0-9+/]+={0,2}$/.test(image) ||
      ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 16384)) throw new Error();
  let host = '';
  try {
    const url = new URL(data.url);
    if (['https:', 'http:'].includes(url.protocol)) host = url.hostname;
  } catch { /* Blank pages need not have a host. */ }
  return {src: `data:${mime};base64,${image}`, width, height, host};
}

function useLiveFrame(request, taskId, enabled) {
  const [view, setView] = useState({data:null, loading:true, error:'', updatedAt:null});
  const [syncing, setSyncing] = useState(false);
  const observer = useRef(null);
  const trusted = useRef(enabled);
  const inputBarrier = useRef(null);
  trusted.current = enabled;
  const refresh = useCallback(() => observer.current?.refresh(), []);
  const runInput = useCallback(operation => {
    if (!observer.current) return Promise.reject(new Error());
    return observer.current.run(async () => {
      // Keep controls locked until a capture taken after the operation succeeds.
      setSyncing(true);
      const pending = Promise.resolve().then(operation);
      inputBarrier.current = pending;
      try { return await pending; }
      finally { if (inputBarrier.current === pending) inputBarrier.current = null; }
    });
  }, []);
  useEffect(() => {
    const stop = watchMigrationFrames(
      async signal => {
        // A replacement observer also waits for an operation already in flight.
        await inputBarrier.current?.catch(() => {});
        signal.throwIfAborted();
        return frameView(await call(request, `frame?taskId=${encodeURIComponent(taskId)}`, signal));
      },
      data => { setView({data, loading:false, error:'', updatedAt:Date.now()}); setSyncing(false); },
      error => setView(last => ({...last, data:[401,403,404,410].includes(error?.status) ? null : last.data, loading:false, error:migrationError(error, '画面读取中断，正在自动重连。')})),
      {enabled:() => trusted.current},
    );
    observer.current = stop;
    return () => { observer.current = null; stop(); };
  }, [request, taskId]);
  useEffect(() => {
    if (!enabled) setSyncing(true);
    observer.current?.sync();
  }, [enabled]);
  return {...view, syncing, refresh, runInput};
}

function BrowserFrame({request, taskId, verified}) {
  const [forward, setForward] = useState(false);
  const [broken, setBroken] = useState(false);
  const [key, setKey] = useState('Tab');
  const text = useRef(null);
  const action = useAction();
  const read = useLiveFrame(request, taskId, verified);
  useEffect(() => { setBroken(false); }, [read.data]);
  const frame = read.data;
  const locked = !!(!verified || action.busy || read.loading || read.syncing || read.error || broken || !frame);
  const enabled = forward && !locked;
  function refresh() {
    setBroken(false);
    read.refresh();
  }
  function send(input) {
    if (!enabled) return;
    action.run('send', async signal => {
      await read.runInput(() => call(request, input.action ? 'browser/nav' : 'browser/input', signal, {taskId, ...input}));
    }, '未确认输入结果，请刷新画面核对。');
  }
  function sendText() {
    if (!enabled || !text.current.value) return;
    const value = text.current.value;
    text.current.value = '';
    send({kind: 'type', text: value});
  }
  function click(event) {
    if (!enabled || event.button !== 0) return;
    const point = framePoint(frame, event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    if (point) send({kind: 'click', ...point});
  }
  return <>
    <div className="gm-line gm-between gm-frame-toolbar">
      <span className="gm-hint">{frame ? `${frame.host || '当前页面'} · ${frame.width} × ${frame.height}` : '仅查看当前任务'}</span>
      <Refresh read={{loading: read.loading, refresh}} disabled={!!action.busy || !verified} label="刷新画面"/>
    </div>
    <div className="gm-frame-status" role="status"><SignalDot active={verified && !read.error}/>
      {!verified ? '任务状态核实中 · 已暂停画面' : action.busy ? '操作中 · 等待画面同步' : read.syncing && !read.error ? '正在同步操作后的画面' : read.error ? '画面读取中断' : read.updatedAt ? '实时画面 · 连续同步' : '正在连接画面'}
      {read.updatedAt && <time dateTime={new Date(read.updatedAt).toISOString()}>{new Date(read.updatedAt).toLocaleTimeString('zh-CN', {hour12:false})}</time>}
    </div>
    <Issue retry={refresh}>{read.error || (broken && '无法显示画面，请重新读取。')}</Issue>
    <Issue>{action.error}</Issue>
    {!frame && read.loading && <Notice>正在读取画面…</Notice>}
    {frame && !broken && <img className="gm-frame" data-interactive={enabled || undefined} draggable={false}
      src={frame.src} width={frame.width} height={frame.height} alt="当前任务的浏览器画面" onClick={click} onError={() => setBroken(true)}/>}
    <div className="gm-line"><AtlasSwitch label="允许转发输入" checked={forward} disabled={!forward && locked}
      onChange={setForward}/><strong>允许转发输入</strong>
      <span className="gm-hint" role="status">{action.busy ? '发送中…' : forward ? '点击画面会操作当前任务。仅发送下方显式操作，不监听全局键盘。' : '只读模式，不转发输入。'}</span>
    </div>
    {forward && <>
      <div className="gm-line">
        <AtlasButton type="button" disabled={!enabled} onClick={() => send({action: 'back'})}><ChevronLeft/>后退</AtlasButton>
        <AtlasButton type="button" disabled={!enabled} onClick={() => send({action: 'forward'})}><ChevronRight/>前进</AtlasButton>
        <AtlasButton type="button" disabled={!enabled} onClick={() => send({action: 'reload'})}><RefreshCw/>重新载入</AtlasButton>
        <AtlasButton type="button" disabled={!enabled} onClick={() => send({kind: 'wheel', deltaY: -360, deltaX: 0})}><ArrowUp/>上滚</AtlasButton>
        <AtlasButton type="button" disabled={!enabled} onClick={() => send({kind: 'wheel', deltaY: 360, deltaX: 0})}><ArrowDown/>下滚</AtlasButton>
      </div>
      <div className="gm-send"><AtlasSelect label="发送按键" value={key} onChange={setKey} disabled={!enabled}
        options={['Tab', 'Enter', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown'].map(value => ({value, label: value}))}/>
        <AtlasButton type="button" disabled={!enabled} onClick={() => send({kind: 'key', key})}>发送按键</AtlasButton></div>
      <div className="gm-send"><input ref={text} className="gm-input" type="password" maxLength={1024} disabled={!enabled}
        aria-label="待发送文本" {...NO_AUTOFILL} placeholder="发送后清空"/>
        <AtlasButton type="button" disabled={!enabled} onClick={sendText}><Send/>发送文本</AtlasButton></div>
    </>}
  </>;
}

function BrowserPanel({request, taskId, verified}) {
  // 进入画面分区即显示实时画面（与参考项目一致）；仍可手动关闭以暂停请求。
  const [shown, setShown] = useState(true);
  return <>
    <div className="gm-line"><AtlasSwitch label="启用画面" checked={shown} onChange={setShown}/><strong>启用画面</strong></div>
    <p className="gm-hint">画面连续自动更新；切到后台、关闭画面或离开此区域时暂停读取。默认只读，输入需单独开启。</p>
    {shown ? <BrowserFrame request={request} taskId={taskId} verified={verified}/> : <Notice kind="snapshot">画面已关闭，未请求截图。</Notice>}
  </>;
}

export default function GptMigrationPanel({request, notify, onPrepareJsonFiles}) {
  const [zone, setZone] = useState('tasks');
  const caps = useRead(request, 'capabilities', capabilities);
  const job = useTask(request, notify, caps.refresh);
  const {task} = job;
  const inProgress = task && !task.ended;
  // 导出/迁移任务进行中只影响同类新任务，不锁死本机文件、Session 转换等其它分区。
  const blocked = caps.loading || job.busy ? '正在核实引擎状态…' : caps.error ? '请先重新检查引擎。' : '';
  function unavailable(key, label) {
    const feature = caps.data?.features[key];
    if (feature === true) return '';
    if (key === 'rotate2fa') return '当前引擎无法保证保留其他会话或在失败时自动回退，未开放 2FA 轮换。';
    if (key === 'phone') return '当前引擎未配置受信任的短信链接来源，未开放手机验证。';
    return `当前引擎未开放${label}，请确认服务支持该功能并刷新。`;
  }
  function renderZone() {
    if (!caps.data) return caps.loading ? <Notice>正在检查引擎支持的功能…</Notice> : null;
    if (zone === 'files' || zone === 'convert') {
      const reason = unavailable(zone, zone === 'files' ? '本机文件管理' : '会话转换');
      if (reason) return <Notice kind="denied">{reason}</Notice>;
      return zone === 'files' ? <LocalFiles request={request} notify={notify} blocked={blocked} onPrepareJsonFiles={onPrepareJsonFiles}/> :
        <Conversion request={request} notify={notify} blocked={blocked}/>;
    }
    const browser = zone === 'browser';
    const reason = unavailable('browser', '浏览器画面') || (job.bindingLost ? '任务关联已失效，画面已关闭。' : !task?.canView ?
      (inProgress ? '当前任务尚无可查看的浏览器画面。' : '请先启动可查看画面的授权任务。') : '');
    return <div className="gm-grid">
      {browser ? <MigrationCard title={<><Image size={17}/>浏览器画面</>}>
        {reason ? <Notice kind="snapshot">{reason}</Notice> : <BrowserPanel key={task.id} taskId={task.id} request={request} verified={!job.readError && !job.checking && !job.busy && !caps.error}/>}
      </MigrationCard> : <TaskComposer request={request} job={job} unavailable={unavailable} blocked={blocked}/>}
      <aside className="gm-observer" aria-label="本次任务观察区">
        <TaskMonitor job={job} openBrowser={!browser && (() => setZone('browser'))}/>
        <MigrationTaskReport key={task?.id ?? 'idle'} task={task} checking={job.checking} readError={job.readError}
          retry={job.retry} Card={MigrationCard}/>
      </aside>
    </div>;
  }
  return <AtlasProvider className="gpt-migration" role="region" aria-label="授权与转换">
    <Filament frame={false} className="gm-top gm-filament">
      <AtlasSegments label="迁移工具分区" options={ZONES} value={zone} onChange={setZone}/>
      <div className="gm-line gm-between">
        <span className="gm-status" role="status"><SignalDot active={!!(caps.loading || caps.error || inProgress || caps.data?.busy)}/>
          {caps.error ? '引擎状态未知' : caps.loading ? '检查中' : inProgress ? task.label : caps.data?.busy ? '引擎忙' : '引擎空闲'}</span>
        <Refresh label="刷新引擎能力" read={caps}/>
      </div>
    </Filament>
    <Issue retry={caps.refresh}>{caps.error}</Issue>
    {renderZone()}
  </AtlasProvider>;
}
