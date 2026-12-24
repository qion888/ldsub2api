// MP-04 · 2026-12-22 · 复用潮标内容卡片底纹 18–21。
// 只提供静态、无语义的卡片材质；不携带数据，不拦截指针，不替代边框或焦点。
import React from 'react';

const SURFACES = Object.freeze({
  'fold-line': new URL('./inlays/18-fold-line.svg', import.meta.url).href,
  'tide-contour': new URL('./inlays/19-tide-contour.svg', import.meta.url).href,
  'calibration-corner': new URL('./inlays/20-calibration-corner.svg', import.meta.url).href,
  'crystal-paper': new URL('./inlays/21-crystal-paper.svg', import.meta.url).href,
});

export const CARD_INLAY_KINDS = Object.freeze(Object.keys(SURFACES));

export function CardInlay({kind = 'crystal-paper', className = ''}) {
  const surface = SURFACES[kind] || SURFACES['crystal-paper'];
  return <span className={`tide-card-inlay ${className}`.trim()}
    style={{'--tide-card-surface': `url("${surface}")`}} aria-hidden="true"/>;
}
