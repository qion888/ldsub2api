import {itemPrice, itemPurchasable, itemShopName, itemStock} from './productCatalog.js';

// A cart is local. The official checkout, however, addresses one SKU at a time.
export function purchaseLines(items, cart) {
  if (!cart.length) return [];
  const byId = new Map(items.map(item => [item.id, item]));
  return cart.map(({watch_id:watchId, quantity}) => {
    const item = byId.get(watchId);
    const price = itemPrice(item);
    const minimum = Math.max(1, Math.ceil(Number(item?.latest?.limit_count) || 1));
    const {value: stock} = itemStock(item);
    const valid = itemPurchasable(item) && price !== null && Number.isInteger(quantity)
      && quantity >= minimum && quantity <= 99 && (stock === null || stock >= quantity);
    return {watchId, quantity, item, minimum, price, valid, shop:itemShopName(item)};
  });
}

export function checkoutDraft({contact, queryPassword, couponCode, paymentChannel}) {
  return {
    contact: String(contact.contact ?? '').trim(),
    query_password: String(queryPassword ?? ''),
    coupon_code: String(couponCode ?? '').trim(),
    channel_id: Number(paymentChannel),
  };
}

export function checkoutProblem(draft, requiresPassword) {
  if (!draft.contact?.trim()) return '请先填写联系方式';
  if (requiresPassword && !draft.query_password?.trim()) return '该商品需要查询密码，请先填写';
  return '';
}

export function channelOptions(preferred) {
  const options = [{value:1, label:'支付宝'}, {value:4, label:'微信支付'}];
  const id = Number(preferred);
  if (id > 0 && !options.some(option => id === option.value)) options.push({value:id,label:`渠道 #${id}`});
  return options;
}

// Never reuse channels from another shop or auto-switch a direct purchase to a different channel.
export async function readCheckout(request, entry, draft) {
  const {watch_id, quantity} = entry;
  const profile = {...draft};
  const result = await request('/checkout/prepare', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({items:[{watch_id, quantity}]}),
  });
  const item = result.items?.[0];
  if (result.items?.length !== 1 || item?.watch_id !== watch_id || item.quantity !== quantity) {
    throw new Error('核对结果与所选商品或数量不一致，请重新核对');
  }
  const problem = checkoutProblem(profile, item.query_password_required);
  if (problem) throw new Error(problem);
  const channels = [];
  let reason = '';
  if (!item.shop_token) reason = '未关联店铺，可通过商品链接前往官方页面。';
  else {
    try {
      const params = new URLSearchParams({token:item.shop_token, source_url:item.official_url || ''});
      const choices = await request(`/pay/channels?${params}`);
      for (const {id, name} of choices || []) {
        const value = Number(id);
        if (Number.isSafeInteger(value) && value > 0 && !channels.some(option => option.value === value)) channels.push({value, label:name || `渠道 #${id}`});
      }
      if (!channels.length) reason = '店铺暂未提供可用的支付渠道。';
    } catch {
      channels.length = 0; // An invalid entry must not leave partial results eligible for direct checkout.
      reason = '支付渠道读取失败，请返回重新核对。';
    }
  }
  const channelId = channels.some(option => option.value === profile.channel_id) ? profile.channel_id : null;
  return {...result, draft:profile, channels, channelId, reason};
}
