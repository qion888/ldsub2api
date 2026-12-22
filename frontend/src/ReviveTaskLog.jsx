import React from 'react';
import {Activity, RefreshCw} from './AtlasGlyphs.jsx';
import {useLoginTask} from './useLoginTask.js';
import LoginTaskLog from './LoginTaskLog.jsx';
import LoginAccountResults from './LoginAccountResults.jsx';
import './reviveTaskLog.css';

// 2026-12-23 · Same observation and console as login; keep revive source isolation.
export default function ReviveTaskLog({request}) {
  const {status, error, reload, available} = useLoginTask(request, 'revive');
  const empty = !available ? '暂未接入任务状态' : error ? '暂未读到复活事件，将自动重试' :
    !status ? '正在读取复活状态…' : status.active ? '等待复活任务事件…' :
      status.label === '其他任务' ? '当前引擎正在执行其他任务，暂无复活事件' : '暂无复活任务事件';

  return <>
    {(status?.startedAt || status?.accounts?.length) && <div className="atlas login-studio t-login revive-task-results">
      <LoginAccountResults key={status?.startedAt ?? 'idle'} status={status} statusError={error} resultLabel="复活"/>
    </div>}
    <section className="revive-task-log" aria-label="复活任务实时日志">
    <div className="ds-heading"><Activity size={17}/><h3>实时日志</h3>
      <span role="status">{!available ? '未接入' : error ? '读取失败' :
        status?.preview ? '只读样例' : status?.label ?? '读取中'}</span>
      <button type="button" className="ds-link" aria-label="刷新复活日志" disabled={!available}
        onClick={reload}><RefreshCw size={14}/>刷新</button>
    </div>
    {status?.startedAt && <dl className="ds-figures revive-task-log-stats">
      <div><dt>总数</dt><dd>{status.total ?? '—'}</dd></div>
      <div><dt>已处理</dt><dd>{status.done ?? '—'}</dd></div>
      <div><dt>成功</dt><dd data-tone={status.succeeded ? 'success' : undefined}>{status.succeeded ?? '—'}</dd></div>
      <div><dt>失败</dt><dd data-tone={status.failed ? 'danger' : undefined}>{status.failed ?? '—'}</dd></div>
    </dl>}
    {error && <p role="alert" className="revive-task-log-error">任务状态读取失败，{status ? '保留上次结果；' : ''}将自动重试，或点击刷新。</p>}
    <LoginTaskLog status={status} error={error} available={available}
      label="复活实时日志" source="revive" emptyText={empty}/>
    <small className="revive-task-log-note">仅显示来源为「复活」的当前任务事件；提交与受理不代表复活成功。</small>
  </section></>;
}
