import React, {useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AtlasCharge, AtlasLead, AtlasSegments, AtlasSurface, AtlasSwitch} from '../atlas.js';
import {Activity, ChevronDown, ChevronLeft, Clock3, Layers3, ShieldCheck, X} from '../AtlasGlyphs.jsx';
import ProductImage from '../ProductImage.jsx';
import {CardInlay} from './CardInlay.jsx';
import {formatCount, formatDay, historyProfile, reviewRange, reviewWindows} from './reviewModel.js';
import './review.css';

const windows=reviewWindows.map(value=>({value,label:`${value} 天`}));
const titleOf=item=>item?.latest?.title || item?.name || '未命名商品';

// A small exploded drawing of an archive: loose layers, one protected trace.
export function Plates() {
  const id = useId();
  return <svg className="rc-plates" viewBox="0 0 218 153" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id={id+'-face'} x2="1" y2=".88"><stop stopColor="var(--rc-white)"/><stop offset=".6" stopColor="var(--rc-ice)"/><stop offset="1" stopColor="var(--rc-sky)"/></linearGradient>
      <linearGradient id={id+'-edge'}><stop stopColor="#385675"/><stop offset=".53" stopColor="#7597ae"/><stop offset=".54" stopColor="#264562"/><stop offset="1" stopColor="#102b49"/></linearGradient>
      <linearGradient id={id+'-hot'} x2="1" y2=".6"><stop stopColor="var(--accent)"/><stop offset="1" stopColor="var(--rc-link)"/></linearGradient>
    </defs>
    <g stroke="var(--muted)" strokeWidth=".6" opacity=".52">
      <path d="m4 88 132-66m-95 106L203 47M74 33l139 69M5 63l166 81" strokeDasharray="2 4"/>
      <path d="M19 78v31l77 37 103-51M171 16h20v13m-7-7h13M32 44h12m-6-6v12"/>
    </g>
    <path d="m32 103 82-40 78 38-83 40z" fill="var(--rc-deep)" opacity=".12"/>
    {[2,1,0].map(layer => <g key={layer} transform={`translate(0 ${layer*24})`}>
      <g className={'rc-leaf rc-leaf-'+layer}>
        <path d="M39 48v7l64 31h9l72-35v-7l-73 34h-8z" fill={`url(#${id+(layer===1?'-hot':'-edge')})`}/>
        <path d="M39 48 112 12h9l63 32-72 35h-9z" fill={layer===2?'#365673':`url(#${id+'-face'})`} stroke="var(--rc-white)" strokeWidth=".8"/>
        <path d="m39 48 64 31 9 0 72-35-66 14z" fill="#6385a5" opacity=".18"/>
        <path d="m115 80 64-31" stroke="var(--rc-ice)" strokeDasharray="12 3 2 2" opacity=".8"/>
        <path d="m49 56 16 8m3 1 6 3" stroke="var(--rc-white)" opacity=".68"/>
        {!layer && <>
          <path d="m58 46 57-28 52 26-57 28zM77 37l53 25M96 28l52 25m-74 1 58-28M92 63l57-29" stroke="var(--rc-deep)" opacity=".21" strokeWidth=".7"/>
          <path d="m64 49 23 1 8-14 21 5 14-9 22 6" stroke="var(--rc-white)" strokeWidth="6"/>
          <path d="m64 49 23 1 8-14 21 5 14-9 22 6" stroke="var(--accent)" strokeWidth="3"/>
          <circle cx="95" cy="36" r="4" fill="var(--accent)" stroke="var(--rc-white)" strokeWidth="1.5"/>
          <path d="m107 66 17-8 5 2-17 8z" fill="var(--rc-deep)"/>
        </>}
      </g>
    </g>)}
    <path d="M184 45v48M39 48v48" stroke="var(--accent)" strokeDasharray="2 3"/>
    <path d="m20 90 4 4-4 4-4-4zm170-57 3 3-3 3-3-3z" fill="var(--accent)"/>
  </svg>;
}

