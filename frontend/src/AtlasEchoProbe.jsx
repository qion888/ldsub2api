import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {compactTime, money} from './productCatalog.js';
import './atlasEchoProbe.css';

const SLOTS = 24;
const xAt = slot => `${(slot + 0.5) * 100 / SLOTS}%`;

// One lobe per uninterrupted run. Width counts attempts, not elapsed time;
// the dots sit on the same quadratic as the waterline, never on a price curve.
function traceRuns(points) {
  const arcs = [];
  for (let start = 0; start < points.length;) {
    let end = start;
    while (end + 1 < points.length && points[end + 1].ok === points[start].ok) end++;
    const direction = points[start].ok ? -1 : 1;
    const x = 20 * points[start].slot + 10;
    const width = 20 * (end - start);
    const rise = direction * Math.min(8.5, 1.6 * (end - start));
    const base = direction * 10;
    const shoulder = base - (width ? 24 * rise / width : 0);
    let d = `M${x - 10} 0 Q${x - 6} ${shoulder} ${x} ${base}`;
    if (width) d += ` Q${x + width / 2} ${base + 2 * rise} ${x + width} ${base}`;
    d += ` Q${x + width + 6} ${shoulder} ${x + width + 10} 0`;
    arcs.push({d, ok: points[start].ok, echo: end - start >= 2});
    for (let i = start; i <= end; i++) {
      const t = (i - start) / (end - start || 1);
      points[i].y = 40 + base + 4 * rise * t * (1 - t);
    }
    start = end + 1;
  }
  return arcs;
}

function prepare(records) {
  const recent = (Array.isArray(records) ? records : []).filter(Boolean)
    .map(record => {
      const at = new Date(record.fetched_at ?? NaN).getTime();
      return {record, at: Number.isFinite(at) ? at : -Infinity};
    })
    .sort((a, b) => a.at - b.at || Number(a.record.id) - Number(b.record.id) || 0)
    .slice(-SLOTS);
  const occurrences = new Map();
  const points = recent.map(({record}, index) => {
    // Snapshot IDs survive re-sorting and even a corrected timestamp. For ID-less
    // imports, only indistinguishable copies need a local occurrence number.
    let key = 'id:' + record.id;
    if (record.id == null || record.id === '') {
      const signature = JSON.stringify([record.fetched_at, record.status, record.price, record.error]);
      const n = occurrences.get(signature) || 0;
      occurrences.set(signature, n + 1);
      key = 'sample:' + n + ':' + signature;
    }
    const ok = record.status === 'success';
    const price = ok ? money(record.price) : null;
    return {
      record, key, ok, slot: SLOTS - recent.length + index,
      time: compactTime(record.fetched_at),
      value: ok ? (price === '--' ? '未记录价格' : price) : String(record.error || '未提供错误信息'),
    };
  });
  return {points, arcs: traceRuns(points)};
}

// Quality temporarily replaces the probe with a waiting state on refresh.
// Retain just the selection key on that surviving region, never a history array.
const waitingPins = new WeakMap();

