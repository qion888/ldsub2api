// MP-02 · 2026-12-22 · 同一监控项只进总数一次，按关联分别进入各店。
import {itemCategory, itemIsUnlisted, itemPrice, itemStock} from './productCatalog.js';
import {collectLatest, sampledRow, timeAxis, timeline} from './market/observations.js';

export const single = 'standalone';
export const periods = [7,30,90];
export const defaults = {days:30, query:'', selected:[], category:'', status:'', band:null,
  chart:'trend', group:'product', sort:'drop', page:1, size:10, rank:'avg'};
export const statuses = [
  ['','全部状态'],['down','区间降价'],['up','区间涨价'],['flat','价格持平'],['out','在售缺货'],
  ['unknown','库存未知'],['off','已下架'],['missing','无报价'],['error','抓取异常'],['priced','在售有报价'],
  ['on','在售'],['changed','最近变价'],
].map(([value,label])=>({value,label}));
export const bands = [0,10,20,40,60,80,100].map((min,i,all)=>({min,max:all[i+1] ?? Infinity,
  label:all[i+1] ? `${min}–${all[i+1]}` : '100+'}));

export function plotScale(values, stock=false) {
  const clean=values.filter(Number.isFinite);
  if (!clean.length) return {ticks:[0,0,0,0,0],bottom:0,top:1};
  const scale=stock?1:100;
  const lo=Math.floor(Math.min(...clean)*scale), hi=Math.ceil(Math.max(...clean)*scale);
  const span=Math.max(4,hi-lo,Math.abs(hi)*.025);
  const power=10**Math.floor(Math.log10(span/4));
  const start=t=>Math.max(0,Math.min(Math.floor(lo/t),Math.round((lo+hi)/(2*t))-2)*t);
  const step=[1,1.25,1.5,2,2.5,3,4,5,6,7.5,10,12.5,15].map(k=>Math.ceil(k*power))
    .find(t=>4*t>=span && start(t)+4*t>=hi) || Math.max(1,Math.ceil(span/4));
  const ticks=Array.from({length:5},(_,i)=>(start(step)+(4-i)*step)/scale);
  return {ticks,bottom:ticks[4],top:ticks[0]};
}

export function catalogue(items, shops, days=defaults.days, observations) {
  const dates=timeAxis(items,days);
  if (!observations) {
    observations=new Map();
    collectLatest(observations,items);
  }
  const sources=new Map();
  const register=shop=>{
    const id=String(shop.id);
    if (!sources.has(id)) sources.set(id,{id,name:shop.name || `店铺 ${id}`,count:0});
    return id;
  };
  shops.forEach(register);
  const rows=[];
  for (const item of new Map(items.map(item=>[item.id,item])).values()) {
    const last=item.latest;
    const title=last?.title || item.name || '未命名商品';
    const ids=[...new Set((item.shops || []).filter(s=>s.id!=null).map(register))];
    if (!ids.length) ids.push(register({id:single,name:'独立商品'}));
    const name=ids.map(id=>{const source=sources.get(id);source.count++;return source.name;}).join(' / ');
    const category=itemCategory(item), stock=itemStock(item), raw=itemPrice(item);
    const price=raw!==null && raw>=0 ? raw : null;
    const off=itemIsUnlisted(item), on=!off && last?.sale_status==='on_sale';
    const flags={on,off,priced:on && price!==null,missing:price===null,changed:price!==null && item.price_changed===true,
      error:item.last_attempt?.status==='error',out:on && stock.key==='out',unknown:stock.key==='unknown'};
    const updated=Date.parse(item.last_attempt?.fetched_at || last?.fetched_at);
    rows.push(sampledRow({id:item.id,item,title,ids,name,price,category,stock,flags,stamp:Number.isFinite(updated)?updated:null,
      text:[title,item.name,name,category,last?.goods_key,item.id].join(' ').toLowerCase()},dates,observations));
  }
  return {rows,dates,shops:[...sources.values()]};
}

function overview(rows) {
  const result={total:rows.length,priced:0,avg:null,low:null,high:null,out:0,changed:0,off:0,unknown:0,error:0,missing:0,down:0,up:0,flat:0};
  let sum=0;
  for (const {flags,price} of rows) {
    for (const key of ['out','changed','off','unknown','error','missing','down','up','flat']) if(flags[key]) result[key]++;
    if (!flags.priced) continue;
    sum+=price;
    result.priced++;
    result.low=Math.min(result.low??price,price);
    result.high=Math.max(result.high??price,price);
  }
  if (result.priced) result.avg=sum/result.priced;
  result.comparable=result.up+result.down+result.flat;
  return result;
}

