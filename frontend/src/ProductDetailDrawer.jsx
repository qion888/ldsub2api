import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {AtlasButton, AtlasCharge, AtlasIcon, AtlasObs, AtlasProvider, Contours, EchoDot, IdxBadge, Kicker} from './atlas.js';
import {AlertCircle, ArrowUpRight, BadgePercent, Check, ChevronLeft, RefreshCw, ShoppingBag, Store, Tag, X, Zap} from './AtlasGlyphs.jsx';
import {AtlasEchoProbe} from './AtlasEchoProbe.jsx';
import ProductImage from './ProductImage.jsx';
import {
  compactTime, intervalLabel, itemCategory, itemIsUnlisted, itemPrice, itemPurchasable,
  itemShopName, itemStock, itemStockLabel, money,
} from './productCatalog.js';
import {motionAllowed} from './appearance.js';
import {lazyWorkspace, SurfaceLoad} from './WorkspaceLoad.jsx';
import './productDetailDrawer.css';

const {View: ProductDetailPriceChart} = lazyWorkspace('detail-trend', '价格走势', () => import('./PriceHistoryChart.jsx')
  .then(module => ({default: module.ProductDetailPriceChart})), SurfaceLoad);
const CHAPTERS = [
  ['detail-overview', '概览'], ['detail-quality', '监控质量'],
  ['detail-price-history', '价格走势'], ['detail-product-info', '商品信息'],
];
const EMPTY = [];

function numberOrNull(value) {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

// The paged rows arrive newest first. The chart is a separate, time-ordered window
// of successful captures. Neither its denominator nor its minimum is the page's.
function summarize(history, trend, historyTotal) {
  const successes = history.filter(row => row.status === 'success').length;
  const errors = history.filter(row => row.status === 'error').length;
  const times = history.map(row => Date.parse(row.fetched_at)).filter(Number.isFinite);
  const points = trend.filter(row => row.status === 'success' && numberOrNull(row.price) !== null
    && Number.isFinite(Date.parse(row.fetched_at)))
    .sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at) || a.id - b.id);
  const prices = points.map(row => Number(row.price));
  const count = prices.length;
  const delta = count < 2 ? null : prices[count - 1] - prices[count - 2];
  return {
    successes, errors, rate: history.length ? Math.round(successes * 100 / history.length) : null,
    earliest: times.length ? compactTime(Math.min(...times)) : '--',
    total: numberOrNull(historyTotal) ?? Math.max(history.length, trend.length), points,
    min: count ? Math.min(...prices) : null,
    max: count ? Math.max(...prices) : null,
    mean: count ? prices.reduce((sum, price) => sum + price, 0) / count : null,
    delta, changeLabel: delta === null ? '暂无对比' : delta === 0 ? '价格稳定' : `${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}`,
  };
}

function useChapters(open, id) {
  const scroller = useRef(null);
  const stops = useRef([]);
  const [active, setActive] = useState(0);
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!open || !view) return;
    view.scrollTop = 0;
    setActive(0);
    const sections = Array.from(view.children);
    const locate = () => {
      if (!stops.current.at(-1)) return;
      const index = stops.current.findLastIndex((top, i, all) =>
        view.scrollTop >= top - (i ? Math.min(92, (top - all[i - 1]) / 3) : 0));
      setActive(Math.max(0, index));
    };
    const measure = () => {
      const end = Math.max(0, view.scrollHeight - view.clientHeight);
      // Reserve distinct destinations for short final sections on tall displays.
      const gap = Math.min(96, end / (sections.length - 1));
      stops.current = sections.map((section, i) => Math.min(section.offsetTop, end - (sections.length - 1 - i) * gap));
      locate();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    sections.forEach(section => observer.observe(section));
    view.addEventListener('scroll', locate, {passive: true});
    return () => {
      view.removeEventListener('scroll', locate);
      observer.disconnect();
    };
  }, [open, id]);

  function jump(event, index) {
    event.preventDefault();
    const view = scroller.current;
    view.children[index].focus({preventScroll: true});
    if (!stops.current.at(-1)) setActive(index);
    view.scrollTo({top: stops.current[index], behavior: motionAllowed() ? 'smooth' : 'instant'});
  }
  return {scroller, active, jump};
}

