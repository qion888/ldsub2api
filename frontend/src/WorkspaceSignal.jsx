import React from 'react';
import {Activity} from './AtlasGlyphs.jsx';
import {signalRatio} from './workspaceSignal.js';
import './workspaceSignal.css';

// D20 · 2026-12-20. Values are passed by their owning view. Keep null distinct from zero.
export function SignalScale({label, value, total, empty, unit}) {
  const ratio = signalRatio(value, total);
  return <div className="ws-scale" data-empty={ratio == null}>
    <div className="ws-caption"><span><Activity size={14}/>{label}</span>
      <b>{ratio == null ? empty || '暂无数据' : unit === '%' ? `${Math.round(ratio)}%` : `${value} / ${total}`}</b>
    </div>
    <div className="ws-ruler" aria-hidden="true"><i style={{'--ws-ratio': `${ratio ?? 0}%`}}/></div>
  </div>;
}

export default function WorkspaceSignal({signal}) {
  if (signal?.tone === 'warn' && !signal.readings) return null;
  if (!signal?.readings) return <div className="ws-wait" aria-hidden="true"><i/><i/><i/></div>;
  return <section className="ws-signal" aria-label="页首摘要" aria-busy={signal.pending || undefined}>
    <dl className="ws-figures">
      {signal.readings.map(({label, value, accent}, index) => {
        const missing = value == null || value === '';
        const text = missing ? '—' : typeof value === 'number' ? String(value).padStart(2, '0') : String(value);
        return <div key={label} data-accent={!missing && (accent ?? index === signal.readings.length - 1)}>
          <dt>{label}</dt><dd data-text={/[\u3400-\u9fff]/.test(text)} data-long={text.length > 5} style={{'--ws-characters':text.length}}>{text}</dd>
        </div>;
      })}
    </dl>
    {signal.plot || (signal.scale && <SignalScale {...signal.scale}/>)}
  </section>;
}
