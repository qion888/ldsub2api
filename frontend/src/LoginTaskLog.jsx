import React, {useEffect, useRef, useState} from 'react';
import {AtlasBlank} from './AtlasBlank.jsx';
import './loginTaskLog.css';

const timeFormat = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'});
const noLines = [];

// 2026-12-23 · One console for single/batch login and revive. The page owns semantics.
export default function LoginTaskLog({status, error, available = true, label = '登录实时日志', source = 'login', emptyText}) {
  const lines = status?.lines ?? noLines;
  const box = useRef(null);
  const pinned = useRef(true);
  const [detached, setDetached] = useState(false);
  useEffect(() => {
    pinned.current = true;
    setDetached(false);
  }, [source, status?.startedAt]);
  useEffect(() => {
    // The rolling server window can remain at 40 rows while its contents change.
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  const onScroll = () => {
    const node = box.current;
    if (!node) return;
    pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
    setDetached(!pinned.current);
  };
  const toLatest = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
    pinned.current = true;
    setDetached(false);
  };
  const text = emptyText ?? (!available ? '暂未接入任务状态' : error ? '任务状态读取失败，将自动重试' :
    !status ? '正在读取…' : status.active ? '等待任务日志…' : '暂无本页任务事件');
  const kind = !available ? 'batch' : error ? 'error' : !status || status.active ? 'waiting' : 'batch';
  return <>
    <div className="atlas-log login-task-console" role="region" aria-label={label}
      tabIndex={0} ref={box} onScroll={onScroll} data-empty={!lines.length}>
      {lines.length ? lines.map((line, index) => <div className="atlas-slide-in" data-kind={line.kind}
        key={`${status.startedAt}:${line.time}:${index}`}>
        <time>{timeFormat.format(line.time)}</time>
        <span className="atlas-log-src">[{status.preview ? '样例' : line.label}]</span>
        <span>{line.text}</span>
      </div>) : <div className="login-task-empty">
        <AtlasBlank kind={kind} size={108}/><span>{text}</span>
      </div>}
    </div>
    {detached && lines.length > 0 && <button type="button" className="atlas-link login-task-latest"
      onClick={toLatest}>回到最新 ↓</button>}
  </>;
}
