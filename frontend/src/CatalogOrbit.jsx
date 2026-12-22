import React, {useId} from 'react';
import './catalogOrbit.css';

// The rails exchange sides at each fold. Split at the two tangencies so the
// return pass can skim the parcel without a mask or a per-frame geometry loop.
function weave(a, b) {
  return Array.from({length: 25}, (_, i) => {
    const p = a.map((v, j) => +(v + (b[j] - v) * i / 24).toFixed(2));
    return `M${p.slice(0, 2)}C${p.slice(2)}`;
  });
}

const rear = weave(
  [29,125, 29,82,98,88,159,62, 234,30,282,16,331,31, 378,45,362,57,391,95],
  [90,88, 98,60,127,30,179,30, 227,30,236,78,315,68, 369,61,451,33,451,73],
);
const front = weave(
  [391,95, 411,121,379,158,317,158, 249,158,217,103,154,123, 93,142,29,164,29,125],
  [451,73, 451,114,375,109,318,123, 245,141,192,186,143,162, 108,145,83,113,90,88],
);
const flight = `path("${rear[12]}${front[12].slice(front[12].indexOf('C'))}Z")`;

// Ellipse normals keep the engraved ticks perpendicular to the rim.
const ticks = Array.from({length: 192}, (_, i) => {
  const a = i * Math.PI / 96, x = Math.cos(a), y = Math.sin(a);
  const n = Math.hypot(83 * x, 185 * y);
  const point = r => [(240 + x * (185 + 83 * r / n)).toFixed(1), (100 + y * (83 + 185 * r / n)).toFixed(1)];
  return `M${point(2.5)}L${point(i % 12 === 0 ? 10 : i % 4 === 0 ? 7 : 4.6)}`;
}).join('');

function Current({id, lines}) {
  const strand = (d, i) => <path key={i} d={d} strokeOpacity={i % 12 ? .24 : .64} />;
  return (
    <g className="catalog-orbit__tide">
      <g fill="none" stroke={`url(#${id}-silk)`} strokeWidth=".68">
        <g className="catalog-orbit__fold">
          {lines.slice(0, 12).map(strand)}
          <path className="catalog-orbit__trace" d={lines[4]} pathLength="100" strokeDasharray="7 93" strokeWidth="1.15" />
        </g>
        {lines.slice(12).map(strand)}
      </g>
      {lines === rear && [0, 1].map(i => (
        <g key={i} className="catalog-orbit__comet" style={{offsetPath: flight}}>
          <circle r="19" fill={`url(#${id}-flare)`} />
          <path d="M-25 0 0-1.1V1.1Z" fill={`url(#${id}-tail)`} />
          <circle r="2.8" fill="var(--co-light)" />
          <circle r="1.35" fill="white" />
        </g>
      ))}
    </g>
  );
}

