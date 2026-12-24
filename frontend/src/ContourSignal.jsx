import React, {useId} from 'react';
import './contourSignal.css';

// Catalog 02 · 山海等高线 · 2026-12-20 · 商品总览 catalog-stage 与主题抽屉样张。
// 以山腰为控制面，从山脊向岸线做二次插值。只在模块加载时计算，每四线加深一条。
function relief(peak, slope, shore) {
  const steps = 16;
  const lines = Array.from({length: steps + 1}, (_, i) => {
    const t = i / steps, u = 1 - t;
    const p = peak.map((v, j) => +(v * u * u + 2 * slope[j] * u * t + shore[j] * t * t).toFixed(2));
    return `M${p.slice(0, 2)}C${p.slice(2)}`;
  });
  return {
    face: `${lines[0]}V96H${peak[0]}Z`,
    major: lines.filter((_, i) => i % 4 === 0).join(''),
    fine: lines.filter((_, i) => i % 4 !== 0).join(''),
  };
}

const west = relief(
  [4,92, 32,92,38,68,55,68, 73,68,83,34,98,34, 114,34,114,55,130,59, 146,63,144,85,185,85],
  [4,99, 34,99,43,71,71,80, 102,90,97,74,111,74, 125,74,124,88,139,89, 154,90,162,92,185,92],
  [4,105, 30,105,42,114,73,114, 104,114,100,103,120,103, 140,103,136,100,153,100, 170,100,174,98,185,98],
);
const east = relief(
  [185,85, 223,85,233,65,252,65, 268,65,273,50,287,50, 303,50,307,78,322,78, 338,78,340,91,356,91],
  [185,93, 216,93,233,86,244,86, 260,86,252,75,279,77, 297,78,299,89,318,89, 336,89,334,97,356,97],
  [185,98, 210,98,230,100,249,100, 269,100,259,112,288,112, 307,112,310,107,326,107, 342,107,342,103,356,103],
);

