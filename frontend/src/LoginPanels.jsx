import React, {useCallback, useEffect, useId, useMemo, useRef, useState} from 'react';
import {
  Activity, AlertCircle, ArrowDown, ArrowDownUp, ArrowUp, Check, ChevronRight, Database, KeyRound, Layers3,
  ListFilter, LogIn, Minus, Network, Pause, Play, Plus, RefreshCw, Save, Search, Settings2, ShieldCheck,
  TideSignal, TimerReset, Trash2, UserPlus, X,
} from './AtlasGlyphs.jsx';
import {AtlasCharge, AtlasMore, AtlasSwitch} from './AtlasActions.jsx';
import {AtlasCheckbox, AtlasSelect} from './AtlasChoice.jsx';
import {AccountHeader, AccountInspector, AccountSelection, useAccountSelection} from './AccountListTools.jsx';
import {ACCOUNT_PAGE_SIZES, VAULT_FILTERS, pageForSize, vaultMatches, vaultRecords} from './accountLists.js';
import VaultRegistration from './VaultRegistration.jsx';
import TaskSoundSettings from './TaskSoundSettings.jsx';
import {deleteVaultAccounts} from './vaultDeletion.js';
import {httpObservation} from './loginObservations.js';
import {useLoginTask as useLoginStatus} from './useLoginTask.js';
import LoginTaskLog from './LoginTaskLog.jsx';
import LoginAccountResults from './LoginAccountResults.jsx';
import {clampProductPage, productPageCount} from './productPagination.js';
import {
  AtlasConfirm, AtlasPagination, AtlasProvider, AtlasButton, AtlasSegments, Kicker, FlowSteps, BeaconIcon, Contours, EchoDot,
  Filament, ScanLine, IdxBadge, Sparkline, ProgressRing,
} from './atlas.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import './atlas.css';
import './loginStudio.css';
import './blankServiceStates.css';

// 所有面板通过 request(path, options) 调用后端 8000 的代理端点，
// 由后端转发到登录引擎（8790）。

/** 把引擎/后端的错误文案映射成符合本项目菜单路径的友好提示。 */
function friendlyError(err, fallback = '操作失败') {
  const raw = err?.payload?.error || err?.payload?.detail || err?.message || '';
  const text = String(raw)
    .replace(/设置\s*→\s*Sub2API\s*连接/g, '左侧菜单 Sub2API → Sub2API 设置')
    .replace(/Sub2API 连接/g, 'Sub2API 设置');
  return text || fallback;
}

const timeParts = {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'};
const shortTime = new Intl.DateTimeFormat('zh-CN', timeParts);
const logTime = new Intl.DateTimeFormat('zh-CN', {...timeParts, second: '2-digit'});

function compactTime(value, format = shortTime) {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return format.format(date);
}

// Anchor help to the field, not the viewport. Its button never activates a label or switch.
function FieldHelp({label, text}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <span className="ls-help" onMouseEnter={() => setOpen(true)}
    onMouseLeave={event => { if (!event.currentTarget.matches(':focus-within')) setOpen(false); }}>
    <button type="button" aria-label={`${label}说明`} aria-describedby={id} onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)} onClick={() => setOpen(true)}
      onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>?</button>
    <span id={id} role="tooltip" hidden={!open}>{text}</span>
  </span>;
}

function StudioHeading({icon: Icon, title, caption, help, children}) {
  return <header className="ls-heading">
    <Icon size={19}/><h2>{title}</h2>
    {help && <FieldHelp label={title} text={help}/>}
    <small aria-hidden="true">{caption}</small>
    {children}
  </header>;
}

function StudioEmpty({kind = 'activity', size = 132, title, detail, busy, children}) {
  return <div className="ls-empty">
    <div className="ls-sounding" aria-hidden="true">
      {busy ? <RefreshCw className="spin" size={27}/> : <AtlasBlank kind={kind} size={size}/>}
    </div>
    <strong role="status">{title}</strong>
    {detail && <p>{detail}</p>}
    {children}
  </div>;
}

function StudioSearch({value, onChange, label, inputRef}) {
  const localInput = useRef(null);
  const input = inputRef || localInput;
  const clear = () => { onChange(''); input.current?.focus(); };
  return <div className="ls-search">
    <Search size={16}/>
    <input ref={input} value={value} placeholder={label} aria-label={label} autoComplete="off" spellCheck={false}
      onChange={event => onChange(event.target.value)} onKeyDown={event => {
        if (event.key === 'Escape' && value && !event.nativeEvent.isComposing) {
          event.preventDefault(); event.stopPropagation(); clear();
        }
      }}/>
    {value && <button type="button" className="ls-key" onClick={clear} aria-label="清空搜索"><X size={15}/></button>}
  </div>;
}

// The native modal keeps focus inside the picker and returns it to its trigger on close.
function PickerDrawer({open, onClose, title, icon, caption, hint, searchLabel, query, setQuery, msg,
  busy, reload, children, actions}) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!open) return;
    const panel = dialog.current;
    panel.showModal();
    return () => panel.close();
  }, [open]);
  return <dialog ref={dialog} className="ls-drawer" aria-label={title}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="ls-drawer-body">
      <StudioHeading title={title} icon={icon} caption={caption}>
        <button type="button" className="ls-key" onClick={onClose} aria-label="关闭"><X/></button>
      </StudioHeading>
      <div className="ls-drawer-tools">
        <p>{hint}</p>
        <StudioSearch value={query} onChange={setQuery} label={searchLabel}/>
        <small role="status">{busy ? '正在读取…' : msg}</small>
      </div>
      <div className="ls-picker-list" aria-busy={busy}>{children}</div>
      <footer className="ls-drawer-foot">
        <AtlasCharge className="ls-read" type="button" onClick={reload} disabled={busy} aria-busy={busy}>
          <RefreshCw size={14} className={busy ? 'spin' : ''}/>重新读取
        </AtlasCharge>
        <AtlasButton type="button" onClick={onClose}>{actions ? '取消' : '关闭'}</AtlasButton>
        {actions}
      </footer>
    </div>
  </dialog>;
}

/** 分组选择抽屉：读取分组候选并多选。 */
function GroupDrawer({open, onClose, selected, onConfirm, request}) {
  const [groups, setGroups] = useState([]);
  const [picked, setPicked] = useState(new Set(selected || []));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { if (open) setPicked(new Set(selected || [])); }, [open, selected]);

  const loadGroups = useCallback(async () => {
    setBusy(true); setMsg('');
    try {
      const data = await request('/sub2api/options');
      const list = Array.isArray(data?.groups) ? data.groups : [];
      setGroups(list);
      setMsg(`共 ${list.length} 个分组`);
    } catch (err) {
      setMsg(err?.payload?.detail || err.message || '读取分组失败');
    } finally { setBusy(false); }
  }, [request]);

  useEffect(() => { if (open) loadGroups(); }, [open, loadGroups]);

  const toggle = id => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const filtered = groups.filter(group => {
    const kw = query.trim().toLowerCase();
    return !kw || String(group.name || '').toLowerCase().includes(kw) || String(group.id).includes(kw);
  });

  return <PickerDrawer {...{open, onClose, query, setQuery, msg, busy}} title="选择分组" icon={Database}
    caption="TARGET GROUPS" hint="勾选账号导入的目标分组，可多选。" searchLabel="搜索分组名称或 ID" reload={loadGroups}
    actions={<AtlasButton type="button" variant="accent" onClick={() => onConfirm([...picked])}>
      <Check size={14}/>确认（{picked.size}）
    </AtlasButton>}>
    {filtered.length ? filtered.map(group => <label className="ls-pick" key={group.id}>
      <input type="checkbox" checked={picked.has(group.id)} onChange={() => toggle(group.id)}/>
      <span>{group.name || `分组 ${group.id}`}<small>{group.platform || '--'} · {group.account_count ?? 0} 个账号</small></span>
    </label>) : <StudioEmpty kind={query ? 'search' : 'variants'} size={112} busy={busy} title={busy ? '正在读取分组…' : query ? '没有匹配的分组' : '暂无可选分组'}/>}
  </PickerDrawer>;
}