function DrawerHeader({item, active, jump, previews, onClose, closeRef, fromOverview}) {
  return <header className="pdd-head">
    <div className="pdd-heading">
      <Kicker><h2>商品详情</h2></Kicker>
      {item && <IdxBadge index={`#${item.id}`}/>}
    </div>
    {item && <nav className="pdd-nav" aria-label="商品详情分区" style={{'--chapter': active}}>
      {CHAPTERS.map(([id, label], index) => <a key={id} href={`#${id}`} aria-current={index === active ? 'location' : undefined}
        aria-label={label} aria-describedby={`${id}-peek`} onClick={event => jump(event, index)}>
        <b aria-hidden="true">0{index + 1}</b>{label}
        <span className="pdd-peek" id={`${id}-peek`} role="tooltip">{previews[index]}</span>
      </a>)}
    </nav>}
    <button type="button" className="pdd-close" ref={closeRef} onClick={onClose} aria-label={fromOverview ? '返回快捷总览' : '关闭商品详情'} aria-keyshortcuts="Escape">
      {fromOverview ? <><ChevronLeft size={16}/><span>返回速览</span></> : <><kbd>Esc</kbd><X size={20}/></>}
    </button>
  </header>;
}

function moveLens(event) {
  if (event.pointerType !== 'mouse' || !motionAllowed('pointer')) return;
  const target = event.currentTarget;
  const rect = target.getBoundingClientRect();
  target.style.setProperty('--lens-x', ((event.clientX - rect.left) * 2 / rect.width - 1).toFixed(3));
  target.style.setProperty('--lens-y', ((event.clientY - rect.top) * 2 / rect.height - 1).toFixed(3));
}

function centerLens(event) {
  event.currentTarget.style.removeProperty('--lens-x');
  event.currentTarget.style.removeProperty('--lens-y');
}

// Read the actual bitmap dimensions; the registration marks are not a fabricated scale.
function ProductPlate({item}) {
  const [dimensions, setDimensions] = useState(null);
  const [missing, setMissing] = useState(!item.latest?.image);
  return <figure className="pdd-plate" onPointerMove={moveLens} onPointerLeave={centerLens} onPointerCancel={centerLens}
    onLoadCapture={({target}) => { if (target.naturalWidth) setDimensions([target.naturalWidth, target.naturalHeight]); }}
    onErrorCapture={() => setMissing(true)} aria-label={missing ? '暂无商品图' : '商品实图'}>
    <Contours/>
    <div className="pdd-register" aria-hidden="true">
      <i/><i/><i/><i/>
      {dimensions && <><span className="pdd-x">X · {dimensions[0]} PX</span><span className="pdd-y">Y · {dimensions[1]} PX</span></>}
    </div>
    <ProductImage item={item} size="large"/>
    {missing && <figcaption>暂无商品图</figcaption>}
  </figure>;
}

function Quote({price, stale, stats}) {
  const [whole, fraction] = money(price).split('.');
  const showChange = !stale && stats?.delta != null && Number(stats.points.at(-1).price) === price;
  return <div className="pdd-quote">
    <span>{stale ? '上次报价' : '当前报价'}</span>
    <strong>{price === null ? '--' : <><small>¥</small>{whole.slice(1)}{fraction && <small>.{fraction}</small>}</>}</strong>
    {showChange && <span className="pdd-delta" data-direction={Math.sign(stats.delta)} title="与上次有效报价相比">{stats.changeLabel}</span>}
  </div>;
}

function PriceComparisons({price, market, floor, off, stats}) {
  const gap = price !== null && floor !== null && !off ? price - floor : null;
  const discount = price !== null && market > 0 ? (market - price) * 100 / market : null;
  return <dl className="pdd-comparison" aria-label="价格指标">
    <div><dt>同类最低</dt><dd>{money(floor)}</dd>
      <small>{off ? '不含未上架商品' : gap === null ? '暂无同类比较' : gap === 0 ? '当前同类最低' : `${gap > 0 ? '高于' : '低于'}最低 ${money(Math.abs(gap))}`}</small>
    </div>
    <div><dt>参考价格</dt><dd>{money(market)}</dd>
      <small>{market === null ? '未提供参考价' : discount === null ? '暂无报价对比' : discount === 0 ? '与参考价相同' : `较参考价${discount > 0 ? '低' : '高'} ${Math.abs(discount).toFixed(1)}%`}</small>
    </div>
    <div><dt>历史均价</dt><dd>{money(stats?.mean)}</dd>
      <small>{!stats ? '正在读取' : stats.points.length ? `${stats.points.length} 个有效价格样本` : '暂无有效价格'}</small>
    </div>
  </dl>;
}

