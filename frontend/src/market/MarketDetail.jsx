// 2026-12-22 · 商品行情抽屉正式页。视觉树与 5214 预览共用 rc-drawer，数据仍只读且按需读取单品历史。
import React, {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AtlasBlank, AtlasCharge, AtlasLead, AtlasSegments, AtlasSurface} from '../atlas.js';
import {Activity, History, Layers3, X} from '../AtlasGlyphs.jsx';
import {compactTime, money} from '../productCatalog.js';
import {inventory} from '../marketModel.js';
import {MarketPlot} from './PricePanel.jsx';
import ProductImage from '../ProductImage.jsx';
import {CardInlay} from './CardInlay.jsx';
import {collectHistory} from './observations.js';
import {observedTime} from '../workspaceSignal.js';
import ReviewDrawer from './ReviewDrawer.jsx';

const day = 86400000;
const beijingOffset = 8 * 3600000;
const dayKey = time => Math.floor((time + beijingOffset) / day);
const dayStamp = key => key * day - beijingOffset + 12 * 3600000;
const number = value => {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  return Number.isFinite(value) && value >= 0 ? value : null;
};
const stockNumber = value => {
  const result = number(value);
  return result !== null && Number.isSafeInteger(result) ? result : null;
};
const priceText = value => value == null ? '—' : money(value);
const signed = value => value == null ? '—' : value === 0 ? '持平' : `${value > 0 ? '+' : '−'}${money(Math.abs(value))}`;
const percent = value => value == null ? '' : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const round = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null;

function validReading(point) {
  return point && point.status !== 'error' && point.status !== 'failed' && !point.error;
}

// Select the latest real reading for each Beijing calendar day. Missing dates stay null.
function buildSeries(points, days, row) {
  const entries = (Array.isArray(points) ? points : []).map((point, index) => ({
    point, index, time: observedTime(point?.fetched_at),
  })).filter(entry => entry.time !== null && validReading(entry.point))
    .sort((a, b) => a.time - b.time || a.index - b.index);
  const byDay = new Map();
  entries.forEach(entry => byDay.set(dayKey(entry.time), entry));
  const latestTime = entries.at(-1)?.time ?? observedTime(row?.item?.latest?.fetched_at);
  if (latestTime === null) {
    return {dates: [], daily: [], stocks: [], points: Array.isArray(points) ? points : []};
  }
  const end = dayKey(latestTime);
  const start = end - days + 1;
  const dates = Array.from({length: days}, (_, index) => dayStamp(start + index));
  const daily = dates.map((_, index) => number(byDay.get(start + index)?.point?.price));
  const stocks = dates.map((_, index) => stockNumber(byDay.get(start + index)?.point?.stock));
  return {dates, daily, stocks, points: Array.isArray(points) ? points : []};
}

function readChanges(dates, daily) {
  return daily.flatMap((to, index) => {
    const from = index > 0 ? daily[index - 1] : null;
    if (from === null || to === null || from === to) return [];
    return [{date: dates[index], from, to}];
  }).reverse();
}

function fallbackSeries(row, days) {
  const values = Array.isArray(row?.daily) ? row.daily.slice(-days) : [];
  const current = observedTime(row?.item?.latest?.fetched_at);
  if (current === null || !values.length) return {dates: [], daily: [], stocks: [], points: row?.points || []};
  const end = dayKey(current), start = end - values.length + 1;
  return {
    dates: values.map((_, index) => dayStamp(start + index)),
    daily: values.map(number),
    stocks: values.map(() => null),
    points: row?.points || [],
  };
}

function QuoteLoading() {
  return <div className="mp-detail-loading" role="status" aria-live="polite">
    <Activity size={20}/><span>正在读取报价记录…</span>
  </div>;
}

function QuoteFailure({retry}) {
  return <div className="mp-detail-loading" role="alert">
    <AtlasBlank kind="error" size={72}/><span>读取报价失败</span>
    <button type="button" className="rc-secondary-action" onClick={retry}><span>重试</span></button>
  </div>;
}

