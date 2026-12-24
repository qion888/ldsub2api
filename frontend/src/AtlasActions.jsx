import React from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight, ChevronDown, LoaderCircle, MoreHorizontal} from './AtlasGlyphs.jsx';
import {popupTarget, watchPopup} from './atlasPopup.js';
import './atlasActions.css';

function preventRepeat(event) {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
}

// C001: :active starts both rails on press. Only the visual state outlives a tap;
// native click remains the single activation path, including keyboard and submit.
export const AtlasCharge = React.forwardRef(function AtlasCharge({
  children, className = '', type = 'button', disabled, loading = false,
  onClick, onKeyDown, ...props
}, ref) {
  const [charged, setCharged] = React.useState(false);
  const reset = React.useRef(null);
  React.useEffect(() => () => clearTimeout(reset.current), []);

  function activate(event) {
    if (disabled || loading) return;
    clearTimeout(reset.current);
    setCharged(true);
    reset.current = setTimeout(() => setCharged(false), 480);
    onClick?.(event);
  }

  return <button {...props} ref={ref} type={type} className={`atlas-action atlas-charge ${className}`}
    disabled={disabled || loading} aria-busy={loading || props['aria-busy']}
    data-charged={charged || loading || undefined} onClick={activate}
    onKeyDown={event => { onKeyDown?.(event); preventRepeat(event); }}>
    {children}
    {loading ? <LoaderCircle className="atlas-charge-loader" /> : <ArrowRight className="atlas-charge-arrow" />}
    <i aria-hidden="true" className="atlas-charge-rail" />
    <i aria-hidden="true" className="atlas-charge-rail" />
  </button>;
});

const enabledButtons = root => Array.from(root.querySelectorAll(':scope > button:enabled'));

function stepAction(event, horizontal = false) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const previous = horizontal ? 'ArrowLeft' : 'ArrowUp';
  const next = horizontal ? 'ArrowRight' : 'ArrowDown';
  const {key} = event;
  if (![previous, next, 'Home', 'End'].includes(key)) return;
  event.preventDefault();
  event.stopPropagation();
  const buttons = enabledButtons(event.currentTarget);
  if (!buttons.length) return;
  const index = buttons.indexOf(event.target);
  const step = key === previous ? -1 : 1;
  const target = key === 'Home' ? buttons[0] : key === 'End' ? buttons.at(-1)
    : buttons[(index + step + buttons.length) % buttons.length];
  target.focus();
  if (horizontal) target.click();
}

// C04: one tab stop, even when the controlled value is missing or disabled.
export function AtlasToolbar({label, value, options, onChange, className = ''}) {
  const active = options.find(option => !option.disabled && option.value === value);
  const tabStop = active ?? options.find(option => !option.disabled);
  return <div className={`atlas-toolbar ${className}`} role="toolbar" aria-label={label}
    onKeyDown={event => stepAction(event, true)}>
    {options.map(option => (
      <button className="atlas-action" type="button" key={option.value} disabled={option.disabled}
        aria-label={option.label} aria-pressed={option.value === value} tabIndex={option === tabStop ? 0 : -1}
        onClick={option.value === value ? undefined : () => onChange(option.value)}>
        {option.icon}
      </button>
    ))}
  </div>;
}

function tabFromTrigger(event, {anchor, dialog}) {
  // Outside a dialog the browser continues Tab from the restored trigger.
  if (!dialog) return;
  event.preventDefault();
  const stops = Array.from(dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]'))
    .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[inert]') && node.getClientRects().length);
  const index = stops.indexOf(anchor);
  if (index < 0) return;
  stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
}

export function AtlasMore({label = '更多操作', items = [], disabled, iconOnly = false, compact = false, className = ''}) {
  const id = React.useId();
  const panel = React.useRef(null);
  const [menu, setMenu] = React.useState(null);
  const blocked = disabled || !items.length;
  const dismiss = React.useCallback((restore = true) => {
    setMenu(null);
    if (restore) menu?.anchor.focus({preventScroll: true});
  }, [menu]);

  React.useLayoutEffect(() => {
    if (!menu) return;
    if (blocked) return dismiss(false);
    const stop = watchPopup(menu, panel.current, dismiss);
    (enabledButtons(panel.current).at(menu.last ? -1 : 0) ?? panel.current).focus();
    return stop;
  }, [menu, blocked, dismiss]);

  function triggerKey(event) {
    preventRepeat(event);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setMenu(popupTarget(event.currentTarget, event.key === 'ArrowUp'));
    } else if (menu && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }

  function menuKey(event) {
    preventRepeat(event);
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.stopPropagation();
      if (event.key === 'Escape') event.preventDefault();
      dismiss();
      if (event.key === 'Tab') tabFromTrigger(event, menu);
    } else stepAction(event);
  }

  return <>
    <button type="button" className={`atlas-action atlas-more ${className}`} disabled={blocked}
      data-icon-only={iconOnly || undefined} data-compact={(!iconOnly && compact) || undefined}
      aria-label={label} aria-haspopup="menu" aria-expanded={!!menu} aria-controls={menu ? id : undefined}
      onKeyDown={triggerKey} onClick={event => {
        event.stopPropagation();
        if (menu) dismiss();
        else setMenu(popupTarget(event.currentTarget, false));
      }}>
      {!iconOnly && !compact && label}
      {iconOnly ? <MoreHorizontal /> : <ChevronDown size={16} />}
    </button>
    {menu && !blocked && createPortal(
      <div ref={panel} id={id} role="menu" aria-label={label} tabIndex={-1}
        className="atlas atlas-more-menu" data-atlas-popover="true" popover="manual"
        onKeyDownCapture={menuKey} onClick={event => event.stopPropagation()}>
        {items.map(({label: text, icon, onClick, disabled: unavailable, danger}, index) => (
          <button type="button" key={`${text}-${index}`} className="atlas-action" role="menuitem"
            disabled={unavailable} data-danger={danger || undefined} tabIndex={-1}
            onClick={event => { dismiss(); onClick?.(event); }}>
            {icon}<span>{text}</span>
          </button>
        ))}
      </div>, menu.host
    )}
  </>;
}

// C08: the label names the standalone control, without duplicating row text.
export function AtlasSwitch({label, checked, onChange, disabled, className = ''}) {
  return <button type="button" className={`atlas-action atlas-switch ${className}`}
    role="switch" aria-label={label} aria-checked={!!checked} disabled={disabled}
    onKeyDown={preventRepeat} onClick={() => onChange(!checked)}>
    <span aria-hidden="true"><i /></span>
  </button>;
}
