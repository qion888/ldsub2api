import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowDown, ArrowDownUp, ArrowUp, ArrowUpRight, ChartNoAxesColumn, Check,
  CircleDollarSign, Eye, Grid2X2, Layers3, LayoutList, ListFilter, Package,
  Palette, PanelRight, RefreshCw, RotateCcw, Search, ShoppingBag, Store, Tag, X, Zap,
} from './AtlasGlyphs.jsx';
import {AtlasProvider, AtlasButton, AtlasMastTitle, AtlasObs, Contours, EchoDot, Filament, IdxBadge, Kicker, ScanLine} from './atlas.js';
import {AtlasCharge, AtlasToolbar} from './AtlasActions.jsx';
import {AtlasPagination, AtlasRatioRail, AtlasSegments, CatalogChoice, QUOTE_OPTIONS, SORT_OPTIONS} from './AtlasCatalogControls.jsx';
import CatalogOrbit from './CatalogOrbit.jsx';
import ContourSignal from './ContourSignal.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {AtlasSurface} from './AtlasSurface.jsx';
import {motionAllowed} from './appearance.js';
import CatalogReceipt from './CatalogReceipt.jsx';
import ProductImage from './ProductImage.jsx';
import {
  buildCatalog, compactTime, DEFAULT_FILTERS, filterCatalog, intervalLabel,
  itemPurchasable, itemStock, itemStockLabel, itemPrice, money,
} from './productCatalog.js';
import {clampProductPage, DEFAULT_PRODUCT_PAGE_SIZE, paginateProducts, productPageCount} from './productPagination.js';
import './productOverview.css';

const STOCK = [
  {value: 'all', label: '全部'}, {value: 'in', label: '有货', color: 'var(--right)'}, {value: 'out', label: '缺货', color: '#d27936'},
  {value: 'unknown', label: '未知', color: '#628fc6'}, {value: 'off', label: '未上架', color: '#9daaba'},
];
const VIEWS = [{value: 'table', label: '列表', icon: LayoutList}, {value: 'cards', label: '卡片', icon: Grid2X2}];

// C056: keep icon hints next to their controls, including during keyboard navigation.
function ActionIcon({label, icon: Icon, spinning, ...props}) {
  return <button type="button" aria-label={label} className="catalog-key tooltip-anchor" data-tooltip={label} {...props}>
    <Icon size={16} className={spinning ? 'spin' : undefined} aria-hidden="true"/>
  </button>;
}

// Keep the lens on its own compositor layer. Pointer movement doesn't re-render the catalog.
function followPointer(event) {
  if (event.pointerType !== 'mouse' || !motionAllowed('pointer')) return;
  const box = event.currentTarget.getBoundingClientRect();
  const stage = event.currentTarget.querySelector('.catalog-stage');
  stage.style.setProperty('--orbit-x', ((event.clientX - box.left) / box.width * 2 - 1).toFixed(3));
  stage.style.setProperty('--orbit-y', ((event.clientY - box.top) / box.height * 2 - 1).toFixed(3));
}

