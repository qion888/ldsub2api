import React, {useId, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {PrismBrand} from './PrismBrand.jsx';
import aduFront from './tidemark/adu-front.webp';
import aduRight from './tidemark/adu-right.webp';
import aduLeft from './tidemark/adu-left.webp';
import {AtlasConfirm} from './AtlasDetails.jsx';
import {Activity, ChevronLeft, ChevronRight, Database, History, KeyRound, LogIn, LogOut, Package,
  ReceiptText, Settings2, Store, TimerReset, Upload, UserCircle, Users} from './AtlasGlyphs.jsx';
import {SUB2API_SECTIONS} from './sub2apiNavigation.js';
import './watchRail.css';

const sectionIcons = {key: KeyRound, revive: KeyRound, timer: TimerReset, database: Database, settings: Settings2,
  login: LogIn, users: Users, vault: Database, activity: Activity};
const short = {products:'总览',monitor:'监控',history:'价格',shopPrices:'行情',orders:'订单',reclaim:'找回',sub2api:'Sub2',settings:'设置'};
const routes = [
  ['products', '商品总览', Package], ['monitor', '监控面板', Activity], ['history', '价格记录', History],
  ['shopPrices', '店铺行情', Store],
  ['orders', '订单查询', ReceiptText], ['reclaim', '401 找回 · 一键复活', KeyRound], ['sub2api', 'Sub2API', Upload],
  ['settings', '系统设置', Settings2],
];
// 2026-12-22 · 一键复活只在 Sub2API 二级菜单保留入口，一级菜单隐藏；路由与权限仍供二级入口跳转使用。
const HIDE_RECLAIM_ROUTE = true;

const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 901px)');
function observeDesktop(update) {
  desktop.addEventListener('change', update);
  return () => desktop.removeEventListener('change', update);
}

// Keyboard navigation starts warming immediately. Merely crossing an item with the mouse does not.
function useNavigationIntent(onIntent) {
  const timer = useRef(null);
  const clear = () => window.clearTimeout(timer.current);
  useLayoutEffect(() => clear, [!!onIntent]);
  return id => onIntent ? {
    onFocus: event => { if (event.target.matches(':focus-visible')) onIntent(id); },
    onPointerEnter: event => {
      clear();
      if (event.pointerType === 'mouse') timer.current = window.setTimeout(() => onIntent(id), 120);
    },
    onPointerLeave: clear,
  } : {};
}

// Follow real button positions: permissions, submenu height and narrow layouts can all change the trip.
function useRouteBeacon(active, section, permissions, compact) {
  const rail = useRef(null);
  useLayoutEffect(() => {
    const nav = rail.current;
    const button = nav.querySelector('.watch-stop[aria-current]');
    if (!button) return;
    const reset = () => {
      nav.style.removeProperty('--pilot-y');
      delete nav.dataset.hint;
    };
    const preview = stop => {
      if (!stop) return reset();
      nav.style.setProperty('--pilot-y', `${stop.offsetTop + stop.offsetHeight / 2}px`);
      if (!compact) return;
      // The active title is already visible. Don't leave a duplicate over it after a click.
      if (stop === button && !stop.matches(':focus-visible')) {
        delete nav.dataset.hint;
        return;
      }
      // The label is fixed outside the scroll clip, the pilot travels inside it.
      const box = stop.getBoundingClientRect();
      const bounds = nav.getBoundingClientRect();
      if (box.bottom <= bounds.top || box.top >= bounds.bottom) return reset();
      nav.style.setProperty('--hint-y', `${box.top + box.height / 2}px`);
      nav.dataset.hint = stop.getAttribute('aria-label');
    };
    const scout = event => preview(event.target.closest('.watch-stop'));
    const track = () => {
      if (compact) preview(nav.querySelector('.watch-stop:focus-visible') || nav.querySelector('.watch-stop:hover'));
    };
    const align = () => {
      track();
      nav.style.setProperty('--dock-x', `${button.offsetLeft + button.offsetWidth / 2}px`);
      nav.style.setProperty('--dock-y', `${button.offsetTop + button.offsetHeight / 2}px`);
    };
    reset();
    align();
    const travel = event => {
      const stops = Array.from(nav.querySelectorAll('button')).filter(b => b.offsetWidth);
      const index = stops.indexOf(event.target);
      const offset = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : 0;
      if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
      const to = offset ? stops[(index + offset + stops.length) % stops.length]
        : {Home:stops[0], End:stops.at(-1), Escape:button}[event.key];
      if (!to) return;
      event.preventDefault();
      to.focus();
    };
    nav.addEventListener('keydown', travel);
    nav.addEventListener('pointerover', scout);
    nav.addEventListener('focusin', scout);
    nav.addEventListener('pointerleave', reset);
    nav.addEventListener('focusout', reset);
    if (compact) nav.addEventListener('scroll', track);
    const observer = new ResizeObserver(align);
    observer.observe(nav);
    observer.observe(button);
    const branch = !compact && nav.querySelector('.watch-branches [aria-current]');
    const selected = branch?.offsetWidth ? branch : button;
    selected.scrollIntoView({block: 'nearest', inline: 'nearest'});
    return () => {
      observer.disconnect();
      nav.removeEventListener('keydown', travel);
      nav.removeEventListener('pointerover', scout);
      nav.removeEventListener('focusin', scout);
      nav.removeEventListener('pointerleave', reset);
      nav.removeEventListener('focusout', reset);
      nav.removeEventListener('scroll', track);
    };
  }, [active, section, permissions, compact]);
  return rail;
}

