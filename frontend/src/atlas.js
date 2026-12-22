/**
 * Atlas Design System — 统一入口（一键引入）
 *
 * 用法（任意页面）：
 *   import {
 *     AtlasProvider, AtlasButton, AtlasCard, SignalDot, Kicker,
 *     FlowSteps, Waveform, AtlasObs, PanelKicker, TideIcon, TIDE_ICONS
 *   } from './atlas.js';
 *
 * 样式只需在应用入口（main.jsx）引入一次：
 *   import './atlas.css';
 *
 * 之后新增组件，只需在这里 re-export，使用方无需改 import 路径。
 */
export {
  AtlasProvider,
  AtlasButton,
  AtlasCard,
  SignalDot,
  Kicker,
  FlowSteps,
  Waveform,
  AtlasStat,
  AtlasObs,
  PanelKicker,
  Contours,
  EchoDot,
  Filament,
  ScanLine,
  IdxBadge,
  Sparkline,
  AtlasStrip,
  ProgressRing,
  HelpTip,
} from './atlas-ui.jsx';

export {AtlasIcon, ATLAS_ICONS, TideIcon, TIDE_ICONS, BeaconIcon, BEACON_PATH} from './atlas-icons.jsx';

// 通用组件 · 2026-12-20，兼容原有 Atlas/Tide 接口。
export {AtlasCheckbox, AtlasSelect} from './AtlasChoice.jsx';
export {AtlasCharge, AtlasMore, AtlasSwitch, AtlasToolbar} from './AtlasActions.jsx';
export {AtlasConfirm, AtlasLead, AtlasPassword, AtlasPath, AtlasSuggest} from './AtlasDetails.jsx';
export {AtlasPagination, AtlasRatioRail, AtlasSegments} from './AtlasCatalogControls.jsx';
export {AtlasSignalLens} from './AtlasSignalLens.jsx';
export {AtlasEchoProbe} from './AtlasEchoProbe.jsx';
export {AtlasMastTitle, AtlasTitleSignal} from './AtlasMastTitle.jsx';
export * as AtlasGlyphs from './AtlasGlyphs.jsx';

// 2026-12-21 · 同一入口，页面保留按需直接引用。
export {AtlasBlank} from './AtlasBlank.jsx';
export {AtlasSurface, SURFACE_KINDS} from './AtlasSurface.jsx';
export {default as AtlasMicroTrend} from './AtlasMicroTrend.jsx';
export {TidemarkLogo} from './TidemarkLogo.jsx';
export {default as TidemarkKeel} from './TidemarkKeel.jsx';
