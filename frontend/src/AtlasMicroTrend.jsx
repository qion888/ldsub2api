import React, {useEffect, useId, useMemo, useState} from 'react';
import {compactTime, money} from './productCatalog.js';
import {microTrendModel, formatMicroTick} from './microTrend.js';
import './atlasMicroTrend.css';

const CHART = {width: 240, height: 78, left: 29, right: 8, top: 8, bottom: 57};
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

function xAt(point, model) {
  if (!model.first || !model.last || model.duration <= 0) return (CHART.left + CHART.width - CHART.right) / 2;
  return CHART.left + ((point.timestamp - model.first.timestamp) / model.duration) * (CHART.width - CHART.left - CHART.right);
}

function yAt(price, model) {
  if (model.scale.flat || model.scale.lower === model.scale.upper) return (CHART.top + CHART.bottom) / 2;
  const fraction = (price - model.scale.lower) / (model.scale.upper - model.scale.lower);
  return CHART.bottom - clamp(fraction, 0, 1) * (CHART.bottom - CHART.top);
}

function compactTrendTime(timestamp, span) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '时间未知';
  const day = `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return span >= 24 * 60 * 60 * 1000 ? `${day} ${time}` : time;
}

function rangeText(model) {
  if (!model.first) return '暂无有效读数';
  if (!model.duration) return `同一时刻 · ${compactTrendTime(model.first.timestamp, 0)}`;
  return `${compactTrendTime(model.first.timestamp, model.duration)} — ${compactTrendTime(model.last.timestamp, model.duration)}`;
}

function deltaText(model, point) {
  if (!point || point.breakBefore || point.sequence === 0) return model.state === 'single' ? '单点 · 无可比读数' : '暂无可比读数';
  const previous = model.allPoints[point.sequence - 1];
  const delta = point.price - previous.price;
  if (delta === 0) return '持平 · 较上一笔 ¥0.00';
  return `较上一笔 ${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}`;
}

function directionOf(model, point) {
  if (!point || point.breakBefore || point.sequence === 0) return 'flat';
  const previous = model.allPoints[point.sequence - 1];
  return point.price > previous.price ? 'up' : point.price < previous.price ? 'down' : 'flat';
}

function pointText(point, model, locked = false) {
  if (!point) return '暂无有效读数';
  return `${compactTime(point.record?.fetched_at)}，价格 ${money(point.price)}，${deltaText(model, point)}${locked ? '，已锁定' : ''}`;
}

function pathFor(points, model) {
  return points.map((point, index) => `${index ? 'L' : 'M'}${xAt(point, model).toFixed(2)} ${yAt(point.price, model).toFixed(2)}`).join(' ');
}

function tickPositions(model) {
  if (!model.allPoints.length) return [];
  if (model.duration <= 0) return [{point: model.first, anchor: 'middle'}];
  const last = model.allPoints.length - 1;
  const indices = [...new Set([0, Math.floor(last / 2), last])];
  return indices.map((index, position) => ({
    point: model.allPoints[index],
    anchor: position === 0 ? 'start' : position === indices.length - 1 ? 'end' : 'middle',
  }));
}

export default function AtlasMicroTrend({points = [], compact = false, emptyLabel}) {
  const model = useMemo(() => microTrendModel(points), [points]);
  const [selectedIndex, setSelectedIndex] = useState(Math.max(0, model.allPoints.length - 1));
  const [locked, setLocked] = useState(false);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const readoutId = `${uid}-readout`;
  const gradientId = `${uid}-gradient`;
  const areaId = `${uid}-area`;

  useEffect(() => {
    setSelectedIndex(Math.max(0, model.allPoints.length - 1));
    setLocked(false);
  }, [model]);

  const currentIndex = model.allPoints.length ? clamp(selectedIndex, 0, model.allPoints.length - 1) : 0;
  const current = model.allPoints[currentIndex];
  const currentDirection = directionOf(model, current);
  const markerPoints = useMemo(() => {
    if (!current) return model.markers;
    if (model.markers.includes(current)) return model.markers;
    return [...model.markers, current].sort((left, right) => left.sequence - right.sequence);
  }, [current, model.markers]);
  const lines = useMemo(() => model.segments
    .filter(segment => segment.length > 1 && model.duration > 0)
    .map(segment => ({line: pathFor(segment, model), area: `${pathFor(segment, model)} L${xAt(segment.at(-1), model).toFixed(2)} ${CHART.bottom} L${xAt(segment[0], model).toFixed(2)} ${CHART.bottom} Z`})), [model]);
  const isolated = useMemo(() => !compact ? [] : !model.duration ? model.markers
    : model.segments.filter(segment => segment.length === 1).map(segment => segment[0]), [compact, model]);
  const ticks = tickPositions(model);
  const slider = model.allPoints.length > 1;

  if (!model.allPoints.length) return compact ? <div className="amt-empty">
    <span>价格微趋势</span><span>{emptyLabel || '暂无有效读数'}</span>
  </div> : null;

  const locate = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const target = compact ? CHART.left + fraction * (CHART.width - CHART.left - CHART.right) : fraction * CHART.width;
    // A shared timestamp may have more than one price. Break ties on Y, retaining an exact selection.
    const cursorY = (event.clientY - rect.top) / rect.height * (compact ? CHART.bottom + 7 : CHART.height);
    let nearest = currentIndex;
    let distance = Math.abs(xAt(current, model) - target);
    let vertical = Math.abs(yAt(current.price, model) - cursorY);
    model.allPoints.forEach((point, index) => {
      const next = Math.abs(xAt(point, model) - target);
      if (next > distance) return;
      const dy = Math.abs(yAt(point.price, model) - cursorY);
      if (next < distance || dy < vertical) {
        nearest = index;
        distance = next;
        vertical = dy;
      }
    });
    return nearest;
  };
  const move = event => {
    if (locked || event.pointerType === 'touch') return;
    setSelectedIndex(locate(event));
  };
  const keyDown = event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setLocked(false);
      setSelectedIndex(model.allPoints.length - 1);
      return;
    }
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1
      : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : 0;
    if (step || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setSelectedIndex(index => event.key === 'Home' ? 0 : event.key === 'End'
        ? model.allPoints.length - 1 : clamp(index + step, 0, model.allPoints.length - 1));
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setLocked(value => !value);
    }
  };

  const valueText = pointText(current, model, locked);
  const status = model.state === 'single' ? '单点' : model.state === 'flat' ? '持平' : model.state === 'same-time' ? '同刻读数' : '实测折面';
  return <section className="atlas-microtrend" data-compact={compact} data-locked={locked} data-state={model.state} data-tone={currentDirection} aria-label="价格微趋势">
    {compact ? <div className="amt-caption" id={readoutId}>
      <span className="atlas-microtrend__label"><i aria-hidden="true"/>价格微趋势</span>
      <span className="amt-range">{model.state === 'trend' ? '' : `${status} · `}{model.allPoints.length} 个读数</span>
      <span className="amt-sample">{locked && '已锁定 · '}{compactTime(current.record.fetched_at)}　<b>{money(current.price)}</b></span>
    </div> : <><div className="atlas-microtrend__head">
      <span className="atlas-microtrend__label"><i aria-hidden="true"/>价格微趋势</span>
      <span className="atlas-microtrend__meta">{status} · {model.allPoints.length}点</span>
    </div>
    <div className="atlas-microtrend__readout" id={readoutId} aria-live="polite">
      <strong>{money(current.price)}</strong>
      <span>{deltaText(model, current)}</span>
      <time dateTime={current.record?.fetched_at}>{compactTime(current.record?.fetched_at)}</time>
    </div></>}
    <div className="atlas-microtrend__plot" role={slider ? 'slider' : 'img'} tabIndex={0}
      aria-label={slider ? '按真实抓取时间查看价格微趋势' : '价格微趋势单点读数'}
      aria-describedby={readoutId} {...(slider ? {
        'aria-valuemin': 1, 'aria-valuemax': model.allPoints.length, 'aria-valuenow': currentIndex + 1,
        'aria-valuetext': valueText, 'aria-keyshortcuts': 'ArrowLeft ArrowRight Home End Enter Space Escape',
      } : {'aria-valuetext': valueText})}
      onPointerMove={move} onPointerLeave={() => { if (!locked) setSelectedIndex(model.allPoints.length - 1); }}
      onClick={event => {
        if (!locked && event.detail) setSelectedIndex(locate(event));
        setLocked(value => !value);
      }} onKeyDown={keyDown}>
      <svg viewBox={compact ? `${CHART.left} 0 ${CHART.width - CHART.left - CHART.right} ${CHART.bottom + 7}` : `0 0 ${CHART.width} ${CHART.height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--amt-line)"/>
            <stop offset="100%" stopColor="var(--amt-cool)"/>
          </linearGradient>
          <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--amt-line)" stopOpacity=".22"/>
            <stop offset="100%" stopColor="var(--amt-cool)" stopOpacity=".015"/>
          </linearGradient>
        </defs>
        {!compact && model.scale.ticks.map((tick, index) => {
          const y = model.scale.flat ? (CHART.top + CHART.bottom) / 2 : yAt(tick, model);
          return <g key={`y-${index}`} className="atlas-microtrend__y-tick">
            <line x1={CHART.left} x2={CHART.width - CHART.right} y1={y} y2={y}/>
            <text x="0" y={y + 3}>{formatMicroTick(tick)}</text>
          </g>;
        })}
        {lines.map((line, index) => <g key={`line-${index}`}>
          <path className="atlas-microtrend__area" d={line.area} fill={`url(#${areaId})`}/>
          <path className="atlas-microtrend__trace" d={line.line} pathLength="1" stroke={`url(#${gradientId})`}/>
        </g>)}
        {current && <line className="atlas-microtrend__cursor" x1={xAt(current, model)} x2={xAt(current, model)} y1={CHART.top} y2={CHART.bottom}/>} 
        {!compact && markerPoints.map(point => {
          const selected = point === current;
          const x = xAt(point, model);
          const y = yAt(point.price, model);
          return <g key={`${point.timestamp}-${point.sourceIndex}`} className={selected ? 'atlas-microtrend__point is-current' : 'atlas-microtrend__point'}>
            {selected && <circle className="atlas-microtrend__halo" cx={x} cy={y} r="5.6"/>}
            <circle cx={x} cy={y} r={selected ? 3.3 : 2}/>
          </g>;
        })}
        {!compact && ticks.map((tick, index) => <text key={`x-${index}`} className="atlas-microtrend__x-tick" x={xAt(tick.point, model)} y={CHART.height - 3} textAnchor={tick.anchor}>
          {compactTrendTime(tick.point.timestamp, model.duration)}
        </text>)}
      </svg>
      {isolated.map(point => point !== current && <i key={point.sourceIndex} className="amt-isolated" aria-hidden="true" style={{
        left:`${model.duration ? (point.timestamp-model.first.timestamp)/model.duration*100 : 50}%`,
        top:`${yAt(point.price,model)/(CHART.bottom+7)*100}%`,
      }}/>)}
      {compact && <i className="amt-pin" aria-hidden="true" style={{
        left:`${model.duration ? (current.timestamp-model.first.timestamp)/model.duration*100 : 50}%`,
        top:`${yAt(current.price,model)/(CHART.bottom+7)*100}%`,
      }}/>}
    </div>
    {!compact && <div className="atlas-microtrend__foot">
      <span>{rangeText(model)}</span>
      <span>{locked ? '已锁定 · Esc释放' : '悬停或方向键读数 · Enter锁定'}</span>
    </div>}
  </section>;
}