export function Protected({info,records,daily}) {
  return <section className="rc-protect">
    <h3><Activity size={17}/>价格轨迹<span><ShieldCheck size={15}/>全部保留</span></h3>
    {info.quoted ? <>
      <svg viewBox="0 0 456 62" className="rc-plot" role="img" aria-label={`${daily?'按日':'逐笔'}报价，${info.comparisons ? formatCount(info.changes)+' 次变价' : '可比报价不足'}，缺日或异常处断开`}>
        <path d="M4 9H452M4 31H452M4 54H452" stroke="var(--line)" strokeWidth=".8" strokeDasharray="2 4"/>
        <path d={info.path} stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinejoin="round"/>
        {info.markers.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===info.markers.length-1?3.2:1.9} fill="var(--accent)"/>)}
      </svg>
      <div className="rc-ticks"><span>{formatDay(info.first)}</span><b>{info.comparisons ? `${formatCount(info.changes)} 次变价` : '可比报价不足'}</b><span>{formatDay(info.last)}</span></div>
    </> : <p>所选范围没有可绘制的报价。</p>}
    <div className="rc-safety"><ShieldCheck size={18}/><div><strong>{records ? `已读取的 ${formatCount(records)} 条记录全部保留` : '暂无已读取的记录'}</strong>
      <p>切换范围只影响预览，价格、库存、上下架和异常记录不变。</p></div></div>
  </section>;
}

function Summary({info,days}) {
  return <section className="rc-store" aria-label="已载入记录核对">
    <CardInlay kind="crystal-paper"/><AtlasSurface kind="facet"/><Plates/>
    <div className="rc-estimate" aria-live="polite">
      <span>已读记录 · 近 {days} 天</span>
      <strong>{formatCount(info.inWindow)} <small>条</small></strong>
      <p>覆盖 {formatCount(info.retainedDays)} 个自然日</p>
    </div>
    <div className="rc-storage-bar" aria-hidden="true"><i style={{width:`${info.records ? Math.min(100,info.inWindow/info.records*100) : 0}%`}}/></div>
    <div className="rc-key"><span>范围内 <b>{formatCount(info.inWindow)}</b></span><span>其余已读 <b>{formatCount(info.records-info.inWindow)}</b></span></div>
  </section>;
}

// Both the current page and product trends use this same read-only sheet.
// Only the isolated preview supplies a different summary and comparison.
export function ReviewSheet({trigger, close, item, scope, intro, summary, comparison, children,
  disabled=false, emptyLabel='暂无可核对项', className='mp-review-drawer', heading='抓取日志清理'}) {
  const [review,setReview]=useState(false);
  const backdrop=useRef(false);
  const panel=useRef(null), body=useRef(null), title=useRef(null), action=useRef(null), scroll=useRef(null);
  const id=useId();
  const back=()=>review?setReview(false):close();
  useLayoutEffect(()=>{
    const node=panel.current, opener=trigger?.current;
    node.showModal();
    return ()=>{node.close(); opener?.focus?.({preventScroll:true});};
  },[trigger]);
  useLayoutEffect(()=>{
    const returning=!review && scroll.current!==null;
    body.current.scrollTop=returning ? scroll.current : 0;
    (returning && !disabled ? action : title).current?.focus({preventScroll:true});
    if (returning) scroll.current=null;
  },[review,disabled]);
  return createPortal(<dialog ref={panel} className={`atlas rc-drawer ${className}`} aria-labelledby={id}
    onCancel={e=>{e.preventDefault();e.stopPropagation();back();}}
    onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();if(e.repeat)e.preventDefault();}}}
    onPointerDown={e=>{backdrop.current=e.target===e.currentTarget;}}
    onClick={e=>{e.stopPropagation();if(backdrop.current && e.target===e.currentTarget)back();}}>
    <div className="rc-shell">
      <header className="rc-head"><AtlasLead/>
        {review?<button type="button" aria-label="返回清理设置" onClick={back}><ChevronLeft/></button>:<Layers3 size={22}/>}
        <h2 id={id} ref={title} tabIndex={-1}>{review?'核对清理范围':heading}</h2><span>只读预览</span>
        <button type="button" aria-label={review?'关闭核对':'关闭日志清理'} onClick={back}><X size={19}/></button>
      </header>
      <div className="rc-body" ref={body}>
        {intro ?? <div className="rc-product"><ProductImage item={item}/><div><strong>{titleOf(item)}</strong>
          <p>{item?.shops?.map(shop=>shop.name).filter(Boolean).join(' / ') || '独立商品'} · {scope}</p></div></div>}
        {summary}
        {review && comparison}
        <div hidden={review}>{children}</div>
      </div>
      <footer className="rc-foot">
        <button className="rc-secondary-action" type="button" onClick={back}>
          <CardInlay kind="calibration-corner"/>{review?<ChevronLeft size={16}/>:<X size={16}/>}<span>{review?'返回调整':'取消'}</span>
        </button>
        <AtlasCharge ref={action} disabled={!review && disabled} onClick={()=>{
          if(review)close();else{scroll.current=body.current.scrollTop;setReview(true);}
        }}>{review?'结束预览':disabled?emptyLabel:'核对清理范围'}</AtlasCharge>
      </footer>
    </div>
  </dialog>,document.body);
}

