'use strict';

/**
 * 一键复活界面模块。
 * 账号以本地仓库为主体，标注 Sub2API 远端状态；勾选掉授权的账号后，
 * 复用现有「导出并一键导入」链路（登录 GPT 官网 -> OAuth -> 原地更新 Sub2API）。
 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sel = new Set();
  let rowsCache = [];
  let pollTimer = null;
  let lastSince = 0;
  let running = false;
  let bound = false;

  async function request(path, body) {
    const options = { cache: 'no-store' };
    if (body !== undefined) Object.assign(options, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const res = await fetch(path, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.error && data.ok !== true)) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  }

  function say(id, msg, bad) {
    const el = $(id);
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.toggle('error', !!bad);
  }

  function notice(msg, kind) { if (typeof window.notify === 'function') window.notify(msg, kind || 'info'); }

  function stateTag(a) {
    const map = {
      ok: ['正常', 'ok'],
      error: ['掉授权/错误', 'bad'],
      disabled: ['已停用', 'warn'],
      'not-imported': ['未导入', 'warn'],
      unconfigured: ['未配置', 'warn'],
      unknown: ['读取失败', 'bad'],
    };
    const [label, cls] = map[a.reviveState] || [a.reviveState || '未知', 'warn'];
    return `<span class="tag ${cls}">${esc(label)}</span>`;
  }

  function render(data) {
    rowsCache = Array.isArray(data.accounts) ? data.accounts : [];
    const onlyError = !!($('reviveOnlyError') || {}).checked;
    const shown = onlyError ? rowsCache.filter((a) => a.reviveState === 'error' || a.reviveState === 'disabled') : rowsCache;

    // 清理已不在列表里的选择
    const emails = new Set(rowsCache.map((a) => a.email));
    for (const e of Array.from(sel)) if (!emails.has(e)) sel.delete(e);

    const body = $('reviveRows');
    if (body) {
      body.innerHTML = shown.map((a) => {
        const checked = sel.has(a.email) ? 'checked' : '';
        const cred = (a.hasPassword && a.hasSecret) ? '<span class="tag ok">齐全</span>'
          : `<span class="tag warn">缺${!a.hasPassword ? '密码' : ''}${!a.hasSecret ? '2FA' : ''}</span>`;
        const remote = a.remote || {};
        return `<tr>
          <td><input type="checkbox" data-revive-email="${esc(a.email)}" ${checked} ${a.canRevive ? '' : 'disabled'}></td>
          <td class="email" title="${esc(a.email)}">${esc(a.email)}</td>
          <td>${cred}</td>
          <td>${stateTag(a)}</td>
          <td class="email" title="${esc(remote.errorMessage || '')}">${esc((remote.errorMessage || '').slice(0, 60))}</td>
          <td>${esc(remote.id || '—')}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="6" class="empty">${onlyError ? '没有掉授权/停用的账号，可取消上方勾选查看全部' : '本地仓库还没有账号'}</td></tr>`;

      body.querySelectorAll('[data-revive-email]').forEach((box) => {
        box.onchange = () => {
          const email = box.dataset.reviveEmail;
          if (box.checked) sel.add(email); else sel.delete(email);
          updateButtons();
        };
      });
    }

    const s = data.summary || {};
    const status = $('reviveStatus');
    if (status) {
      if (data.ok) { status.textContent = '已连接'; status.className = 'tag ok'; }
      else { status.textContent = '连接失败'; status.className = 'tag bad'; }
    }
    const summary = $('reviveSummary');
    if (summary) summary.textContent = `本地 ${s.total || 0} 个 · 掉授权 ${s.error || 0} · 停用 ${s.disabled || 0} · 正常 ${s.ok || 0} · 未导入 ${s.notImported || 0}`;
    if ($('reviveCheckAll')) $('reviveCheckAll').checked = shown.length > 0 && shown.every((a) => sel.has(a.email));
    updateButtons();
  }

  function updateButtons() {
    const btn = $('reviveStart');
    if (btn) btn.disabled = running || sel.size === 0;
  }

  async function load() {
    try {
      const data = await request('/api/sub2api/revive/accounts');
      render(data);
      if (!data.ok && data.error) say('reviveMsg', data.error, true);
      else say('reviveMsg', '');
    } catch (e) {
      say('reviveMsg', '加载失败：' + e.message, true);
      notice('复活账号列表加载失败', 'error');
    }
  }

  function appendLog(line) {
    const box = $('reviveLog');
    if (!box) return;
    if (!line || !line.msg) return;
    const t = String(line.t || '').slice(11, 19) || '--:--:--';
    const text = `[${t}] ${line.msg}`;
    box.textContent = box.textContent === '暂无日志' ? text : box.textContent + '\n' + text;
    box.scrollTop = box.scrollHeight;
  }

  function pollEvents() {
    if (pollTimer) return;
    lastSince = 0;
    const tick = async () => {
      if (!running) { pollTimer = null; return; }
      try {
        const res = await fetch('/api/sub2api/events?since=' + lastSince, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        (data.lines || []).forEach((l) => appendLog(l));
        lastSince = Number(data.total || lastSince);
        const ex = data.state && data.state.export;
        if (ex && ex.running === false && data.state && data.state.busy === false) {
          const prog = $('reviveProgress');
          if (prog) prog.textContent = `完成：成功 ${ex.succeeded || 0}，失败 ${ex.failed || 0}`;
          running = false;
          updateButtons();
          notice('复活完成：成功 ' + (ex.succeeded || 0) + '，失败 ' + (ex.failed || 0), 'success');
          pollTimer = null;
          setTimeout(load, 800);
          return;
        } else if (ex && ex.running) {
          const prog = $('reviveProgress');
          if (prog) prog.textContent = `进行中 ${ex.done}/${ex.total}（成功 ${ex.succeeded}，失败 ${ex.failed}）`;
        }
      } catch {}
      if (running) pollTimer = setTimeout(tick, 1200);
    };
    pollTimer = setTimeout(tick, 200);
  }

  async function start() {
    const emails = Array.from(sel);
    if (!emails.length) { notice('请先勾选要复活的账号', 'error'); return; }
    if (running) return;
    const smsLink = String(($('reviveSmsLink') || {}).value || '').trim();
    running = true;
    updateButtons();
    const box = $('reviveLog');
    if (box) box.textContent = '';
    const prog = $('reviveProgress');
    if (prog) prog.textContent = '准备中…';
    try {
      // 复用现有导出+一键导入链路：登录 GPT 官网拿新 token -> codex-session 原地更新
      const body = {
        emails,
        mode: 'oauth',
        importToSub2: true,
        importMode: 'codex-session',
        split: 'one',
        smsLink,
      };
      const r = await request('/api/sub2api/export', body);
      say('reviveMsg', `已提交 ${r.total || emails.length} 个账号的复活任务`, false);
      pollEvents();
    } catch (e) {
      running = false;
      updateButtons();
      say('reviveMsg', '复活任务提交失败：' + e.message, true);
      notice('复活任务提交失败', 'error');
    }
  }

  /** 检查代理：复活要登录 GPT，先确认梯子出口地区与稳定性。 */
  async function checkProxy() {
    const btn = $('reviveCheckProxyBtn');
    const box = $('reviveProxyResult');
    if (btn) btn.disabled = true;
    if (box) { box.hidden = false; box.className = 'note'; box.textContent = '正在探查代理（多次采样，约 10~30 秒）…'; }
    try {
      const r = await request('/api/proxy/check');
      const s = r.summary || {};
      if (box) {
        box.className = 'note ' + (s.healthy ? 'success' : 'error');
        const detail = '采样 ' + r.samples + ' 次：地区正常 ' + (s.ok || 0) + '、地区被拒 ' + (s.blocked || 0) +
          '、超时/失败 ' + (s.failed || 0) + '、平均 ' + (s.avgMs || 0) + 'ms' +
          (r.proxy ? '；当前代理 ' + r.proxy.replace(/\/\/.*@/, '//***@') : '；未检测到代理环境变量');
        box.textContent = (r.verdict || s.verdict || (s.healthy ? '代理正常' : '代理异常')) + '（' + detail + '）';
      }
      notice(s.healthy ? '代理检查通过' : '代理检查未通过，建议换节点', s.healthy ? 'success' : 'error');
    } catch (e) {
      if (box) { box.className = 'note error'; box.textContent = '代理检查失败：' + e.message; }
      notice('代理检查失败', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function bind() {
    if (bound) return;
    bound = true;
    const refresh = $('reviveRefresh');
    if (refresh) refresh.onclick = () => load();
    const cp = $('reviveCheckProxyBtn');
    if (cp) cp.onclick = checkProxy;
    const onlyError = $('reviveOnlyError');
    if (onlyError) onlyError.onchange = () => render({ accounts: rowsCache, summary: summarize(rowsCache) });
    const all = $('reviveCheckAll');
    if (all) all.onchange = () => {
      const onlyErr = !!($('reviveOnlyError') || {}).checked;
      const shown = onlyErr ? rowsCache.filter((a) => a.reviveState === 'error' || a.reviveState === 'disabled') : rowsCache;
      shown.forEach((a) => { if (a.canRevive) { if (all.checked) sel.add(a.email); else sel.delete(a.email); } });
      render({ accounts: rowsCache, summary: summarize(rowsCache) });
    };
    const selErr = $('reviveSelectError');
    if (selErr) selErr.onclick = () => {
      rowsCache.filter((a) => a.canRevive && (a.reviveState === 'error' || a.reviveState === 'disabled')).forEach((a) => sel.add(a.email));
      render({ accounts: rowsCache, summary: summarize(rowsCache) });
    };
    const clear = $('reviveClearSel');
    if (clear) clear.onclick = () => { sel.clear(); render({ accounts: rowsCache, summary: summarize(rowsCache) }); };
    const startBtn = $('reviveStart');
    if (startBtn) startBtn.onclick = start;
  }

  function summarize(list) {
    return {
      total: list.length,
      error: list.filter((a) => a.reviveState === 'error').length,
      disabled: list.filter((a) => a.reviveState === 'disabled').length,
      ok: list.filter((a) => a.reviveState === 'ok').length,
      notImported: list.filter((a) => a.reviveState === 'not-imported').length,
    };
  }

  window.Sub2ReviveUI = { load, bind };
  document.addEventListener('DOMContentLoaded', bind);
  if (document.readyState !== 'loading') bind();
})();
