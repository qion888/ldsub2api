// MP-02 · 2026-12-22 · 店铺行情。仅由 5214 的独立设计构建按需引入。
import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {AtlasBlank, AtlasCheckbox, AtlasLead, AtlasProvider, Filament, AtlasSegments, AtlasSelect, AtlasSurface} from '../atlas.js';
import {ArrowDown, ChartNoAxesColumn, CircleDollarSign, Layers3, ListFilter, Package, PackageCheck, RotateCcw, Search, Store, Tag, X} from '../AtlasGlyphs.jsx';
import {money} from '../productCatalog.js';
import {MarketPier} from './MarketPier.jsx';
import {MarketLedger} from './MarketLedger.jsx';
import MarketDetail from './MarketDetail.jsx';
import {PricePanel, Spark} from './PricePanel.jsx';
import {BatchReview} from './BatchReview.jsx';
import {CardInlay} from './CardInlay.jsx';
import {bands, catalogue, defaults, market, periods, scopeText, single, statuses} from '../marketModel.js';
import './market.css';

const periodOptions=periods.map(value=>({value,label:`${value} 日`}));
const rankOptions=[{value:'avg',label:'均价'},{value:'down',label:'降价数'},{value:'total',label:'商品数'}];
const nameOf=(shops,id)=>shops.find(s=>s.id===id)?.name || '独立商品';
const meta={title:'店铺行情',description:'按商品最近一次成功抓取向前每隔 24 小时取样。在售均价按商品等权，涨跌只比较首末日均在售且有报价的商品。店铺的商品构成不同，均价不代表同款差价。'};

function QuoteMeter({data,showBands}) {
  const {summary:{low,high,priced},profile:{median,bins}}=data;
  const peak=Math.max(1,...bins);
  return <div className="ws-signal mp-meter">
    <dl className="ws-figures">
      {[['在售最低',low],['中位价',median],['在售最高',high]].map(([label,value],i)=>
        <div key={label} data-accent={i===1}><dt>{label}</dt><dd>{money(value)}</dd></div>)}
    </dl>
    <button className="mp-density" onClick={showBands} disabled={!priced} aria-label={`查看在售价格分布，${priced} 款`}>
      <span className="ws-caption"><span><ChartNoAxesColumn size={15}/>{bins.length===1?'在售同价':'在售报价分布'}</span><b>{priced} 款</b></span>
      <span className="mp-histogram" aria-hidden="true">{bins.map((n,i)=>
        <i key={i} data-peak={n===peak} style={{height:`${n/peak*100}%`}}/>)}</span>
    </button>
  </div>;
}

function Filters({shops,rows,filters,update,reset}) {
  const {selected,query,category,status,days,band}=filters;
  const storeOptions=[{value:'',label:'全部店铺',detail:'含独立商品'},
    ...shops.map(({id,name})=>({value:id,label:name,detail:`${rows.filter(r=>r.ids.includes(id)).length} 款`})),
    {value:single,label:'独立商品',detail:`${rows.filter(r=>r.shop===single).length} 款`}];
  const multi=selected.length>1;
  if(multi) storeOptions.unshift({value:'multi',label:`已选 ${selected.length} 家店`,disabled:true});
  const categories=[{value:'',label:'全部分类'},...[...new Set(rows.map(r=>r.category))].map(value=>({value,label:value}))];
  return <div className="mp-controls">
    <div className="mp-filter" role="search" aria-label="整理店铺行情">
      <div className="mp-search"><Search size={16}/><input type="search" placeholder="搜索店铺、商品或编号" aria-label="搜索店铺、商品或编号"
        value={query} onChange={e=>update({query:e.target.value})}/></div>
      <AtlasSelect label="筛选店铺" icon={<Store size={15}/>} value={multi?'multi':selected[0]??''} options={storeOptions}
        data-active={!!selected.length} onChange={value=>update({selected:value===''?[]:[value]})}/>
      <AtlasSelect label="商品分类" icon={<Tag size={15}/>} value={category} options={categories} data-active={!!category} onChange={category=>update({category})}/>
      <AtlasSelect label="行情状态" icon={<ListFilter size={15}/>} value={status} options={statuses} data-active={!!status} onChange={status=>update({status})}/>
      <button className="mp-plain mp-reset" onClick={reset} aria-label="重置全部筛选" disabled={!selected.length&&!query&&!category&&!status&&band===null&&days===30}>
        <RotateCcw size={15}/>重置</button>
      <AtlasSegments variant="switch" value={days} label="分析周期" onChange={days=>update({days})} options={periodOptions}/>
    </div>
  </div>;
}