export default function MarketDetail({row, trigger, close, journal, request, observations}) {
  const panel = useRef(null), title = useRef(null), cleanup = useRef(null), id = useId();
  const [review, setReview] = useState(false), [view, setView] = useState('price');
  const [history, setHistory] = useState(null), [attempt, retry] = useState(0);
  const {item, flags} = row;
  const days = 30;

  useEffect(() => {
    if (typeof request !== 'function') {
      setHistory({trend: [], stats: null, failed: false});
      return undefined;
    }
    const controller = new AbortController();
    const end = new Date(), start = new Date(end);
    start.setDate(start.getDate() - days + 1);
    const params = new URLSearchParams({
      limit: '720', offset: '0', status: 'all', stock: 'all',
      start_date: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`,
      end_date: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`,
    });
    setHistory(null);
    request(`/watches/${row.id}/history?${params}`, {signal: controller.signal}).then(payload => {
      if (controller.signal.aborted) return;
      const trend = Array.isArray(payload) ? payload : payload?.trend ?? payload?.items;
      if (!Array.isArray(trend)) throw new Error('Invalid trend');
      collectHistory(observations, row.id, trend);
      setHistory({trend, stats: payload?.stats || null, failed: false});
    }).catch(() => {
      if (!controller.signal.aborted) setHistory({trend: [], stats: null, failed: true});
    });
    return () => controller.abort();
  }, [row.id, request, observations, attempt]);

  useLayoutEffect(() => {
    const node = panel.current, opener = trigger.current;
    node.showModal();
    title.current?.focus({preventScroll: true});
    return () => {node.close(); opener?.focus?.({preventScroll: true});};
  }, [trigger]);

  const rawPoints = history?.trend?.length ? history.trend : row.points?.length ? row.points : [item.latest];
  const series = useMemo(() => {
    const loaded = buildSeries(rawPoints, days, row);
    return loaded.daily.length ? loaded : fallbackSeries(row, days);
  }, [rawPoints, row, days]);
  const values = series.daily.filter(Number.isFinite);
  const low = values.length ? Math.min(...values) : number(row.low);
  const high = values.length ? Math.max(...values) : number(row.high);
  const latest = values.at(-1) ?? number(row.price);
  const first = values.length > 1 ? values.find(Number.isFinite) : number(row.base);
  const delta = first !== null && latest !== null ? round(latest - first) : number(row.delta);
  const pct = first !== null && first !== 0 && delta !== null ? delta / first * 100 : number(row.pct);
  const changes = useMemo(() => readChanges(series.dates, series.daily), [series]);
  const loading = history === null && typeof request === 'function';
  const failed = Boolean(history?.failed);
  const hasPlot = series.dates.length > 1 && (view === 'price' ? series.daily : series.stocks).some(Number.isFinite);
  const reviewPoints = history?.trend?.length ? history.trend : row.points?.length ? row.points : [item.latest];

  return createPortal(<dialog ref={panel} className="atlas rc-drawer mp-detail" aria-labelledby={id}
    onCancel={event => {event.preventDefault(); if (!review) close();}}
    onClick={event => {if (event.target === panel.current && !review) close();}}>
    <div className="rc-shell">
      <header className="rc-head"><AtlasLead/><Activity size={21}/><h2 id={id} tabIndex={-1} ref={title}>商品行情</h2>
        <span>近 {days} 日</span><button type="button" aria-label="关闭商品行情" onClick={close}><X size={19}/></button></header>
      <div className="rc-body">
        <div className="rc-product"><ProductImage item={item} size="normal"/><div><strong>{row.title}</strong>
          <p>{row.name} · {row.category} · {item.latest?.goods_key || `#${row.id}`}</p></div></div>
        <div className="mp-ticket"><CardInlay kind="crystal-paper"/><AtlasSurface kind="facet"/>
          <div><p>{flags.error ? '最近抓取失败 · 上次报价' : '当前报价'}</p><strong>{priceText(latest)}</strong><p>{compactTime(item.latest?.fetched_at)}</p></div>
          <dl><div><dt>较期初</dt><dd data-move={delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}>{signed(delta)} {percent(pct)}</dd></div>
            <div><dt>日样低 / 高</dt><dd>{low == null ? '—' : `${money(low)} – ${money(high)}`}</dd></div>
            <div><dt>库存</dt><dd>{inventory(row)}</dd></div></dl>
        </div>
        <div className="mp-subhead"><h3>单品走势</h3><AtlasSegments label="商品走势指标" variant="switch" value={view} onChange={setView}
          options={[{value: 'price', label: '报价'}, {value: 'stock', label: '库存'}]}/></div>
        {loading ? <QuoteLoading/> : failed && !hasPlot ? <QuoteFailure retry={() => {retry(value => value + 1);}}/> : hasPlot ?
          <MarketPlot key={view} stock={view === 'stock'} label={view === 'stock' ? '每日库存' : '当日报价'}
            dates={series.dates} lines={[{name: view === 'stock' ? '每日库存' : '当日报价', values: view === 'stock' ? series.stocks : series.daily}]}/> :
          <div className="mp-detail-loading" role="status"><AtlasBlank kind={view === 'stock' ? 'waiting' : 'price'} size={72}/><span>{view === 'stock' ? '没有可用库存读数' : '没有可用报价'}</span></div>}
        <div className="mp-subhead"><h3>日间变价</h3><span>{changes.length} 次</span></div>
        <p>从最近报价起每隔 24 小时取一笔。日内波动请查看价格记录。</p>
        {changes.length ? changes.map(change => <div className="mp-event" key={`${change.date}-${change.from}-${change.to}`}>
          <time>{compactTime(change.date).slice(0, 5)}</time><span>{money(change.from)} → {money(change.to)}</span>
          <b data-move={change.to - change.from > 0 ? 'up' : 'down'}>{signed(round(change.to - change.from))}</b>
        </div>) : <p className="mp-fallback">{values.length < 2 ? '可比报价不足' : '相邻日样没有变价'}</p>}
      </div>
      <footer className="rc-foot"><button type="button" className="rc-secondary-action" onClick={() => setReview(true)} aria-haspopup="dialog" ref={cleanup}>
        <CardInlay kind="calibration-corner"/><Layers3 size={16}/><span>清理日志</span></button>
        <AtlasCharge onClick={() => journal(row.id)}><History size={16}/>查看价格记录</AtlasCharge>
      </footer>
    </div>
    {review && <ReviewDrawer item={item} points={reviewPoints} trigger={cleanup} close={() => setReview(false)}/>}
  </dialog>, document.body);
}