/** 代理候选仅显示安全字段，单选回填。 */
function ProxyDrawer({open, onClose, selected, onConfirm, request}) {
  const [proxies, setProxies] = useState([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setBusy(true); setMsg('');
    try {
      const data = await request('/sub2api/options');
      const list = Array.isArray(data?.proxies) ? data.proxies : [];
      setProxies(list);
      setMsg(`共 ${list.length} 个代理`);
    } catch (err) {
      setMsg(err?.payload?.detail || err.message || '读取代理失败');
    } finally { setBusy(false); }
  }, [request]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const filtered = proxies.filter(proxy => {
    const kw = query.trim().toLowerCase();
    if (!kw) return true;
    return String(proxy.id).includes(kw) || String(proxy.name || '').toLowerCase().includes(kw)
      || String(proxy.host || '').toLowerCase().includes(kw);
  });
  const address = proxy => [proxy.host, proxy.port].filter(value => value !== undefined && value !== null && value !== '').join(':');

  return <PickerDrawer {...{open, onClose, query, setQuery, msg, busy}} title="选择代理" icon={Network}
    caption="PROXY LIST" hint="选择一项回填代理 ID。列表只显示安全字段，不包含代理认证用户名或密码。"
    searchLabel="搜索代理 ID、名称或地址" reload={load}>
    {filtered.length ? filtered.map(proxy => <button type="button" className="ls-pick" key={proxy.id}
      aria-pressed={Number(selected) === Number(proxy.id)} onClick={() => onConfirm(Number(proxy.id))}>
      <span>#{proxy.id} {proxy.name || address(proxy) || '未命名代理'}
        <small>{proxy.protocol || '--'} · {address(proxy) || '--'} · {proxy.status || 'active'}</small>
      </span>
      {Number(selected) === Number(proxy.id) ? <Check size={16}/> : <ChevronRight size={16}/>}
    </button>) : <StudioEmpty kind={query ? 'search' : 'channel'} size={112} busy={busy} title={busy ? '正在读取代理…' : query ? '没有匹配的代理' : '暂无可选代理'}/>}
  </PickerDrawer>;
}

function FieldLabel({htmlFor, title, help, children}) {
  return <div className="ls-label">
    <label htmlFor={htmlFor}>{title}</label><FieldHelp label={title} text={help}/>{children}
  </div>;
}

function PolicySwitch({title, detail, help, checked, disabled, onChange}) {
  return <div className="ls-policy-row">
    <FieldHelp label={title} text={help}/>
    <label className="ls-policy-control">
      <span><strong>{title}</strong><small>{detail}</small></span>
      <AtlasSwitch label={title} checked={checked} onChange={onChange} disabled={disabled}/>
    </label>
  </div>;
}

function PolicyRetries({value, disabled, onChange}) {
  const id = useId();
  // Clearing the field while typing must not replace the last valid draft with 1.
  const [empty, setEmpty] = useState(false);
  const edit = event => {
    const next = event.target.valueAsNumber;
    setEmpty(!Number.isFinite(next));
    if (Number.isFinite(next)) onChange(Math.min(10, Math.max(1, Math.trunc(next))));
  };
  return <div className="ls-policy-row ls-policy-field">
    <div>
      <label htmlFor={id}><strong>登录 / 导出重试次数</strong></label>
      <small id={`${id}-hint`}>单个账号失败后的重试上限（1–10 次）</small>
    </div>
    <div className="ls-retry-stepper">
      <button type="button" className="ls-key" aria-label="减少重试次数" disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}><Minus size={15}/></button>
      <input id={id} aria-label="登录或导出重试次数" aria-describedby={`${id}-hint`} type="number" inputMode="numeric"
        min="1" max="10" step="1" value={empty ? '' : value} disabled={disabled}
        onChange={edit} onBlur={() => setEmpty(false)}/>
      <button type="button" className="ls-key" aria-label="增加重试次数" disabled={disabled || value >= 10}
        onClick={() => onChange(value + 1)}><Plus size={15}/></button>
    </div>
  </div>;
}

const IMPORT_MODE_OPTIONS = [
  {value: 'data', label: '通用数据导入（data）'},
  {value: 'codex-session', label: 'Codex 会话导入（codex-session）'},
];
const PROXY_MODE_OPTIONS = [
  {value: 'direct', label: '直连（沿用 JSON 自带代理）'},
  {value: 'bound', label: '绑定固定代理'},
];

const IMPORT_POLICIES = [
  ['dedupe_on_import', '导入去重', '同名账号已存在时跳过', '若 Sub2API 已有同名账号，将跳过这条记录，避免重复创建。'],
  ['skip_default_group_bind', '跳过默认分组绑定', '仅使用选中的目标分组', '导入时不把账号绑定到 Sub2API 的默认分组。'],
  ['keep_local_export', '保留本地导出文件', '导入后保留 JSON 备份', '导入成功后仍在本机保留生成的 JSON 文件，方便排查和二次导入。'],
  ['verify_tls', '校验 TLS 证书', '公网服务建议保持开启', '校验上游 HTTPS 证书。使用自签证书的私服可关闭，公网服务建议保持开启。'],
  ['auto_import_after_2fa', '改 2FA 后自动导入', '轮换密钥后通过 OAuth 导入', '完成 2FA 轮换后自动走 Codex OAuth 导入 Sub2API，无需手动再操作。'],
];

const CONFIG_TABS = [
  {value: 'connection', label: '连接与鉴权', icon: KeyRound},
  {value: 'import', label: '分组与导入', icon: Database},
  {value: 'policy', label: '自动化策略', icon: Settings2},
];

