import {useLayoutEffect, useState, useSyncExternalStore} from 'react';
import {applyAppearance, matchesAppearance, normalizeAppearance, pushPreview, readAppearance, resolveMode, saveAppearance} from './appearance.js';
import {syncAppearance} from './themeSwitch.js';

function mediaQuery(query) {
  const media = typeof window !== 'undefined' && window.matchMedia(query);
  const subscribe = update => {
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  };
  return () => useSyncExternalStore(subscribe, () => media.matches, () => false);
}
const useSystemDark = mediaQuery('(prefers-color-scheme: dark)');
const useSystemReduced = mediaQuery('(prefers-reduced-motion: reduce)');

// Apply local settings before workspace data (or a login form) arrives. On sign-out, discard
// any draft with the workspace. Do not let boot state overwrite a live workspace preview.
export function useBootAppearance(status) {
  const dark = useSystemDark();
  useLayoutEffect(() => {
    if (['loading', 'anonymous', 'setup', 'error'].includes(status)) applyAppearance(readAppearance(), dark);
  }, [status, dark]);
}

// Each opening is one transaction. Dismissing simply exposes the last committed snapshot.
export function useAppearance(notify) {
  const [saved, setSaved] = useState(() => readAppearance());
  const [steps, setSteps] = useState([]);
  const dark = useSystemDark();
  const reduced = useSystemReduced();
  const current = steps.at(-1) ?? saved;
  useLayoutEffect(() => syncAppearance(current, dark, reduced), [current, dark, reduced]);
  function commit(next) {
    const clean = normalizeAppearance(next);
    setSaved(clean);
    setSteps([]);
    if (!saveAppearance(clean)) notify('浏览器未允许保存，设置仅在本次使用中有效', 'error');
  }
  return {
    current, reduced, theme:resolveMode(current.mode, dark),
    editing:steps.length > 0, dirty:!matchesAppearance(current, saved), canUndo:steps.length > 1,
    open:() => setSteps([saved]), cancel:() => setSteps([]), save:() => commit(current),
    preview:patch => setSteps(stack => pushPreview(stack, patch)),
    undo:() => setSteps(stack => stack.length > 1 ? stack.slice(0,-1) : stack),
    toggleRail:() => commit({...saved, rail:saved.rail === 'wide' ? 'compact' : 'wide'}),
    setTheme:mode => commit({...saved, mode}),
  };
}