// Keep the branch in the route's keyboard order, but place its surface in the viewport.
function useSectionFlyout(rail, enabled) {
  const [open, setOpen] = useState(false);
  const dismiss = () => {
    setOpen(false);
    rail.current.querySelector('.watch-stop--branch')?.focus({preventScroll: true});
  };
  useLayoutEffect(() => {
    if (!open) return;
    if (!enabled) { setOpen(false); return; }
    const nav = rail.current;
    const trigger = nav.querySelector('.watch-stop--branch');
    const panel = nav.querySelector('.watch-branches');
    const place = () => {
      const anchor = trigger.getBoundingClientRect();
      const bounds = nav.getBoundingClientRect();
      if (anchor.bottom <= bounds.top || anchor.top >= bounds.bottom) { setOpen(false); return; }
      const top = anchor.top + (anchor.height - panel.offsetHeight) / 2;
      panel.style.top = `${Math.max(10, Math.min(top, window.innerHeight - panel.offsetHeight - 10))}px`;
    };
    const outside = event => {
      if (!trigger.contains(event.target) && !panel.contains(event.target)) setOpen(false);
    };
    const controller = new AbortController();
    const {signal} = controller;
    document.addEventListener('pointerdown', outside, {signal});
    document.addEventListener('focusin', outside, {signal});
    window.addEventListener('resize', place, {signal});
    nav.addEventListener('scroll', place, {signal});
    place();
    (panel.querySelector('[aria-current]') || panel.querySelector('button')).focus();
    return () => {
      controller.abort();
      panel.style.removeProperty('top');
    };
  }, [open, enabled, rail]);
  return {open: enabled && open, toggle: () => setOpen(!open), dismiss};
}

// Decorative bathymetry; no synthetic activity or online readings.
const soundings = Array.from({length: 16}, (_, i) =>
  `M-8 ${68 - i * 2}C56 ${70 - i * 5} 74 ${8 + i * 5} 147 ${36 + i}S225 ${55 - i * 2} 269 ${17 + i * 2}`);