/** Sub2API 设置：连接与导入共用一次提交，策略开关保持独立。 */
export function ConfigPanel({request, notify, canConfigure = true, onSaveConnection, connectionLocked, initialConfig}) {
  const [config, setConfig] = useState(() => initialConfig || {base_url: '', admin_key_set: false, admin_key_mask: '', policy: {}});
  const [policy, setPolicy] = useState(() => initialConfig?.policy || {group_ids: [], import_mode: 'data', proxy_mode: 'direct', proxy_id: 0, concurrency: 10, priority: 1, timeout_ms: 15000, skip_default_group_bind: false, dedupe_on_import: true, keep_local_export: true, verify_tls: true, auto_import_after_2fa: false, login_retries: 3});
  const [settingsTab, setSettingsTab] = useState('connection');
  const [automation, setAutomation] = useState(null);
  const [adminKey, setAdminKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [proxyDrawerOpen, setProxyDrawerOpen] = useState(false);
  const [options, setOptions] = useState({groups: [], proxies: []});
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const load = useCallback(async () => {
    try {
      const [cfg, auto, opts] = await Promise.all([
        request('/sub2api/config'),
        request('/sub2api/automation').catch(() => null),
        request('/sub2api/options').catch(() => null),
      ]);
      setConfig(cfg || {});
      if (cfg?.policy) setPolicy(cfg.policy);
      if (auto?.settings) setAutomation(auto.settings);
      if (opts) setOptions({groups: opts.groups || [], proxies: opts.proxies || []});
      setLoadError('');
    } catch (err) {
      const message = friendlyError(err, '读取配置失败');
      setLoadError(message);
      notifyRef.current(message, 'error');
    }
  }, [request]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (initialConfig) setConfig(initialConfig);
    if (initialConfig?.policy) setPolicy(initialConfig.policy);
  }, [initialConfig]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible' && !dirty) load();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, dirty]);

  const setPolicyField = (key, value) => { setDirty(true); setPolicy(prev => ({...prev, [key]: value})); };
  const setAutoField = (key, value) => { setDirty(true); setAutomation(prev => ({...prev, [key]: value})); };

  const save = async () => {
    if (!canConfigure || connectionLocked || busy) return;
    setBusy(true);
    try {
      // 留空服务地址时保留数据库里已保存的地址，避免旧页面状态覆盖配置。
      const payload = {base_url: (config.base_url || '').trim(), policy};
      if (adminKey) payload.admin_key = adminKey;
      const data = await onSaveConnection(payload);
      if (data) { setConfig(data); if (data.policy) setPolicy(data.policy); }
      setAdminKey('');
      setDirty(false);
      setLoadError('');
      if (automation) {
        // 配置页只管理 auto_import；保存时以服务端最新策略为准合并，
        // 避免旧草稿把定时自动化总开关与 revive_* 策略写回关闭状态。
        const latest = await request('/sub2api/automation').catch(() => null);
        const serverSettings = latest?.settings || {};
        const merged = {
          ...automation,
          ...serverSettings,
          auto_import: !!automation.auto_import,
          enabled: serverSettings.enabled ?? automation.enabled,
          revive_on_401: serverSettings.revive_on_401 ?? automation.revive_on_401 ?? true,
          revive_concurrency: serverSettings.revive_concurrency ?? automation.revive_concurrency ?? 2,
        };
        await request('/sub2api/automation', {method: 'PUT', body: JSON.stringify(merged)}).catch(() => {});
      }
      notifyRef.current('配置已保存', 'success');
    } catch (err) {
      notifyRef.current(friendlyError(err, '保存失败'), 'error');
    } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try {
      const data = await request('/sub2api/test', {method: 'POST', body: '{}'});
      notify(data?.ok ? `连接成功${data.account_count == null ? '' : ` · ${data.account_count} 个账号`}` : (data?.detail || '连接失败'), data?.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      notify(friendlyError(err, '测试失败'), 'error');
    } finally { setBusy(false); }
  };

  const groupIds = policy.group_ids || [];
  const groupNames = groupIds.map(id => options.groups.find(g => g.id === id)?.name || `分组 ${id}`);
  const groupSummary = groupNames.length ? groupNames.join('、') : policy.skip_default_group_bind ? '未选择分组' : '使用默认分组';

  return (
    <AtlasProvider className="login-studio ls-config" role="region" aria-label="Sub2API 设置">
      <div className="ls-config-tabs">
        <AtlasSegments label="设置分类" options={CONFIG_TABS} value={settingsTab} onChange={setSettingsTab}/>
      </div>
      <div className="ls-config-grid">
        <div className="ls-config-main" hidden={settingsTab !== 'connection'}>
          <Filament className="ls-sheet ls-connection">
            <StudioHeading icon={KeyRound} title="连接与鉴权" caption="CONNECTION"
              help="登录回传和账号导入都需要 Sub2API 服务地址与管理员密钥。">
              {!canConfigure && <strong className="ls-readonly">只读配置</strong>}
            </StudioHeading>
            {loadError && <p className="ls-note ls-config-error" role="alert"><AlertCircle size={15}/>{loadError}，可点「重新读取」重试。</p>}
            <div className="ls-fields">
              <div>
                <FieldLabel htmlFor="ls-base-url" title="服务地址" help="Sub2API 服务的根地址，例如 http://127.0.0.1:8080。账号导入、分组与代理读取都发往这里。"/>
                <input id="ls-base-url" value={config.base_url || ''} onChange={event => { setDirty(true); setConfig({...config, base_url: event.target.value}); }}
                  placeholder="http://127.0.0.1:8080" spellCheck={false} autoCapitalize="none" disabled={!canConfigure}/>
              </div>
              <div>
                <FieldLabel htmlFor="ls-key" title="管理员密钥" help="在 Sub2API 后台创建的管理员访问密钥（x-api-key）。留空不替换已保存的密钥。">
                  {config.admin_key_set && <small>{config.admin_key_mask} · 已保存</small>}
                </FieldLabel>
                <input id="ls-key" type="password" value={adminKey} onChange={event => { setDirty(true); setAdminKey(event.target.value); }}
                  placeholder={config.admin_key_set ? '留空保留现有密钥' : '输入管理员密钥'} autoComplete="off" disabled={!canConfigure}/>
              </div>
            </div>
            <p className="ls-note"><ShieldCheck size={15}/>配置保存在本机数据库；服务地址与密钥掩码直接回显，密钥明文不回填，留空即沿用已保存值。</p>
          </Filament>
        </div>

        <div className="ls-config-main" hidden={settingsTab !== 'import'}>
          <Filament className="ls-sheet ls-import">
            <StudioHeading icon={Database} title="分组与导入" caption="IMPORT"
              help="为导入的账号指定分组、导入方式、代理和调度属性。"/>
            <div className="ls-fields">
              <div>
                <FieldLabel htmlFor="ls-groups" title="目标分组" help="点击选择分组，从服务读取候选，可多选。留空时使用默认分组，除非已开启跳过默认分组绑定。"/>
                <div className="ls-combo">
                  <span className="ls-selected-groups" id="ls-group-names" tabIndex={groupNames.length ? 0 : undefined}>{groupSummary}</span>
                  <button id="ls-groups" type="button" className="ls-picker-key" aria-haspopup="dialog" aria-describedby="ls-group-names"
                    onClick={() => setDrawerOpen(true)} disabled={!canConfigure}><Database size={15}/>选择分组</button>
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="ls-import-mode" title="默认导入方式" help="data：通用数据导入，推荐先试。codex-session：用于带会话凭证的账号。"/>
                <AtlasSelect id="ls-import-mode" label="默认导入方式" value={policy.import_mode} options={IMPORT_MODE_OPTIONS}
                  onChange={value => setPolicyField('import_mode', value)} disabled={!canConfigure}/>
              </div>
              <div>
                <FieldLabel htmlFor="ls-proxy-mode" title="代理模式" help="直连：沿用账号 JSON 自带的代理。绑定固定代理：为本次导入统一指定一个代理。"/>
                <AtlasSelect id="ls-proxy-mode" label="代理模式" value={policy.proxy_mode} options={PROXY_MODE_OPTIONS}
                  onChange={value => setPolicyField('proxy_mode', value)} disabled={!canConfigure}/>
              </div>
              <div>
                <FieldLabel htmlFor="ls-proxy-id" title="固定代理 ID" help="绑定固定代理时使用的代理 ID。点击获取代理，从 Sub2API 读取候选并单选。">
                  {policy.proxy_mode === 'direct' && <small>直连时忽略</small>}
                </FieldLabel>
                <div className="ls-combo">
                  <input id="ls-proxy-id" type="number" min="0" value={policy.proxy_id} onChange={e => setPolicyField('proxy_id', Number(e.target.value) || 0)} disabled={!canConfigure || policy.proxy_mode === 'direct'}/>
                  <button type="button" className="ls-picker-key" aria-haspopup="dialog" onClick={() => setProxyDrawerOpen(true)}
                    disabled={!canConfigure || policy.proxy_mode === 'direct'}><Network size={15}/>获取代理</button>
                </div>
              </div>
              <div className="ls-numbers">
                <div>
                  <FieldLabel htmlFor="ls-concurrency" title="账号并发" help="每个账号在 Sub2API 中的并发额度，不是导入任务的并发数。可在账号明细和对比中查看。"/>
                  <input id="ls-concurrency" type="number" min="1" max="100" value={policy.concurrency} onChange={e => setPolicyField('concurrency', Number(e.target.value) || 1)} disabled={!canConfigure}/>
                </div>
                <div>
                  <FieldLabel htmlFor="ls-priority" title="账号优先级" help="每个账号在 Sub2API 中的调度优先级。可在账号明细和对比中查看。"/>
                  <input id="ls-priority" type="number" min="0" max="100" value={policy.priority} onChange={e => setPolicyField('priority', Number(e.target.value) || 0)} disabled={!canConfigure}/>
                </div>
                <div>
                  <FieldLabel htmlFor="ls-timeout" title="请求超时（毫秒）" help="一次请求最多等待 3 至 120 秒，默认 15 秒。网络慢或经常报超时时可调大，保存后生效。"/>
                  <div className="ls-timeout">
                    <input id="ls-timeout" type="number" min="3000" max="120000" step="1000" value={policy.timeout_ms} onChange={e => setPolicyField('timeout_ms', Number(e.target.value) || 3000)} disabled={!canConfigure}/>
                    <small>≈ {Math.round((Number(policy.timeout_ms) || 15000) / 1000)} 秒</small>
                  </div>
                </div>
              </div>
            </div>
          </Filament>
        </div>

        <Filament className="ls-sheet ls-policy" role="region" aria-label="自动化策略" hidden={settingsTab !== 'policy'}>
          <StudioHeading icon={Settings2} title="自动化策略" caption="POLICY" help="控制登录/导出重试、导入去重、默认分组绑定、本地备份与自动导入。服务器策略保存配置后生效；任务音效是本机偏好，立即生效。"/>
          <div className="ls-policy-list">
            <TaskSoundSettings/>
            <PolicyRetries value={Number(policy.login_retries ?? 3)} disabled={!canConfigure}
              onChange={value => setPolicyField('login_retries', value)}/>
            {IMPORT_POLICIES.map(([key, title, detail, help]) => <PolicySwitch key={key} {...{title, detail, help}}
              checked={!!policy[key]} onChange={value => setPolicyField(key, value)} disabled={!canConfigure}/>)}
            {automation && <PolicySwitch title="定时自动导入" detail="按自动化计划找回与导入"
              help="按定时自动化中配置的计划执行找回与自动导入。需要先在定时自动化中启用并配置。"
              checked={!!automation.auto_import} onChange={value => setAutoField('auto_import', value)} disabled={!canConfigure}/>}
          </div>
        </Filament>
      </div>

      <footer className="ls-sheet ls-commit" aria-busy={busy}>
        <dl aria-label="配置概况">
          <div><dt>服务地址</dt><dd>{config.base_url ? '已填写' : '待设置'}</dd></div>
          <div><dt>管理密钥</dt><dd><EchoDot tone={config.admin_key_set ? 'right' : 'warn'}/>{config.admin_key_set ? '已保存' : '待配置'}</dd></div>
          <div><dt>目标分组</dt><dd>{groupIds.length ? `${groupIds.length} 个` : policy.skip_default_group_bind ? '未选择' : '默认'}</dd></div>
        </dl>
        <p><AlertCircle size={15}/>{connectionLocked && !busy ? '账号操作进行中，完成后可以保存连接。' : `测试会重新读取已保存的配置${canConfigure ? '，请先保存修改。' : '。'}`}</p>
        <div className="ls-commit-actions">
          <AtlasButton type="button" onClick={() => { setDirty(false); load(); }} disabled={busy}><RefreshCw size={15}/>重新读取</AtlasButton>
          <AtlasButton type="button" onClick={test} disabled={busy || !config.admin_key_set}><Activity size={15}/>测试连接</AtlasButton>
          <AtlasButton type="button" variant="accent" onClick={save} disabled={busy || !canConfigure || connectionLocked}><Save size={15}/>保存配置</AtlasButton>
        </div>
      </footer>

      <GroupDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} selected={groupIds} request={request}
        onConfirm={ids => { setPolicyField('group_ids', ids); setDrawerOpen(false); }} />
      <ProxyDrawer open={proxyDrawerOpen} onClose={() => setProxyDrawerOpen(false)} selected={policy.proxy_id} request={request}
        onConfirm={id => { setPolicyField('proxy_id', id); setProxyDrawerOpen(false); }} />
    </AtlasProvider>
  );
}

// BeaconIcon draws with the Web Animations API, outside CSS reduced-motion rules.
function LoginBeacon() {
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: no-preference)');
    const sync = () => setAnimate(media.matches && document.documentElement.dataset.motion !== 'off'
      && document.documentElement.dataset.iconMotion !== 'off');
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {attributeFilter:['data-motion','data-icon-motion']});
    sync();
    media.addEventListener('change', sync);
    return () => { observer.disconnect(); media.removeEventListener('change', sync); };
  }, []);
  return <span className="atlas-title-beacon atlas-corner-l atlas-signal-pop" aria-hidden="true">
    <BeaconIcon key={String(animate)} size={40} autoRedraw={animate}/>
  </span>;
}

