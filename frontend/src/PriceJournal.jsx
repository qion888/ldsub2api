import React, {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {AtlasProvider, AtlasSwitch, IdxBadge} from './atlas.js';
import {AlertCircle, ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight,
  Clock3, Info, Layers3, ListFilter, RefreshCw, RotateCcw, Search, Store, X} from './AtlasGlyphs.jsx';
import {AtlasSegments} from './AtlasCatalogControls.jsx';
import {AtlasSelect} from './AtlasChoice.jsx';
import {usePagerAnchor} from './usePagerAnchor.js';
import {lazyWorkspace, SurfaceLoad} from './WorkspaceLoad.jsx';
import ProductImage from './ProductImage.jsx';
import AtlasMicroTrend from './AtlasMicroTrend.jsx';
import {priceReading} from './workspaceSignal.js';
import {foldJournalPage} from './journalFold.js';
import {compactTime, itemShopName, itemStock, money} from './productCatalog.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import {AtlasSurface} from './AtlasSurface.jsx';
import ReviewDrawer from './market/ReviewDrawer.jsx';
import './priceJournal.css';

const {View: PriceHistoryChart} = lazyWorkspace('trend', '趋势图', () => import('./PriceHistoryChart.jsx'), SurfaceLoad);
const RANGES = [
  {value: 'day', label: '昨天起', days: 1}, {value: 'week', label: '7天', days: 7},
  {value: 'month', label: '30天', days: 30}, {value: 'quarter', label: '90天', days: 90},
  {value: 'all', label: '全部'},
];
const MODES = [{value: 'combined', label: '双轨'}, {value: 'price', label: '仅价格'}, {value: 'inventory', label: '仅库存'}];
const RESULTS = {all: '全部结果', success: '仅成功', error: '仅失败'};
const STOCKS = {all: '全部库存', in: '有货', out: '缺货', unknown: '库存未知'};
const BASES = {none: '无基准', previous: '上次价格', average: '区间均价', lowest: '区间最低', highest: '区间最高'};
const titleOf = item => item.latest?.title || item.name || '等待商品数据';
const dateValue = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const numberOf = value => value == null || String(value).trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const count = value => numberOf(value)?.toLocaleString('zh-CN') ?? '--';

function Change({value, percent}) {
  const delta = numberOf(value);
  const rate = numberOf(percent);
  if (delta === null) return <span className="pj-change">--</span>;
  const Arrow = delta > 0 ? ArrowUp : ArrowDown;
  return <span className="pj-change" data-tone={delta > 0 ? 'bad' : delta < 0 ? 'good' : undefined}>
    {delta === 0 ? '持平' : <><Arrow size={13}/>{delta > 0 ? '+' : '−'}{money(Math.abs(delta))}</>}
    {rate !== null && <small>{rate > 0 ? '+' : ''}{rate.toFixed(2)}%</small>}
  </span>;
}

function ProductIndex({items, selected, choose}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [focusedId, setFocusedId] = useState(null);
  const panel = useId();
  const root = useRef(null);
  const toggle = useRef(null);
  const search = useRef(null);
  const list = useRef(null);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(item => [item.latest?.title, item.name, item.url, item.latest?.goods_key, itemShopName(item)]
      .filter(Boolean).join(' ').toLowerCase().includes(needle));
  }, [items, query]);
  const startIndex = query.trim() ? 0 : Math.max(0, matches.findIndex(item => item.id === selected?.id));
  const focusedIndex = matches.findIndex(item => item.id === focusedId);
  const expanded = open || !selected;
  const updateQuery = value => {
    setQuery(value);
    setFocusedId(null);
  };
  const clearSearch = () => {
    updateQuery('');
    search.current.focus();
  };
  useEffect(() => {
    if (!open) return;
    search.current.focus();
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useLayoutEffect(() => {
    if (!expanded || !matches.length) return;
    const rail = list.current;
    // Center on a row boundary before paint, without scrolling the surrounding journal.
    const rowHeight = rail.firstElementChild.offsetHeight;
    const above = Math.floor(rail.clientHeight / rowHeight / 2);
    rail.scrollTop = Math.max(0, startIndex - above) * rowHeight;
  }, [startIndex, query, expanded, matches.length]);
  const close = () => {
    if (open) toggle.current?.focus();
    setOpen(false);
  };
  // Moving through the index previews focus only. Enter / Space commit the watch change.
  const navigate = event => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (query) clearSearch();
      else close();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || !matches.length) return;
    const rail = list.current;
    const row = event.target.parentElement === rail ? event.target : null;
    let next;
    if (event.key === 'ArrowDown') next = row ? row.nextElementSibling ?? row : rail.children[startIndex];
    if (event.key === 'ArrowUp') next = row ? row.previousElementSibling ?? search.current : rail.lastElementChild;
    if (row && event.key === 'Home') next = rail.firstElementChild;
    if (row && event.key === 'End') next = rail.lastElementChild;
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  return <div className="pj-index" ref={root} onKeyDown={expanded ? navigate : undefined} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    {selected && <button type="button" className="pj-index-toggle" ref={toggle} aria-expanded={expanded} aria-controls={panel}
      onClick={() => { updateQuery(''); setOpen(!open); }}>切换商品<ChevronDown size={15}/></button>}
    <section className="pj-index-body" aria-label="监控商品" id={panel} hidden={!expanded}>
      <div className="pj-index-head">
        <h2>{selected ? '监控商品' : '选择商品查看价格记录'}</h2>
        <span role="status" aria-atomic="true"><IdxBadge index={matches.length} total={String(items.length)}/></span>
      </div>
      <div className="pj-index-search">
        <Search size={17}/>
        <input type="search" ref={search} aria-label="搜索商品" aria-controls={`${panel}-items`} autoComplete="off"
          value={query} onChange={e => updateQuery(e.target.value)} placeholder="搜索商品、店铺或链接"/>
        {query && <button type="button" aria-label="清空商品搜索" onClick={clearSearch}><X size={16}/></button>}
      </div>
      <div className="pj-items" ref={list} id={`${panel}-items`}>
        {expanded && (!matches.length ? <div className="pj-index-empty" role="status"><Search size={20}/>没有匹配商品</div>
          : matches.map((item, index) => {
            const stock = itemStock(item);
            const label = stock.key === 'unknown' ? item.latest?.stock_label || stock.label : stock.label;
            const current = item.id === selected?.id;
            // Keep the full text in the button. Global title tooltips would obscure the index rail.
            return <button type="button" key={item.id} className="pj-item" aria-pressed={current}
              tabIndex={index === (focusedIndex < 0 ? startIndex : focusedIndex) ? 0 : -1}
              onFocus={() => setFocusedId(item.id)} onClick={() => { choose(item.id); close(); }}>
              <span className="pj-item-pin" aria-hidden="true"/>
              <span className="pj-item-face">
                <ProductImage item={item}/>
                <span className="pj-item-name"><strong>{titleOf(item)}</strong>
                  {current && <span className="pj-item-current"><Check size={13}/>当前</span>}
                </span>
                <span className="pj-item-meta"><b>{money(numberOf(item.latest?.price))}</b>
                  <span data-stock={stock.key}>{label}{stock.value !== null && ` · ${stock.value}`}</span>
                </span>
              </span>
            </button>;
          }))}
      </div>
    </section>
  </div>;
}

