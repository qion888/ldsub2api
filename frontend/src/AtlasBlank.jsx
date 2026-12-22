import React, {useEffect, useState} from 'react';
import {sections} from './blanks/manifest.json';
import {createBlankLibrary} from './atlasBlankLoader.js';
import './atlasBlank.css';

// D17 · 2026-12-21. Only the requested drawing is imported; copy and actions belong to the page.
const plates = import.meta.glob('./blanks/*.svg', {query: '?raw', import: 'default'});
const library = createBlankLibrary(sections, plates);
export const ATLAS_BLANK_KINDS = library.kinds;

function safeWidth(size) {
  const value = Number(size);
  return Number.isFinite(value) && value > 0 ? `${value}px` : '128px';
}

function BlankArt({name}) {
  const [art, setArt] = useState(null);
  useEffect(() => {
    let active = true;
    library.load(name).then(node => { if (active) setArt(node); });
    return () => { active = false; };
  }, [name]);
  return <span className="atlas-blank__art">{art}</span>;
}

export function AtlasBlank({kind = 'catalog', size = 128, className = ''}) {
  const name = library.resolve(kind);
  return (
    <span
      className={['atlas-blank', `atlas-blank--${name}`, className].filter(Boolean).join(' ')}
      style={{width: safeWidth(size)}}
      data-kind={name}
      aria-hidden="true"
    >
      <BlankArt key={name} name={name}/>
    </span>
  );
}
