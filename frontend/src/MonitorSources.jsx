import React from 'react';
import {Activity, AlertCircle, ArrowUpRight, Check, Clock3, Layers3, Pause, RefreshCw, ShieldCheck, Store, Trash2, X} from './AtlasGlyphs.jsx';
import {AtlasCharge, AtlasMore, AtlasSwitch, AtlasToolbar} from './AtlasActions.jsx';
import {AtlasLead, AtlasSuggest} from './AtlasDetails.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {compactTime} from './productCatalog.js';
import {shopBatchSyncIntervalLabel} from './shopBatchSyncModel.js';
import {AtlasCheckbox} from './AtlasChoice.jsx';
import './monitorSources.css';

const modes = [
  {value:'all', label:'全部店铺', icon:<Layers3/>}, {value:'enabled', label:'运行中', icon:<Activity/>},
  {value:'paused', label:'已暂停', icon:<Pause/>}, {value:'error', label:'同步异常', icon:<AlertCircle/>},
];

function SourceLine({shop, active, checked, onFilter, onCheck, actions, describe, Interval, needsVerification}) {
  const label = shop.name || shop.token;
  const error = shop.last_attempt?.status === 'error';
  const verified = actions?.verificationShopId === shop.id;
  const locked = actions && (actions.pending || actions.syncing || actions.busy[`shop-save-${shop.id}`]);
  const share = shop.product_count ? Math.min(100, Math.max(0, 100 * (shop.on_sale_count || 0) / shop.product_count)) : 0;
  const verification = actions && needsVerification ? {
    label:verified ? '立即检查验证状态' : actions.pending ? '已有浏览器验证正在进行' : '打开浏览器验证',
    icon:verified ? <ShieldCheck/> : <ArrowUpRight/>,
    disabled:(!verified && actions.pending) || actions.syncing || actions.busy.verificationBatch || actions.busy[`verify-${shop.id}`],
    onClick:() => verified ? actions.completeBrowserVerification(shop) : actions.startBrowserVerification(shop),
  } : null;
  return <article className="ms-source-line" data-active={active} data-checked={checked}>
    {actions && <AtlasCheckbox checked={checked} onChange={onCheck} label={`选择店铺：${label}`}/>}
    <button className="ms-source-name" type="button" aria-pressed={active} onClick={onFilter} aria-label={`按店铺筛选商品：${label}`}>
      <i><Store size={20}/></i><span><strong>{label}<ArrowUpRight size={14}/></strong>
      <small>{[shop.token, describe.type(shop.goods_type), describe.category(shop)].filter(Boolean).join(' · ')}</small></span>
    </button>
    <div className="ms-source-sale"><small>在售 / 商品</small>
      <span><b>{shop.on_sale_count ?? '—'}</b> / {shop.product_count ?? '—'}</span><i><i style={{'--ms-share':`${share}%`}}/></i>
    </div>
    <div className="ms-source-stock"><small>已知库存</small><b>{shop.total_stock ?? '—'}</b>
      <small>{shop.known_stock_count ?? 0}/{shop.product_count ?? 0} 项公开</small></div>
    <div className="ms-source-time" data-error={error || needsVerification}>
      <strong title={shop.last_attempt?.error || undefined}><i/>{needsVerification ? '需要验证' : error ? '同步异常' : shop.last_attempt ? '已同步' : '待同步'}</strong>
      <small>{compactTime(shop.last_attempt?.fetched_at)}</small>
    </div>
    {actions && <>
      <div className="ms-source-interval"><Interval label={`修改${label}监控频率`} value={shop.interval_seconds} disabled={locked}
        onChange={value=>actions.updateShop(shop, {interval_seconds:value})}/></div>
      <div className="ms-source-toggle"><AtlasSwitch label={`${shop.enabled?'暂停':'开启'}店铺监控：${label}`}
        checked={!!shop.enabled} disabled={locked} onChange={enabled=>actions.updateShop(shop,{enabled})}/></div>
      <div className="ms-source-ops ms-commands" role="group" aria-label="店铺操作">
        {verification && <button type="button" className="ms-verify tooltip-anchor" data-tooltip={verification.label} aria-label={verification.label} disabled={verification.disabled} onClick={verification.onClick}>{verification.icon}</button>}
        <button className="ms-row-refresh tooltip-anchor" data-tooltip="同步店铺" type="button" aria-label={`同步店铺：${label}`} disabled={actions.pending || actions.syncing || actions.busy[`shop-${shop.id}`]}
          onClick={()=>actions.fetchShop(shop.id)}><RefreshCw size={17} className={actions.busy[`shop-${shop.id}`] ? 'spin' : ''}/></button>
        <AtlasMore iconOnly label={`更多店铺操作：${label}`} items={[
          {label:active?'显示全部商品':'查看店铺商品', icon:active?<X/>:<ArrowUpRight/>, onClick:onFilter},
          {label:'删除店铺监控', icon:<Trash2/>, danger:true, disabled:actions.pending || actions.syncing, onClick:()=>actions.removeShop(shop)},
        ]}/>
      </div>
    </>}
  </article>;
}

