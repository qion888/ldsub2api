import React from 'react';
import {Minus, Plus, ShoppingBag, ShieldCheck, Trash2} from './AtlasGlyphs.jsx';
import {AtlasCharge} from './AtlasActions.jsx';
import PurchaseFields, {PurchaseTarget} from './PurchaseFields.jsx';
import {itemStock, money} from './productCatalog.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import './catalogReceipt.css';

function ReceiptLine({item, watchId, quantity, price, minimum, setQuantity, remove, onDetail}) {
  const name = item?.latest?.title || item?.name || `商品 #${watchId}`;
  const stock = itemStock(item);
  const status = !item || stock.key === 'off' ? '已失效' : stock.key === 'out' ? '缺货' : '';
  const locked = !item || minimum > 99;

  return <li>
    {item ? <button type="button" className="receipt-name" aria-label={`查看商品详情：${name}`}
      onClick={event => onDetail(watchId, event)}>{name}</button> : <span className="receipt-name">{name}</span>}
    <button type="button" className="receipt-remove" aria-label={`从购物清单移除：${name}`}
      onClick={event => remove(watchId, event)}><Trash2 size={15}/></button>
    <div className="receipt-unit">
      {price === null ? '无报价' : money(price)}
      {status && <small>{status}</small>}
      {minimum > 1 && <small data-invalid={quantity < minimum || locked}>{minimum} 件起购</small>}
    </div>
    <div className="receipt-step" role="group" aria-label={`${name} 数量`}>
      <button type="button" aria-label={`减少数量：${name}`} disabled={locked || quantity <= minimum}
        onClick={() => setQuantity(watchId, Math.min(99, quantity - 1))}><Minus size={14}/></button>
      <output aria-label={`${name} 件数`}>{quantity}</output>
      <button type="button" aria-label={`增加数量：${name}`} disabled={locked || quantity >= 99}
        onClick={() => setQuantity(watchId, Math.max(minimum, quantity + 1))}><Plus size={14}/></button>
    </div>
  </li>;
}

// The official order endpoint accepts multiple units of ONE product. Never split
// a cart into orders automatically or discard the items that aren't being reviewed.
function ReceiptCheckout({lines, line, onChoose, profile, reviewing, onReview}) {
  const multi = lines.length > 1;
  const requiresPassword = !!line?.item?.latest?.query_password_required;
  const valid = line?.valid;
  function review(event) {
    event.preventDefault();
    if (!valid || reviewing) return;
    onReview(line, event.nativeEvent.submitter);
  }
  return <form className="receipt-checkout" onSubmit={review} aria-label="购物清单购买配置">
    <PurchaseTarget lines={lines} line={line} onChange={onChoose}/>
    <PurchaseFields profile={profile} requiresPassword={requiresPassword} compact/>
    {line && !valid && <p className="receipt-blocked" role="status">请先检查库存、报价和起购数量</p>}
    <AtlasCharge type="submit" disabled={!valid} loading={reviewing}>
      <ShieldCheck size={16}/>{reviewing ? '正在核对' : multi && valid ? `核对 · ${money(line.price * line.quantity)}` : '核对订单'}
    </AtlasCharge>
    <small className="receipt-hint">确认订单后再打开官方支付页</small>
  </form>;
}

export default function CatalogReceipt({lines, line, onChoose, totalCart, estimatedTotal, setQuantity, onRemove, onReview, onDetail, profile, reviewing}) {
  const heading = React.useRef(null);
  const quoted = lines.filter(line => line.price !== null).length;

  function remove(watchId, event) {
    const row = event.currentTarget.closest('li');
    const sibling = row.nextElementSibling || row.previousElementSibling;
    (sibling?.querySelector('button:enabled') || heading.current).focus();
    onRemove(watchId);
  }

  return <section className="catalog-receipt" aria-label="购物清单">
    <div className="receipt-head">
      <h2 ref={heading} tabIndex={-1}>购物清单<small lang="en">SHOPPING LIST</small></h2>
      <span aria-live="polite" aria-atomic="true">{totalCart} 件</span>
    </div>
    {!lines.length ? <div className="receipt-empty">
      <AtlasBlank kind="cart" size={152}/>
      <ShoppingBag size={25}/>
      <strong>清单还是空的</strong>
      <span>点击商品旁的购物袋图标加入</span>
    </div> : <>
      <ul aria-label="已选商品">
        {lines.map(line => <ReceiptLine key={line.watchId} {...line} setQuantity={setQuantity}
          remove={remove} onDetail={onDetail}/>)}
      </ul>
      <div className="receipt-stub">
        <div className="receipt-total">预估合计<strong>{quoted ? money(estimatedTotal) : '无报价'}</strong></div>
        {quoted > 0 && quoted < lines.length && <small>合计仅含有报价的商品</small>}
        <ReceiptCheckout lines={lines} line={line} onChoose={onChoose} profile={profile}
          reviewing={reviewing} onReview={onReview}/>
      </div>
    </>}
  </section>;
}
