import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import {
  AlertTriangle, ArrowRight, Check, ChevronLeft, Eye, EyeOff, KeyRound, LogIn,
  ShieldCheck, UserCircle, UserPlus, Users, X,
} from './AtlasGlyphs.jsx';
import {TidemarkLogo} from './TidemarkLogo.jsx';
import {AtlasButton, Kicker} from './atlas.js';
import {AUTH_MODES, normalizeMode} from './authModel.js';
import './preferencesStudio.css';

// A decorative bearing chart, not a connection or account status display.
function BearingChart() {
  return <svg className="ps-chart" viewBox="0 0 340 350" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth=".8" opacity=".38">
      {Array.from({length: 22}, (_, i) => <path key={i}
        d={`M-25 ${290 + 5 * i}C92 ${320 - 8 * i} 50 ${218 - i * 7} 167 ${234 - 4 * i}S249 ${104 + i * 7} 368 ${36 + 5 * i}`}/>)}
    </g>
    <g stroke="currentColor" transform="translate(177 155)">
      <circle r="127" opacity=".26"/><circle r="120" opacity=".65" strokeDasharray="1 4.027" strokeWidth="5"/>
      <circle r="82" opacity=".32" strokeDasharray="4 5"/><circle r="45" opacity=".55"/>
      <path opacity=".4" d="M0-144V148M-154 0H154" strokeDasharray="2 5"/>
      <path d="M0-136v17M0 136v-17M-136 0h17M136 0h-17"/>
      <g className="ps-bearing">
        <path d="M0 0L-40-121A127 127 0 0 1 94-85Z" fill="var(--signal)" stroke="none" opacity=".17"/>
        <path d="M-91 82L114-103" stroke="var(--signal)"/><circle cx="94" cy="-85" r="4" fill="var(--signal)" stroke="none"/>
      </g>
      <circle r="16" fill="#14233b"/><circle r="6" stroke="none" fill="var(--signal)"/>
    </g>
  </svg>;
}

function AuthFrame({eyebrow, title, description, children, footer, onBack, setup = false}) {
  const heading = useId();
  const dialog = useRef(null);
  const modal = Boolean(onBack);
  useLayoutEffect(() => {
    if (!modal) return;
    const element = dialog.current;
    element.showModal();
    element.querySelector('input[name="username"]')?.focus({preventScroll: true});
    return () => element.close();
  }, [modal]);

  const sheet = <div className="ps-access-sheet">
    <div className="ps-access-plate">
      <div className="ps-brand"><TidemarkLogo size={38}/><span>潮标<small>TIDEMARK</small></span></div>
      <BearingChart/>
      <div className="ps-access-note"><ShieldCheck size={17}/>{footer}</div>
    </div>
    <section className="ps-access-body" aria-labelledby={heading}>
      <header>
        <Kicker>{eyebrow}</Kicker>
        <h1 id={heading}>{title}</h1>
        <p>{description}</p>
        {modal && <button type="button" className="ps-key" aria-label="关闭登录" onClick={onBack}><X/></button>}
      </header>
      {children}
    </section>
  </div>;
  return modal
    ? <dialog ref={dialog} className="atlas pref-scope ps-access ps-access-dialog" aria-labelledby={heading} onCancel={onBack}>{sheet}</dialog>
    : <main className={`atlas pref-scope ps-access${setup ? ' ps-setup' : ''}`}>{sheet}</main>;
}

function AuthField({label, icon: Icon, hint, autoComplete, ...input}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const password = input.name === 'password';
  return <div className="ps-field">
    <label htmlFor={id}>{label}{input.name === 'display_name' && <small>可选</small>}</label>
    <div className="ps-entry">
      <Icon size={17}/>
      <input id={id} type={password && !visible ? 'password' : 'text'} aria-required={input.name !== 'display_name'}
        aria-describedby={hint ? `${id}-hint` : undefined} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} {...input}/>
      {password && <button type="button" className="ps-key" aria-label={visible ? '隐藏密码' : '显示密码'}
        title={visible ? '隐藏密码' : '显示密码'} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={17}/> : <Eye size={17}/>}
      </button>}
    </div>
    {hint && <small id={`${id}-hint`}>{hint}</small>}
  </div>;
}

function Credentials({form, setForm, creating, setup = false, autoFocus}) {
  const edit = event => setForm({...form, [event.target.name]: event.target.value});
  return <>
    <AuthField label={setup ? '管理员账号' : '账号'} name="username" icon={Users} autoFocus={autoFocus}
      value={form.username} onChange={edit} autoComplete="username" placeholder={setup ? '例如 admin' : '输入账号'}
      hint={creating && '3–64 个字符，可用字母、数字、下划线、点和短横线'}/>
    {creating && <AuthField label="显示名称" name="display_name" icon={UserCircle} autoComplete="nickname"
      value={form.display_name} onChange={edit} placeholder={setup ? '例如 系统管理员' : '输入显示名称'}/>}
    <AuthField key={creating ? 'new' : 'current'} label={setup ? '管理员密码' : '密码'} name="password" icon={KeyRound}
      value={form.password} onChange={edit} autoComplete={creating ? 'new-password' : 'current-password'}
      placeholder={creating ? '设置登录密码' : '输入密码'} hint={creating && '8–256 个字符'}/>
  </>;
}

function FormError({message}) {
  return message ? <div className="ps-notice" data-tone="error" role="alert"><AlertTriangle size={16}/>{message}</div> : null;
}