export function ReviewDrawer({item, trigger, close, points=[], scope='价格记录 · 仅当前页', period=30}) {
  const [days,setDays]=useState(period), [daily,setDaily]=useState(false);
  // A background refresh must not change the figures mid-review.
  const [snapshot]=useState(()=>points.filter(p=>p && (p.watch_id==null || String(p.watch_id)===String(item.id))));
  const range=useMemo(()=>reviewRange(snapshot,days),[snapshot,days]);
  const trace=useMemo(()=>historyProfile(snapshot,{cutoff:range.cutoff,daily}),[snapshot,range,daily]);
  const comparison=<section className="rc-check"><h3><ShieldCheck size={18}/>核对结果</h3>
    <table><thead><tr><th>项目</th><th>已读</th><th>近 {days} 天</th></tr></thead><tbody>
      <tr><th scope="row">记录</th><td>{formatCount(range.records)}</td><td>{formatCount(range.inWindow)} 条</td></tr>
      <tr><th scope="row">覆盖天数</th><td>{formatCount(range.daysCovered)}</td><td>{formatCount(range.retainedDays)} 天</td></tr>
      <tr><th scope="row">有效报价</th><td>{formatCount(range.quoted)}</td><td>{daily?'日样':'轨迹'} {formatCount(trace.quoted)} 笔</td></tr>
      <tr><th scope="row">抓取异常</th><td>{formatCount(range.errors)}</td><td>全部保留</td></tr>
    </tbody></table>
    <p className="rc-notice">仅核对已读范围，不删除原始日志，也不估算存储空间。</p>
  </section>;
  return <ReviewSheet {...{item,trigger,close,scope,comparison}} disabled={!range.inWindow} summary={<Summary info={range} days={days}/>}>
    <section className="rc-policy">
      <h3><Clock3 size={16}/>近期核对范围</h3>
      <AtlasSegments variant="switch" label="核对历史范围" value={days} options={windows} onChange={setDays}/>
      <p>{range.rangeEnd===null?'没有可定位日期的记录':`${formatDay(range.cutoff)} 至 ${formatDay(range.rangeEnd)}（北京时间），仅统计已读记录。`}</p>
      <div className="rc-day"><span>按日查看价格轨迹</span><AtlasSwitch label="按日查看价格轨迹" checked={daily} onChange={setDaily}/></div>
    </section>
    <Protected info={trace} records={range.records} daily={daily}/>
    <details className="rc-rules"><summary>哪些记录会保留？<ChevronDown size={15}/></summary>
      <p>全部保留。按日查看时仅展示每天最后一笔读数，关掉后逐笔查看。异常、无报价或缺日处断开，不推算中间价格。</p>
      <p>价格记录只核对当前页，商品行情只核对该商品已读的趋势样本。没有时间的记录不计入日期范围。</p>
    </details>
  </ReviewSheet>;
}

export default ReviewDrawer;