function ProductQuote({item, stats, filtered, children}) {
  // A catalog price can predate the selection; don't present it as a filtered result.
  const inRange = numberOf(stats.latest_price) !== null;
  const price = inRange ? stats.latest_price : numberOf(item.latest?.price);
  const time = inRange ? stats.latest_at : item.latest?.fetched_at;
  const failed = item.last_attempt?.status === 'error';
  return <header className="pj-quote">
    <AtlasSurface kind="contour" />
    <div className="pj-identity">
      <ProductImage item={item} size="large"/>
      <div><h2 title={titleOf(item)}>{titleOf(item)}</h2>
        <div className="pj-source"><Store size={14}/><span>{itemShopName(item)}</span><b>#{item.id}</b>{children}</div>
        {failed && <small data-tone="bad"><AlertCircle size={13}/> 最近抓取失败 · {compactTime(item.last_attempt.fetched_at)}</small>}
      </div>
    </div>
    <div className="pj-latest">
      <span>{inRange ? filtered ? '区间末价' : '最新报价' : '商品报价'}</span>
      <strong>{price == null ? '暂无报价' : money(price)}</strong>
      <small><Clock3 size={13}/> {time ? <time dateTime={time}>{compactTime(time)}</time> : item.last_attempt?.fetched_at ? `最近抓取 ${compactTime(item.last_attempt.fetched_at)}` : '尚未抓取'}</small>
    </div>
    {inRange && <div className="pj-deltas">
      <span>较上次</span><Change value={stats.latest_change} percent={stats.latest_change_percent}/>
      <span>区间变化</span><Change value={stats.price_change} percent={stats.price_change_percent}/>
    </div>}
  </header>;
}

