import React from 'react';
import {AtlasProvider, Contours, EchoDot, Kicker} from './atlas-ui.jsx';
import {AtlasMastTitle} from './AtlasMastTitle.jsx';
import {AtlasCharge} from './AtlasActions.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {
  Eye, KeyRound, Layers3, ListFilter, Network, Package, ReceiptText,
  RefreshCw, Search, Settings2, ShoppingBag, Store, TideSignal,
} from './AtlasGlyphs.jsx';
import './workspaceLoad.css';

// Workspace placeholders · 2026-12-20. Only the status and retry carry live content.
function Pair() {
  return <span className="wl-pair"><i/><i/></span>;
}

function Band({icon: Icon}) {
  return <div className="wl-band"><Icon size={18}/><i/><i/></div>;
}

function Filters() {
  return <div className="wl-fields"><i/><i/><i/><i/></div>;
}

function Readings() {
  return <div className="wl-readings"><Pair/><Pair/><Pair/></div>;
}

function Ledger({count, compact = false}) {
  return <div className={compact ? 'wl-list wl-compact' : 'wl-list'}>
    {!compact && <div className="wl-columns"><i/><i/><i/><i/><i/></div>}
    {Array.from({length: count}, (_, index) => <div className="wl-row" key={index}>
      <div className="wl-item"><i/><Pair/></div>
      {!compact && <><i/><i/><i/></>}
      <i/>
    </div>)}
  </div>;
}

// Products owns its masthead. The other pages already have a WorkspaceHeading in main.
function CatalogMast({children}) {
  return <header className="wl-mast">
    <div className="wl-identity">
      <Kicker>PRODUCT / OVERVIEW</Kicker>
      <AtlasMastTitle title="商品总览" icon="I13" index="01" total="03" className="wl-heading"/>
      {children}
      {children && <div className="wl-tools" aria-hidden="true"><i/><i/><i/></div>}
    </div>
    {children && <>
      <div className="wl-orbit" aria-hidden="true"><Package size={48}/></div>
      <div className="wl-metrics" aria-hidden="true">
        <Readings/><div className="wl-ratio"><i/><i/><i/></div>
      </div>
    </>}
  </header>;
}

function Products() {
  return <div className="wl-catalog">
    <div className="wl-panel wl-sources"><Band icon={Store}/><Ledger compact count={4}/>
      <Band icon={Layers3}/><Ledger compact count={2}/></div>
    <div className="wl-panel wl-board"><Band icon={TideSignal}/><Filters/><Ledger count={6}/></div>
    <div className="wl-panel wl-preview"><Band icon={Eye}/>
      <div className="wl-stage"><Contours/><Package size={42}/><Pair/></div>
      <Band icon={ShoppingBag}/><Ledger compact count={2}/>
    </div>
  </div>;
}

function Monitor() {
  return <>
    <div className="wl-panel wl-compose"><Band icon={TideSignal}/><Filters/></div>
    <div className="wl-panel"><Band icon={Store}/><Ledger count={3}/></div>
    <div className="wl-inventory">
      <div className="wl-panel"><Band icon={Package}/><Filters/><Ledger count={4}/></div>
      <div className="wl-panel"><Band icon={ShoppingBag}/><Ledger compact count={3}/></div>
    </div>
  </>;
}

function History() {
  return <>
    <div className="wl-panel">
      <div className="wl-quote"><div className="wl-item"><i/><Pair/></div><Readings/></div>
      <Filters/>
      {/* Reserve the plot and axes, never draw an invented price series. */}
      <div className="wl-plot"><i/><i/><i/><i/><i/></div>
    </div>
    <div className="wl-panel"><Band icon={ListFilter}/><Ledger count={3}/></div>
  </>;
}

function Orders() {
  return <>
    <div className="wl-panel wl-dock">
      <div><Band icon={Search}/><div className="wl-query"><i/><i/></div></div>
      <div className="wl-probe"><TideSignal size={32}/><Pair/></div>
    </div>
    <div className="wl-panel"><Band icon={ListFilter}/>
      <div className="wl-stage wl-slip"><Contours/><ReceiptText size={50}/><Pair/></div>
    </div>
  </>;
}

function Intake() {
  return <div className="wl-intake">
    <Band icon={KeyRound}/>
    <div className="wl-editor"><i/><i/><i/></div>
    <div className="wl-query"><i/><i/></div>
  </div>;
}

function Reclaim() {
  return <div className="wl-panel wl-ticket">
    <Intake/>
    <div className="wl-output"><Band icon={ReceiptText}/>
      <div className="wl-stage"><Contours/><ReceiptText size={36}/><Pair/></div>
    </div>
  </div>;
}

