import {AtlasSwitch} from './AtlasActions.jsx';
import {AtlasSelect} from './AtlasChoice.jsx';
import {Palette, ArrowUpRight} from './AtlasGlyphs.jsx';
import React, {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  CloudDownload,
  ExternalLink,
  GitBranch,
  KeyRound,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Settings2,
  ShieldCheck,
  Trash2,
  UserCircle,
  UserPlus,
  Users,
  X,
} from './AtlasGlyphs.jsx';
import {AtlasButton, Contours} from './atlas.js';
import {AtlasBlank} from './AtlasBlank.jsx';
import './preferencesStudio.css';
import './blankServiceStates.css';

import {AUTH_MODES, isAdmin, normalizeMode, normalizeUser, roleLabel} from './authModel.js';
import {
  DEFAULT_SHOP_BATCH_SYNC_INTERVAL_SECONDS,
  MAX_SHOP_BATCH_SYNC_INTERVAL_SECONDS,
  MIN_SHOP_BATCH_SYNC_INTERVAL_SECONDS,
  normalizeShopBatchSyncInterval,
} from './shopBatchSyncModel.js';
import {normalizeBackupList, normalizeVersionInfo, versionBlockReason, versionStatusLabel} from './versionModel.js';
import {requestServiceRestart} from './versionRestart.js';

const EMPTY_BASIC = {site_name: '', announcement: '', contact_email: '', timezone: 'Asia/Shanghai', base_url: ''};
const GITHUB_REPOSITORY_URL = 'https://github.com/qion888/ldsub2api';
const MODE_OPTIONS = [
  {value: AUTH_MODES.SELF_USE, label: '自用模式'},
  {value: AUTH_MODES.EXTERNAL, label: '对外模式'},
];
const LOG_LEVEL_OPTIONS = ['debug', 'info', 'warning', 'error'].map(value => ({value, label: value}));
const ROLE_OPTIONS = [
  {value: 'user', label: '普通用户'},
  {value: 'admin', label: '管理员'},
];
const EMPTY_SYSTEM = {
  session_ttl_hours: 24,
  shop_batch_sync_interval_seconds: DEFAULT_SHOP_BATCH_SYNC_INTERVAL_SECONDS,
  maintenance_mode: false,
  log_level: 'info',
  force_login: true,
  allow_user_reclaim: false,
  allow_user_sub2api_import: false,
};

// Session identities deliberately omit enabled. Keep the API's explicit
// account state for the management list without changing session policy.
function asMember(value) {
  const source = value?.user || value;
  const member = normalizeUser(source);
  return member && typeof source?.enabled === 'boolean' ? {...member, enabled: source.enabled} : member;
}

function asUsers(payload) {
  const list = Array.isArray(payload) ? payload : payload?.items;
  return Array.isArray(list) ? list.map(asMember).filter(Boolean) : [];
}

function settingsPart(payload, key, fallback) {
  return payload?.[key] && typeof payload[key] === 'object' ? {...fallback, ...payload[key]} : {...fallback};
}

function formatVersionDate(value) {
  if (!value) return '未知时间';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '未知时间' : date.toLocaleString('zh-CN', {hour12: false});
}

function formatBackupSize(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function backupReasonLabel(value) {
  return ({
    manual: '手动备份',
    'before-update': '升级前自动备份',
    'before-restore': '恢复前安全备份',
    'before-rollback': '回退前安全备份',
  })[String(value || '')] || '系统备份';
}

// The same index powers the ruler, section headings and local find. No account
// data or input values are searched, and only visible categories are indexed.
const GROUPS = {
  site: ['站点信息', '站点名称 时区 公告'],
  contact: ['联系与服务', '联系邮箱 服务地址 URL'],
  session: ['运行与会话', '运行模式 自用 对外 会话有效期 登录时间'],
  access: ['访问权限', '允许公开注册 强制登录 匿名 普通用户 401 找回 Sub2API 导入 JSON'],
  sync: ['同步与维护', '批量同步店铺间隔 日志级别 维护模式'],
  create: ['创建用户', '新账号 临时密码 显示名称 角色 管理员'],
  members: ['用户列表', '修改角色 账号状态 重置密码 删除用户'],
  release: ['版本与更新', '检查更新 立即更新 GitHub 工作树 分支 安装来源'],
  data: ['数据兼容与备份', '数据库 SQLite 完整性 立即备份 回退上次升级'],
  backups: ['数据备份记录', '备份历史 恢复 删除 校验摘要'],
  appearance:['本机外观','主题 浅色 深色 颜色 字体 排版 布局 动效'],
  identity: ['我的账号', '账号信息 用户名 身份 角色'],
  password: ['修改登录密码', '当前密码 新密码 确认密码'],
};
const PROFILE = {id: 'profile', title: '我的账号', short: '账号', icon: UserCircle, groups: ['identity', 'appearance', 'password']};
const CATEGORIES = [
  {id: 'basic', title: '基础设置', short: '基础', icon: SlidersHorizontal, groups: ['site', 'contact']},
  {id: 'system', title: '系统设置', short: '系统', icon: Settings2, groups: ['session', 'access', 'sync']},
  {id: 'users', title: '用户管理', short: '用户', icon: Users, groups: ['create', 'members']},
  {id: 'version', title: '版本与更新', short: '版本', icon: GitBranch, groups: ['release', 'data', 'backups']},
  PROFILE,
];

function ErrorNotice({message}) {
  return message ? <div className="ps-notice" data-tone="error" role="alert"><AlertTriangle size={16}/>{message}</div> : null;
}

function SettingsBlank({kind, size = 132, title, detail, busy = false}) {
  return <div className="ps-blank-state" role="status">
    <div className="ps-blank-art" aria-hidden="true">
      {busy ? <RefreshCw size={20} className="spin"/> : <AtlasBlank kind={kind} size={size}/>}
    </div>
    <strong>{title}</strong>{detail && <span>{detail}</span>}
  </div>;
}

function SettingsFinder({categories, onJump, disabled}) {
  const listId = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const list = useRef(null);
  const needle = query.trim().toLowerCase();
  const matches = categories.flatMap(category => category.groups
    .filter(id => `${category.title} ${GROUPS[id].join(' ')}`.toLowerCase().includes(needle))
    .map(id => ({id, category})));
  const choose = match => {
    if (!match) return;
    setOpen(false);
    setQuery('');
    onJump(match.category.id, match.id);
  };
  useEffect(() => {
    if (open) list.current?.children[index]?.scrollIntoView({block: 'nearest'});
  }, [open, index]);
  const navigate = event => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (matches.length) setIndex(open ? (index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length : 0);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      choose(matches[index]);
    }
  };
  return <div className="ps-finder">
    <div className="ps-entry">
      <Search size={16}/>
      <input type="search" role="combobox" aria-label="搜索设置" placeholder="搜索设置" disabled={disabled}
        aria-expanded={open} aria-autocomplete="list" aria-controls={open ? listId : undefined}
        aria-activedescendant={open && matches[index] ? `${listId}-${index}` : undefined}
        value={query} onFocus={() => { setIndex(0); setOpen(true); }} onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)} onKeyDown={navigate} autoComplete="off"
        onChange={event => { setQuery(event.target.value); setOpen(true); setIndex(0); }}/>
    </div>
    {open && <div className="ps-index" id={listId} role="listbox" aria-label="匹配的设置分组" ref={list}
      onMouseDown={event => event.preventDefault()}>
      {matches.map(({id, category}, i) => <div key={id} role="option" id={`${listId}-${i}`} aria-selected={index === i}
        onClick={() => choose({id, category})}>
        <span>{category.title}</span><ChevronRight size={12}/>{GROUPS[id][0]}
      </div>)}
      {!matches.length && <div role="option" aria-disabled="true">没有匹配的设置</div>}
    </div>}
  </div>;
}

