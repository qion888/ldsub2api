import React, {useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {BarChart3, ChevronLeft, ChevronRight, Clock3, LockKeyhole, RotateCcw, X} from './AtlasGlyphs.jsx';
import {money} from './productCatalog.js';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

function signedMoney(value) {
  if (value === null || value === undefined || value === '') return '--';
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  if (number === 0) return '持平';
  return `${number > 0 ? '+' : '-'}${money(Math.abs(number))}`;
}

function signedPercent(value) {
  if (value === null || value === undefined || value === '') return '--';
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  return `${number > 0 ? '+' : ''}${number.toFixed(2)}%`;
}

function stockMeta(point) {
  const raw = point?.stock;
  if (raw === null || raw === undefined || String(raw).trim() === '' || !Number.isFinite(Number(raw))) {
    return {key: 'unknown', label: point?.stock_label || '库存未知', value: null};
  }
  const value = Number(raw);
  return value > 0 ? {key: 'in', label: '有货', value} : {key: 'out', label: '缺货', value: 0};
}

const clock = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
function fullTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : clock.format(date);
}

function normalizeChartPoints(points, keepGaps = false) {
  let previousPrice = null;
  return (points || [])
    .filter(point => point?.status === 'success' && point.fetched_at != null)
    .map(point => {
      const timestamp = new Date(point.fetched_at).getTime();
      const price = point.price === null || String(point.price).trim() === '' || !Number.isFinite(Number(point.price)) ? null : Number(point.price);
      return {...point, timestamp, price, stock: stockMeta(point).value};
    })
    .filter(point => Number.isFinite(point.timestamp) && (keepGaps || point.price !== null || point.stock !== null))
    .sort((left, right) => left.timestamp - right.timestamp)
    .map(point => {
      const priceDelta = point.price !== null && previousPrice !== null ? point.price - previousPrice : null;
      const priceDeltaPercent = priceDelta !== null && previousPrice ? priceDelta / previousPrice * 100 : null;
      if (point.price !== null) previousPrice = point.price;
      return {...point, priceDelta, priceDeltaPercent};
    });
}

function timeTickFormatter(firstTimestamp, lastTimestamp) {
  const spansMultipleDays = lastTimestamp - firstTimestamp > 48 * 60 * 60 * 1000;
  return value => {
    const date = new Date(value);
    return spansMultipleDays
      ? `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`
      : `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  };
}

function compactDateRange(firstTimestamp, lastTimestamp) {
  const format = value => {
    const date = new Date(value);
    return `${String(date.getFullYear()).slice(-2)}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  };
  return firstTimestamp === lastTimestamp ? format(firstTimestamp) : `${format(firstTimestamp)} - ${format(lastTimestamp)}`;
}

function priceScale(minimum, maximum, pad) {
  const padding = pad ?? Math.max((maximum - minimum) * .16, Math.abs(maximum || 1) * .015, .5);
  const floor = minimum < 0 ? -Infinity : 0;
  const targetStep = ((maximum + padding) - Math.max(floor, minimum - padding)) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep || 1));
  const fraction = targetStep / magnitude;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  const step = niceFraction * magnitude;
  const lower = Math.max(floor, Math.floor((minimum - padding) / step) * step);
  const upper = Math.ceil((maximum + padding) / step) * step;
  const count = Math.round((upper - lower) / step);
  return {
    domain: [lower, upper],
    ticks: Array.from({length: count + 1}, (_, index) => Number((lower + index * step).toFixed(6))),
  };
}

function ChartTooltip({active, payload}) {
  const point = active && payload?.[0]?.payload;
  if (!point) return null;
  const currentStock = stockMeta(point);
  return <div className="history-chart-tooltip-detail">
    <div className="history-tooltip-time"><Clock3 size={13}/><span>{fullTime(point.fetched_at)}</span></div>
    <dl><dt>成交价格</dt><dd>{money(point.price)}</dd></dl>
    <dl><dt>较上次</dt><dd className={point.priceDelta > 0 ? 'negative' : point.priceDelta < 0 ? 'positive' : ''}>{point.priceDelta === null ? '--' : `${signedMoney(point.priceDelta)} · ${signedPercent(point.priceDeltaPercent)}`}</dd></dl>
    <dl><dt>库存数量</dt><dd className={currentStock.key === 'out' ? 'negative' : currentStock.key === 'in' ? 'positive' : ''}>{currentStock.value === null ? currentStock.label : `${currentStock.value} · ${currentStock.label}`}</dd></dl>
    <dl><dt>销售状态</dt><dd>{point.sale_status === 'on_sale' ? '在售' : point.sale_status === 'off_sale' ? '已下架' : '未知'}</dd></dl>
  </div>;
}

