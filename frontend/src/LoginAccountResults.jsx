import React, {useState} from 'react';
import {AlertCircle, Check, ShieldCheck, UserPlus, X} from './AtlasGlyphs.jsx';
import {AtlasButton, AtlasSegments} from './atlas.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import {accountResultList} from './loginObservations.js';
import './loginStudio.css';
import './blankServiceStates.css';

// 2026-12-23 · Login and revive share final per-account results and filtering.
function AccountResultRow({account, queueNextRun, dismissAccount, resultLabel}) {
  const [mailbox, domain] = account.email.split('@');
  return <li data-ok={account.ok}>
    <span className="ls-account-mark">{account.ok ? <><Check size={14}/>{resultLabel}成功</> : <><AlertCircle size={14}/>{resultLabel}失败</>}</span>
    <div className="ls-account-name">
      <bdi dir="ltr">{mailbox}<wbr/>@{domain}</bdi>
      {account.reason && <small>{account.reason}</small>}
    </div>
    <div className="ls-account-actions">
      {!account.ok && queueNextRun && <button type="button" className="ls-queue-one"
        onClick={() => queueNextRun([account])} aria-label={`加入下次，回填 ${account.email}`}>
        <UserPlus size={15}/>加入下次
      </button>}
      <button type="button" className="ls-account-remove"
        onClick={() => dismissAccount(account.email)} aria-label={`移除 ${account.email}，仅从本页结果列表移除`}>
        <X size={14}/>移除
      </button>
    </div>
  </li>;
}

// 以任务为界保留筛选和本地移除；每次轮询不重置焦点、筛选或列表滚动位置。
export default function LoginAccountResults({status, statusError, queueNextRun, resultLabel = ''}) {
  const [dismissed, setDismissed] = useState(() => new Set());
  const [filter, setFilter] = useState('all');
  const {active, rows, total, failed, options, summary} = accountResultList(status, dismissed, filter);
  const showFailures = active !== 'success' && failed.length > 0;
  const dismissAccount = email => {
    if (rows.length === 1) setFilter('all');
    setDismissed(previous => new Set(previous).add(email));
  };
  const empty = statusError ? '读取失败' : !status ? '正在读取…' : status.accounts.length ? '本页结果已移除'
    : status.active ? '等待逐账号结果…' : '暂无逐账号结果';
  return <section className="atlas-card ls-accounts-card" aria-label={`${resultLabel}账号结果`}>
    <span className="atlas-frame-corner tr" aria-hidden="true"/>
    <div className="atlas-card-head">
      <div><h3>{resultLabel ? `${resultLabel}账号结果` : '账号结果'}</h3><small>{resultLabel ? `${resultLabel.toUpperCase()} RESULTS` : 'ACCOUNT RESULTS'}</small></div>
      {queueNextRun && showFailures && failed.length > 1 ? <AtlasButton type="button" variant="ghost"
        onClick={() => queueNextRun(failed)} aria-label={`回填失败项，仅加入 ${failed.length} 个失败账号的邮箱`}>
        <UserPlus size={15}/>回填失败项<span className="ls-failed-count">{failed.length}</span>
      </AtlasButton> : total > 0 && <span className="ls-result-count">共 {rows.length} 条</span>}
    </div>
    {total > 1 && <AtlasSegments label="账号结果筛选" options={options} value={active} onChange={setFilter}/>}
    {summary && <p className="ls-account-summary" role="status"><Check size={15}/>{summary}</p>}
    {rows.length ? <>
      <ul key={active} className="ls-account-list" aria-label={`逐账号${resultLabel || '登录'}结果`}>
        {rows.map(account => <AccountResultRow key={account.email} account={account}
          queueNextRun={queueNextRun} dismissAccount={dismissAccount} resultLabel={resultLabel}/>)}
      </ul>
      <p className="ls-account-note"><ShieldCheck size={14}/><span>{status?.preview ? '只读样例，不代表真实账号。' : <>
        {queueNextRun && showFailures && '回填不自动登录。'}移除不影响仓库账号。
      </>}</span></p>
    </> : !summary && <div className="ls-mini-empty ls-mini-empty--art">
      <AtlasBlank kind="batch" size={96}/>
      <span>{empty}</span>
    </div>}
    <span className="atlas-frame-corner bl" aria-hidden="true"/>
  </section>;
}

