import React, {useEffect, useId, useRef, useState} from 'react';
import {IdxBadge} from './atlas-ui.jsx';
import {motionAllowed} from './appearance.js';
import {tideMarks} from './tideMarks.js';
import {startTitlePlayback} from './titleSignalPlayback.js';
import './atlasMastTitle.css';

// I13–I24. Only the trace and light move; the ink stays legible even during the entrance delay.
export function AtlasTitleSignal({id, playable = false}) {
  const svg = useRef(null);
  const playback = useRef(null);
  const mark = tideMarks[id];
  const replay = () => playback.current?.replay();
  useEffect(() => {
    if (!playable || !mark) return;
    const root = document.documentElement;
    // D15 defines --scene-time in ms. Let the heading settle before drawing; manual replay never waits.
    const sceneMs = parseFloat(getComputedStyle(root).getPropertyValue('--scene-time')) || 0;
    const entrance = root.dataset.transition === 'off' ? null : sceneMs * .8;
    playback.current = startTitlePlayback(svg.current, mark.flight, entrance, () => motionAllowed('icon'));
    return () => {
      playback.current?.dispose();
      playback.current = null;
    };
  }, [mark, playable]);
  if (!mark) return null;
  const drawing = <svg ref={svg} aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor"
    strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    <path d={mark.path}/>
    <path data-stroke="" d={mark.path} pathLength="100" stroke="var(--accent)" strokeDasharray="24 110" opacity="0"/>
    <circle cx={mark.x} cy={mark.y} r="2.2" fill="var(--accent)" stroke="none"/>
  </svg>;
  if (!playable) return <span aria-hidden="true" className="atlas-title-signal">{drawing}</span>;
  return <button className="atlas-title-signal" type="button" aria-label={`重播${mark.name}图标`} onClick={replay}
    onPointerEnter={e => { if (e.pointerType === 'mouse' && motionAllowed('pointer')) replay(); }}>
    {drawing}
  </button>;
}

function TitleGuide({label, children}) {
  const id = useId();
  const control = useRef(null);
  const [mode, setMode] = useState(null);
  // The note is text only. Hover can preview it, click/tap pins it, Escape never navigates.
  const open = mode !== null;
  useEffect(() => {
    if (!open) return;
    const escape = e => { if (e.key === 'Escape') setMode(null); };
    const outside = e => { if (!control.current?.contains(e.target)) setMode(null); };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);
  return <div className="wh-guide" ref={control}>
    <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} aria-describedby={open ? id : undefined}
      onPointerEnter={e => { if (e.pointerType === 'mouse' && !open) setMode('preview'); }}
      onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setMode('preview'); }}
      onPointerLeave={() => setMode(m => m === 'preview' ? null : m)}
      onClick={() => setMode(m => m === 'pinned' ? null : 'pinned')}
      onBlur={() => setMode(null)}><span aria-hidden="true">?</span></button>
    <div id={id} role="note" hidden={!open}>{children}</div>
  </div>;
}

// Keep a single source for both sides of the title: corner marks, page number and cut-paper help key.
export function AtlasMastTitle({className, title, icon, playable, index, total, help, helpLabel}) {
  return <div className={`atlas-mast-title atlas-title-framed ${className}`}>
    <AtlasTitleSignal id={icon} playable={playable}/>
    <h1>{title}</h1>
    {index && <span className="wh-index" aria-hidden="true"><IdxBadge index={index} total={total} tone="solid"/></span>}
    {help && <TitleGuide label={helpLabel || `${title}说明`}>{help}</TitleGuide>}
  </div>;
}
