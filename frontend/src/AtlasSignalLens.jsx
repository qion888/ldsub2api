import {motionAllowed} from './appearance.js';
import React, {useId, useRef, useState} from 'react';
import {Activity, ArrowUpRight, History, Package, Store} from './AtlasGlyphs.jsx';
import MonitorSpectrum from './MonitorSpectrum.jsx';
import './atlasSignalLens.css';

// D06 · 信标透镜 / 2026-12-20. The shore is illustrative; only the figures are readings.
const contours = Array.from({length: 14}, (_, i) =>
  `M-4 ${91+i*3} Q45 ${136-i*1.8} 95 ${93+i*2.35} T172 ${89+i*3.75} S243 ${149-i*2.1} 308 ${69+i*4.6}`);

function BeaconPlate({online}) {
  const id = useId();
  const ink = name => `url(#${id}-${name})`;
  return <svg className="asl-plate" viewBox="0 0 304 152" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id={`${id}-sun`} x1="0" x2="0.95" y1="0.4" y2="0.5">
        <stop stopColor="currentColor" stopOpacity=".02"/><stop offset=".94" stopColor="currentColor" stopOpacity=".55"/>
      </linearGradient>
      <linearGradient id={`${id}-stone`} x2="1" y2="0.14">
        <stop stopColor="#b4c6da"/><stop offset=".52" stopColor="#f7fbff"/><stop offset=".53" stopColor="#96a7bc"/><stop offset="1" stopColor="#4b6078"/>
      </linearGradient>
      <linearGradient id={`${id}-paint`} x2="1" y2=".05">
        <stop stopColor="var(--asl-dark)"/><stop offset=".52" stopColor="currentColor"/><stop offset=".54" stopColor="var(--asl-dark)"/><stop offset="1" stopColor="#1a304a"/>
      </linearGradient>
      <radialGradient id={`${id}-lens`}><stop stopColor="white"/><stop offset=".24" stopColor="white" stopOpacity=".85"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
    </defs>
    <g stroke="var(--asl-ink)" strokeWidth=".7" opacity=".29">
      <path d="M16 29h8m-4-4v8m246-9h8m-4-4v8M16 89h8m-4-4v8M260 117h8m-4-4v8M41 75H277M152 1V148" strokeDasharray="3 3"/>
      <circle cx="152" cy="74" r="68" strokeDasharray=".9 4" strokeWidth="3"/>
      <circle cx="152" cy="74" r="61"/><path d="M31 109Q159 -11 284 105" strokeDasharray="2 5"/>
    </g>
    <g stroke="currentColor" strokeWidth=".65" opacity=".54">
      {contours.map(d=><path key={d} d={d}/>)}
    </g>
    <g className="asl-bearing" stroke="currentColor" strokeWidth="1.6"><path d="M152 11a63 63 0 0 1 60 43"/><circle cx="212" cy="54" r="2.7" fill="currentColor"/></g>
    <g className="asl-light" opacity={online ? 1 : .12}>
      <path d="M150 42 L7 7 V65 Z" fill={ink('sun')}/><path d="M150 42 L7 19 V51 Z" fill={ink('sun')} transform="translate(304 0) scale(-1 1)"/>
      <path d="M30 20L152 42 272 50" stroke="currentColor" strokeWidth=".6"/>
    </g>
    <ellipse cx="152" cy="115" rx="47" ry="13" stroke="currentColor" strokeDasharray="2 3" opacity=".69"/>
    <path d="M107 117l15-11 12 1 11-9 28 5 25 13-26 7-44-2Z" fill="#223953"/>
    <path d="M107 117l15-11 12 1 11-9 28 5 25 13-28-5-24-6-15 10-10-4Z" fill="#95abc1"/>
    <path d="M133 114l8-61h22l9 61q-16 8-39 0Z" fill={ink('stone')}/>
    <path d="M140 59l24 9 2 15-28-10Zm-4 30 33 11 2 14-37-11Z" fill={ink('paint')}/>
    <path d="M150 107h5v10h-5zm1-27h3v6h-3zm-15-30h32l-3 6h-26z" fill="#192e48"/>
    <path d="M133 49h38m-34-6v6m30-6v6m-30-5h30M152 17v11" stroke="#304767" strokeWidth="1.4"/>
    <path d="M141 48V34h22v14Z" fill={ink('stone')}/><path d="M144 47V36h16v11Z" fill={online ? 'currentColor' : '#334760'}/>
    <path d="M137 34l15-11 15 11Z" fill={ink('paint')}/>
    {online && <><circle cx="152" cy="41.5" r="20" fill={ink('lens')}/><circle cx="152" cy="41.5" r="2.4" fill="white"/></>}
    <circle cx="152" cy="17" r="2" fill="currentColor"/>
    <g fill="var(--asl-ink)" fontFamily="monospace" fontSize="8" opacity=".72"><text x="26" y="70">W</text><text x="272" y="70">E</text></g>
  </svg>;
}

// Reuse the same keys without shipping the standalone illustration beside the station's own radar.
function SignalButtons({options, onPick, onPreview}) {
  return <div className="asl-readings" onBlur={() => onPreview?.(null)} onPointerLeave={() => onPreview?.(null)}>
    {options.map(({value,label,amount,hint,active,icon: Icon,disabled},i)=><button key={value} type="button"
      disabled={disabled} aria-pressed={active} onPointerEnter={()=>onPreview?.(i)} onFocus={()=>onPreview?.(i)}
      onClick={()=>onPick(value)}>
      <span><Icon size={15}/>{label}<ArrowUpRight className="asl-target" size={13}/></span>
      <strong>{amount}</strong><small>{hint}</small>
    </button>)}
  </div>;
}

export function AtlasSignalLens({label, online, options, onPick}) {
  const root = useRef(null);
  const [preview, setPreview] = useState(null);
  const index = preview ?? options.findIndex(o => o.active);
  const point = event => {
    if (event.pointerType !== 'mouse' || !motionAllowed('pointer')) return;
    const box = root.current.getBoundingClientRect();
    root.current.style.setProperty('--pointer', `${((event.clientY - box.top) / box.height - .5) * 19}deg`);
  };
  return <section ref={root} className="asl" aria-label={label} onPointerMove={point}
    onPointerLeave={() => { root.current.style.removeProperty('--pointer'); setPreview(null); }}
    style={{'--aim': `${index < 0 ? 0 : (index - 1.5) * 11}deg`}}>
    <BeaconPlate online={online}/>
    <SignalButtons options={options} onPick={onPick} onPreview={setPreview}/>
  </section>;
}

export default function MonitorReadings({samples, onDetail, shops, items, enabled, monitored, saleCount, changes, failures, shopFailures, filter, onPick}) {
  const options = [
    {value:'sources', label:'启用店铺', amount:enabled, hint:`共 ${shops} 家 · 异常 ${shopFailures}`, icon:Store, disabled:!shops},
    {value:'enabled', label:'监控商品', amount:monitored, hint:`在售 ${saleCount} / ${items}`, icon:Package},
    {value:'changed', label:'价格变化', amount:changes, hint:'最近一次对比', icon:History},
    {value:'failed', label:'抓取异常', amount:failures, hint:'不含未上架商品', icon:Activity},
  ];
  return <div className="ws-monitor">
    <section className="asl" aria-label="按监控指标定位">
      <SignalButtons onPick={onPick} options={options.map(o=>({...o, active:filter.includes(o.value)}))}/>
    </section>
    <MonitorSpectrum samples={samples} onDetail={onDetail}/>
  </div>;
}
