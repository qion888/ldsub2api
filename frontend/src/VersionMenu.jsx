import React, {useCallback, useEffect, useId, useRef, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  ExternalLink,
  Eye,
  GitBranch,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  X,
} from './AtlasGlyphs.jsx';
import {AtlasButton, Contours, Kicker} from './atlas.js';
import './preferencesStudio.css';
import './versionNotice.css';

import {isAdmin} from './authModel.js';
import {normalizeVersionInfo, versionBlockReason, versionStatusLabel} from './versionModel.js';
import {requestServiceRestart} from './versionRestart.js';
import {readVersionDemo, versionNotice} from './versionNotice.js';

export const GITHUB_REPOSITORY_URL = 'https://github.com/qion888/ldsub2api';
const FALLBACK_VERSION = '3.0.0';

function displayVersion(value) {
  const version = String(value || FALLBACK_VERSION).trim().replace(/^v/i, '');
  return version || FALLBACK_VERSION;
}

function statusIcon(info, kind) {
  if (kind === 'restart') return <AlertTriangle size={14}/>;
  if (kind === 'update') return <CloudDownload size={14}/>;
  if (info?.status === 'up_to_date') return <CheckCircle2 size={14}/>;
  return <GitBranch size={14}/>;
}

export default function VersionMenu({request, user, onOpenSettings, notify}) {
  const admin = isAdmin(user);
  const [open, setOpen] = useState(false);
  const [loadedInfo, setInfo] = useState(null);
  const [demo, setDemo] = useState(() => readVersionDemo(globalThis.location?.search));
  const {kind, simulated, canRequest, updateAvailable, updateReady} = versionNotice({admin, info: loadedInfo, demo});
  const info = canRequest ? loadedInfo : null;
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();

  const dismiss = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({preventScroll: true});
  }, []);

  const loadVersion = useCallback(async ({check = false, announce = false} = {}) => {
    if (!canRequest) return null;
    setBusy(check ? 'check' : 'load');
    setError('');
    try {
      const result = normalizeVersionInfo(await request(check ? '/version/check' : '/version', check ? {method: 'POST'} : {}));
      setInfo(result);
      if (announce) notify?.(result.message || (result.update_available ? '发现可用更新' : '当前已是最新版本'));
      return result;
    } catch (requestError) {
      setError(requestError.message || '版本信息加载失败');
      return null;
    } finally {
      setBusy('');
    }
  }, [canRequest, notify, request]);

  const restartService = useCallback(async () => {
    if (!canRequest) return;
    setBusy('restart');
    setError('');
    try {
      await requestServiceRestart(request, notify);
    } catch (requestError) {
      setError(requestError.message || '重启服务失败');
      setBusy('');
    }
  }, [canRequest, notify, request]);

  useEffect(() => {
    if (!admin) {
      setInfo(null);
      setError('');
      return undefined;
    }
    if (simulated) return undefined;
    let cancelled = false;
    const bootstrap = async () => {
      try {
        const local = normalizeVersionInfo(await request('/version'));
        if (cancelled) return;
        setInfo(local);

        // The local endpoint cannot know whether GitHub has a newer release.
        // Check once after the local state is ready so the sidebar can surface
        // an update without requiring the user to open the menu first.
        if (local.needs_restart || local.updated) return;
        setBusy('check');
        try {
          const remote = normalizeVersionInfo(await request('/version/check', {method: 'POST'}));
          if (!cancelled) setInfo(remote);
        } catch {
          // Keep the local version visible when GitHub is temporarily unavailable.
        } finally {
          if (!cancelled) setBusy('');
        }
      } catch {
        // The menu remains usable with the local fallback version.
      }
    };
    void bootstrap();
    return () => { cancelled = true; };
  }, [admin, simulated, request]);

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus({preventScroll: true});
    const closeOutside = event => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnKeyDown = event => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', closeOnKeyDown);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', closeOnKeyDown);
    };
  }, [open, dismiss]);

  const toggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && canRequest && !busy) void loadVersion({check: true});
  };

  const exitDemo = () => {
    if (!simulated) return;
    dismiss();
    setDemo('');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('versionNotice');
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // A restricted history API must not prevent leaving the preview.
    }
  };

  const openDetails = () => {
    dismiss();
    onOpenSettings?.();
    if (!admin || !onOpenSettings) return;
    // Keep routing/permissions in the shell. Focus the authorized tab after
    // its page mounts, including when Settings was already the active view.
    requestAnimationFrame(() => {
      menuRef.current?.closest('.app-shell')?.querySelector('[data-ps-tab="version"]')?.focus();
    });
  };

  const installUpdate = async () => {
    if (!canRequest) return;
    let current = info;
    if (!current?.update_ready) current = await loadVersion({check: true});
    if (!current?.update_available || !current.update_ready) {
      if (current?.message) notify?.(current.message);
      return;
    }
    if (!window.confirm(`将从 GitHub 更新到 ${displayVersion(current.latest_version || current.latest_short_commit)}，是否继续？`)) return;
    setBusy('update');
    setError('');
    try {
      const result = normalizeVersionInfo(await request('/version/update', {method: 'POST'}));
      setInfo(previous => normalizeVersionInfo({...previous, ...result}));
      notify?.(result.message || '版本更新完成');
    } catch (requestError) {
      setError(requestError.message || '版本更新失败');
    } finally {
      setBusy('');
    }
  };

  const rollbackUpdate = async () => {
    const backupId = info?.last_update?.backup_id;
    if (!canRequest || !backupId || !info?.last_update?.can_rollback) return;
    if (!window.confirm('将恢复升级前的代码，保留现有数据并在完成后重启服务，继续吗？')) return;
    setBusy('rollback');
    setError('');
    try {
      const result = normalizeVersionInfo(await request('/version/rollback', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({backup_id: backupId, restore_data: false}),
      }));
      setInfo(current => normalizeVersionInfo({...current, ...result, status: 'updated', needs_restart: true, last_update: null}));
      notify?.(result.message || '版本已回退，请重启服务');
    } catch (requestError) {
      setError(requestError.message || '版本回退失败');
    } finally {
      setBusy('');
    }
  };

  const currentVersion = displayVersion(info?.current_version);
  const latestVersion = info?.latest_version ? displayVersion(info.latest_version) : '';
  const checking = canRequest && (busy === 'load' || busy === 'check');
  const restart = kind === 'restart';
  const status = checking ? '正在检查' : restart ? '需重启服务' : simulated ? '发现新版本'
    : info ? versionStatusLabel(info) : admin ? '点击检查更新' : '本地版本';
  const reason = info?.needs_restart ? '新版本已安装，请点击「重启服务」以加载新代码。' : info ? versionBlockReason(info) : '';
  const releaseUrl = info?.release?.url || info?.repository_url || GITHUB_REPOSITORY_URL;
  const updateLabel = latestVersion ? `发现新版本 v${latestVersion}` : '发现新版本';
  const noticeLabel = restart ? '需重启服务' : kind ? updateLabel : '';
  const triggerLabel = `${simulated ? '模拟：' : ''}${noticeLabel ? `${noticeLabel}，` : ''}当前版本 v${currentVersion}`;
  const checkedAt = info?.checked_at && new Date(info.checked_at);

  return <div className="brand-version-wrap ps-release-slot" ref={menuRef}>
    <button className={`brand-version ps-release-toggle${kind === 'update' ? ' has-update' : ''}`} type="button" ref={triggerRef}
      data-version-notice={kind || undefined} data-simulated={simulated || undefined}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? panelId : undefined}
      aria-label={triggerLabel} onClick={toggle}>
      {restart ? <AlertTriangle className="ps-release-mark" size={17}/> : <PackageCheck className="ps-release-mark" size={17}/>}
      <span>v{currentVersion}</span>
      {kind && <>
        <span className="ps-update-dot" aria-hidden="true"/>
        <span className="vn-badge" aria-hidden="true">{simulated && <span>模拟</span>}<span>{restart ? '需重启' : 'NEW'}</span></span>
      </>}
      <ChevronDown size={12} className={open ? 'open' : ''}/>
    </button>
    {open && <section className="atlas pref-scope version-menu-popover ps-release" ref={panelRef} id={panelId}
      role="dialog" tabIndex={-1} aria-label={simulated ? '版本提示模拟' : '版本信息'}>
      <header className="ps-release-head">
        <Kicker>{simulated ? '版本提示模拟' : '版本信息'}</Kicker>
        {canRequest && <button className="ps-text" type="button" aria-label="检查更新" onClick={() => loadVersion({check: true, announce: true})} disabled={Boolean(busy)}>
          <RefreshCw size={15} className={checking ? 'spin' : ''}/>{checking ? '检查中' : '检查更新'}
        </button>}
        <button className="ps-key" type="button" aria-label="关闭版本信息" onClick={dismiss}><X size={17}/></button>
      </header>
      <div className="ps-version-plate">
        <Contours/>
        <div><span>{simulated ? '本地模拟' : '当前版本'}</span><strong>v{currentVersion}</strong></div>
        <span className="ps-status" role="status" data-state={restart ? 'updated' : info?.status}>
          {statusIcon(info, kind)}{status}
        </span>
      </div>
      <div className="ps-release-body">
        {simulated && <div className="ps-notice" role="status"><Eye size={16}/>仅模拟侧栏提示，不检查、安装或回退版本。</div>}
        {latestVersion && latestVersion !== currentVersion && <div className="ps-release-line"><span>GitHub 最新</span><b>v{latestVersion}</b></div>}
        {checkedAt && !Number.isNaN(checkedAt.getTime()) && <div className="ps-release-line"><span>最近检查</span><time dateTime={checkedAt.toISOString()}>{checkedAt.toLocaleString('zh-CN', {hour12: false})}</time></div>}
        {updateAvailable && <div className="ps-notice" role="status">
          <CloudDownload size={16}/>
          <div>发现新版本{!latestVersion && info.latest_short_commit && ` · ${info.latest_short_commit}`}
            {updateReady ? '，可直接更新。' : !reason && '，请查看版本详情。'}</div>
        </div>}
        {reason && <div className="ps-notice" data-tone="warn"><AlertTriangle size={16}/>{reason}</div>}
        {canRequest && error && <div className="ps-notice" data-tone="error" role="alert"><AlertTriangle size={16}/>{error}</div>}
        {!admin && <p>登录管理员账号后可检查和更新版本。</p>}
        <div className="ps-actions">
          {!simulated && <a className="ps-action" href={releaseUrl} target="_blank" rel="noreferrer"><ExternalLink size={15}/>查看发布</a>}
          {admin && <AtlasButton variant={updateReady ? 'accent' : 'ghost'} type="button" onClick={canRequest ? installUpdate : undefined} disabled={Boolean(busy) || !updateReady}>
            <CloudDownload/>{busy === 'update' ? '更新中' : '立即更新'}
          </AtlasButton>}
          {admin && info?.needs_restart && <AtlasButton variant="accent" type="button" onClick={restartService} disabled={Boolean(busy)}>
            <RefreshCw className={busy === 'restart' ? 'spin' : ''}/>{busy === 'restart' ? '正在重启' : '重启服务'}
          </AtlasButton>}
          {canRequest && info?.last_update?.can_rollback && <button className="ps-action" type="button" onClick={rollbackUpdate} disabled={Boolean(busy)}>
            <RotateCcw size={15}/>{busy === 'rollback' ? '回退中' : '版本回退'}
          </button>}
          {simulated && <button className="ps-action" type="button" onClick={exitDemo}>
            <Eye size={15}/>退出模拟
          </button>}
        </div>
      </div>
      {!simulated && <button className="ps-release-detail" type="button" onClick={openDetails}>
        <PackageCheck size={16}/>{admin ? '查看版本详情与系统设置' : '前往系统设置'}<ChevronRight size={15}/>
      </button>}
    </section>}
  </div>;
}
