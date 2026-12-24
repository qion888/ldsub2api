// MP-05 · 2026-12-22 · 与商品总览同一束指针光。不驱动 React 渲染，不改变行高。
import {motionAllowed} from '../appearance.js';

export function traceQuote(event) {
  if (event.pointerType !== 'mouse' || !motionAllowed('pointer')) return;
  const row=event.currentTarget;
  const bounds=row.getBoundingClientRect();
  row.style.setProperty('--mp-spot', `${event.clientX-bounds.left}px ${event.clientY-bounds.top}px`);
}
