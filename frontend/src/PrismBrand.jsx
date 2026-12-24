import React, {memo, useEffect, useId, useRef} from 'react';
import {PrismTile, PrismType} from './PrismArt.jsx';
import {bindPrismPlayback} from './prismPlayback.js';
import './prismBrand.css';

// D14 / 07 棱帆 · This lockup belongs to the rail, not its current route.
export const PrismBrand = memo(function PrismBrand() {
  const button = useRef(null);
  const scope = 'prism-' + useId().replace(/[^\w-]/g, '');
  useEffect(() => bindPrismPlayback(button.current), []);
  return <button ref={button} type="button" className="prism-play watch-mark" aria-label="重播 TIDE MARK 图标">
    <span className="prism-tile" aria-hidden="true">
      <PrismTile scope={scope}/>
      <span className="prism-faces" style={{'--prism-day-clip':`url(#${scope}-a-emblem)`, '--prism-night-clip':`url(#${scope}-b-emblem)`}}>
        <span className="prism-swell"/>
      </span>
    </span>
    <span className="prism-type" aria-hidden="true"><PrismType/></span>
  </button>;
});