function Scope({filters,shops,update}) {
  const {selected,band}=filters;
  if (!selected.length && band===null) return null;
  return <div className="mp-picks">
    {selected.map((id,i)=><button key={id} data-order={i} aria-label={`移除${nameOf(shops,id)}`}
      onClick={()=>update({selected:selected.filter(v=>v!==id)})}>{nameOf(shops,id)}<X size={13}/></button>)}
    {band!==null && <button onClick={()=>update({band:null})}>价格带 ¥{bands[band].label}<X size={13}/></button>}
  </div>;
}

function Readings({data,filters,update,locate}) {
  const {summary:s,byShop,avg}=data;
  const isolated=byShop.find(g=>g.id===single)?.total ?? 0;
  const counts=byShop.length>1 ? byShop.map(g=>g.total) :
    [...new Set(data.active.map(r=>r.category))].map(category=>data.active.filter(r=>r.category===category).length);
  const peak=Math.max(...counts,1);
  const percent=(n,total)=>total?`${(100*n/total).toFixed(1)}%`:'—';
  const cards=[
    [Package,'跟踪商品',s.total,`${byShop.length-Number(!!isolated)} 家店铺${isolated?` · ${isolated} 款独立商品`:''}`,'',
      <div className="mp-towers">{counts.map((n,i)=><i key={i} style={{height:`${100*n/peak}%`}}/>)}</div>],
    [CircleDollarSign,'在售均价',s.avg===null?'—':money(s.avg),`${s.priced} 款在售有报价`,'priced',<Spark values={avg}/>],
    [ArrowDown,'区间降价',s.comparable?s.down:'—',`可比 ${s.comparable} 款 · 降价占 ${percent(s.down,s.comparable)}`,'down',
      <div className="mp-ratio" style={{'--fill':`${100*s.down/(s.comparable||1)}%`}}/>],
    [PackageCheck,'在售缺货',s.out,`库存未知 ${s.unknown} 款 · 下架 ${s.off} 款`,'out',
      <div className="mp-stockmeter" style={{'--fill':`${100*s.out/(s.total-s.off||1)}%`}}/>],
  ];
  return <Filament className="mp-readings mp-panel" role="region" aria-label="筛选结果统计">
    {cards.map(([Icon,label,number,note,key,instrument],i)=><button key={key} type="button" data-card={i}
      aria-label={key?`${label} ${number}，${filters.status===key?'取消筛选':'筛选'+statuses.find(s=>s.value===key).label}`:`跟踪商品 ${number}，查看明细`}
      aria-pressed={key?filters.status===key:undefined} onClick={()=>key?update({status:key===filters.status?'':key}):locate()}>
      <CardInlay kind={['crystal-paper','tide-contour','calibration-corner','fold-line'][i]}/>
      <AtlasSurface kind={['facet','mesh','orbit','frost'][i]}/>
      <span><Icon size={16}/>{label}</span><strong>{number}</strong><small>{note}</small><div aria-hidden="true">{instrument}</div>
    </button>)}
  </Filament>;
}

function Ranking({ranking,filters,update,browse}) {
  const {selected,rank}=filters;
  const records=ranking.filter(g=>g.id!==single);
  const peak=Math.max(1,...records.map(g=>g[rank]??0));
  const count=selected.filter(id=>id!==single).length;
  const toggle=id=>{
    const next=selected.includes(id)?selected.filter(v=>v!==id):[...selected.filter(v=>v!==single),id];
    update({selected:next,chart:'trend'});
  };
  return <section className="mp-panel mp-ranking" aria-label="店铺排行"><AtlasLead/>
    <header className="mp-subhead"><h2>店铺排行</h2><AtlasSelect label="排行指标" value={rank} options={rankOptions} onChange={rank=>browse({rank})}/></header>
    <div className="mp-ranking-list">
      {records.map((g,i)=>{
        const order=selected.indexOf(g.id), picked=order>=0, disabled=!picked && (!g.total||count>=3);
        const label=rank==='avg'?money(g.avg):`${g[rank]} 款`;
        return <div key={g.id} className="mp-rank" data-order={order} data-picked={picked}>
          <button onClick={()=>update({selected:picked && count===1?[]:[g.id]})} disabled={!g.total&&!picked}
            aria-label={`${picked && count===1?'取消筛选':'只看'}${g.name}，共 ${g.total} 款，${rankOptions.find(o=>o.value===rank).label} ${label}`} aria-pressed={picked && count===1}>
            <small>{String(i+1).padStart(2,'0')}</small><span>{g.name}</span>
            <span aria-hidden="true" className="mp-track">{rank!=='total'&&<em>{g.total} 款</em>}<i><b style={{width:`${100*(g[rank]??0)/peak}%`}}/></i></span>
            <b>{label}</b></button>
          <AtlasCheckbox label={`对比${g.name}`} checked={picked} disabled={disabled} onChange={()=>toggle(g.id)}/>
        </div>;
      })}
    </div>
    <footer><span>点店名筛选 · 勾选对比</span>{count?<button onClick={()=>update({selected:[]})}>清除 {count}/3</button>:<span>最多 3 家</span>}</footer>
  </section>;
}

