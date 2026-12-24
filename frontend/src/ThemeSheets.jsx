import React from 'react';
import {Activity, Check, Eye, Gauge, Layers3, Moon, Satellite, Sun, Zap} from './AtlasGlyphs.jsx';
import {AtlasSwitch} from './AtlasActions.jsx';
import {AtlasSelect} from './AtlasChoice.jsx';
import {ACCENTS, DECORATIONS, FONTS, matchesAppearance, PALETTES, PATTERNS, TONES, TRANSITIONS} from './appearance.js';

const MODES = [['light','浅色',Sun], ['dark','深色',Moon], ['system','跟随系统',Layers3]];
const SIZES = [['small','小'], ['normal','标准'], ['large','大']];
const DENSITY = [['compact','紧凑'], ['standard','标准'], ['airy','舒展']];
const GUTTERS = [['tight','收紧'], ['standard','标准'], ['loose','宽松']];
const CORNERS = [['original','原版'], ['sharp','直角'], ['soft','微圆'], ['round','圆润']];
const PACE = [['fast','轻快'], ['normal','标准'], ['slow','舒缓']];
const TYPOGRAPHY = [
  ['titleFont','一级 · 页面标题','商品总览'], ['sectionFont','二级 · 分区标题','价格雷达'], ['bodyFont','三级 · 正文','查看商品的当前报价'],
];
const FONT_OPTIONS = FONTS.map(([value,label]) => ({value,label}));
const PAIRINGS = [
  ['原版','original','original','original'], ['简明','space','system','system'],
  ['书刊','song','song','system'], ['手记','kai','system','kai'],
];
const EFFECTS = [
  ['iconMotion','图标描线','图标绘制、旋转与信标动画',Satellite],
  ['buttonMotion','按钮反馈','蓄能、按压与滑块过渡',Zap],
  ['pointerMotion','指针跟随','标题视差、卡片光轨与定位线',Eye],
];
const selectedName = (list, value) => list.find(([id]) => value === id)?.[1];

function Choices({label, options, value, select, className = '', draw}) {
  return <div className={`ap-choices ${className}`} role="group" aria-label={label}>
    {options.map(([id, name, Icon]) => <button key={id} type="button" aria-pressed={id === value}
      onClick={() => select(id)}>{draw ? draw(id) : Icon && <Icon size={16}/>}<span>{name}</span></button>)}
  </div>;
}

function Block({title, value, children}) {
  return <section className="ap-block"><div className="ap-block-title"><h3>{title}</h3>{value && <small>{value}</small>}</div>{children}</section>;
}

function Toggle({title, hint, on, change, disabled, icon:Icon}) {
  return <div className="ap-toggle"><Icon size={18}/><div><b>{title}</b>{hint && <small>{hint}</small>}</div>
    <AtlasSwitch label={title} checked={on} onChange={change} disabled={disabled}/></div>;
}

// Small, original contour swatches. One click previews a whole palette, never the user's lighting mode.
function PaletteStrip({value, preview}) {
  const match = PALETTES.find(([,colors]) => matchesAppearance(value,colors));
  return <Block title="配色方案" value={match ? '联动色调、纹理与装饰' : '自定义'}>
    <div className="ap-pairs ap-palettes" role="group" aria-label="配色方案">
      {PALETTES.map(([name,colors],index) => <button type="button" key={name} aria-pressed={name === match?.[0]}
        onClick={() => preview(colors)}>
        <svg viewBox="0 0 100 32" data-tone={colors.tone} aria-hidden="true" preserveAspectRatio="xMidYMid slice"
          style={{color:ACCENTS.find(([id]) => id === colors.accent)[2]}}>
          <circle cx={[70,31,64,77][index]} cy={[13,14,16,12][index]} r="7" fill="currentColor"/>
          <g stroke="currentColor" fill="none" strokeWidth=".8">
            {Array.from({length:8},(_,n) => <path key={n} opacity={.85-n*.07}
              d={`M-4 ${15+n*2}Q24 ${[5,48,25,1][index]-n} 48 ${22+n}T105 ${[18,8,30,24][index]+n*2}`}/>)}
          </g>
        </svg><span>{name}</span>
      </button>)}
    </div>
  </Block>;
}

function ColorPage({value, set, theme, preview}) {
  return <>
    <Block title="外观模式" value={value.mode === 'system' ? `系统当前为${theme === 'dark' ? '深色' : '浅色'}` : null}>
      <Choices label="外观模式" className="ap-modes" options={MODES} value={value.mode} select={set('mode')}/>
    </Block>
    <PaletteStrip value={value} preview={preview}/>
    <Block title="强调色" value={selectedName(ACCENTS,value.accent)}>
      <div className="ap-swatches" role="group" aria-label="强调色">
        {ACCENTS.map(([id,name,color]) => <button type="button" key={id} style={{'--swatch':color}} aria-label={name}
          aria-pressed={value.accent === id} onClick={() => set('accent')(id)}>
          <span>{value.accent === id && <Check size={16}/>}</span></button>)}
      </div>
    </Block>
    <Block title="背景色调" value={theme === 'dark' ? '已适配深色' : null}>
      <Choices label="背景色调" value={value.tone} options={TONES} select={set('tone')} className="ap-samples ap-tones"
        draw={id => <i data-tone={id}/>}/>
    </Block>
    <Block title="背景纹理">
      <Choices label="背景纹理" value={value.pattern} options={PATTERNS} select={set('pattern')} className="ap-samples ap-patterns"
        draw={id => <i data-pattern={id}/>}/>
    </Block>
    <Block title="页首装饰" value="工作区页首与侧栏">
      <Choices label="页首装饰" options={DECORATIONS} value={value.decoration} select={set('decoration')} className="ap-motifs"
        draw={id => <svg viewBox="0 0 36 20" width="34" height="20" fill="none" stroke="currentColor" aria-hidden="true">
          {id === 'orbit' ? <><ellipse cx="18" cy="10" rx="15" ry="6" transform="rotate(-16 18 10)"/><circle cx="18" cy="10" r="7"/><circle cx="25" cy="3" r="2" fill="currentColor"/></>
          : id === 'contour' ? [0,4,8].map(y => <path key={y} d={`M1 ${10+y} Q8 ${-4+y} 18 ${6+y} T35 ${4+y}`}/>)
          : <path d="M3 8V3h6M33 12v5h-6"/>}
        </svg>}/>
    </Block>
  </>;
}

