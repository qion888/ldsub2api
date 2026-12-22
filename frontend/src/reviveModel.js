/**
 * 2026-12-22 · 401 一键复活工作台显示模型（纯函数，不依赖 React/HTTP）。
 * 复用现有 dispatchStudio 的读数/信号约定，供复活工作台与定时自动化页共用。
 */

export const REVIVE_STATE_META = Object.freeze({
  error: {label: '401 / 掉授权', tone: 'danger'},
  disabled: {label: '已停用', tone: 'warning'},
  ok: {label: '正常', tone: 'success'},
  'not-imported': {label: '未导入', tone: 'neutral'},
  unconfigured: {label: '未配置连接', tone: 'warning'},
  unknown: {label: '状态未知', tone: 'warning'},
});

export function reviveStateMeta(state) {
  return REVIVE_STATE_META[String(state || '')] || REVIVE_STATE_META.unknown;
}

export function isReviveResult(value) {
  return Boolean(value && (
    value.revive_summary || Array.isArray(value.revived) || Array.isArray(value.started)
    || ['revived', 'busy'].includes(String(value.outcome || ''))
  ));
}

export function reviveOutcomeLabel(entry) {
  if (entry?.status === 'error') return '执行失败';
  switch (String(entry?.outcome || '')) {
    case 'revived': return '复活已执行';
    case 'busy': return '复活服务忙';
    case 'no_401': return '未发现 401';
    case 'failed': return '复活失败';
    case 'partial': return '部分复活';
    default: return String(entry?.recovery_message || '复活检查').slice(0, 120);
  }
}

export function reviveSignal(accounts, summary, busy, loading) {
  const list = Array.isArray(accounts) ? accounts : [];
  const errors = list.filter(item => item.reviveState === 'error');
  const ready = errors.filter(item => item.canRevive);
  const missing = errors.length - ready.length;
  const status = loading ? '正在读取账号状态'
    : busy ? '正在执行复活'
    : summary?.ok === false ? '读取失败'
    : errors.length ? `${errors.length} 个账号待复活`
    : list.length ? '没有异常账号' : '等待读取';
  const tone = loading || busy ? 'neutral'
    : summary?.ok === false ? 'warn'
    : errors.length ? (missing === errors.length ? 'warn' : 'good') : 'good';
  return {
    status, tone,
    readings: [
      {label: '掉授权', value: errors.length, accent: Boolean(errors.length)},
      {label: '凭证齐全', value: ready.length},
      {label: '缺凭证', value: missing},
    ],
    scale: {label: '可自动复活占比', value: ready.length, total: errors.length, empty: '暂无异常账号'},
  };
}

export function reviveReceiptModel(result) {
  const data = result && typeof result === 'object' ? result : null;
  if (!data) return null;
  const ok = data.ok !== false;
  const via = String(data.via || '');
  const label = !ok ? '复活失败'
    : data.revive_summary ? '自动复活已完成'
    : Array.isArray(data.revived) && data.revived.length ? '批量检测已完成'
    : via === 'refresh' ? '续期复活成功'
    : via === 'relogin' || data.started ? '登录复活已启动'
    : '已受理';
  const tone = !ok ? 'danger' : via === 'refresh' ? 'success' : 'accent';
  const message = String(data.error || data.recovery_message || data.detail || '').slice(0, 300);
  const summary = data.revive_summary || data.summary || {};
  const revived = Array.isArray(data.revived) ? data.revived
    : Array.isArray(data.refreshed) ? data.refreshed : [];
  const started = Array.isArray(data.started) ? data.started : [];
  const failed = Array.isArray(data.failed) ? data.failed : [];
  const skipped = Array.isArray(data.skipped_credentials) ? data.skipped_credentials : [];
  return {
    ok, label, tone, message, revived, started, failed, skipped,
    figures: [
      ['续期成功', summary.refreshed ?? (via === 'refresh' ? 1 : 0), via === 'refresh' ? 'success' : undefined],
      ['登录复活', summary.started ?? (via === 'relogin' || (data.started && !Array.isArray(data.started)) ? 1 : started.length)],
      ['失败', summary.failed ?? failed.length, failed.length ? 'danger' : undefined],
      ['缺凭证', summary.skipped_credentials ?? skipped.length, skipped.length ? 'warning' : undefined],
    ],
  };
}

export function selectableReviveEmails(accounts, selected = []) {
  const chosen = new Set(selected);
  return (Array.isArray(accounts) ? accounts : [])
    .filter(item => item && item.reviveState === 'error' && item.canRevive && chosen.has(item.email))
    .map(item => item.email);
}
