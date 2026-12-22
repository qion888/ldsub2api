// MP-01 · 2026-12-22 · 潮标 / 店铺行情页头微缩装置。折线与价签仅作图形，不表示业务读数。
import React, {useId} from 'react';
import './MarketPier.css';

export function MarketPier() {
  const scope = useId().replace(/:/g, '');
  const id = name => `pier-${scope}-${name}`;
  const paint = name => `url(#${id(name)})`;
  const accent = 'var(--pier-enamel)';

  return <svg className="market-pier" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"
    viewBox="0 0 210 124" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" fill="none" strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <linearGradient id={id('glaze')} x1=".12" y1="0" x2=".84" y2="1">
        <stop stopColor="#a9c4dc"/><stop offset=".22" stopColor="var(--pier-ice)"/>
        <stop offset=".46" stopColor="var(--pier-glaze)"/><stop offset=".79" stopColor="#d7e7f6"/><stop offset="1" stopColor="#91b1cf"/>
      </linearGradient>
      <linearGradient id={id('edge')}>
        <stop stopColor="#6f93b9"/><stop offset=".035" stopColor="#d8edff"/><stop offset=".32" stopColor="var(--pier-glaze)"/>
        <stop offset=".57" stopColor="#b5cee6"/><stop offset=".606" stopColor="#f8fdff"/><stop offset=".641" stopColor="#7394b5"/>
        <stop offset=".91" stopColor="#aac8e4"/><stop offset="1" stopColor="#51749c"/>
      </linearGradient>
      <linearGradient id={id('navy')} x1=".32" y1="0" x2=".64" y2="1">
        <stop stopColor="#18385c"/><stop offset=".27" stopColor="#39638d"/><stop offset=".34" stopColor="#234c77"/>
        <stop offset=".85" stopColor="#0c2549"/><stop offset="1" stopColor="#194977"/>
      </linearGradient>
      <linearGradient id={id('wall')} x2=".25" y2="1">
        <stop stopColor="#425e80"/><stop offset=".21" stopColor="#82a3c6"/><stop offset=".72" stopColor="#b2cce4"/><stop offset="1" stopColor="#7799bf"/>
      </linearGradient>
      <linearGradient id={id('glass')} x2=".25" y2="1">
        <stop stopColor="#071b37"/><stop offset=".56" stopColor="#183d62"/><stop offset="1" stopColor="#5890b2"/>
      </linearGradient>
      <linearGradient id={id('signal')} x1=".2" y1="0" x2=".8" y2="1">
        <stop stopColor="color-mix(in srgb, var(--pier-enamel), white 53%)"/>
        <stop offset=".45" stopColor={accent}/><stop offset="1" stopColor="color-mix(in srgb, var(--pier-enamel), #2a1126 25%)"/>
      </linearGradient>
      <radialGradient id={id('mist')}>
        <stop stopColor="var(--pier-mist)" stopOpacity=".54"/><stop offset="1" stopColor="var(--pier-mist)" stopOpacity="0"/>
      </radialGradient>
      <radialGradient id={id('pool')}>
        <stop stopColor="var(--pier-shadow)" stopOpacity=".62"/><stop offset="1" stopColor="var(--pier-shadow)" stopOpacity="0"/>
      </radialGradient>
      <radialGradient id={id('light')}>
        <stop stopColor="#fff"/><stop offset=".22" stopColor={accent} stopOpacity=".65"/><stop offset="1" stopColor={accent} stopOpacity="0"/>
      </radialGradient>
      <pattern id={id('grid')} width="7" height="7" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".62" fill="var(--pier-map)"/>
      </pattern>
      <path id={id('deck')} d="M44 81.5 86 60.5Q91 58 97 59.9L163 80.5Q171 83 163 87L121 108Q116 110.5 110 108.6L44 88Q36 85.5 44 81.5Z"/>
      <path id={id('cap')} d="M59 23.5 87 9.5Q90 8 93 8.94L149 26.44Q153 27.7 149 29.7L121 43.7Q118 45.2 115 44.26L59 26.76Q55 25.5 59 23.5Z"/>
      <path id={id('quote')} d="M145 65 165 43 174 48 190 29"/>
      <path id={id('ticket')} fillRule="evenodd" d="M-2.6 0H2.6Q3.6 0 4.4.8L8.4 5Q9 5.6 9 6.6V22Q9 24 7 24H-7Q-9 24-9 22V6.6Q-9 5.6-8.4 5L-4.4.8Q-3.6 0-2.6 0ZM-2 4.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z"/>
    </defs>

    {/* 海图底纹与无刻度的报价线。 */}
    <ellipse cx="107" cy="64" rx="100" ry="58" fill={paint('mist')}/>
    <path d="M13 35 76 6 192 41 198 77 141 108 21 82Z" fill={paint('grid')} opacity=".36"/>
    <g stroke="var(--pier-map)" strokeWidth=".65">
      <path d="M9 72 120 16 202 42M14 55 176 106M25 93 182 14" opacity=".18"/>
      <path d="M23 75C-6 43 59 13 132 13S220 62 170 89M42 90C63 108 141 111 185 85" strokeDasharray="1 3.5" opacity=".45"/>
      <path d="M12 82C52 120 158 117 199 64M24 35C32 27 47 21 61 18" opacity=".32"/>
      <path d="M20 29h6m-3-3v6m148 48h7m-3.5-3.5v7M56 106h4m-2-2v4M153 16h4m-2-2v4" opacity=".68"/>
      <circle cx="41" cy="22.5" r="1.8"/><circle cx="192" cy="72" r="1.65"/>
    </g>
    <path d="M31 31 54 20 40 34ZM152 91 190 72 181 87Z" fill="var(--pier-map)" opacity=".09"/>
    <path d="M145 65 165 43 174 48 190 29V48L145 71Z" fill="var(--pier-chart)" opacity=".09"/>
    <path d="M165 43V62M174 48V58M190 29V49" stroke="var(--pier-chart)" strokeWidth=".7" strokeDasharray="1.4 2.6" opacity=".6"/>
    <use href={`#${id('quote')}`} y="1.25" stroke="#164168" strokeWidth="2.9" opacity=".52"/>
    <use href={`#${id('quote')}`} stroke="var(--pier-chart)" strokeWidth="2.65"/>
    <use href={`#${id('quote')}`} y="-.9" stroke="#d9f4ff" strokeWidth=".75"/>
    <circle className="pier-glow" cx="190" cy="29" r="13" fill={paint('light')}/>
    <circle cx="190" cy="29" r="7.2" stroke={accent} strokeWidth=".65" opacity=".6"/>
    <circle cx="190" cy="29" r="4.25" fill={paint('signal')} stroke="#fff" strokeWidth="1.1"/>
    <ellipse cx="189.2" cy="27.5" rx="1.6" ry=".82" fill="#fff" opacity=".8"/>

    {/* 深蓝龙骨、釉面浮台、靠岸刻线。 */}
    <ellipse cx="107" cy="98" rx="77" ry="25" fill={paint('pool')} opacity=".58"/>
    <ellipse cx="108" cy="98" rx="59" ry="20" fill={paint('pool')}/>
    <use href={`#${id('deck')}`} y="7" fill="#081f3e"/>
    <use href={`#${id('deck')}`} y="5.6" fill={paint('navy')} stroke="#4e759d" strokeWidth=".6"/>
    <use href={`#${id('deck')}`} y="3.5" fill={paint('edge')}/>
    <use href={`#${id('deck')}`} fill={paint('glaze')} stroke="var(--pier-glaze)" strokeWidth=".9"/>
    <path d="M47 85 100 58.5M122 104 161 84.5M49 82 116 103" stroke="#658ab2" strokeWidth=".6" opacity=".54"/>
    <path d="m51 92.8 13 4.1m69 8.4 6-3" stroke={accent} strokeWidth="1.6"/>
    <path d="m56 84 4-2m1 3.5 4-2m1 3.5 4-2m77 3 2 1m2-3 2 1m2-3 2 1" stroke="#46668a" strokeWidth="1.2"/>
    <path d="m52 81 40-18 66 20-42 21Z" fill="#234664" opacity=".19"/>
    <path d="m57 80 35-17 60 20-34 16Z" fill="#133355" opacity=".43"/>

    {/* 两个立面分别投影；舷窗招牌、橱窗、台阶都沿用同一组轴。 */}
    <g transform="matrix(1 -.5 0 1 118 47.125)">
      <path d="M-1 0H30V50H-1Z" fill={paint('wall')}/>
      <path d="M0 0H30L0 36Z" fill="#1b4370" opacity=".18"/>
      <path d="M0 49 30 22V49Z" fill="#d3ecff" opacity=".23"/>
      <path d="M28 3V48M1 3V47" stroke="#fff" strokeOpacity=".42"/>
      <path d="M0 46H30V50H0Z" fill={paint('navy')}/>
      <path d="M0 46H30M10 38H22M10 41H22" stroke="#cee7fb" strokeWidth="1.3"/>
      <path d="M10 37H22M10 40H22" stroke="#4b698a" strokeWidth="1.35"/>
      <g transform="translate(16 21.5) scale(.93 1)">
        <circle cx="-2" cy="1.5" r="11.8" fill="#133457" opacity=".32"/>
        <circle cx="-1.4" cy="-.35" r="11.7" fill={paint('navy')}/>
        <circle r="11.55" fill={paint('glaze')} stroke="#f3faff" strokeWidth=".7"/>
        <circle r="9.35" fill={paint('navy')} stroke="#6e97bb" strokeWidth=".7"/>
        <path d="M-6.4 2.7 2-6.5.1 2.7Z" fill="var(--pier-glaze)"/>
        <path d="M-6.4 2.7 2-6.5-1.6.3Z" fill="#afcde9"/>
        <path d="M1.1 2.7 3-4.6 6.2 2.7Z" fill={paint('signal')}/>
        <path d="M-6 4.4q3 1.1 6 0t6 0" stroke="#e0f7ff" strokeWidth="1.2"/>
        <circle cx="-4.8" cy="-3.9" r="1.5" fill={accent}/>
      </g>
    </g>
    <g transform="matrix(1 .3125 0 1 60 29)">
      <path d="M0 0H58V50H0Z" fill={paint('glaze')}/>
      <path d="M0 0H58V21L0 34Z" fill="#45688c" opacity=".45"/>
      <path d="M0 47H58V50H0Z" fill={paint('navy')}/>
      <path d="M.5 26V46.5H57.5V6" stroke="var(--pier-glaze)"/>
      <rect x="4" y="18" width="31" height="24" rx="1.4" fill={paint('glass')} stroke="#123157" strokeWidth="1.6"/>
      <path d="M5 41H34M6 26V40" stroke="#9dd8fa" strokeWidth=".7"/>
      <path d="M5 29H34" stroke={accent} strokeWidth="1.35"/>
      <path d="M5 28.5H34" stroke="#fff" strokeWidth=".7"/>
      <path d="M8 41V35H16V41M23 41V32H31V41" fill={paint('glaze')}/>
      <path d="M15 41V33H23V41" fill={paint('signal')}/>
      <path d="M18 33H20V36H18ZM26 32H28V35H26Z" fill="#fff" opacity=".76"/>
      <path d="M14 24H19L10 41H5ZM22 24H24L15 41H13Z" fill="#bef1ff" opacity=".23"/>
      <path d="M3 41H36L33 43.4H0Z" fill="var(--pier-glaze)"/>
      <path d="M0 43.4H33V45H0Z" fill={paint('edge')}/>
      <path d="M33 43.4 36 41V42.6L33 45Z" fill="#6888ac"/>
      <rect x="39" y="19" width="15" height="30.5" rx="1" fill={paint('glass')} stroke="#0a2644" strokeWidth="1.6"/>
      <path d="M41 21V47H53M41 43H53" stroke="#aecfe7" strokeWidth=".85"/>
      <path d="M49 23H53L44 42H41V39Z" fill="#c3ecff" opacity=".2"/>
      <path d="M50.8 34.2V39" stroke="#f6fcff" strokeWidth="1.6"/>
      <path d="M36 49H55L48 54.7H29Z" fill={paint('glaze')} stroke="#edf7ff" strokeWidth=".65"/>
      <path d="M29 54.7H48V56.7H29Z" fill={paint('edge')}/>
      <path d="M48 54.7 55 49V51L48 56.7Z" fill="#7799b9"/>
    </g>

    {/* 倒角顶盖、风向旗与三道嵌入式百叶。 */}
    <use href={`#${id('cap')}`} y="5.6" fill="#122c4d"/>
    <use href={`#${id('cap')}`} y="4.1" fill={paint('edge')}/>
    <use href={`#${id('cap')}`} fill={paint('glaze')} stroke="#a0bdd9" strokeWidth=".75"/>
    <path d="M59 26.8 115 44.3Q118 45.2 121 43.7L149 29.7" stroke="#fff" strokeWidth="1.05"/>
    <path d="M66 25 90 13 142 29.25 118 41.25Z" fill="#89aaca" fillOpacity=".16" stroke="#a2bfd7" strokeWidth=".65"/>
    <path d="M66 25 90 13 142 29.25Z" fill="#fff" opacity=".45"/>
    <path d="M66 25 118 41.25 142 29.25M91 13 118 41" stroke="#fff" strokeWidth=".75"/>
    <path d="m112 32 11-5.5m-7.5 6.6 11-5.5m-7.5 6.6 11-5.5" stroke="#fff" strokeWidth="1.9"/>
    <path d="m112 31.3 11-5.5m-7.5 6.6 11-5.5m-7.5 6.6 11-5.5" stroke="#6487a9" strokeWidth="1.45"/>
    <path d="M80 24 102 22 94 25 80 26Z" fill="#31537a" opacity=".16"/>
    <ellipse cx="81" cy="24.5" rx="4.5" ry="2" fill={paint('navy')}/>
    <ellipse cx="81" cy="23.5" rx="4.5" ry="1.85" fill={paint('edge')}/>
    <path d="M81 23.5V5" stroke="#254769" strokeWidth="1.8"/>
    <path d="M80.6 23V5" stroke="#cfe6fc" strokeWidth=".75"/>
    <path d="M81.8 6C88 3 92 11 101 8L96 12 99 16C91 18 88 10 81.8 14Z" fill={paint('signal')}/>
    <path d="M82 6Q85 4 91 8L87 12.6Q84 12 82 14Z" fill="#fff" opacity=".25"/>
    <circle cx="81" cy="4.7" r="1.7" fill={paint('navy')} stroke="#eaf8ff" strokeWidth=".6"/>

    {/* 七片折棚：上折、帆面与垂边分开受光。 */}
    <g transform="matrix(1 .3125 0 1 58 31)">
      <path d="M0 0H63V14L49 25H-14Z" fill="#0b203e"/>
      <path d="M63 0V14L49 25Z" fill={paint('navy')}/>
      <path d="M63 0 57 6 49 22V25L63 14Z" fill="#081b36" opacity=".53"/>
      <path d="M62.8 14 49 25" stroke="#85a6c7" strokeWidth=".85"/>
      {[0, 9, 18, 27, 36, 45, 54].map((x, i) => {
        const blue = i % 2 === 0;
        return <g key={x} transform={`translate(${x} 0)`}>
          <path d="M0 0H9L3 6-5 22H-14L-6 6Z" fill={paint(blue ? 'navy' : 'glaze')}/>
          <path d="M0 0H9L-6 6Z" fill="#fff" opacity=".24"/>
          <path d="M-6 6H3L-14 22Z" fill="#fff" opacity={blue ? .09 : .44}/>
          <path d="M3 6-5 22H-14Z" fill="#0a345c" opacity=".09"/>
          <path d="M-14 22H-5V24.5C-5 29.2-14 29.2-14 24.5Z" fill={paint(blue ? 'navy' : 'wall')}/>
          <path d="M-14 22H-5V24C-5 28-14 28-14 24Z" fill={blue ? '#17395e' : 'var(--pier-ice)'}/>
          <path d="M-6 6H3M-14 22H-5" stroke="#fff" strokeWidth=".68" opacity={blue ? .57 : .94}/>
        </g>;
      })}
      <path d="M0 0H63" stroke="#f1fbff" strokeWidth=".85"/>
      <path d="M63 0 57 6 49 22" stroke="#8eb4d6" strokeWidth=".7"/>
    </g>

    {/* 吊签绕穿孔旋转，悬停不移动店体或页头。 */}
    <path d="M51 39C43 28 28 42 33 55" stroke="#54728f" strokeWidth="1.45"/>
    <path d="M51 38.6C43 27.6 28 41.6 33 54.6" stroke="#d6ebfa" strokeWidth=".65"/>
    <g className="pier-tag">
      <g transform="translate(33 55) rotate(28) translate(0 -4.5)">
        <use href={`#${id('ticket')}`} x="1.45" y="1.4" fill="#183554"/>
        <use href={`#${id('ticket')}`} x=".8" y=".85" fill={paint('edge')}/>
        <use href={`#${id('ticket')}`} fill={paint('signal')} stroke="#fff" strokeWidth=".65"/>
        <path d="M-8.5 7 8 15-8.5 22Z" fill="#fff" opacity=".14"/>
        <circle cy="4.5" r="2.45" stroke="#ffece0" strokeWidth="1.25"/>
        <path d="M-4.6 12.6H4.6M-4.6 16.6H1" stroke="#fff" strokeWidth="1.85"/>
      </g>
    </g>
    <path d="M33 55Q42 55 51 39" stroke="#254466" strokeWidth="1.5"/>
    <path d="M33 54.6Q42 54.6 51 38.6" stroke="#e5f5ff" strokeWidth=".65"/>
    <circle cx="51" cy="39" r="1.65" fill={paint('edge')} stroke="#37577d" strokeWidth=".65"/>
  </svg>;
}