export default function WatchRail({active, section, onSwitch, onSection, collapsed, onToggle, onIntent, canUseReclaim, canUseSub2Api,
  canSettings, canMigrate = false, user, role, onAuth, online, children}) {
  const restricted = {reclaim: canUseReclaim, sub2api: canUseSub2Api, settings: canSettings};
  const visible = routes.filter(([id]) => !(id in restricted) || restricted[id])
    .filter(([id]) => !(HIDE_RECLAIM_ROUTE && id === 'reclaim'));
  const wide = useSyncExternalStore(observeDesktop, () => desktop.matches, () => false);
  const compact = wide && collapsed;
  const intent = useNavigationIntent(onIntent);
  const navId = useId();
  const toggleLabel = compact ? '展开侧边栏' : '收起侧边栏';
  const rail = useRouteBeacon(active, section, visible.map(([id]) => id).join('/'), compact);
  const flyout = useSectionFlyout(rail, compact && canUseSub2Api && active === 'sub2api');
  const name = user?.display_name || user?.username || '本机用户';
  const identity = [name, role].filter(Boolean).join(' · ');
  const authLabel = user ? '退出登录' : '登录管理';
  const status = online ? '在线' : '离线';
  const connection = `本地服务 · ${status} · SQLite`;
  const guardLogout = Boolean(compact && user && onAuth);
  const [confirmLogout, setConfirmLogout] = useState(false);
  useLayoutEffect(() => { setConfirmLogout(false); }, [guardLogout, user?.id, user?.username]);
  return <aside className="watch-rail" data-collapsed={compact} aria-label="工作区菜单">
    <header className="watch-brand">
      <PrismBrand/>
      <div className="watch-brand-copy">
        <div className="watch-edition">{children}</div>
        <button type="button" className="watch-toggle tooltip-anchor" aria-label={toggleLabel}
          aria-expanded={!compact} aria-controls={navId} onClick={onToggle} data-tooltip={toggleLabel} data-tooltip-placement="right">
          <span aria-hidden="true">{compact ? <ChevronRight size={15}/> : <ChevronLeft size={15}/>}</span>
        </button>
      </div>
    </header>
    <nav className="watch-route" id={navId} aria-label="页面导航" ref={rail} onKeyDownCapture={event => {
      if (flyout.open && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        flyout.dismiss();
      }
    }}>
      <div className="watch-band" aria-hidden="true"><i/>商品工作台</div>
      <span className="watch-pilot" aria-hidden="true"/>
      <span className="watch-beacon" aria-hidden="true"/>
      {visible.map(([id, label, Icon], index) => {
        const here = active === id;
        const branch = id === 'sub2api';
        const expanded = branch && (compact ? flyout.open : here);
        return <React.Fragment key={`stop-${id}`}>
          {visible[index - 1]?.[0] === 'orders' && <div className="watch-band" aria-hidden="true"><i/>管理与工具</div>}
          <button type="button" {...intent(id)} className={`watch-stop${branch ? ' watch-stop--branch' : ''}`} aria-label={label} aria-current={here ? 'page' : undefined}
            aria-expanded={branch ? expanded : undefined} aria-controls={expanded ? `${navId}-sections` : undefined}
            onClick={() => {
              if (compact && branch) {
                flyout.toggle();
                if (here) return; // Reopening must not reset the current section.
              }
              onSwitch(id);
            }}>
            <i className="watch-spine" aria-hidden="true"/><i className="watch-plane" aria-hidden="true"/>
            <Icon size={19}/><span data-short={short[id]}>{label}</span>
            {branch ? <ChevronRight className="watch-fold" size={14}/> : <small aria-hidden="true">{String(index + 1).padStart(2, '0')}</small>}
          </button>
          {expanded && <nav id={`${navId}-sections`} className="watch-branches watch-branches--sub2api" aria-label="Sub2API 子菜单">
            {compact && <div className="watch-band" aria-hidden="true"><i/>Sub2API</div>}
            {SUB2API_SECTIONS.filter(item => !item.adminOnly || canMigrate).map(({icon, value, shortLabel}) => {
              const Symbol = sectionIcons[icon] || Database;
              return <button key={value} type="button" className="watch-branch" aria-current={section === value ? 'page' : undefined} onClick={() => {
                if (compact) flyout.dismiss();
                onSection(value);
              }}>
                <Symbol size={15}/><span>{shortLabel}</span>
              </button>;
            })}
          </nav>}
        </React.Fragment>;
      })}
    </nav>
    {!compact && <div className="watch-lookout" aria-hidden="true">
      <img className="adu-view adu-view--front" src={aduFront} width="384" height="384" alt="" decoding="async" draggable="false"/>
      <img className="adu-view adu-view--right" src={aduRight} width="384" height="384" alt="" decoding="async" draggable="false"/>
      <img className="adu-view adu-view--left" src={aduLeft} width="384" height="384" alt="" decoding="async" draggable="false"/>
    </div>}
    <footer className="watch-foot">
      <svg viewBox="0 0 252 80" className="watch-soundings" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth=".7">
        {soundings.map(d => <path key={d} d={d}/>)}
      </svg>
      <div className="watch-user">
        <div className={compact ? 'watch-identity tooltip-anchor' : 'watch-identity'} tabIndex={compact ? 0 : undefined}
          role="group" aria-label={identity} data-tooltip={compact ? identity : undefined} data-tooltip-placement="right">
          <UserCircle size={20}/><div><strong>{name}</strong><small>{role}</small></div>
        </div>
        {onAuth && <button type="button" className="tooltip-anchor" onClick={guardLogout ? () => setConfirmLogout(true) : onAuth}
          data-tooltip={authLabel} data-tooltip-placement={compact ? 'right' : 'top'} aria-label={authLabel}>
          {user ? <LogOut size={16}/> : <LogIn size={16}/>}<span>{user ? '退出' : '登录'}</span>
        </button>}
      </div>
      <div className="watch-link tooltip-anchor" data-online={online} tabIndex={compact ? 0 : undefined}
        role="status" aria-label={connection} data-tooltip={compact ? connection : '数据存储于本机 SQLite'}
        data-tooltip-placement={compact ? 'right' : 'top'}>
        <i/><span>{!compact && '本地服务 · '}{status}</span><small>SQLite</small>
      </div>
    </footer>
    {guardLogout && <AtlasConfirm compact open={confirmLogout} title="退出登录？" description={`将退出当前账号「${name}」。`}
      confirmText="退出登录" onCancel={() => setConfirmLogout(false)} onConfirm={() => { setConfirmLogout(false); onAuth(); }}/>}
  </aside>;
}