function CatalogHeader({decoration, playable, catalog, results, stock, change, onDrawer, drawerOpen, onTheme, onRefreshAll, refreshLabel, refreshing, locked}) {
  const {counts, rows, quoted, lowest} = results;
  const count = rows.length;
  const hasItems = catalog.rows.length > 0;
  return <header className="catalog-mast" onPointerMove={followPointer}
    onPointerLeave={event => {
      const stage = event.currentTarget.querySelector('.catalog-stage');
      stage.style.removeProperty('--orbit-x');
      stage.style.removeProperty('--orbit-y');
    }}>
    <Contours className="catalog-contours"/>
    <div className="catalog-identity">
      <Kicker>PRODUCT / OVERVIEW</Kicker>
      <AtlasMastTitle className="catalog-heading" title="商品总览" icon="I13" playable={playable} index="01" total="03"
        helpLabel="报价与库存说明" help="报价和库存取自最近的本地快照。最低报价按筛选结果计算，同类最低按全部店铺的同一分类计算，均不含未上架商品。"/>
      <div className="catalog-time"><EchoDot active={refreshing} tone={catalog.lastAttempt ? 'right' : 'warn'}/>
        {catalog.lastAttempt ? <>最近抓取 <time>{compactTime(catalog.lastAttempt)}</time></> : '尚未抓取'}
      </div>
      <div className="catalog-tools">
        {onRefreshAll && <AtlasCharge type="button" data-action="refresh" onClick={onRefreshAll}
          disabled={locked || (!hasItems && !catalog.sources.length)} aria-busy={refreshing}>
          <RefreshCw size={16} className={refreshing ? 'spin' : ''}/>{refreshLabel}
        </AtlasCharge>}
        <AtlasButton type="button" onClick={onDrawer} aria-label="打开商品总览抽屉" aria-expanded={drawerOpen} aria-controls="product-overview-drawer">
          <PanelRight/>快捷总览
        </AtlasButton>
        <ActionIcon label="主题设置" icon={Palette} data-action="theme" onClick={onTheme}/>
      </div>
    </div>
    <div className="catalog-stage" aria-hidden="true">
      {decoration === 'contour' ? <ContourSignal/> : decoration !== 'quiet' && <CatalogOrbit/>}
      {refreshing && <ScanLine/>}
    </div>
    <section className="catalog-metrics" aria-label="商品统计">
      <div className="catalog-numbers">
        <div><span><Package size={14}/>{count === catalog.rows.length ? '商品总数' : '筛选结果'}</span>
          <strong key={count} className="atlas-count-in">{count}</strong></div>
        <div><span><Tag size={14}/>有效报价</span><strong key={quoted} className="atlas-count-in">{quoted}</strong></div>
        <div><span><CircleDollarSign size={14}/>最低报价</span><strong key={lowest} className="atlas-count-in">{money(lowest)}</strong></div>
      </div>
      <AtlasRatioRail label="库存分布" value={stock === 'all' ? null : stock}
        options={STOCK.slice(1).map(option => ({...option, count: counts[option.value]}))}
        onChange={key => change('stock', key ?? 'all')}
        summary={<span>有货率 <b>{counts.all ? Math.round(counts.in / counts.all * 100) + '%' : '--'}</b></span>}/>
    </section>
  </header>;
}

function CatalogFilters({catalog, filters, change, clear, active, sources}) {
  const labels = {
    shop: sources.find(source => source.value === filters.shop)?.label || '指定店铺',
    category: filters.category,
    price: QUOTE_OPTIONS.find(option => option.value === filters.price).label,
    sort: SORT_OPTIONS.find(option => option.value === filters.sort).label,
  };
  const tags = Object.keys(labels).filter(key => filters[key] !== DEFAULT_FILTERS[key]);
  return <>
    <div className="catalog-filters">
      <div className="catalog-search">
        <Search size={16} aria-hidden="true"/>
        <input type="search" value={filters.query} placeholder="搜索商品、店铺、分类或链接" aria-label="搜索商品、店铺、分类或链接"
          onChange={event => change('query', event.target.value)}/>
        {filters.query && <button type="button" aria-label="清空搜索" onClick={() => change('query', '')}><X size={15}/></button>}
      </div>
      <CatalogChoice className="catalog-select catalog-source-select" label="监控店铺" icon={Store} options={sources} value={filters.shop} onChange={v => change('shop', v)}/>
      <CatalogChoice className="catalog-select" label="商品分类" icon={Layers3} options={[{value: 'all', label: '全部分类'}, ...catalog.groups]}
        value={filters.category} onChange={v => change('category', v)}/>
      <CatalogChoice className="catalog-select" label="报价状态" icon={ListFilter} options={QUOTE_OPTIONS} value={filters.price} onChange={v => change('price', v)}/>
      <CatalogChoice className="catalog-select" label="排序方式" icon={ArrowDownUp} options={SORT_OPTIONS} value={filters.sort} onChange={v => change('sort', v)}/>
      <ActionIcon label="重置筛选" icon={RotateCcw} data-action="reset" disabled={!active} onClick={clear}/>
    </div>
    {!!tags.length && <div className="catalog-filter-tags" aria-label="已启用的筛选">
      {tags.map(key => <button type="button" key={key} onClick={() => change(key, DEFAULT_FILTERS[key])} aria-label={`取消：${labels[key]}`}>
        <span>{labels[key]}</span><X size={12}/></button>)}
    </div>}
  </>;
}