function SelectField({label, options, value, onChange, disabled}) {
  return <AtlasSelect className="pj-select" label={label} value={value} onChange={onChange} disabled={disabled}
    options={Object.entries(options).map(([value, label]) => ({value, label}))}/>;
}

function JournalControls({filters, change, clear, preset, applyPreset, mode, setMode, comparison, setComparison}) {
  const [expanded, setExpanded] = useState(false);
  const panel = useId();
  const trigger = useRef(null);
  const keyword = useRef(null);
  useEffect(() => { if (expanded) keyword.current.focus(); }, [expanded]);
  const {startDate, endDate, query, status, stock} = filters;
  const active = [startDate || endDate ? `${startDate || '不限'} 至 ${endDate || '不限'}` : '',
    query && `“${query}”`, status !== 'all' && RESULTS[status], stock !== 'all' && STOCKS[stock]].filter(Boolean);
  return <div className="pj-controls">
    <div className="pj-tools">
      <AtlasSegments label="趋势时间范围（向前推算，含起止日）" options={RANGES} value={preset} onChange={applyPreset}/>
      <div className="pj-filter-actions">
        <button type="button" className="pj-button" ref={trigger} aria-expanded={expanded} aria-controls={panel}
          onClick={() => setExpanded(!expanded)}><ListFilter size={15}/>筛选{active.length > 0 && <b>{active.length}</b>}</button>
        <button type="button" className="pj-button pj-reset" aria-label="清除筛选" title="清除筛选" onClick={clear}
          disabled={!active.length}><RotateCcw size={15}/></button>
      </div>
      <div className="pj-modes">
        <AtlasSegments variant="switch" label="图表显示模式" options={MODES} value={mode} onChange={setMode}/>
        <SelectField label="价格对比" options={BASES} value={comparison} onChange={setComparison} disabled={mode === 'inventory'}/>
      </div>
    </div>
    {!expanded && active.length > 0 && <button className="pj-applied" type="button" aria-controls={panel} aria-expanded="false" onClick={() => setExpanded(true)}>
      <ListFilter size={13}/><span>{active.join(' · ')}</span><ChevronDown size={12}/></button>}
    <div className="pj-fields" id={panel} hidden={!expanded} onKeyDown={e => {
      if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.contains(e.target)) {
        e.preventDefault(); setExpanded(false); trigger.current.focus();
      }
    }}>
      <label className="pj-field pj-find"><Search size={15}/><input ref={keyword} aria-label="记录关键词" type="search" value={query}
        onChange={e => change('query', e.target.value)} placeholder="价格、库存、错误信息"/></label>
      <label className="pj-field"><span>从</span><input type="date" aria-label="开始日期" value={startDate}
        max={endDate || undefined} onChange={e => change('startDate', e.target.value)}/></label>
      <label className="pj-field"><span>至</span><input type="date" aria-label="结束日期" value={endDate}
        min={startDate || undefined} onChange={e => change('endDate', e.target.value)}/></label>
      <SelectField label="抓取结果" options={RESULTS} value={status} onChange={v => change('status', v)}/>
      <SelectField label="库存状态" options={STOCKS} value={stock} onChange={v => change('stock', v)}/>
      {startDate && endDate && startDate > endDate && <small role="alert" data-tone="bad">开始日期不能晚于结束日期</small>}
    </div>
  </div>;
}

