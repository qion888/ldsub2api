import React, {useState} from 'react';
import {channelOptions} from './checkoutModel.js';
import {itemPurchasable, money} from './productCatalog.js';
import {AtlasPassword} from './AtlasDetails.jsx';
import {AtlasSelect} from './AtlasChoice.jsx';
import {ChevronDown, Save, ShieldCheck} from './AtlasGlyphs.jsx';

export const CHECKOUT_STORAGE = [{value:'local', label:'本机数据库'}, {value:'browser', label:'浏览器缓存'}];
// Both surfaces use explicit selection. Never substitute a different SKU for a removed choice.
export function PurchaseTarget({lines, line, onChange}) {
  if (lines.length < 2 && (!lines.length || line)) return null;
  return <div className="receipt-target">
    <span>本次结算 <small>一次一种商品</small></span>
    <AtlasSelect label="本次结算商品" value={line?.watchId ?? null} onChange={onChange}
      options={[{value:null, label:'选择要核对的商品', disabled:true}, ...lines.map(({item,shop,watchId,quantity,price}) => ({
        value:watchId, label:`#${watchId} · ${item?.latest?.title || item?.name || '已失效'} · ${shop}`,
        detail:`× ${quantity}`, disabled:!itemPurchasable(item) || price === null,
      }))]}/>
    {line?.valid && <small>{line.shop} · {line.quantity} 件 · {money(line.price * line.quantity)}</small>}
  </div>;
}

// Both shopping surfaces edit the same draft. Password visibility is local to this mount.
export default function PurchaseFields({profile, requiresPassword, compact = false}) {
  const {contact, setContact, saveCheckout, queryPassword, setQueryPassword, paymentChannel, setPaymentChannel,
    couponCode, setCouponCode, checkoutStorageMode, setCheckoutStorageMode} = profile;
  const [visible, setVisible] = useState(false);
  const location = checkoutStorageMode === 'browser' ? '浏览器缓存' : '本机数据库';
  const password = <label>
    <span className="field-label">查询/安全密码 <small>{requiresPassword ? '必填' : '选填'}</small></span>
    <AtlasPassword visible={visible} onToggle={() => setVisible(value => !value)} aria-label="查询或安全密码"
      required={compact && requiresPassword} pattern={compact && requiresPassword ? '.*\\S.*' : undefined}
      value={queryPassword} onChange={e => setQueryPassword(e.target.value)}
      placeholder={requiresPassword ? '请输入查询密码' : '可保存供下次使用'} autoComplete="off"/>
  </label>;
  const note = <label><span>备注</span>
    <input value={contact.note} onChange={e => setContact({...contact, note:e.target.value})} placeholder="可选"/>
  </label>;
  const extra = <>
    <label><span>优惠券 <small>商品支持时生效</small></span>
      <input value={couponCode} onChange={e => setCouponCode(e.target.value)} placeholder="可选，输入优惠券码" autoComplete="off"/>
    </label>
    <label><span>配置保存位置</span>
      <AtlasSelect label="配置保存位置" value={checkoutStorageMode} options={CHECKOUT_STORAGE} onChange={setCheckoutStorageMode}/>
    </label>
  </>;
  return <>
    <div className="purchase-form">
      <div className="form-heading">
        <h3>购买配置</h3>
        <button type="button" onClick={saveCheckout} aria-label={`保存购买配置到${location}`}><Save size={14}/>保存配置</button>
      </div>
      <label><span>联系方式</span>
        <input required={compact} pattern={compact ? '.*\\S.*' : undefined} autoComplete="off" value={contact.contact}
          onChange={e => setContact({...contact, contact:e.target.value})} placeholder={compact ? '邮箱或手机号' : '邮箱、手机或其他联系方式'}/>
      </label>
      {(!compact || requiresPassword) && password}
      <label><span>默认支付方式</span>
        <AtlasSelect label="默认支付方式" value={Number(paymentChannel)} options={channelOptions(paymentChannel)} onChange={setPaymentChannel}/>
      </label>
      {!compact && note}
    </div>
    {compact ? <details className="receipt-extras">
      <summary>优惠券与更多设置<ChevronDown size={14}/></summary>
      {extra}{!requiresPassword && password}{note}
    </details> : extra}
    <p className="local-note"><ShieldCheck size={14}/>{compact
      ? `点保存会将联系信息和密码存入${location}`
      : '联系方式与安全密码会按所选位置保存，商品不要求密码时不会提交密码'}</p>
  </>;
}