const bases = {
  previous: ['上次价格', 'previous_price'], average: ['区间均价', 'average_price'],
  lowest: ['区间最低', 'min_price'], highest: ['区间最高', 'max_price'],
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const saleLabel = point => point.sale_status === 'on_sale' ? '在售' : point.sale_status === 'off_sale' ? '已下架' : '销售状态未知';
const stockLabel = point => point.stock === null ? stockMeta(point).label : point.stock === 0 ? '缺货 · 0' : `有货 · ${point.stock}`;
const position = (time, first, last) => first === last ? .5 : (time - first) / (last - first);

// Keep a successful capture without a value as a break, never an interpolated quote.
function journalSeries(points, mode) {
  return normalizeChartPoints(points, true)
    .map((point, sequence) => ({...point, sequence}))
    .filter(p => mode === 'price' ? p.price !== null : mode === 'inventory' ? p.stock !== null : p.price !== null || p.stock !== null);
}

function runs(points, field) {
  const groups = [];
  let previous;
  for (const point of points) {
    if (point[field] === null) continue;
    if (!previous || previous.sequence + 1 !== point.sequence || previous.timestamp === point.timestamp) groups.push([]);
    groups.at(-1).push(point);
    previous = point;
  }
  return groups;
}
const pathFor = (group, x, y) => group.map((point, i) => `${i ? 'L' : 'M'}${x(point)} ${y(point)}`).join('');

// Both the overview and the cursor snap to real captures, not evenly spaced array slots.
function nearest(points, fraction) {
  const time = points[0].timestamp + fraction * (points.at(-1).timestamp - points[0].timestamp);
  let left = 0;
  let right = points.length - 1;
  while (left < right) {
    const mid = (left + right) >> 1;
    if (points[mid].timestamp < time) left = mid + 1;
    else right = mid;
  }
  return left && time - points[left - 1].timestamp < points[left].timestamp - time ? left - 1 : left;
}

function stepKey(event, current, min, max) {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const moves = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10};
  if (!Object.hasOwn(moves, event.key) && event.key !== 'Home' && event.key !== 'End') return null;
  event.preventDefault();
  return event.key === 'Home' ? min : event.key === 'End' ? max : clamp(current + moves[event.key], min, max);
}

// A small, two-ended time lens. Zoom is local: it never rewrites filters, totals or the log page.
function TimeLens({points, start, end, update, showPrice}) {
  const drag = useRef(null);
  const last = points.length - 1;
  const x = index => position(points[index].timestamp, points[0].timestamp, points[last].timestamp) * 100;
  const field = showPrice ? 'price' : 'stock';
  const trace = useMemo(() => {
    const values = points.map(p => p[field]).filter(v => v !== null);
    const low = Math.min(...values);
    const high = Math.max(...values);
    return runs(points, field).map(group => pathFor(group,
      p => 100 * position(p.timestamp, points[0].timestamp, points.at(-1).timestamp),
      p => 25 - 20 * position(p[field], low, high))).join('');
  }, [points, field]);

  const move = event => {
    if (!event.isPrimary || !drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const index = nearest(points, (event.clientX - box.left) / box.width);
    const {side, origin, from, to} = drag.current;
    if (side === 'pan') {
      const shift = clamp(index - origin, -from, last - to);
      update(from + shift, to + shift);
    } else if (side === 'start') update(Math.min(end - 1, index), end);
    else update(start, Math.max(start + 1, index));
  };
  const handle = (side, index, min, max) => <span role="slider" tabIndex={0} data-edge={side} style={{left: `${x(index)}%`}}
    aria-label={side === 'start' ? '图表起点' : '图表终点'} aria-valuemin={min + 1} aria-valuemax={max + 1}
    aria-valuenow={index + 1} aria-valuetext={fullTime(points[index].fetched_at)}
    onKeyDown={event => {
      const next = stepKey(event, index, min, max);
      if (next === null) return;
      if (side === 'start') update(next, end);
      else update(start, next);
    }}/>;
  return <div className="pj-lens">
    <div className="pj-track" onLostPointerCapture={() => { drag.current = null; }} onPointerMove={move} onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return;
      const box = event.currentTarget.getBoundingClientRect();
      const fraction = (event.clientX - box.left) / box.width;
      const inside = fraction * 100 > x(start) && fraction * 100 < x(end);
      const pan = inside && (start > 0 || end < last);
      const side = event.target.dataset.edge || (pan ? 'pan' : fraction * 100 < (x(start) + x(end)) / 2 ? 'start' : 'end');
      drag.current = {side, origin: nearest(points, fraction), from: start, to: end};
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!event.target.dataset.edge && !pan) move(event);
    }}>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={trace} vectorEffect="non-scaling-stroke"/></svg>
      <i style={{left: `${x(start)}%`, width: `${x(end) - x(start)}%`}}/>
      {handle('start', start, 0, end - 1)}{handle('end', end, start + 1, last)}
    </div>
    <button type="button" className="pj-button" disabled={start === 0 && end === last} onClick={() => update(0, last)}
      title="还原图表区间" aria-label="还原图表区间"><RotateCcw size={14}/>全段</button>
  </div>;
}

