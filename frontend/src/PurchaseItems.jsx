import React from 'react';
import {Minus, Plus, X} from './AtlasGlyphs.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {money} from './productCatalog.js';
import './purchaseItems.css';

function ItemButton({label, className = '', children, ...props}) {
  return (
    <button type="button" className={`pi-button tooltip-anchor ${className}`}
      aria-label={label} data-tooltip={label} data-tooltip-placement="left" {...props}>
      {children}
    </button>
  );
}

export default function PurchaseItems({items, cart, setCart, setQuantity}) {
  return (
    <div className="cart-items purchase-items">
      {!cart.length ? (
        <div className="cart-empty"><AtlasBlank kind="cart" size={88}/><span>从监控列表加入商品</span></div>
      ) : cart.map(entry => {
        const item = items.find(candidate => candidate.id === entry.watch_id);
        if (!item) return null;
        const minimum = Math.max(1, Number(item.latest?.limit_count || 1));
        const title = item.latest?.title || item.name;
        return (
          <div className="pi-row" role="group" aria-label={title} key={entry.watch_id}>
            <strong className="pi-title">{title}</strong>
            <span className="pi-price">{money(item.latest?.price)}</span>
            <small className="pi-limit">{minimum} 件起购，不限购</small>
            <div className="pi-stepper">
              <ItemButton label="减少数量" disabled={entry.quantity <= minimum}
                onClick={() => setQuantity(entry.watch_id, entry.quantity - 1)}>
                <Minus size={16}/>
              </ItemButton>
              <input className="pi-quantity" type="number" min={minimum} max="99"
                value={entry.quantity} aria-label="购买数量"
                onChange={event => setQuantity(entry.watch_id, event.target.value)}/>
              <ItemButton label="增加数量" disabled={entry.quantity >= 99}
                onClick={() => setQuantity(entry.watch_id, entry.quantity + 1)}>
                <Plus size={16}/>
              </ItemButton>
            </div>
            <ItemButton label="移出清单" className="pi-remove"
              onClick={() => setCart(current => current.filter(value => value.watch_id !== entry.watch_id))}>
              <X size={15}/>
            </ItemButton>
          </div>
        );
      })}
    </div>
  );
}
