import {createElement} from 'react';
import {isBlankKind, parseBlankSvg} from './atlasBlankSvg.js';

function draw({tag, props, children}) {
  return createElement(tag, props, ...children.map(draw));
}

// D17 · 2026-12-21. A kind selects a registered local import, never an arbitrary URL.
export function createBlankLibrary(sections, plates) {
  const sources = new Map();
  for (const {items} of sections) {
    for (const {kind} of items) {
      if (isBlankKind(kind)) sources.set(kind, plates[`./blanks/${kind}.svg`]);
    }
  }
  const kinds = Object.freeze([...sources.keys()]);
  const resolve = kind => sources.has(kind) ? kind : 'catalog';
  const cache = new Map();

  function load(kind) {
    const name = resolve(kind);
    if (!cache.has(name)) {
      // Share concurrent imports and parsed drawings, but allow retry on a later mount.
      const pending = Promise.resolve().then(() => sources.get(name)?.())
        .then(svg => draw(parseBlankSvg(name, svg)))
        .catch(() => {
          cache.delete(name);
          return name === 'catalog' ? null : load('catalog');
        });
      cache.set(name, pending);
    }
    return cache.get(name);
  }

  return {kinds, resolve, load};
}
