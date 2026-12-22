// 2026-12-22 · 店铺汇总 / 商品明细共享同一批筛选结果，分页只切展示。
import {traceQuote} from './rowLight.js';
import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AtlasCharge, AtlasLead, AtlasPagination, AtlasSegments, AtlasSelect, AtlasSurface} from '../atlas.js';
import {Activity, ArrowDownUp, ChevronRight, Download, History, Layers3, Package, Store, X} from '../AtlasGlyphs.jsx';
import {compactTime, money} from '../productCatalog.js';
import {clampProductPage, paginateProducts, productPageCount} from '../productPagination.js';
import {MarketPlot, Spark} from './PricePanel.jsx';
import {CardInlay} from './CardInlay.jsx';
import {sorted} from '../marketModel.js';

const groups=[{value:'product',label:'商品明细',icon:Package},{value:'store',label:'店铺汇总',icon:Store}];
const orderOptions=[['drop','降价额优先'],['rise','涨价额优先'],['cheap','价格从低到高'],['expensive','价格从高到低'],['recent','最近抓取'],['stock','库存从少到多']]
  .map(([value,label])=>({value,label}));
const signed=n=>n===null?'—':n===0?'持平':`${n>0?'+':'−'}${money(Math.abs(n))}`;
const percent=n=>n===null?'':`${n>0?'+':''}${n.toFixed(2)}%`;
const inventory=row=>row.flags.off?'已下架':row.flags.out?'缺货':row.flags.unknown?'未知':`${row.item.latest.stock} 件`;
const range=(low,high)=>low==null?'—':`${money(low)} – ${money(high)}`;
const movement=n=>n>0?'up':n<0?'down':'flat';
const day=86400000;

