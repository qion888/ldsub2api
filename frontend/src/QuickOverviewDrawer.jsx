import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {AtlasProvider} from './atlas.js';
import {AtlasPagination, AtlasSegments, CatalogChoice, QUOTE_OPTIONS, SORT_OPTIONS} from './AtlasCatalogControls.jsx';
import {
  ArrowDownUp, ArrowUp, ArrowUpRight, ChevronDown, CircleDollarSign, Layers3,
  RefreshCw, RotateCcw, Search, ShoppingBag, SlidersHorizontal, Store, X, Zap,
} from './AtlasGlyphs.jsx';
import ProductImage from './ProductImage.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {buildCatalog, DEFAULT_FILTERS, filterCatalog, itemPurchasable, itemStockLabel, money} from './productCatalog.js';
import {clampProductPage, DEFAULT_PRODUCT_PAGE_SIZE, paginateProducts, productPageCount} from './productPagination.js';
import './quickOverview.css';

const STOCK = [
  ['all', '全部'], ['in', '有货'], ['out', '缺货'], ['unknown', '未知'], ['off', '未上架'],
];
// The scale measures quote coverage, not the price range or the stock level.
function OverviewHead({id, online, source, total, quoted, lowest, onClose, closeRef}) {
  return <header className="qo-head">
    <div className="qo-identity">
      <div><h2 id={`${id}-title`}>快捷总览</h2>
        <span className="qo-service" data-online={!!online}><i/>{online ? '在线' : '离线'}</span>
      </div>
      <span className="qo-source"><Store size={13}/>{source}</span>
    </div>
    <div className="qo-gauge" aria-live="polite" aria-atomic="true">
      <span><b>{total}</b> 项商品</span><span><b>{quoted}</b> 项报价</span>
      <span className="qo-ruler" aria-hidden="true"><i style={{width: `${total ? quoted / total * 100 : 0}%`}}/></span>
    </div>
    <div className="qo-low"><span>最低报价</span><strong>{money(lowest)}</strong></div>
    <button ref={closeRef} type="button" className="qo-close" aria-label="关闭商品总览" onClick={onClose}><X size={19}/></button>
  </header>;
}

// Only suggest searchable names from the current local matches. Never expose raw URLs here.
function suggestionsFor(rows, query) {
  const needle = query.trim().toLowerCase();
  const hits = new Map();
  if (needle) {
    for (const row of rows) {
      for (const [text, kind] of [[row.title, '商品'], [row.shopName, '店铺'], [row.category, '分类']]) {
        const candidate = text.toLowerCase();
        if (candidate !== needle && candidate.includes(needle)) hits.set(text, kind);
        if (hits.size === 4) return [...hits];
      }
    }
  }
  return [...hits];
}

function QuickSearch({id, inputRef, query, rows, onChange}) {
  const [suggest, setSuggest] = useState(false);
  const [active, setActive] = useState(-1);
  const hits = useMemo(() => suggest ? suggestionsFor(rows, query) : [], [suggest, rows, query]);
  const expanded = hits.length > 0;
  const dismiss = () => { setSuggest(false); setActive(-1); };
  const choose = text => {
    onChange(text);
    inputRef.current.focus({preventScroll: true});
    dismiss();
  };
  function keyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && expanded) {
      event.stopPropagation();
      event.preventDefault();
      dismiss();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const options = suggest ? hits : suggestionsFor(rows, query);
      if (!options.length) return;
      event.preventDefault();
      setSuggest(true);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((hits[active] ? active + delta + options.length : delta > 0 ? 0 : options.length - 1) % options.length);
    } else if (event.key === 'Enter' && expanded) {
      event.preventDefault();
      if (hits[active]) choose(hits[active][0]);
      else dismiss();
    }
  }
  return <div className="qo-search">
    <Search size={16}/>
    <input ref={inputRef} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={expanded}
      aria-controls={id} aria-activedescendant={hits[active] ? `${id}-${active}` : undefined}
      aria-label="搜索商品、店铺、分类或链接" placeholder="搜索商品、店铺、分类或链接" value={query}
      onFocus={() => setSuggest(true)} onBlur={dismiss} onKeyDown={keyDown}
      onChange={event => { setSuggest(true); setActive(-1); onChange(event.target.value); }}/>
    {query && <button type="button" aria-label="清空搜索" onClick={() => choose('')}><X size={15}/></button>}
    <div id={id} role="listbox" aria-label="搜索建议" className="qo-hits" hidden={!expanded}>
      {hits.map(([text, kind], index) => <button type="button" key={text} tabIndex={-1} role="option"
        id={`${id}-${index}`} aria-selected={active === index} onMouseDown={event => event.preventDefault()}
        onClick={() => choose(text)}><small>{kind}</small><span>{text}</span></button>)}
    </div>
  </div>;
}