function Sub2Api() {
  return <>
    <Band icon={Network}/>
    <div className="wl-panel wl-dispatch">
      <Intake/>
      <div className="wl-output"><Band icon={Layers3}/>
        <div className="wl-route"><Pair/><Pair/><Pair/><Pair/></div>
      </div>
    </div>
    <div className="wl-panel"><Band icon={Settings2}/><Filters/></div>
  </>;
}

function Settings() {
  return <>
    <div className="wl-tabs"><i/><i/><i/><i/><Search size={17}/></div>
    <div className="wl-panel">
      {[0, 1, 2].map(index => <div className="wl-group" key={index}>
        <Pair/><div><Pair/><div className="wl-query"><i/><i/></div></div>
      </div>)}
    </div>
  </>;
}

const scenes = {
  products: ['商品总览', Products], monitor: ['店铺与商品监控', Monitor], history: ['价格记录', History],
  shopPrices: ['店铺行情', History],
  orders: ['订单查询', Orders], reclaim: ['卡密 401 找回', Reclaim], sub2api: ['Sub2API', Sub2Api],
  settings: ['系统设置', Settings],
};

export function WorkspaceLoad({view, feature, state, onRetry}) {
  const [title, Scene] = scenes[view] ?? scenes.monitor;
  const name = feature || title;
  const failed = state?.status === 'error';
  const status = !failed && <div className="wl-status" role="status" aria-atomic="true">
    <EchoDot tone="warn" active/><span>正在加载{name}</span><i aria-hidden="true"/>
  </div>;
  return <AtlasProvider className="workspace-load" data-view={view} data-state={failed ? 'error' : 'loading'}>
    {view === 'products' ? <CatalogMast>{status}</CatalogMast> : status}
    {failed ? <section className="wl-panel wl-error">
      <AtlasBlank kind="error" size={104}/>
      <div role="alert"><strong>{name}加载失败</strong>
        <p>{(typeof state.error === 'string' && state.error.trim()) || '请稍后重试。'}</p>
      </div>
      {onRetry && <AtlasCharge onClick={onRetry}><RefreshCw size={16}/>重新加载</AtlasCharge>}
    </section> : <div className="wl-body" aria-hidden="true"><Scene/></div>}
  </AtlasProvider>;
}

// A waiting chart is only a grid. Never draw plausible but invented prices or cover the rest of the page.
export function SurfaceLoad({view, feature, state, onRetry}) {
  const failed = state?.status === 'error';
  return <div className="wl-surface" data-surface={view} role={failed ? 'alert' : 'status'}>
    {failed && <AtlasBlank kind="error" size={view === 'theme' ? 104 : 144}/>}
    <span>{failed ? `${feature}加载失败` : `正在加载${feature}…`}</span>
    {failed ? <AtlasCharge onClick={onRetry}><RefreshCw size={16}/>重新加载</AtlasCharge>
      : <div aria-hidden="true" className="wl-place"><i/><i/><i/></div>}
  </div>;
}

// Define once at module scope in main. Only the import is shared; no page props or effects
// are touched until React mounts the view behind the caller's permission and data gates.
export function lazyWorkspace(view, label, loader, Status = WorkspaceLoad) {
  let flight;
  let Loaded;
  class ImportFailure extends Error {}

  function preload() {
    if (!flight) {
      flight = Promise.resolve().then(loader).then(module => {
        if (!module?.default) throw new ImportFailure();
        Loaded = module.default;
        return module;
      }).catch(() => {
        flight = undefined;
        return null; // Safe even for an unawaited navigation hint.
      });
    }
    return flight;
  }

  function pageType() {
    // A warmed page needs no fallback. React.lazy retains a rejection, so each explicit
    // retry gets a fresh lazy type, never a new type on ordinary parent renders.
    return Loaded || React.lazy(async () => {
      const module = await preload();
      if (!module) throw new ImportFailure(`${label}加载失败`);
      return module;
    });
  }

  class View extends React.Component {
    static displayName = `Workspace(${view})`;
    state = {Page: pageType(), failed: false};

    static getDerivedStateFromError(error) {
      if (!(error instanceof ImportFailure)) throw error;
      return {failed: true};
    }

    retry = () => this.setState({Page: pageType(), failed: false});

    render() {
      const {Page, failed} = this.state;
      const heading = this.props.renderHeading;
      if (failed) return <>{heading?.({tone:'warn', status:'加载失败'})}<Status view={view} feature={label} onRetry={this.retry}
        state={{status: 'error', error: '未能载入页面模块。请重试；若仍失败，请刷新页面。'}}/></>;
      return <React.Suspense fallback={<>{heading?.()}<Status view={view} feature={label}/></>}>
        <Page {...this.props}/>
      </React.Suspense>;
    }
  }

  return {View, preload};
}
