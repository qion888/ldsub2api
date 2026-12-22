/**
 * Atlas Design System — local UI components (按需引入).
 *
 * 从 brand-studio/atlas 组件库提取的设计语言，封装成可复用组件。
 * 使用方式：
 *   import { AtlasProvider, AtlasButton, AtlasCard, SignalDot, Kicker, FlowSteps, Waveform, AtlasStat } from './atlas-ui.jsx';
 *   import './atlas-ui.css';   // 只需在入口 import 一次
 *
 * 所有样式在 atlas-ui.css 的 .atlas 命名空间下，不污染全局。
 */
import React from 'react';
import {createPortal} from 'react-dom';
import {motionAllowed} from './appearance.js';

/** 包裹容器：提供 Atlas 设计 token 命名空间。 */
export function AtlasProvider({children, className = '', ...rest}) {
  return <div className={`atlas ${className}`.trim()} {...rest}>{children}</div>;
}

/** 切角按钮：Atlas .spec 风格，带 glide 扫光动效。 */
export function AtlasButton({children, variant = 'ghost', disabled = false, ...rest}) {
  return (
    <button className={`atlas-btn ${variant}`} disabled={disabled} {...rest}>
      <span className="glide" aria-hidden="true" />
      <span className="face">{children}</span>
    </button>
  );
}

/** 卡片：切角标线 + 悬浮抬升，accent 变体标线为橙色。 */
export function AtlasCard({title, subtitle, index, accent = false, actions, children, className = '', style}) {
  return (
    <div className={`atlas-card ${accent ? 'accent' : ''} ${className}`.trim()} style={style}>
      {(title || index || actions) && (
        <div className="atlas-card-head">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <small>{subtitle}</small>}
          </div>
          {actions}
          {index && <span className="atlas-idx">{index}</span>}
        </div>
      )}
      <div className="atlas-card-body">{children}</div>
    </div>
  );
}

/** 信号状态点：绿色常驻 / 橙色脉冲。 */
export function SignalDot({active = false, className = ''}) {
  return <span className={`atlas-dot ${active ? 'orange' : ''} ${className}`.trim()} aria-hidden="true" />;
}

/** 页头角标：橙色斜纹 + 等宽字体。 */
export function Kicker({children}) {
  return <div className="atlas-kicker"><i aria-hidden="true" />{children}</div>;
}

/** 流程步骤胶囊：steps=['01 登录', ...]，中间用橙色箭头连接。 */
export function FlowSteps({steps = []}) {
  return (
    <div className="atlas-flow">
      {steps.map((step, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span aria-hidden="true">→</span>}
          <em>{step}</em>
        </React.Fragment>
      ))}
    </div>
  );
}

/** 代理波形：n 根橙色柱，交错动画。 */
export function Waveform({bars = 12}) {
  return (
    <div className="atlas-wave" aria-hidden="true">
      {Array.from({length: Math.max(1, bars)}, (_, i) => <i key={i} />)}
    </div>
  );
}