export default function MonitorSources({panel, shops, filtered, query, onQuery, status, onStatus, shopFilter, onFilter,
  actions, describe, Interval, needsVerification, children}) {
  const mode = modes.find(entry=>entry.value===status);
  const count = actions?.selected.length || 0;
  return <section className="ms-sources" aria-label="店铺汇总" ref={panel} tabIndex={-1} data-manage={!!actions}>
    <AtlasLead/>
    <div className="ms-source-head">
      <div className="ms-block-title"><Store size={20}/><h2>店铺汇总</h2><strong>{filtered.length === shops.length ? shops.length : `${filtered.length}/${shops.length}`}</strong></div>
      {shopFilter && <button className="at-link" type="button" onClick={()=>onFilter(null)}><X size={14}/>显示全部商品</button>}
      <div className="ms-source-tools">
        <AtlasSuggest choices={shops.map(shop=>shop.name || shop.token)} label="搜索店铺" placeholder="搜索店铺、Token 或分类" value={query} onChange={onQuery}/>
        <span className="ms-mode">{mode.label}</span><AtlasToolbar label="筛选店铺状态" value={status} options={modes} onChange={onStatus}/>
      </div>
    </div>
    {actions && <div className="ms-source-bar">
      <label><AtlasCheckbox checked={actions.allChecked} mixed={actions.mixed} onChange={actions.toggleAll} disabled={!filtered.length} label="全选当前店铺"/>
        {count ? `已选 ${count} 家` : '全选当前结果'}</label>
      {count > 0 && <button type="button" className="at-link" onClick={actions.clear}><X size={14}/>取消选择</button>}
      <span className="ms-spacing"><Clock3 size={14}/>逐店同步 · 间隔 {shopBatchSyncIntervalLabel(actions.interval)}</span>
      <div className="ms-source-batch">
        {actions.pending && <button type="button" className="at-link" onClick={actions.verify} disabled={actions.syncing || actions.busy.verificationBatch}><Check size={15}/>立即检查 {actions.progress}</button>}
        <div className="ms-split"><AtlasCharge type="button" onClick={actions.syncAllShops} disabled={actions.pending || actions.syncing || !actions.enabled}>
          <RefreshCw size={16} className={actions.busy.shopBatchSync ? 'spin' : ''}/>{actions.busy.shopBatchSync ? '正在逐店同步' : '同步全部店铺'}
        </AtlasCharge>
        <AtlasMore compact label="更多批量操作" items={[
          {label:actions.pending ? `立即检查 ${actions.progress}` : `验证全部 WAF (${actions.waf})`,icon:<ShieldCheck/>,onClick:actions.verify,
            disabled:actions.syncing || actions.busy.verificationBatch || (!actions.pending && !actions.waf)},
          {label:actions.busy.shopBatchDelete ? '正在删除' : `批量删除${count ? ` (${count})` : ''}`,icon:<Trash2/>,danger:true,onClick:actions.removeCheckedShops,
            disabled:actions.pending || actions.syncing || !count || actions.busy.shopBatchDelete},
        ]}/></div>
      </div>
    </div>}
    {children}
    <div className="ms-source-columns" aria-hidden="true">
      {actions && <span/>}<span>店铺 / 同步范围</span><span>在售 / 商品</span><span>已知库存</span><span>最近同步</span>
      {actions && <><span>监控频率</span><span>监控</span><span>操作</span></>}
    </div>
    {!filtered.length ? <div className="ms-source-blank">
      <AtlasBlank kind={query?.trim() ? 'search' : 'filter'} size={88}/>没有符合条件的店铺
      <button type="button" className="at-link" onClick={()=>{onQuery('');onStatus('all');}}>清除筛选<ArrowUpRight size={14}/></button></div> :
      filtered.map(shop=><SourceLine key={shop.id} {...{shop,actions,describe,Interval}} needsVerification={needsVerification(shop)}
        active={shopFilter===shop.id} onFilter={()=>onFilter(shopFilter===shop.id?null:shop.id)}
        checked={!!actions?.selected.includes(shop.id)} onCheck={()=>actions.toggleOne(shop.id)}/>)}
  </section>;
}
