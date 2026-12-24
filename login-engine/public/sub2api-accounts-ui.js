'use strict';

/** Sub2API 账号列表 / 详情 / 编辑界面模块。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SENSITIVE = new Set(['credentials', 'api_key', 'access_token', 'refresh_token', 'id_token', 'token', 'secret', 'extra']);
  const ICONS = {
    detail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5 4 4M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  };
  const menuState = { id: 0, value: 'true' };

  async function request(path, body, method) {
    const options = { cache: 'no-store', method: method || (body === undefined ? 'GET' : 'POST') };
    if (body !== undefined) Object.assign(options, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const res = await fetch(path, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.error && data.ok !== true)) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  }

  function say(msg, bad) {
    const el = $('s2AcctMsg');
    if (el) { el.textContent = String(msg || ''); el.classList.toggle('error', !!bad); }
  }

  function notice(msg, kind) {
    if (typeof window.notify === 'function') window.notify(msg, kind || 'info');
    else say(msg, kind === 'error');
  }

  function pageList(current, total) {
    const pages = [];
    const last = Math.max(1, Number(total) || 1);
    const cur = Math.min(Math.max(1, Number(current) || 1), last);
    if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
    pages.push(1);
    if (cur > 4) pages.push('…');
    for (let p = Math.max(2, cur - 1); p <= Math.min(last - 1, cur + 1); p++) pages.push(p);
    if (cur < last - 3) pages.push('…');
    pages.push(last);
    return pages;
  }

  const QUOTA_SPECS = {
    openai: [
      { label: '5h', percent: ['codex_5h_used_percent', 'codex_secondary_used_percent'], reset: ['codex_5h_reset_at', 'codex_secondary_reset_at'], after: ['codex_5h_reset_after_seconds', 'codex_secondary_reset_after_seconds'] },
      { label: '7d', percent: ['codex_7d_used_percent', 'codex_primary_used_percent'], reset: ['codex_7d_reset_at', 'codex_primary_reset_at'], after: ['codex_7d_reset_after_seconds', 'codex_primary_reset_after_seconds'] },
    ],
    anthropic: [
      { label: '5h', percent: ['session_window_utilization'], reset: ['session_window_end'], after: [] },
      { label: '7d', percent: ['passive_usage_7d_utilization'], reset: ['passive_usage_7d_reset'], after: [] },
      { label: '7d-oi', percent: ['passive_usage_7d_oi_utilization'], reset: ['passive_usage_7d_oi_reset'], after: [] },
    ],
  };

  function pick(obj, names) {
    for (const name of names || []) {
      const value = obj && obj[name];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return undefined;
  }

  function parseResetAt(value, extra, afterNames) {
    if (value === undefined || value === null || value === '') {
      const sec = Number(pick(extra, afterNames || []));
      return Number.isFinite(sec) && sec > 0 ? Date.now() + sec * 1000 : NaN;
    }
    const num = Number(value);
    if (Number.isFinite(num)) {
      if (num > 1e12) return num;
      if (num > 1e9) return num * 1000;
      return Date.now() + num * 1000;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }

  function resetText(resetAt, used) {
    if (!Number.isFinite(resetAt)) return '-';
    const left = resetAt - Date.now();
    if (left <= 0) return used > 0 ? '待刷新' : '现在';
    const hours = Math.floor(left / 3600000);
    const mins = Math.floor((left % 3600000) / 60000);
    if (hours >= 24) return Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h';
    if (hours > 0) return hours + 'h ' + mins + 'm';
    return mins + 'm';
  }

  function quotaTone(used) { return used >= 90 ? 'hot' : used >= 75 ? 'warn' : 'ok'; }

  function quotaWindows(account) {
    const platform = String((account && account.platform) || '').toLowerCase();
    const specs = QUOTA_SPECS[platform];
    if (!specs) return [];
    const extra = (account && account.extra) || {};
    const result = [];
    for (const spec of specs) {
      const raw = pick(extra, spec.percent);
      if (raw === undefined) continue;
      let used = Number(raw);
      if (!Number.isFinite(used)) continue;
      if (used >= 0 && used <= 1) used = used * 100;
      used = Math.min(100, Math.max(0, used));
      const resetAt = parseResetAt(pick(extra, spec.reset), extra, spec.after);
      result.push({ label: spec.label, used, resetAt });
    }
    return result;
  }

  function renderQuota(account) {
    const windows = quotaWindows(account);
    if (!windows.length) return '<span class="note">—</span>';
    const extra = (account && account.extra) || {};
    const updated = Date.parse(extra.codex_usage_updated_at || '');
    const stale = Number.isFinite(updated) && Date.now() - updated > 15 * 60000;
    const rows = windows.map((w) => {
      const tone = quotaTone(w.used);
      return `<div class="quota-row"><span class="quota-label ${w.label.startsWith('7d') ? 'q7' : 'q5'}">${esc(w.label)}</span><span class="quota-track"><i class="quota-fill ${tone}" style="width:${w.used.toFixed(1)}%"></i></span><span class="quota-pct ${tone}">${Math.round(w.used)}%</span><span class="quota-reset">${esc(resetText(w.resetAt, w.used))}</span></div>`;
    }).join('');
    const id = Number(account && account.id || 0);
    const btn = id ? `<button class="quota-query" data-act="quotarefresh" data-id="${id}" title="点击查询最新额度（只读，感知掉授权）">↻ 查询额度</button>` : '';
    const foot = (stale || btn) ? `<div class="quota-foot">${stale ? '<span class="quota-stale">快照较旧</span>' : ''}${btn}</div>` : '';
    const err = String((account && (account.error_message || account.errorMessage)) || '').trim();
    const errBox = err ? `<div class="quota-err" title="${esc(err)}">${esc(briefError(err))}</div>` : '';
    return `<div class="quota" data-id="${id}" title="${esc(windows.map((w) => w.label + ' 已用 ' + Math.round(w.used) + '%，' + (Number.isFinite(w.resetAt) ? new Date(w.resetAt).toLocaleString('zh-CN') + ' 重置' : '重置时间未知')).join('\n'))}">${rows}${foot}${errBox}</div>`;
  }

  function statusLabel(value) {
    const labels = { active: '正常', disabled: '已停用', error: '错误' };
    return labels[String(value)] || '未知';
  }

  function parseAnyTime(value) {
    if (value === undefined || value === null || value === '') return NaN;
    const num = Number(value);
    if (Number.isFinite(num)) {
      if (num > 1e12) return num;
      if (num > 1e9) return num * 1000;
      return Date.now() + num * 1000;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }

  function statusTag(value, errorMessage, account) {
    const v = String(value || '');
    const err = String(errorMessage || '').trim();
    const a = account || {};
    const extra = a.extra || {};
    const reason = String(a.scheduling_disabled_reason || a.temp_unschedulable_reason || a.schedulingDisabledReason || '');
    const resetRaw = a.rate_limit_reset_at || a.rateLimitResetAt || a.rate_limited_until
      || a.temp_unschedulable_until || extra.rate_limit_reset_at || extra.temp_unschedulable_until;
    const resetAt = parseAnyTime(resetRaw);
    const limitedByReset = Number.isFinite(resetAt) && resetAt > Date.now();
    const limitedByReason = /429|rate.?limit|rate_limited|限流/i.test(reason + ' ' + err);
    const limitedByStatus = v === 'rate_limited' || v === 'limited';
    if (limitedByReset || limitedByReason || limitedByStatus) {
      const recovery = limitedByReset ? resetText(resetAt, 1) + ' 自动恢复' : '等待自动恢复';
      return `<div class="status-block"><span class="tag warn">限流中</span><span class="rate-badge">△ 429</span><span class="rate-count">${esc(recovery)}</span></div>`;
    }
    const cls = v === 'active' ? 'ok' : v === 'error' ? 'bad' : 'warn';
    const help = err ? `<span class="err-help" title="${esc(err)}" aria-label="查看错误详情">?</span>` : '';
    return `<span class="tag ${cls}">${esc(statusLabel(v))}</span>${help}`;
  }

  function accountName(a) {
    const c = (a && a.credentials) || {};
    return String(a.name || c.email || a.email || a.id || '');
  }

  function render(data) {
    const rows = data.items || [];
    state.data = data;
    const body = $('s2AcctRows');
    if (!body) return;
    body.innerHTML = rows.map((a) => {
      const id = Number(a.id || 0);
      const groups = Array.isArray(a.group_ids) ? a.group_ids.join(',') : String(a.group_ids || '');
      const updated = typeof window.fmtLocal === 'function' ? window.fmtLocal(a.updated_at || a.updatedAt) : String(a.updated_at || a.updatedAt || '').slice(0, 19).replace('T', ' ');
      const mail = accountName(a);
      return `<tr data-email="${esc(mail)}" data-id="${id}">
        <td><input type="checkbox" class="acct-pick" data-id="${id}" aria-label="选择 ${esc(mail)}" ${acctPicked.has(id) ? 'checked' : ''}></td>
        <td>${id || '—'}</td>
        <td class="email" title="${esc(mail)}">${esc(mail)}</td>
        <td>${esc(a.platform || '—')}</td>
        <td>${esc(a.type || '—')}</td>
        <td>${statusTag(a.status, a.error_message, a)}<span data-revive-slot></span></td>
        <td><button class="switch ${a.schedulable ? 'on' : ''}" data-act="toggle-sched" data-id="${id}" data-value="${a.schedulable ? 'false' : 'true'}" role="switch" aria-checked="${!!a.schedulable}" title="${a.schedulable ? '点击停用调度' : '点击启用调度'}"><span class="switch-track"><span class="switch-knob"></span></span></button></td>
        <td>${esc(groups || '—')}</td>
        <td>${esc(a.concurrency ?? '—')}${a.current_concurrency !== undefined ? ' / ' + esc(a.current_concurrency) : ''}</td>
        <td>${esc(a.priority ?? '—')}</td>
        <td>${renderQuota(a)}</td>
        <td><time>${esc(updated || '—')}</time></td>
        <td><div class="row-actions">
          <button class="act-btn" data-act="detail" data-id="${id}" title="详情">${ICONS.detail}<span>详情</span></button>
          <button class="act-btn" data-act="edit" data-id="${id}" title="编辑">${ICONS.edit}<span>编辑</span></button>
          <button class="act-btn" data-act="more" data-id="${id}" data-value="${a.schedulable ? 'false' : 'true'}" title="更多">${ICONS.more}<span>更多</span></button>
        </div></td>
      </tr>`;
    }).join('') || '<tr><td colspan="13" class="empty">没有匹配的账号</td></tr>';

    // 清理已不存在的勾选，同步全选框与选栏
    const validIds = new Set(rows.map((a) => Number(a.id || 0)));
    for (const key of Array.from(acctPicked)) if (!validIds.has(key)) acctPicked.delete(key);
    const allBox = $('s2AcctCheckAll');
    if (allBox) allBox.checked = rows.length > 0 && rows.every((a) => acctPicked.has(Number(a.id || 0)));
    renderSelectionBar();

    const count = $('s2AcctCount');
    if (count) count.textContent = `共 ${data.total || 0} 个账号 · 本页 ${rows.length} 个`;
    const pager = $('s2AcctPager');
    if (pager) pager.textContent = `第 ${data.page || 1} / ${data.pages || 1} 页`;
    const cur = Number(data.page) || 1;
    const totalPages = Math.max(1, Number(data.pages) || 1);
    const prev = $('s2AcctPrev'), next = $('s2AcctNext');
    if (prev) prev.disabled = cur <= 1;
    if (next) next.disabled = cur >= totalPages;
    const pagesBox = $('s2AcctPages');
    if (pagesBox) {
      pagesBox.innerHTML = pageList(cur, totalPages).map((p) => p === '…'
        ? '<span class="ellipsis">…</span>'
        : `<button class="pager-btn ${p === cur ? 'current' : ''}" data-page="${p}" aria-label="第 ${p} 页">${p}</button>`).join('');
    }
    const info = $('s2AcctPageInfo');
    if (info) info.textContent = `第 ${cur} / ${totalPages} 页 · 共 ${data.total || 0} 条`;
  }

  async function load(silent) {
    const params = new URLSearchParams({
      page: String(state.page),
      page_size: String(state.pageSize),
      sort_by: 'name',
      sort_order: 'asc',
    });
    for (const key of ['search', 'platform', 'type', 'status', 'group']) {
      if (state[key]) params.set(key, String(state[key]));
    }
    say('正在读取 Sub2API 账号列表…');
    try {
      const data = await request('/api/sub2api/accounts?' + params.toString());
      if (!data.ok) throw new Error(data.error || '查询失败');
      render(data);
      if (revivingCache.active) markReviving(revivingCache.emails, true);
      const status = $('s2AcctStatus');
      if (status) { status.textContent = '已连接'; status.className = 'tag ok'; }
      // 顶部常驻刷新提示：进入页面 / 点刷新都能看到账号刷新结果
      const refreshed = `账号已刷新 · 共 ${data.total || 0} 个 · ${new Date().toLocaleTimeString('zh-CN')}`;
      say(refreshed);
      if (!silent) notice(`账号列表已刷新 · 共 ${data.total || 0} 个`, 'success');
    } catch (e) {
      const status = $('s2AcctStatus');
      if (status) { status.textContent = '连接失败'; status.className = 'tag bad'; }
      say(e.message, true);
      notice('账号列表读取失败：' + e.message, 'error');
    }
  }

  const state = { page: 1, pageSize: 50, search: '', platform: '', type: '', status: '', group: '' };
  const acctPicked = new Set();

  function renderSelectionBar() {
    const bar = $('s2AcctSelectionBar');
    const cnt = $('s2AcctSelectedCount');
    if (cnt) cnt.textContent = '已选 ' + acctPicked.size + ' 个';
    if (bar) bar.hidden = acctPicked.size === 0;
  }

  /** 根据账号 id 找到显示名（邮箱），用于结果卡片标题。 */
  function accountNameById(id) {
    const items = (state.data && state.data.items) || [];
    const a = items.find((x) => Number(x.id || 0) === Number(id));
    return a ? accountName(a) : ('账号 #' + id);
  }


  function readFilters() {
    state.search = ($('s2AcctSearch') || {}).value || '';
    state.platform = ($('s2AcctPlatform') || {}).value || '';
    state.type = ($('s2AcctType') || {}).value || '';
    state.status = ($('s2AcctStatusFilter') || {}).value || '';
    state.group = ($('s2AcctGroup') || {}).value || '';
    state.pageSize = parseInt(($('s2AcctPageSize') || {}).value, 10) || 50;
  }

  function resetFilters() {
    for (const id of ['s2AcctSearch', 's2AcctPlatform', 's2AcctType', 's2AcctStatusFilter', 's2AcctGroup']) {
      if ($(id)) $(id).value = '';
    }
    if ($('s2AcctPageSize')) $('s2AcctPageSize').value = '50';
    state.page = 1;
    load();
  }

  let editingId = 0;

  async function openEdit(id) {
    editingId = Number(id) || 0;
    try {
      const r = await request('/api/sub2api/accounts/' + editingId);
      if (!r.ok) throw new Error(r.error || '读取详情失败');
      const a = r.account || {};
      if ($('s2AcctEditTitle')) $('s2AcctEditTitle').textContent = '编辑账号 #' + editingId + ' · ' + accountName(a);
      if ($('s2eName')) $('s2eName').value = a.name || '';
      if ($('s2eStatus')) $('s2eStatus').value = a.status || 'active';
      if ($('s2eConcurrency')) $('s2eConcurrency').value = a.concurrency ?? 0;
      if ($('s2ePriority')) $('s2ePriority').value = a.priority ?? 0;
      if ($('s2eRate')) $('s2eRate').value = a.rate_multiplier ?? 1;
      if ($('s2eProxyId')) $('s2eProxyId').value = a.proxy_id ?? 0;
      if ($('s2eGroupIds')) $('s2eGroupIds').value = Array.isArray(a.group_ids) ? a.group_ids.join(',') : (a.group_ids || '');
      if ($('s2eBaseUrl')) $('s2eBaseUrl').value = a.base_url || '';
      if ($('s2eSchedulable')) $('s2eSchedulable').checked = !!a.schedulable;
      if ($('s2eModelMapping')) $('s2eModelMapping').value = a.model_mapping ? JSON.stringify(a.model_mapping, null, 2) : '';
      if ($('s2AcctEditMsg')) $('s2AcctEditMsg').textContent = '';
      $('s2AcctEditDialog').showModal();
    } catch (e) { say('打开编辑失败：' + e.message, true); notice('打开编辑失败：' + e.message, 'error'); }
  }

  async function saveEdit() {
    if (!editingId) return;
    const num = (id, d) => { const v = parseInt(($(id) || {}).value, 10); return Number.isFinite(v) ? v : d; };
    const patch = {
      name: ($('s2eName') || {}).value || '',
      status: ($('s2eStatus') || {}).value || 'active',
      concurrency: num('s2eConcurrency', 0),
      priority: num('s2ePriority', 0),
      rate_multiplier: Number(($('s2eRate') || {}).value) || 1,
      proxy_id: num('s2eProxyId', 0),
      group_ids: String(($('s2eGroupIds') || {}).value || ''),
      base_url: ($('s2eBaseUrl') || {}).value || '',
      schedulable: !!($('s2eSchedulable') || {}).checked,
    };
    const mapping = String(($('s2eModelMapping') || {}).value || '').trim();
    if (mapping) patch.model_mapping = mapping;
    try {
      const r = await request('/api/sub2api/accounts/' + editingId, { patch }, 'PUT');
      if (!r.ok) throw new Error(r.error || '保存失败');
      $('s2AcctEditDialog').close();
      say('账号已更新');
      await load(true);
      notice('账号已更新', 'success');
    } catch (e) {
      const msg = $('s2AcctEditMsg');
      if (msg) msg.textContent = e.message;
    }
  }

  async function openDetail(id) {
    try {
      const r = await request('/api/sub2api/accounts/' + id);
      if (!r.ok) throw new Error(r.error || '读取详情失败');
      const a = r.account || {};
      const safe = {};
      for (const [k, v] of Object.entries(a)) if (!SENSITIVE.has(k)) safe[k] = v;
      if ($('s2AcctDetailTitle')) $('s2AcctDetailTitle').textContent = '账号详情 #' + id;
      if ($('s2AcctDetailJson')) $('s2AcctDetailJson').textContent = JSON.stringify(safe, null, 2);
      $('s2AcctDetailDialog').showModal();
    } catch (e) { say('读取详情失败：' + e.message, true); notice('读取详情失败：' + e.message, 'error'); }
  }

  /** 查询额度/次数（只读，不消耗重置卡）。两个入口共用 quota/refresh，展示采样时间、次数与错误。 */
  async function queryQuota(id, kind) {
    try {
      say('正在查询额度' + (kind === 'count' ? ' / 次数' : '') + '…');
      setQuotaError(id, '');
      const row = document.querySelector('#s2AcctRows tr[data-id="' + id + '"]');
      const email = String((row && row.dataset.email) || '').trim();
      // 用原始 fetch：后端 401 返回的是 {ok:false,error,expired}（HTTP 200），
      // 通用 request() 会因 data.error 抛异常而吞掉 expired 字段，所以这里直接解析。
      const resp = await fetch('/api/sub2api/accounts/' + id + '/quota/refresh', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(email ? { email } : {}),
      });
      const r = await resp.json().catch(() => ({}));
      if (!r.ok) {
        const msg = r.error || '查询失败';
        setQuotaError(id, msg);
        notice('查询失败：' + msg.slice(0, 120), 'error');
        if (r.expired) {
          const note = $('s2AcctMsg');
          if (note) {
            note.classList.add('error');
            note.innerHTML = '该账号已掉授权（查询返回 401），已标记可复活。';
            const link = document.createElement('button');
            link.className = 'text small'; link.type = 'button';
            link.textContent = '去一键复活 →';
            link.onclick = () => { if (typeof window.navigate === 'function') window.navigate('revive'); };
            note.appendChild(link);
          } else {
            notice('该账号可能已掉授权，建议「一键复活」', 'error');
          }
        }
        return;
      }
      const d = r.data || {};
      const credits = d.rate_limit_reset_credits || {};
      const cnt = credits.available_count;
      const updated = d.fetched_at || d.codex_usage_updated_at || d.updated_at || '';
      const rl = d.rate_limit || {};
      const c5 = rl.primary_window && rl.primary_window.used_percent;
      const c7 = rl.secondary_window && rl.secondary_window.used_percent;
      const parts = [];
      if (kind === 'count' || cnt !== undefined) parts.push('剩余重置次数 ' + (cnt === undefined ? '—' : cnt));
      if (kind !== 'count' && (c5 !== undefined || c7 !== undefined)) {
        parts.push('5h ' + (c5 ?? '—') + '% / 7d ' + (c7 ?? '—') + '%');
      }
      if (updated) {
        const t = Number(updated) > 1e12 ? Number(updated) : (Number(updated) > 1e9 ? Number(updated) * 1000 : Date.parse(updated));
        if (Number.isFinite(t)) parts.push('采样 ' + new Date(t).toLocaleString('zh-CN'));
      }
      const text = parts.join(' · ') || '查询完成';
      say(text);
      notice(text, 'success');
      // 成功时更新用量窗口数值（局部），不整表刷新
      updateQuotaValues(id, d);
    } catch (e) {
      setQuotaError(id, e.message);
      notice('查询失败：' + e.message.slice(0, 120), 'error');
    }
  }

  /** 把冗长的上游错误提炼成短提示，完整原文放 title。 */
  function briefError(message) {
    const s = String(message || '');
    if (!s) return '';
    // HTTP 状态
    const status = (s.match(/\b(4\d\d|5\d\d)\b/) || [])[1] || '';
    // 错误码：token_revoked / invalidated oauth token / 401 等
    let reason = '';
    if (/token_revoked|revoked/i.test(s)) reason = '授权已撤销';
    else if (/invalidated.*oauth token|invalidated.*token/i.test(s)) reason = '授权已失效';
    else if (/unauthorized|401/i.test(s)) reason = '授权过期';
    else if (/rate.?limit|429/i.test(s)) reason = '触发限流';
    else if (/quota|额度/i.test(s)) reason = '额度不足';
    else reason = s.replace(/^upstream returned\s*/i, '').slice(0, 40);
    const code = (s.match(/"code"\s*:\s*"([^"]+)"/) || [])[1] || '';
    const bits = [status && 'HTTP ' + status, reason, code && '(' + code + ')'].filter(Boolean);
    return bits.join(' · ');
  }

  /** 在用量窗口下方就地显示错误（短提示，完整原文放 title）。 */
  function setQuotaError(id, message) {
    const box = document.querySelector('#s2AcctRows .quota[data-id="' + id + '"]');
    if (!box) return;
    let el = box.querySelector('.quota-err');
    if (!message) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'quota-err'; box.appendChild(el); }
    el.textContent = briefError(message);
    el.title = String(message);
  }

  /** 查询成功后局部更新用量数值与采样时间。 */
  function updateQuotaValues(id, d) {
    const box = document.querySelector('#s2AcctRows .quota[data-id="' + id + '"]');
    if (!box) return;
    const rl = d.rate_limit || {};
    const pct = [rl.primary_window && rl.primary_window.used_percent, rl.secondary_window && rl.secondary_window.used_percent];
    const fills = box.querySelectorAll('.quota-fill');
    const pcts = box.querySelectorAll('.quota-pct');
    pct.forEach((v, i) => {
      if (v === undefined || !fills[i]) return;
      const tone = Number(v) >= 95 ? 'hot' : Number(v) >= 70 ? 'warn' : 'ok';
      fills[i].style.width = Number(v).toFixed(1) + '%';
      fills[i].className = 'quota-fill ' + tone;
      if (pcts[i]) { pcts[i].textContent = Math.round(v) + '%'; pcts[i].className = 'quota-pct ' + tone; }
    });
    // 清掉"快照较旧"提示（刚刷新过）
    const stale = box.querySelector('.quota-stale');
    if (stale) stale.remove();
  }

  /** 调度开关：点击即切换，无需确认；成功后局部更新开关，失败回滚。 */
  async function toggleSched(id, btn) {
    const current = btn.getAttribute('aria-checked') === 'true';
    const next = !current;
    const apply = (on) => {
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', String(on));
      btn.dataset.value = on ? 'false' : 'true';
      btn.title = on ? '点击停用调度' : '点击启用调度';
    };
    apply(next);
    btn.disabled = true;
    try {
      const r = await request('/api/sub2api/accounts/' + id + '/schedulable', { schedulable: next });
      if (!r.ok) throw new Error(r.error || '操作失败');
      notice(next ? '已启用调度' : '已停用调度', 'success');
    } catch (e) {
      apply(!next);
      notice('切换调度失败：' + e.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  /** 测试账号连接弹窗（Sub2API 原生 test 风格）：账号信息 + 选模型 + 日志区。 */
  let testRunning = false;
  async function openTestDialog(id) {
    const dlg = $('s2TestDialog');
    if (!dlg) return;
    dlg.dataset.accountId = String(id);
    const items = (state.data && state.data.items) || [];
    const a = items.find((x) => Number(x.id || 0) === Number(id));
    const name = a ? accountName(a) : ('账号 #' + id);
    if ($('s2TestAccount')) $('s2TestAccount').textContent = name;
    if ($('s2TestAccountMeta')) $('s2TestAccountMeta').textContent = (a && a.type ? String(a.type).toUpperCase() : 'OAUTH') + ' 账号';
    const st = $('s2TestAccountStatus');
    if (st) {
      const s = String((a && a.status) || '').toLowerCase();
      st.textContent = s || 'active';
      st.className = 'tag ' + (s === 'active' || !s ? 'ok' : s === 'error' ? 'bad' : 'warn');
    }
    if ($('s2TestLog')) $('s2TestLog').innerHTML = '<span class="dim">▷ 准备测试，点击"开始测试"按钮开始…</span>';
    if ($('s2TestStart')) { $('s2TestStart').disabled = false; $('s2TestStart').textContent = '▶ 开始测试'; }
    if (!dlg.open) dlg.showModal();
    // 加载模型列表（异步，弹窗先显示）
    const sel = $('s2TestModel');
    if (sel) {
      sel.innerHTML = '<option value="">加载中…</option>';
      try {
        const r = await request('/api/sub2api/accounts/' + id + '/models');
        if (!r.ok) throw new Error(r.error || '读取模型失败');
        const models = r.models || [];
        sel.innerHTML = models.map((m, i) => `<option value="${esc(m.id)}"${i === 0 ? ' selected' : ''}>${esc(m.displayName || m.id)}</option>`).join('') || '<option value="">默认测试模型</option>';
      } catch (e) { sel.innerHTML = '<option value="">默认测试模型</option>'; }
    }
  }

  function testLog(msg, kind) {
    const box = $('s2TestLog');
    if (!box) return;
    const line = document.createElement('div');
    if (kind) line.className = kind;
    line.textContent = msg;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }

  async function runTestDialog() {
    if (testRunning) return;
    const model = (($('s2TestModel') || {}).value || '').trim();
    const mode = (($('s2TestMode') || {}).value || '').trim();
    const box = $('s2TestLog');
    if (box) box.innerHTML = '';
    testLog('▷ 正在测试账号…' + (model ? ' 模型：' + model : ''), 'dim');
    testRunning = true;
    const btn = $('s2TestStart'); if (btn) { btn.disabled = true; btn.textContent = '测试中…'; }
    try {
      // 用当前弹窗打开的账号 id（存在 dataset 上）
      const testId = Number(($('s2TestDialog') || {}).dataset.accountId || 0);
      const r = await request('/api/sub2api/accounts/' + testId + '/dumb-test', { prompt: 'hi', modelId: model, mode });
      if (!r.ok) throw new Error(r.error || '测试失败');
      const text = r.text || '';
      testLog('✅ ' + (text || '（无返回内容）'), 'ok');
      testLog('   耗时 ' + (r.elapsedMs || 0) + 'ms' + (r.model ? ' · 模型 ' + r.model : ''), 'dim');
    } catch (e) { testLog('❌ ' + e.message, 'bad'); }
    finally {
      testRunning = false;
      if (btn) { btn.disabled = false; btn.textContent = '▶ 重新测试'; }
    }
  }

  async function doAction(id, action, value) {
    if (action === 'revive') return reviveOne(id);
    if (action === 'quota-refresh') return queryQuota(id, 'quota');
    if (action === 'quota-count') return queryQuota(id, 'count');
    if (action === 'test') return openTestDialog(id);
    const label = { schedulable: '调度状态', 'clear-error': '清除错误', refresh: '刷新', test: '测试' }[action] || action;
    if (!await (typeof window.askConfirm === 'function'
      ? window.askConfirm('账号操作', '确认对账号 #' + id + ' 执行「' + label + '」？')
      : Promise.resolve(typeof confirm === 'function' && confirm('确认对账号 #' + id + ' 执行「' + label + '」？')))) return;
    try {
      const body = action === 'schedulable' ? { schedulable: value === 'true' || value === true } : {};
      const r = await request('/api/sub2api/accounts/' + id + '/' + action, body);
      if (!r.ok) throw new Error(r.error || '操作失败');
      say(label + '已完成');
      await load(true);
      notice(label + '已完成', 'success');
    } catch (e) { say(label + '失败：' + e.message, true); notice(label + '失败：' + e.message, 'error'); }
  }

  /** 单个账号复活：先试续期，失效则后台重新登录（复用 export 链路），并感知「复活中」。 */
  async function reviveOne(id) {
    const ok = await (typeof window.askConfirm === 'function'
      ? window.askConfirm('复活账号 #' + id, [
          '会先尝试续期（refresh_token）；',
          '若续期失败，将用本地账号密码+2FA 在后台重新登录 GPT 官网，',
          '拿到新 token 后原地更新 Sub2API（不新建账号、不丢分组配置）。',
        ], { okText: '开始复活' })
      : Promise.resolve(false));
    if (!ok) return;
    try {
      say('正在复活账号 #' + id + '…');
      const r = await request('/api/sub2api/revive/one', { id: String(id) });
      if (!r.ok) {
        say('复活失败：' + (r.error || '未知错误'), true);
        notice('复活失败：' + (r.error || '未知错误'), 'error');
        return;
      }
      if (r.via === 'refresh') {
        say('账号 ' + (r.email || '') + ' 续期成功，已复活 ✅');
        notice('续期成功，账号已复活', 'success');
        await load(true);
        return;
      }
      if (r.via === 'relogin') {
        say('账号 ' + (r.email || '') + ' 已在后台重新登录复活中…');
        notice('已提交后台复活任务，可在「一键复活」页看进度', 'success');
        startReviveWatch();
      }
    } catch (e) {
      say('复活失败：' + e.message, true);
      notice('复活失败：' + e.message, 'error');
    }
  }

  /** 轮询导出/复活状态，感知「复活中」并在账号行显示标记；完成后刷新列表。 */
  let reviveWatchTimer = null;
  const revivingCache = { emails: [], active: false };
  function startReviveWatch() {
    if (reviveWatchTimer) return;
    const tick = async () => {
      try {
        const res = await fetch('/api/sub2api/status', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        const ex = data.export || {};
        markReviving(ex.reviving || [], !!ex.revive && !!ex.running);
        if (ex.revive && !ex.running && ex.finishedAt) {
          stopReviveWatch();
          say('复活完成：成功 ' + (ex.succeeded || 0) + '，失败 ' + (ex.failed || 0));
          notice('复活完成：成功 ' + (ex.succeeded || 0) + '，失败 ' + (ex.failed || 0), 'success');
          await load(true);
          return;
        }
      } catch {}
      reviveWatchTimer = setTimeout(tick, 1500);
    };
    reviveWatchTimer = setTimeout(tick, 300);
  }
  function stopReviveWatch() {
    if (reviveWatchTimer) { clearTimeout(reviveWatchTimer); reviveWatchTimer = null; }
    revivingCache.emails = []; revivingCache.active = false;
    markReviving([], false);
  }
  function markReviving(emails, active) {
    revivingCache.emails = emails || []; revivingCache.active = !!active;
    // 在账号行的状态列追加「复活中」标签
    for (const tr of document.querySelectorAll('#s2AcctRows tr[data-email]')) {
      const mail = String(tr.dataset.email || '').toLowerCase();
      const cell = tr.querySelector('[data-revive-slot]');
      if (!cell) continue;
      const isReviving = active && emails.some((e) => String(e).toLowerCase() === mail);
      cell.innerHTML = isReviving ? '<span class="tag warn">复活中…</span>' : '';
    }
  }

  function openMenu(btn) {
    const menu = $('acctActionMenu');
    if (!menu) return;
    menuState.id = btn.dataset.id;
    menuState.value = btn.dataset.value;
    const sched = $('acctMenuSched');
    if (sched) sched.textContent = menuState.value === 'true' ? '启用调度' : '停用调度';
    menu.hidden = false;
    const rect = btn.getBoundingClientRect();
    const width = menu.offsetWidth || 140;
    const height = menu.offsetHeight || 150;
    const x = Math.min(window.innerWidth - width - 8, Math.max(8, rect.right - width));
    let y = rect.bottom + 4;
    if (y + height > window.innerHeight - 8) y = Math.max(8, rect.top - height - 4);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
  }

  function closeMenu() {
    const menu = $('acctActionMenu');
    if (menu) menu.hidden = true;
  }

  function wire() {
    if ($('s2AcctApply')) $('s2AcctApply').onclick = () => { readFilters(); state.page = 1; load(); };
    if ($('s2AcctReset')) $('s2AcctReset').onclick = resetFilters;
    if ($('s2AcctRefresh')) $('s2AcctRefresh').onclick = () => load();
    if ($('s2AcctPrev')) $('s2AcctPrev').onclick = () => { if (state.page > 1) { state.page--; load(); } };
    if ($('s2AcctNext')) $('s2AcctNext').onclick = () => {
      const total = Math.max(1, Number(state.data && state.data.pages) || 1);
      if (state.page < total) { state.page++; load(); }
    };
    if ($('s2AcctPages')) $('s2AcctPages').onclick = (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn) return;
      state.page = Number(btn.dataset.page) || 1;
      load();
    };
    if ($('s2AcctRows')) $('s2AcctRows').onchange = (e) => {
      const box = e.target.closest('.acct-pick');
      if (!box) return;
      const id = Number(box.dataset.id);
      if (box.checked) acctPicked.add(id); else acctPicked.delete(id);
      renderSelectionBar();
      const allBox = $('s2AcctCheckAll');
      if (allBox) {
        const boxes = Array.from(document.querySelectorAll('.acct-pick'));
        allBox.checked = boxes.length > 0 && boxes.every((b) => b.checked);
      }
    };
    if ($('s2AcctCheckAll')) $('s2AcctCheckAll').onchange = (e) => {
      for (const box of document.querySelectorAll('.acct-pick')) {
        box.checked = e.target.checked;
        const id = Number(box.dataset.id);
        if (e.target.checked) acctPicked.add(id); else acctPicked.delete(id);
      }
      renderSelectionBar();
    };
    if ($('s2AcctDeselect')) $('s2AcctDeselect').onclick = () => {
      acctPicked.clear();
      for (const box of document.querySelectorAll('.acct-pick')) box.checked = false;
      const allBox = $('s2AcctCheckAll'); if (allBox) allBox.checked = false;
      renderSelectionBar();
    };
    if ($('s2AcctRows')) $('s2AcctRows').onclick = (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.dataset.id, action = btn.dataset.act;
      if (action === 'edit') return openEdit(id);
      if (action === 'detail') return openDetail(id);
      if (action === 'more') return openMenu(btn);
      if (action === 'quotarefresh') { btn.disabled = true; return queryQuota(id, 'quota').finally(() => { if (btn.isConnected) btn.disabled = false; }); }
      if (action === 'toggle-sched') return toggleSched(id, btn);
      return doAction(id, action, btn.dataset.value);
    };
    if ($('acctActionMenu')) $('acctActionMenu').onclick = (e) => {
      const btn = e.target.closest('[data-menu-act]');
      if (!btn) return;
      const action = btn.dataset.menuAct;
      closeMenu();
      return doAction(menuState.id, action, menuState.value);
    };
    document.addEventListener('click', (e) => {
      if (e.target.closest('#acctActionMenu') || e.target.closest('[data-act="more"]')) return;
      closeMenu();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    if ($('s2AcctEditClose')) $('s2AcctEditClose').onclick = () => $('s2AcctEditDialog').close();
    if ($('s2AcctEditCancel')) $('s2AcctEditCancel').onclick = () => $('s2AcctEditDialog').close();
    if ($('s2AcctEditSave')) $('s2AcctEditSave').onclick = saveEdit;
    if ($('s2AcctDetailClose')) $('s2AcctDetailClose').onclick = () => $('s2AcctDetailDialog').close();
    // 测试账号连接弹窗
    if ($('s2TestClose')) $('s2TestClose').onclick = () => $('s2TestDialog').close();
    if ($('s2TestCancel')) $('s2TestCancel').onclick = () => $('s2TestDialog').close();
    if ($('s2TestStart')) $('s2TestStart').onclick = runTestDialog;
  }

  function init() { wire(); }
  window.Sub2AccountsUI = { load, resetFilters };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
