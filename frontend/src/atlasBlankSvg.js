// D17 · 2026-12-21. The exporter and the client accept the same small drawing language.
// This is deliberately not an HTML/XML parser: every character must belong to a known token.
export function isBlankKind(kind) {
  return typeof kind === 'string' && kind.length <= 64 && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(kind)
    && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|constructor|prototype)$/.test(kind);
}

const number = /^-?(?:\d+\.?\d*|\.\d+)$/;
const paint = /^(?:none|var\(--d17-(?:ink|rule|fine|paper|back|fold|accent|tint),#[\da-fA-F]{3,8}\))$/;
const brush = {fill: paint, stroke: paint, 'stroke-width': number, opacity: number, 'stroke-dasharray': /^[\d. ]+$/};
const attributes = {
  svg: {
    xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/, class: /^ab-art ab-[a-z0-9-]+$/, viewBox: /^0 0 320 200$/,
    fill: /^none$/, 'stroke-linecap': /^round$/, 'stroke-linejoin': /^round$/, 'aria-hidden': /^true$/, focusable: /^false$/,
  },
  g: {opacity: number, transform: /^rotate\([-\d. ]+\)$/, class: /^d17-(?:lift|ping)$/},
  path: {...brush, d: /^[Mm][MmLlHhVvCcSsQqTtAaZz\d., +\-]+$/},
  circle: {...brush, cx: number, cy: number, r: number},
  ellipse: {...brush, cx: number, cy: number, rx: number, ry: number},
};
const propNames = {
  class: 'className', 'stroke-width': 'strokeWidth', 'stroke-dasharray': 'strokeDasharray',
  'stroke-linejoin': 'strokeLinejoin', 'stroke-linecap': 'strokeLinecap',
};

// Only return validated React props. Never pass the original string to an HTML sink.
export function parseBlankSvg(kind, svg) {
  if (!isBlankKind(kind) || typeof svg !== 'string' || !svg.length || svg.length > 65536) {
    throw new Error('D17: invalid kind or SVG');
  }
  const fail = () => { throw new Error(`D17: invalid SVG for ${kind}`); };
  const token = /\s*<(\/?)(svg|g|path|circle|ellipse)((?: [a-zA-Z-]+="[^"<>&]*")*)(\/?)>/y;
  const stack = [];
  let root;
  let shapes = 0;
  let cursor = 0;
  while (token.lastIndex < svg.length) {
    const match = token.exec(svg);
    if (!match) {
      if (/^\s*$/.test(svg.slice(token.lastIndex))) { cursor = svg.length; break; }
      fail();
    }
    cursor = token.lastIndex;
    const [, close, tag, fields, selfClosing] = match;
    if (close) {
      if (fields || selfClosing || stack.pop()?.tag !== tag) fail();
      continue;
    }
    if (tag === 'svg' ? root : !stack.length) fail();
    const group = tag === 'svg' || tag === 'g';
    if (group === Boolean(selfClosing) || stack.length >= 16) fail();
    const props = {};
    for (const [, attr, value] of fields.matchAll(/ ([a-zA-Z-]+)="([^"]*)"/g)) {
      const rule = attributes[tag];
      if (!Object.hasOwn(rule, attr) || !rule[attr].test(value)) fail();
      const prop = propNames[attr] ?? attr;
      if (Object.hasOwn(props, prop)) fail();
      props[prop] = value;
    }
    const node = {tag, props, children: []};
    if (tag === 'svg') {
      if (props.className !== `ab-art ab-${kind}` || Object.keys(props).length !== Object.keys(attributes.svg).length) fail();
      root = node;
    } else {
      stack.at(-1).children.push(node);
    }
    if (group) stack.push(node);
    else shapes++;
  }
  if (!shapes || stack.length || cursor !== svg.length) fail();
  return root;
}
