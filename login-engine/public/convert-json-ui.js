'use strict';

/** 粘贴 session JSON → 转换 sub2api 格式 → 一键导入。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let converted = null;

  async function request(path, body) {
    const options = { cache: 'no-store', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) };
    const res = await fetch(path, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.error && data.ok !== true)) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  }

  function say(msg, bad) {
    const el = $('convertMsg');
    if (el) { el.textContent = String(msg || ''); el.classList.toggle('error', !!bad); }
  }
  function notice(msg, kind) { if (typeof window.notify === 'function') window.notify(msg, kind || 'info'); }

  async function load() {
    try {
      const r = await fetch('/api/settings', { cache: 'no-store' });
      const cfg = await r.json();
      const s = (cfg && cfg.settings && cfg.settings.sub2api) || (cfg && cfg.sub2api) || {};
      const status = $('convertStatus');
      if (status) {
        if (s.enabled) { status.textContent = '已连接'; status.className = 'tag ok'; }
        else { status.textContent = '未启用'; status.className = 'tag warn'; }
      }
    } catch {}
  }

  function renderPreview(data) {
    const box = $('convertAccounts');
    if (box) {
      const list = data.accounts || [];
      box.innerHTML = list.map((a) => `<div class="item"><span class="tag ${a.hasRefresh ? 'ok' : 'warn'}">${a.hasRefresh ? '可续期' : '无 refresh'}</span>
        <div class="grow"><code>${esc(a.email || a.name || '(无邮箱)')}</code><div class="note">来源 ${esc(a.sourceName || 'pasted-json')}${a.path ? ' · ' + esc(a.path) : ''}</div></div></div>`).join('')
        || '<div class="empty">没有可预览的账号</div>';
    }
    const sum = $('convertSummary');
    if (sum) sum.textContent = '共 ' + (data.total || 0) + ' 个账号' + (data.issues && data.issues.length ? ' · ' + data.issues.length + ' 个解析失败' : '');
    const log = $('convertLog');
    if (log) {
      const lines = (data.issues || []).map((i) => '[失败] ' + (i.path || '') + ' ' + (i.error || ''));
      log.textContent = lines.length ? lines.join('\n') : '转换成功，无错误。';
    }
    const imp = $('convertImportBtn');
    if (imp) imp.disabled = !(data.total > 0);
  }

  async function preview() {
    const text = String(($('convertInput') || {}).value || '');
    if (!text.trim()) { say('请先粘贴 JSON', true); return; }
    say('正在转换…');
    try {
      const r = await request('/api/convert-json', { text });
      if (!r.ok) { say('转换失败：' + r.error, true); notice('转换失败', 'error'); return; }
      converted = r;
      renderPreview(r);
      say('转换完成，共 ' + r.total + ' 个账号', false);
      notice('转换完成', 'success');
    } catch (e) { say('转换失败：' + e.message, true); }
  }

  async function doImport() {
    const text = String(($('convertInput') || {}).value || '');
    if (!text.trim()) { say('请先粘贴 JSON', true); return; }
    if (!await (typeof window.askConfirm === 'function'
      ? window.askConfirm('导入 Sub2API', '把转换出的账号导入 Sub2API？已有账号会按邮箱原地更新。', { okText: '开始导入' })
      : Promise.resolve(true))) return;
    say('正在转换并导入…');
    try {
      const r = await request('/api/convert-json/import', { text });
      if (!r.ok) { say('导入失败：' + r.error, true); notice('导入失败', 'error'); return; }
      say('导入完成：成功 ' + (r.succeeded || 0) + '，失败 ' + (r.failed || 0), false);
      notice('导入完成：成功 ' + (r.succeeded || 0) + '，失败 ' + (r.failed || 0), 'success');
    } catch (e) { say('导入失败：' + e.message, true); }
  }

  function bind() {
    const p = $('convertPreviewBtn');
    if (p) p.onclick = preview;
    const i = $('convertImportBtn');
    if (i) i.onclick = doImport;
  }

  window.ConvertJsonUI = { load, bind };
  document.addEventListener('DOMContentLoaded', bind);
  if (document.readyState !== 'loading') bind();
})();