const two = value => String(value).padStart(2, '0');
function timelineLabel(timestamp, span) {
  const date = new Date(timestamp);
  const day = `${two(date.getMonth() + 1)}/${two(date.getDate())}`;
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (span >= 31536000000) return `${date.getFullYear()}/${day}`;
  if (span >= 4 * 86400000) return day;
  if (span >= 86400000) return `${day} ${time}`;
  if (span >= 300000) return time;
  const seconds = `${time}:${two(date.getSeconds())}`;
  return span < 5000 ? `${seconds}.${String(date.getMilliseconds()).padStart(3, '0')}` : seconds;
}

function captureTime(point) {
  const ms = new Date(point.timestamp).getMilliseconds();
  return fullTime(point.timestamp) + (ms ? `.${String(ms).padStart(3, '0')}` : '');
}

function windowLabel(first, last) {
  const start = fullTime(first);
  const end = fullTime(last);
  if (start.slice(0, 10) !== end.slice(0, 10)) return `${start.slice(0, 10)} – ${end.slice(0, 10)}`;
  return `${start.slice(0, 10)}  ${timelineLabel(first, last - first)} – ${timelineLabel(last, last - first)}`;
}

// Leave space for endpoint labels that must shift inward to stay on the sheet.
function timeTicks({first, last, left, right, width}) {
  const span = last - first;
  const half = timelineLabel(first, span).length * 4.1;
  const to = Math.min(right, width - half - 1);
  const from = Math.max(half + 1, Math.min(left, to - 2 * half - 8));
  const inset = Math.max(from - left, right - to);
  const room = (right - left) / (2 * half + 12 + inset);
  const precision = span >= 4 * 86400000 ? 86400000 : span >= 300000 ? 60000 : span >= 5000 ? 1000 : 1;
  const steps = clamp(Math.floor(Math.min(room, span / precision)), 1, 9);
  return Array.from({length: to - from < 2 * half + 6 ? 1 : steps + 1}, (_, i) => {
    const x = left + (right - left) * i / steps;
    const center = i === 0 ? from : i === steps ? to : x;
    return {x, center, label: timelineLabel(Math.round(first + span * i / steps), span)};
  });
}

function geometry(points, width, price, stock) {
  const first = points[0].timestamp;
  const last = points.at(-1).timestamp;
  const quotes = price ? points.filter(p => p.price !== null) : [];
  const low = price ? Math.min(...quotes.map(p => p.price)) : null;
  const high = price ? Math.max(...quotes.map(p => p.price)) : null;
  // A distant all-interval reference must not flatten the local window.
  const scale = !price ? null : high === 0 && low === 0 ? {domain: [0, 0], ticks: [0]}
    : priceScale(low, high, high > low ? Math.max(.02, (high - low) * .12) : undefined);
  const ticks = scale?.ticks || [];
  const stockMax = Math.max(0, ...points.map(p => p.stock));
  const stockStep = Math.max(1, Math.ceil(stockMax / 4));
  const stockTicks = !stock ? [] : price && stockMax ? [0, stockMax]
    : Array.from({length: Math.ceil(stockMax / stockStep) + 1}, (_, i) => i * stockStep);
  const labelSize = Math.max(...ticks.map(v => money(v).length), ...stockTicks.map(v => String(v).length));
  const left = Math.min(width * .48, Math.ceil(labelSize * 8.2 + 15));
  const right = width - 16;
  const height = Math.round(clamp(width * .34 + 120, width < 500 ? 342 : 378, 536));
  const top = 36;
  const bottom = height - 53;
  const stockTop = price ? bottom - clamp(height * .14, 48, 76) : top;
  const priceBottom = stock ? stockTop - 35 : bottom;
  const x = p => left + (right - left) * position(p.timestamp, first, last);
  const y = value => priceBottom - position(value, ...scale.domain) * (priceBottom - top);
  const sy = value => bottom - position(value, 0, stockTicks.at(-1)) * (bottom - stockTop);
  return {width, height, left, right, top, bottom, priceBottom, stockTop, first, last, x, y, sy, ticks, stockTicks, quotes, low, high};
}

