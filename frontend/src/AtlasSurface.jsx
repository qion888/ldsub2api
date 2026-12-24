// D18 · 2026-12-20 · 潮标材质表面。只负责可复用、无语义的 SVG 装饰，不读取业务数据。
import React from 'react';
import './atlasSurface.css';

export const SURFACE_KINDS = Object.freeze(['facet', 'contour', 'orbit', 'frost', 'etch', 'mesh']);

const MATERIALS = Object.freeze({
  facet: new URL('./materials/facet.svg', import.meta.url).href,
  contour: new URL('./materials/contour.svg', import.meta.url).href,
  orbit: new URL('./materials/orbit.svg', import.meta.url).href,
  frost: new URL('./materials/frost.svg', import.meta.url).href,
  etch: new URL('./materials/etch.svg', import.meta.url).href,
  mesh: new URL('./materials/mesh.svg', import.meta.url).href,
});

export function AtlasSurface({kind = 'facet', className = '', label = '', ...props}) {
  const resolvedKind = SURFACE_KINDS.includes(kind) ? kind : 'facet';
  const classes = ['atlas-surface', `atlas-surface--${resolvedKind}`, className].filter(Boolean).join(' ');
  return (
    <span
      {...props}
      className={classes}
      data-kind={resolvedKind}
      aria-hidden={label ? undefined : 'true'}
      aria-label={label || undefined}
      role={label ? 'img' : undefined}
    >
      <img src={MATERIALS[resolvedKind]} alt="" draggable="false" />
    </span>
  );
}