function SourceRail({sources, filters, change, catalog}) {
  return <aside className="catalog-sources" aria-label="店铺与分类">
    <Filament className="atlas-card catalog-source-panel">
      <AtlasSurface kind="orbit" />
      <div className="catalog-panel-heading"><h2>监控店铺<small>SHOP SOURCES</small></h2>
        <IdxBadge index={String(catalog.sources.filter(source => source.value !== 'standalone').length).padStart(2, '0')} total="SHOPS"/>
      </div>
      <div className="catalog-shop-list">
        {sources.map(({value, label, count, available}) => {
          const Icon = value === 'all' ? Layers3 : value === 'standalone' ? Package : Store;
          return <button type="button" key={value} aria-pressed={filters.shop === value} onClick={() => change('shop', value)}>
            <Icon size={17}/><span><strong title={label}>{label}</strong>
              <small>{value === 'all' ? `${catalog.groups.length} 个分类` : `${available} 项有货`}</small>
            </span><b>{count}</b>
          </button>;
        })}
      </div>
    </Filament>
    <Filament className="atlas-card catalog-ranking">
      <AtlasSurface kind="mesh" />
      <div className="catalog-panel-heading"><h2>分类最低价<small>CATEGORY LOWS</small></h2><ChartNoAxesColumn size={18}/></div>
      <div className="catalog-ranks">
        {catalog.ranking.length ? catalog.ranking.map(({value, count, floor}, index) => (
          <button type="button" key={value} aria-pressed={filters.category === value} title={`${value} · ${count} 项`}
            onClick={() => change('category', filters.category === value ? 'all' : value)}>
            <em>0{index + 1}</em><span>{value}</span><b>{money(floor)}</b>
            <i style={{width: `${count / catalog.ranking[0].count * 100}%`}} aria-hidden="true"/>
          </button>
        )) : <p>暂无分类报价</p>}
      </div>
    </Filament>
  </aside>;
}

function BuyButton({item, busy, onBuy, selected = false}) {
  const buying = !!busy[`buy-${item.id}`];
  const allowed = itemPurchasable(item);
  const stock = itemStock(item);
  const unavailable = ['off', 'out'].includes(stock.key) ? stock.label : itemPrice(item) === null ? '暂无报价' : '暂不可用';
  const action = selected ? `一键购买速览商品，${item.latest?.limit_count || 1} 件` : '一键购买';
  const label = allowed ? action : `当前不可购买：${unavailable}`;
  return <AtlasButton type="button" variant="primary" data-action="buy" onClick={() => onBuy(item)}
    disabled={!allowed || busy.checkout || busy.officialOrder || buying} aria-busy={buying} aria-label={label} title={label}>
    {allowed && <Zap size={14}/>}{buying ? '准备中' : !allowed ? unavailable : selected ? '一键购买' : '购买'}
  </AtlasButton>;
}

function ProductInspector({row, floor, onOpenDetail, onBuy, busy}) {
  if (!row) return null;
  const {item, title: name, shopName, category, price, stock} = row;
  const title = name || '等待商品数据';
  const open = event => onOpenDetail(item.id, event);
  return <section className="catalog-preview" aria-label="选中商品摘要">
    <Filament className="atlas-card catalog-focus-panel">
      <AtlasSurface kind="facet" />
      <div className="catalog-panel-heading"><h2>商品速览<small>IN FOCUS</small></h2><Eye size={18}/></div>
      <div className="catalog-focus atlas-slide-in" key={item.id}>
        <button type="button" className="catalog-focus-product" onClick={open} aria-label={`查看选中商品详情：${title}`}>
          <span className="catalog-image-stage"><Contours/><ProductImage item={item}/><ArrowUpRight size={18}/></span>
          <strong>{title}</strong><small>{shopName} · {category}</small>
        </button>
        <div className="catalog-focus-prices"><div>当前报价<strong>{money(price)}</strong></div><div>同类最低<strong>{money(floor)}</strong></div></div>
        <AtlasObs label="库存状态" value={itemStockLabel(item)} tone={stock.key === 'in' ? 'ok' : ''}/>
        <AtlasObs label="最近抓取" value={compactTime(item.last_attempt?.fetched_at)}/>
        <AtlasObs label="监控频率" value={intervalLabel(item.interval_seconds)}/>
        <div className="catalog-focus-actions">
          <AtlasButton type="button" onClick={open}><Eye size={15}/>完整详情</AtlasButton>
          <BuyButton item={item} onBuy={onBuy} busy={busy} selected/>
        </div>
      </div>
    </Filament>
  </section>;
}