export function AtlasEchoProbe({records}) {
  const {points, arcs} = useMemo(() => prepare(records), [records]);
  const root = useRef(null);
  const sea = useRef(null);
  const [cursor, setCursor] = useState(null);
  const last = points.length - 1;
  const found = cursor ? points.findIndex(point => point.key === cursor.key) : -1;
  const index = found < 0 ? last : found;
  const point = points[index];
  const locked = found >= 0 && cursor.locked;

  const pinnedKey = locked ? point.key : null;
  useLayoutEffect(() => {
    const region = root.current?.parentElement;
    const key = waitingPins.get(region);
    if (key) {
      waitingPins.delete(region);
      setCursor({key, locked: true});
    }
  }, []);
  useEffect(() => {
    if (!pinnedKey) return;
    const node = root.current;
    const region = node?.parentElement;
    return () => {
      // Passive cleanup runs after the parent has switched to aria-busy.
      if (region?.isConnected && !node.isConnected && region.getAttribute('aria-busy') === 'true' && !region.closest('[inert]')) {
        waitingPins.set(region, pinnedKey);
      }
    };
  }, [pinnedKey]);

  // A refresh may move the pinned record to a different slot, or evict it entirely.
  useEffect(() => {
    if (cursor && found < 0) setCursor(null);
  }, [cursor, found]);

  function select(next, pin = locked) {
    if (!points[next] || (next === index && pin === locked)) return;
    const {key, record, ok} = points[next];
    setCursor(next === last && !pin ? null : {key, locked: pin});
    const value = {
      index: next, locked: pin, recordId: record.id ?? null, fetched_at: record.fetched_at, status: record.status,
      price: ok ? record.price ?? null : null, error: ok ? null : record.error ?? null,
    };
    root.current.dispatchEvent(new CustomEvent('tide:change', {bubbles: true, composed: true, detail: {id: 'D04', value}}));
  }

  function hit(event) {
    const {left, width} = sea.current.getBoundingClientRect();
    const slot = Math.floor((event.clientX - left) * SLOTS / width);
    return Math.max(0, Math.min(SLOTS - 1, slot)) - (SLOTS - points.length);
  }

  function hover(event) {
    if (locked || !point || event.pointerType === 'touch') return;
    const next = hit(event);
    select(next < 0 ? last : next);
  }

  function dock(event) {
    const next = event.detail === 0 && !event.clientX ? index : hit(event);
    if (!points[next]) return;
    event.currentTarget.focus({preventScroll: true});
    if (locked && next === index) select(last, false);
    else select(next, true);
  }

  function keyDown(event) {
    if (!point || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Escape' && locked) {
      // The parent drawer also listens for Escape on window.
      event.preventDefault();
      event.stopPropagation();
      select(last, false);
      return;
    }
    if (event.target.classList.contains('aep-value')) return; // Scroll a long diagnostic.
    const moves = {ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: last};
    if (Object.hasOwn(moves, event.key)) {
      event.preventDefault();
      select(moves[event.key]);
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target.getAttribute('role') === 'slider') {
      event.preventDefault();
      if (!event.repeat) select(locked ? last : index, !locked);
    }
  }

  return <div ref={root} className="aep-root" data-locked={locked} onKeyDown={keyDown}
    onPointerLeave={event => { if (!locked && event.pointerType !== 'touch') select(last); }}
    onBlur={event => { if (!locked && !event.currentTarget.contains(event.relatedTarget)) select(last); }}>
    <div className="aep-head">
      <div className="aep-heading"><i aria-hidden="true"/>最近 24 次同步<span>由早到晚</span></div>
      <div className="aep-legend">
        <span className="aep-ok"><i/>成功</span><span className="aep-fail"><i/>异常</span><span className="aep-void"><i/>无记录</span>
      </div>
    </div>
    <div className="aep-track" role={point ? 'slider' : undefined} tabIndex={point ? 0 : undefined}
      aria-label={point ? '最近同步，由早到晚。方向键逐次查看，回车或空格锁定或释放' : undefined}
      aria-valuemin={point ? 1 : undefined} aria-valuemax={points.length || undefined} aria-valuenow={point && index + 1}
      aria-valuetext={point && `第 ${index + 1} 次，共 ${points.length} 次，${point.time}，${point.ok ? '成功' : '异常'}，${point.value}${locked ? '，已锁定' : ''}`}
      onPointerMove={hover} onClick={dock}>
      <div className="aep-sea" ref={sea} aria-hidden="true">
        <svg viewBox="0 -40 480 70" preserveAspectRatio="none" focusable="false">
          {arcs.map(({d, ok, echo}, i) => <g key={i} className={ok ? 'aep-ok' : 'aep-fail'}>
            <path d={d}/>{echo && <path className="aep-return" d={d} transform="scale(1 .58)"/>}
          </g>)}
        </svg>
        {Array.from({length: SLOTS}, (_, slot) => {
          const sample = points[slot - (SLOTS - points.length)];
          return <span key={slot} className={`aep-slot ${!sample ? 'aep-void' : sample.ok ? 'aep-ok' : 'aep-fail'}`}
            data-current={point?.slot === slot} style={{left: xAt(slot)}}><i style={{top: sample?.y ?? 40}}/></span>;
        })}
        {point && <div className="aep-cursor" style={{left: xAt(point.slot)}}>
          <span className="aep-cap">{index === last ? '最新' : `−${last - index}`}</span>
          <i className="aep-lens" style={{top: point.y}}/>
        </div>}
      </div>
    </div>
    {point ? <div className={`aep-console ${point.ok ? 'aep-ok' : 'aep-fail'}`}>
      <div className="aep-reading" aria-live="polite" aria-atomic="true">
        <div className="aep-stamp"><b>{point.ok ? '成功' : '异常'}</b><span>{point.time}</span></div>
        <div key={point.key} className="aep-value" tabIndex={point.ok ? undefined : 0}>{point.value}</div>
      </div>
      <div className="aep-actions">
        <button type="button" className="aep-prev" aria-label="上一次同步" aria-disabled={index === 0} onClick={() => select(index - 1)}/>
        <button type="button" className="aep-lock" aria-pressed={locked}
          aria-label={locked ? '释放，回到最新记录' : '锁定当前记录'} onClick={() => select(locked ? last : index, !locked)}>
          <i aria-hidden="true"/><span>{locked ? '释放' : '锁定'}</span>
        </button>
        <button type="button" className="aep-next" aria-label="下一次同步" aria-disabled={index === last} onClick={() => select(index + 1)}/>
      </div>
    </div> : <div className="aep-console aep-void">暂无同步记录</div>}
  </div>;
}
