import React, {useState, useSyncExternalStore} from 'react';
import {Activity, ArrowUpRight} from './AtlasGlyphs.jsx';
import {SignalScale} from './WorkspaceSignal.jsx';

// Wide touch targets on small displays, denser individual samples with a mouse.
const compactQuery = '(pointer:coarse), (max-width: 650px)';
const compact = () => window.matchMedia(compactQuery).matches;
function watchSize(onChange) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

// Each key opens the same detail drawer as its row. All columns together are a single tab stop.
export default function MonitorSpectrum({samples:records, onDetail}) {
  const small = useSyncExternalStore(watchSize, compact, () => false);
  const samples = small ? records.slice(-10) : records;
  const [cursor, setCursor] = useState(null);
  const [hover, setHover] = useState(null);
  if (!samples.length) return <SignalScale label="在售商品库存" empty="暂无有效读数"/>;
  const maximum = Math.max(...samples.map(sample => sample.stock));
  // A pointer crossing the strip must not change the keyboard user's Enter target.
  const focused = samples.find(sample => sample.id === cursor);
  const active = focused ?? samples.find(sample => sample.id === hover);
  const focusId = focused?.id ?? samples.at(-1).id;
  function step(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const i = Array.prototype.indexOf.call(event.currentTarget.children, event.target);
    if (i < 0) return;
    const next = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:samples.length-1}[event.key];
    if (next == null) return;
    event.preventDefault();
    setHover(null);
    event.currentTarget.children[Math.max(0, Math.min(next, samples.length-1))].focus();
  }
  return <div className="ws-spectrum">
    <div className="ws-caption"><span><Activity size={14}/><span>{active ? active.name : '在售库存 · 最近抓取'}</span></span>
      <b>{active ? <>库存 {active.stock}<ArrowUpRight size={13}/></> : `${samples.length} 款`}</b>
    </div>
    <div role="toolbar" aria-label="按商品查看库存，方向键选择，回车打开详情" className="ws-bars"
      onKeyDown={step} onPointerLeave={() => setHover(null)} onBlur={e=>{if (!e.currentTarget.contains(e.relatedTarget)) setCursor(null);}}>
      {samples.map(sample => <button key={sample.id} type="button" tabIndex={focusId === sample.id ? 0 : -1}
        aria-label={`${sample.name}，库存 ${sample.stock}，查看详情`} data-empty={!sample.stock} data-active={active?.id === sample.id}
        onPointerEnter={e=>{if (e.pointerType !== 'touch') setHover(sample.id);}} onFocus={()=>{ setCursor(sample.id); setHover(null); }}
        onClick={()=>onDetail(sample.id)}><i style={{height:`${maximum ? sample.stock / maximum * 100 : 0}%`}}/></button>)}
    </div>
  </div>;
}