function CategoryRuler({categories, tab, onSelect, prefix, changed}) {
  const activeIndex = categories.findIndex(item => item.id === tab);
  const move = event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const count = categories.length;
    const next = {ArrowLeft: (activeIndex + count - 1) % count, ArrowRight: (activeIndex + 1) % count,
      Home: 0, End: count - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.currentTarget.querySelectorAll('[role="tab"]')[next].focus();
  };
  return <div className="ps-ruler" role="tablist" aria-label="设置分类" onKeyDown={move}
    style={{'--ps-count': categories.length, '--ps-index': activeIndex}}>
    {categories.map(({id, title, short, icon: Icon}) => <button key={id} type="button" role="tab" id={`${prefix}-tab-${id}`}
      data-ps-tab={id} aria-label={changed[id] ? `${title}，未保存` : title} aria-controls={`${prefix}-page-${id}`}
      tabIndex={tab === id ? 0 : -1} aria-selected={id === tab} onFocus={() => onSelect(id)} onClick={() => onSelect(id)}>
      <Icon size={17}/><span>{title}</span><small>{short}</small>{changed[id] && <i title="未保存"/>}
    </button>)}
    <i className="ps-cursor" aria-hidden="true"/>
  </div>;
}

function Group({name, children, hint, badge, wide = false}) {
  const heading = useId();
  return <section className={`ps-group${wide ? ' ps-wide' : ''}`} aria-labelledby={heading} data-ps-section={name} tabIndex={-1}>
    <header><h2 id={heading}>{GROUPS[name][0]}</h2>{hint && <p>{hint}</p>}{badge}</header>
    <div className="ps-group-body">{children}</div>
  </section>;
}

function SaveRow({changed, saving, label, onSave}) {
  return <div className="ps-actions ps-save">
    {changed && <span role="status">有未保存的更改</span>}
    <AtlasButton variant="accent" type="button" onClick={onSave} disabled={saving}>
      <Save/>{saving ? '保存中' : label}
    </AtlasButton>
  </div>;
}

function SwitchRow({label, hint, ...props}) {
  return <label className="ps-switch">
    <input type="checkbox" {...props}/><span>{label}<small>{hint}</small></span>
  </label>;
}

function ResetDialog({account, password, onEdit, onClose, onSubmit, busy, error}) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector('input').focus();
    return () => dialog.close();
  }, []);
  return <dialog className="ps-reset" ref={ref} aria-label="重置用户密码" onCancel={onClose}
    onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <form onSubmit={onSubmit}>
      <header><h2>重置密码</h2><button className="ps-key" type="button" aria-label="关闭" onClick={onClose}><X/></button></header>
      <p>账号：{account}</p>
      <label className="ps-field"><span>新密码</span>
        <input type="password" value={password} onChange={event => onEdit(event.target.value)} autoComplete="new-password" placeholder="8–256 个字符"/>
      </label>
      <ErrorNotice message={error}/>
      <div className="ps-actions">
        <AtlasButton type="button" onClick={onClose}>取消</AtlasButton>
        <AtlasButton variant="accent" type="submit" disabled={busy || !password}><Check/>{busy ? '保存中' : '确认重置'}</AtlasButton>
      </div>
    </form>
  </dialog>;
}

