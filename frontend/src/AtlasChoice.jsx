import React, {useCallback, useId, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Check, ChevronDown, Minus} from './AtlasGlyphs.jsx';
import {popupTarget, watchPopup} from './atlasPopup.js';
import './atlasChoice.css';

// D11 · The selected value belongs to the parent. The moving plane is a preview,
// never a request to update the watch interval. Keep DOM focus on the trigger.
export function AtlasSelect({id, label, value, options, onChange, disabled, icon, className = '', description, ...triggerProps}) {
  const listId = useId();
  const list = useRef(null);
  const [popup, setPopup] = useState(null);
  const [preview, setPreview] = useState(null);
  const pointer = useRef(false);
  const search = useRef({text:'', time:0});
  const selected = options.findIndex(opt => opt.value === value);
  const first = options.findIndex(opt => !opt.disabled);
  const initial = selected >= 0 && !options[selected].disabled ? selected : first;
  const blocked = disabled || first < 0;
  const open = !!popup && !blocked;
  const index = options.findIndex(opt => opt.value === preview && !opt.disabled);
  const active = index < 0 ? initial : index;
  const dismiss = useCallback(() => {
    search.current.text = '';
    setPopup(null);
  }, []);

  useLayoutEffect(() => {
    if (!popup) return;
    if (blocked) return dismiss();
    return watchPopup(popup, list.current, dismiss, {maxHeight:332, maxWidth:380});
  }, [popup, blocked, dismiss]);

  useLayoutEffect(() => {
    if (!open) return;
    const panel = list.current;
    const sync = () => {
      const row = panel.querySelector('[data-current]');
      if (!row) return;
      const top = row.offsetTop, height = row.offsetHeight;
      panel.style.setProperty('--choice-y', `${top}px`);
      panel.style.setProperty('--choice-h', `${height}px`);
      // A mouse passing across a partially visible row must not scroll the menu.
      if (pointer.current) return;
      const room = panel.clientHeight - 12;
      if (top < panel.scrollTop || height > room) panel.scrollTop = top;
      else if (top + height > panel.scrollTop + room) panel.scrollTop = top + height - room;
    };
    sync();
    const resize = new ResizeObserver(sync);
    resize.observe(panel.firstElementChild);
    resize.observe(panel);
    return () => resize.disconnect();
  }, [open, active]);

  function point(i, hover = false) {
    pointer.current = hover;
    setPreview(options[i].value);
  }
  function show(anchor, i = initial) {
    anchor.focus({preventScroll:true});
    point(i);
    setPopup(popupTarget(anchor));
  }
  function choose(i) {
    if (!open || options[i].disabled) return;
    dismiss();
    popup.anchor.focus({preventScroll:true});
    if (i !== selected) onChange(options[i].value);
  }
  function keyDown(e) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey) return;
    const key = e.key;
    if (key === 'Tab') { dismiss(); return; }
    if (key === 'Escape' && !open) return;
    // Keep quick letter/number navigation for long native-select replacements.
    if (key.length === 1 && key !== ' ' && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      const text = (e.timeStamp - search.current.time < 650 ? search.current.text : '') + key.toLowerCase();
      search.current = {text, time:e.timeStamp};
      const match = options.findIndex(opt => !opt.disabled && String(opt.label).toLowerCase().startsWith(text));
      if (match >= 0) open ? point(match) : show(e.currentTarget, match);
      return;
    }
    if (!['Escape','Enter',' ','ArrowUp','ArrowDown','Home','End'].includes(key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (key === 'Escape') return dismiss();
    if (key === 'Enter' || key === ' ') {
      if (!e.repeat) open ? choose(active) : show(e.currentTarget);
      return;
    }
    let next = initial;
    if (key === 'Home') next = first;
    else if (key === 'End') next = options.findLastIndex(opt => !opt.disabled);
    else if (open) {
      const delta = key === 'ArrowDown' ? 1 : -1;
      next = active + delta;
      while (options[next]?.disabled) next += delta;
      if (!options[next]) return;
    }
    open ? point(next) : show(e.currentTarget, next);
  }

  return <>
    <button {...triggerProps} type="button" id={id} className={`atlas-choice ${className}`} role="combobox" disabled={blocked}
      aria-haspopup="listbox" aria-expanded={open} aria-label={label} aria-description={description}
      aria-controls={open ? listId : undefined} aria-activedescendant={open ? `${listId}-${active}` : undefined}
      onKeyDown={keyDown} onClick={event => { event.stopPropagation(); open ? dismiss() : show(event.currentTarget); }}>
      {icon}<span>{options[selected]?.label ?? '请选择'}</span><ChevronDown className="at-choice-arrow" size={14}/>
    </button>
    {open && createPortal(<div ref={list} id={listId} className="atlas-choice-list" role="listbox" popover="manual"
      data-atlas-popover="true" aria-label={label} onMouseDown={e => e.preventDefault()} onClick={e => e.stopPropagation()}>
      <div className="at-choice-track" role="presentation" data-icons={options.some(opt => opt.icon) || undefined}>
        <i aria-hidden="true"/>
        {options.map((opt, i) => <div key={opt.value} id={`${listId}-${i}`} role="option" aria-selected={i === selected}
          aria-disabled={opt.disabled || undefined} data-current={i === active || undefined}
          onPointerMove={e => { if (!opt.disabled && e.pointerType !== 'touch' && active !== i) point(i, true); }}
          onClick={() => choose(i)}>
          {opt.icon && <span className="at-choice-symbol" aria-hidden="true">{opt.icon}</span>}
          <span className="at-choice-label">{opt.label}</span>
          {opt.detail != null && <small>{opt.detail}</small>}
          {i === selected && <Check size={15}/>}
        </div>)}
      </div>
    </div>, popup.host)}
  </>;
}

// D12 · Preserve the native focus, Space key and mixed checkbox state.
export function AtlasCheckbox({label, checked, mixed = false, onChange, disabled, className = ''}) {
  const input = useRef(null);
  useLayoutEffect(() => { input.current.indeterminate = mixed; }, [mixed]);
  return <span className={`atlas-tick ${className}`} onClick={e => e.stopPropagation()}>
    <input ref={input} type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={onChange}/>
    <i aria-hidden="true">{mixed ? <Minus size={13}/> : <Check size={13}/>}</i>
  </span>;
}