function download(rows,stores,days) {
  const matrix=stores ? [['店铺','商品数','在售有报价','当前均价','最低价','最高价','区间降价','区间涨价','在售缺货','抓取异常'],
    ...rows.map(g=>[g.name,g.total,g.priced,g.avg?.toFixed(2),g.low,g.high,g.down,g.up,g.out,g.error])] :
    [['店铺','商品','编号','分类','当前报价','期初价','区间变动额','区间变动率','日样最低','日样最高','库存','最近抓取','报价时间'],
      ...rows.map(r=>[r.name,r.title,r.item.latest?.goods_key,r.category,r.price,r.base,r.delta,percent(r.pct),r.low,r.high,
        inventory(r),r.flags.error?'异常':'成功',r.item.latest?.fetched_at])];
  const quote=v=>{
    const s=String(v??'');
    const safe=typeof v==='string' && /^\s*[=+@-]/.test(s) && !/^[+-]?[\d.]+%$/.test(s) ? `'${s}` : s;
    return `"${safe.replaceAll('"','""')}"`;
  };
  const csv=matrix.map(row=>row.map(quote).join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
  a.download=`潮标-${stores?'店铺汇总':'商品明细'}-${days}日-${rows.length}项.csv`;
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

function ProductRow({row:r,open}) {
  const trigger=useRef(null);
  return <tr onPointerMove={traceQuote} className="mp-item" onClick={()=>open(r,trigger)}>
    <td><button className="mp-name" data-watch={r.id} aria-haspopup="dialog" ref={trigger} aria-label={`查看${r.title}的价格详情`}>
      {r.item.latest?.image && <img loading="lazy" alt="" src={r.item.latest.image}/>}
      <span><strong>{r.title}</strong><small>{r.category} · {r.item.latest?.goods_key}</small></span></button></td>
    <td className="mp-shop-name"><Store size={14}/>{r.name}</td>
    <td className="mp-current"><strong>{money(r.price)}</strong>{r.flags.error && <small>抓取异常 · 上次价</small>}</td>
    <td className="mp-delta" data-move={movement(r.delta)}><b>{signed(r.delta)}</b><small>{percent(r.pct)}</small></td>
    <td className="mp-wave"><Spark values={r.daily}/><small>{range(r.low,r.high)}</small></td>
    <td className="mp-stock"><span data-stock={r.flags.off||r.flags.unknown?'unknown':r.flags.out?'out':'in'}>{inventory(r)}</span></td>
    <td className="mp-drill">详情<ChevronRight size={14}/></td>
  </tr>;
}

function StoreRow({row:r,choose}) {
  return <tr onPointerMove={traceQuote} className="mp-store-row" onClick={()=>choose(r.id)}>
    <td><button className="mp-name" data-store={r.id} aria-label={`查看${r.name}的商品`}><span className="mp-emblem"><Store size={18}/></span><span><strong>{r.name}</strong>
      <small>{r.total} 款 · 在售有报价 {r.priced} 款</small></span></button></td>
    <td className="mp-current"><strong>{money(r.avg)}</strong></td>
    <td className="mp-range">{range(r.low,r.high)}</td>
    <td className="mp-direction"><span data-move="down">↓ {r.down}</span>　<span data-move="up">↑ {r.up}</span></td>
    <td className="mp-stock">{r.out} 款</td><td className="mp-errors">{r.error} 款</td>
    <td className="mp-drill">查看<ChevronRight size={14}/></td>
  </tr>;
}

export function MarketLedger({data,filters,browse,update,open,children}) {
  const ledger=useRef(null);
  const {days,sort,size,group}=filters;
  const stores=group==='store';
  const rows=stores ? data.byShop : sorted(data.active,sort);
  const count=rows.length, page=clampProductPage(filters.page,count,size);
  const heads=stores?['店铺 / 商品','在售均价','在售报价范围','降价 / 涨价','在售缺货','抓取异常','商品']:
    ['商品 / 分类','所属店铺','当前报价','较期初',`${days} 日走势 / 低高`,'库存','操作'];
  const choose=id=>{
    update({selected:[id],group:'product',parent:{selected:filters.selected,page,id,y:window.scrollY}});
    requestAnimationFrame(()=>{
      ledger.current?.scrollIntoView({block:'start',behavior:'instant'});
      ledger.current?.querySelector('[data-watch]')?.focus({preventScroll:true});
    });
  };
  const switchGroup=group=>{
    if (group!=='store'||!filters.parent) return browse({group,page:1});
    const {selected,page,id,y}=filters.parent;
    browse({group,selected,page,parent:null});
    requestAnimationFrame(()=>{
      if (!ledger.current) return;
      window.scrollTo({top:y,behavior:'instant'});
      ledger.current.querySelector(`[data-store="${id}"]`)?.focus({preventScroll:true});
    });
  };
  return <section ref={ledger} className="mp-panel mp-ledger" aria-label="店铺与商品数据"><AtlasLead/>
    <header className="mp-subhead" data-stores={stores}>
      <AtlasSegments options={groups} variant="tabs" label="数据明细" value={group} onChange={switchGroup}/>
      <span className="mp-count" aria-live="polite">{count} {stores?'组':'款'}</span>
      {children}
      <div className="mp-tools">
        {!stores && <AtlasSelect label="商品排序" icon={<ArrowDownUp size={15}/>} options={orderOptions} value={sort} onChange={sort=>browse({sort,page:1})}/>}
        <button className="mp-plain" disabled={!count} onClick={()=>download(rows,stores,days)} aria-label={`导出全部筛选结果，${count} 项 CSV`}><Download size={15}/>导出</button>
      </div>
    </header>
    <table className="mp-table" data-group={group} aria-label={stores?'店铺汇总':'商品明细'}>
      <thead><tr>{heads.map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{paginateProducts(rows,page,size).map(r=>stores ? <StoreRow key={r.id} row={r} choose={choose}/> :
        <ProductRow key={r.id} row={r} open={open}/>)}</tbody>
    </table>
    <AtlasPagination label={stores?'店铺':'商品'} page={page} pageCount={productPageCount(count,size)} pageSize={size} total={count}
      pageSizeOptions={[10,20,50,100]} onPageChange={page=>browse({page})} onPageSizeChange={size=>browse({size,page:1})}/>
  </section>;
}

