import React, {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {AtlasCharge, AtlasSegments} from './atlas.js';
import {Check, Database, Layers3, ShieldCheck, UserPlus, X} from './AtlasGlyphs.jsx';
import {MigrationInputError} from './gptMigrationModel.js';
import {registerAddresses, registrationDraft, registrationMode} from './vaultRegistration.js';

const modes = [{value:'one', label:'单个账号', icon:UserPlus}, {value:'many', label:'批量添加', icon:Layers3}];
const safeError = err => err instanceof MigrationInputError ? err.message : err?.status === 403 ? '需要管理员权限。' :
  err?.status === 409 ? '仓库状态已变化，请刷新核对。' : '未收到确认，请先刷新仓库核对记录。';

export default function VaultRegistration({request, notify, emails, onClose, onSaved}) {
  const titleId = useId();
  const noteId = useId();
  const panel = useRef(null);
  const singleField = useRef(null);
  const batchField = useRef(null);
  const checklist = useRef(null);
  const pending = useRef(null);
  const [mode, setMode] = useState('one');
  const [batchText, setBatchText] = useState('');
  const [cap, setCap] = useState('');
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const [saving, setSaving] = useState(false);
  const single = mode === 'one';
  const field = single ? singleField : batchField;
  const preview = cap === 'preview';
  const filledRows = batchText.split(/\r\n?|\n/).filter(row => row.trim()).length;
  const reportError = err => {
    const message = safeError(err);
    setError(message);
    notify?.(message, 'info');
  };
  useLayoutEffect(() => {
    const dialog = panel.current;
    dialog.showModal();
    return () => { pending.current?.abort(); dialog.close(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setCap(''); setError('');
    registrationMode(request, signal).then(value => {
      if (!signal.aborted) setCap(value);
    }).catch(err => {
      if (!signal.aborted) { setError(safeError(err)); setCap('unavailable'); }
    });
    return () => controller.abort();
  }, [request, reload]);
  useLayoutEffect(() => {
    if (review) checklist.current?.focus();
    else if (cap === 'write' || cap === 'preview') field.current?.focus();
  }, [cap, review, mode]);
  function cancel() {
    if (pending.current) return;
    if (!review) return onClose();
    setReview(null); setError('');
  }
  function check() {
    const text = single ? (singleField.current?.value || '') : batchText;
    try {
      const next = registrationDraft(text, single, emails);
      setReview(next); setError('');
    } catch (err) {
      reportError(err);
      if (single) singleField.current?.focus();
      else batchField.current?.focus();
    }
  }
  async function save(event) {
    if (event.detail > 1 || pending.current || !review || cap !== 'write') return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true); setError('');
    try {
      const count = await registerAddresses(request, review, controller.signal);
      if (!controller.signal.aborted) onSaved(count);
    } catch (err) {
      if (!controller.signal.aborted) reportError(err);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  const ready = preview || cap === 'write';
  const input = {autoComplete:'off', autoCapitalize:'none', autoCorrect:'off', spellCheck:false,
    'aria-describedby':noteId, 'aria-invalid':!!error && !review, onChange:() => setError('')};
  return <dialog className="al-inspector ls-registration" ref={panel} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); cancel(); }} onClick={e => { if (e.target === e.currentTarget) cancel(); }}>
    <div>
      <header><UserPlus size={20}/><h2 id={titleId}>添加账号</h2><span className="ls-destination"><Database size={13}/>账号仓库</span>
        <button type="button" className="al-link" aria-label={review ? '退出核对并返回编辑' : '关闭添加账号'} onClick={cancel} disabled={saving}><X size={18}/></button>
      </header>
      <section className="ls-register-body">
        {!cap && <p role="status">正在确认入库权限…</p>}
        {ready && <>
          <div hidden={!!review}>
            <AtlasSegments variant="switch" label="添加方式" value={mode} options={modes}
              onChange={next => { setMode(next); setError(''); }}/>
            <label hidden={!single}><span>账号邮箱（可选填密码与 2FA 密钥）</span>
              <input {...input} ref={singleField} disabled={!single} type="text"
                placeholder="邮箱----密码----2FA密钥，也可只填邮箱"/>
            </label>
            <div hidden={single} className="ls-register-rows">
              <span className="ls-rows-caption">账号 · 邮箱 / 密码 / 2FA 密钥（每行一个）<small aria-hidden="true">{filledRows} / 100</small></span>
              <textarea {...input} ref={batchField} disabled={single} value={batchText} rows={7} wrap="off"
                aria-label="批量账号资料" onChange={event => { setBatchText(event.target.value); setError(''); }}
                placeholder={'邮箱----密码----2FA密钥（每行一个）\n也可只填邮箱，使用仓库凭证'}/>
              <p className="ls-rows-hint">支持「邮箱----密码----2FA密钥」「邮箱----密码（无 2FA）」或仅邮箱；最多 100 行，核对后再添加到仓库。</p>
            </div>
          </div>
          {review && <div className="ls-register-check" role="status">
            <strong><Check size={16}/>{preview ? '校验通过' : '请确认入库'} · {review.length} 个账号</strong>
            <ol ref={checklist} tabIndex={0} aria-label="待核对账号">{review.map(item => <li key={item.email}>
              <span>{item.email}</span>
              {(item.password || item.twofaSecret) && <span className="ls-register-tags">
                {item.password && <em>含密码</em>}{item.twofaSecret && <em>含 2FA</em>}
              </span>}
            </li>)}</ol>
          </div>}
          <p id={noteId}><ShieldCheck size={16}/>{preview ? '只读预览：仅校验账号格式，不会写入。' : '只将账号资料存入账号仓库，不登录，不推送到 Sub2API；同名邮箱默认更新已填凭证，未填写的凭证不覆盖仓库已有值。'}</p>
        </>}
      </section>
      <footer>
        <button className="ls-register-cancel" type="button" onClick={cancel} disabled={saving}>{review ? '返回编辑' : '取消'}</button>
        {cap === 'unavailable' ? <AtlasCharge onClick={() => setReload(n => n + 1)}>重新检查</AtlasCharge> :
          !review ? <AtlasCharge key="check" disabled={!ready} onClick={check}>核对账号</AtlasCharge> :
          preview ? <AtlasCharge onClick={onClose}>完成预览</AtlasCharge> :
          <AtlasCharge loading={saving} disabled={!!error} onClick={save}>{saving ? '正在写入' : '添加到仓库'}</AtlasCharge>}
      </footer>
    </div>
  </dialog>;
}
