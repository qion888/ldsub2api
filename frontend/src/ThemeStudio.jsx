import React, {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {Activity, Grid2X2, Palette, Play, RefreshCw, RotateCcw, X} from './AtlasGlyphs.jsx';
import {AtlasCharge} from './AtlasActions.jsx';
import {lazyWorkspace, SurfaceLoad} from './WorkspaceLoad.jsx';
import {AtlasLead} from './AtlasDetails.jsx';
import CatalogOrbit from './CatalogOrbit.jsx';
import ContourSignal from './ContourSignal.jsx';
import {DEFAULT_APPEARANCE} from './appearance.js';
import {playWorkspaceMotion} from './useWorkspaceMotion.js';
import './themeStudio.css';

const TABS = [['color','外观',Palette], ['type','排版'], ['layout','布局',Grid2X2], ['motion','动效',Activity]];
function MiniLayout({value}) {
  return <div className="ap-mini" data-nav={value.rail}>
    <div><i/><i/><i/></div><div><b/><i/><i/><i/></div>
  </div>;
}

function Proof({value, reduced, take, play, tab}) {
  const scene = useRef(null);
  const canPlay = !reduced && value.motion === 'on' && value.transition !== 'off';
  useEffect(() => {
    // Read applied root tokens after the parent's layout effect. Don't wait a frame to swap the sample.
    if (take && canPlay) return playWorkspaceMotion(scene.current);
  }, [take, canPlay]);
  return <div className="ap-proof">
    <div className="ap-scene" ref={scene}>
      <div className="ap-scene-copy">
        <small><i/>实时预览</small>
        <strong>{take % 2 ? '监控面板' : '商品总览'}</strong>
        <div><b>{take % 2 ? '监控店铺' : '价格雷达'}</b><span>{take % 2 ? '在线状态' : '当前报价'}</span></div>
      </div>
      <div className="ap-scene-art" aria-hidden="true">{tab === 'layout' ? <MiniLayout value={value}/> : value.decoration === 'orbit' ? <CatalogOrbit/> : value.decoration === 'contour' ? <ContourSignal/> : null}</div>
    </div>
    {canPlay && <button type="button" className="ap-replay" onClick={play} aria-label="预演页面转场"><Play size={13}/>预演</button>}
  </div>;
}

const {View: ThemeSheets} = lazyWorkspace('theme', '主题选项', () => import('./ThemeSheets.jsx'), SurfaceLoad);

export default function ThemeStudio({appearance}) {
  const {current:value, dirty, preview, cancel, save, reduced, theme, undo, canUndo} = appearance;
  const [tab, setTab] = useState('color');
  const [take, setTake] = useState(0);
  const box = useRef(null);
  const scroller = useRef(null);
  const uid = useId();
  const play = () => setTake(n => n + 1);
  const set = key => next => preview({[key]:next});
  useLayoutEffect(() => {
    const drawer = box.current;
    const opener = document.activeElement;
    drawer.showModal();
    drawer.querySelector('h2').focus({preventScroll:true});
    return () => {
      drawer.close();
      if (opener?.isConnected) opener.focus({preventScroll:true});
    };
  }, []);
  useLayoutEffect(() => { scroller.current.scrollTop = 0; }, [tab]);
  function move(event) {
    const current = TABS.findIndex(([id]) => tab === id);
    const next = {ArrowRight:(current+1)%TABS.length, ArrowLeft:(current+TABS.length-1)%TABS.length, Home:0, End:TABS.length-1}[event.key];
    if (next == null) return;
    event.preventDefault();
    event.currentTarget.children[next].focus({preventScroll:true});
    setTab(TABS[next][0]);
  }
  return <dialog ref={box} className="ap-studio" aria-labelledby={`${uid}-title`}
    onCancel={event => {event.preventDefault(); cancel();}}
    onClick={event => {if (event.target === box.current) cancel();}}>
    <div className="ap-shell">
      <header className="ap-top"><AtlasLead/><Palette size={21}/><h2 id={`${uid}-title`} tabIndex={-1}>主题设置</h2>
        <span className="ap-local" aria-live="polite" data-dirty={dirty}>{dirty ? '尚未保存' : '本机外观'}</span>
        <button type="button" className="ap-undo" onClick={undo} disabled={!canUndo} aria-label="撤销上一步" title="撤销上一步"><RotateCcw size={16}/>撤销</button>
        <button type="button" className="ap-close" onClick={cancel} aria-label="关闭主题设置"><X size={19}/></button>
      </header>
      <Proof {...{value,reduced,take,play,tab}}/>
      <div className="ap-tabs" role="tablist" aria-label="主题分区" onKeyDown={move}>
        {TABS.map(([id,label,Icon]) => <button type="button" key={id} id={`${uid}-${id}`} role="tab" aria-selected={id===tab}
          tabIndex={id === tab ? 0 : -1} aria-controls={`${uid}-panel`} onClick={() => setTab(id)}>
          {Icon ? <Icon size={16}/> : <b aria-hidden="true">Aa</b>}{label}</button>)}
      </div>
      <div className="ap-scroll" role="tabpanel" aria-labelledby={`${uid}-${tab}`} id={`${uid}-panel`} ref={scroller}>
        <div key={tab} className="ap-body" data-page={tab}><ThemeSheets {...{tab, value, set, preview, reduced, theme, play}}/></div>
      </div>
      <footer className="ap-foot">
        <button type="button" className="ap-reset" onClick={() => preview(DEFAULT_APPEARANCE)}><RefreshCw size={15}/>恢复默认</button>
        <button type="button" className="ap-cancel" onClick={cancel}>取消</button>
        <AtlasCharge type="button" onClick={save}>完成</AtlasCharge>
      </footer>
    </div>
  </dialog>;
}