// This ruler belongs to the whole server-side selection, not the 720-point chart window.
function IntervalSummary({stats}) {
  const low = numberOf(stats.min_price);
  const high = numberOf(stats.max_price);
  const mean = numberOf(stats.average_price);
  const marker = low !== null && high !== null && high > low && mean !== null
    ? Math.max(0, Math.min(100, (mean - low) / (high - low) * 100)) : null;
  const availability = numberOf(stats.availability_rate);
  const volatility = numberOf(stats.volatility_percent);
  return <section className="pj-summary" aria-label="筛选区间统计">
    <dl>
      <div className="pj-scale"><dt>价格区间</dt>
        <dd>{money(low)}<span className="pj-sr"> 至 </span><i aria-hidden="true">{marker !== null && <b style={{left: `${marker}%`}}/>}</i>{money(high)}</dd>
        <dd>均价 {money(mean)} · 首价 {money(stats.first_price)}</dd>
      </div>
      <div><dt>价格波动率</dt><dd>{volatility === null ? '--' : `${volatility.toFixed(2)}%`}</dd>
        <dd>{count(stats.price_change_count)} 次变价</dd></div>
      <div><dt>库存可用率</dt><dd data-tone={availability === null ? undefined : availability < 50 ? 'bad' : 'good'}>
        {availability === null ? '--' : `${availability.toFixed(1)}%`}</dd>
        <dd>{count(stats.in_stock_count)} 有货 · {count(stats.out_stock_count)} 缺货</dd></div>
      <div><dt>库存事件</dt><dd>{count(stats.restock_count)} <small>补货</small> / {count(stats.sold_out_count)} <small>缺货</small></dd>
        <dd>{count(stats.unknown_stock_count)} 条库存未知</dd></div>
    </dl>
    <details><summary><Info size={13}/>统计口径<ChevronDown size={12}/></summary>
      <ul>
        <li>快捷日期从今天向前推算，包含起止两天。趋势图取最近的成功快照，最多 720 条，按实际抓取时间排列。</li>
        <li>统计覆盖筛选后的全部记录，不随图表缩放或明细翻页改变。成功率为抓取成功数占全部结果的比例。</li>
        <li>区间变化以首末有效报价计算，较上次对比最后两次有效报价。价格尺上的菱形标出算术均价，波动率为价格标准差与均价之比。</li>
        {stats.first_at && <li>首价 {compactTime(stats.first_at)} · 最低 {compactTime(stats.min_price_at)} · 最高 {compactTime(stats.max_price_at)}</li>}
        <li>可用率只计有明确库存数量的成功快照。缺货转有货记为补货，有货转缺货记为缺货事件。</li>
      </ul>
    </details>
  </section>;
}

function Message({loading, failed, kind, size = 168, title, children}) {
  return <div className="pj-message" role={failed ? 'alert' : 'status'}>
    {loading ? <RefreshCw size={22}/> : kind && <AtlasBlank kind={kind} size={size}/>}
    {title && <strong>{title}</strong>}{children}
  </div>;
}

// History is paged newest-first. Never use an unrelated trend point as the previous row.
function snapshotRows(history) {
  let previous = null;
  return history.slice().reverse().map(point => {
    const price = numberOf(point.price);
    const delta = price !== null && previous !== null ? price - previous : null;
    if (point.status === 'success' && price !== null) previous = price;
    return {point, delta};
  }).reverse();
}

// Keep the ends reachable and reserve three adjacent numbers for the narrow layout.
function pageNumbers(page, pages) {
  if (pages <= 7) return Array.from({length: pages}, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, pages];
  if (page >= pages - 3) return [1, null, pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, null, page - 1, page, page + 1, null, pages];
}

function PageButtons({page, pages, busy, go}) {
  const first = Math.max(1, Math.min(page - 1, pages - 2));
  // Native disabled would blur the pressed button during the request or at either end.
  const action = number => {
    const blocked = busy || number < 1 || number > pages;
    return {'aria-disabled': blocked || undefined, tabIndex: blocked ? -1 : undefined,
      onClick: blocked || number === page ? undefined : () => go(number)};
  };
  return <div className="pj-pages">
    <button type="button" aria-label="上一页" title="上一页" {...action(page - 1)}><ChevronLeft size={16}/></button>
    {pageNumbers(page, pages).map((number, index) => number === null
      ? <span aria-hidden="true" key={`gap-${index}`}>…</span>
      : <button key={number} type="button" aria-label={`第 ${number} 页`} aria-current={number === page ? 'page' : undefined}
        data-near={number >= first && number < first + 3} {...action(number)}>{number}</button>)}
    <button type="button" aria-label="下一页" title="下一页" {...action(page + 1)}><ChevronRight size={16}/></button>
  </div>;
}

