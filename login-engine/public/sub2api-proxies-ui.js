'use strict';

/** Sub2API 代理选择抽屉：读取代理候选并回填到设置页。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { page: 1, pageSize: 100, search: '', data: null, target: 's2ProxyId', modeId: 's2ProxyMode' };

  async function request(path) {
    const res = await fetch(path, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.error && data.ok !== true)) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  }

  function say(msg, bad) {
    const el = $('proxyMsg');
    if (el) { el.textContent = String(msg || ''); el.classList.toggle('error', !!bad); }
  }

  function notice(msg, kind) { if (typeof window.notify === 'function') window.notify(msg, kind || 'info'); }

  function pageList(current, total) {
    const last = Math.max(1, Number(total) || 1);
    const cur = Math.min(Math.max(1, Number(current) || 1), last);
    if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
    const pages = [1];
    if (cur > 4) pages.push('…');
    for (let p = Math.max(2, cur - 1); p <= Math.min(last - 1, cur + 1); p++) pages.push(p);
    if (cur < last - 3) pages.push('…');
    pages.push(last);
    return pages;
  }

  function open(targetId, modeId) {
    const drawer = $('proxyDrawer');
    if (!drawer) return;
    state.target = targetId || 's2ProxyId';
    state.modeId = modeId || '';
    state.page = 1;
    drawer.showModal();
    load();
  }

  function close() {
    const drawer = $('proxyDrawer');
    if (drawer && drawer.open) drawer.close();
  }

  function render(data) {
    state.data = data;
    const items = data.items || [];
    const box = $('proxyList');
    if (!box) return;
    box.innerHTML = items.map((p) => {
      const id = Number(p.id || 0);
      const status = String(p.status || '');
      const cls = status === 'active' || status === 'enabled' ? 'ok' : status ? 'warn' : '';
      const address = [p.host, p.port].filter(Boolean).join(':');
      return `<div class="proxy-item" data-proxy-id="${id}" role="button" tabindex="0">
        <div class="proxy-name">#${id} ${esc(p.name || address || '未命名代理')} ${status ? `<span class="tag ${cls}">${esc(status)}</span>` : ''}</div>
        <div class="proxy-meta">${esc(p.protocol || '')} ${esc(address)}</div>
        <div class="proxy-meta">到期：${esc((typeof window.fmtLocal === 'function' ? window.fmtLocal(p.expires_at || p.expiresAt) : String(p.expires_at || p.expiresAt || '').slice(0, 19).replace('T', ' ')) || '未设置')}</div>
      </div>`;
    }).join('') || '<div class="empty">没有匹配的代理</div>';
    const count = $('proxyCount');
    if (count) count.textContent = `共 ${data.total || 0} 个 · 本页 ${items.length} 个`;
    const cur = Number(data.page) || 1;
    const totalPages = Math.max(1, Number(data.pages) || 1);
    const prev = $('proxyPrev'), next = $('proxyNext');
    if (prev) prev.disabled = cur <= 1;
    if (next) next.disabled = cur >= totalPages;
    const pagesBox = $('proxyPages');
    if (pagesBox) {
      pagesBox.innerHTML = pageList(cur, totalPages).map((p) => p === '…'
        ? '<span class="ellipsis">…</span>'
        : `<button class="pager-btn ${p === cur ? 'current' : ''}" data-page="${p}" aria-label="第 ${p} 页">${p}</button>`).join('');
    }
    const info = $('proxyPageInfo');
    if (info) info.textContent = `第 ${cur} / ${totalPages} 页 · 共 ${data.total || 0} 条`;
  }

  async function load() {
    const params = new URLSearchParams({ page: String(state.page), page_size: String(state.pageSize) });
    if (state.search) params.set('search', state.search);
    say('正在读取代理…');
    try {
      const data = await request('/api/sub2api/proxies?' + params.toString());
      if (!data.ok) throw new Error(data.error || '读取代理失败');
      render(data);
      say('');
      notice(`代理列表已读取 · 共 ${data.total || 0} 个`, 'success');
    } catch (e) {
      const box = $('proxyList');
      if (box) box.innerHTML = '<div class="empty">读取失败：' + esc(e.message) + '</div>';
      say(e.message, true);
      notice('代理列表读取失败：' + e.message, 'error');
    }
  }

  function select(id) {
    const target = $(state.target);
    if (target) {
      target.value = String(id);
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (state.modeId) {
      const mode = $(state.modeId);
      if (mode) {
        mode.value = 'specified';
        mode.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (state.target === 's2ProxyId') {
      const msg = $('s2SettingsMsg');
      if (msg) { msg.textContent = '已选择代理 #' + id + '（请保存设置）'; msg.classList.remove('error'); }
    }
    close();
    notice('已选择代理 #' + id + '（请保存设置）', 'success');
  }

  function wire() {
    if ($('s2PickProxyBtn')) $('s2PickProxyBtn').onclick = () => open('s2ProxyId', 's2ProxyMode');
    if ($('s2ePickProxyBtn')) $('s2ePickProxyBtn').onclick = () => open('s2eProxyId');
    if ($('proxyDrawerClose')) $('proxyDrawerClose').onclick = close;
    const drawer = $('proxyDrawer');
    if (drawer) drawer.addEventListener('click', (e) => { if (e.target === drawer) close(); });
    if ($('proxyReload')) $('proxyReload').onclick = load;
    if ($('proxyPrev')) $('proxyPrev').onclick = () => { if (state.page > 1) { state.page--; load(); } };
    if ($('proxyNext')) $('proxyNext').onclick = () => {
      const total = Math.max(1, Number(state.data && state.data.pages) || 1);
      if (state.page < total) { state.page++; load(); }
    };
    if ($('proxyPages')) $('proxyPages').onclick = (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn) return;
      state.page = Number(btn.dataset.page) || 1;
      load();
    };
    if ($('proxySearch')) $('proxySearch').oninput = (e) => { state.search = e.target.value.trim(); state.page = 1; load(); };
    if ($('proxyList')) $('proxyList').onclick = (e) => {
      const item = e.target.closest('[data-proxy-id]');
      if (item) select(item.dataset.proxyId);
    };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }

  window.Sub2ProxiesUI = { open, close, load };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
