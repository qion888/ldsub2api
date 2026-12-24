import React from 'react';
import {ArrowDown, ArrowDownUp, ArrowUp, ChevronLeft, ChevronRight, CircleDollarSign, Clock3, Layers3, ListFilter, Minus, Package, Store, Tag} from './AtlasGlyphs.jsx';
import {PRODUCT_PAGE_SIZE_OPTIONS} from './productPagination.js';
import {AtlasSelect} from './AtlasChoice.jsx';
import {usePagerAnchor} from './usePagerAnchor.js';
import './atlasCatalogControls.css';

// Shared by the catalog and quick drawer. Only the popup shows result counts.
export const QUOTE_OPTIONS = [
  {value:'all', label:'全部报价', icon:<ListFilter size={16}/>},
  {value:'quoted', label:'仅看有报价', icon:<CircleDollarSign size={16}/>},
  {value:'unquoted', label:'暂无报价', icon:<Minus size={16}/>},
];
export const SORT_OPTIONS = [
  {value:'stable', label:'当前顺序', icon:<ArrowDownUp size={16}/>},
  {value:'updated', label:'最近同步', icon:<Clock3 size={16}/>},
  {value:'price-asc', label:'价格从低到高', icon:<ArrowUp size={16}/>},
  {value:'price-desc', label:'价格从高到低', icon:<ArrowDown size={16}/>},
  {value:'name', label:'商品名称', icon:<Tag size={16}/>},
];

export function CatalogChoice({label, icon:Icon, value, options, onChange, className = ''}) {
  const entries = options.map(opt => {
    const Glyph = opt.value === 'all' ? Layers3 : Icon === Store ? (opt.value === 'standalone' ? Package : Store) : Tag;
    return {...opt, icon:opt.icon ?? <Glyph size={16}/>, detail:opt.count == null ? undefined : `${opt.count} 项`};
  });
  // Keep the current filter visible even if the source disappeared during a refresh.
  if (!entries.some(opt => opt.value === value)) {
    entries.unshift({value, label:Icon === Store ? '指定店铺' : value, icon:<Icon size={16}/>, disabled:true});
  }
  return <AtlasSelect label={label} value={value} options={entries} onChange={onChange} icon={<Icon size={15}/>}
    className={className} data-active={value !== options[0].value}/>;
}

function stepSegment(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const buttons = Array.from(event.currentTarget.querySelectorAll('button:enabled'));
  if (buttons.length < 2) return;
  event.preventDefault();
  const step = event.key === 'ArrowRight' ? 1 : -1;
  const next = buttons[(buttons.indexOf(event.target) + step + buttons.length) % buttons.length];
  next.focus();
  next.click();
}

export function AtlasSegments({label, options, value, onChange, variant = 'tabs'}) {
  const isSwitch = variant === 'switch';
  const active = options.findIndex(option => option.value === value);
  return (
    <div className={isSwitch ? 'atlas-catalog-switch' : 'atlas-catalog-tabs'}
      role="group" aria-label={label} onKeyDown={stepSegment}
      style={{'--catalog-columns': options.length}}>
      {active >= 0 && <i aria-hidden="true" style={{transform: `translateX(${active * 100}%)`}} />}
      {options.map(({value: id, label: text, count, icon: Icon, disabled}) => (
        <button key={id} type="button" disabled={disabled} aria-pressed={id === value}
          aria-label={isSwitch ? text : undefined}
          onClick={id === value ? undefined : () => onChange(id)}>
          {Icon && <Icon size={15} aria-hidden="true" />}
          <span>{text}</span>
          {count != null && <small>{count}</small>}
        </button>
      ))}
    </div>
  );
}

function pageItems(page, last) {
  if (last <= 7) return Array.from({length: last}, (_, index) => index + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, '…', last];
  if (page >= last - 3) return [1, '…', last - 4, last - 3, last - 2, last - 1, last];
  return [1, '…', page - 1, page, page + 1, '…', last];
}