// Never infer a series from an average or a verdict. A gap must not join unrelated points.
function ProxySamples({result, busy, error}) {
  const points = result?.results.map(sample => sample.ms) ?? [];
  const measured = points.length >= 2 && result.results.every(sample => sample.status && sample.ms !== null);
  const phase = busy ? '采样中…' : error ? '检查失败' : !result ? '待检查' : result.preview ? '模拟数据' : '已采样';
  const egressLabel = (value, state) => !result ? '—' : value ? value :
    state === 'unavailable' ? '未配置代理' : state === 'failed' ? '测量失败' : '未提供';
  return <section className="ls-probe" aria-label="HTTP 采样详情" aria-busy={busy}>
    <div className="atlas-panel-kicker"><i/>代理观测 / PROXY<small role="status" data-error={!!error}>{phase}</small></div>
    <div className="atlas-obs"><span>探测目标</span><strong>https://auth.openai.com/</strong></div>
    {[[Network,'直连公网 IP', result?.directIp, result?.directState], [TideSignal,'代理出口 IP',result?.proxyIp,result?.proxyState]].map(([Icon,label,value,state]) =>
      <div className="atlas-obs ls-network-row" key={label}>
        <span><Icon size={13}/>{label}</span><strong data-empty={!value}>{egressLabel(value, state)}</strong>
      </div>)}
    {result && <>
      <div className="atlas-obs"><span>系统代理</span><strong data-empty={!result.systemProxy}>{result.systemProxy ? `已开启 · ${result.systemProxy}` : '未开启（直连）'}</strong></div>
      <div className="ls-probe-rail">
        {measured ? <><div>逐次耗时 · ms<small>{points.length} 次采样</small></div><Sparkline points={points}/></> :
          <span>样本不足或有断点</span>}
      </div>
      <div className="atlas-obs"><span>平均请求耗时</span><strong>{result.average === null ? '—' : `${result.average} ms`}</strong></div>
      <dl className="ls-http-bins">{[['200',result.bins.response],['403',result.bins.denied],['无响应',result.bins.failed],['其他',result.bins.other]].map(([key,n]) =>
        <div key={key} data-alert={n > 0 && ['403','无响应'].includes(key)}><dt>{key}</dt><dd>{n}</dd></div>)}</dl>
      <details><summary>采样明细 · {points.length} 次</summary>
        <ol>{result.results.map(({status,ms,code,meaning}, index) => <li key={index}>
          <span>{status === null ? '状态缺失' : status === 0 ? '无响应' : `HTTP ${status}`}{meaning && ` · ${code}（${meaning}）`}</span><b>{ms === null ? '—' : `${ms} ms`}</b>
        </li>)}</ol>
      </details>
      <p>{result.preview ? '文档示例地址，不是当前设备的出口。' : '系统代理实时读取；开关梯子后重新检查即可，无需重启。'}{result.bins.failed > 0 && '平均值包含失败等待时间。'}{result.partial && '部分数据缺失或不一致。'}</p>
    </>}
  </section>;
}

function VaultReview({rows, onBack}) {
  const panel = useRef(null);
  useEffect(() => { panel.current?.focus({preventScroll: true}); }, []);
  return <section className="ls-review" aria-label="仓库导入核对" tabIndex={-1} ref={panel}>
    <div><Database size={16}/><strong>仓库核对 · {rows.length} 个账号</strong>
      <button type="button" className="atlas-link" onClick={onBack}>返回调整</button>
    </div>
    <ul tabIndex={0} aria-label="已选账号摘要">{rows.map(({alias, label}, index) =>
      <li key={index}><span>{alias}</span><small>{label}</small></li>)}</ul>
    <p>仅供核对。此清单不填入下方表单，也不会提交登录或导入。</p>
  </section>;
}

