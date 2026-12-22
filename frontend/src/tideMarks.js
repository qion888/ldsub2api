// Tide Signals · I13–I24 · 2026-12-20. 32-unit originals, one moving light per plate.
// Shared with Atlas src/tideMarks.js. Pure geometry: no application or DOM dependency at import time.
function mark(name, en, path, x, y, flight) {
  return {name, en, path, x, y, flight};
}
export const tideMarks = {
  I13: mark('折舷货舱', 'Folded Cargo',
    'M4 10L16 4L28 10L16 16ZM4 10V23L16 29L28 23V16M16 16V29M10 7L22 13V18M8 19L11 20.5', 28, 10, [[-12,-6],[-6,-3]]),
  I14: mark('探潮仪', 'Sounding Scope',
    'M28 16A12 12 0 1 1 16 4M23 16A7 7 0 1 1 16 9M16 16L22 10M16 2V6M2 16H6M16 26V30M26 16H30', 25, 7, [[-18,2],[-9,-3]]),
  I15: mark('折潮价签', 'Tide Gauge',
    'M3 15L15 3H26L29 6V17L17 29ZM10 17L14 13L17 16L23 10M20 10H23V13', 16.5, 22, [[-6.5,-5],[.5,-6]]),
  I16: mark('航单回执', 'Manifest',
    'M7 25V4H26V15M23 23V26Q23 29 20 29H7Q3 29 3 25V23H16V25Q16 29 20 29M12 10H20M12 15H16M19 17L22 20L28 14', 26, 7, [[-14,3],[-6,3]]),
  I17: mark('回港密钥', 'Harbour Key',
    'M6 11A12 12 0 1 1 7 24M3 6L5 12L11 10M17 18A4.5 4.5 0 1 0 14 15L4 25M8 21L11 24', 18.5, 13.5, [[-13,10],[-5,2]]),
  I18: mark('穿潮飞笺', 'Slipstream',
    'M3 13L29 4L21 28L15 20L10 24L11 16ZM11 16L23 9L15 20M4 20L2 22M7 26L5 28', 21, 20, [[-11,5],[-5,-4]]),
  I19: mark('校舵盘', 'Trim Dial',
    'M16 2L28 9V23L16 30L4 23V9ZM10 19A7 7 0 1 1 22 19M16 16L20 12M13 23H19M16 6V9M7 16H9M23 16H25', 16, 16, [[-6,3],[1,-7]]),
  I20: mark('定潮轮', 'Tidal Clock',
    'M9 7A12 12 0 1 1 4 16M4 5V11H10M16 8V16L22 19M16 25V27M25 16H27', 16, 16, [[-10,-6],[0,-7]]),
  I21: mark('并泊名册', 'Berth Roster',
    'M7 9H24V28H3V13ZM9 9V5H25L29 9V23M8 25Q8 21 13.5 21T19 25M16.5 16A3 3 0 1 1 10.5 16A3 3 0 1 1 16.5 16', 24, 9, [[-15,-4],[-6,-4]]),
  I22: mark('航路接点', 'Route Coupler',
    'M3 6L9 3L15 6V13L9 16L3 13ZM17 19L23 16L29 19V26L23 29L17 26ZM15 9H23V12M17 23H9V20M6 9.5L9 11.5L12 9.5', 23, 22.5, [[-14,-12],[-14,0]]),
  I23: mark('封舱门', 'Bulkhead',
    'M4 8L8 4H27V24L23 28H4ZM4 11H7M4 21H7M21 16A5 5 0 1 1 11 16A5 5 0 1 1 21 16ZM16 11V8M12 19L10 21M20 19L22 21', 16, 16, [[0,-8],[5,1]]),
  I24: mark('航迹纸带', 'Trace Reel',
    'M5 12V5H23Q28 5 28 10V12H23V27H4V23M23 5V12M2 18H8L11 12L15 22L18 17H20M9 9H15', 27, 19, [[-24,-1],[-12,3]]),
};

// A coloured trace travels over the intact ink, then the light returns to its seat. Never hide the base drawing.
export function playTideMark(svg, flight, delay = 0) {
  const trace = svg.querySelector('[data-stroke]');
  const light = svg.querySelector('circle');
  if (!trace?.animate || !light?.animate) return;
  for (const layer of [trace, light]) layer.getAnimations().forEach(animation => animation.cancel());
  // A manual replay cancels both a pending entrance and an active sweep.
  const timing = {duration: 2100, delay, easing: 'cubic-bezier(.32,.2,.68,.9)'};
  trace.animate([
    {strokeDashoffset: 24, opacity: 0}, {opacity: 1, offset: .14},
    {opacity: 1, offset: .78}, {strokeDashoffset: -100, opacity: 0},
  ], timing);
  const [[x, y], [viaX, viaY]] = flight;
  light.animate([
    {transform:'scale(1)', opacity:1, easing:'ease-in-out'},
    {transform:`translate(${x}px,${y}px) scale(.72)`, opacity:.76, offset:.29, easing:'ease-in'},
    {transform:`translate(${viaX}px,${viaY}px)`, opacity:1, offset:.56, easing:'ease-out'},
    {transform:'scale(1.24)', offset:.84}, {transform:'scale(1)', opacity:1},
  ], timing);
}