function Benefits({tags}) {
  if (!tags?.length) return null;
  return <section className="pdd-benefits" aria-label="交易权益">
    <div><h4><BadgePercent size={18}/>交易权益</h4><small>链动小铺接口同步</small></div>
    <dl>{tags.map(tag => <div key={tag.key} data-tone={tag.tone}>
      <dt>{tag.label}</dt><dd>{tag.detail || '以结算页面为准'}</dd>
    </div>)}</dl>
  </section>;
}

function Overview({item, stats, floor, price, off, sale, stock, minimum}) {
  const {latest, last_attempt: attempt} = item;
  const failed = attempt?.status === 'error';
  const market = numberOrNull(latest?.market_price);
  // Shop-managed watches can have enabled=false even while their shop is running.
  const monitoring = item.shops?.length ? '跟随店铺' : item.enabled ? '运行中' : '已暂停';
  return <section className="atlas-detail-hero-section pdd-overview" id="detail-overview" tabIndex={-1} aria-label="概览">
    <div className="pdd-feature">
      <ProductPlate key={latest?.image} item={item}/>
      <div className="pdd-identity">
        <div className="pdd-byline">
          <span><Tag size={14}/>{itemCategory(item)}</span>
          <span><Store size={15}/>{itemShopName(item)}</span>
        </div>
        <h3>{latest?.title || item.name || '等待商品数据'}</h3>
      </div>
      <div className="pdd-offer">
        <Quote price={price} stale={failed || off} stats={stats}/>
        <div className="pdd-stock" data-stock={stock.key} aria-label="库存与销售状态">
          <strong><EchoDot active={stock.key === 'in' && !failed}/>{itemStockLabel(item)}</strong>
          {stock.label !== sale && <span>{sale}</span>}
        </div>
      </div>
      <PriceComparisons price={price} market={market > 0 ? market : null} floor={floor} off={off} stats={stats}/>
    </div>
    {failed && <div className="pdd-error" role="alert"><AlertCircle size={17}/>
      <span><strong>最近抓取异常</strong>{attempt.error || '未返回异常详情'}
        {latest?.fetched_at && <small>报价来自 {compactTime(latest.fetched_at)} 的成功记录</small>}
      </span>
    </div>}
    <dl className="pdd-rules" aria-label="购买与监控规则">
      <div><dt>最低起购</dt><dd>{latest ? `${minimum} 件` : '待同步'}</dd></div>
      <div><dt>查询密码</dt><dd>{!latest ? '待同步' : latest.query_password_required ? '下单时需要' : '无需密码'}</dd></div>
      <div><dt>自动监控</dt><dd>{monitoring}{item.interval_seconds > 0 && ` · ${intervalLabel(item.interval_seconds)}`}</dd></div>
      <div><dt>{failed ? '最近抓取' : '最近同步'}</dt><dd>{compactTime(attempt?.fetched_at)}</dd></div>
    </dl>
    <Benefits tags={Array.isArray(latest?.commerce_tags) ? latest.commerce_tags : null}/>
  </section>;
}

function SectionTitle({index, children, note}) {
  return <div className="pdd-section-title">
    {index && <b aria-hidden="true">{index}</b>}
    <h3>{children}</h3><i aria-hidden="true"/>{note && <small>{note}</small>}
  </div>;
}

function Waiting({children}) {
  return <div className="pdd-wait" role="status"><RefreshCw className="spin" size={16}/>{children}</div>;
}

function Quality({history, stats}) {
  return <div className="pdd-quality" aria-busy={!stats}>
    <SectionTitle index="02" note="本页样本">监控质量</SectionTitle>
    <div className="pdd-health">
      <div className="pdd-rate" data-low={stats?.rate != null && stats.rate < 80}>
        <strong>{stats?.rate == null ? '--' : <>{stats.rate}<small>%</small></>}</strong>抓取成功率
      </div>
      <dl>
        <div><dt>成功记录</dt><dd>{stats?.successes ?? '--'}</dd></div>
        <div><dt>异常记录</dt><dd>{stats?.errors ?? '--'}</dd></div>
        <div><dt>监控样本</dt><dd>{stats ? history.length : '--'}</dd></div>
        <div><dt>样本最早</dt><dd>{stats?.earliest ?? '--'}</dd></div>
      </dl>
    </div>
    {stats ? <AtlasEchoProbe records={history}/> : <Waiting>正在读取同步记录…</Waiting>}
  </div>;
}

