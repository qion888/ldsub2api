import React from 'react';
import {Palette, PanelRight, RefreshCw} from './AtlasGlyphs.jsx';
import {SUB2API_SECTIONS} from './sub2apiNavigation.js';
import {AtlasCharge} from './AtlasActions.jsx';
import {AtlasPath} from './AtlasDetails.jsx';
import {AtlasMastTitle, EchoDot, Kicker} from './atlas.js';
import {compactTime} from './productCatalog.js';
import {observedTime} from './workspaceSignal.js';
import WorkspaceSignal from './WorkspaceSignal.jsx';
import './workspaceHeading.css';
import {TidemarkScene, traceHeading, releaseHeading} from './TidemarkScene.jsx';

// These are stable instrument numbers, not menu positions (the menu depends on permissions).
const instruments = {
  monitor: {index:'02', icon:'I14', caption:'Shop & Product Monitor'},
  history: {index:'03', icon:'I15', caption:'Product Price Trends'},
  shopPrices: {index:'04', icon:'I22', caption:'Shop Price Insights'},
  orders: {index:'05', icon:'I16', caption:'Order Lookup'},
  reclaim: {index:'06', icon:'I17', caption:'401 Account Recovery'},
  dispatch: {index:'07', icon:'I18', caption:'JSON Dispatch'},
  settings: {index:'08', icon:'I19', caption:'Account & Appearance'},
};
const branchMarks = {automation:'I20', accounts:'I21', config:'I22', migration:'I22', vault:'I23', activity:'I24'};

export default function WorkspaceHeading({view, section, meta, theme, refresh, refreshing, refreshLabel, locked,
  home, subHome, playable, overview, overviewOpen, ready, decoration, signal, children}) {
  const sub = view === 'sub2api' && SUB2API_SECTIONS.find(s => s.value === section);
  const name = sub ? sub.shortLabel : view === 'monitor' ? '监控面板' : meta.title;
  const embeddedTitle = sub && ['login','login-batch'].includes(section);
  const plate = sub?.value === 'cards' ? 'dispatch' : view;
  const station = instruments[plate];
  const illustrated = station && decoration !== 'quiet';
  const when = observedTime(signal?.stamp);
  const action = signal?.action;
  const path = <AtlasPath items={[
    view !== 'products' && {label:'商品总览',onClick:home},
    sub && section !== 'cards' && {label:'Sub2API',onClick:subHome},
    {label:sub && section === 'cards' ? 'Sub2API' : name},
  ]}/>;
  const lead = <div className="wh-lead" key={sub?.value || view}>
    {embeddedTitle ? path : <Kicker>{path}</Kicker>}
    {!embeddedTitle && <AtlasMastTitle className="wh-name" title={name} playable={playable} help={meta.description}
      icon={station?.icon || branchMarks[section]} index={station?.index || String(SUB2API_SECTIONS.indexOf(sub) + 1).padStart(2,'0')}
      total={station ? '08' : String(SUB2API_SECTIONS.length).padStart(2,'0')}/>}
    {station && <div className="wh-status" data-tone={signal?.tone || 'neutral'}>
      <EchoDot active={signal?.tone === 'good'}/><span>{signal?.status || '正在读取'}</span>
      {when != null && <time dateTime={new Date(when).toISOString()}>{compactTime(new Date(when))}</time>}
    </div>}
  </div>;
  const tools = <div className="wh-tools">
    {action && <AtlasCharge className="wh-refresh" onClick={action.onClick} aria-haspopup={action.popup} disabled={action.disabled}>
      {action.icon && <action.icon size={16}/>}{action.label}
    </AtlasCharge>}
    {refresh && <AtlasCharge className="wh-refresh" type="button" onClick={refresh} disabled={locked}>
      <RefreshCw size={16} className={refreshing ? 'spin' : ''}/>{refreshLabel}
    </AtlasCharge>}
    {overview && <button className="wh-overview" type="button" onClick={overview} aria-expanded={overviewOpen} aria-controls="product-overview-drawer" disabled={!ready}>
      <PanelRight size={16}/>快捷总览
    </button>}
    <button type="button" aria-label="主题设置" className="tooltip-anchor" data-tooltip="主题设置" onClick={theme}><Palette size={16}/></button>
  </div>;
  if (!station) return <header data-embedded={!!embeddedTitle} className="wh-heading">{lead}{tools}</header>;
  return <header className="wh-heading wh-station" data-station={plate} data-art={!!illustrated}
    onPointerMove={illustrated ? traceHeading : undefined} onPointerLeave={releaseHeading}>
    <div className="wh-deck">
      <div className="wh-identity">{lead}{tools}</div>
      {illustrated && <TidemarkScene name={plate} decoration={decoration} offline={signal?.offline}
        caption={`TIDEMARK · ${station.caption}`}>{signal?.instrument}</TidemarkScene>}
      <div className="wh-meter">{children || signal?.meter || <WorkspaceSignal signal={signal}/>}</div>
    </div>
  </header>;
}