function Parcel({id}) {
  const paint = name => `url(#${id}-${name})`;
  return (
    <svg className="catalog-orbit__parcel" viewBox="140 0 200 200" focusable="false">
      <defs>
        <radialGradient id={`${id}-ground`}>
          <stop stopColor="var(--co-shadow)" stopOpacity=".46" />
          <stop offset=".48" stopColor="var(--co-shadow)" stopOpacity=".17" />
          <stop offset="1" stopColor="var(--co-shadow)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-glaze`} x2=".83" y2="1">
          <stop stopColor="white" stopOpacity=".55" />
          <stop offset=".48" stopColor="white" stopOpacity="0" />
          <stop offset=".82" stopColor="white" stopOpacity=".17" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-shell`} x1="0" y1=".33" x2=".97" y2=".92">
          <stop stopColor="var(--co-pale)" />
          <stop offset=".36" stopColor="var(--co-accent)" />
          <stop offset=".74" stopColor="var(--co-rich)" />
          <stop offset="1" stopColor="var(--co-deep)" />
        </linearGradient>
        <linearGradient id={`${id}-night`} x1="0" y1=".3" x2="1" y2=".63">
          <stop stopColor="#526da9" />
          <stop offset=".21" stopColor="#283e71" />
          <stop offset=".59" stopColor="#0a1b3a" />
          <stop offset=".93" stopColor="#214d77" />
          <stop offset="1" stopColor="#5088ad" />
        </linearGradient>
        <linearGradient id={`${id}-lid`} x1=".08" y1="0" x2=".92" y2="1">
          <stop stopColor="#a3c8ed" />
          <stop offset=".23" stopColor="#e4f4ff" />
          <stop offset=".48" stopColor="#fff" />
          <stop offset=".82" stopColor="var(--co-porcelain)" />
          <stop offset="1" stopColor="#a8c7f2" />
        </linearGradient>
        <linearGradient id={`${id}-rim`}>
          <stop stopColor="#a0bad9" /><stop offset=".055" stopColor="#e9f5ff" />
          <stop offset=".49" stopColor="#bed4f1" /><stop offset=".55" stopColor="#f9ffff" />
          <stop offset=".57" stopColor="#89a9d5" /><stop offset=".84" stopColor="#506ea1" />
          <stop offset="1" stopColor="#a9cff8" />
        </linearGradient>
        <linearGradient id={`${id}-foil`} x1=".1" y1=".75" x2=".9" y2=".24">
          <stop stopColor="var(--co-rich)" /><stop offset=".38" stopColor="var(--co-accent)" />
          <stop offset=".68" stopColor="var(--co-pale)" /><stop offset="1" stopColor="var(--co-accent)" />
        </linearGradient>
      </defs>
      <ellipse cx="240" cy="175" rx="74" ry="10" fill={paint('ground')} />
      <g fill="none" stroke="var(--co-dial)" strokeWidth=".65" opacity=".28">
        <ellipse cx="240" cy="175" rx="63" ry="8" />
        <ellipse cx="240" cy="175" rx="85" ry="13" strokeDasharray="44 8 2 8 90 10" />
      </g>
      <g className="catalog-orbit__float" strokeLinejoin="round">
        <path fill={paint('shell')} d="M170 62H310V126Q310 129 307 130.6L251 160.6Q248 162.2 245 161L173 132.2Q170 131 170 128Z" />
        <path fill={paint('night')} d="M248 84 310 62V126Q310 129 307 130.6L251 160.6Q249 161.7 248 161.6Z" />
        <path fill="#061738" opacity=".72" d="M170 62 248 93 310 60V75L248 108 170 76Z" />
        <path fill={paint('glaze')} d="M171 76 247 107 247 109 171 121Z" />
        <path fill={paint('glaze')} opacity=".63" d="M308 80 308 126 256 154Z" />
        <path fill="none" stroke="#d7faff" strokeOpacity=".53" strokeWidth=".85" d="M171 76V129L247 159.4 309 126.4V75M248 107V161M172 76 248 106 308 74" />
        <path fill="none" stroke="#d7faff" strokeOpacity=".35" strokeWidth=".7" d="M171 124 248 155 309 122M175 81V121M305 80V120" />
        <path fill={paint('rim')} d="M168 54 312 52V65Q312 67 309 68.6L251 99.4Q248 101 245 99.8L171 70.2Q168 69 168 67Z" />
        <path fill="none" stroke="#dcfaff" strokeWidth="1.25" d="M170 70 248 101.2 310 68.2" />
        <path fill={paint('lid')} stroke="#92b0d0" strokeWidth=".7" d="M171 52.4 229 21.6Q232 20 235 21.2L309 50.8Q315 53.2 309 56L251 86Q248 87.6 245 86.4L171 56.8Q165 54.4 171 52.4Z" />
        <path fill="none" stroke="white" strokeWidth="1.4" d="M169 55.8 245 86.2Q248 87.4 251 85.8L311 54.5" />
        <path fill="none" stroke="#759aba" strokeWidth=".7" opacity=".55" d="M176 54 232 24.5 304 53 248 82Z" />
        <path fill={paint('foil')} d="M197 67.2 261 31.6 283 40.4 219 76Z" />
        <path stroke="white" opacity=".48" d="M199 68 263 32.4M217 75.2 281 39.6" />
        <path stroke="#0b2140" strokeWidth=".8" opacity=".36" d="M208 71.6 272 36" />
        <g transform="matrix(1 .4 0 1 168 54)">
          <path fill="#10244b" d="M29 1.6H51V16L50 18V33L45 30 40 33 35 30 30 33V18L29 16Z" />
          <path fill={paint('foil')} opacity=".48" d="M29 1.6H51V16H29Z" />
          <path stroke="white" strokeOpacity=".58" d="M29 2H51M32 5V14M48 5V14M40 2V31" />
          <path fill="none" stroke="white" strokeWidth="1.7" strokeOpacity=".88" d="M12 59H29M16 56V44M12.5 48 16 44 19.5 48M25 56V44M21.5 48 25 44 28.5 48" />
        </g>
        <g transform="matrix(1 -.53125 0 1 261 108)">
          <rect y="1.5" width="35" height="22" rx="1.5" fill="#030f2e" opacity=".6" />
          <rect width="35" height="22" rx="1.5" fill="#f4fbff" />
          <path stroke="var(--co-accent)" strokeWidth="2.5" d="M3 4.5H11" />
          <path stroke="#33496c" strokeWidth="1.6" d="M14 4.5H22M27 4.5H32" />
          <path stroke="#152846" strokeWidth="10" strokeDasharray="1 1 3 2 1 1 1 2 2 1 1 2 3 1 1 2 1 1 2 1" d="M3 13.5H32" />
        </g>
      </g>
    </svg>
  );
}

export default React.memo(function CatalogOrbit() {
  const id = `catalog-orbit-${useId().replace(/:/g, '')}`;
  return (
    <div className="catalog-orbit" aria-hidden="true">
      <svg viewBox="0 0 480 200" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id={`${id}-silk`} gradientUnits="userSpaceOnUse" x1="29" x2="451">
            <stop stopColor="var(--co-cold)" />
            <stop offset=".28" stopColor="var(--co-blue)" />
            <stop offset=".48" stopColor="#a3dfff" />
            <stop offset=".58" stopColor="#e6f4ff" />
            <stop offset=".75" stopColor="var(--co-light)" />
            <stop offset="1" stopColor="var(--co-accent)" />
          </linearGradient>
          <radialGradient id={`${id}-flare`}>
            <stop stopColor="var(--co-light)" stopOpacity=".92" />
            <stop offset=".36" stopColor="var(--co-light)" stopOpacity=".28" />
            <stop offset="1" stopColor="var(--co-light)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${id}-tail`}>
            <stop stopColor="var(--co-light)" stopOpacity="0" />
            <stop offset="1" stopColor="var(--co-light)" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="var(--co-dial)" strokeWidth=".8">
          <path opacity=".57" d="M24 26h10m-5-5v10M446 26h10m-5-5v10M24 174h10m-5-5v10M446 174h10m-5-5v10" />
          <ellipse cx="240" cy="100" rx="185" ry="83" opacity=".28" />
          <ellipse cx="240" cy="100" rx="181" ry="80" opacity=".17" />
          <path d={ticks} opacity=".4" />
          <ellipse cx="240" cy="100" rx="187" ry="85" pathLength="100" stroke="var(--co-light)" strokeWidth="1.8" strokeDasharray="2.2 47.8" strokeDashoffset="-4" />
        </g>
        <Current id={id} lines={rear} />
      </svg>
      <Parcel id={id} />
      <svg viewBox="0 0 480 200" preserveAspectRatio="none" focusable="false">
        <Current id={id} lines={front} />
      </svg>
    </div>
  );
});
