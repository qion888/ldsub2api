import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AtlasCharge, AtlasLead, AtlasSegments, AtlasSurface, AtlasSwitch} from '../atlas.js';
import {Check, ChevronDown, ChevronLeft, Clock3, Layers3, ShieldCheck, X} from '../AtlasGlyphs.jsx';
import {CardInlay} from './CardInlay.jsx';
import {batchRange, formatCount, formatDay, reviewWindows} from './reviewModel.js';
import './review.css';
import './batchReview.css';

const options=reviewWindows.map(value=>({value,label:`${value} 天`}));
const titleOf=item=>item?.latest?.title || item?.name || '未命名商品';

function BatchSummary({info,days}) {
  return <section className="rc-store" aria-label="批量历史核对"><CardInlay kind="crystal-paper"/><AtlasSurface kind="facet"/>
    <div className="rc-estimate" aria-live="polite"><span>已载入店铺历史 · 只读核对</span><strong>{formatCount(info.records)} <small>条</small></strong><p>{formatCount(info.observed)} 款有记录 · {formatCount(info.daysCovered)} 个自然日 · 近 {days} 日范围</p></div>
    <div className="rc-storage-bar" aria-hidden="true"><i style={{width:`${info.records?Math.min(100,info.inWindow/info.records*100):0}%`}}/></div>
    <div className="rc-key"><span>有效报价 <b>{formatCount(info.quoted)}</b></span><span>异常 <b>{formatCount(info.errors)}</b></span><span>缺失 <b>{formatCount(info.missing)}</b></span></div>
  </section>;
}

export function BatchReview({items=[],rows=[],scope='全部范围',trigger,close}) {
  const [days,setDays]=useState(30),[daily,setDaily]=useState(true),[review,setReview]=useState(false);
  const info=batchRange(items,rows,days,daily);
  const panel=useRef(null),body=useRef(null),title=useRef(null),action=useRef(null),scroll=useRef(0);const id=useId();
  const back=()=>review?setReview(false):close();
  useLayoutEffect(()=>{const node=panel.current,opener=trigger?.current;node.showModal();title.current?.focus({preventScroll:true});return()=>{node.close();opener?.focus?.({preventScroll:true});};},[]);
  useLayoutEffect(()=>{if(!body.current)return;body.current.scrollTop=review?0:scroll.current;(review?title:action).current?.focus({preventScroll:true});},[review]);
  return createPortal(<dialog ref={panel} className="atlas rc-drawer rc-batch" aria-labelledby={id} onCancel={e=>{e.preventDefault();back();}} onClick={e=>{if(e.target===panel.current)back();}}>
    <div className="rc-shell"><header className="rc-head"><AtlasLead/>{review?<button type="button" aria-label="返回日志核对" onClick={back}><ChevronLeft/></button>:<Layers3 size={22}/>}<h2 id={id} ref={title} tabIndex={-1}>{review?'核对读取范围':'清理日志'}</h2><span>只读核对</span><button type="button" aria-label="关闭日志核对" onClick={back}><X size={19}/></button></header>
      <div className="rc-body" ref={body}><div className="rc-product br-range"><span><Layers3 size={20}/></span><div><strong>{scope}</strong><p>当前筛选已载入的商品历史，不执行清理</p></div><span><b>{formatCount(info.total)}</b> 款</span></div><BatchSummary info={info} days={days}/>
        {review?<section className="rc-check"><h3><ShieldCheck size={18}/>核对结果</h3><table><thead><tr><th>项目</th><th>当前读取</th><th>近 {days} 日</th></tr></thead><tbody><tr><th>商品</th><td>{formatCount(info.total)}</td><td>{formatCount(info.observed)} 款有记录</td></tr><tr><th>抓取记录</th><td>{formatCount(info.records)}</td><td>{formatCount(info.inWindow)} 条</td></tr><tr><th>报价 / 异常</th><td>{formatCount(info.quoted)} / {formatCount(info.errors)}</td><td>全部保留</td></tr></tbody></table><p className="rc-notice">当前后端没有整店原文容量或删除接口；这里仅核对已返回数据，不虚构节省量。</p></section>:<><section className="rc-policy"><h3><Clock3 size={16}/>近期读取范围</h3><AtlasSegments variant="switch" label="核对历史范围" value={days} options={options} onChange={setDays}/><p>从每款已返回历史的最新时间向前核对，缺失日期不补样。</p><div className="rc-day"><div>按自然日保留提示<p>{daily?'每款只统计实际存在的日样':'不按日汇总，仅看记录'}</p></div><AtlasSwitch label="按自然日核对" checked={daily} onChange={setDaily}/></div></section><section className="rc-safety"><ShieldCheck size={18}/><div><strong>价格、库存、异常记录全部保留</strong><p>本入口不能删除数据，也不会改变原价格记录页。</p></div></section><details className="rc-rules"><summary>怎样理解这次核对？<ChevronDown size={15}/></summary><p>只统计已经返回并能识别时间的记录；错误、缺失和未读商品不会被转换成容量或价格。</p><p>关闭抽屉即结束，不保存设置。</p></details></>}</div>
      <footer className="rc-foot"><button className="rc-secondary-action" type="button" onClick={back}><CardInlay kind="calibration-corner"/>{review?<ChevronLeft size={16}/>:<X size={16}/>}<span>{review?'返回调整':'关闭'}</span></button><AtlasCharge ref={action} onClick={()=>{if(review)close();else{scroll.current=body.current.scrollTop;setReview(true);}}}>{review?'结束核对':'核对清理范围'}</AtlasCharge></footer>
    </div></dialog>,document.body);
}

export default BatchReview;