function QuoteMarks({box}) {
  const {quotes, x, y, low, high, width, left} = box;
  const marks = low === high ? [[quotes[0], quotes.length === 1 ? '报价' : '持平', -1]] : [
    [quotes.find(p => p.price === high), '高', -1], [quotes.find(p => p.price === low), '低', 1],
  ];
  return <g className="pj-marks">{marks.map(([point, label, direction]) => {
    const px = x(point);
    const py = y(point.price);
    const text = `${label} ${money(point.price)}`;
    const half = text.length * 4.3 + 4;
    const center = clamp(px, left + half - 4, width - half - 2);
    return <g key={label}>
      <path d={`M${px} ${py}v${direction * 6}L${center} ${py + direction * 12}`} stroke="var(--pj-line)" fill="none"/>
      <circle className="pj-node" cx={px} cy={py} r="4"/>
      <text x={center} y={py + direction * 22 + 4} textAnchor="middle">{text}</text>
    </g>;
  })}</g>;
}

// All geometry below is stable while the separate probe layer moves.
const Plot = React.memo(function Plot({points, box, reference}) {
  const fill = useId();
  const mesh = useId();
  const {left, right, bottom, width, height, top, priceBottom, stockTop, ticks, stockTicks, x, y, sy, quotes} = box;
  const labels = timeTicks(box);
  const axis = bottom + 26;
  const bars = stockTicks.length ? points.filter(p => p.stock !== null) : [];
  const segments = quotes.length ? runs(points, 'price') : [];
  const contours = segments.filter(group => group.length > 1).map(group => {
    const line = pathFor(group, x, p => y(p.price));
    return {line, area: `${line}V${priceBottom}H${x(group[0])}Z`};
  });
  const divisions = Math.max(1, Math.floor((right - left) / 9));
  return <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="pj-plot">
    <defs>
      <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--pj-line)" stopOpacity=".2"/><stop offset="1" stopColor="var(--pj-line)" stopOpacity=".015"/>
      </linearGradient>
      <pattern id={mesh} width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r=".8" fill="var(--pj-line)" opacity=".26"/>
      </pattern>
    </defs>
    {labels.map(({x: at, center, label}) => <g key={at}>
      <path className="pj-guide" d={`M${at} ${top}V${axis}`}/>
      <path className="pj-tick" d={`M${at} ${axis}v6`}/>
      <text x={center} y={axis + 22} textAnchor="middle">{label}</text>
    </g>)}
    <path className="pj-tick" d={`M${left} ${axis}H${right}` + Array.from({length: divisions + 1}, (_, i) =>
      `M${left + i * (right - left) / divisions} ${axis}v-${i % 5 ? 3 : 6}`).join('')}/>
    {ticks.map(v => <g key={v}><path className="pj-grid" d={`M${left - 4} ${y(v)}H${right}`}/>
      <text x={left - 12} y={y(v) + 4} textAnchor="end">{money(v)}</text></g>)}
    {bars.length > 0 && <g className="pj-stock-band">
      <rect x={left} y={stockTop} width={right - left} height={bottom - stockTop} fill="var(--pj-stock)" opacity=".045"/>
      {stockTicks.map(v => <g key={v}><path className="pj-grid" d={`M${left - 4} ${sy(v)}H${right}`}/>
        <text x={left - 12} y={sy(v) + 4} textAnchor="end">{v}</text></g>)}
      {bars.map((p, i) => {
        const at = x(p);
        const spacing = Math.min(i ? at - x(bars[i - 1]) : Infinity, i < bars.length - 1 ? x(bars[i + 1]) - at : Infinity);
        const bar = clamp(spacing * .64, 1, 20);
        return p.stock === 0 ? <path key={i} d={`M${at - 3} ${sy(0)}h6`} stroke="var(--pj-bad)" strokeWidth="3"/>
          : <rect key={i} x={at - bar / 2} y={sy(p.stock)} width={bar} height={bottom - sy(p.stock)} fill="var(--pj-stock)" opacity=".75"/>;
      })}
    </g>}
    {contours.length > 0 && <g className="pj-wash">{contours.map(({area}, i) => <g key={i}>
      <path d={area} fill={`url(#${fill})`}/><path d={area} fill={`url(#${mesh})`}/>
    </g>)}</g>}
    {reference !== null && <path key={reference} className="pj-base" d={`M${left} ${y(reference)}H${right}`}/>}
    {contours.map(({line}, i) => <path key={i} d={line} className="pj-line" pathLength="1"/>)}
    {segments.map((group, groupIndex) => <g className="pj-nodes" key={groupIndex}>{group.map((p, i) => {
      const edge = !i || i === group.length - 1;
      if (!edge && x(p) - x(group[i - 1]) < 12 && x(group[i + 1]) - x(p) < 12) return null;
      return <circle key={i} className="pj-node" cx={x(p)} cy={y(p.price)} r={edge ? 3.6 : 2.8}/>;
    })}</g>)}
    {quotes.length > 0 && <QuoteMarks box={box}/>}
  </svg>;
});