/** 单账号登录 / 批量登录：共用登录引擎，mode 切换。 */
export function LoginPanel({request, notify, mode = 'login', onSectionChange, review, prefill}) {
  const guideId = useId();
  const isBatch = mode === 'login-batch';
  const [text, setText] = useState('');
  const [smsLink, setSmsLink] = useState('');
  const [dumbTest, setDumbTest] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [accepted, setAccepted] = useState(null);
  const [proxyBusy, setProxyBusy] = useState(false);
  const [proxyResult, setProxyResult] = useState(null);
  const [proxyError, setProxyError] = useState('');
  const probe = useRef(null);
  const [configLabel, setConfigLabel] = useState('读取中');
  const {status, error: statusError, reload: reloadStatus} = useLoginStatus(request, mode);
  const running = !!status?.active && !statusError;
  const observing = running && !status.preview && accepted === status.startedAt;
  const stateLabel = statusError ? status ? '上次结果' : '读取失败' : status?.label ?? '读取中';
  const processed = status?.done == null ? '—' : `${status.done} / ${status.total}`;
  // 把失败账号追加到输入框末尾（只填邮箱，沿用仓库凭证），已存在的跳过；
  // 只预备下一次执行的输入，不自动提交、不读取或复制仓库里的密码/密钥。
  const queueNextRun = (rows) => {
    const existing = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const known = new Set(existing.map(line => line.split('----')[0].trim().toLowerCase()));
    const add = rows.map(account => account.email).filter(email => !known.has(email.toLowerCase()));
    if (!add.length) { notify('这些账号已在输入框中', 'info'); return; }
    const merged = [...existing, ...add].join('\n');
    setText(merged);
    notify(`已将 ${add.length} 个账号加入输入框，确认后可重新执行`, 'success');
  };

  // 从账号仓库行内「登录」跳转过来时，预填邮箱（沿用仓库凭证，不复制密码/2FA）。
  useEffect(() => {
    if (isBatch && Array.isArray(prefill) && prefill.length) {
      queueNextRun(prefill.map(email => ({email})));
    }
  }, [prefill, isBatch]);

  useEffect(() => {
    const controller = new AbortController();
    request('/sub2api/config', {signal:controller.signal}).then(cfg => {
      if (!controller.signal.aborted) setConfigLabel(cfg?.ok === false || typeof cfg?.admin_key_set !== 'boolean' ? '读取失败' : cfg.admin_key_set ? '已配置' : '未配置');
    }).catch(() => { if (!controller.signal.aborted) setConfigLabel('读取失败'); });
    return () => { controller.abort(); probe.current?.abort(); };
  }, [request]);

  // /events also mirrors into the existing activity log. Never call it simply
  // for viewing a page or refreshing the read-only summary, or overlap long polls.
  useEffect(() => {
    if (!observing) return;
    const controller = new AbortController();
    let cursor = 0, timer;
    const mirror = async () => {
      try {
        const reply = await request(`/sub2api/login/events?since=${cursor}`, {signal: controller.signal});
        if (Number.isSafeInteger(reply?.total) && reply.total >= 0) cursor = reply.total;
      } catch { /* The dashboard uses the independent status snapshot. */ }
      if (!controller.signal.aborted) timer = window.setTimeout(mirror, 1500);
    };
    mirror();
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [observing, request, status?.startedAt]);
  // The legacy dashboard has no task ID. Drop control on a different start,
  // even when the replacement snapshot is from the same kind of task.
  useEffect(() => {
    setAccepted(previous => status?.active && !status.preview && (previous === 'pending' || previous === status.startedAt)
      ? status.startedAt : null);
  }, [status]);

  const start = async () => {
    const raw = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!raw.length) { notify(isBatch ? '请粘贴账号，每行一个' : '请粘贴一个账号', 'warning'); return; }
    const accounts = [];
    for (const line of raw) {
      const parts = line.split('----');
      if (parts.length >= 2) {
        accounts.push({email: parts[0].trim(), password: parts[1].trim(), secret: (parts[2] || '').trim()});
      } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(line)) {
        accounts.push({email: line});
      } else {
        notify(`第 ${accounts.length + 1} 条账号格式不正确`, 'error'); return;
      }
    }
    if (!isBatch && accounts.length > 1) accounts.length = 1;
    setSubmitting(true);
    try {
      const path = isBatch ? '/sub2api/login/batch' : '/sub2api/login/start';
      // emails 作为兜底：只填邮箱时用仓库凭证登录，不依赖引擎从 accounts 提取。
      const emails = accounts.map(account => account.email);
      const receipt = await request(path, {method: 'POST', body: JSON.stringify({accounts, emails, smsLink, dumbTest})});
      if (receipt?.ok !== true || receipt.started !== true) throw new Error();
      setAccepted('pending');
      notify('任务已受理，结果请以服务端回执为准', 'info');
      reloadStatus();
    } catch (err) { notify(`任务未受理：${friendlyError(err, '请核对任务状态')}`, 'error'); }
    finally { setSubmitting(false); }
  };

  const control = async (action) => {
    if (!observing) return;
    try {
      const receipt = await request(`/sub2api/login/${action}`, {method: 'POST', body: '{}'});
      if (receipt?.ok !== true) throw new Error();
      reloadStatus();
    } catch (err) { notify(`操作未确认：${friendlyError(err, '请刷新任务状态')}`, 'error'); }
  };

  const checkProxy = async () => {
    if (probe.current) return;
    const controller = new AbortController();
    probe.current = controller;
    setProxyBusy(true); setProxyResult(null); setProxyError('');
    try {
      const data = await request('/sub2api/login/proxy-check', {signal: controller.signal, cache:'no-store'});
      if (!controller.signal.aborted) setProxyResult(httpObservation(data));
    } catch {
      if (!controller.signal.aborted) setProxyError('没有取得有效采样，请重新检查。');
    } finally {
      if (probe.current === controller) { probe.current = null; setProxyBusy(false); }
    }
  };

  return (
    <AtlasProvider className="t-login login-studio">
      <div className="atlas-head">
        <Contours className="atlas-head-contours"/>
        <Kicker>LOGIN / BACKFLOW — 账号登录回传</Kicker>
        <div className="atlas-title-row">
          <h1 className="atlas-title-framed">
            <LoginBeacon/>
            {isBatch ? '批量登录' : '登录回传'} <IdxBadge index="01" total="04" tone="solid"/><FieldHelp label={isBatch ? '批量登录' : '登录回传'} text={isBatch ? '每行一个账号批量执行：登录 → 退出其他会话 → Codex OAuth → 导入 Sub2API。' : '填写一个账号执行：登录 → 退出其他会话 → Codex OAuth → 导入 Sub2API，不改 2FA。'}/>
          </h1>
          <div className="atlas-sub"><EchoDot tone={running ? 'warn' : 'right'} active={true}/>账号登录 → 会话保活 → 凭证导入</div>
        </div>
        <FlowSteps steps={['01 登录 GPT', '02 退出其他会话', '03 Codex OAuth', '04 导入 Sub2API']}/>
      </div>
      <div className="atlas-grid">
        <div className="atlas-main">
          <div className="atlas-connbar">
            <span className={`atlas-tag ${configLabel === '已配置' ? 'ok' : ''}`}>{configLabel}</span>
            <button type="button" className="atlas-link" onClick={() => onSectionChange?.('config')}><Settings2 size={14}/>连接设置</button>
            <button type="button" className="atlas-link" onClick={() => onSectionChange?.('vault')}><Database size={14}/>仓库选择</button>
          </div>
          <Filament className="atlas-card accent">
            <div className="atlas-card-head"><div><h3>账号输入</h3><small>ACCOUNT CREDENTIALS</small></div><span className="atlas-idx">01 / 02</span></div>
            <div className="atlas-card-body">
              <div className="atlas-segments" role="group" aria-label="登录方式">
                <button type="button" aria-pressed={!isBatch} className={!isBatch ? 'active' : ''} onClick={() => onSectionChange?.('login')}>单账号登录</button>
                <button type="button" aria-pressed={isBatch} className={isBatch ? 'active' : ''} onClick={() => onSectionChange?.('login-batch')}>批量登录</button>
              </div>
              {isBatch && review && <VaultReview rows={review} onBack={() => onSectionChange('vault')}/>}
              <label className="atlas-field"><span>账号 · 邮箱 / 密码 / 2FA 密钥{isBatch ? '（每行一个）' : ''}</span>
                <textarea value={text} onChange={event => setText(event.target.value)} rows={isBatch ? 8 : 5} wrap="off" placeholder={isBatch ? '邮箱----密码----2FA密钥（每行一个）\n也可只填邮箱，使用仓库凭证' : '邮箱----密码----2FA密钥\n也可只填邮箱，使用仓库凭证'} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}/>
              </label>
              <label className="atlas-field atlas-hidden-link-field"><span>接码链接 · 可选，每行一个</span><textarea value={smsLink} onChange={event => setSmsLink(event.target.value)} rows={2} placeholder="https://..." autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}/></label>
              <label className="atlas-check"><input type="checkbox" checked={dumbTest} onChange={event => setDumbTest(event.target.checked)}/><span>登录时做降智测试，发一条测试消息（失败不影响导入）</span></label>
              <div className="atlas-actions">
                <AtlasButton variant="accent" onClick={start} disabled={submitting || accepted || !status || !!statusError || status.busy || status.preview}><KeyRound size={15}/>{isBatch ? '开始批量登录' : '开始登录回传'}</AtlasButton>
                <AtlasButton onClick={checkProxy} aria-busy={proxyBusy} disabled={proxyBusy}><Network size={15}/>{proxyBusy ? '检查中…' : '检查代理'}</AtlasButton>
                <AtlasButton onClick={() => control('pause')} disabled={!observing || status?.label === '已暂停'}><Pause size={15}/>暂停</AtlasButton>
                <AtlasButton onClick={() => control('resume')} disabled={!observing || status?.label !== '已暂停'}><Play size={15}/>继续</AtlasButton>
                <AtlasButton onClick={() => control('cancel')} disabled={!observing}><X size={15}/>取消</AtlasButton>
              </div>
              {(proxyResult || proxyError || proxyBusy) && <div role="status" className="atlas-proxy-result">
                <strong>{proxyBusy ? '正在采样，请稍候…' : proxyError || `${proxyResult.preview ? '模拟 · ' : ''}${proxyResult.message}`}</strong>
                {proxyResult && <small>共 {proxyResult.results.length} 次采样 · 平均请求耗时 {proxyResult.average == null ? '—' : `${proxyResult.average} ms`} · 不代表已登录</small>}
              </div>}
            </div>
          </Filament>
        </div>
        <div className="atlas-monitor">
          <Filament className="atlas-card ls-task-card">
            <ScanLine className={running ? '' : 'atlas-scan-idle'}/>
            <div className="atlas-card-head"><div><h3>任务进度</h3><small>{status?.preview ? '只读样例' : 'RUNTIME STATE'}</small></div>
              <span className="ls-runtime-state" data-running={running} data-error={!!statusError}>
                <EchoDot tone={running ? 'warn' : 'right'} active={running}/>{stateLabel}
              </span>
            </div>
            <div className="atlas-progress" role="group" aria-label="登录任务进度">
              <div className="ls-dial">
                <ProgressRing value={status?.percent ?? null} size={122}
                  emptyContent={statusError ? <AlertCircle size={24}/> : <TimerReset size={25}/>}
                  label={status?.percent != null ? `已处理 ${processed}` : statusError ? '暂无读数' :
                    !status ? '正在读取' : status.startedAt ? '暂无读数' : '等待任务'}/>
              </div>
              <div className="atlas-stats">
                <div><small><Layers3 size={13}/>总数</small><strong>{status?.total ?? '—'}</strong></div>
                <div><small><Check size={13}/>成功</small><strong className={status?.succeeded ? 'ok' : ''}>{status?.succeeded ?? '—'}</strong></div>
                <div><small><AlertCircle size={13}/>失败</small><strong className={status?.failed ? 'fail' : ''}>{status?.failed ?? '—'}</strong></div>
              </div>
              {statusError && <p role="alert" className="ls-status-error">{statusError}{status && '，保留上次结果'}。<button type="button" className="atlas-link" onClick={reloadStatus}>重试</button></p>}
            </div>
          </Filament>
          <LoginAccountResults key={`${mode}:${status?.startedAt ?? 'idle'}`} status={status}
            statusError={statusError} queueNextRun={queueNextRun}/>
          <Filament className="atlas-card" style={{marginTop: 16}}>
            <div className="atlas-card-head"><div><h3>实时日志</h3><small>{statusError ? '读取失败' : '事件摘要'}</small></div><button type="button" className="atlas-icon-btn" onClick={reloadStatus} aria-label="刷新日志"><RefreshCw size={14}/></button></div>
            <LoginTaskLog status={status} error={statusError} source={mode}/>
            {onSectionChange && <button className="atlas-link" style={{padding: '10px 14px'}} onClick={() => onSectionChange('activity')}>查看完整运行日志 →</button>}
          </Filament>
        </div>
        <Filament className="atlas-aside atlas-corner-frame">
          <div className="atlas-panel-kicker"><i/>连接状态 / CONNECTION</div>
          <div className="atlas-obs"><span>Sub2API 配置</span><strong>{configLabel}</strong></div>
          <div className="atlas-obs"><span>任务状态</span><strong className={running ? 'warn' : ''}>{stateLabel}</strong></div>
          <div className="atlas-obs"><span>已处理</span><strong>{processed}</strong></div>
          <ProxySamples result={proxyResult} busy={proxyBusy} error={proxyError}/>
          <div className="atlas-panel-kicker is-guide" style={{marginTop: 24}}><i/>操作提示 / GUIDE</div>
          <div className="atlas-guide" role="group" aria-labelledby={guideId}>
            <div className="atlas-guide-head">
              <span className="atlas-guide-dot" aria-hidden="true"/>
              <span className="atlas-guide-head-title" id={guideId}>按顺序完成 4 步</span>
              <span className="atlas-guide-head-meta" aria-hidden="true">04 / STEPS</span>
            </div>
            <ol className="atlas-guide-steps">
              <li className="atlas-guide-step">
                <i className="atlas-guide-num" aria-hidden="true">01</i>
                <span>确认「连接设置」中的服务地址与管理员密钥。</span>
              </li>
              <li className="atlas-guide-step">
                <i className="atlas-guide-num" aria-hidden="true">02</i>
                <span>「检查代理」显示 HTTP 响应与耗时，不判断出口地区。</span>
              </li>
              <li className="atlas-guide-step">
                <i className="atlas-guide-num solid" aria-hidden="true">03</i>
                <span>{isBatch ? '每行一个账号' : '填写一个账号'}，格式 <code className="atlas-guide-code">邮箱----密码----2FA密钥</code>。</span>
              </li>
              <li className="atlas-guide-step">
                <i className="atlas-guide-num" aria-hidden="true">04</i>
                <span>点击开始，在监控区查看实时进度与日志。</span>
              </li>
            </ol>
          </div>
        </Filament>
      </div>
    </AtlasProvider>
  );
}

const VAULT_STATES = [['', '全部'], ['imported', '已导入'], ['unconfirmed', '未确认'], ['failed', '失败']];
const VAULT_HISTORY = [['', '全部记录'],
  ['changed', '有 2FA 修改记录'], ['unchanged', '无 2FA 修改记录'], ['verified', '有手机验证记录'],
  ['unverified', '无手机验证记录']].map(([value, label]) => ({value, label}));
const VAULT_ORDER = [['updated', '最近更新'], ['oldest', '最早更新'], ['email', '邮箱升序'],
  ['expiry', '会员到期先后']].map(([value, label]) => ({value, label}));