function OverviewFilters({id, catalog, results, filters, change, clear, activeCount, inputRef}) {
  const [expanded, setExpanded] = useState(false);
  const toggleRef = useRef(null);
  const sources = [{value: 'all', label: '全部店铺', count: catalog.rows.length}, ...catalog.sources];
  if (!sources.some(entry => entry.value === 'standalone')) sources.push({value: 'standalone', label: '独立监控', count: 0});
  const advanced = [
    {key: 'category', label: '商品分类', icon: Layers3, options: [{value: 'all', label: '全部分类'}, ...catalog.groups]},
    {key: 'price', label: '报价状态', icon: CircleDollarSign, options: QUOTE_OPTIONS},
    {key: 'sort', label: '排序方式', icon: ArrowDownUp, options: SORT_OPTIONS},
  ];
  const applied = advanced.filter(({key}) => filters[key] !== DEFAULT_FILTERS[key]);
  function collapse(event) {
    if (event.key !== 'Escape' || !expanded || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    event.preventDefault();
    setExpanded(false);
    toggleRef.current.focus();
  }
  return <section className="qo-filters" aria-label="筛选与排序" onKeyDown={collapse}>
    <div className="qo-tools">
      <QuickSearch id={`${id}-hits`} inputRef={inputRef} query={filters.query} rows={results.rows} onChange={v => change('query', v)}/>
      <CatalogChoice className="qo-choice" label="监控店铺" icon={Store} value={filters.shop} options={sources} onChange={v => change('shop', v)}/>
      <button ref={toggleRef} type="button" className="qo-toggle" aria-label="高级筛选与排序"
        aria-expanded={expanded} aria-controls={`${id}-advanced`} data-applied={!!applied.length}
        onClick={() => setExpanded(!expanded)}>
        <SlidersHorizontal size={16}/><span>高级筛选</span>{!!applied.length && <b>{applied.length}</b>}<ChevronDown size={13}/>
      </button>
      <button type="button" className="qo-reset" aria-label="清除抽屉筛选" disabled={!activeCount} onClick={clear}>
        <RotateCcw size={16}/><span>重置</span>{!!activeCount && <b>{activeCount}</b>}
      </button>
    </div>
    <div className="qo-advanced" id={`${id}-advanced`} hidden={!expanded}>
      {advanced.map(({key, ...props}) => <CatalogChoice className="qo-choice" key={key} {...props} value={filters[key]} onChange={v => change(key, v)}/>)}
    </div>
    {!expanded && !!applied.length && <div className="qo-applied">
      {applied.map(({key, options, label}) => {
        const text = options.find(o => o.value === filters[key])?.label || filters[key];
        return <button key={key} type="button" aria-label={`清除${label}：${text}`}
          onClick={() => { change(key, DEFAULT_FILTERS[key]); toggleRef.current.focus(); }}><span>{text}</span><X size={12}/></button>;
      })}
    </div>}
    <AtlasSegments label="库存状态筛选" value={filters.stock} onChange={v => change('stock', v)}
      options={STOCK.map(([value, label]) => ({value, label, count: results.counts[value]}))}/>
  </section>;
}

function RowAction({icon: Icon, label, text, busy, ...props}) {
  return <button type="button" className="qo-action tooltip-anchor" aria-label={label} data-tooltip={label} aria-busy={busy} {...props}>
    <Icon size={16} className={busy ? 'spin' : ''}/><span>{busy ? '刷新中' : text}</span>
  </button>;
}

function QuoteRow({row, index, floor, selected, busy, onOpenDetail, onBuy, onAdd, onDirect, onRefresh}) {
  const {item, stock, category, shopName, price} = row;
  const title = row.title || '等待商品数据';
  const purchasable = itemPurchasable(item);
  const buying = !!busy[`buy-${item.id}`];
  const refreshing = !!busy[`fetch-${item.id}`];
  const lowest = price !== null && price === floor && stock.key !== 'off';
  return <article className="qo-row" data-selected={selected} aria-label={title}>
    <button className="qo-detail" type="button" aria-label={`查看商品详情：${title}`} aria-current={selected || undefined}
      onClick={event => onOpenDetail(item.id, event.currentTarget)}>
      <span className="qo-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      <ProductImage item={item}/>
      <span className="qo-copy">
        <strong>{title}</strong>
        <span className="qo-meta"><span>{shopName}</span><i/>{category}</span>
        <span className="qo-state"><span data-stock={stock.key}><i/>{itemStockLabel(item)}</span>
          {!!item.price_changed && <em>变价</em>}
        </span>
      </span>
      <span className="qo-price" data-lowest={lowest}>
        <strong>{money(price)}</strong>
        <small>{floor === null ? '暂无最低价' : <><span>同类最低</span><b>{money(floor)}</b></>}</small>
      </span>
    </button>
    <div className="qo-actions" role="group" aria-label={`${title}的操作`}>
      {onRefresh && <RowAction label="刷新商品" text="刷新" icon={RefreshCw} onClick={() => onRefresh(item.id)}
        disabled={busy.syncLocked || refreshing} busy={refreshing}/>}
      <RowAction label="直达商品页" text="直达" icon={ArrowUpRight} onClick={() => onDirect(item)}/>
      <RowAction label="加入购买清单" text="清单" icon={ShoppingBag} disabled={!purchasable} onClick={() => onAdd(item)}/>
      <button className="qo-buy" type="button" disabled={!purchasable || busy.checkout || busy.officialOrder || buying} aria-busy={buying} onClick={() => onBuy(item)}>
        {buying ? <RefreshCw size={14} className="spin"/> : <Zap size={15}/>}{buying ? '准备中' : '一键购买'}
      </button>
    </div>
  </article>;
}

function handleDrawerKey(event, onClose) {
  if (event.key === 'Escape') {
    // The workspace also listens on window. Don't let it dismiss a second layer or cancel an IME edit.
    event.stopPropagation();
    if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onClose();
    return;
  }
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const nodes = Array.from(event.currentTarget.querySelectorAll('button:enabled, input:enabled, select:enabled, a[href], [tabindex="0"]'))
    .filter(node => node.tabIndex >= 0 && node.getClientRects().length);
  const start = nodes[0], end = nodes.at(-1);
  if (event.target === (event.shiftKey ? start : end)) {
    event.preventDefault();
    (event.shiftKey ? end : start)?.focus();
  }
}

export function QuickOverviewDrawer({
  id, open, covered = false, online, items, shops, stableOrder, busy = {}, selectedId, shopFilter,
  onClose, onOpenDetail, onBuy, onAdd, onDirect, onRefresh, onShopFilter,
}) {
  const [filters, setFilters] = useState(() => ({...DEFAULT_FILTERS, shop: shopFilter == null ? 'all' : String(shopFilter)}));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PRODUCT_PAGE_SIZE);
  const closeRef = useRef(null);
  const inputRef = useRef(null);
  const scrollRef = useRef(null);
  const returnPoint = useRef(null);
  const catalog = useMemo(() => buildCatalog(items, shops), [items, shops]);
  const results = useMemo(() => filterCatalog(catalog, filters, stableOrder), [catalog, filters, stableOrder]);
  const total = results.rows.length;
  const current = clampProductPage(page, total, pageSize);
  const visible = paginateProducts(results.rows, current, pageSize);
  const activeCount = Object.keys(DEFAULT_FILTERS).filter(key =>
    key === 'query' ? filters.query.trim() : filters[key] !== DEFAULT_FILTERS[key]).length;
  const source = filters.shop === 'all' ? `${shops.length} 家店铺` : filters.shop === 'standalone' ? '独立监控'
    : catalog.sources.find(s => s.value === filters.shop)?.label || '指定店铺';

  useEffect(() => {
    // The host only knows numbered shops and null; standalone is local to the drawer.
    setFilters(prev => {
      const shop = shopFilter == null ? (prev.shop === 'standalone' ? 'standalone' : 'all') : String(shopFilter);
      return shop === prev.shop ? prev : {...prev, shop};
    });
    setPage(1);
  }, [shopFilter]);
  useEffect(() => { setPage(current); }, [current]);

  useLayoutEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const close = closeRef.current;
    scrollRef.current.scrollTop = 0;
    close.focus({preventScroll: true});
    // Some engines apply the visibility / inert change after this layout effect.
    // Retry once, but never move focus away from a control the user has reached.
    let retry;
    if (document.activeElement !== close) {
      retry = window.requestAnimationFrame(() => {
        if (document.activeElement === previous || document.activeElement === document.body) {
          close.focus({preventScroll: true});
        }
      });
    }
    return () => {
      if (retry != null) window.cancelAnimationFrame(retry);
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({preventScroll: true});
    };
  }, [open, id]);

  function change(key, value) {
    setFilters(prev => ({...prev, [key]: value}));
    setPage(1);
    if (key === 'shop') onShopFilter?.(value === 'all' || value === 'standalone' ? null : Number(value));
  }
  function backToFilters() {
    scrollRef.current.scrollTop = 0;
    inputRef.current.focus({preventScroll: true});
  }
  function clear() {
    setFilters(DEFAULT_FILTERS);
    setPage(1);
    onShopFilter?.(null);
    backToFilters();
  }
  // Only a fresh opening goes to the top. A trip into detail restores the exact
  // row, even when a background refresh replaced or filtered out the product.
  function inspect(itemId, trigger) {
    returnPoint.current = {trigger, top:scrollRef.current.scrollTop};
    onOpenDetail(itemId);
  }
  useLayoutEffect(() => {
    if (!open) { returnPoint.current = null; return; }
    const point = returnPoint.current;
    if (!point || covered) return;
    returnPoint.current = null;
    scrollRef.current.scrollTop = point.top;
    (point.trigger.isConnected ? point.trigger : closeRef.current).focus({preventScroll:true});
  }, [open, covered]);

  return <>
    <div className={`drawer-backdrop qo-scrim${open && !covered ? ' open' : ''}`} onClick={onClose} aria-hidden="true"/>
    <aside id={id} className={`product-overview-drawer qo-drawer${open ? ' open' : ''}`} role="dialog"
      aria-labelledby={`${id}-title`} data-covered={open && covered || undefined} aria-modal={open && !covered}
      aria-hidden={!open || covered} inert={!open || covered ? true : undefined}
      onKeyDown={event => handleDrawerKey(event, onClose)}>
      <AtlasProvider className="qo-shell">
        <OverviewHead {...{id, online, source, total, onClose, closeRef}} quoted={results.quoted} lowest={results.lowest}/>
        <div className="qo-scroll" ref={scrollRef}>
          <OverviewFilters {...{id, catalog, results, filters, change, clear, activeCount, inputRef}}/>
          <section className="qo-list" aria-label="商品报价列表" tabIndex={-1}>
            {visible.map((row, index) => <QuoteRow key={row.item.id} row={row} selected={selectedId === row.item.id}
              index={stableOrder.get(row.item.id) ?? index} floor={catalog.categories.get(row.category).floor}
              onOpenDetail={inspect} {...{busy, onBuy, onAdd, onDirect, onRefresh}}/>)}
            {!total && <div className="qo-empty">
              <AtlasBlank kind={!activeCount ? 'watchlist' : filters.query.trim() ? 'search' : 'filter'} size={150}/>
              {activeCount ? <><strong>暂无匹配商品</strong>
                <button type="button" onClick={clear}><RotateCcw size={15}/>清除筛选</button></>
                : <><strong>暂无监控商品</strong><span>在监控面板添加店铺或单件商品后，这里会显示本地报价。</span></>}
            </div>}
          </section>
          <AtlasPagination page={current} pageCount={productPageCount(total, pageSize)} pageSize={pageSize} total={total}
            onPageChange={setPage} onPageSizeChange={value => { setPageSize(value); setPage(1); }}/>
          <footer className="qo-note">
            <span>报价取自本地快照。最低报价按筛选结果计算，同类最低按全部店铺的同一分类计算，均不含未上架商品。</span>
            <button type="button" onClick={backToFilters}><ArrowUp size={14}/>回到筛选</button>
          </footer>
        </div>
      </AtlasProvider>
    </aside>
  </>;
}