/** 统计格：label + value。 */
export function AtlasStat({label, value, tone = ''}) {
  return (
    <div className={tone}>
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

/** 观测面板行：左标签右值。 */
export function AtlasObs({label, value, tone = ''}) {
  return (
    <div className="atlas-obs">
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
    </div>
  );
}

/** 面板小标题：橙色短线 + 等宽字体。 */
export function PanelKicker({children, style}) {
  return <div className="atlas-panel-kicker" style={style}><i aria-hidden="true" />{children}</div>;
}

/** 等高线纹理：Atlas .contours，铺满容器的低对比等高线背景。 */
export function Contours({className = ''}) {
  return (
    <svg className={`atlas-contours ${className}`.trim()} viewBox="0 0 320 120" preserveAspectRatio="none" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1">
        <path d="M-10 96 Q60 62 118 92 T246 78 T340 96"/>
        <path d="M-10 82 Q58 48 116 78 T244 64 T340 82"/>
        <path d="M-10 68 Q56 34 114 64 T242 50 T340 68"/>
        <path d="M-10 54 Q54 20 112 50 T240 36 T340 54"/>
        <path d="M-10 110 Q62 76 120 106 T248 92 T340 110"/>
      </g>
    </svg>
  );
}

/** 回声环状态点：Atlas echo-ring，状态点带扩散光圈。 */
export function EchoDot({tone = 'right', active = false, className = ''}) {
  return (
    <span className={`atlas-echo-dot ${tone} ${active ? 'active' : ''} ${className}`.trim()} aria-hidden="true">
      <i className="atlas-echo-ring" />
      <i className="atlas-echo-core" />
    </span>
  );
}

/** 灯丝跟随光晕：Atlas .filament，鼠标移动时边框光点跟随。 */
export function Filament({children, className = '', frame = true, ...rest}) {
  const ref = React.useRef(null);
  const onMove = (event) => {
    const el = ref.current;
    if (!el || !motionAllowed('pointer')) return;
    const box = el.getBoundingClientRect();
    el.style.setProperty('--edge-x', `${event.clientX - box.left}px`);
    el.style.setProperty('--edge-y', `${event.clientY - box.top}px`);
    el.dataset.lit = 'true';
  };
  const onLeave = () => {
    const el = ref.current;
    if (el) delete el.dataset.lit;
  };
  const surface = (
    <div ref={ref} className={`atlas-filament ${className}`.trim()} onMouseMove={onMove} onMouseLeave={onLeave}>
      <span className="atlas-filament-edge" aria-hidden="true" />
      <span className="atlas-filament-glow" aria-hidden="true" />
      {children}
    </div>
  );
  if (!frame) return surface;
  // 角标放外层 frame，用轻微负偏移骑在卡片边缘、略微外突（卡片已无上浮，不会错位）
  return (
    <div className="atlas-frame" {...rest}>
      {surface}
      <span className="atlas-frame-corner tr" aria-hidden="true" />
      <span className="atlas-frame-corner bl" aria-hidden="true" />
    </div>
  );
}

/** 扫描线覆盖层：Atlas .atlas-scan，缓慢扫过容器。 */
export function ScanLine({className = ''}) {
  return <span className={`atlas-scanline ${className}`.trim()} aria-hidden="true" />;
}

/** 编号徽章：Atlas 等宽角标，如 "01 / 04"。 */
export function IdxBadge({index, total, tone = ''}) {
  return <span className={`atlas-idx-badge ${tone}`.trim()}>{index}{total ? ` / ${total}` : ''}</span>;
}

/** 迷你折线：Atlas 波形数据的静态版，用 SVG path 画趋势。 */
export function Sparkline({points = [12, 18, 9, 22, 14, 26, 17, 30], tone = ''}) {
  const max = Math.max(...points, 1);
  const step = 100 / Math.max(points.length - 1, 1);
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)} ${(34 - (p / max) * 30).toFixed(1)}`).join(' ');
  return (
    <svg className={`atlas-sparkline ${tone}`.trim()} viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 环形仪表：Atlas C060 风格，conic-gradient 圆环 + 中心读数 + 刻度环 + 流光。
 * value 为 0~100 的百分比。2026-12-21：显式 null 表示尚无读数，保留表盘，不绘制游标或伪造 0%。
 */
export function ProgressRing({value = 0, size = 132, label = '完成', caption, tone = '', className = '', emptyContent = '—'}) {
  const empty = value === null;
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className={`atlas-ring ${tone} ${className}`.trim()} data-empty={empty || undefined} style={{'--p': `${pct}%`, width: size, height: size}}>
      <div className="atlas-ring-ticks" aria-hidden="true" />
      <div className="atlas-ring-track" aria-hidden="true">
        {!empty && <>
          <div className="atlas-ring-fill" />
          <div className="atlas-ring-head-wrap" style={{transform:`rotate(${pct / 100}turn)`}}><div className="atlas-ring-head" /></div>
        </>}
      </div>
      <div className="atlas-ring-center">
        {empty ? emptyContent : <strong>{pct}<small>%</small></strong>}
        {label && <span>{label}</span>}
      </div>
      {caption && <div className="atlas-ring-caption">{caption}</div>}
    </div>
  );
}

/**
 * 顶部服务状态栏：Atlas 风格，切角状态块 + 等宽大数字 + 等高线纹理 + 回声环。
 * items = [{label, value, tone}]，state = {label, detail, connected}
 */
export function AtlasStrip({state, items = [], action, className = ''}) {
  return (
    <div className={`atlas-strip ${className}`.trim()}>
      <Contours className="atlas-strip-contours" />
      <div className="atlas-strip-state">
        <EchoDot tone={state?.connected ? 'right' : 'warn'} active={state?.connected} />
        <span className="atlas-strip-state-text">
          <strong>{state?.label || 'Sub2API'}</strong>
          <small>{state?.detail || ''}</small>
        </span>
      </div>
      <div className="atlas-strip-metrics">
        {items.map((item, i) => (
          <div className="atlas-strip-metric" key={i}>
            <small>{item.label}</small>
            <strong className={item.tone || ''}>{item.value}</strong>
          </div>
        ))}
      </div>
      {action && <div className="atlas-strip-action">{action}</div>}
    </div>
  );
}

/**
 * 帮助提示：Atlas C056 工具提示。
 * 用 React Portal 渲染到 document.body，fixed 定位，彻底避开父级层叠上下文遮挡。
 * 支持 hover / focus / 点击保持（C056 的 .on 语义）。
 */
export function HelpTip({text, className = ''}) {
  const ref = React.useRef(null);
  const [visible, setVisible] = React.useState(false);
  const [pos, setPos] = React.useState({left: 0, top: 0, arrow: 0});
  const [pinned, setPinned] = React.useState(false);

  const place = () => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({left: r.left + r.width / 2, top: r.bottom, arrow: r.width / 2});
  };
  React.useLayoutEffect(() => { if (visible) place(); }, [visible]);

  const show = () => { place(); setVisible(true); };
  const hide = () => { if (!pinned) setVisible(false); };

  return <>
    <span ref={ref} className={`help-tip atlas-tip ${className}`.trim()} tabIndex={0} role="note" aria-label={text}
      onMouseEnter={show} onMouseLeave={hide}
      onFocus={show} onBlur={() => { if (!pinned) setVisible(false); }}
      onClick={() => { setPinned(v => !v); setVisible(true); }}
      onKeyDown={e => { if (e.key === 'Escape') { setPinned(false); setVisible(false); } }}>?</span>
    {visible && typeof document !== 'undefined' && createPortal(
      <div className="atlas-tip-portal" role="tooltip" style={{left: pos.left, top: pos.top}}>
        <span className="atlas-tip-portal-arrow" style={{left: `calc(50% + ${pos.arrow - 7}px)`}} />
        {text}
      </div>,
      document.body
    )}
  </>;
}