const VAULT_ADVANCED = [
  ['expiry', '会员到期范围', [['', '全部到期时间'], ['expired', '已到期'], ['soon', '7 天内到期'], ['later', '7 天后到期'], ['unknown', '未记录到期时间']]],
  ['transfer', '导出和回传记录', [['', '导出与回传不限'], ['exported', '有导出或回传'], ['unexported', '无导出或回传']]],
  ['login', '登录提示', [['', '全部登录提示'], ['required', '需重新登录'], ['unknown', '未提供登录提示']]],
];
const recordTime = new Intl.DateTimeFormat('zh-CN', {year: 'numeric', ...timeParts});
const factorLabel = {key: '有密钥', link: '有链接', none: '未保存', unknown: '未知'};
const passwordLabel = saved => saved === null ? '未知' : saved ? '已保存' : '未保存';

function VaultProtection({row, factor, request, notify, canReveal = false, onClose}) {
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!canReveal || !request) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setSecret('');
    request('/sub2api/login/vault', {cache:'no-store', signal:controller.signal}).then(data => {
      const match = Array.isArray(data?.accounts) ? data.accounts.find(item =>
        String(item?.email || '').trim().toLowerCase() === row.email.trim().toLowerCase()) : null;
      setSecret(String(factor ? (match?.secret || match?.otpauth || '') : (match?.password || '')));
    }).catch(() => {
      if (!controller.signal.aborted) setError('读取失败，请关闭后重试。');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [canReveal, request, row.email, factor]);
  const secretValue = !canReveal ? null : loading ? '正在读取…' : error ? error : secret ? <span className="ls-secret">
    <code>{secret}</code>
    <button type="button" className="al-link" onClick={() => navigator.clipboard?.writeText(secret)
      .then(() => notify?.('已复制'))
      .catch(() => notify?.('复制失败，请手动选择文本', 'error'))}>复制</button>
  </span> : '未保存';
  const fields = factor ? {
    '保存状态': factorLabel[row.factor],
    '2FA 密钥': secretValue,
    '最近修改': row.changedAt ? compactTime(row.changedAt, recordTime) : '无修改记录',
    '手机验证': row.verifiedAt ? compactTime(row.verifiedAt, recordTime) : '无验证记录',
    '说明': canReveal ? '密钥来自账号仓库，仅管理员按需读取；不代表已通过验证。' : '这里只显示仓库记录，不展示密钥或绑定链接，也不代表已通过验证。',
  } : {
    '保存状态': passwordLabel(row.passwordSaved),
    '密码': secretValue,
    '记录更新': row.updatedAt ? compactTime(row.updatedAt, recordTime) : '无记录',
    '说明': canReveal ? '密码来自账号仓库，仅管理员按需读取；已保存不代表登录状态。' : '圆点仅表示已保存，不代表密码长度或登录状态。',
  };
  return <AccountInspector records={[{key: row.email, title: row.email, fields}]} onClose={onClose}
    title={factor ? '2FA 密钥状态' : '密码保存状态'} icon={factor ? ShieldCheck : KeyRound}/>;
}

function vaultSummary(row) {
  const time = value => value ? compactTime(value, recordTime) : '无记录';
  return {key: row.email, title: row.email, fields: {
    '会员': row.plan || '—', '会员到期': time(row.planExpiresAt), '导入状态': row.label,
    '密码记录': passwordLabel(row.passwordSaved), '2FA 密钥': factorLabel[row.factor],
    '关联 ID': row.remoteId, '最近导入尝试': time(row.importedAt), '导出记录': time(row.exportedAt),
    '需重新登录': row.needsLogin === null ? '未提供' : row.needsLogin ? '是' : '否',
    '回传记录': time(row.returnedAt), '手机验证': time(row.verifiedAt), '2FA 修改': time(row.changedAt),
    '入库时间': time(row.createdAt), '更新时间': time(row.updatedAt),
  }};
}