function Probe({point, box, active, locked}) {
  const {width, height, left, bottom, x, y, sy, ticks, stockTicks} = box;
  const at = x(point);
  const py = ticks.length && point.price !== null ? y(point.price) : null;
  const syAt = stockTicks.length && point.stock !== null ? sy(point.stock) : null;
  const anchor = py ?? syAt;
  const narrow = width < 450;
  const side = at > width / 2 ? 'right' : 'left';
  const offset = side === 'right' ? width - at : at;
  const limit = ticks.length && stockTicks.length ? box.stockTop : bottom;
  const style = narrow ? {[side === 'left' ? 'right' : 'left']: 0, [anchor > limit / 2 ? 'top' : 'bottom']: anchor > limit / 2 ? 3 : height - limit + 4}
    : {[side]: offset + 18, top: clamp(anchor - 52, 4, bottom - 100)};
  return <>
    <svg className="pj-probe" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={`M${at} 6V${bottom + 26}`} className="pj-hair"/>
      {active && <g className="pj-guides">
        {py !== null && <path stroke="var(--pj-line)" d={`M${left} ${py}H${at}`}/>}
        {syAt !== null && <path stroke="var(--pj-stock)" d={`M${left} ${syAt}H${at}`}/>}
      </g>}
      {syAt !== null && <rect x={at - 4.5} y={syAt - 4.5} width="9" height="9" stroke="var(--pj-sheet)" strokeWidth="2"
        fill={point.stock ? 'var(--pj-stock)' : 'var(--pj-bad)'}/>}
      {py !== null && <g transform={`translate(${at} ${py})`}>
        <circle className="pj-halo" r={locked ? 13 : 10}/><circle className="pj-node" r="5"/>
      </g>}
      <path className="pj-tip" d={`M${at - 5} ${bottom + 18}h10l-5 8z`}/>
    </svg>
    {active && <div className="pj-float" style={style} aria-hidden="true">
      <time>{captureTime(point)}</time>
      {py !== null && <strong>{money(point.price)}</strong>}
      {stockTicks.length > 0 && (!narrow || py === null) && <span data-stock={stockMeta(point).key}>{stockLabel(point)}</span>}
    </div>}
  </>;
}

function CaptureLink({point, inLog, onLocate}) {
  if (point.id == null) return null;
  return inLog ? <button type="button" onClick={() => onLocate(point.id)}>#{point.id} · 定位明细</button> : <small>#{point.id}</small>;
}

// A single instant has a target and timestamp but no invented time span or change.
function SingleInstant({point, showPrice, total, inLog, onLocate}) {
  const quote = showPrice && point.price !== null;
  return <div className="pj-instant">
    <span>{total === 1 ? '仅 1 个有效快照' : `同一时刻 · ${total} 个快照`}</span>
    <strong>{quote ? money(point.price) : stockLabel(point)}</strong>
    <span>{quote ? <span data-stock={stockMeta(point).key}>{stockLabel(point)}</span> : point.price === null ? '无报价' : money(point.price)} · {saleLabel(point)}</span>
    <i aria-hidden="true"/>
    <time dateTime={point.fetched_at}>{captureTime(point)}</time>
    <small>有不同时间的快照后可查看走势</small>
    {total === 1 && <div className="pj-reading-id"><CaptureLink {...{point, inLog, onLocate}}/></div>}
  </div>;
}