function profile(rows) {
  const prices=rows.filter(row=>row.flags.priced).map(row=>row.price).sort((a,b)=>a-b);
  if (!prices.length) return {median:null,bins:[]};
  const middle=Math.floor(prices.length/2), low=prices[0], span=prices.at(-1)-low;
  const median=prices.length%2 ? prices[middle] : (prices[middle-1]+prices[middle])/2;
  const bins=Array(span?32:1).fill(0);
  for (const price of prices) bins[span?Math.min(bins.length-1,Math.floor((price-low)*bins.length/span)):0]++;
  return {median,bins};
}

// Ranking stays open to other shops; the histogram keeps the other price bands
// clickable. Both honour the same text, sale and status filters as the ledger.
export function market({rows,shops,dates},{query,category,status,sale,band,selected,rank}) {
  const parts=query.toLowerCase().trim().split(/\s+/);
  const distribution=bands.map(b=>({...b,count:0}));
  const groups=new Map(shops.map(s=>[s.id,[]]));
  const active=[];
  let stamp=null;
  const picked=id=>!selected.length || selected.includes(id);
  for (const row of rows) {
    if ((category && row.category!==category) || (status && !row.flags[status]) || (sale && !row.flags[sale]) ||
        !parts.every(part=>row.text.includes(part))) continue;
    const included=row.ids.some(picked);
    const bucket=row.flags.priced ? bands.findIndex(b=>row.price>=b.min && row.price<b.max) : -1;
    if (included && bucket>=0) distribution[bucket].count++;
    if (band!==null && bucket!==band) continue;
    for (const id of row.ids) groups.get(id).push(row);
    if (!included) continue;
    active.push(row);
    if (row.stamp!==null && (stamp===null || row.stamp>stamp)) stamp=row.stamp;
  }
  const ranking=shops.map(({id,name})=>({id,name,...overview(groups.get(id))}))
    .sort((a,b)=>(b[rank]??-1)-(a[rank]??-1) || b.total-a.total || a.name.localeCompare(b.name,'zh-CN'));
  const byShop=ranking.filter(s=>s.total && picked(s.id));
  const {avg,moving,counts}=timeline(active,dates.length);
  const compare=selected.map(id=>shops.find(s=>s.id===id)).filter(Boolean);
  const lines=compare.length>1 ? compare.map(({id,name})=>{
    const series=timeline(groups.get(id),dates.length);
    return {name,values:series.avg,counts:series.counts};
  }) : [{name:compare[0]?.name || '在售均价',values:avg,counts},{name:'7 日均线',values:moving,dotted:true}];
  return {active,stamp,summary:overview(active),profile:profile(active),ranking,byShop,distribution,avg,dates,lines};
}

export function sorted(rows,sort) {
  const key=r=>sort==='drop'||sort==='rise'?r.delta:sort==='recent'?r.stamp:sort==='stock'?r.stock.value:sort==='changed'?Number(r.flags.changed):r.price;
  const dir=['cheap','stock','drop'].includes(sort)?1:-1;
  return [...rows].sort((a,b)=>{
    const x=key(a), y=key(b);
    if (x===y) return a.id-b.id;
    return x===null ? 1 : y===null ? -1 : dir*(x-y);
  });
}

export const inventory=r=>r.flags.off?'已下架':r.stock.key==='out'?'缺货':r.flags.unknown?'未知':`${r.stock.value} 件`;
export const percent=n=>n==null?'':`${n>0?'+':''}${n.toFixed(2)}%`;
export function scopeText({selected,category,status,query,band},shops) {
  const names=selected.map(id=>shops.find(s=>s.id===id)?.name ?? '已移除店铺');
  return [names.join('、') || '全部范围',category,status && statuses.find(s=>s.value===status)?.label,
    band!==null && `¥${bands[band].label}`,query.trim() && `“${query.trim()}”`].filter(Boolean).join(' · ');
}
export function marketCsv(rows,stores) {
  const matrix=stores ? [['店铺','商品数','在售有报价','当前均价','最低价','最高价','区间降价','区间涨价','在售缺货','抓取异常'],
    ...rows.map(g=>[g.name,g.total,g.priced,g.avg?.toFixed(2),g.low,g.high,g.comparable?g.down:null,g.comparable?g.up:null,g.out,g.error])] :
    [['店铺','商品','编号','分类','当前报价','期初价','区间变动额','区间变动率','日样最低','日样最高','库存','最近抓取','报价时间'],
      ...rows.map(r=>[r.name,r.title,r.item.latest?.goods_key,r.category,r.price,r.base,r.delta,percent(r.pct),r.low,r.high,
        inventory(r),r.flags.error?'异常':r.item.last_attempt?.status==='success'?'成功':'',r.item.latest?.fetched_at])];
  const quote=value=>{
    const text=String(value??'');
    const safe=typeof value==='string' && /^[\s\u0000-\u001f]*[=+@-]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"','""')}"`;
  };
  return matrix.map(row=>row.map(quote).join(',')).join('\r\n');
}