function Source({item, sourceUrl}) {
  const status = item.last_attempt?.status;
  const shopNames = item.shops?.map(shop => shop.name || shop.token).filter(Boolean).join('、');
  return <div className="pdd-source">
    <SectionTitle>来源与规则</SectionTitle>
    <AtlasObs label="所属店铺" value={shopNames || itemShopName(item)}/>
    <AtlasObs label="商品标识" value={item.latest?.goods_key || item.latest?.specs?.['商品编号'] || '--'}/>
    <AtlasObs label="商品分类" value={itemCategory(item)}/>
    <AtlasObs label="数据来源" value={item.shops?.length ? '店铺同步' : '独立监控'}/>
    <AtlasObs label="抓取状态" value={status === 'error' ? '最近一次异常' : status === 'success' ? '最近一次成功' : '尚未抓取'}
      tone={status === 'error' ? 'pdd-failed' : status === 'success' ? 'ok' : ''}/>
    <AtlasObs label="监控编号" value={`#${item.id}`}/>
    {sourceUrl && <a className="pdd-source-link" href={sourceUrl} target="_blank" rel="noopener noreferrer">
      <span>{sourceUrl}</span><ArrowUpRight size={16}/>
    </a>}
  </div>;
}

function PriceHistory({stats}) {
  return <section id="detail-price-history" className="pdd-history" tabIndex={-1} aria-label="价格走势" aria-busy={!stats}>
    <SectionTitle index="03" note={stats ? `${stats.total.toLocaleString('zh-CN')} 条记录 · 采用 ${stats.points.length} 个报价` : '读取中'}>价格走势</SectionTitle>
    <dl className="pdd-extremes">
      <div><dt>历史最低</dt><dd>{money(stats?.min)}</dd></div>
      <div><dt>历史最高</dt><dd>{money(stats?.max)}</dd></div>
      <div><dt>历史均价</dt><dd>{money(stats?.mean)}</dd></div>
      <div><dt>最近变动</dt><dd data-direction={Math.sign(stats?.delta ?? 0)}>{stats?.changeLabel ?? '--'}</dd></div>
    </dl>
    {!stats ? <SurfaceLoad view="detail-trend" feature="该商品的价格记录"/>
      : <ProductDetailPriceChart points={stats.points}/>}
  </section>;
}

function ProductInfo({description, specs}) {
  return <section id="detail-product-info" className="pdd-info" tabIndex={-1} aria-label="商品信息">
    <div>
      <SectionTitle index="04">商品说明</SectionTitle>
      <p>{description || '暂无商品描述'}</p>
    </div>
    <div>
      <SectionTitle note={specs.length ? `${specs.length} 项` : null}>规格参数</SectionTitle>
      {specs.length ? <dl>{specs.map(([key, value]) => <div key={key}>
        <dt>{key}</dt><dd>{value == null || value === '' ? '--' : String(value)}</dd>
      </div>)}</dl> : <p>暂无规格参数</p>}
    </div>
  </section>;
}

function Actions({item, inCart, active, price, minimum, stock, sourceUrl, busy, onRefresh, onDirect, onAdd, onBuy}) {
  const canBuy = itemPurchasable(item);
  const refreshing = Boolean(busy[`fetch-${item.id}`]);
  const buying = Boolean(busy[`buy-${item.id}`]);
  const unavailable = stock.key === 'out' ? '当前缺货' : stock.key === 'off' ? '商品未上架' : '暂不可购';
  return <footer className="pdd-actions" aria-label="商品操作">
    <div className="pdd-context">
      <span>{itemShopName(item)}</span>
      <strong>{!canBuy ? unavailable : active && price !== null ? `${money(price)} · ${itemStockLabel(item)}` : `${minimum} 件起购`}</strong>
    </div>
    {onRefresh && <AtlasButton type="button" data-action="refresh" onClick={() => onRefresh(item.id)}
      aria-description={busy.syncLocked && !refreshing ? '其他同步任务进行中' : item.shops?.length ? '同步所属店铺库存' : '刷新商品'}
      aria-label={refreshing ? '刷新中' : '刷新'} aria-busy={refreshing} disabled={busy.syncLocked || refreshing}>
      <RefreshCw className={refreshing ? 'spin' : ''}/><span>{refreshing ? '刷新中' : '刷新'}</span>
    </AtlasButton>}
    <AtlasButton type="button" data-action="link" aria-label="商品页" aria-description={sourceUrl ? '打开商品页' : '暂无有效商品链接'}
      onClick={() => onDirect(item)} disabled={!sourceUrl}>
      <ArrowUpRight/><span>商品页</span>
    </AtlasButton>
    <AtlasCharge data-action="add" data-added={inCart} disabled={!canBuy} aria-disabled={inCart || undefined}
      aria-description={!canBuy ? unavailable : inCart ? '商品已在购物清单中' : undefined}
      onClick={inCart ? undefined : () => onAdd(item)}>
      {inCart ? <Check size={17}/> : <ShoppingBag size={17}/>}
      <span aria-live="polite">{inCart ? '已加入' : '加入清单'}</span>
    </AtlasCharge>
    <AtlasCharge data-action="buy" onClick={() => onBuy(item)} loading={buying}
      aria-description={canBuy ? `按起购量购买 ${minimum} 件` : unavailable}
      disabled={!canBuy || busy.checkout || busy.officialOrder}>
      <Zap size={16}/><span>{buying ? '正在准备' : '立即购买'}</span>
    </AtlasCharge>
  </footer>;
}

