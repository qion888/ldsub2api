import React, {useMemo, useState} from 'react';
import {AtlasPagination, AtlasSegments} from './AtlasCatalogControls.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {History, Search, ShieldCheck} from './AtlasGlyphs.jsx';
import {paginateProducts, clampProductPage, productPageCount} from './productPagination.js';
import './jsonImportJournal.css';
const labels={running:'正在导入',success:'导入成功',partial:'部分成功',failed:'导入失败',unconfirmed:'结果待确认'};
const explanations={running:'正在等待导入与核验结果',success:'服务端已确认本次导入',partial:'部分账号已确认，请核对账号列表后重试',failed:'请求被拒绝或服务端明确返回失败',unconfirmed:'未获得完整核验结果，请先核对账号列表，避免重复导入'};
const safeText=value=>typeof value === 'string' ? value.slice(0,254) : '';
export function JsonImportPreview({payload,source}) {
 const [query,setQuery]=useState(''),[page,setPage]=useState(1),[size,setSize]=useState(10);
 const accounts=useMemo(()=>Array.isArray(payload?.accounts) ? payload.accounts.map((row,index)=>({index,
   name:safeText(row?.name)||safeText(row?.email)||`账号 ${index+1}`,platform:safeText(row?.platform)||'未标注平台',type:safeText(row?.type)||'未标注类型'})) : [],[payload]);
 if(!accounts.length)return null;
 const matched=accounts.filter(row=>`${row.name} ${row.platform} ${row.type}`.toLowerCase().includes(query.trim().toLowerCase()));
 const current=clampProductPage(page,matched.length,size);
 return <div className="json-prepared" role="region" aria-label="待导入 JSON 预览">
   <p className="json-prepared-status" role="status"><ShieldCheck size={16}/>已装载 {source?.files.length ?? 1} 个 JSON · {accounts.length} 个账号，等待确认导入。</p>
   {source?.files.length>0&&<details><summary>{source.origin==='engine'?'来自授权与转换 · 本机文件':'来源文件'} · {source.files.length} 份</summary>
     <ul className="json-source-files">{source.files.map((name,index)=><li key={index}>{name}</li>)}</ul></details>}
   <details open={source?.origin==='engine' ? true : undefined}><summary>核对待导入账号 · {accounts.length} 个</summary>
     <label className="json-preview-search"><Search size={14}/><input type="search" placeholder="搜索待导入账号" aria-label="搜索待导入账号" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/></label>
     <ul className="json-preview-accounts">{paginateProducts(matched,current,size).map(row=><li key={row.index}><strong>{row.name}</strong><span>{row.platform} · {row.type}</span></li>)}</ul>
     {!matched.length&&<p className="json-history-note">没有匹配的待导入账号。</p>}
     <AtlasPagination label="待导入账号" page={current} pageCount={productPageCount(matched.length,size)} total={matched.length} pageSize={size} onPageChange={setPage} onPageSizeChange={next=>{setSize(next);setPage(1);}}/>
   </details>
 </div>;
}
export default function JsonImportJournal({records=[],stored=true}) {
 const [filter,setFilter]=useState('all'),[page,setPage]=useState(1),[size,setSize]=useState(10);
 const filtered=filter==='all'?records:records.filter(row=>row.status===filter);
 const current=clampProductPage(page,filtered.length,size);
 const options=[['all','全部'],['success','成功'],['partial','部分成功'],['failed','失败'],['unconfirmed','待确认'],['running','处理中']].map(([value,label])=>({value,label:`${label} ${value==='all'?records.length:records.filter(row=>row.status===value).length}`}));
 return <section className="ds-sheet ds-stack json-journal" aria-label="JSON 导入记录">
   <div className="ds-heading"><History/><h2>JSON 导入记录</h2><small>当前浏览器 · 最近 150 次</small></div>
   <p className="json-history-note">只保存时间、数量和结果摘要，不保存账号或 JSON 内容；与下方卡密导入记录分别展示。</p>
   {!stored&&<p className="json-history-note" role="status">浏览器存储不可用，记录仅在当前页面保留。</p>}
   <AtlasSegments label="JSON 导入结果筛选" value={filter} options={options} onChange={next=>{setFilter(next);setPage(1);}}/>
   {filtered.length ? <div className="json-journal-scroll"><table><thead><tr><th scope="col">导入时间</th><th scope="col">来源 / 数量</th><th scope="col">结果</th><th scope="col">核验</th></tr></thead>
    <tbody>{paginateProducts(filtered,current,size).map(row=><tr key={row.id}><td><time dateTime={new Date(row.at).toISOString()}>{new Date(row.at).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'})}</time></td>
      <td>{row.source==='engine'?'本机文件':'选择文件'}<small>{row.files??'—'} 份 JSON · {row.accounts??'—'} 个账号</small></td>
      <td><span className="json-result-badge" data-state={row.status}>{labels[row.status]}</span><small>{explanations[row.status]}</small></td>
      <td>{row.matched??'—'} / {row.expected??'—'}<small>{row.failed==null?'尚无明确失败数':`明确失败 ${row.failed}`}</small></td></tr>)}</tbody></table></div> :
      <div className="json-history-empty"><AtlasBlank kind="import-log" size={96}/><strong>{records.length?'暂无符合筛选的记录':'暂无 JSON 导入记录'}</strong><p>确认导入后，在这里查看处理结果。</p></div>}
   <AtlasPagination label="JSON 导入记录" page={current} pageCount={productPageCount(filtered.length,size)} total={filtered.length} pageSize={size} onPageChange={setPage} onPageSizeChange={next=>{setSize(next);setPage(1);}}/>
 </section>;
}
