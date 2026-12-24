import React, {useLayoutEffect, useRef, useState} from 'react';
import {AtlasBlank, AtlasSegments, SignalDot} from './atlas.js';
import {Activity, AlertCircle, ArrowDown, Check, Clock3, Download, RefreshCw, ShieldCheck} from './AtlasGlyphs.jsx';
import {migrationLogRows, migrationTotals} from './migrationReport.js';
import './migrationTaskReport.css';

const labels = {export:'导出', codex:'授权回传', rotate2fa:'2FA 轮换', phone:'手机验证', vaultAdd:'仓库写入'};
const levelNames = {log:'进度', success:'完成', warning:'提醒', error:'失败'};
const clock = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false});

function useReportFollow(tail, taskId, filter) {
  const box = useRef(null);
  const pinned = useRef(true);
  const [detached, setDetached] = useState(false);
  useLayoutEffect(() => { pinned.current = true; setDetached(false); }, [taskId, filter]);
  useLayoutEffect(() => {
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight;
  }, [tail, taskId, filter]);
  const onScroll = () => {
    const node = box.current;
    if (!node) return;
    pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
    setDetached(!pinned.current);
  };
  const latest = () => {
    pinned.current = true; setDetached(false);
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  };
  return {box, detached, onScroll, latest};
}

export default function MigrationTaskReport({task, checking, readError, retry, Card}) {
  const [filter, setFilter] = useState('all');
  const rows = migrationLogRows(task);
  const warnings = rows.filter(row => row.kind === 'warning');
  const failures = rows.filter(row => row.kind === 'error');
  const active = filter === 'all' || (filter === 'warning' ? warnings : failures).length ? filter : 'all';
  const visible = active === 'all' ? rows : active === 'warning' ? warnings : failures;
  const tail = visible.at(-1)?.key ?? '';
  const follow = useReportFollow(tail, task?.id, active);
  const name = labels[task?.kind] ?? '导出';
  const totals = migrationTotals(task);
  const latest = rows.at(-1);
  const empty = !task ? '启动任务后，查看本次导出事件' : checking ? '正在读取本次任务事件…' : readError ? '日志暂时读取失败' :
    !rows.length ? task.ended ? '本次任务未返回事件' : '等待引擎返回首条事件…' : '当前筛选没有事件';
  return <>
    <Card title={<><Activity size={17}/>{name}实时日志</>} subtitle="当前任务 · 事件摘要" className="gm-report gm-log-card"
      actions={<span className="gm-report-state"><SignalDot active={!!task?.active && !readError}/>{readError ? '读取中断' : checking ? '读取中' : task?.label ?? '未开始'}</span>}>
      <div className="gm-log-toolbar">
        <AtlasSegments label={`${name}日志筛选`} options={[
          {value:'all',label:'全部',count:rows.length},
          {value:'warning',label:'提醒',count:warnings.length,disabled:!warnings.length},
          {value:'error',label:'失败',count:failures.length,disabled:!failures.length},
        ]} value={active} onChange={setFilter}/>
        <span className="gm-report-channel"><i aria-hidden="true"/>{name}</span>
      </div>
      {readError && <p className="gm-report-alert" role="status"><AlertCircle size={14}/><span>{rows.length ? '保留上次事件，等待重新读取。' : '无法读取任务事件，请重试。'}</span>
        <button type="button" className="gm-link" onClick={retry} disabled={checking}><RefreshCw size={14}/>重新读取</button></p>}
      <div className="gm-report-log" ref={follow.box} onScroll={follow.onScroll} tabIndex={0} role="log"
        aria-label={`${name}实时日志`} aria-live="off" aria-busy={checking}>
        {visible.length ? visible.map(row => <div className="gm-report-event" key={row.key} data-kind={row.kind}>
          <time dateTime={new Date(row.time).toISOString()}>{clock.format(row.time)}</time>
          <span className="gm-event-level">{levelNames[row.kind]}</span><span>{row.text}</span>
        </div>) : <div className="gm-report-empty"><AtlasBlank kind={checking ? 'waiting' : readError ? 'error' : 'batch'} size={90}/><span>{empty}</span></div>}
      </div>
      <div className="gm-log-foot">
        <span>{follow.detached ? '已暂停跟随' : task?.active ? '正在跟随新事件' : '本次任务事件'}{latest && <> · {clock.format(latest.time)}</>}</span>
        {follow.detached ? <button type="button" className="gm-link" onClick={follow.latest}><ArrowDown size={14}/>回到最新</button> : <small>最近 {rows.length} 条</small>}
      </div>
    </Card>
    <Card title={<><Download size={17}/>{name}结果</>} subtitle="任务回执" className="gm-report gm-result-card"
      actions={<span className="gm-report-state">{readError ? '上次回执' : task?.ended ? '最终回执' : task ? '持续更新' : '等待任务'}</span>}>
      {!task ? <div className="gm-result-idle"><ShieldCheck size={20}/><span>任务开始后，这里汇总成功、失败与生成文件。</span></div> : <>
        <div className="gm-result-stats" aria-label={`${name}结果汇总`}>
          <div data-tone="success"><span><Check size={14}/>成功</span><strong>{totals.succeeded ?? '—'}<small>个账号</small></strong></div>
          <div data-tone="error"><span><AlertCircle size={14}/>失败</span><strong>{totals.failed ?? '—'}<small>个账号</small></strong></div>
          <div><span><Clock3 size={14}/>{task.ended ? '未处理' : '待处理'}</span><strong>{totals.remaining ?? '—'}<small>个账号</small></strong></div>
        </div>
        {totals.conflict && <p className="gm-report-alert" role="status"><AlertCircle size={14}/>统计尚未对齐，请以最新回执为准。</p>}
        <dl className="gm-result-receipt">
          <div><dt>已处理 / 总数</dt><dd>{totals.completed ?? '—'} / {totals.total ?? '—'}</dd></div>
          {task.kind === 'export' && <div><dt>生成文件</dt><dd>{totals.fileCount ?? '—'} <small>个</small></dd></div>}
          <div><dt>任务状态</dt><dd>{task.label}</dd></div>
        </dl>
        <p className="gm-result-note"><ShieldCheck size={14}/><span>按任务回执汇总；当前接口未提供逐账号明细。{task.kind === 'export' && '生成文件不等于已导入。'}</span></p>
      </>}
    </Card>
  </>;
}