// 2026-12-22 · The cleanup entry opens the read-only drawer; the local switch only folds this page.
function JournalTools({busy, filtered, size, duplicates, compact, setCompact, item, points}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const {pagerRef, anchorPage} = usePagerAnchor({page: compact, busy});
  const status = busy ? '正在读取本页…' : !size ? '本页暂无记录' : filtered ? '筛选中，无法判断记录是否连续'
    : !duplicates ? '本页没有可折叠的重复记录'
    : `本页 ${size} 条，${compact ? '已' : '可'}折叠 ${duplicates} 条，${compact ? '当前' : '折叠后'}显示 ${size - duplicates} 条`;
  return <>
    <div className="pj-log-tools" ref={pagerRef}>
      <label title={status}>
        <span aria-live="polite">{compact ? `本页已折叠 ${duplicates} 条` : '折叠本页重复'}</span>
        <AtlasSwitch label="折叠本页重复记录" checked={compact} disabled={busy || !duplicates}
          onChange={value => anchorPage(() => setCompact(value))}/>
      </label>
      <button className="pj-button" type="button" ref={trigger} aria-haspopup="dialog" aria-expanded={open}
        disabled={busy} onClick={() => setOpen(true)}><Layers3 size={15}/>整理日志<ChevronDown size={12}/></button>
    </div>
    {open && <ReviewDrawer item={item} points={points} trigger={trigger} close={() => setOpen(false)}/>}
  </>;
}

