// 2026-12-22 · 行情双尺。等间隔日样，不补线，不为稀疏样本虚构持续时间。
import React, {useId, useState} from 'react';
import {AtlasBlank, AtlasLead, AtlasSegments} from '../atlas.js';
import {ChartNoAxesColumn, Activity, X} from '../AtlasGlyphs.jsx';
import {bands,plotScale} from '../marketModel.js';
import {money} from '../productCatalog.js';
import {motionAllowed} from '../appearance.js';

const shortDate = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit'});
const stamp = date => Number.isFinite(date) ? shortDate.format(date) : '—';
const unit = n=>Number.isFinite(n) ? `${n} 件` : '—';
const palette = ['var(--mp-signal)','var(--mp-second)','var(--mp-third)'];
const number = (n,digits=2)=>Number(n.toFixed(digits));

function segments(values,x,y) {
  const chunks=[];
  values.forEach((v,i)=>{
    if (!Number.isFinite(v)) return;
    if (!Number.isFinite(values[i-1])) chunks.push([]);
    chunks.at(-1).push([number(x(i)),number(y(v))]);
  });
  return chunks;
}

export function Spark({values}) {
  const available=values.filter(Number.isFinite);
  if (!available.length) return <span className="mp-na">—</span>;
  const min=Math.min(...available), span=Math.max(...available)-min;
  const paths=segments(values,i=>2+i*92/(values.length-1),v=>span?22-18*(v-min)/span:13);
  return <svg aria-hidden="true" className="mp-spark" viewBox="0 0 96 26">
    {paths.map((points,i)=><g key={i}>
      <path d={`M${points.join('L')}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
      <circle cx={points.at(-1)[0]} cy={points.at(-1)[1]} r="2" fill="currentColor"/>
    </g>)}
  </svg>;
}

export function MarketPlot({lines,dates,stock=false,label='每日在售均价',children}) {
  const id=useId().replaceAll(':','');
  const [cursor,setCursor]=useState(null), [locked,setLocked]=useState(false);
  const values=lines.flatMap(line=>line.values.filter(Number.isFinite));
  if (!values.length) return <div className="mp-noplot"><AtlasBlank kind="price" size={92}/>{stock?'没有可用库存读数':'没有可用报价'}</div>;
  const {ticks,top,bottom}=plotScale(values,stock);
  const primary=lines[0].values.filter(Number.isFinite);
  const high=Math.max(...primary), low=Math.min(...primary);
  const compare=lines.filter(l=>!l.dotted).length>1;
  const format=stock?unit:money;
  const last=dates.length-1, pos=Math.min(cursor??last,last);
  const x=i=>100*i/last, y=v=>100-100*(v-bottom)/(top-bottom);
  const read=i=>[stamp(dates[i]),...lines.map(l=>`${l.name} ${format(l.values[i])}`)].join('，');
  const at=e=>{
    const rect=e.currentTarget.getBoundingClientRect();
    return Math.max(0,Math.min(last,Math.round(last*(e.clientX-rect.left)/rect.width)));
  };
  const release=()=>{setCursor(null);setLocked(false);};
  const move=e=>{
    if (e.key==='Escape' && (locked||cursor!==null)) {e.preventDefault();e.stopPropagation();release();return;}
    if (e.key==='Enter'||e.key===' ') {e.preventDefault();setCursor(pos);setLocked(!locked);return;}
    const next={ArrowLeft:pos-1,ArrowDown:pos-1,ArrowRight:pos+1,ArrowUp:pos+1,End:last,Home:0}[e.key];
    if (next==null) return;
    e.preventDefault();setCursor(Math.max(0,Math.min(next,last)));setLocked(true);
  };
  return <div className="mp-chart" data-compare={compare}>
    <div className="mp-legend">
      {lines.map((line,k)=><span key={k} style={{'--pen':palette[k]}} data-dash={line.dotted}>
        <i/>{line.name}<b>{format(line.values[pos])}</b></span>)}
      {children}
      <time data-locked={locked}>{values.length===1?'仅 1 个日样 · ':''}{stamp(dates[pos])}</time>
    </div>
    <div className="mp-grid" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={last+1}
      aria-valuenow={pos+1} aria-valuetext={read(pos)} onKeyDown={move} onBlur={release}
      onPointerMove={e=>{if(!locked && e.pointerType==='mouse' && motionAllowed('pointer')) setCursor(at(e));}}
      onPointerLeave={()=>{if (!locked) setCursor(null);}}
      onClick={e=>{const i=at(e); if (locked && i===pos) release(); else {setCursor(i);setLocked(true);}}}>
      {ticks.map((v,i)=><span className="mp-gridline" key={i} style={{top:`${i*25}%`}}>{stock?number(v):`¥${v.toFixed(2)}`}</span>)}
      {Array.from({length:7},(_,k)=>{
        const i=Math.round(last*k/6);
        return <span key={k} className="mp-date" data-tick={k} style={{left:`${x(i)}%`}}><span>{stamp(dates[i])}</span></span>;
      })}
      {!compare && segments(lines[0].values,x,y).map((points,i)=>points.length>1 &&
        <span key={i} className="mp-halftone" aria-hidden="true" style={{clipPath:`polygon(${points[0][0]}% 100%,${points.map(([a,b])=>`${a}% ${b}%`).join(',')},${points.at(-1)[0]}% 100%)`}}/>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id={`area${id}`} x2="0" y2="1">
          <stop stopColor={palette[0]} stopOpacity=".23"/><stop offset="1" stopColor={palette[0]} stopOpacity=".008"/>
        </linearGradient></defs>
        {lines.map((line,k)=>segments(line.values,x,y).map((coordinates,i)=>{
          const d=`M${coordinates.join('L')}`;
          return <g key={`${k}-${i}`}>
            {!k && coordinates.length>1 && <path fill={`url(#area${id})`} d={`${d}V100H${coordinates[0][0]}Z`}/>}
            <path d={d} vectorEffect="non-scaling-stroke" fill="none" stroke={palette[k]} strokeWidth={k?2:2.6}
              strokeLinecap="round" strokeLinejoin="round" strokeDasharray={line.dotted?'5 5':undefined}/>
          </g>;
        }))}
      </svg>
      {!compare && cursor===null && high>low && [['高',high],['低',low]].map(([text,v])=>{
        const left=x(lines[0].values.indexOf(v));
        return <span key={text} aria-hidden="true" className="mp-extreme" data-high={v===high}
          style={{left:`${left}%`,top:`${y(v)}%`,'--align':left<16?'0%':left>84?'-100%':'-50%'}}>
          <b>{text} {format(v)}</b></span>;
      })}
      <span className="mp-cross" data-visible={cursor!==null} style={{'--at':`${x(pos)}%`}}>
        <b>{locked?'锁定 · ':''}{stamp(dates[pos])}</b>
      </span>
      {lines.map((line,k)=>line.values.map((v,i)=>{
        if (!Number.isFinite(v) || (i!==pos && (Number.isFinite(line.values[i-1]) || Number.isFinite(line.values[i+1])))) return null;
        return <i className="mp-pin" key={`${k}-${i}`} style={{'--pen':palette[k],top:`${y(v)}%`,left:`${x(i)}%`}}/>;
      }))}
    </div>
  </div>;
}

