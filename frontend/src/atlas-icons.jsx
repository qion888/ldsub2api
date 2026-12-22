import {motionAllowed} from './appearance.js';
/**
 * Atlas Design System — Outline icons (按需引入).
 *
 * 从 brand-studio/atlas/src/outlines.js 提取的 12 枚精致线性图标（24×24 master）。
 * 通用操作图标继续使用 lucide-react；这里放 Atlas 原创的线性业务图标。
 *
 * 用法：
 *   import { AtlasIcon, ATLAS_ICONS } from './atlas-icons.jsx';
 *   <AtlasIcon name="信号塔" size={24} redraw />
 *   // 兼容旧名 TideIcon / TIDE_ICONS
 */
import React, {useRef, useEffect} from 'react';

// [中文名, 英文名, path] —— 取自 Atlas outlines.js 24×24 master
const SHAPES = [
  ['信号塔', 'Relay', 'M12 8L6 22M12 8L18 22M8 17H16M5 3Q0 8 5 13M19 3Q24 8 19 13 M14 8a2 2 0 1 0 -4 0a2 2 0 1 0 4 0Z'],
  ['双重认证', 'Two-factor', 'M3 3h12v18h-12Z M7 6H11M8 18H10M12 12L16 16L22 8'],
  ['密钥环', 'Keyring', 'M13 9a5 5 0 1 0 -10 0a5 5 0 1 0 10 0Z M11 13L20 22M16 18L20 14M18 20L22 16 M8 8a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z'],
  ['服务器', 'Server', 'M3 3h18v7h-18Z M3 14h18v7h-18Z M6 6H7M6 17H7M13 6H18M13 17H18'],
  ['云端', 'Cloud', 'M6 19A5 5 0 0 1 5 9A7 7 0 0 1 19 10Q25 16 19 19Z'],
  ['雷电', 'Lightning', 'M14 2L5 13H12L10 22L19 10H13Z'],
  ['速度', 'Speed', 'M4 5H20M4 12H16M4 19H12'],
  ['波形', 'Waveform', 'M3 12L6 7L9 17L12 4L15 20L18 9L21 14'],
  ['罗盘', 'Compass', 'M12 2A10 10 0 1 1 12 22A10 10 0 1 1 12 2Z M16 8L13 13L8 16L11 11Z'],
  ['灯塔', 'Beacon', 'M7 21L9 8H15L17 21M7 8H17V5L12 2L7 5ZM9 15L15 12'],
  ['指纹', 'Fingerprint', 'M3 10Q3 2 12 2Q21 2 21 10V15M6 16V11A6 6 0 1 1 18 11V19M9 20V11A3 3 0 1 1 15 11V17L14 22M12 12V17'],
  ['无线网络', 'Wifi', 'M2 8Q12 -1 22 8M5 12Q12 5 19 12M8 16Q12 12 16 16 M13 20a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z'],
];

export const ATLAS_ICONS = SHAPES.map(([name, en, path], i) => ({
  id: `I${String(i + 1).padStart(2, '0')}`,
  name, en, path,
}));

// 兼容旧名
export const TIDE_ICONS = ATLAS_ICONS;

/** Atlas 线性图标：name 可用中文名 / 英文名 / ID。redraw 开启点击重绘轮廓动效。 */
export function AtlasIcon({name = '信号塔', size = 24, redraw = false, autoRedraw = false, stroke = 1.85, className = '', style, title}) {
  const pathRef = useRef(null);
  const found = ATLAS_ICONS.find(icon => icon.name === name || icon.en === name || icon.id === name) || ATLAS_ICONS[0];

  const draw = () => {
    const path = pathRef.current;
    if (!path?.getTotalLength || !path.animate || !motionAllowed('icon')) return;
    // 整条路径描线：从隐藏到完整画出，再淡出，循环由调用方控制
    const len = path.getTotalLength();
    path.animate(
      [
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: len, opacity: 0.25},
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: 0, opacity: 1, offset: 0.55},
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: 0, opacity: 1, offset: 0.8},
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: -len, opacity: 0.25},
      ],
      {duration: 2400, easing: 'ease-in-out'}
    );
  };

  const handleClick = () => { if (redraw || autoRedraw) draw(); };

  useEffect(() => {
    if (!autoRedraw) return undefined;
    draw();
    const timer = window.setInterval(draw, 2400);
    return () => window.clearInterval(timer);
  }, [autoRedraw, name]);

  return (
    <svg
      viewBox="0 0 24 24"
      width={size} height={size}
      fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinejoin="round" strokeLinecap="round"
      className={`atlas-icon ${redraw ? 'redraw' : ''} ${autoRedraw ? 'auto-redraw' : ''} ${className}`.trim()}
      style={style}
      onClick={handleClick}
      role="img" aria-label={title || found.name}
    >
      <path ref={pathRef} d={found.path}/>
    </svg>
  );
}

// 兼容旧名 TideIcon
export const TideIcon = AtlasIcon;

/**
 * 灯塔 / 信标（旧版潮汐信号图标，32×32）：带两侧信号线的塔形图标。
 * 用于标题等需要强调的位置，支持自动描线播放。
 */
export const BEACON_PATH = 'M4 26H28M10 26L13 14H19L22 26M11 13V9L16 6L21 9V13M6 8L3 6M6 12L2 13M26 8L29 6M26 12L30 13';
export function BeaconIcon({size = 40, stroke = 2, autoRedraw = false, className = '', style}) {
  const pathRef = useRef(null);
  const draw = () => {
    const path = pathRef.current;
    if (!path?.getTotalLength || !path.animate || !motionAllowed('icon')) return;
    const len = path.getTotalLength();
    path.animate(
      [
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: len, opacity: 0.85},
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: 0, opacity: 1, offset: 0.5},
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: 0, opacity: 1, offset: 0.82},
        {strokeDasharray: `${len} ${len}`, strokeDashoffset: -len, opacity: 0.85},
      ],
      {duration: 2400, easing: 'ease-in-out'}
    );
  };
  useEffect(() => {
    if (!autoRedraw) return undefined;
    draw();
    const timer = window.setInterval(draw, 2400);
    return () => window.clearInterval(timer);
  }, [autoRedraw]);
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round"
      className={`atlas-icon beacon-icon ${autoRedraw ? 'auto-redraw' : ''} ${className}`.trim()} style={style}
      onClick={draw} role="img" aria-label="灯塔 / 信标">
      <path ref={pathRef} d={BEACON_PATH}/>
    </svg>
  );
}