export function LoginView({request, mode = AUTH_MODES.EXTERNAL, allowRegistration = false, onAuthenticated, onGuest, onBack}) {
  const [registrationRequested, setRegistrationRequested] = useState(false);
  const registering = allowRegistration && registrationRequested;
  const [registered, setRegistered] = useState(false);
  const formRef = useRef(null);
  const [form, setForm] = useState({username: '', password: '', display_name: ''});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async event => {
    event.preventDefault();
    setRegistered(false);
    setError('');
    if (!form.username.trim() || !form.password) {
      setError('请输入账号和密码');
      event.currentTarget.elements.namedItem(form.username.trim() ? 'password' : 'username').focus();
      return;
    }
    setBusy(true);
    try {
      const path = registering ? '/auth/register' : '/auth/login';
      const result = await request(path, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          username: form.username.trim(),
          password: form.password,
          ...(registering && form.display_name.trim() ? {display_name: form.display_name.trim()} : {}),
        }),
      }, {auth: false});
      if (result?.token || result?.authenticated || result?.user) {
        onAuthenticated(result);
      } else if (registering) {
        setRegistrationRequested(false);
        setForm(current => ({...current, password: ''}));
        setRegistered(true);
      } else {
        setError('登录响应无效');
      }
    } catch (requestError) {
      setError(requestError.message || '请求失败');
    } finally {
      setBusy(false);
    }
  };

  const selfUse = normalizeMode(mode) === AUTH_MODES.SELF_USE;
  const toggleRegistration = () => {
    setError('');
    setRegistered(false);
    setRegistrationRequested(!registering);
    formRef.current.elements.namedItem('username').focus();
  };
  return <AuthFrame
    eyebrow={registering ? 'CREATE ACCOUNT' : 'SECURE LOGIN'}
    title={registering ? '创建用户' : '登录系统'}
    description={registering ? '设置登录账号和密码，显示名称可以留空。' : selfUse && onGuest
      ? '登录管理后台，或继续使用本机模式。' : '请输入账号和密码，进入潮标监控台。'}
    footer="本地凭据仅通过当前服务端验证" onBack={onBack}
  >
    <form className="ps-access-form" ref={formRef} onSubmit={submit} aria-busy={busy}>
      <Credentials form={form} setForm={setForm} creating={registering} autoFocus={!onBack}/>
      {registered && <div className="ps-notice" data-tone="ok" role="status"><Check size={16}/>注册完成，请登录</div>}
      <FormError message={error}/>
      <AtlasButton variant="accent" type="submit" disabled={busy}>
        {registering ? <UserPlus/> : <LogIn/>}{busy ? '处理中' : registering ? '创建并登录' : '登录'}
      </AtlasButton>
    </form>
    {(allowRegistration || (selfUse && onGuest) || onBack) && <div className="ps-access-links">
      {allowRegistration && <button className="ps-text" type="button" onClick={toggleRegistration} disabled={busy}>
        {registering ? <><ChevronLeft size={15}/>返回登录</> : <><UserPlus size={15}/>注册用户</>}
      </button>}
      {selfUse && onGuest && <button className="ps-text" type="button" onClick={onGuest}>继续本机模式<ArrowRight size={15}/></button>}
      {onBack && <button className="ps-text" type="button" onClick={onBack}><ChevronLeft size={15}/>返回</button>}
    </div>}
  </AuthFrame>;
}

export function InstallWizard({request, onComplete}) {
  const [mode, setMode] = useState(AUTH_MODES.SELF_USE);
  const [form, setForm] = useState({username: '', password: '', display_name: '', allow_registration: false});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async event => {
    event.preventDefault();
    setError('');
    if (!form.username.trim() || !form.password) {
      setError('请先设置管理员账号和密码');
      event.currentTarget.elements.namedItem(form.username.trim() ? 'password' : 'username').focus();
      return;
    }
    setBusy(true);
    try {
      const result = await request('/install/setup', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          mode,
          username: form.username.trim(),
          password: form.password,
          display_name: form.display_name.trim() || undefined,
          allow_registration: mode === AUTH_MODES.EXTERNAL ? form.allow_registration : false,
        }),
      }, {auth: false});
      onComplete({
        ...result,
        mode: normalizeMode(result?.mode || mode),
        allow_registration: mode === AUTH_MODES.EXTERNAL ? form.allow_registration : false,
      });
    } catch (requestError) {
      setError(requestError.message || '安装配置失败');
    } finally {
      setBusy(false);
    }
  };

  return <AuthFrame setup eyebrow="FIRST RUN SETUP" title="安装引导"
    description="选择运行模式并创建首个管理员账号。"
    footer="安装后可在系统设置中调整运行模式和公开注册。"
  >
    <form className="ps-access-form" onSubmit={submit} aria-busy={busy}>
      <fieldset className="ps-modes">
        <legend>运行模式</legend>
        <div>
          {[
            [AUTH_MODES.SELF_USE, KeyRound, '自用模式', '本机使用，保留现有监控流程'],
            [AUTH_MODES.EXTERNAL, Users, '对外模式', '多人使用，按角色开放功能'],
          ].map(([value, Icon, title, hint]) => <label key={value}>
            <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} disabled={busy}/>
            <span><Icon size={17}/>{title}</span><small>{hint}</small>
          </label>)}
        </div>
      </fieldset>
      {mode === AUTH_MODES.EXTERNAL && <label className="ps-switch">
        <input type="checkbox" checked={form.allow_registration} disabled={busy}
          onChange={event => setForm({...form, allow_registration: event.target.checked})}/>
        <span>允许公开注册<small>关闭后仅管理员可创建用户</small></span>
      </label>}
      <Credentials setup creating form={form} setForm={setForm}/>
      <FormError message={error}/>
      <AtlasButton variant="accent" type="submit" disabled={busy}><ShieldCheck/>{busy ? '正在初始化' : '完成安装并进入系统'}</AtlasButton>
    </form>
  </AuthFrame>;
}
