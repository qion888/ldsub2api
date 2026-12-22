import React, {memo, useEffect, useState} from 'react';
import {motionAllowed} from './appearance.js';
import ContourSignal from './ContourSignal.jsx';
import './tidemarkScene.css';

// TIDEMARK · 2026-12-20. Local, build-time plates only. The catalogue keeps its own parcel.
const plates = import.meta.glob('./tidemark/*.svg', {query: '?raw', import: 'default'});
const loaded = new Map();

// Keep the route, its real controls and its data outside the artwork's loading lifecycle.
const Instrument = memo(function Instrument({name}) {
  const [art, setArt] = useState(() => loaded.get(name));
  useEffect(() => {
    const load = plates[`./tidemark/${name}.svg`];
    if (art || !load) return;
    let active = true;
    load().then(svg => {
      const markup = {__html: svg};
      loaded.set(name, markup);
      if (active) setArt(markup);
    }, () => { if (active) setArt(null); });
    return () => { active = false; };
  }, [name]);
  // The string is from the six bundled masters, never a URL, setting, or API value.
  if (art === null) return <ContourSignal/>;
  return art ? <div className="tm-instrument" dangerouslySetInnerHTML={art}/> : null;
});

// A faint line bundle joins the two edges of wide headers, behind the object, never over the controls.
const strands = Array.from({length:9}, (_, i) =>
  `M0 ${56+i} C110 ${8+7*i} 202 ${120-6*i} 338 ${55-i} M422 ${50+i} C574 ${-18+7*i} 612 ${92-i*6} 760 ${48+i}`);
const Wake = memo(function Wake() {
  return <svg className="tm-wake" viewBox="0 0 760 100" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth=".6">
    {strands.map(path => <path key={path} d={path}/>)}
    <path d="M34 92C198 102 204 46 345 28S510 -1 708 14" pathLength="180" strokeDasharray=".8 2.2"/>
    <path strokeWidth=".75" vectorEffect="non-scaling-stroke" d="M200 18h6m-3-3v6M604 71h6m-3-3v6M253 87h5m-2.5-2v4M518 9h5m-2.5-2v4"/>
    <g fill="currentColor" stroke="none"><circle cx="206" cy="68" r="1"/><circle cx="547" cy="6" r="1"/></g>
    <path className="tm-glint" d={strands[4]} pathLength="100" strokeDasharray="2 48" strokeWidth="1.3"/>
  </svg>;
});

export function TidemarkScene({name, decoration, offline = false, caption, children}) {
  if (decoration === 'quiet') return null;
  return <div className="tm-scene" data-instrument={name} data-offline={offline} aria-hidden="true">
    {decoration === 'orbit' && <Wake/>}
    {decoration === 'contour' ? <ContourSignal/> : children || <Instrument key={name} name={name}/>}
    {caption && <span className="tm-caption">
      <i/>{caption}<i/>
    </span>}
  </div>;
}

// Pointer input never enters React state and cannot intercept the original toolbar.
export function traceHeading(event) {
  if (event.pointerType !== 'mouse' || !motionAllowed('pointer')) return;
  const header = event.currentTarget;
  const box = header.getBoundingClientRect();
  if (!box.width || !box.height) return;
  header.style.setProperty('--tm-x', ((event.clientX - box.left) * 2 / box.width - 1).toFixed(3));
  header.style.setProperty('--tm-y', ((event.clientY - box.top) * 2 / box.height - 1).toFixed(3));
}
export function releaseHeading(event) {
  event.currentTarget.style.removeProperty('--tm-x');
  event.currentTarget.style.removeProperty('--tm-y');
}