const modes=[{value:'trend',label:'均价走势',icon:Activity},{value:'bands',label:'价格分布',icon:ChartNoAxesColumn}];
const breakdown=[['down','降价'],['flat','持平'],['up','涨价']];
export function PricePanel({data, filters, update, browse}) {
  const {chart,days,status}=filters;
  const {summary:s,lines,dates,distribution}=data;
  const peak=Math.max(...distribution.map(g=>g.count),1);
  const more=filters.selected.length>1;
  return <section className="mp-panel mp-plot" aria-label="行情分析"><AtlasLead/>
    <header className="mp-subhead">
      <h2>{chart==='bands'?'在售价格带':more?'店铺均价对比':'价格走势'}</h2>
      <AtlasSegments variant="switch" options={modes} label="图表类型" value={chart} onChange={chart=>browse({chart})}/>
    </header>
    {chart==='trend' ? <MarketPlot lines={lines} dates={dates} key={`${days}/${filters.selected.join('-')}`}>
      {filters.band!==null && <button className="mp-band" aria-label="移除价格带" onClick={()=>update({band:null})}>¥{bands[filters.band].label}<X size={12}/></button>}
    </MarketPlot> :
      <div className="mp-distribution">
        <div className="mp-legend"><span>全部价格带 <b>{distribution.reduce((n,g)=>n+g.count,0)} 款</b></span>
          <time>{filters.band===null?'点柱筛选 · 元':`选中 ${s.priced} 款 · 再点取消`}</time></div>
        <div>{distribution.map(({label,count},i)=><button key={label} disabled={!count} aria-pressed={filters.band===i}
          aria-label={`价格带 ${label} 元，${count} 款`} onClick={()=>update({band:filters.band===i?null:i})}>
          <i style={{height:`${count*83/peak}%`}}><b>{count}</b></i><span>{label}</span>
        </button>)}</div>
      </div>}
    <div className="mp-changes">
      <span>较期初</span>
      <div aria-hidden="true">{breakdown.map(([key])=><i key={key} data-move={key} style={{flex:s[key]}}/>)}</div>
      {breakdown.map(([key,label])=><button key={key} data-move={key} aria-pressed={status===key}
        disabled={!s[key] && status!==key} onClick={()=>update({status:status===key?'':key})}>{label} <b>{s[key]}</b></button>)}
    </div>
  </section>;
}

export default PricePanel;
