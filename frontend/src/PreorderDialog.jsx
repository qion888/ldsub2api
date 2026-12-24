import React, {useId, useLayoutEffect, useRef} from 'react';
import {AtlasCharge, AtlasSwitch} from './AtlasActions.jsx';
import {AtlasLead} from './AtlasDetails.jsx';
import {Clock3, Package, ShieldCheck, TriangleAlert, X} from './AtlasGlyphs.jsx';
import './preorderDialog.css';

// Presentation only: eligibility, quantity bounds and submission stay in main.jsx.
export default function PreorderDialog({draft, checkoutReady, channelId, saving,
  onDraftChange, onQuantityChange, onClose, onSave}) {
  const box = useRef(null);
  const title = useRef(null);
  const backdropDown = useRef(false);
  const titleId = useId();
  const noteId = useId();
  const eligible = entry => entry.sale_status === 'on_sale' && entry.stock !== null && Number(entry.stock) === 0;
  const count = draft.items.filter(eligible).length;
  useLayoutEffect(() => {
    const returnTo = document.activeElement;
    const dialog = box.current;
    dialog.showModal();
    title.current?.focus({preventScroll:true});
    return () => {
      dialog.close();
      if (returnTo?.isConnected) returnTo.focus({preventScroll:true});
    };
  }, []);
  const outside = event => {
    if (event.target !== box.current) return false;
    const rect = box.current.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };
  return <dialog className="preorder-dialog" ref={box} aria-labelledby={titleId} aria-describedby={noteId}
    aria-busy={saving || undefined}
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
    onPointerDown={event => { backdropDown.current = outside(event); }}
    onPointerUp={event => { if (backdropDown.current && outside(event) && !saving) onClose(); backdropDown.current = false; }}
    onPointerCancel={() => { backdropDown.current = false; }}>
    <div className="pd-paper">
      <AtlasLead/>
      <header className="pd-heading">
        <span className="pd-symbol" aria-hidden="true"><Package size={22}/></span>
        <div><small>库存监控 · 自动预购</small><h2 id={titleId} tabIndex={-1} ref={title}>设置自动预购</h2></div>
        <button type="button" className="pd-close" aria-label="关闭自动预购设置" onClick={onClose} disabled={saving}><X size={19}/></button>
      </header>
      <div className="pd-body">
        <section className="pd-settings" aria-label="预购设置">
          <div className="pd-enable"><div><strong>启用自动预购</strong><p>仅监控缺货商品，有货商品不会创建任务。</p></div>
            <AtlasSwitch label="启用自动预购" checked={draft.enabled} disabled={saving}
              onChange={enabled => onDraftChange({...draft, enabled})}/></div>
          <label className="pd-interval"><span><Clock3 size={14}/>库存检查间隔</span><div className="pd-number">
            <input type="number" min="1" max="1440" aria-label="库存检查间隔（分钟）" inputMode="numeric" disabled={saving}
              value={Math.max(1, Math.ceil((Number(draft.interval_seconds) || 60) / 60))}
              onChange={event => onDraftChange({...draft, interval_seconds:Math.max(60, Math.min(86400, (Number(event.target.value) || 1) * 60))})}/>
            <span>分钟</span></div></label>
        </section>
        <div className="pd-list-heading"><h3>预购商品</h3><span>可预购 <b>{count}</b> / {draft.items.length} 项</span></div>
        <ul className="pd-items" aria-label="预购商品列表">{draft.items.map(entry => <li key={entry.watch_id} data-eligible={eligible(entry)}>
          <div className="pd-product"><strong>{entry.title}</strong><small>当前库存：{entry.stock_label}{entry.minimum > 1 ? ` · 最低 ${entry.minimum} 件起购` : ''}</small></div>
          {eligible(entry) ? <label className="pd-quantity"><span>预购数量</span><div className="pd-number">
            <input type="number" min={entry.minimum} max="99" value={entry.quantity} inputMode="numeric" disabled={saving}
              aria-label={`${entry.title}的预购数量`} onChange={event => onQuantityChange(entry.watch_id, event.target.value)}/><span>件</span>
          </div></label> : <span className="pd-reason">{entry.sale_status === 'off_sale' ? '未上架' : entry.stock === null ? '库存未知' : '当前有货'}</span>}
        </li>)}</ul>
        <div className="pd-checkout" data-ready={!!checkoutReady}>
          {checkoutReady ? <ShieldCheck size={17}/> : <TriangleAlert size={17}/>}
          <span>{checkoutReady ? `使用已保存联系方式 · ${Number(channelId) === 4 ? '微信支付' : '支付宝'}` : '请先在购买配置中保存联系方式，再启用预购。'}</span>
        </div>
      </div>
      <footer className="pd-footer">
        <p id={noteId}><Clock3 size={14}/>库存达到预购数量后，只创建一次支付链接。</p>
        <div className="pd-actions"><button type="button" className="pd-cancel" onClick={onClose} disabled={saving}>取消</button>
          <AtlasCharge loading={saving} disabled={!draft.enabled || !checkoutReady || !count} onClick={onSave}>
            {saving ? '正在保存' : '启用预购'}
          </AtlasCharge></div>
      </footer>
    </div>
  </dialog>;
}