export function AtlasPagination({page, pageCount, pageSize, total, onPageChange, onPageSizeChange,
  pageSizeOptions = PRODUCT_PAGE_SIZE_OPTIONS, pageSizeLimit = Infinity, label = '商品', pageSizeLabel, disabled = false}) {
  const current = Math.max(1, Math.min(page, pageCount));
  const {pagerRef, anchorPage} = usePagerAnchor({page: current, pageSize, busy: disabled});
  if (!total) return null;
  const turn = next => anchorPage(() => onPageChange(next));
  const sizes = Array.isArray(pageSizeOptions) && pageSizeOptions.length ? pageSizeOptions : PRODUCT_PAGE_SIZE_OPTIONS;
  // Keep D11 in place when a larger page size removes number buttons.
  const maxPages = Math.max(pageCount, Math.ceil(total / Math.min(...sizes.filter(size => size <= pageSizeLimit))));
  return (
    <nav ref={pagerRef} className="atlas-catalog-pagination" aria-label={`${label}目录分页`}>
      <span aria-live="polite">第 {current} / {pageCount} 页 · 共 {total} 项</span>
      <label>每页
        <AtlasSelect label={`每页${pageSizeLabel ?? label}数量`} value={pageSize} disabled={disabled}
          onChange={size => anchorPage(() => onPageSizeChange(size))}
          description={Number.isFinite(pageSizeLimit) ? `当前接口每页最多 ${pageSizeLimit} 条` : undefined}
          options={sizes.map(size => ({value:size, label:size > pageSizeLimit ? `${size}（接口上限 ${pageSizeLimit}）` : String(size), disabled:size > pageSizeLimit}))}/>
      </label>
      <div style={{'--page-slots': Math.min(7, maxPages) + 2, '--page-digits': `${String(maxPages).length}ch`}}>
        <button type="button" aria-label="上一页" title="上一页"
          disabled={disabled || current <= 1}
          onClick={() => turn(current - 1)}><ChevronLeft size={15} aria-hidden="true" /></button>
        {pageItems(current, pageCount).map((item, index) => item === '…' ? (
          <span key={`gap-${index}`} aria-hidden="true">…</span>
        ) : (
          <button type="button" key={item} aria-label={`第 ${item} 页`}
            aria-current={item === current ? 'page' : undefined}
            disabled={disabled}
            onClick={item === current ? undefined : () => turn(item)}>{item}</button>
        ))}
        <button type="button" aria-label="下一页" title="下一页"
          disabled={disabled || current >= pageCount}
          onClick={() => turn(current + 1)}><ChevronRight size={15} aria-hidden="true" /></button>
      </div>
    </nav>
  );
}

// D02 · 比例游标. The legend keeps even zero-width intervals keyboard- and touch-accessible.
export function AtlasRatioRail({label, options, value, onChange, summary}) {
  const [preview, setPreview] = React.useState(null);
  const total = options.reduce((sum, part) => sum + part.count, 0);
  const active = preview ?? value;
  const part = options.find(option => option.value === active);
  const start = part ? options.slice(0, options.indexOf(part)).reduce((sum, entry) => sum + entry.count, 0) : 0;
  const position = total && part ? (start + part.count / 2) / total * 100 : 0;
  const toggle = key => onChange(value === key ? null : key);
  const locate = event => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!total || event.clientX < box.left || event.clientX > box.right || event.clientY < box.top - 8 || event.clientY > box.bottom + 8) return null;
    let target = Math.min(.9999999, (event.clientX - box.left) / box.width) * total;
    return options.find(option => (target -= option.count) < 0)?.value ?? null;
  };
  return <div className="atlas-ratio" role="group" aria-label={label}>
    <div className="atlas-ratio-label"><span>{label}</span>
      {part ? <span>{part.label} <b>{part.count} · {total ? `${Math.round(part.count / total * 100)}%` : '--'}</b></span> : summary}
    </div>
    <div className="atlas-ratio-rail" aria-hidden="true" onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setPreview(locate(event));
    }} onPointerMove={event => { if (event.isPrimary) setPreview(locate(event)); }}
      onPointerLeave={() => setPreview(null)} onPointerCancel={() => setPreview(null)}
      onPointerUp={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const target = locate(event);
        if (target != null) toggle(target);
        setPreview(null);
      }}>
      {options.map(option => <i key={option.value} style={{flexGrow: option.count, '--tone': option.color}}
        data-dim={!!part && part.value !== option.value}/>)}
      {part && part.count > 0 && <span style={{left: `${position}%`}}/>}
    </div>
    <div className="atlas-ratio-legend" onKeyDown={stepSegment}>
      {options.map(({value: key, label: text, count, color}) => <button key={key} type="button" style={{'--tone': color}}
        aria-pressed={value === key} data-preview={preview === key} onClick={() => toggle(key)}
        onMouseEnter={() => setPreview(key)} onMouseLeave={() => setPreview(null)}
        onFocus={event => { if (event.target.matches(':focus-visible')) setPreview(key); }} onBlur={() => setPreview(null)}>
        <i/>{text}<b>{count}</b></button>)}
    </div>
  </div>;
}