function Reading({current, locked, active, index, start, end, select, inLog, onLocate}) {
  const delta = current.priceDelta;
  return <div className="pj-reading" data-locked={locked} aria-live={locked ? 'polite' : 'off'}>
    <div><time dateTime={current.fetched_at}>{captureTime(current)}</time>
      <div className="pj-reading-id"><small>{locked ? '已锁定' : active ? '所指快照' : '末次快照'}</small>
        <CaptureLink point={current} {...{inLog, onLocate}}/></div></div>
    <div><strong>{current.price === null ? '无报价' : money(current.price)}</strong>
      <small data-tone={delta > 0 ? 'bad' : delta < 0 ? 'good' : undefined}>
        {delta === null ? '暂无可比报价' : <>较上次 {signedMoney(delta)}{current.priceDeltaPercent != null && ` · ${signedPercent(current.priceDeltaPercent)}`}</>}
      </small></div>
    <div><b data-stock={stockMeta(current).key}>{stockLabel(current)}</b><small>{saleLabel(current)}</small></div>
    <div className="pj-stepper">
      <button type="button" className="pj-button" aria-label="上一快照" title="上一快照" onClick={() => select(index - 1)} disabled={index <= start}><ChevronLeft size={16}/></button>
      <button type="button" className="pj-button" aria-label="锁定快照" aria-pressed={locked} title={locked ? '解除锁定' : '锁定快照'}
        onClick={() => select(locked ? null : index)}>{locked ? <><X size={15}/>解锁</> : <><LockKeyhole size={15}/>锁定</>}</button>
      <button type="button" className="pj-button" aria-label="下一快照" title="下一快照" onClick={() => select(index + 1)} disabled={index >= end}><ChevronRight size={16}/></button>
    </div>
  </div>;
}

// Equal timestamps share x. Use y to choose the closest observed quote or stock count.
function pointAt(points, box, px, py) {
  let hit = nearest(points, (px - box.left) / (box.right - box.left));
  const time = points[hit].timestamp;
  while (hit > 0 && points[hit - 1].timestamp === time) hit--;
  let closest = hit;
  let distance = Infinity;
  for (let i = hit; i < points.length && points[i].timestamp === time; i++) {
    const point = points[i];
    const dy = Math.min(box.ticks.length && point.price !== null ? Math.abs(py - box.y(point.price)) : Infinity,
      box.stockTicks.length && point.stock !== null ? Math.abs(py - box.sy(point.stock)) : Infinity);
    if (dy <= distance) { closest = i; distance = dy; }
  }
  return closest;
}