export default function SettingsView({renderHeading, request, appearance, user, mode, notify, onUserUpdated, onModeChange, onSystemUpdated, onPasswordChanged, initialTab = null}) {
  const admin = isAdmin(user);
  const categories = admin ? CATEGORIES : [PROFILE];
  const startTab = categories.find(item => item.id === initialTab)?.id || categories[0].id;
  const [selection, setTab] = useState(startTab);
  const tab = admin ? selection : PROFILE.id;
  const prefix = useId();
  const panel = useRef(null);
  const [jump, setJump] = useState('');
  const [filter, setFilter] = useState('');
  const [savedBasic, setSavedBasic] = useState(null);
  const [savedSystem, setSavedSystem] = useState(null);
  const [basic, setBasic] = useState(EMPTY_BASIC);
  const [system, setSystem] = useState(EMPTY_SYSTEM);
  const [settingsMode, setSettingsMode] = useState(normalizeMode(mode));
  const [allowRegistration, setAllowRegistration] = useState(false);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [usersBusy, setUsersBusy] = useState(false);
  // Read status is separate from create/edit activity; a failure is never a successful empty list.
  const [usersRead, setUsersRead] = useState('idle');
  const [usersError, setUsersError] = useState('');
  const [error, setError] = useState('');
  const [newUser, setNewUser] = useState({username: '', password: '', display_name: '', role: 'user'});
  const [creatingUser, setCreatingUser] = useState(false);
  const [resetId, setResetId] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [passwordForm, setPasswordForm] = useState({current_password: '', password: '', confirm_password: ''});
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [versionInfo, setVersionInfo] = useState(null);
  const [versionBusy, setVersionBusy] = useState('');
  const [versionRestarting, setVersionRestarting] = useState(false);
  const [versionError, setVersionError] = useState('');
  const [backupBusy, setBackupBusy] = useState('');

  const loadUsers = async () => {
    if (!admin) return;
    setUsersBusy(true);
    setUsersRead('pending');
    setUsersError('');
    try {
      const payload = await request('/users');
      setUsers(asUsers(payload));
      setUsersRead('ready');
    } catch (requestError) {
      setUsersRead('failed');
      setUsersError(requestError.message || '用户列表加载失败');
    } finally {
      setUsersBusy(false);
    }
  };

  const loadVersion = async () => {
    if (!admin) return;
    setVersionBusy('load');
    setVersionError('');
    try {
      const info = await request('/version');
      // The aggregate endpoint already includes backup metadata. Only use the
      // dedicated endpoint when talking to an older backend without that field.
      let backups = info?.backups;
      if (!backups) {
        try {
          backups = await request('/version/backups');
        } catch (requestError) {
          if (requestError.status !== 404) throw requestError;
        }
      }
      setVersionInfo(normalizeVersionInfo({...info, backups: normalizeBackupList(backups)}));
    } catch (requestError) {
      setVersionError(requestError.message || '版本信息加载失败');
    } finally {
      setVersionBusy('');
    }
  };

  const loadSettings = async () => {
    setLoading(true);
    setError('');
    if (!admin) {
      setLoading(false);
      return;
    }
    try {
      let payload;
      try {
        payload = await request('/settings');
      } catch (requestError) {
        if (requestError.status !== 404) throw requestError;
        const [basicPayload, systemPayload] = await Promise.all([
          request('/settings/basic'),
          admin ? request('/settings/system') : Promise.resolve({}),
        ]);
        payload = {basic: basicPayload, system: systemPayload};
      }
      const nextBasic = settingsPart(payload, 'basic', EMPTY_BASIC);
      setBasic(nextBasic);
      setSavedBasic(nextBasic);
      const nextSystem = settingsPart(payload, 'system', EMPTY_SYSTEM);
      nextSystem.shop_batch_sync_interval_seconds = normalizeShopBatchSyncInterval(nextSystem.shop_batch_sync_interval_seconds);
      setSystem(nextSystem);
      onSystemUpdated?.(nextSystem);
      setSettingsMode(normalizeMode(payload?.mode || mode));
      setAllowRegistration(Boolean(payload?.allow_registration));
      setSavedSystem({system: nextSystem, mode: normalizeMode(payload?.mode || mode), registration: Boolean(payload?.allow_registration)});
      // The settings form is independent from the heavier admin panels. Paint
      // it as soon as its own payload is ready, then hydrate secondary data.
      setLoading(false);
      if (admin) {
        void loadUsers();
        void loadVersion();
      }
    } catch (requestError) {
      setError(requestError.message || '设置加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setTab(startTab);
  }, [admin, startTab, user?.id]);

  useEffect(() => {
    loadSettings();
    // The settings endpoint is scoped by the authenticated session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, user?.id]);

  const saveBasic = async () => {
    setSaving(true);
    setError('');
    try {
      let result;
      try {
        result = await request('/settings/basic', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(basic)});
      } catch (requestError) {
        if (requestError.status !== 404) throw requestError;
        result = await request('/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({basic})});
      }
      const nextBasic = settingsPart(result, 'basic', basic);
      setBasic(nextBasic);
      setSavedBasic(nextBasic);
      notify?.('基础设置已保存');
    } catch (requestError) {
      setError(requestError.message || '基础设置保存失败');
    } finally {
      setSaving(false);
    }
  };

  const saveSystem = async () => {
    if (!admin) return;
    setSaving(true);
    setError('');
    try {
      const payload = {mode: settingsMode, allow_registration: allowRegistration, ...system};
      let result;
      try {
        result = await request('/settings/system', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)});
      } catch (requestError) {
        if (requestError.status !== 404) throw requestError;
        result = await request('/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({mode: settingsMode, allow_registration: allowRegistration, system})});
      }
      const nextSystem = settingsPart(result, 'system', system);
      nextSystem.shop_batch_sync_interval_seconds = normalizeShopBatchSyncInterval(nextSystem.shop_batch_sync_interval_seconds);
      setSystem(nextSystem);
      onSystemUpdated?.(nextSystem);
      setSettingsMode(normalizeMode(result?.mode || settingsMode));
      if (result?.allow_registration !== undefined) setAllowRegistration(Boolean(result.allow_registration));
      const nextMode = normalizeMode(result?.mode || settingsMode);
      setSavedSystem({system: nextSystem, mode: nextMode, registration: Boolean(result?.allow_registration ?? allowRegistration)});
      onModeChange?.({
        mode: nextMode,
        auth_required: result?.auth_required,
        force_login: result?.force_login ?? result?.system?.force_login,
        allow_user_reclaim: result?.allow_user_reclaim ?? result?.system?.allow_user_reclaim,
        allow_user_sub2api_import: result?.allow_user_sub2api_import ?? result?.system?.allow_user_sub2api_import,
      });
      notify?.('系统设置已保存');
    } catch (requestError) {
      setError(requestError.message || '系统设置保存失败');
    } finally {
      setSaving(false);
    }
  };

  const createUser = async event => {
    event.preventDefault();
    if (!newUser.username.trim() || !newUser.password) {
      setError('请输入新用户账号和密码');
      return;
    }
    setCreatingUser(true);
    setError('');
    try {
      const created = await request('/users', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...newUser, username: newUser.username.trim()}),
      });
      const normalized = asMember(created);
      if (normalized) setUsers(current => [...current.filter(item => item.id !== normalized.id), normalized]);
      setNewUser({username: '', password: '', display_name: '', role: 'user'});
      notify?.('用户已创建');
      onUserUpdated?.(normalized);
    } catch (requestError) {
      setError(requestError.message || '用户创建失败');
    } finally {
      setCreatingUser(false);
    }
  };

  const updateUser = async (entry, patch) => {
    setUsersBusy(true);
    setError('');
    try {
      const result = await request(`/users/${entry.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(patch),
      });
      const normalized = asMember(result) || {...entry, ...patch};
      setUsers(current => current.map(item => item.id === entry.id ? normalized : item));
      notify?.('用户设置已更新');
    } catch (requestError) {
      setError(requestError.message || '用户更新失败');
    } finally {
      setUsersBusy(false);
    }
  };

  const removeUser = async entry => {
    if (entry.id === user?.id) return;
    if (!window.confirm(`删除用户“${entry.username}”？`)) return;
    setUsersBusy(true);
    setError('');
    try {
      await request(`/users/${entry.id}`, {method: 'DELETE'});
      setUsers(current => current.filter(item => item.id !== entry.id));
      notify?.('用户已删除');
    } catch (requestError) {
      setError(requestError.message || '用户删除失败');
    } finally {
      setUsersBusy(false);
    }
  };

  const resetUserPassword = async event => {
    event.preventDefault();
    if (!resetId || !resetPassword) return;
    setResetBusy(true);
    setError('');
    try {
      await request(`/users/${resetId}/password`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({password: resetPassword}),
      });
      setResetId(null);
      setResetPassword('');
      notify?.('密码已重置');
    } catch (requestError) {
      setError(requestError.message || '密码重置失败');
    } finally {
      setResetBusy(false);
    }
  };

  const changeOwnPassword = async event => {
    event.preventDefault();
    const currentPassword = passwordForm.current_password;
    const nextPassword = passwordForm.password;
    if (!currentPassword || !nextPassword) {
      setError('请输入当前密码和新密码');
      return;
    }
    if (nextPassword !== passwordForm.confirm_password) {
      setError('两次输入的新密码不一致');
      return;
    }
    setPasswordBusy(true);
    setError('');
    try {
      await request('/auth/password', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({current_password: currentPassword, password: nextPassword}),
      });
      setPasswordForm({current_password: '', password: '', confirm_password: ''});
      notify?.('密码已更新，请重新登录');
      await onPasswordChanged?.();
    } catch (requestError) {
      setError(requestError.message || '密码更新失败');
    } finally {
      setPasswordBusy(false);
    }
  };

  const restartVersionService = async () => {
    setVersionRestarting(true);
    setVersionError('');
    try {
      await requestServiceRestart(request, notify);
    } catch (requestError) {
      setVersionError(requestError.message || '重启服务失败');
      setVersionRestarting(false);
    }
  };

  const checkVersionUpdates = async () => {
    setVersionBusy('check');
    setVersionError('');
    try {
      const result = normalizeVersionInfo(await request('/version/check', {method: 'POST'}));
      setVersionInfo(result);
      notify?.(result.message || (result.update_available ? '发现可用更新' : '当前已是最新版本'));
    } catch (requestError) {
      setVersionError(requestError.message || '检查更新失败');
    } finally {
      setVersionBusy('');
    }
  };

  const installVersionUpdate = async () => {
    setVersionBusy('update');
    setVersionError('');
    try {
      let current = versionInfo;
      if (!current?.update_ready) {
        current = normalizeVersionInfo(await request('/version/check', {method: 'POST'}));
        setVersionInfo(current);
      }
      if (!current.update_available || !current.update_ready) {
        notify?.(current.message || versionBlockReason(current) || '当前已是最新版本');
        return;
      }
      if (!window.confirm(`将从 GitHub 更新到 ${current.latest_version || current.latest_short_commit}，是否继续？`)) return;
      const result = normalizeVersionInfo(await request('/version/update', {method: 'POST'}));
      setVersionInfo(previous => {
        const previousInfo = normalizeVersionInfo(previous || {});
        const candidates = [
          ...(result.backup ? [result.backup] : []),
          ...(result.backups?.items || []),
          ...previousInfo.backups.items,
        ];
        const items = candidates.filter((item, index, list) => (
          item?.id && list.findIndex(candidate => candidate?.id === item.id) === index
        ));
        return normalizeVersionInfo({
          ...previousInfo,
          ...result,
          backups: {
            ...previousInfo.backups,
            ...result.backups,
            ok: true,
            items,
            total: items.length,
            latest: items[0] || null,
          },
        });
      });
      notify?.(result.message || '版本更新完成');
    } catch (requestError) {
      setVersionError(requestError.message || '版本更新失败');
    } finally {
      setVersionBusy('');
    }
  };

  const createVersionBackup = async () => {
    setBackupBusy('create');
    setVersionError('');
    try {
      const result = await request('/version/backup', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reason: 'manual'}),
      });
      const created = result?.backup;
      setVersionInfo(current => normalizeVersionInfo({
        ...(current || {}),
        database: result?.database || current?.database,
        backups: {
          ...(current?.backups || {}),
          items: created ? [created, ...(current?.backups?.items || []).filter(item => item.id !== created.id)] : current?.backups?.items,
          total: created ? Number(current?.backups?.total || 0) + 1 : current?.backups?.total,
          latest: created || current?.backups?.latest,
        },
      }));
      notify?.('数据备份已完成');
    } catch (requestError) {
      setVersionError(requestError.message || '数据备份失败');
    } finally {
      setBackupBusy('');
    }
  };

  const deleteVersionBackup = async backup => {
    if (!backup?.id) return;
    if (!window.confirm(`删除 ${formatVersionDate(backup.created_at)} 的数据备份？删除后无法恢复。`)) return;
    setBackupBusy(`delete:${backup.id}`);
    setVersionError('');
    try {
      const result = await request(`/version/backups/${encodeURIComponent(backup.id)}`, {method: 'DELETE'});
      setVersionInfo(current => normalizeVersionInfo({...current, ...result, backups: result?.backups || current?.backups}));
      notify?.(result.message || '数据备份已删除');
    } catch (requestError) {
      setVersionError(requestError.message || '数据备份删除失败');
    } finally {
      setBackupBusy('');
    }
  };

  const restoreVersionBackup = async backup => {
    if (!backup?.id) return;
    if (!window.confirm(`将数据库恢复到 ${formatVersionDate(backup.created_at)} 的备份，现有数据会自动备份，继续吗？`)) return;
    setBackupBusy(`restore:${backup.id}`);
    setVersionError('');
    try {
      const result = await request('/version/restore', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({backup_id: backup.id}),
      });
      setVersionInfo(current => normalizeVersionInfo({...current, ...result, backups: current?.backups}));
      notify?.(result.message || '数据已恢复，请重启服务');
    } catch (requestError) {
      setVersionError(requestError.message || '数据恢复失败');
    } finally {
      setBackupBusy('');
    }
  };

  const rollbackVersionUpdate = async () => {
    const lastUpdate = versionInfo?.last_update;
    if (!lastUpdate?.can_rollback) return;
    if (!window.confirm('将恢复升级前的代码，并保留现有数据。回退后需重启服务，继续吗？')) return;
    setBackupBusy('rollback');
    setVersionError('');
    try {
      const result = await request('/version/rollback', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({backup_id: lastUpdate.backup_id, restore_data: false}),
      });
      setVersionInfo(current => normalizeVersionInfo({...current, ...result, status: 'updated', needs_restart: true, last_update: null}));
      notify?.(result.message || '代码已回退，请重启服务');
    } catch (requestError) {
      setVersionError(requestError.message || '代码回退失败');
    } finally {
      setBackupBusy('');
    }
  };

  useLayoutEffect(() => {
    if (!jump) return;
    const target = panel.current?.querySelector(`[data-ps-section="${jump}"]`) || panel.current;
    target?.focus({preventScroll: true});
    target?.scrollIntoView({block: 'nearest'});
    setJump('');
  }, [jump]);

  const changed = {
    basic: savedBasic && Object.keys(EMPTY_BASIC).some(key => basic[key] !== savedBasic[key]),
    system: savedSystem && (settingsMode !== savedSystem.mode || allowRegistration !== savedSystem.registration
      || Object.keys(EMPTY_SYSTEM).some(key => system[key] !== savedSystem.system[key])),
  };
  const external = settingsMode === AUTH_MODES.EXTERNAL;
  const editMode = value => {
    const nextMode = normalizeMode(value);
    setSettingsMode(nextMode);
    if (nextMode === AUTH_MODES.EXTERNAL && !external) {
      setSystem({...system, force_login: true, allow_user_reclaim: false, allow_user_sub2api_import: false});
    }
  };
  const closeReset = () => {
    setResetId(null);
    setResetPassword('');
    setError('');
  };
  const search = filter.trim().toLowerCase();
  const matchingUsers = !search ? users : users.filter(entry => [entry.username, entry.display_name].some(name => name.toLowerCase().includes(search)));
  const versionLocked = Boolean(versionBusy || versionRestarting || backupBusy);
  const announcementLength = Array.from(basic.announcement || '').length;

  const prefs = appearance?.current;
  const motion = !appearance?.reduced && prefs?.motion === 'on';
  const channels = motion ? [prefs.iconMotion, prefs.buttonMotion, prefs.pointerMotion].filter(value => value === 'on').length : 0;
  return <>
    {renderHeading?.({
      status: loading ? '正在读取设置' : error ? '设置读取或保存异常' : Object.values(changed).some(Boolean) ? '有未保存的更改' : '本机显示偏好',
      tone: error || Object.values(changed).some(Boolean) ? 'warn' : loading ? 'neutral' : 'good',
      action: {label:'本机外观', icon:SlidersHorizontal, disabled:loading || !prefs, onClick:() => { setTab('profile'); setJump('appearance'); }},
      readings: [
        {label:'当前主题', value:appearance?.theme === 'dark' ? '深色' : '浅色'},
        {label:'布局密度', value:({compact:'紧凑',standard:'标准',airy:'宽松'})[prefs?.density]},
        {label:'交互动效', value:appearance?.reduced ? '减弱' : motion ? '开启' : '关闭'},
      ],
      scale: {label:'图标、按钮与指针动效', value:channels, total:3},
    })}
    <section className="atlas pref-scope ps-settings" aria-label="设置">
    {admin && <div className="ps-tools">
      <CategoryRuler categories={categories} tab={tab} onSelect={setTab} prefix={prefix} changed={changed}/>
      <div className="ps-tools-end">
        <SettingsFinder categories={categories} disabled={loading} onJump={(id, group) => { setTab(id); setJump(group); }}/>
        <button className="ps-key" type="button" aria-label="刷新设置" title="刷新设置" onClick={loadSettings}
          disabled={loading || saving || usersBusy || versionLocked || creatingUser || passwordBusy}>
          <RefreshCw size={16} className={loading ? 'spin' : ''}/>
        </button>
      </div>
    </div>}
    <div className="ps-sheet">
      {!resetId && <ErrorNotice message={error}/>}
      {admin && categories.filter(item => item.id !== tab).map(item => <div hidden key={item.id} role="tabpanel"
        id={`${prefix}-page-${item.id}`} aria-labelledby={`${prefix}-tab-${item.id}`}/>)}
      <div ref={panel} role={admin ? 'tabpanel' : undefined} tabIndex={-1} className="ps-page" id={`${prefix}-page-${tab}`}
        aria-labelledby={admin ? `${prefix}-tab-${tab}` : undefined}>
        {loading ? <div className="ps-state" role="status"><RefreshCw size={18} className="spin"/>正在读取设置</div>
          : tab === 'profile' ? <>
            <Group name="identity" hint={user ? '当前登录身份与运行模式。' : '未登录，正在使用本机访客身份。'}>
              <div className="ps-profile">
                <UserCircle size={30}/>
                <div><strong>{user?.display_name || user?.username || '本机用户'}</strong>
                  <small>{user?.username || 'guest'} · {user ? roleLabel(user) : '访客'}</small>
                </div>
                <span className="ps-status">{normalizeMode(mode) === AUTH_MODES.EXTERNAL ? '对外模式' : '自用模式'}</span>
              </div>
              <p className="ps-subline">{admin ? '可以管理站点、访问权限、用户与版本。' : user
                ? '普通用户可使用监控与订单查询。管理配置由管理员维护。'
                : '无需登录即可查看监控与查询订单。管理站点、用户或版本需要登录管理员账号。'}</p>
            </Group>
            {appearance && <Group name="appearance" hint="仅影响此浏览器中的工作台。">
              <div className="ps-local-theme"><Palette/><span>深色模式</span>
                <AtlasSwitch label="深色模式" checked={appearance.theme==='dark'} onChange={dark=>appearance.setTheme(dark?'dark':'light')}/></div>
              <button className="at-link" type="button" onClick={appearance.open}>主题、排版、布局与动效<ArrowUpRight size={16}/></button>
            </Group>}
            {user && <Group name="password" hint="密码更新后需要重新登录。">
              <form onSubmit={changeOwnPassword}>
                <div className="ps-fields">
                  <label className="ps-field ps-span"><span>当前密码</span>
                    <input type="password" value={passwordForm.current_password} autoComplete="current-password" placeholder="输入当前密码"
                      onChange={event => setPasswordForm({...passwordForm, current_password: event.target.value})}/>
                  </label>
                  <label className="ps-field"><span>新密码</span>
                    <input type="password" value={passwordForm.password} autoComplete="new-password" placeholder="8–256 个字符"
                      onChange={event => setPasswordForm({...passwordForm, password: event.target.value})}/>
                  </label>
                  <label className="ps-field"><span>确认新密码</span>
                    <input type="password" value={passwordForm.confirm_password} autoComplete="new-password" placeholder="再次输入新密码"
                      onChange={event => setPasswordForm({...passwordForm, confirm_password: event.target.value})}/>
                  </label>
                </div>
                <div className="ps-actions">
                  <AtlasButton variant="accent" type="submit" disabled={passwordBusy || !passwordForm.current_password || !passwordForm.password || !passwordForm.confirm_password}>
                    <KeyRound/>{passwordBusy ? '更新中' : '更新密码'}
                  </AtlasButton>
                </div>
              </form>
            </Group>}
          </> : tab === 'basic' ? <>
            <Group name="site" hint="时区使用地区名称，例如 Asia/Shanghai。">
              <div className="ps-fields">
                <label className="ps-field"><span>站点名称</span>
                  <input value={basic.site_name} onChange={event => setBasic({...basic, site_name: event.target.value})} placeholder="潮标"/>
                </label>
                <label className="ps-field"><span>时区</span>
                  <input value={basic.timezone} onChange={event => setBasic({...basic, timezone: event.target.value})} placeholder="Asia/Shanghai"/>
                </label>
                <label className="ps-field ps-span"><span>公告<small>可选</small><small className="ps-limit" data-over={announcementLength > 1000}>{announcementLength} / 1000</small></span>
                  <textarea value={basic.announcement} onChange={event => setBasic({...basic, announcement: event.target.value})} rows="3" placeholder="输入公告内容"/>
                </label>
              </div>
            </Group>
            <Group name="contact" hint="服务地址请包含 http:// 或 https://。">
              <div className="ps-fields">
                <label className="ps-field"><span>联系邮箱</span>
                  <input type="email" value={basic.contact_email} onChange={event => setBasic({...basic, contact_email: event.target.value})} placeholder="admin@example.com"/>
                </label>
                <label className="ps-field"><span>服务地址</span>
                  <input value={basic.base_url} onChange={event => setBasic({...basic, base_url: event.target.value})} placeholder="http://127.0.0.1:8000"/>
                </label>
              </div>
            </Group>
            <SaveRow label="保存基础设置" changed={changed.basic} saving={saving} onSave={saveBasic}/>
          </> : tab === 'system' ? <>
            <Group name="session" hint={external ? '对外模式按账号角色开放功能。' : '自用模式保留本机工作流。'}>
              <div className="ps-fields">
                <label className="ps-field"><span>运行模式</span>
                  <AtlasSelect label="运行模式" value={settingsMode} options={MODE_OPTIONS} onChange={editMode}/>
                </label>
                <label className="ps-field"><span>会话有效期<small>1–720 小时</small></span>
                  <input type="number" min="1" max="720" value={system.session_ttl_hours}
                    onChange={event => setSystem({...system, session_ttl_hours: Math.max(1, Math.min(720, Number(event.target.value) || 1))})}/>
                </label>
              </div>
            </Group>
            <Group name="access" hint={external ? '切换至对外模式时，默认强制登录并关闭两项普通用户权限。' : '切换到对外模式后可调整以下权限。'}>
              <div className="ps-fields ps-rules">
                <SwitchRow label="允许公开注册" hint="关闭后仅管理员可创建用户" checked={allowRegistration} disabled={!external}
                  onChange={event => setAllowRegistration(event.target.checked)}/>
                <SwitchRow label="强制登录" hint="关闭后允许匿名查看首页与公开数据" checked={external && Boolean(system.force_login)} disabled={!external}
                  onChange={event => setSystem({...system, force_login: event.target.checked})}/>
                <SwitchRow label="普通用户使用 401 找回" hint="仅开放找回流程，不开放系统配置" checked={!external || Boolean(system.allow_user_reclaim)} disabled={!external}
                  onChange={event => setSystem({...system, allow_user_reclaim: event.target.checked})}/>
                <SwitchRow label="普通用户使用 Sub2API 导入" hint="仅开放账号 JSON 导入，不开放管理密钥" checked={!external || Boolean(system.allow_user_sub2api_import)} disabled={!external}
                  onChange={event => setSystem({...system, allow_user_sub2api_import: event.target.checked})}/>
              </div>
            </Group>
            <Group name="sync" hint={`逐个同步启用中的店铺，相邻店铺之间等待 ${normalizeShopBatchSyncInterval(system.shop_batch_sync_interval_seconds)} 秒。`}>
              <div className="ps-fields">
                <label className="ps-field"><span>批量同步店铺间隔<small>{MIN_SHOP_BATCH_SYNC_INTERVAL_SECONDS}–{MAX_SHOP_BATCH_SYNC_INTERVAL_SECONDS} 秒</small></span>
                  <input type="number" min={MIN_SHOP_BATCH_SYNC_INTERVAL_SECONDS} max={MAX_SHOP_BATCH_SYNC_INTERVAL_SECONDS} step="1" value={system.shop_batch_sync_interval_seconds}
                    onChange={event => setSystem({...system, shop_batch_sync_interval_seconds: normalizeShopBatchSyncInterval(event.target.value)})}/>
                </label>
                <label className="ps-field"><span>日志级别</span>
                  <AtlasSelect label="日志级别" value={system.log_level} options={LOG_LEVEL_OPTIONS}
                    onChange={level => setSystem({...system, log_level: level})}/>
                </label>
                <div className="ps-span">
                  <SwitchRow label="维护模式" hint="暂时阻止写入操作" checked={Boolean(system.maintenance_mode)}
                    onChange={event => setSystem({...system, maintenance_mode: event.target.checked})}/>
                </div>
              </div>
            </Group>
            <SaveRow label="保存系统设置" changed={changed.system} saving={saving} onSave={saveSystem}/>
          </> : tab === 'users' ? <>
            <Group name="create" hint="新账号默认创建为普通用户。">
              <form onSubmit={createUser}>
                <div className="ps-fields">
                  <label className="ps-field"><span>账号</span>
                    <input value={newUser.username} onChange={event => setNewUser({...newUser, username: event.target.value})} autoComplete="off" placeholder="新用户账号"/>
                  </label>
                  <label className="ps-field"><span>临时密码</span>
                    <input type="password" value={newUser.password} onChange={event => setNewUser({...newUser, password: event.target.value})} autoComplete="new-password" placeholder="8–256 个字符"/>
                  </label>
                  <label className="ps-field"><span>显示名称<small>可选</small></span>
                    <input value={newUser.display_name} onChange={event => setNewUser({...newUser, display_name: event.target.value})} placeholder="输入显示名称"/>
                  </label>
                  <label className="ps-field"><span>角色</span>
                    <AtlasSelect label="角色" value={newUser.role} options={ROLE_OPTIONS}
                      onChange={role => setNewUser({...newUser, role})}/>
                  </label>
                </div>
                <div className="ps-actions"><AtlasButton variant="accent" type="submit" disabled={creatingUser}>
                  <UserPlus/>{creatingUser ? '创建中' : '创建用户'}
                </AtlasButton></div>
              </form>
            </Group>
            <Group name="members" wide hint="更改角色后立即提交。不能更改自己的角色或删除自己的账号。"
              badge={<span className="ps-count" role="status">{usersRead === 'ready' ? `已加载 ${users.length} 个用户${search ? ` · 匹配 ${matchingUsers.length} 个` : ''}`
                : usersRead === 'failed' ? (users.length ? '刷新失败 · 保留原列表' : '读取失败')
                : usersRead === 'pending' ? '正在读取' : '尚未读取'}</span>}>
              <div className="ps-entry ps-member-search">
                <Search size={16}/><input type="search" aria-label="筛选已加载的用户" placeholder="搜索当前列表的账号或显示名称" value={filter} onChange={event => setFilter(event.target.value)}/>
              </div>
              <div className="ps-members" role="table" aria-label="用户列表" aria-busy={usersBusy}>
                <div className="ps-member ps-columns" role="row">
                  {['账号', '角色', '状态', '操作'].map(label => <span key={label} role="columnheader">{label}</span>)}
                </div>
                {matchingUsers.map(entry => <div className="ps-member" role="row" key={entry.id}>
                  <div role="cell"><strong>{entry.display_name}</strong><small>{entry.username}{entry.id === user?.id && ' · 当前账号'}</small></div>
                  <div role="cell">
                    <AtlasSelect label={`${entry.username} 的角色`} value={entry.role} options={ROLE_OPTIONS}
                      onChange={role => updateUser(entry, {role})} disabled={usersBusy || entry.id === user?.id}/>
                  </div>
                  <div role="cell"><span className="ps-status" data-state={entry.enabled === false ? 'blocked' : 'ok'}>{entry.enabled === false ? '已停用' : '正常'}</span></div>
                  <div className="ps-row-tools" role="cell">
                    <button className="ps-key" type="button" title="重置密码" aria-label={`重置 ${entry.username} 的密码`} disabled={usersBusy}
                      onClick={() => { setError(''); setResetId(entry.id); setResetPassword(''); }}><KeyRound size={16}/></button>
                    <button className="ps-key" data-danger type="button" title="删除用户" aria-label={`删除用户 ${entry.username}`}
                      onClick={() => removeUser(entry)} disabled={usersBusy || entry.id === user?.id}><Trash2 size={16}/></button>
                  </div>
                </div>)}
              </div>
              {usersRead === 'failed' ? <>
                <ErrorNotice message={usersError}/>
                {!users.length && <SettingsBlank kind="error" title="用户列表读取失败"/>}
                <AtlasButton type="button" disabled={usersBusy || loading} onClick={loadUsers}><RefreshCw size={15}/>重新读取用户</AtlasButton>
              </> : !matchingUsers.length && usersRead !== 'idle' && <SettingsBlank
                kind={usersRead === 'pending' ? 'activity' : search ? 'search' : 'watchlist'} busy={usersRead === 'pending'}
                title={usersRead === 'pending' ? '正在读取用户' : search ? '没有匹配的用户' : '暂无其他用户'}/>}
            </Group>
          </> : tab === 'version' && admin && <>
            <ErrorNotice message={versionError}/>
            <Group name="release" wide badge={versionInfo?.checked_at && <span className="ps-count">最近检查：{formatVersionDate(versionInfo.checked_at)}</span>}>
              {versionInfo ? <VersionSummary info={versionInfo}/> : <SettingsBlank kind={versionBusy ? 'activity' : versionError ? 'error' : 'snapshot'} size={150} busy={Boolean(versionBusy)} title={versionBusy ? '正在读取版本信息' : '暂无版本信息'}/>}
              <div className="ps-actions">
                <a className="ps-action" href={versionInfo?.repository_url || GITHUB_REPOSITORY_URL} target="_blank" rel="noreferrer">
                  <ExternalLink size={15}/>查看 GitHub
                </a>
                <AtlasButton type="button" onClick={checkVersionUpdates} disabled={versionLocked}>
                  <RefreshCw className={versionBusy === 'check' ? 'spin' : ''}/>{versionBusy === 'check' ? '检查中' : '检查更新'}
                </AtlasButton>
                {versionInfo && <AtlasButton variant="accent" type="button" onClick={installVersionUpdate}
                  disabled={versionLocked || (versionInfo.update_available && !versionInfo.update_ready)}>
                  <CloudDownload/>{versionBusy === 'update' ? '更新中' : '立即更新'}
                </AtlasButton>}
                {versionInfo?.needs_restart && <AtlasButton variant="accent" type="button" onClick={restartVersionService} disabled={versionLocked}>
                  <RefreshCw className={versionRestarting ? 'spin' : ''}/>{versionRestarting ? '正在重启' : '重启服务'}
                </AtlasButton>}
              </div>
            </Group>
            {versionInfo && <>
              <Group name="data" wide badge={<span className="ps-status" data-state={versionInfo.database.integrity ? 'ok' : 'blocked'}>
                <ShieldCheck size={15}/>{versionInfo.database.integrity ? 'SQLite 完整性正常' : '需要检查数据库'}
              </span>}>
                <dl className="ps-facts">
                  <Fact title="数据库" value={versionInfo.database.file_name || 'monitor.db'}>
                    {formatBackupSize(versionInfo.database.size_bytes)} · schema {versionInfo.database.schema_version ?? 0}
                    {versionInfo.database.path && <code>{versionInfo.database.path}</code>}
                  </Fact>
                  <Fact title="数据兼容" value={versionInfo.database.compatibility === 'sqlite-preserved' ? '原库保留' : versionInfo.database.compatibility}>
                    {versionInfo.database.integrity_message || '升级不修改 SQLite 结构'}
                  </Fact>
                  <Fact title="备份记录" value={`${versionInfo.backups.total || versionInfo.database.backup_count} 份`}>
                    {versionInfo.backups.latest ? `最近 ${formatVersionDate(versionInfo.backups.latest.created_at)}` : '尚无备份'}
                  </Fact>
                </dl>
                <div className="ps-actions">
                  <AtlasButton type="button" onClick={createVersionBackup} disabled={versionLocked}>
                    <Save/>{backupBusy === 'create' ? '备份中' : '立即备份'}
                  </AtlasButton>
                  {versionInfo.last_update?.can_rollback && <AtlasButton type="button" onClick={rollbackVersionUpdate} disabled={versionLocked}>
                    <RotateCcw/>{backupBusy === 'rollback' ? '回退中' : '回退上次升级'}
                  </AtlasButton>}
                </div>
              </Group>
              <Group name="backups" wide badge={<span className="ps-count">{versionInfo.backups.total} 份</span>}>
                {versionInfo.backups.items.length ? <ul className="ps-backups">
                  {versionInfo.backups.items.map(backup => <li key={backup.id}>
                    <div><strong>{backupReasonLabel(backup.reason)}</strong>
                      <small>{formatVersionDate(backup.created_at)} · {formatBackupSize(backup.size_bytes)} · schema {backup.schema_version ?? 0}</small>
                      {backup.path && <code>{backup.path}</code>}
                    </div>
                    <code title={backup.sha256}>{backup.sha256 ? `${backup.sha256.slice(0, 12)}…` : '无校验摘要'}</code>
                    <div className="ps-row-tools">
                      <button className="ps-key" type="button" title="恢复此备份" aria-label={`恢复 ${formatVersionDate(backup.created_at)} 的备份`}
                        onClick={() => restoreVersionBackup(backup)} disabled={versionLocked}>
                        <RotateCcw size={16} className={backupBusy === `restore:${backup.id}` ? 'spin' : ''}/>
                      </button>
                      <button className="ps-key" data-danger type="button" title="删除此备份" aria-label={`删除 ${formatVersionDate(backup.created_at)} 的备份`}
                        onClick={() => deleteVersionBackup(backup)} disabled={versionLocked}>
                        <Trash2 size={16} className={backupBusy === `delete:${backup.id}` ? 'spin' : ''}/>
                      </button>
                    </div>
                  </li>)}
                </ul> : <SettingsBlank kind="snapshot" size={112} title="暂无数据备份，升级前会自动创建安全备份"/>}
              </Group>
            </>}
          </>}
      </div>
    </div>
    {admin && Boolean(resetId) && <ResetDialog account={users.find(entry => entry.id === resetId)?.username}
      password={resetPassword} onEdit={setResetPassword} onClose={closeReset} onSubmit={resetUserPassword} busy={resetBusy} error={error}/>}
    </section>
  </>;
}

function Fact({title, value, children}) {
  return <div><dt>{title}</dt><dd>{value}<small>{children}</small></dd></div>;
}

function VersionSummary({info}) {
  const archive = info.installation_mode === 'archive';
  const warning = info.needs_restart ? '新版本已安装，请点击「重启服务」以加载新代码。' : versionBlockReason(info);
  const Mark = info.needs_restart ? AlertTriangle : info.status === 'up_to_date' ? CheckCircle2 : GitBranch;
  return <>
    <div className="ps-version-plate">
      <Contours/>
      <PackageCheck size={28}/>
      <div><span>当前版本</span><strong>v{info.current_version.replace(/^v/i, '')}</strong>
        <code>{info.current_short_commit || (archive ? 'download' : 'unknown')}</code>
      </div>
      <span role="status" className="ps-status" data-state={info.status}><Mark size={15}/>{versionStatusLabel(info)}</span>
    </div>
    <dl className="ps-facts">
      <Fact title="安装来源" value={archive ? 'GitHub 下载版' : (info.branch || 'detached HEAD')}>跟踪 {info.target_branch}</Fact>
      <Fact title="GitHub 最新" value={info.latest_version ? `v${info.latest_version.replace(/^v/i, '')}` : '尚未检查'}>
        {info.latest_short_commit || '点击检查更新'}{(info.remote_ahead_by || info.local_ahead_by) ? ` · 远端 +${info.remote_ahead_by} / 本地 +${info.local_ahead_by}` : ''}
      </Fact>
      <Fact title={archive ? '本地数据' : '工作树'} value={archive ? '原位置保留' : info.worktree_clean ? '干净' : `${info.dirty_file_count} 项改动`}>
        {archive ? '数据库、配置与依赖不会覆盖' : info.repository_matches ? '更新源已核对' : '更新源不一致'}
      </Fact>
      <Fact title="更新方式" value={archive ? 'GitHub 源码包更新' : 'GitHub 快进更新'}>
        {archive ? '升级前备份代码和数据' : '仅允许 fast-forward'}
      </Fact>
    </dl>
    {(warning || info.message) && <div className="ps-notice" data-tone={warning ? 'warn' : 'ok'}>
      {warning ? <AlertTriangle size={16}/> : <CheckCircle2 size={16}/>}{warning || info.message}
    </div>}
  </>;
}
