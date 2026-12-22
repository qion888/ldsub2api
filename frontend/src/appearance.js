// 2026-12-20 · Local display preferences only. Do not serialize component or business state.
export const ACCENTS = [
  ['tide','潮汐橙','#f44d1b'], ['amber','琥珀金','#b96b08'], ['jade','青碧绿','#0f9b76'],
  ['lagoon','湖青','#00879d'], ['ocean','海蓝','#1471c8'], ['indigo','靛蓝','#3457d5'],
  ['violet','紫罗兰','#7c4dcc'], ['rose','玫红','#d6356e'], ['brick','赤陶','#ad4638'], ['ink','墨青','#34506a'],
];
export const FONTS = [
  ['original','沿用原版'], ['space','Space · 黑体'], ['system','系统黑体'], ['song','宋体'], ['kai','楷体'],
];
export const TONES = [['mist','雾白'], ['blue','雾蓝'], ['sand','米纸'], ['mint','青瓷'], ['lilac','藤紫']];
export const PATTERNS = [['dots','微点'],['grid','方格'],['weave','斜纹'],['plain','纯净']];
export const TRANSITIONS = [['trace','描线'],['tide','潮幕'],['glide','滑入'],['fade','淡入'],['off','无']];
export const DECORATIONS = [['orbit','星轨'],['contour','山海'],['quiet','留白']];
const key = 'ldxp-appearance-v1';
const ids = choices => choices.map(([id]) => id);
const toggle = ['on','off'];
// The first entry is the default. Only allow known tokens to reach the DOM.
const choices = {
  mode:['light','dark','system'], accent:ids(ACCENTS), tone:ids(TONES), pattern:ids(PATTERNS),
  decoration:ids(DECORATIONS), density:['standard','compact','airy'], gutter:['standard','tight','loose'],
  radius:['original','sharp','soft','round'],
  rail:['wide','compact'], typeSize:['normal','small','large'], titleFont:ids(FONTS), sectionFont:ids(FONTS), bodyFont:ids(FONTS),
  motion:toggle, transition:ids(TRANSITIONS), pace:['normal','fast','slow'], iconMotion:toggle, buttonMotion:toggle,
  pointerMotion:toggle, skeleton:['shimmer','still'], preload:['intent','click'],
};
export function normalizeAppearance(input) {
  return Object.fromEntries(Object.entries(choices).map(([field, values]) =>
    [field, values.includes(input?.[field]) ? input[field] : values[0]]));
}
export const DEFAULT_APPEARANCE = Object.freeze(normalizeAppearance());
// Color families intentionally leave reading preferences, theme mode and motion intact.
export const PALETTES = [
  ['橘屿', {accent:'tide', tone:'mist', pattern:'dots', decoration:'orbit'}],
  ['潮青', {accent:'jade', tone:'mint', pattern:'grid', decoration:'contour'}],
  ['暮紫', {accent:'violet', tone:'lilac', pattern:'weave', decoration:'contour'}],
  ['砚纸', {accent:'ink', tone:'sand', pattern:'plain', decoration:'quiet'}],
];
export const matchesAppearance = (value, patch) => Object.keys(patch).every(key => value[key] === patch[key]);
export function pushPreview(stack, patch) {
  const previous = stack.at(-1);
  if (!previous) return stack;
  const next = normalizeAppearance({...previous, ...patch});
  return matchesAppearance(previous, next) ? stack : [...stack.slice(-30), next];
}
export const resolveMode = (mode, dark) => mode === 'system' ? (dark ? 'dark' : 'light') : mode;

export function readAppearance(storage) {
  try {
    storage ??= window.localStorage;
    const raw = storage.getItem(key);
    if (raw) {
      try {
        const data = JSON.parse(raw);
        if (data && typeof data === 'object' && !Array.isArray(data)) return normalizeAppearance(data);
      } catch { /* A damaged profile can still fall back to the old three keys. */ }
    }
    return normalizeAppearance({mode:storage.getItem('ldxp-theme'), accent:storage.getItem('ldxp-accent'),
      rail:storage.getItem('ldxp-watch-rail-collapsed') === '1' ? 'compact' : 'wide'});
  } catch { return DEFAULT_APPEARANCE; }
}

export function saveAppearance(prefs, storage) {
  const clean = normalizeAppearance(prefs);
  try {
    storage ??= window.localStorage;
    storage.setItem(key, JSON.stringify(clean));
  } catch { return false; }
  // Best-effort compatibility with a rolled-back client. Never write a preview.
  try {
    storage.setItem('ldxp-theme', clean.mode);
    storage.setItem('ldxp-accent', clean.accent);
    storage.setItem('ldxp-watch-rail-collapsed', clean.rail === 'compact' ? '1' : '0');
  } catch { /* The versioned preferences are already durable. */ }
  return true;
}

export function applyAppearance(prefs, dark, root = document.documentElement) {
  const {mode, ...fields} = prefs;
  fields.theme = resolveMode(mode, dark);
  for (const [name, value] of Object.entries(fields)) {
    if (root.dataset[name] !== value) root.dataset[name] = value;
  }
  const color = ACCENTS.find(([id]) => id === prefs.accent)[2];
  root.style.setProperty('--ui-accent', color);
  root.style.setProperty('--ui-accent-soft', `${color}22`);
}

// Imperative motion (WAAPI, pointer lenses and smooth scrolling) is not governed by CSS media queries.
export function motionAllowed(channel) {
  const flags = document.documentElement.dataset;
  return flags.motion !== 'off' && (!channel || flags[`${channel}Motion`] !== 'off')
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