function TypePage({value, set, preview}) {
  const match = PAIRINGS.find(([,a,b,c]) => a === value.titleFont && b === value.sectionFont && c === value.bodyFont);
  return <>
    <Block title="字体搭配" value={match ? match[0] : '自定义'}>
      <div className="ap-pairs" role="group" aria-label="字体搭配">
        {PAIRINGS.map(([name,titleFont,sectionFont,bodyFont]) => <button type="button" key={name} aria-pressed={name === match?.[0]}
          onClick={() => preview({titleFont,sectionFont,bodyFont})}>
          <b aria-hidden="true" style={{fontFamily:`var(--face-${titleFont},var(--atlas-face))`}}>字 Aa</b>{name}</button>)}
      </div>
    </Block>
    <section className="ap-fonts" aria-label="分级字体">
      {TYPOGRAPHY.map(([key,label,sample]) => <div key={key}>
        <div><small>{label}</small><span>{sample}</span></div>
        <AtlasSelect label={label} options={FONT_OPTIONS} value={value[key]} onChange={set(key)}/>
      </div>)}
    </section>
    <Block title="正文字号" value="金额和代码保留等宽">
      <Choices label="正文字号" options={SIZES} value={value.typeSize} select={set('typeSize')}/>
    </Block>
    <p className="ap-note">中文字体优先使用设备已安装的字库，缺少时自动使用系统字体。</p>
  </>;
}

function LayoutPage({value,set}) {
  return <>
    <Block title="内容密度" value="行距与留白">
      <Choices label="内容密度" options={DENSITY} value={value.density} select={set('density')} className="ap-samples ap-gaps"
        draw={id => <i data-sample={id}><b/><b/><b/></i>}/>
    </Block>
    <Block title="页面边距" value="左右内容留白">
      <Choices label="页面边距" options={GUTTERS} value={value.gutter} select={set('gutter')} className="ap-samples ap-gutters"
        draw={id => <i data-sample={id}><b/><b/></i>}/>
    </Block>
    <Block title="控件轮廓" value="卡片、按钮与输入框">
      <Choices label="控件轮廓" options={CORNERS} value={value.radius} select={set('radius')} className="ap-samples ap-corners"
        draw={id => <i data-sample={id}/>}/>
    </Block>
    <Block title="桌面导航" value="窄屏自动适配">
      <Choices label="桌面导航" options={[[ 'wide','完整侧栏' ],[ 'compact','图标侧栏' ]]} value={value.rail} select={set('rail')} className="ap-samples ap-rails"
        draw={id => <i data-sample={id}><b/></i>}/>
    </Block>
    <Toggle icon={Gauge} title="提前加载页面" hint="在菜单停留或聚焦时预载界面代码，不提前读取数据" on={value.preload === 'intent'}
      change={on => set('preload')(on ? 'intent' : 'click')}/>
  </>;
}

function MotionPage({value, set, reduced, play}) {
  const disabled = reduced || value.motion === 'off';
  return <>
    <Toggle icon={Activity} title="界面动效" hint={reduced ? '系统已启用减少动态效果，当前保持静态' : '关闭后保留操作、状态与焦点提示'}
      on={value.motion === 'on'} change={on => set('motion')(on ? 'on' : 'off')}/>
    <fieldset disabled={disabled}>
      <Block title="页面转场" value={disabled ? '静态' : '点击选项预演'}>
        <Choices label="页面转场" options={TRANSITIONS} value={value.transition} select={id => { set('transition')(id); play(); }}
          className="ap-samples ap-cuts" draw={id => <i data-sample={id}><b/></i>}/>
      </Block>
      <Block title="转场节奏"><Choices label="转场节奏" options={PACE} value={value.pace} select={id => { set('pace')(id); play(); }}/></Block>
      {EFFECTS.map(([key,title,hint,icon]) => <Toggle key={key} icon={icon} title={title} hint={hint} disabled={disabled}
        on={value[key] === 'on'} change={on => set(key)(on ? 'on' : 'off')}/>)}
      <Toggle icon={Layers3} title="骨架流光" hint="关闭后加载时仍保留静态占位" disabled={disabled} on={value.skeleton === 'shimmer'}
        change={on => set('skeleton')(on ? 'shimmer' : 'still')}/>
    </fieldset>
  </>;
}

// D15 · one sample for typography, illustration, texture and the real navigation transition.
const PAGES = {color:ColorPage, type:TypePage, layout:LayoutPage, motion:MotionPage};
export default function ThemeSheets({tab, ...props}) {
  const Page = PAGES[tab];
  return <Page {...props}/>;
}
