// MP-03 · 2026-12-22 · Keep just the last observed reading per Beijing day.
// The map belongs to the mounted workspace. No persistence and no fetch per row.
import {observedTime} from '../workspaceSignal.js';

export const day=86400000;
const offset=8*3600000;
const windowSize=90+6;
export const calendar=time=>Math.floor((time+offset)/day);
export const dayStart=key=>key*day-offset;

const numeric=value=>{
  if (typeof value==='string' && value.trim()) value=Number(value);
  return Number.isFinite(value) && value>=0 ? value : null;
};

export function collectHistory(book,id,readings) {
  if (!book || id==null || !Array.isArray(readings)) return;
  const key=String(id);
  const days=book.get(key) || new Map();
  let last=-Infinity;
  for (const point of readings) {
    if (!point || (point.status && point.status!=='success') || point.error ||
        (point.watch_id!=null && String(point.watch_id)!==key)) continue;
    const time=observedTime(point.fetched_at);
    if (time===null) continue;
    const date=calendar(time), previous=days.get(date);
    if (previous && (previous.time>time || (previous.time===time && previous.id>point.id))) continue;
    const price=numeric(point.price), stock=numeric(point.stock);
    days.set(date,{time,id:point.id,price,stock:Number.isSafeInteger(stock)?stock:null,
      sale_status:point.sale_status, fetched_at:point.fetched_at, status:'success'});
    last=Math.max(last,date);
  }
  if (!days.size) return;
  if (days.size>1) {
    for (const date of days.keys()) last=Math.max(last,date);
    for (const date of days.keys()) if (date<=last-windowSize) days.delete(date);
  }
  book.set(key,days);
}

export function collectLatest(book,items) {
  const ids=new Set();
  for (const item of items) {
    ids.add(String(item.id));
    collectHistory(book,item.id,[item.latest]);
  }
  for (const id of book.keys()) if (!ids.has(id)) book.delete(id);
}

export function timeAxis(items,days) {
  let end=null;
  for (const item of items) {
    const time=observedTime(item.latest?.fetched_at);
    if (time!==null && (end===null || time>end)) end=time;
  }
  return Array.from({length:days},(_,i)=>end===null?null:end-(days-1-i)*day);
}

export function sampledRow(row,dates,observations) {
  const end=dates.at(-1);
  const history=observations?.get(String(row.id));
  const points=Array.from({length:dates.length+6},(_,i)=>end==null ? null :
    history?.get(calendar(end)-dates.length-5+i) ?? null);
  const daily=points.slice(6).map(p=>p?.price??null);
  const observed=daily.filter(Number.isFinite);
  const base=daily[0];
  const comparable=points[6]?.sale_status==='on_sale' && base!==null && row.flags.priced &&
    points.at(-1)?.sale_status==='on_sale' && daily.at(-1)===row.price;
  const delta=comparable?Math.round((row.price-base)*100)/100:null;
  const pct=delta===null || !base ? null : 100*delta/base;
  const flags={...row.flags,down:delta<0,up:delta>0,flat:delta===0};
  return {...row,points,daily,base,delta,pct,flags,
    low:observed.length?Math.min(...observed):null,high:observed.length?Math.max(...observed):null};
}

// The service filters ISO strings by UTC date and returns at most 720 trend
// readings. Query the enclosing UTC dates, then trim to exact Beijing days.
export function detailWindow(item,days) {
  const stamp=observedTime(item.latest?.fetched_at) ?? observedTime(item.last_attempt?.fetched_at);
  if (stamp===null) return null;
  const to=dayStart(calendar(stamp)+1), from=to-days*day;
  const iso=time=>new Date(time).toISOString().slice(0,10);
  return {from,to,start_date:iso(from),end_date:iso(to-1)};
}

export function detailReadings(payload,id,period) {
  const rows=Array.isArray(payload)?payload:payload?.trend ?? payload?.items;
  if (!Array.isArray(rows) || (payload?.watch_id!=null && String(payload.watch_id)!==String(id))) {
    throw new Error('商品历史与请求不匹配');
  }
  return rows.filter(point=>{
    const time=observedTime(point?.fetched_at);
    return time!==null && (!period || (time>=period.from && time<period.to)) &&
      (point.watch_id==null || String(point.watch_id)===String(id));
  });
}

// Use the same calendar and comparison rules as the ledger. Never substitute
// the first available price for a missing opening day, or bridge a missing day.
export function detailSeries(row,trend,days) {
  const book=new Map();
  collectHistory(book,row.id,row.points);
  collectHistory(book,row.id,trend);
  collectHistory(book,row.id,[row.item.latest]);
  const end=detailWindow(row.item,days)?.to ?? (book.get(String(row.id))?.size
    ? dayStart(Math.max(...book.get(String(row.id)).keys())+1) : null);
  const dates=Array.from({length:days},(_,i)=>end===null?null:end-(days-i)*day+day/2);
  const sampled=sampledRow(row,dates,book);
  const points=sampled.points.slice(6), changes=[];
  let comparisons=0;
  for (let i=1;i<days;i++) {
    const from=sampled.daily[i-1], to=sampled.daily[i];
    if (from===null || to===null) continue;
    comparisons++;
    if (from!==to) changes.push({date:dates[i],from,to});
  }
  return {...sampled,dates,points,stocks:points.map(p=>p?.stock??null),comparisons,changes:changes.reverse()};
}

// A day is the mean of its observed, listed SKUs. Do not bridge gaps or
// manufacture a seven-day average from an incomplete week.
export function timeline(rows,days) {
  const totals=Array(days+6).fill(0), counts=Array(days+6).fill(0);
  for (const row of rows) row.points.forEach((p,i)=>{
    if (p?.sale_status==='on_sale' && Number.isFinite(p.price)) {totals[i]+=p.price; counts[i]++;}
  });
  const full=totals.map((total,i)=>counts[i]?total/counts[i]:null);
  const avg=full.slice(6);
  const moving=avg.map((_,i)=>{
    const week=full.slice(i,i+7);
    return week.every(Number.isFinite) ? week.reduce((sum,n)=>sum+n,0)/7 : null;
  });
  return {avg,moving,counts:counts.slice(6)};
}