export function VaultPanel({request, notify, onReview, onLogin, onSectionChange, hidden = false, canAdd = false, canReveal = false}) {
  const [accounts, setAccounts] = useState([]);
  const [pendingAction, setPendingAction] = useState(null); // 'login' | 'export'（存量）| null
  const [acting, setActing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [protection, setProtection] = useState(null);
  const reviewButton = useRef(null);
  const returning = useRef(false);
  useEffect(() => {
    if (!hidden && returning.current) reviewButton.current?.focus({preventScroll: true});
    returning.current = hidden;
  }, [hidden]);
  const [readFailed, setReadFailed] = useState(null);
  const searchInput = useRef(null);
  const [filters, setFilters] = useState(VAULT_FILTERS);
  const [advanced, setAdvanced] = useState(false);
  const advancedId = useId();
  const advancedCount = VAULT_ADVANCED.filter(([field]) => filters[field]).length;
  const [inspect, setInspect] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [removing, setRemoving] = useState(false);
  const deletionController = useRef(null);
  const [deleteProgress, setDeleteProgress] = useState(null);
  const [deleteReport, setDeleteReport] = useState(null);
  useEffect(() => () => deletionController.current?.abort(), []);
  const requestId = useRef(0);
  const emails = useMemo(() => accounts.map(row => row.email), [accounts]);
  const selection = useAccountSelection(emails);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const version = ++requestId.current;
    setBusy(true);
    try {
      const data = await request('/sub2api/login/vault');
      if (version !== requestId.current) return;
      setAccounts(vaultRecords(data));
      setReadFailed(false);
    } catch {
      if (version !== requestId.current) return;
      setReadFailed(true);
    } finally { if (version === requestId.current) setBusy(false); }
  }, [request]);
  useEffect(() => { load(); return () => { requestId.current++; }; }, [load]);
  const requestDelete = (targets, batch = false) => {
    if (busy || removing || acting || readFailed || deletionController.current || !targets.length) return;
    setDeleting({emails:[...targets], batch});
  };
  const remove = async () => {
    if (busy || removing || acting || readFailed || !deleting || deletionController.current) return;
    const targets = deleting.emails;
    const controller = new AbortController();
    deletionController.current = controller;
    setDeleting(null);
    setRemoving(true);
    setDeleteReport(null);
    setDeleteProgress({attempted:0,total:targets.length});
    try {
      const result = await deleteVaultAccounts(request, targets, {signal:controller.signal, onProgress:progress => {
        if (controller.signal.aborted) return;
        setDeleteProgress(progress);
        if (progress.acknowledged) setAccounts(rows => rows.filter(row => row.email !== progress.email));
      }});
      if (controller.signal.aborted) return;
      setDeleteReport(result);
      notify(result.remaining.length
        ? `已确认删除 ${result.confirmed.length} 个，${result.remaining.length} 个未确认。已保留未确认选择，请刷新核对后再操作。`
        : `已删除 ${result.confirmed.length} 个仓库账号`, result.remaining.length ? 'warning' : 'success');
      await load();
    } finally {
      if (!controller.signal.aborted) { setRemoving(false); setDeleteProgress(null); }
      if (deletionController.current === controller) deletionController.current = null;
    }
  };
  // 用仓库里已保存的凭证直接提交任务：前端只传邮箱，不读取/复制密码与 2FA 密钥。
  async function runAction(kind) {
    const emails = [...selection.selected];
    if (acting || removing || busy || readFailed || deletionController.current || !emails.length) return;
    setPendingAction(null);
    setActing(true);
    try {
      const login = kind === 'login';
      const path = login ? '/sub2api/login/batch' : '/sub2api/login/export';
      const body = login
        ? {emails, smsLink: '', dumbTest: false}
        : {emails, mode: 'oauth', split: 'one', importToSub2: false};
      const result = await request(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      if (result?.ok !== true || result.started !== true) throw new Error();
      notify(login ? `已受理 ${emails.length} 个账号的登录并导入任务` : `已开始导出 ${emails.length} 个账号`, 'success');
      selection.clear();
      if (login) onSectionChange?.('login-batch');
    } catch (err) {
      notify(`任务未受理：${friendlyError(err, '请核对任务状态')}`, 'error');
    } finally { setActing(false); }
  }
  const plans = useMemo(() => [...new Set(accounts.map(item => item.plan).filter(Boolean))], [accounts]);
  const selectedOnly = selection.only ? selection.selected : null;
  const {matches: filtered, counts} = useMemo(() => vaultMatches(accounts, filters, selectedOnly), [accounts, filters, selectedOnly]);
  const pageCount = productPageCount(filtered.length, pageSize);
  const currentPage = clampProductPage(page, filtered.length, pageSize);
  const pageStart = (currentPage - 1) * pageSize;
  const pageRows = filtered.slice(pageStart, pageStart + pageSize);
  useEffect(() => { if (page !== currentPage) setPage(currentPage); }, [page, currentPage]);
  const loading = busy || readFailed === null;
  const change = patch => { setFilters(current => ({...current, ...patch})); setPage(1); };
  const reset = () => { change(VAULT_FILTERS); selection.setOnly(false); };
  const dirty = selection.only || Object.keys(filters).some(key => filters[key] !== VAULT_FILTERS[key]);
  const changePageSize = value => {
    const next = Number(value);
    if (!ACCOUNT_PAGE_SIZES.includes(next)) return;
    setPage(pageForSize(currentPage, pageSize, next));
    setPageSize(next);
  };
  const noData = accounts.length === 0;
  const unavailable = noData && (loading || readFailed);
  const range = pageRows.length ? `${pageStart + 1}–${pageStart + pageRows.length}` : '0';
  return (
    <AtlasProvider className="login-studio ls-vault account-desk" role="region" aria-label="账号仓库" hidden={hidden}>
      <section className="ls-sheet">
        <AccountHeader icon={Database} title="已存账号" total={unavailable ? null : accounts.length}
          summary={loading ? '正在读取…' : unavailable ? '读取失败' : `${selection.only ? '已选中' : '显示'} ${range} / ${filtered.length}`}
          inputRef={searchInput} search={filters.search} onSearch={search => change({search})} searchLabel="搜索账号邮箱或远端 ID"
          refreshLabel="刷新账号仓库" onRefresh={load} loading={busy} disabled={removing} reset={reset} dirty={dirty}
          extra={<><button type="button" className="ls-refine" aria-expanded={advanced} aria-label="更多仓库筛选" aria-controls={advancedId}
            onClick={() => setAdvanced(!advanced)}><ListFilter size={16}/><span>精筛</span>{advancedCount > 0 && <b>{advancedCount}</b>}</button>
            {canAdd && <AtlasCharge className="ls-add-key" aria-haspopup="dialog" onClick={() => setAdding(true)}
              disabled={loading || readFailed || removing}><UserPlus size={16}/>添加账号</AtlasCharge>}</>}
          advanced={<div id={advancedId} className="ls-refinements" hidden={!advanced}>
            {advanced && VAULT_ADVANCED.map(([field,label,choices]) => <label key={field}><span>{label}</span>
              <AtlasSelect label={label} value={filters[field]} onChange={value => change({[field]: value})}
                options={choices.map(([value,text]) => ({value,label:text}))}/></label>)}
          </div>}>
          <AtlasSegments label="仓库导入状态" value={filters.status} onChange={status => change({status})}
            options={VAULT_STATES.map(([value, label]) => ({value, label, count: unavailable ? undefined : counts[value]}))}/>
          <AtlasSelect label="会员筛选" value={filters.plan} onChange={plan => change({plan})}
            options={[{value:'', label:'全部会员'}, ...plans.map(value => ({value, label:value})),
              ...(filters.plan && !plans.includes(filters.plan) ? [{value:filters.plan, label:filters.plan, disabled:true}] : [])]}/>
          <AtlasSelect label="记录筛选" value={filters.record} options={VAULT_HISTORY} onChange={record => change({record})}/>
          <AtlasSelect label="仓库排序" value={filters.sort} options={VAULT_ORDER} icon={<ArrowDownUp size={14}/>} onChange={sort => change({sort})}/>
        </AccountHeader>
        {readFailed && !busy && !noData && <div className="al-error" role="alert"><AlertCircle size={15}/>读取失败，保留上次的仓库记录。
          <button type="button" className="al-link" onClick={load}>重试</button></div>}
        {!noData && <AccountSelection keys={pageRows.map(row => row.email)} selection={selection}
          onInspect={() => setInspect(accounts.filter(row => selection.selected.has(row.email)).map(vaultSummary))}
          onOnly={() => { selection.setOnly(!selection.only); setPage(1); }}
          disabled={loading || readFailed || removing || acting}
          action={<div className="ls-vault-actions">
            <AtlasCharge className="ls-review-key ls-delete-key" loading={removing}
              disabled={!selection.selected.size || loading || readFailed || acting}
              onClick={() => requestDelete([...selection.selected], true)}>
              <Trash2 size={15}/>{removing ? `删除中 ${deleteProgress?.attempted ?? 0}/${deleteProgress?.total ?? 0}` : '批量删除'}
            </AtlasCharge>
            {onReview && <AtlasCharge className="ls-review-key" ref={reviewButton} variant="accent"
              disabled={!selection.selected.size || loading || readFailed || removing || acting}
              onClick={() => setPendingAction('login')}>
              <KeyRound size={15}/>批量登录并导入 Sub2API
            </AtlasCharge>}
          </div>}
          onClear={selection.clear}>
          <span className="al-hint">勾选后可跨页核对</span>
        </AccountSelection>}
        {deleteReport && <p className="ls-delete-report" role="status">
          {deleteReport.remaining.length ? <AlertCircle size={15}/> : <Check size={15}/>}
          已确认删除 {deleteReport.confirmed.length} 个
          {deleteReport.remaining.length > 0 && ` · ${deleteReport.remaining.length} 个未确认，请核对仓库；仍存在的账号保留勾选。`}
        </p>}
        <div className="ls-ledger" data-login-actions={!!onLogin} role="region" aria-label="已存账号列表" aria-busy={busy} tabIndex={filtered.length ? 0 : undefined}>
          {filtered.length ? <table role="table" aria-label="账号及导入状态">
            <thead role="rowgroup"><tr role="row">
              <th scope="col">账号</th><th scope="col">会员</th><th scope="col">密码</th><th scope="col">2FA 密钥</th>
              <th scope="col">导入状态</th><th scope="col">更新时间</th><th scope="col">操作</th>
            </tr></thead>
            <tbody role="rowgroup">
              {pageRows.map((item, index) => {
                const rowNumber = pageStart + index + 1;
                return <tr key={item.email} role="row" data-checked={selection.selected.has(item.email)}>
                <th scope="row" role="rowheader"><div>
                  <AtlasCheckbox label={`选择账号：${item.email}`} checked={selection.selected.has(item.email)} disabled={loading || readFailed || removing || acting} onChange={() => selection.toggle([item.email])}/>
                  <span aria-hidden="true" className="ls-index">{String(rowNumber).padStart(2, '0')}</span>
                  <button type="button" className="ls-name" id={`ls-account-${rowNumber}`} onClick={() => setInspect([vaultSummary(item)])}>{item.email}</button>
                </div></th>
                <td role="cell"><small aria-hidden="true">会员</small>{item.plan || '—'}{item.planExpiresAt && <span className="ls-expiry">{compactTime(item.planExpiresAt, recordTime).split(' ')[0]} 到期</span>}</td>
                <td role="cell"><small aria-hidden="true">密码</small>
                  <button type="button" className="ls-safety" aria-haspopup="dialog" data-present={item.passwordSaved === true}
                    aria-label={`查看密码保存状态：第 ${rowNumber} 行，${passwordLabel(item.passwordSaved)}`}
                    onClick={() => setProtection({row: item, factor: false})}>
                    {item.passwordSaved ? <><span aria-hidden="true">••••</span> 已存</> : passwordLabel(item.passwordSaved)}
                  </button>
                </td>
                <td role="cell"><small aria-hidden="true">2FA 密钥</small>
                  <button type="button" className="ls-safety" aria-haspopup="dialog" data-present={['key','link'].includes(item.factor)}
                    aria-label={`查看 2FA 密钥状态：第 ${rowNumber} 行，${factorLabel[item.factor]}`}
                    onClick={() => setProtection({row: item, factor: true})}>
                    <ShieldCheck size={14}/>{factorLabel[item.factor]}<ChevronRight size={12}/>
                  </button>
                </td>
                <td role="cell"><small aria-hidden="true">导入状态</small><span className="ls-import-state" data-tone={item.status === 'imported' ? 'ok' : item.status === 'failed' ? 'error' : 'plain'}>
                  {item.status === 'imported' ? <Check size={14}/> : item.status === 'failed' ? <AlertCircle size={14}/> : <i/>}{item.label}</span></td>
                <td role="cell"><small aria-hidden="true">更新时间</small><time>{compactTime(item.updatedAt)}</time></td>
                <td role="cell" className="ls-action-cell" aria-describedby={`ls-account-${rowNumber}`}>
                  <div className="ls-row-actions">
                    {onLogin && <AtlasCharge className="ls-row-login" aria-label={`登录账号：${item.email}`}
                      disabled={busy || loading || readFailed || removing || acting} onClick={() => onLogin([item.email])}>
                      <LogIn size={16}/>登录
                    </AtlasCharge>}
                  <AtlasMore iconOnly label={`更多仓库操作：第 ${rowNumber} 行`} items={[
                    {label:'查看账号明细', icon:<Layers3/>, onClick:() => setInspect([vaultSummary(item)])},
                    ...(item.plan ? [{label:'筛选同类会员', icon:<ListFilter/>, onClick:() => change({plan:item.plan})}] : []),
                    {label:'删除仓库记录', icon:<Trash2/>, onClick:() => requestDelete([item.email]), danger:true, disabled:busy || removing || acting || readFailed},
                  ]}/>
                  </div>
                </td>
              </tr>;
              })}
            </tbody>
          </table> : unavailable ? <StudioEmpty kind={loading ? 'activity' : 'error'} size={154} busy={loading} title={loading ? '正在读取账号…' : '暂时无法读取仓库'}
            detail={!loading && '请稍后重新读取仓库。'}>{!loading && <button type="button" className="al-link" onClick={load}>重试</button>}</StudioEmpty> : !noData ?
            <StudioEmpty kind="search" size={144} title="没有匹配的账号" detail="调整搜索词或筛选条件，已选账号仍会保留。">
              <button type="button" className="ls-text-key" onClick={() => { reset(); searchInput.current?.focus(); }}><X size={14}/>清除筛选</button>
            </StudioEmpty> :
            <StudioEmpty kind="credentials" size={154} title="仓库里还没有账号" detail={canAdd ? '用上方「添加账号」登记邮箱。' : '登录回传保存的账号会出现在这里。'}/>}
        </div>
        {filtered.length > 0 && <AtlasPagination label="账号" page={currentPage} pageCount={pageCount} total={filtered.length}
          pageSize={pageSize} pageSizeOptions={ACCOUNT_PAGE_SIZES} onPageChange={setPage} onPageSizeChange={changePageSize}/>}
        <p className="ls-note"><ShieldCheck size={15}/>仅展示账号摘要。未确认表示没有明确的导入回执。</p>
        <span aria-hidden="true" className="atlas-frame-corner bl"/>
      </section>
      {inspect && <AccountInspector records={inspect} onClose={() => setInspect(null)}/>}
      {protection && <VaultProtection {...protection} request={request} notify={notify} canReveal={canReveal} onClose={() => setProtection(null)}/>}
      {canAdd && adding && <VaultRegistration request={request} notify={notify} emails={emails} onClose={() => setAdding(false)}
        onSaved={count => {
          setAdding(false);
          notify(`已存入账号仓库：${count} 个账号。${dirty ? '当前筛选条件仍保留。' : ''}`, 'success');
          load();
        }}/>}
      <AtlasConfirm open={!!deleting} title={deleting?.batch ? `确认批量删除 ${deleting.emails.length} 个账号？` : '删除仓库记录？'}
        description={<>将从本地仓库删除以下 {deleting?.emails.length ?? 0} 个账号及其保存资料，此操作无法撤销。不会删除远端 Sub2API 账号。
          {deleting?.batch && '包含跨页及当前筛选外已勾选的账号；只处理下方确认清单。'}
          <span className="ls-delete-targets" tabIndex={0} aria-label="本次待删除账号清单">{deleting?.emails.join('\n')}</span>
        </>}
        confirmText="确认删除" onCancel={() => setDeleting(null)} onConfirm={remove}/>
      <AtlasConfirm open={pendingAction === 'login'} title="批量登录并导入 Sub2API"
        description={`对所选 ${selection.selected.size} 个账号执行「批量登录并导入 Sub2API」？流程：登录 GPT → 退出其他会话（保留当前）→ Codex OAuth → 自动导入 Sub2API，不改 2FA。已有 Sub2API 账号会被原地更新。`}
        confirmText="开始批量登录" onCancel={() => setPendingAction(null)} onConfirm={() => runAction('login')}/>
    </AtlasProvider>
  );
}

