// Atlas / 潮汐图标 · 2026-12-20. Selected masters only, never the 5,828-item catalog.
// IDs, paths, transformations and draw timing: brand-studio/atlas/src/{glyphs,symbols}.js.
import React from 'react';
import './atlasGlyphs.css';

function glyph(id, path, transform, mark, dot) {
  function AtlasGlyph({size = 18, className = '', ...props}) {
    return <svg viewBox={dot ? '0 0 32 32' : '0 0 24 24'} width={size} height={size} fill="none"
      stroke="currentColor" strokeWidth={dot ? 1.85 : 1.65} strokeLinecap="round" strokeLinejoin="round"
      className={`atlas-glyph ${className}`} data-glyph={id} aria-hidden="true" {...props}>
      <path d={path} transform={transform} pathLength="1"/>
      {mark && <path d={mark} pathLength="1" stroke="var(--accent, var(--ui-accent))"/>}
      {dot && <circle cx={dot[0]} cy={dot[1]} r="2.2" fill="var(--signal, var(--ui-accent))" stroke="none"/>}
    </svg>;
  }
  return AtlasGlyph;
}

export const Package = glyph('G0088', 'M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22M8 4L17 9V13');
export const Store = glyph('G0016', 'M4 11V21H20V11M2 11L5 4H19L22 11Q18 14 15 11Q12 14 9 11Q6 14 2 11M9 21V16H15V21');
export const ShoppingBag = glyph('G0172', 'M4 7H20L21 21H3ZM8 10V6A4 4 0 1 1 16 6V10', 'translate(.4 .4) scale(.71)', 'M19 15V23M15 19H23');
export const Tag = glyph('G0100', 'M3 3H12L22 13L13 22L3 12ZM8 8H9');
export const Zap = glyph('G0060', 'M14 2L4 14H11L10 22L21 9H14Z');
export const CircleDollarSign = glyph('G0052', 'M3 8L17 3V8M3 8H21V20H3ZM21 12H15V16H21');
export const Layers3 = glyph('G0091', 'M2 8L12 3L22 8L12 13ZM2 12L12 17L22 12M2 16L12 21L22 16');
export const Eye = glyph('G5222', 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 0 -6 0a3 3 0 1 0 6 0Z M4.5 2.4h.01');
export const ChartNoAxesColumn = glyph('G0008', 'M3 21H21M5 17V8H9V17ZM15 17V3H19V17Z');
export const Search = glyph('G0045', 'M18 10A8 8 0 1 1 2 10A8 8 0 1 1 18 10M16 16L22 22');
export const Grid2X2 = glyph('G5146', 'M2 3h9v8h-9Z M14 3h8v5h-8Z M2 14h9v7h-9Z M14 11h8v10h-8Z M3.1 2.2h.01');
export const LayoutList = glyph('G5147', 'M3 3h18v4h-18Z M3 10h18v4h-18Z M3 17h18v4h-18Z M3.2 2.2h.01');
export const ListFilter = glyph('G0104', 'M2 3H22L19 8H5ZM6 11H18L15 16H9ZM10 19H14L12 22Z');
export const RefreshCw = glyph('G5080', 'M3 11A9 9 0 0 1 19 6L21 9M21 3V9H15M21 13A9 9 0 0 1 5 18L3 15M3 21V15H9 M2.7 2.0h.01');
export const RotateCcw = glyph('G5087', 'M3 5V11H9M3 11A9 9 0 1 1 5 18M12 7V12L16 14 M3.4 2.0h.01');
export const ArrowDownUp = glyph('G5090', 'M6 3V21L2 17M6 21L10 17M18 21V3L14 7M18 3L22 7 M3.7 2.0h.01');
export const ArrowUpRight = glyph('G0872', 'M3 12H21M14 5L21 12L14 19', 'rotate(315 12 12)');
export const ArrowUp = glyph('G0871', 'M3 12H21M14 5L21 12L14 19', 'rotate(270 12 12)');
export const ArrowDown = glyph('G0867', 'M3 12H21M14 5L21 12L14 19', 'rotate(90 12 12)');
export const Check = glyph('G5076', 'M3 13L9 19L21 5 M2.3 2.0h.01');
export const ChevronDown = glyph('G0883', 'M8 4L16 12L8 20', 'rotate(90 12 12)');
export const ChevronRight = glyph('G0881', 'M8 4L16 12L8 20', 'rotate(0 12 12)');
export const ChevronLeft = glyph('G0885', 'M8 4L16 12L8 20', 'rotate(180 12 12)');
export const PanelRight = glyph('G5151', 'M3 3h18v18h-18Z M9 3V21M5 7H7M5 11H7 M3.6 2.2h.01');
export const Palette = glyph('G5126', 'M12 2C-1 2 -2 22 12 22Q17 22 15 17Q14 14 19 14Q25 14 21 7Q18 2 12 2Z M8 10a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M13 6a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M18 8a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M4.2 2.1h.01');
export const X = glyph('G5075', 'M5 5L19 19M19 5L5 19 M2.2 2.0h.01');
export const UserCircle = glyph('G0003', 'M8 7A4 4 0 1 0 16 7A4 4 0 1 0 8 7M4 21Q4 14 12 14Q20 14 20 21Z');
export const KeyRound = glyph('G0033', 'M13 12A6 6 0 1 0 8 16L8 21H12V18H15V15H19V11ZM6 9H7');
export const History = glyph('G0020', 'M2 18L9 9L14 13L21 4M15 4H21V10');
export const ReceiptText = glyph('G0112', 'M5 2H19V22L15 19L12 22L9 19L5 22ZM8 7H16M8 11H16M8 15H12');
export const Settings2 = glyph('G0057', 'M3 6H7M11 6H21M3 12H14M18 12H21M3 18H7M11 18H21M7 4H11V8H7ZM14 10H18V14H14ZM7 16H11V20H7Z');
export const Database = glyph('G0056', 'M3 6C3 1 21 1 21 6C21 11 3 11 3 6V18C3 23 21 23 21 18V6M3 12C3 17 21 17 21 12');
export const Users = glyph('G0015', 'M4 8A3 3 0 1 0 10 8A3 3 0 1 0 4 8M14 8A3 3 0 1 0 20 8A3 3 0 1 0 14 8M2 19Q2 10 12 16Q22 10 22 19M12 16V20');
export const Upload = glyph('G5194', 'M2 17V21H22V17M12 16V3L6 9M12 3L18 9 M4.8 2.3h.01');
export const LogIn = glyph('G5084', 'M13 3H21V21H13M2 12H15L10 7M15 12L10 17 M3.1 2.0h.01');
export const LogOut = glyph('G5083', 'M12 3H4V21H12M10 12H22L17 7M22 12L17 17 M3.0 2.0h.01');
export const TimerReset = glyph('G0046', 'M20 14A8 8 0 1 1 4 14A8 8 0 1 1 20 14M12 6V2M9 2H15M18 8L21 5M12 14L16 11');
export const Activity = glyph('G0140', 'M2 13H7L10 3L14 21L17 9L19 13H22');
export const ShieldCheck = glyph('G0009', 'M12 2L21 6Q21 18 12 22Q3 18 3 6ZM8 12L11 15L16 9');
export const AlertCircle = glyph('G0093', 'M12 3L22 21H2ZM12 10V14M12 17V18');
export const BadgePercent = glyph('G0076', 'M2 6H22V10Q17 12 22 14V18H2V14Q7 12 2 10ZM14 6V9M14 12V13M14 16V18');
export const Beacon = glyph('I03', 'M4 26H28M10 26L13 14H19L22 26M11 13V9L16 6L21 9V13M6 8L3 6M6 12L2 13M26 8L29 6M26 12L30 13', undefined, undefined, [16,10.5]);
export const Satellite = glyph('I10', 'M9 21C3 13 10 4 17 5C26 6 30 19 21 25C18 27 14 27 11 25M4 17C-2 28 19 20 27 12C31 8 28 7 25 7', undefined, undefined, [28,20]);
export const TideSignal = glyph('I11', 'M2 16H6L10 8L15 26L19 13L23 18L26 14H30M7 26L4 23M24 5L27 8', undefined, undefined, [19,6]);

// Additional Atlas masters for the workspace tools.
export const BellRing = glyph('G0051', 'M4 17L6 13V10A6 6 0 0 1 18 10V13L20 17ZM10 20Q12 22 14 20M12 4V2');
export const CalendarDays = glyph('G0010', 'M3 5H21V21H3ZM3 10H21M7 2V7M17 2V7M7 14H9M13 14H15M7 17H9');
export const Clipboard = glyph('G0025', 'M8 5H5V21H19V5H16M8 3H16V7H8ZM8 12H16M8 16H13');
export const Clock3 = glyph('G0957', 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M12 12L17.00 12.00', '', 'M12 12L12.00 5.00');
export const CloudDownload = glyph('G2035', 'M7 19C0 19 1 10 6 10C7 1 20 3 19 11C24 12 22 19 18 19Z', 'translate(.2 .2) scale(.68)', 'M19 14V21M16 18L19 21L22 18M15 23H23');
export const Download = glyph('G5195', 'M12 2V14L7 9M12 14L17 9M3 14L5 21H19L21 14 M4.9 2.3h.01');
export const EyeOff = glyph('G5223', 'M3 3L21 21M3 9L2 12Q8 21 15 18M9 6Q17 3 22 12L20 15M9 10Q8 16 14 15 M4.6 2.4h.01');
export const FileUp = glyph('G2145', 'M5 21V3H14L19 8V21ZM14 3V8H19M8 12H16M8 16H13', 'translate(.2 .2) scale(.68)', 'M19 21V14M16 17L19 14L22 17M15 23H23');
export const Gauge = glyph('G0092', 'M3 18A10 10 0 1 1 21 18ZM10 18L17 9M5 13H7M8 7L9 9M13 6V8');
export const GitBranch = glyph('G0031', 'M6 20V5M6 16Q6 10 17 10V6M8 4A2 2 0 1 1 4 4A2 2 0 1 1 8 4M19 5A2 2 0 1 1 15 5A2 2 0 1 1 19 5');
export const Image = glyph('G0014', 'M3 4H21V20H3ZM3 16L9 10L14 15L17 12L21 16M16 8H17');
export const ImagePlus = glyph('G0158', 'M3 4H21V20H3ZM3 16L9 10L14 15L17 12L21 16M16 8H17', 'translate(.4 .4) scale(.71)', 'M19 15V23M15 19H23');
export const Info = glyph('G0081', 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M8 9C9 4 17 5 16 10Q15 12 12 13V14M12 18V17');
export const Link2 = glyph('G0082', 'M9 12L15 6Q20 2 21 8L10 20Q1 24 3 15L14 3M8 14Q7 19 11 15L17 9');
export const LockKeyhole = glyph('G0021', 'M4 10H20V21H4ZM7 10V7A5 5 0 0 1 17 7V10M12 14V17');
export const Maximize2 = glyph('G5081', 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15 M2.8 2.0h.01');
export const MessageSquareWarning = glyph('G0747', 'M3 4H21V17H11L5 21V17H3ZM7 9H17M7 13H12', 'translate(.4 .4) scale(.71)', 'M19 15V19M19 22V22.2');
export const MessagesSquare = glyph('G0027', 'M3 4H21V17H11L5 21V17H3ZM7 9H17M7 13H12');
export const Minus = glyph('G5074', 'M4 12H20 M2.1 2.0h.01');
export const Moon = glyph('G0024', 'M21 15A10 10 0 1 1 10 2Q6 17 21 15Z');
export const Network = glyph('G0090', 'M2 9Q12 -1 22 9M5 13Q12 6 19 13M8 17Q12 13 16 17M12 20H12.1');
export const PackageCheck = glyph('G0376', 'M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22M8 4L17 9V13', 'translate(.4 .4) scale(.71)', 'M15 19L18 22L23 16');
export const Pause = glyph('G5245', 'M4 5H21M4 11H21M4 17H14M17 15V21M20 15V21 M3.7 2.5h.01');
export const Play = glyph('G0098', 'M6 3L21 12L6 21Z');
export const Plus = glyph('G5073', 'M12 4V20M4 12H20 M2.0 2.0h.01');
export const Save = glyph('G5201', 'M3 3H17L21 7V21H3ZM7 3V9H16V3M7 21V14H17V21 M2.4 2.4h.01');
export const Send = glyph('G0075', 'M2 9L22 3L16 22L11 13ZM11 13L22 3');
export const Sun = glyph('G0012', 'M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5');
export const Trash2 = glyph('G0105', 'M3 6H21M6 6L7 21H17L18 6M9 6V3H15V6M10 10V17M14 10V17');
export const TriangleAlert = glyph('G0093', 'M12 3L22 21H2ZM12 10V14M12 17V18');
export const UserPlus = glyph('G0147', 'M8 7A4 4 0 1 0 16 7A4 4 0 1 0 8 7M4 21Q4 14 12 14Q20 14 20 21Z', 'translate(.4 .4) scale(.71)', 'M19 15V23M15 19H23');
export const Wifi = glyph('G5215', 'M2 8Q12 -1 22 8M5 12Q12 5 19 12M8 16Q12 12 16 16 M13 20a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M3.8 2.4h.01');
export const Wrench = glyph('G1078', 'M21 8Q20 15 13 13L6 21L3 18L11 11Q9 3 16 3L13 7L17 11Z');
export const ArrowRight = glyph('G0865', 'M3 12H21M14 5L21 12L14 19', 'rotate(0 12 12)');
export const ShoppingCart = glyph('G0004', 'M2 4H5L8 16H19L22 7H6M9 20H10M17 20H18');
export const SlidersHorizontal = glyph('G5096', 'M2 12H9M15 12H22 M15 12a3 3 0 1 0 -6 0a3 3 0 1 0 6 0Z M4.3 2.0h.01');
export {ChartNoAxesColumn as BarChart3, Check as CheckCircle2, Check as CircleCheck,
  X as CircleX, ArrowUpRight as ExternalLink, ListFilter as Filter,
  RefreshCw as LoaderCircle, TriangleAlert as AlertTriangle};
export const Home = glyph('G0129','M2 11L12 2L22 11M5 9V21H10V14H14V21H19V9');
export const MoreHorizontal = glyph('G5077', 'M6 12a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M13 12a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M20 12a1 1 0 1 0 -2 0a1 1 0 1 0 2 0Z M2.4 2.0h.01');