function Inspection({points, mode, base, baseLabel, pageRows, onLocate, capped}) {
  const plot = useRef(null);
  const hint = useId();
  const [width, setWidth] = useState(720);
  const [[start, end], setWindow] = useState([0, points.length - 1]);
  const [hover, setHover] = useState(null);
  const [pin, setPin] = useState(null);
  const visible = useMemo(() => points.slice(start, end + 1), [points, start, end]);
  const price = mode !== 'inventory' && visible.some(p => p.price !== null);
  const stock = mode !== 'price' && visible.some(p => p.stock !== null);
  const instant = visible[0].timestamp === visible.at(-1).timestamp;
  const box = useMemo(() => instant ? null : geometry(visible, width, price, stock), [visible, width, price, stock, instant]);
  const reference = price && !instant ? base : null;
  const outside = reference !== null && (reference < box.ticks[0] || reference > box.ticks.at(-1));
  useLayoutEffect(() => {
    const node = plot.current;
    const measure = () => {
      if (node.clientWidth) setWidth(node.clientWidth);
      else setHover(null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const index = hover ?? pin ?? end;
  const current = points[index];
  const inLog = current.id != null && onLocate && pageRows.some(p => p.id === current.id);
  const locked = pin !== null;
  const active = hover !== null || locked;
  const select = next => { setPin(next); setHover(null); };
  const update = (from, to) => {
    if (from === start && to === end) return;
    setWindow([from, to]);
    setHover(null);
    if (locked && (pin < from || pin > to)) setPin(null);
  };
  const locate = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) * width / rect.width;
    const py = (event.clientY - rect.top) * box.height / rect.height;
    return start + pointAt(visible, box, px, py);
  };
  const keys = event => {
    const next = stepKey(event, index, start, end);
    if (next !== null) select(next);
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(locked ? null : index);
    }
  };
  const details = `${captureTime(current)}，报价 ${money(current.price)}，较上次 ${signedMoney(current.priceDelta)}，库存 ${stockLabel(current)}，${saleLabel(current)}`;
  const zoomable = points.length > 8 && points[0].timestamp !== points.at(-1).timestamp;
  const scope = end === start ? {} : {
    role: 'slider', tabIndex: 0, onKeyDown: keys, 'aria-label': '按抓取时间查看快照', 'aria-describedby': hint,
    'aria-valuemin': start + 1, 'aria-valuemax': end + 1, 'aria-valuenow': index + 1,
    'aria-valuetext': details, 'aria-keyshortcuts': 'Enter Space Escape',
  };
  return <div className="pj-chart" onKeyDown={event => { if (event.key === 'Escape') select(null); }}>
    {!instant && <div className="pj-key">
      {price && <span className="pj-key-price"><i/>价格</span>}{stock && <span className="pj-key-stock"><i/>库存</span>}
      {mode === 'combined' && !stock && <span>库存数量未知</span>}
      {mode === 'combined' && !price && <span>暂无有效报价</span>}
      {price && baseLabel && <span className="pj-key-base">{reference !== null && !outside && <i/>}{baseLabel}
        <b>{reference === null ? '暂无' : money(reference)}</b>{outside && '（图外）'}</span>}
      <small><Clock3 size={14}/>{windowLabel(box.first, box.last)}</small>
      <span className="pj-point-count">{capped && '最近 720 次成功抓取 · '}{visible.length === points.length ? points.length : `${visible.length} / ${points.length}`} 个点</span>
    </div>}
    <div ref={plot} className="pj-scope" data-active={active} {...scope}
      onPointerDown={event => {
        if (instant || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setHover(locate(event));
      }} onPointerMove={event => {
        if (instant || !event.isPrimary) return;
        if ((!locked && event.pointerType !== 'touch') || event.currentTarget.hasPointerCapture(event.pointerId)) setHover(locate(event));
      }} onPointerLeave={() => setHover(null)} onPointerCancel={() => setHover(null)} onPointerUp={event => {
        if (instant || !event.isPrimary || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const next = locate(event);
        select(next === pin ? null : next);
      }}>
      {instant ? <SingleInstant point={current} showPrice={price} total={visible.length} {...{inLog, onLocate}}/> : <>
        <Plot points={visible} box={box} reference={outside ? null : reference}/>
        <Probe point={current} box={box} active={active} locked={locked}/>
      </>}
    </div>
    {end > start && <Reading {...{current, locked, active, index, start, end, select, inLog, onLocate}}/>}
    {zoomable && <TimeLens {...{points, start, end, update}} showPrice={mode !== 'inventory' && points.some(p => p.price !== null)}/>}
    {end > start && <div className="pj-hint" id={hint}><span>{locked ? '已锁定 · Esc 释放' : instant ? '方向键切换同一时刻的快照' : '点按或回车锁定 · 方向键逐点查看'}</span>
      {zoomable && <span>{start > 0 || end < points.length - 1 ? '拖动中段平移 · 两端缩放' : '拖动两端缩放'}</span>}</div>}
  </div>;
}

export default function PriceHistoryChart({points, stats, mode = 'combined', comparison = 'average', pageRows = [], onLocate}) {
  const data = useMemo(() => journalSeries(points, mode), [points, mode]);
  if (!data.length) return <div className="pj-message" role="status"><BarChart3 size={24}/>
    <strong>{mode === 'inventory' ? '没有公开库存数量的成功快照' : mode === 'price' ? '没有有效报价' : '暂无可绘制的成功快照'}</strong>
    <span>{mode === 'combined' ? '请调整筛选范围或查看下方抓取明细。' : '可切换图表模式或调整筛选范围。'}</span></div>;
  const [baseLabel, field] = bases[comparison] || [];
  const raw = field && stats?.[field];
  const base = raw == null || String(raw).trim() === '' || !Number.isFinite(Number(raw)) ? null : Number(raw);
  const identity = p => `${p.id ?? ''}-${p.timestamp}`;
  return <Inspection key={`${mode}-${data.length}-${identity(data[0])}-${identity(data.at(-1))}`} points={data}
    {...{mode, base, baseLabel, pageRows, onLocate}} capped={stats?.success_count > 720}/>;
}

export function ProductDetailPriceChart({points}) {
  const chartPoints = useMemo(
    () => normalizeChartPoints(points).filter(point => point.price !== null),
    [points],
  );

  if (!chartPoints.length) return <div className="detail-price-chart-empty"><BarChart3 size={24}/><strong>暂无有效价格</strong><span>完成一次成功抓取后，将按真实价格和时间绘制走势</span></div>;

  const prices = chartPoints.map(point => point.price);
  const minimum = Math.min(...prices);
  const maximum = Math.max(...prices);
  const average = prices.reduce((sum, value) => sum + value, 0) / prices.length;
  const scale = priceScale(minimum, maximum);
  const firstTimestamp = chartPoints[0].timestamp;
  const lastTimestamp = chartPoints[chartPoints.length - 1].timestamp;
  const timePadding = firstTimestamp === lastTimestamp ? 30 * 60 * 1000 : 0;
  const timeDomain = [firstTimestamp - timePadding, lastTimestamp + timePadding];
  const tickTime = timeTickFormatter(firstTimestamp, lastTimestamp);
  const minimumPoint = chartPoints.find(point => point.price === minimum);
  const maximumPoint = [...chartPoints].reverse().find(point => point.price === maximum);
  const showExtremes = minimum !== maximum && chartPoints.length > 1;
  const current = chartPoints[chartPoints.length - 1];

  return <div className="detail-price-chart">
    <div className="detail-chart-context">
      <span><i className="legend-line"/>报价曲线</span>
      <span>{compactDateRange(firstTimestamp, lastTimestamp)}</span>
    </div>
    <div className="detail-price-chart-canvas" role="img" aria-label={`商品价格趋势图，共 ${chartPoints.length} 个有效价格，当前价格 ${money(current.price)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartPoints} margin={{top: 25, right: 15, bottom: 3, left: 1}}>
          <defs>
            <linearGradient id="detailPriceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--history-price)" stopOpacity={.2}/>
              <stop offset="100%" stopColor="var(--history-price)" stopOpacity={.02}/>
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--ui-border-soft)" strokeDasharray="3 4"/>
          <XAxis dataKey="timestamp" type="number" domain={timeDomain} scale="time" tickFormatter={tickTime} minTickGap={48} tick={{fill: 'var(--ui-text-faint)', fontSize: 10}} tickLine={false} axisLine={{stroke: 'var(--ui-border)'}}/>
          <YAxis yAxisId="price" width={65} domain={scale.domain} ticks={scale.ticks} tickFormatter={value => money(value)} tick={{fill: 'var(--ui-text-muted)', fontSize: 10}} tickLine={false} axisLine={false}/>
          <Tooltip content={<ChartTooltip/>} cursor={{stroke: 'var(--ui-text-muted)', strokeDasharray: '3 3'}} isAnimationActive={false}/>
          <ReferenceLine yAxisId="price" y={average} stroke="var(--history-reference)" strokeDasharray="5 5" label={{value: `均价 ${money(average)}`, position: 'insideTopLeft', fill: 'var(--ui-text-muted)', fontSize: 10}}/>
          <Area yAxisId="price" type="stepAfter" dataKey="price" fill="url(#detailPriceFill)" stroke="none" isAnimationActive={false}/>
          <Line yAxisId="price" type="stepAfter" dataKey="price" name="价格" stroke="var(--history-price)" strokeWidth={2.5} connectNulls dot={chartPoints.length <= 48 ? {r: 2.5, fill: 'var(--ui-surface)', strokeWidth: 2} : false} activeDot={{r: 5, strokeWidth: 2, fill: 'var(--ui-surface)'}} isAnimationActive={false}/>
          {showExtremes && <ReferenceDot yAxisId="price" x={minimumPoint.timestamp} y={minimum} r={3.5} fill="var(--ui-success)" stroke="var(--ui-surface)" strokeWidth={2} label={{value: `低 ${money(minimum)}`, position: 'bottom', fill: 'var(--ui-success)', fontSize: 9}}/>}
          {showExtremes && <ReferenceDot yAxisId="price" x={maximumPoint.timestamp} y={maximum} r={3.5} fill="var(--ui-danger)" stroke="var(--ui-surface)" strokeWidth={2} label={{value: `高 ${money(maximum)}`, position: 'top', fill: 'var(--ui-danger)', fontSize: 9}}/>}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <div className="detail-chart-foot">
      <div><span><i className="legend-line"/>实际价格</span><span><i className="legend-reference"/>历史均价</span></div>
      <span>共 {chartPoints.length} 个有效价格 · 波动 {money(maximum - minimum)}</span>
    </div>
  </div>;
}