function PriceHead({sort, change}) {
  const ascending = sort === 'price-asc';
  const descending = sort === 'price-desc';
  const SortIcon = ascending ? ArrowUp : descending ? ArrowDown : ArrowDownUp;
  return <div className="catalog-column-head" role="row">
    <span role="columnheader">商品 / 分类</span>
    <span role="columnheader" className="catalog-store">店铺</span>
    <span role="columnheader" aria-sort={ascending ? 'ascending' : descending ? 'descending' : 'none'}>
      <button type="button" onClick={() => change('sort', ascending ? 'price-desc' : 'price-asc')}
        aria-label={ascending ? '按当前报价降序' : '按当前报价升序'}>当前报价 <SortIcon size={12}/></button>
    </span>
    <span role="columnheader" className="catalog-floor">同类最低</span>
    <span role="columnheader">库存状态</span>
    <span role="columnheader" className="catalog-synced">最近同步</span>
    <span role="columnheader">操作</span>
  </div>;
}

function hoverRow(event) {
  if (event.pointerType !== 'mouse' || !motionAllowed('pointer')) return;
  const row = event.currentTarget;
  const box = row.getBoundingClientRect();
  row.style.setProperty('--spot', `${event.clientX - box.left}px ${event.clientY - box.top}px`);
}

// The same nodes and action permissions are used by the table and the card grid (C016).
function CatalogRow({row, floor, index, cards, selected, inCart, onReceipt, busy, onOpenDetail, onBuy, onAdd, onDirect, onRefresh}) {
  const {item, category, price, title: name, stock, shopName} = row;
  const title = name || '等待商品数据';
  const cell = cards ? undefined : 'cell';
  const lowest = price !== null && price === floor;
  const failed = item.last_attempt?.status === 'error' && stock.key !== 'off';
  const sync = compactTime(item.last_attempt?.fetched_at);
  const reference = Number(item.latest?.market_price) > 0 ? `参考 ${money(item.latest.market_price)}` : '';
  const loading = !!busy[`fetch-${item.id}`];
  return <article className="catalog-row" role={cards ? 'listitem' : 'row'} data-selected={selected}
    onPointerMove={hoverRow} style={{'--i': Math.min(index, 6)}}>
    <div className="catalog-item" role={cell}>
      <button type="button" className="catalog-product" title={title} aria-label={`查看商品详情：${title}`}
        onClick={event => onOpenDetail(item.id, event)}>
        <ProductImage item={item}/>
        <span><strong>{title}</strong>
          <small><Tag size={11}/><span>{category}</span><span className="catalog-inline-shop"> · {shopName}</span>{item.price_changed && <em>变价</em>}</small>
        </span>
      </button>
    </div>
    <div role={cell} className="catalog-store"><strong title={shopName}>{shopName}</strong><small>{item.latest?.goods_key || '独立监控'}</small></div>
    <div role={cell} className="catalog-price">
      {cards && <small>当前报价</small>}
      <strong>{money(price)}</strong>
      {!cards && <><small className="catalog-reference">{reference || '监控价'}</small>
        <small className="catalog-inline-floor">{lowest ? '同类最低' : `最低 ${money(floor)}`}</small></>}
    </div>
    <div role={cell} className="catalog-floor">
      {cards && <small>同类最低</small>}
      <strong>{money(floor)}</strong>
      {!cards && (lowest ? <em><Check size={10}/>当前最低</em> :
        <small>{stock.key === 'off' ? '未上架' : price !== null && floor !== null ? `高 ${money(price - floor)}` : '暂无比较'}</small>)}
    </div>
    <div role={cell} className="catalog-stock" data-stock={stock.key}>
      <span><i/>{stock.label}{stock.value !== null && <b>{stock.value}</b>}</span>
      {!cards && <small className="catalog-inline-time" title={sync}>{failed ? '抓取异常' : sync.split(' ').pop()}</small>}
    </div>
    <div role={cell} className="catalog-synced">
      {cards && <small>最近同步</small>}
      <strong title={sync}>{cards ? sync.split(' ').pop() : sync}</strong>
      {!cards && <small>{failed ? '抓取异常' : intervalLabel(item.interval_seconds)}</small>}
    </div>
    <div role={cell} className="catalog-row-tools">
      {onRefresh && <ActionIcon label="刷新商品" icon={RefreshCw} data-action="refresh" onClick={() => onRefresh(item.id)}
        disabled={busy.syncLocked || loading} spinning={loading}/>}
      <ActionIcon label="直达商品页" icon={ArrowUpRight} data-action="link" onClick={() => onDirect(item)}/>
      {inCart ? <ActionIcon label="已加入，查看购物清单" icon={Check} data-action="added" onClick={onReceipt}/> :
        <ActionIcon label="加入购买清单" icon={ShoppingBag} data-action="add" onClick={() => onAdd(item)} disabled={!itemPurchasable(item)}/>}
      <BuyButton item={item} onBuy={onBuy} busy={busy}/>
    </div>
  </article>;
}