export default React.memo(function ContourSignal({className = ''}) {
  const id = `contour-signal-${useId().replace(/:/g, '')}`;
  const paint = name => `url(#${id}-${name})`;
  return (
    <svg className={`contour-signal ${className}`.trim()} viewBox="0 0 360 170" preserveAspectRatio="xMidYMid meet"
      aria-hidden="true" focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <linearGradient id={`${id}-contour`} gradientUnits="userSpaceOnUse" x1="6" x2="354">
          <stop stopColor="var(--cs-blue)" stopOpacity="0" />
          <stop offset=".15" stopColor="var(--cs-blue)" />
          <stop offset=".24" stopColor="var(--cs-surf)" />
          <stop offset=".34" stopColor="var(--cs-ink)" />
          <stop offset=".52" stopColor="var(--cs-surf)" stopOpacity=".1" />
          <stop offset=".69" stopColor="var(--cs-ink)" />
          <stop offset=".77" stopColor="var(--cs-surf)" />
          <stop offset=".85" stopColor="var(--cs-blue)" />
          <stop offset="1" stopColor="var(--cs-surf)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-mist`} gradientUnits="userSpaceOnUse" x2="0" y1="40" y2="91">
          <stop stopColor="var(--cs-accent)" stopOpacity=".22" />
          <stop offset=".6" stopColor="var(--cs-surf)" stopOpacity=".09" />
          <stop offset="1" stopColor="var(--cs-surf)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-tide`} gradientUnits="userSpaceOnUse" x1="37" x2="333">
          <stop stopColor="var(--cs-blue)" stopOpacity="0" />
          <stop offset=".29" stopColor="var(--cs-blue)" />
          <stop offset=".47" stopColor="var(--cs-surf)" />
          <stop offset=".65" stopColor="var(--cs-ink)" />
          <stop offset="1" stopColor="var(--cs-blue)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}-reflection`}>
          <stop stopColor="var(--cs-blue)" stopOpacity=".42" />
          <stop offset=".4" stopColor="var(--cs-surf)" stopOpacity=".27" />
          <stop offset="1" stopColor="var(--cs-surf)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-enamel`}>
          <stop stopColor="var(--cs-shade)" />
          <stop offset=".13" stopColor="var(--cs-accent)" />
          <stop offset=".28" stopColor="var(--cs-lit)" />
          <stop offset=".43" stopColor="var(--cs-accent)" />
          <stop offset=".61" stopColor="var(--cs-accent)" />
          <stop offset=".94" stopColor="var(--cs-shade)" />
          <stop offset="1" stopColor="var(--cs-accent)" />
        </linearGradient>
        <linearGradient id={`${id}-hull`}>
          <stop stopColor="#142e52" />
          <stop offset=".18" stopColor="#38648d" />
          <stop offset=".42" stopColor="#182f57" />
          <stop offset=".78" stopColor="#061837" />
          <stop offset="1" stopColor="#326382" />
        </linearGradient>
        <linearGradient id={`${id}-pearl`}>
          <stop stopColor="#97bed9" />
          <stop offset=".22" stopColor="#feffff" />
          <stop offset=".49" stopColor="#eef7ff" />
          <stop offset=".71" stopColor="#afc7e1" />
          <stop offset=".94" stopColor="#6387a9" />
          <stop offset="1" stopColor="#d4faff" />
        </linearGradient>
        <radialGradient id={`${id}-lantern`}>
          <stop stopColor="#ffffff" />
          <stop offset=".32" stopColor="#fffde5" />
          <stop offset=".8" stopColor="var(--cs-accent)" />
          <stop offset="1" stopColor="var(--cs-shade)" />
        </radialGradient>
        <radialGradient id={`${id}-aura`}>
          <stop stopColor="var(--cs-lit)" stopOpacity=".69" />
          <stop offset=".37" stopColor="var(--cs-accent)" stopOpacity=".22" />
          <stop offset="1" stopColor="var(--cs-accent)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-ray`}>
          <stop stopColor="var(--cs-accent)" stopOpacity="0" />
          <stop offset=".48" stopColor="var(--cs-accent)" stopOpacity=".36" />
          <stop offset=".85" stopColor="var(--cs-accent)" stopOpacity=".06" />
          <stop offset="1" stopColor="var(--cs-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g>
        <path d={west.face + east.face} fill={paint('mist')} />
        <g stroke={paint('contour')}>
          <path d={west.fine + east.fine} strokeWidth=".72" opacity=".69" />
          <path d={west.major + east.major} strokeWidth="1.15" opacity=".85" />
        </g>
        <path stroke="var(--cs-accent)" strokeWidth="1.45"
          d="M98 34C106 34 110 39.25 114 45M270.25 57.5C275.25 53.75 280 50 287 50" />
      </g>
      <g stroke="var(--cs-ink)" strokeWidth=".8">
        <path d="M98 34H82L69 21H44M287 50V35L301 21H324" opacity=".6" />
        <path d="M46 50V58M42 54H50M324 57V65M320 61H328" opacity=".5" />
      </g>
      <path d="M42 21H52M316 21H326" stroke="var(--cs-accent)" strokeWidth="1.6" />
      <path stroke="var(--cs-accent)" opacity=".45" d="M91 34a7 7 0 0 1 14 0M280 50a7 7 0 0 1 14 0" />
      <g fill="var(--cs-accent)" stroke="var(--cs-air)" strokeWidth="1.3">
        <circle cx="98" cy="34" r="3.2" />
        <circle cx="287" cy="50" r="3.2" />
      </g>

      <g className="contour-signal__beam">
        <path fill={paint('ray')} d="M100 14 187 43 291 11V43L187 47 100 52Z" />
        <path stroke={paint('ray')} strokeWidth=".8" d="M107 32 187 45 286 24" />
      </g>
      <g stroke="var(--cs-accent)">
        <path d="M169 39Q165 45 169 51M205 39Q209 45 205 51" strokeWidth="1.3" />
        <path d="M163 35Q156 45 163 55M211 35Q218 45 211 55" opacity=".6" />
      </g>

      <g>
        <ellipse cx="187" cy="118" rx="130" ry="38" fill={paint('reflection')} />
        <g stroke={paint('tide')} strokeWidth=".85">
          <path opacity=".58"
            d="M30 116C117 131 104 105 152 105H222C261 105 248 124 332 111
               M44 123C110 136 114 109 139 109M235 109C256 109 256 127 328 118
               M54 131Q92 136 110 124Q119 118 129 115M247 115Q251 116 263 121Q277 128 321 125" />
          <path d="M134 115C115 126 160 133 187 133C220 133 255 122 240 115
                   M120 123C107 131 148 139 182 139C216 139 272 126 252 121" />
          <path opacity=".58"
            d="M45 139C103 139 101 130 123 136C195 157 225 133 316 131
               M79 146C127 141 154 159 195 153S265 136 311 138" />
        </g>
        <path d="M144 110C126 118 158 127 187 127S248 118 230 110" stroke="var(--cs-blue)" />
        <path d="M145 114A42 9 0 0 0 229 114" stroke="var(--cs-surf)" strokeWidth="2" />
        <path stroke="var(--cs-accent)" strokeWidth="1.25" d="M174 122.6Q187 124 200 122.6M180 126.7H193M183 130H188" />
      </g>

      <g transform="translate(187 0)">
        <path fill={paint('hull')} d="M-35 104H35L29 113A29 7 0 0 1-29 113Z" />
        <path stroke="#acdaff" strokeWidth=".75" opacity=".6" d="M-29.5 111Q-26 115-9 117M9 117Q26 115 29.5 111" />
        <path fill={paint('pearl')} d="M-36 101H36V104A36 10 0 0 1-36 104Z" />
        <path fill={paint('enamel')} d="M-36 101A36 10 0 0 1 36 101A36 11 0 0 1-36 101Z" />
        <ellipse cy="99" rx="31" ry="8" fill={paint('hull')} stroke="var(--cs-lit)" strokeWidth=".7" />
        <ellipse cy="98" rx="25" ry="6.3" fill={paint('pearl')} />
        <path fill={paint('enamel')} d="M-12 60H12L21 98A21 5 0 0 1-21 98Z" />
        <path fill={paint('pearl')} d="M-14 68A14 4 0 0 0 14 68L18 85A18 4.8 0 0 1-18 85Z" />
        <path d="M-11.5 70 -17.4 99" stroke="#ffffff" strokeWidth="1" opacity=".54" />
        <path fill={paint('hull')} d="M-18 56H18V60L12.5 65Q0 70-12.5 65L-18 60Z" />
        <path stroke="#b6edff" strokeWidth=".7" d="M-17 60Q0 66 17 60" />
        <path fill={paint('hull')} d="M-20 55H20V58A20 4 0 0 1-20 58Z" />
        <ellipse cy="55" rx="20" ry="4" fill={paint('pearl')} />
        <rect x="-2.5" y="76" width="5" height="9" rx="2.5" fill="#132c51" stroke="#b1d3eb" />
        <path fill={paint('hull')} d="M-13 35H13V55Q0 59-13 55Z" />
        <path fill={paint('lantern')} d="M-12 36H12V52Q0 55-12 52Z" />
        <path stroke="#142a47" strokeWidth="1.2" d="M-7.5 36V53M7.5 36V53M-18 57V50Q0 56 18 50V57M-12 52V58M12 52V58" />
        <path d="M-16 34H16V36Q0 39-16 36Z" fill={paint('hull')} />
        <path d="M-16 34Q-12 26 0 23Q12 26 16 34Q0 37-16 34Z" fill={paint('enamel')} />
        <path d="M-12 32Q-10 29-6 27" stroke="#ffffff" strokeWidth=".85" opacity=".52" />
        <path d="M0 24V17" stroke="var(--cs-ink)" strokeWidth="1.5" />
        <circle cy="17" r="2" fill="var(--cs-accent)" />
      </g>
      <circle cx="187" cy="45" r="30" fill={paint('aura')} />
      <path d="M180 45Q187 44.5 187 39Q187 44.5 194 45Q187 45.5 187 51Q187 45.5 180 45Z" fill="#fffce5" />
      <circle cx="187" cy="45" r="2.2" fill="#fff" />
    </svg>
  );
});