/** 运行日志：按来源保留/筛选 + 可配置最大条数 + 深色终端展示。 */
const LOG_SOURCES = [
  {value: '', label: '全部'},
  {value: '2fa', label: '改2FA'},
  {value: '2fa-batch', label: '批量2FA'},
  {value: 'login', label: '登录'},
  {value: 'login-batch', label: '批量登录'},
  {value: 'export', label: '导出'},
  {value: 'revive', label: '复活'},
  {value: 'codex', label: 'Codex回传'},
  {value: 'phone', label: '手机验证'},
  {value: 'import', label: '导入'},
  {value: 'system', label: '系统'},
];
const LOG_LIMIT_OPTIONS = [50, 100, 200, 500, 1000].map(value => ({value, label: `${value} 条`}));
// Only known channel names may create CSS properties. Hover never changes the request filter.
const CHANNEL_INK = new Map(LOG_SOURCES.filter(item => item.value).map(({value}) =>
  [value, {'--ls-channel-ink': `var(--ls-peek-${value}, transparent)`}]));

export function ActivityLogPanel({request}) {
  const [lines, setLines] = useState([]);
  const [source, setSource] = useState('');
  const [limit, setLimit] = useState(200);
  const [progress, setProgress] = useState(null);
  const timerRef = useRef(null);
  const terminal = useRef(null);
  const channelName = useId();
  // Keep the last good rows on a poll failure, but never label another filter's rows as current.
  const filterKey = `${source}:${limit}`;
  const activeFilter = useRef(filterKey);
  const [snapshot, setSnapshot] = useState('');
  const [failedFilter, setFailedFilter] = useState('');
  const [progressFailed, setProgressFailed] = useState(false);

  const loadLogs = useCallback(async () => {
    try {
      const query = new URLSearchParams({limit: String(limit)});
      if (source) query.set('source', source);
      const data = await request(`/sub2api/login/logs?${query.toString()}`);
      if (activeFilter.current !== filterKey) return;
      setLines(Array.isArray(data?.lines) ? data.lines : []);
      setSnapshot(filterKey);
      setFailedFilter('');
    } catch { if (activeFilter.current === filterKey) setFailedFilter(filterKey); }
  }, [request, source, limit, filterKey]);

  const loadProgress = useCallback(async () => {
    try {
      const data = await request('/sub2api/login/state');
      if (data?.export) setProgress(data.export);
      setProgressFailed(!data?.export);
    } catch { setProgressFailed(true); }
  }, [request]);

  useEffect(() => {
    activeFilter.current = filterKey;
    loadLogs(); loadProgress();
    timerRef.current = window.setInterval(() => { loadLogs(); loadProgress(); }, 2500);
    return () => window.clearInterval(timerRef.current);
  }, [loadLogs, loadProgress, filterKey]);

  const ex = progress || {};
  const exTotal = Number(ex.total || 0);
  const exDone = Number(ex.done || 0);
  const exPercent = exTotal ? Math.round((exDone / exTotal) * 100) : 0;
  const failed = failedFilter === filterKey;
  const loading = snapshot !== filterKey && !failed;
  const rows = snapshot === filterKey ? lines : [];
  const channel = LOG_SOURCES.find(item => item.value === source).label;
  const taskState = progressFailed ? (progress ? '上次读数' : '暂不可用')
    : !progress ? '读取中…' : ex.paused ? '已暂停' : ex.running ? '运行中' : '空闲';
  // Count only this unfiltered window, not the entire history or an unrequested channel.
  const counts = new Map();
  if (!source) for (const line of rows) {
    const key = line.source || 'system';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const preview = (key, active) => {
    if (key) terminal.current.style.setProperty(`--ls-peek-${key}`, active ? '#84caff1a' : '');
  };
  const jump = end => {
    const panel = terminal.current;
    panel.focus({preventScroll: true});
    panel.scrollTop = end ? panel.scrollHeight : 0;
  };

  return (
    <AtlasProvider className="login-studio ls-activity" role="region" aria-label="运行日志">
      <Filament frame={false} className="ls-sheet ls-meter">
        <h2><TideSignal size={23}/>导出进度</h2>
        <span className="ls-task-state" data-running={!!ex.running && !ex.paused && !progressFailed}>{taskState}</span>
        <div className="ls-scale">
          <strong>{progress ? `${exDone} / ${exTotal}` : '—'}</strong>
          <div role="progressbar" aria-label="导出任务完成比例" aria-valuenow={exTotal ? exPercent : undefined}>
            <i style={{width: `${exPercent}%`}}/>
          </div>
          <b>{exTotal ? `${exPercent}%` : '—'}</b>
        </div>
        <span className="ls-interval"><TimerReset size={15}/>每 2.5 秒读取</span>
      </Filament>

      <section className="ls-stream" aria-label="日志筛选与记录">
        <div className="ls-channel-panel">
          <div className="ls-channels" role="radiogroup" aria-label="日志来源筛选">
            <h2><ListFilter size={16}/>日志来源</h2>
            {LOG_SOURCES.map(item => <label key={item.value}
              onPointerEnter={event => { if (event.pointerType === 'mouse') preview(item.value, true); }}
              onPointerLeave={() => preview(item.value, false)}>
              <input type="radio" name={channelName} value={item.value} checked={source === item.value} onChange={() => setSource(item.value)}/>
              <span>{item.label}{counts.has(item.value) && <b title="当前窗口内的条数">{counts.get(item.value)}</b>}</span>
            </label>)}
          </div>
          <label className="ls-source-select">日志来源
            <AtlasSelect label="日志来源" value={source} options={LOG_SOURCES} onChange={setSource}/>
          </label>
          <label className="ls-limit">保留最近
            <AtlasSelect label="保留最近" value={limit} options={LOG_LIMIT_OPTIONS} onChange={setLimit}/>
          </label>
        </div>
        <div className="ls-terminal">
          <header className="ls-terminal-head">
            <h2>{channel}<small>{snapshot === filterKey ? `${rows.length} 条` : '—'}</small></h2>
            <span className="ls-terminal-note"><AlertCircle size={14}/>日志可能包含敏感信息</span>
            <div className="ls-jump">
              <button type="button" className="ls-key" onClick={() => jump(false)} disabled={!rows.length} title="跳到首条" aria-label="跳到首条"><ArrowUp size={16}/></button>
              <button type="button" className="ls-key" onClick={() => jump(true)} disabled={!rows.length} title="跳到末条" aria-label="跳到末条"><ArrowDown size={16}/></button>
            </div>
          </header>
          {failed && rows.length > 0 && <div role="status" className="ls-stale">读取失败，保留上次结果。正在等待下次读取。</div>}
          <div ref={terminal} className="ls-terminal-body" role="region" aria-label="运行日志终端" tabIndex={0} aria-busy={loading}>
            {rows.length ? rows.map((line, idx) => <div className="ls-line" key={idx} data-source={line.source || 'system'}
              style={!source ? CHANNEL_INK.get(line.source || 'system') : undefined}>
              <time>{compactTime(line.t, logTime)}</time><span>{line.source || 'system'}</span><span>{line.msg}</span>
            </div>) : <StudioEmpty kind={failed ? 'error' : 'activity'} size={164} busy={loading}
              title={loading ? '正在读取日志…' : failed ? '暂时无法读取日志' : source ? `暂无${channel}日志` : '暂无运行日志'}
              detail={!loading && (failed ? '稍后将自动重试。' : source ? '可切回全部来源查看其他记录。' : '登录、导出与导入任务的记录会显示在这里。')}>
              {source && !loading && <button type="button" className="ls-text-key" onClick={() => { setSource(''); jump(false); }}><ListFilter size={14}/>查看全部来源</button>}
            </StudioEmpty>}
          </div>
        </div>
      </section>
    </AtlasProvider>
  );
}