function SnapshotLog({rows, stats, total, page, pageSize, onPageChange, onPageSizeChange, busy, paging, holdPage,
  filtered, clear, rowPrefix, compact, setCompact, item}) {
  const {pagerRef, anchorPage} = usePagerAnchor({page, pageSize, busy});
  const table = useRef(null);
  const entries = useMemo(() => snapshotRows(rows), [rows]);
  const grouped = useMemo(() => foldJournalPage(entries, filtered), [entries, filtered]);
  const duplicates = rows.length - grouped.length;
  const journalTools = {busy, filtered, size: rows.length, duplicates, compact: compact && duplicates > 0, setCompact, item, points: rows};
  const pages = Math.max(1, Math.ceil((paging?.total ?? total) / pageSize));
  const start = (page - 1) * pageSize + 1;
  const successes = numberOf(stats.success_count);
  const rate = total && successes !== null ? `${Math.round(successes / total * 100)}%` : '--';
  const changePage = callback => anchorPage(() => {
    if (table.current) holdPage(table.current.getBoundingClientRect().height);
    callback();
  });
  return <section className="pj-log" aria-label="抓取明细" aria-busy={busy}>
    <header>
      <h2>抓取明细</h2>
      <div className="pj-quality">有效报价 <b>{count(stats.quoted_count)}</b> 成功率 <b>{rate}</b>
        异常 <b data-tone={stats.error_count > 0 ? 'bad' : undefined}>{count(stats.error_count)}</b></div>
      <JournalTools {...journalTools}/>
      <span aria-live="polite">{busy ? '读取中…' : rows.length ? `${count(start)}–${count(Math.min(start + rows.length - 1, total))} / ${count(total)}` : `共 ${count(total)} 条`}</span>
    </header>
    {paging ? <div className="pj-page-hold" style={{height: paging.height}} role="status">正在读取第 {page} 页…</div>
      : busy ? <Message loading>正在加载历史记录…</Message> : !rows.length ? (
      // The plot already describes an empty interval. Only a separate empty page needs its own plate.
      <Message kind={page > 1 ? 'snapshot' : undefined} size={80}>
        {page > 1 ? <>此页没有记录<button className="pj-button" type="button" onClick={() => changePage(() => onPageChange(1))}>返回首页</button></>
          : filtered ? <>当前筛选条件下没有记录<button className="pj-button" type="button" onClick={clear}>清除筛选</button></> : '暂未读取到抓取记录'}
      </Message>
    ) : <table ref={table} aria-label="按记录倒序的抓取明细">
      <thead><tr>{['抓取时间', '价格', '变化', '库存', '销售状态', '抓取结果'].map(label =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{(compact ? grouped : entries).map(({point, delta, through, repeats}, index) => {
        const stock = numberOf(point.stock);
        const success = point.status === 'success';
        const sale = point.sale_status;
        return <tr key={point.id ?? index} id={point.id == null ? undefined : `${rowPrefix}-${point.id}`} tabIndex={-1}>
          <td><time dateTime={point.fetched_at}>{compactTime(point.fetched_at)}</time>
            {repeats && <small className="pj-log-through">至 {compactTime(through)}</small>}
            <small>{point.id == null ? '本地快照' : `#${point.id}`}</small></td>
          <td>{money(numberOf(point.price))}</td>
          <td><Change value={delta}/></td>
          <td><span data-stock={stock === null ? 'unknown' : stock > 0 ? 'in' : 'out'}>
            {stock === null ? point.stock_label || '库存未知' : stock > 0 ? `有货 · ${stock}` : '缺货 · 0'}</span></td>
          <td data-tone={sale === 'on_sale' ? 'good' : sale === 'off_sale' ? 'bad' : undefined}>
            {sale === 'on_sale' ? '在售' : sale === 'off_sale' ? '已下架' : '未知'}</td>
          <td data-tone={success ? 'good' : 'bad'}>{!success && <AlertCircle size={13}/>}{success ? '抓取成功' : point.error || '抓取失败'}
            {repeats && <span className="pj-log-repeats"><Layers3 size={12}/>连续 {repeats} 次</span>}</td>
        </tr>;
      })}</tbody>
    </table>}
    <nav ref={pagerRef} aria-label="抓取明细分页">
      <small>第 {page} / {busy ? '…' : pages} 页</small>
      <div className="pj-page-size">每页<AtlasSelect className="pj-select" label="每页记录数" value={pageSize}
        options={[10, 20, 50, 100].map(value => ({value, label: `${value} 条`}))}
        onChange={value => changePage(() => onPageSizeChange(Number(value)))}/></div>
      <PageButtons {...{page, pages, busy}} go={number => changePage(() => onPageChange(number))}/>
      <span>变化对比本页上一笔有效报价</span>
    </nav>
  </section>;
}

export default function PriceJournal({renderHeading, filtersPending, items, selectedId, onSelect, history, trend, meta, filters, onFiltersChange,
  onResetFilters, page, pageSize, onPageChange, onPageSizeChange, busy}) {
  const [mode, setMode] = useState('combined');
  const [comparison, setComparison] = useState('average');
  const [preset, setPreset] = useState(filters.startDate || filters.endDate ? 'custom' : 'all');
  const [compact, setCompact] = useState(false);
  const rowPrefix = useId();
  const selected = items.find(item => item.id === selectedId);
  // The parent issues the request after selection. Suppress the previous watch even for that first render.
  const switching = meta?.watchId != null && meta.watchId !== selectedId;
  const pending = Boolean(busy || switching || filtersPending);
  const failed = !pending && meta?.failed === true;
  const stats = pending || failed ? {} : meta?.stats || {};
  const total = switching || failed ? 0 : Number(meta?.total || 0);
  const rows = pending ? [] : history || [];
  // Both the interval summary and the rows disappear while loading. Reserve space, not records.
  const board = useRef(null);
  const [hold, setHold] = useState(null);
  const paging = busy && !switching && hold?.selectedId === selectedId && hold?.filters === filters ? hold : null;
  useEffect(() => { if (!paging) setHold(null); }, [paging]);
  const holdPage = height => setHold({selectedId, filters, total, height, boardHeight: board.current.getBoundingClientRect().height});
  const hasFilters = Boolean(filters.query || filters.startDate || filters.endDate || filters.status !== 'all' || filters.stock !== 'all');
  // A refresh of the same page may recompute its runs, but a different scope always starts expanded.
  useLayoutEffect(() => { setCompact(false); }, [selectedId, page, pageSize, hasFilters]);
  const resetPage = () => onPageChange(1);
  const change = (key, value) => {
    const next = {...filters, [key]: value};
    if (key === 'startDate' || key === 'endDate') setPreset(next.startDate || next.endDate ? 'custom' : 'all');
    onFiltersChange(next);
    resetPage();
  };
  const clear = () => {
    setPreset('all');
    onResetFilters();
    resetPage();
  };
  const applyPreset = value => {
    // Same local calendar boundaries as HistoryView; the endpoint includes both days.
    const {days} = RANGES.find(option => option.value === value);
    const end = new Date();
    const start = new Date(end);
    if (days) start.setDate(start.getDate() - days);
    setPreset(value);
    onFiltersChange({...filters, startDate: days ? dateValue(start) : '', endDate: days ? dateValue(end) : ''});
    resetPage();
  };
  const locate = id => {
    const key = `${rowPrefix}-${id}`;
    // The chart still addresses every original ID. Restore a missing row before focusing it.
    if (compact && !document.getElementById(key)) flushSync(() => setCompact(false));
    const row = document.getElementById(key);
    row?.focus({preventScroll: true});
    row?.scrollIntoView({block: 'center'});
  };
  const picker = <ProductIndex items={items} selected={selected} choose={id => { onSelect(id); resetPage(); }}/>;
  const failuresOnly = total > 0 && (filters.status === 'error' || Number(stats.error_count) === total);
  // Reuse the journal's scope guard and counts. Do not mix catalog prices into a filtered interval.
  const waiting = Boolean(selected && pending);
  const readings = !selected || waiting || failed ? {} : stats;
  const status = !selected ? '尚未选择商品' : waiting ? '正在读取' : failed ? '读取失败'
    : priceReading(readings.latest_price) == null ? '暂无有效报价' : hasFilters ? '区间末价' : '最新报价';
  return <>
    {renderHeading?.({status, stamp:readings.latest_at, pending:waiting,
      tone:failed ? 'warn' : priceReading(readings.latest_price) != null ? 'good' : 'neutral',
      readings: [
        {label:hasFilters ? '区间末价' : '最新报价', value:priceReading(readings.latest_price)},
        {label:'区间最低', value:priceReading(readings.min_price)},
        {label:'区间最高', value:priceReading(readings.max_price)},
      ],
      plot:<AtlasMicroTrend compact points={selected && !waiting && !failed ? trend : []} emptyLabel={status}/>,
    })}
    <AtlasProvider className="price-journal" role="region" aria-label="商品价格记录">
    <section ref={board} className="pj-board" aria-label="价格与库存走势" style={paging && {minHeight: paging.boardHeight}}>
      {!items.length ? <Message kind="watchlist" title="暂无监控商品">添加监控商品后，可在这里查看抓取记录。</Message> : !selected ? picker : <>
        <ProductQuote item={selected} stats={stats} filtered={hasFilters}>{picker}</ProductQuote>
        <JournalControls {...{filters, change, clear, preset, applyPreset, mode, setMode, comparison, setComparison}}/>
        {failed ? <Message failed kind="error" title="价格记录读取失败">暂时无法获取走势与明细。已保留当前筛选条件，请稍后重试。</Message>
          : !switching && trend?.length ? (
          // A page request refreshes the same trend. Hide stale values without discarding its local lens.
          <div className="pj-stage" aria-busy={pending}>
            {pending && <SurfaceLoad view="trend" feature="趋势数据"/>}
            <PriceHistoryChart key={selectedId} points={trend} stats={stats} mode={mode} comparison={comparison}
              pageRows={rows} onLocate={locate}/>
          </div>
        ) : pending ? <SurfaceLoad view="trend" feature="趋势数据"/> : <Message
          kind={total ? 'snapshot' : filters.query?.trim() ? 'search' : hasFilters ? 'filter' : 'price'}
          title={failuresOnly ? '只有失败记录' : total ? '暂无有效快照' : hasFilters ? '没有匹配的记录' : '尚未读取到价格记录'}>
          {failuresOnly ? '失败记录不参与绘图，请在明细中查看原因。' : hasFilters ? '可扩大时间范围或清除筛选。' : '有有效报价或库存数量后，将按抓取时间绘图。'}
          {hasFilters && <button type="button" className="pj-button pj-reset" onClick={clear}><RotateCcw size={15}/>清除筛选</button>}
        </Message>}
        {!pending && (stats.success_count > 0 || stats.quoted_count > 0) && <IntervalSummary stats={stats}/>}
      </>}
    </section>
    {selected && !failed && <SnapshotLog key={selectedId} {...{rows, stats, total, page, pageSize, onPageChange, onPageSizeChange, rowPrefix, item: selected}}
      compact={compact} setCompact={setCompact} busy={pending} paging={paging} holdPage={holdPage} filtered={hasFilters} clear={clear}/>}
    </AtlasProvider>
  </>;
}