function keepFocus(event) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const nodes = Array.from(event.currentTarget.querySelectorAll('button:enabled, a[href], [tabindex="0"], input:enabled'))
    .filter(node => node.tabIndex >= 0 && node.getClientRects().length);
  const first = nodes[0];
  const last = nodes.at(-1);
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus({preventScroll: true});
  }
}

export default function ProductDetailDrawer({
  open, fromOverview = false, item, inCart = false, history = EMPTY, trend = history, historyTotal, lowestPrice,
  historyBusy = false, busy = {}, onClose, onBuy, onAdd, onRefresh, onDirect,
}) {
  const closeRef = useRef(null);
  const {scroller, active, jump} = useChapters(open, item?.id);
  const ready = !historyBusy;
  const stats = useMemo(() => ready ? summarize(history, trend, historyTotal) : null,
    [ready, history, trend, historyTotal]);
  useLayoutEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    closeRef.current?.focus({preventScroll: true});
    return () => {
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({preventScroll: true});
    };
  }, [open]);

  const latest = item?.latest;
  const specs = latest?.specs && typeof latest.specs === 'object' ? Object.entries(latest.specs) : EMPTY;
  const link = latest?.source_url || item?.url;
  const sourceUrl = /^https?:\/\//i.test(link) ? link : null;
  const price = itemPrice(item);
  const stock = itemStock(item);
  const off = itemIsUnlisted(item);
  const sale = off ? '未上架' : latest?.sale_status === 'on_sale' ? '在售' : '状态未知';
  const minimum = Math.max(1, numberOrNull(latest?.limit_count) ?? 1);
  const previews = [
    `${off || item?.last_attempt?.status === 'error' ? '上次报价 ' : ''}${money(price)} · ${itemStockLabel(item)}`,
    !stats ? '正在读取同步记录' : stats.rate === null ? '暂无监控样本' : `成功率 ${stats.rate}% · ${history.length} 条样本`,
    !stats ? '正在读取走势' : stats.points.length ? `低 ${money(stats.min)} · 高 ${money(stats.max)}` : '暂无有效价格',
    `${latest?.description ? '含商品说明' : '暂无说明'} · ${specs.length} 项规格`,
  ];

  return <>
    <div className={`drawer-backdrop detail-backdrop atlas-drawer-backdrop pdd-scrim ${open ? 'open' : ''}`}
      aria-hidden="true" onClick={onClose}/>
    <aside className={`product-detail-drawer atlas-detail-drawer pdd-drawer ${open ? 'open' : ''}`}
      aria-label="商品详情" role="dialog" aria-modal={open} aria-hidden={!open} inert={!open ? true : undefined} onKeyDown={keepFocus}>
      <AtlasProvider className="atlas-drawer-content pdd-shell">
        <DrawerHeader {...{item, active, jump, previews, onClose, closeRef, fromOverview}}/>
        {!item ? <div className="pdd-empty"><AtlasIcon name="罗盘" size={34}/><strong>请选择商品</strong><span>从价格雷达或商品目录打开详情</span></div> : <>
          <div ref={scroller} className="pdd-scroll" key={item.id} tabIndex={0} role="region" aria-label="商品详情内容">
            <Overview {...{item, stats, price, off, sale, stock, minimum}} floor={numberOrNull(lowestPrice)}/>
            <section id="detail-quality" className="pdd-monitor" tabIndex={-1} aria-label="监控质量与来源">
              <Quality history={history} stats={stats}/>
              <Source item={item} sourceUrl={sourceUrl}/>
            </section>
            <PriceHistory stats={stats}/>
            <ProductInfo description={latest?.description} specs={specs}/>
          </div>
          <Actions key={`actions-${item.id}`} {...{item, inCart, active, price, minimum, stock, sourceUrl, busy, onRefresh, onDirect, onAdd, onBuy}}/>
        </>}
      </AtlasProvider>
    </aside>
  </>;
}
