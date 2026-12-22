import {motionAllowed} from './appearance.js';
import React, {useEffect, useId, useRef, useState} from 'react';
import {AtlasCharge} from './AtlasActions.jsx';
import {ChevronRight, Home, LockKeyhole, Eye, EyeOff, Search, X, TriangleAlert} from './AtlasGlyphs.jsx';
import './atlasDetails.css';

// D08. The origin stays at the heading; only the tip follows the pointer.
// Work in transform space, outside the React render loop, and release on leave.
export function AtlasLead() {
  const mark = useRef(null);
  useEffect(() => {
    const node = mark.current;
    const panel = node.parentElement;
    let frame = 0;
    let clientX = null;
    function draw() {
      frame = 0;
      const rect = node.getBoundingClientRect();
      const length = clientX === null ? 28 : Math.min(Math.max(42, clientX - rect.left), rect.width - 10);
      node.style.setProperty('--lead-x', `${length}px`);
    }
    function move(x) {
      clientX = x;
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function follow(e) { if (e.pointerType === 'mouse' && motionAllowed('pointer')) move(e.clientX); }
    function rest() { move(null); }
    function focus(e) {
      if (e.target.matches(':focus-visible')) {
        const box = e.target.getBoundingClientRect();
        move(box.left + box.width / 2);
      }
    }
    panel.addEventListener('pointermove', follow);
    panel.addEventListener('pointerleave', rest);
    panel.addEventListener('focusin', focus);
    panel.addEventListener('focusout', rest);
    const resize = new ResizeObserver(rest);
    resize.observe(node);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
      panel.removeEventListener('pointermove', follow);
      panel.removeEventListener('pointerleave', rest);
      panel.removeEventListener('focusin', focus);
      panel.removeEventListener('focusout', rest);
    };
  }, []);
  return <span className="at-lead" ref={mark} aria-hidden="true"><i/><b/></span>;
}

// C06 · a path only contains destinations the user can actually reach.
export function AtlasPath({items}) {
  return <nav className="at-path" aria-label="面包屑导航">
    {items.filter(Boolean).map(({label, onClick}, index) => <React.Fragment key={index}>
      {index > 0 && <ChevronRight size={13}/>}
      {onClick ? <button type="button" onClick={onClick}>{!index && <Home size={15}/>}{label}</button>
        : <span aria-current="page">{label}</span>}
    </React.Fragment>)}
  </nav>;
}

// C025 · local completions only. Arrow keys preview; Enter chooses; IME owns composition.
export function AtlasSuggest({label, placeholder, value, onChange, choices}) {
  const input = useRef(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const hits = [];
  if (open) {
    const needle = value.trim().toLocaleLowerCase('zh-CN');
    for (const title of choices) {
      if (title && !hits.includes(title) && title.toLocaleLowerCase('zh-CN').includes(needle)) hits.push(title);
      if (hits.length === 5) break;
    }
  }
  const visible = !!hits.length;
  const close = () => { setOpen(false); setIndex(-1); };
  const choose = text => { onChange(text); close(); };
  function keyDown(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Enter' && hits[index]) { e.preventDefault(); choose(hits[index]); }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      setOpen(true);
      if (visible) setIndex(i => e.key === 'ArrowDown' ? (i + 1) % hits.length : (i <= 0 ? hits.length : i) - 1);
    }
  }
  return <div className="at-suggest">
    <Search size={16}/>
    <input ref={input} role="combobox" aria-label={label} placeholder={placeholder} value={value}
      aria-autocomplete="list" aria-expanded={visible} aria-controls={id} autoComplete="off"
      aria-activedescendant={hits[index] ? `${id}-${index}` : undefined}
      onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onBlur={close} onKeyDown={keyDown}
      onChange={e=>{setOpen(true); setIndex(-1); onChange(e.target.value);}}/>
    {value && <button type="button" aria-label={`清空${label}`} onClick={()=>{onChange(''); input.current.focus(); close();}}><X size={15}/></button>}
    <div role="listbox" id={id} aria-label={`${label}建议`} hidden={!visible}>
      {hits.map((text, i) => <button type="button" role="option" key={text} tabIndex={-1} id={`${id}-${i}`}
        aria-selected={index === i} onMouseDown={e=>e.preventDefault()} onMouseEnter={()=>setIndex(i)}
        onClick={()=>choose(text)}>{text}</button>)}
    </div>
  </div>;
}

// C021 · keep the input mounted, including its cursor and autofill context.
export function AtlasPassword({visible, onToggle, ...inputProps}) {
  return <div className="at-password"><LockKeyhole size={16}/>
    <input {...inputProps} type={visible ? 'text' : 'password'}/>
    <button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} aria-pressed={visible}
      onClick={onToggle}>{visible ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
  </div>;
}

// C047 / modal. The default action and Escape always cancel. The caller owns the data.
export function AtlasConfirm({open, title, description, confirmText, onCancel, onConfirm, compact = false}) {
  const box = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = box.current;
    if (!open) return;
    dialog.showModal();
    dialog.querySelector('[data-cancel]').focus();
    return () => dialog.close();
  }, [open]);
  return <dialog ref={box} className="at-confirm" data-compact={compact} aria-labelledby={id} aria-describedby={`${id}-text`}
    onCancel={e=>{e.preventDefault(); onCancel();}} onClick={e=>{if(e.target===box.current) onCancel();}}>
    <div><header><TriangleAlert size={19}/><h2 id={id}>{title}</h2>
      <button type="button" aria-label="关闭确认" onClick={onCancel}><X size={17}/></button></header>
      <p id={`${id}-text`}>{description}</p>
      <footer><button type="button" className="at-confirm-cancel" data-cancel onClick={onCancel}>取消</button>
        <AtlasCharge className="at-confirm-action" onClick={onConfirm}>{confirmText}</AtlasCharge></footer>
    </div>
  </dialog>;
}