export default function ShopPrices({items,shops:sources,request,online,renderHeading,onJournal,memory,observations}) {
  const [filters,setFilters]=useState(()=>({...defaults,...(memory.current?.filters || {})}));
  const [detail,setDetail]=useState(null), [clean,setClean]=useState(false);
  const trigger=useRef(null), root=useRef(null);
  const browse=patch=>setFilters(old=>({...old,...patch}));
  const update=patch=>browse({page:1,parent:null,...patch});
  const reset=()=>setFilters({...defaults,size:filters.size,group:filters.group,chart:filters.chart,sort:filters.sort});
  const catalog=useMemo(()=>catalogue(items,sources,filters.days,observations),[items,sources,filters.days,observations]);
  const {rows,shops}=catalog;
  const {days,query,category,selected,status,band,rank}=filters;
  const data=useMemo(()=>market(catalog,{...filters}),[catalog,filters]);
  const locate=()=>{
    browse({group:'product'});
    requestAnimationFrame(()=>{
      const ledger=root.current?.querySelector('.mp-ledger');
      ledger?.scrollIntoView({block:'start',behavior:'instant'});
      ledger?.querySelector('.atlas-catalog-tabs button')?.focus({preventScroll:true});
    });
  };
  useLayoutEffect(()=>{
    const old=memory.current;
    if (!old?.back) return;
    const frame=requestAnimationFrame(()=>{
      window.scrollTo({top:old.y,behavior:'instant'});
      root.current?.querySelector(`[data-watch="${old.id}"]`)?.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  useLayoutEffect(()=>{memory.current={filters};},[filters]);
  const journal=id=>{memory.current={filters,id,back:true,y:window.scrollY};onJournal(id);};
  const showBands=()=>{
    browse({chart:'bands'});
    requestAnimationFrame(()=>{
      const plot=root.current?.querySelector('.mp-plot');
      plot?.scrollIntoView({block:'nearest',behavior:'instant'});
      plot?.querySelector('.mp-distribution button[aria-pressed=true], .mp-distribution button:enabled')?.focus({preventScroll:true});
    });
  };
  const signal={tone:!online?'warn':data.stamp?'good':'neutral',
    status:!online?'服务离线':data.stamp?'最近抓取':data.active.length?'等待首次抓取':'暂无数据',
    offline:!online, stamp:data.stamp,
    instrument:<div className="tm-instrument mp-pier"><MarketPier/></div>,
    meter:<QuoteMeter {...{data,showBands}}/>,
    action:{label:'清理日志',icon:Layers3,popup:'dialog',disabled:!data.active.length,onClick:e=>{
      trigger.current=e.currentTarget;
      setClean({items:data.active.map(r=>r.item),rows:data.active,scope:scopeText(filters,shops)});
    }}};
  return <AtlasProvider className="mp-market">
    <div ref={root} className="mp-layout">
      {renderHeading(signal)}
      <Filters {...{shops,rows,filters,update,reset}}/>
      {data.active.length ? <>
        <Readings {...{data,filters,update,locate}}/>
        <div className="mp-board">
          <PricePanel {...{data,filters,update,browse}}/>
          <Ranking ranking={data.ranking} {...{filters,update,browse}}/>
        </div>
        <MarketLedger {...{data,filters,update,browse}} open={(row,trigger)=>setDetail({row,trigger})}>
          <Scope {...{filters,shops,update}}/>
        </MarketLedger>
      </> : <section className="mp-panel mp-empty" role="status"><AtlasBlank kind="search" size={158}/>
        <h2>没有匹配的商品</h2><p>可以换个关键词，或放宽店铺和状态筛选。</p>
        <Scope {...{filters,shops,update}}/>
        <button className="mp-plain" onClick={reset}><RotateCcw size={15}/>清除筛选</button></section>}
      {detail && <MarketDetail {...detail} request={request} observations={observations} close={()=>setDetail(null)} journal={journal}/>}
      {clean && <BatchReview {...clean} trigger={trigger} close={()=>setClean(false)}/>} 
    </div>
  </AtlasProvider>;
}
