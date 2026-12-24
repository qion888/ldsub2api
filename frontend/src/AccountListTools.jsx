import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import {AtlasCharge, AtlasCheckbox, AtlasLead, AtlasSwitch, Filament} from './atlas.js';
import {Layers3, RefreshCw, RotateCcw, Search, X} from './AtlasGlyphs.jsx';
import {toggleKeys} from './accountLists.js';
import './accountLists.css';

// A local selection is never persisted, sent upstream or used as a write target.
export function useAccountSelection(available, scope = '') {
  const [selected, select] = useState(() => new Set());
  const [only, setOnly] = useState(false);
  useLayoutEffect(() => { select(new Set()); setOnly(false); }, [scope]);
  useLayoutEffect(() => {
    const valid = new Set(available);
    select(previous => {
      const next = new Set([...previous].filter(key => valid.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [available]);
  useLayoutEffect(() => { if (!selected.size) setOnly(false); }, [selected]);
  return {selected, only: only && selected.size > 0, setOnly,
    clear: () => select(new Set()), toggle: keys => select(prev => toggleKeys(prev, keys))};
}

export function AccountHeader({icon: Icon, title, total, summary, search, inputRef, onSearch, searchLabel,
  refreshLabel, onRefresh, loading, disabled, queryControls, extra, reset, dirty, advanced, localLabel, children}) {
  const clear = () => { onSearch(''); inputRef.current?.focus(); };
  return <div className="al-top">
    <AtlasLead/>
    <Filament frame={false} className="al-head">
      <div className="al-caption"><Icon size={19}/><h2>{title}</h2><b>{total ?? '—'}</b>
        <span role="status">{summary}</span>
      </div>
      <div className="al-tools">
        <div className="al-search">
          <Search size={16}/><input ref={inputRef} type="search" spellCheck={false} autoComplete="off" maxLength={100}
            value={search} aria-label={searchLabel} placeholder={searchLabel} onChange={e => onSearch(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' && search && !e.nativeEvent.isComposing) {
                e.preventDefault(); e.stopPropagation(); clear();
              }
            }}/>
          {search && <button type="button" aria-label="清空搜索" onClick={clear}><X size={15}/></button>}
        </div>
        {queryControls && <div className="al-query">{queryControls}</div>}
        <AtlasCharge className="al-refresh" aria-label={refreshLabel} onClick={onRefresh} disabled={disabled || loading} aria-busy={loading}>
          <RefreshCw size={15} className={loading ? 'spin' : ''}/>{loading ? '读取中' : '刷新'}
        </AtlasCharge>{extra}
      </div>
      {localLabel && <div className="al-local-label">{localLabel}</div>}
      <div className="al-filters">
        {children}
        <button type="button" className="al-reset" onClick={reset} disabled={!dirty} aria-label="重置筛选和排序">
          <RotateCcw size={14}/><span>重置</span>
        </button>
      </div>
      {advanced}
    </Filament>
    <span aria-hidden="true" className="atlas-frame-corner tr"/>
  </div>;
}

export function AccountSelection({keys, selection, onInspect, onOnly, onClear, disabled, action, children}) {
  const {selected, only} = selection;
  const count = keys.filter(key => selected.has(key)).length;
  const all = count > 0 && count === keys.length;
  return <div className="al-scope" data-selected={!!selected.size}>
    <label><AtlasCheckbox label="全选当前页可见账号" checked={all} mixed={count > 0 && !all}
      disabled={disabled || !keys.length} onChange={() => selection.toggle(keys)}/>
      <span role="status">{selected.size ? `已选 ${selected.size}` : '本页全选'}</span>
    </label>
    <div className="al-secondary">{selected.size ? <>
      <button type="button" aria-pressed={only} className="al-link" onClick={onOnly}>只看已选</button>
      <button type="button" className="al-link" onClick={onInspect}><Layers3 size={14}/>{selected.size > 1 ? '对比' : '查看'}</button>
      <button type="button" className="al-link" onClick={onClear} aria-label="取消全部选择"><X size={14}/>取消</button>
    </> : children}</div>
    {action}
  </div>;
}

// Snapshot of display strings only. Comparison never issues a second per-account request.
export function AccountInspector({records, onClose, title, icon: Icon = Layers3}) {
  const ref = useRef(null);
  const titleId = useId();
  const [differences, setDifferences] = useState(false);
  const multiple = records.length > 1;
  const fields = Object.keys(records[0].fields).filter(field => !differences ||
    records.some(row => row.fields[field] !== records[0].fields[field]));
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="al-inspector" ref={ref} aria-labelledby={titleId} data-multiple={multiple}
    onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}>
    <div>
      <header><Icon size={18}/><h2 id={titleId}>{title || (multiple ? `账号对比 · ${records.length}` : '账号明细')}</h2>
        <button type="button" className="al-link" aria-label={`关闭${title || '账号明细'}`} onClick={onClose}><X size={18}/></button>
      </header>
      {multiple && <div className="al-diff"><span>只看差异</span>
        <AtlasSwitch label="只看差异" checked={differences} onChange={() => setDifferences(!differences)}/>
      </div>}
      <div className="al-compare" role="region" tabIndex={0} aria-label="账号字段对照">
        <table><thead><tr><th scope="col">账号</th>{records.map(row => <th key={row.key} scope="col">{row.title}</th>)}</tr></thead>
          <tbody>{fields.map(field => <tr key={field}><th scope="row">{field}</th>
            {records.map(row => <td key={row.key}>{row.fields[field] ?? '—'}</td>)}</tr>)}</tbody>
        </table>
        {!fields.length && <p role="status">所选账号的展示字段一致。</p>}
      </div>
    </div>
  </dialog>;
}
