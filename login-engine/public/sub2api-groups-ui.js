'use strict';

/** Sub2API 分组选择抽屉：读取分组候选并回填 ID 输入框。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { target: 's2GroupIds', groups: [], selected: new Set(), search: '' };

  async function request(path) {
    const res = await fetch(path, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.error && data.ok !== true)) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  }

  function say(msg, bad) {
    const el = $('groupMsg');
    if (el) { el.textContent = String(msg || ''); el.classList.toggle('error', !!bad); }
  }

  function notice(msg, kind) { if (typeof window.notify === 'function') window.notify(msg, kind || 'info'); }

  function open(targetId) {
    const drawer = $('groupDrawer');
    if (!drawer) return;
    state.target = targetId || 's2GroupIds';
    state.search = '';
    if ($('groupSearch')) $('groupSearch').value = '';
    const current = ($(state.target) || {}).value || '';
    state.selected = new Set(String(current).split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0));
    drawer.showModal();
    load();
  }

  function close() {
    const drawer = $('groupDrawer');
    if (drawer && drawer.open) drawer.close();
  }

  function render() {
    const kw = state.search.trim().toLowerCase();
    const items = state.groups.filter((g) => !kw || String(g.name).toLowerCase().includes(kw) || String(g.id).includes(kw));
    const box = $('groupList');
    if (!box) return;
    box.innerHTML = items.map((g) => {
      const id = Number(g.id);
      const checked = state.selected.has(id) ? 'checked' : '';
      return `<label class="proxy-item" data-group-id="${id}">
        <span class="row"><input type="checkbox" data-group-check="${id}" ${checked}><span class="proxy-name">${esc(g.name)}</span></span>
        <span class="proxy-meta">ID ${id}${g.platform ? ' · ' + esc(g.platform) : ''}${g.status ? ' · ' + esc(g.status) : ''}</span>
      </label>`;
    }).join('') || '<div class="empty">没有匹配的分组</div>';
    const count = $('groupCount');
    if (count) count.textContent = `共 ${items.length} 个分组 · 已选 ${state.selected.size} 个`;
  }

  async function load() {
    say('正在读取分组…');
    try {
      const data = await request('/api/sub2api/groups');
      if (!data.ok) throw new Error(data.error || '读取分组失败');
      state.groups = data.groups || [];
      render();
      say('');
      notice(`分组列表已读取 · 共 ${state.groups.length} 个`, 'success');
    } catch (e) {
      const box = $('groupList');
      if (box) box.innerHTML = '<div class="empty">读取失败：' + esc(e.message) + '</div>';
      say(e.message, true);
      notice('分组列表读取失败：' + e.message, 'error');
    }
  }

  function confirm() {
    const target = $(state.target);
    if (target) {
      target.value = Array.from(state.selected).join(',');
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (state.target === 's2GroupIds') {
      const msg = $('s2SettingsMsg');
      if (msg) { msg.textContent = '已选择 ' + state.selected.size + ' 个分组（请保存设置）'; msg.classList.remove('error'); }
    }
    close();
    notice('已选择 ' + state.selected.size + ' 个分组（请保存设置）', 'success');
  }

  function wire() {
    if ($('s2PickGroupBtn')) $('s2PickGroupBtn').onclick = () => open('s2GroupIds');
    if ($('s2ePickGroupBtn')) $('s2ePickGroupBtn').onclick = () => open('s2eGroupIds');
    if ($('groupDrawerClose')) $('groupDrawerClose').onclick = close;
    if ($('groupDrawerCancel')) $('groupDrawerCancel').onclick = close;
    if ($('groupDrawerConfirm')) $('groupDrawerConfirm').onclick = confirm;
    if ($('groupReload')) $('groupReload').onclick = load;
    if ($('groupSearch')) $('groupSearch').oninput = (e) => { state.search = e.target.value; render(); };
    const drawer = $('groupDrawer');
    if (drawer) drawer.addEventListener('click', (e) => { if (e.target === drawer) close(); });
    if ($('groupList')) $('groupList').onchange = (e) => {
      const box = e.target.closest('[data-group-check]');
      if (!box) return;
      const id = Number(box.dataset.groupCheck);
      if (box.checked) state.selected.add(id);
      else state.selected.delete(id);
      render();
    };
  }

  window.Sub2GroupsUI = { open, close, load };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
