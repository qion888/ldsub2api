import React, {useLayoutEffect, useRef, useState} from 'react';
import {AtlasCharge} from './AtlasActions.jsx';
import {AtlasSelect} from './AtlasChoice.jsx';
import {AtlasLead} from './AtlasDetails.jsx';
import {ArrowUpRight, Check, Clipboard, Link2, Package, ShieldCheck, X} from './AtlasGlyphs.jsx';
import {money} from './productCatalog.js';
import './checkoutReview.css';

// Address text remains selectable even when clipboard access is unavailable.
function ReviewAddress({label, url}) {
  const [copyStatus, setCopyStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }
  return <div className="cr-address">
    <div className="cr-address-head"><span><Link2 size={14}/>{label}</span>
      <button type="button" disabled={!url} aria-label={`复制${label}`} onClick={copy}>
        {copyStatus === 'copied' ? <Check size={14}/> : <Clipboard size={14}/>}{copyStatus === 'copied' ? '已复制' : '复制地址'}
      </button>
    </div>
    {url ? <a className="cr-address-url" href={url} target="_blank" rel="noreferrer">{url}<ArrowUpRight size={14}/></a>
      : <span className="cr-address-missing">暂未提供地址</span>}
    {copyStatus && <p className="cr-copy-status" role="status">{copyStatus === 'copied' ? `${label}已复制` : '无法访问剪贴板，请选择上方完整地址手动复制'}</p>}
  </div>;
}

// The review belongs to this order only. No remembered channel or password is edited here.
export default function CheckoutReview({review, placing, onCancel, onConfirm}) {
  const box = useRef(null);
  const [channel, setChannel] = useState(review.channelId);
  const {items:[item], channels, reason, draft, order, error, returnTo} = review;
  const selected = channels.find(option => option.value === channel);
  const contact = draft.contact;
  const masked = contact.length > 4 ? `${contact.slice(0,2)}•••${contact.slice(-2)}` : '••••';
  useLayoutEffect(() => {
    const dialog = box.current;
    dialog.showModal();
    dialog.querySelector('h2').focus({preventScroll:true});
    return () => {
      dialog.close();
      if (returnTo?.isConnected) returnTo.focus({preventScroll:true});
    };
  }, [returnTo]);
  return <dialog className="checkout-review" ref={box} aria-label="购买确认"
    onCancel={event => { event.preventDefault(); if (!placing) onCancel(); }}
    onClick={event => { if (event.target === box.current && !placing) onCancel(); }}>
    <div className="cr-paper">
      <AtlasLead/>
      <header><div><small lang="en">ORDER / {order ? 'PAYMENT' : 'REVIEW'}</small>
        <h2 tabIndex={-1}>{order ? '支付链接已准备' : placing ? '正在创建订单' : '核对订单信息'}</h2></div>
        <button type="button" aria-label="关闭购买确认" disabled={placing} onClick={onCancel}><X size={19}/></button>
      </header>
      <section className="cr-product">
        <span>{review.shop} · #{item.watch_id}</span>
        <strong>{item.title}</strong>
        <div className="cr-product-meta"><span>商品单价 × 数量</span><b>{money(item.unit_price)} × {item.quantity} 件</b></div>
      </section>
      <ReviewAddress key={`product:${item.official_url}`} label="商品地址" url={item.official_url}/>
      <div className="cr-row"><span>联系方式</span><b>{masked}</b></div>
      {draft.coupon_code && <div className="cr-row"><span>优惠券</span><b>{item.coupon_supported === false ? '此商品不支持' : '已填写，优惠以官方结算为准'}</b></div>}
      {channels.length > 0 && <div className="cr-row"><span>支付渠道</span>
        <AtlasSelect label="支付渠道" value={channel} disabled={placing || !!order} options={channels} onChange={setChannel}/>
      </div>}
      {!selected && !reason && <p>店铺不支持当前默认支付方式，请选择本次渠道。</p>}
      {order && <div className="cr-order"><span>官方订单 · {order.trade_no}</span><p>{order.notice}</p>
        <ReviewAddress key={`payment:${order.payment_url}`} label="支付地址" url={order.payment_url}/>
        <a className="cr-payment-open" href={order.payment_url} target="_blank" rel="noreferrer"><ArrowUpRight size={15}/>打开支付链接</a></div>}
      <div className="cr-row cr-total"><span>{order ? '官方订单金额' : '本次小计'}</span><strong>{money(order?.amount ?? review.total)}</strong></div>
      {reason || error ? <p role="alert">{reason || error}</p> : <p><ShieldCheck size={16}/>{review.notice}</p>}
      <footer>
        <button type="button" disabled={placing} onClick={onCancel}>{order ? '关闭' : '返回修改'}</button>
        {!order && <AtlasCharge disabled={!selected || !!reason} loading={placing} onClick={() => onConfirm(channel)}>
          <Package size={16}/>{placing ? '正在创建订单' : '创建订单并打开支付页'}
        </AtlasCharge>}
      </footer>
    </div>
  </dialog>;
}