function EmptyCatalog({filtered, query, clear}) {
  return <div className="catalog-empty atlas-slide-in">
    <AtlasBlank kind={!filtered ? 'catalog' : query.trim() ? 'search' : 'filter'} size={190}/>
    <h3>{filtered ? '暂无匹配商品' : '暂无监控商品'}</h3>
    {filtered ? <AtlasButton type="button" onClick={clear}><RotateCcw/>清除筛选</AtlasButton> : <p>在「监控面板」添加店铺或单件商品后，这里会显示最新报价。</p>}
  </div>;
}

function useCatalogLayout(list) {
  const [view, setView] = useState('table');
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  const previous = useRef(null);
  const cards = compact || view === 'cards';
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)');
    const sync = () => setCompact(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  // Capture the visible product images, not a screenshot or a second copy of the list.
  const switchView = next => {
    if (motionAllowed() && document.documentElement.dataset.transition !== 'off' && list.current) {
      previous.current = new Map();
      for (const image of list.current.querySelectorAll('.product-image')) {
        const rect = image.getBoundingClientRect();
        if (rect.bottom > 0 && rect.top < window.innerHeight) previous.current.set(image, rect);
      }
    }
    setView(next);
  };
  useLayoutEffect(() => {
    if (!previous.current) return;
    for (const [image, from] of previous.current) {
      if (!image.isConnected) continue;
      const to = image.getBoundingClientRect();
      if (!to.width || to.top >= window.innerHeight || to.bottom <= 0) continue;
      image.animate([
        {transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`},
        {transform: 'none'},
      ], {duration: 380, easing: 'cubic-bezier(.18,.82,.25,1)'});
    }
    previous.current = null;
  }, [view]);
  return {cards, compact, switchView};
}

export default function ProductOverviewView({decoration, playable, items, shops, stableOrder, busy, shoppingList, selectedId, onOpenDetail, onBuy,
  onAdd, onDirect, onRefresh, onDrawer, drawerOpen, onTheme, onRefreshAll, refreshLabel, refreshing}) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PRODUCT_PAGE_SIZE);
  const receipt = useRef(null);
  const receiptJump = useRef(null);
  const [readingList, setReadingList] = useState(false);
  const cartIds = new Set(shoppingList.cart.map(entry => entry.watch_id));
  function locate(target) {
    target.focus({preventScroll:true});
    const far = Math.abs(target.getBoundingClientRect().top) > window.innerHeight * 1.5;
    target.scrollIntoView({block:'center', behavior:far || !motionAllowed() ? 'instant' : 'smooth'});
  }
  function showList() {
    if (readingList) locate(receipt.current);
    else setReadingList(true);
  }
  function returnToCatalog() {
    setReadingList(false);
    requestAnimationFrame(() => { if (receiptJump.current) locate(receiptJump.current); });
  }
  useLayoutEffect(() => {
    if (readingList) locate(receipt.current);
  }, [readingList]);
  const list = useRef(null);
  const {cards, compact, switchView} = useCatalogLayout(list);
  const catalog = useMemo(() => buildCatalog(items, shops), [items, shops]);
  const results = useMemo(() => filterCatalog(catalog, filters, stableOrder), [catalog, filters, stableOrder]);
  const total = results.rows.length;
  const visible = paginateProducts(results.rows, page, pageSize);
  const selected = visible.find(row => String(row.item.id) === String(selectedId)) || visible[0];
  const floorFor = row => row.stock.key === 'off' ? null : catalog.categories.get(row.category).floor;
  const sources = [{value: 'all', label: '全部来源', count: items.length}, ...catalog.sources];
  const active = Object.keys(filters).some(key => filters[key] !== DEFAULT_FILTERS[key]);
  const change = (key, value) => {
    setFilters(prev => ({...prev, [key]: value}));
    setPage(1);
  };
  const clear = () => { setFilters(DEFAULT_FILTERS); setPage(1); };
  useEffect(() => {
    setPage(current => clampProductPage(current, total, pageSize));
  }, [total, pageSize]);
  const open = (id, event) => {
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    const shell = button.closest('.app-shell');
    // Anchor the reveal to the chosen item. Keyboard activation uses the product center.
    shell.style.setProperty('--catalog-x', `${event.detail ? event.clientX : rect.left + rect.width / 2}px`);
    shell.style.setProperty('--catalog-y', `${event.detail ? event.clientY : rect.top + rect.height / 2}px`);
    onOpenDetail(id);
  };

  return <AtlasProvider className="product-overview-page atlas-overview" role="region" aria-label="商品总览">
    <CatalogHeader decoration={decoration} playable={playable} catalog={catalog} results={results} stock={filters.stock} change={change} locked={busy.syncLocked}
      {...{onDrawer, drawerOpen, onTheme, onRefreshAll, refreshLabel, refreshing}}/>
    <div className="catalog-layout">
      <section className="catalog-board" aria-label="价格雷达">
        <Filament className="catalog-controls atlas-card accent">
          <div className="catalog-board-head">
            <h2>价格雷达<small>PRICE RADAR</small></h2>
            <AtlasSegments label="库存状态筛选" options={STOCK.map(s => ({...s, count: results.counts[s.value]}))}
              value={filters.stock} onChange={v => change('stock', v)}/>
            <div className="catalog-view-tools">
              {!compact && <AtlasToolbar label="商品视图" options={VIEWS.map(({icon:Icon,...entry})=>({...entry,icon:<Icon/>}))}
                value={cards ? 'cards' : 'table'} onChange={switchView}/>}
              <button type="button" className="catalog-receipt-jump" ref={receiptJump} onClick={showList}
                aria-controls="catalog-receipt" aria-label={`查看购物清单，${shoppingList.totalCart} 件`} data-filled={cartIds.size > 0}>
                <ShoppingBag size={17}/><span>购物清单</span><b key={shoppingList.totalCart}>{shoppingList.totalCart}</b>
              </button>
            </div>
          </div>
          <CatalogFilters {...{catalog, filters, change, clear, active, sources}}/>
        </Filament>
        <div className={cards ? 'catalog-grid' : 'catalog-table'} ref={list}>
          {!total ? <EmptyCatalog filtered={active} query={filters.query} clear={clear}/> :
            <div role={cards ? 'list' : 'table'} aria-label={cards ? '商品卡片列表' : '商品报价列表'}>
              {!cards && <PriceHead sort={filters.sort} change={change}/>}
              {visible.map((row, index) => <CatalogRow key={row.item.id} row={row} index={index} cards={cards}
                inCart={cartIds.has(row.item.id)} onReceipt={() => { shoppingList.onChoose(row.item.id); showList(); }} selected={selected === row} floor={floorFor(row)} onOpenDetail={open} {...{busy, onBuy, onAdd, onDirect, onRefresh}}/>)}
            </div>}
        </div>
        <AtlasPagination total={total} page={page} pageCount={productPageCount(total, pageSize)} pageSize={pageSize}
          onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }}/>
      </section>
      <SourceRail {...{sources, filters, change, catalog}}/>
      <aside className="catalog-inspector" aria-label="速览与清单" data-reading={readingList}>
        {selected && <ProductInspector row={selected} floor={floorFor(selected)} onOpenDetail={open} onBuy={onBuy} busy={busy}/>}
        <div id="catalog-receipt" className="catalog-ticket" ref={receipt} tabIndex={-1} role="group" aria-label="购物清单速览"
          onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); returnToCatalog(); } }}>
          <CatalogReceipt {...shoppingList} onDetail={open}/>
          <button type="button" className="catalog-return" onClick={returnToCatalog}><ArrowUp size={14}/>继续挑选</button>
        </div>
      </aside>
    </div>
  </AtlasProvider>;
}
