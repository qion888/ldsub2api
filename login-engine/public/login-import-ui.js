'use strict';

/**
 * 登录账号（回传 / 导入 Sub2API）界面模块。
 * 流程：登录 GPT（不改 2FA）→ 退出其他会话（保留当前）→ Codex OAuth 拿 token → 导入 sub2api。
 * 复用现有导出池的 SSE 进度与状态快照。
 */
(function () {
  const $ = (id) => document.getElementById(id);
  let pollTimer = null;
  let lastSince = 0;
  let running = false;
  let currentMode = 'login';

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

  function say(msg, bad) {
    const el = $('loginMsg');
    if (el) { el.textContent = String(msg || ''); el.classList.toggle('error', !!bad); }
  }

  function notice(msg, kind) { if (typeof window.notify === 'function') window.notify(msg, kind || 'info'); }

  async function load(mode) {
    currentMode = mode || 'login';
    // 连接状态
    try {
      const cfg = await request('/api/settings');
      const s = (cfg && cfg.settings && cfg.settings.sub2api) || (cfg && cfg.sub2api) || {};
      const status = $('loginConnectStatus');
      if (status) {
        if (s.enabled) { status.textContent = '已连接'; status.className = 'tag ok'; }
        else { status.textContent = '未启用'; status.className = 'tag warn'; }
      }
    } catch {}
    // 提示文案随模式变化
    const hint = $('loginHint');
    if (hint) {
      hint.textContent = currentMode === 'loginbatch'
        ? '批量登录：每行粘贴「邮箱----密码----2FA 密钥」（也可只填邮箱用仓库凭证）；账号会自动存入仓库。逐个登录 → 退出其他会话 → Codex OAuth → 自动导入 Sub2API（不改 2FA）。'
        : '单账号登录：粘贴一行「邮箱----密码----2FA 密钥」（或只填邮箱用仓库凭证）→ 登录 → 退出其他会话 → Codex OAuth → 自动导入 Sub2API（不改 2FA）。';
    }
    const btn = $('loginStartBtn');
    if (btn) btn.textContent = currentMode === 'loginbatch' ? '开始批量登录' : '开始登录回传';
    // 刷新进度（若后台正在跑）
    try {
      const st = await request('/api/sub2api/status');
      const ex = st.export || {};
      if (ex.running) { running = true; pollEvents(); }
      else updateProgress(ex);
    } catch {}
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function renderLoginPending(pending) {
    const box = $('loginPending'); if (!box) return;
    const list = Array.isArray(pending) ? pending : [];
    const cnt = $('loginPendingCount'); if (cnt) cnt.textContent = list.length + ' 个待执行';
    box.innerHTML = list.length
      ? list.map(email => `<label><input type="checkbox" class="login-pending-box" value="${esc(email)}" checked> <span title="${esc(email)}">${esc(email)}</span></label>`).join('')
      : '<div class="empty">没有剩余账号（正在执行的账号完成后即结束）。</div>';
  }

  function updateProgress(ex) {
    const prog = $('loginProgress');
    if (prog) {
      if (!ex || !ex.startedAt) prog.textContent = '—';
      else prog.textContent = (ex.running ? (ex.paused ? '已暂停 ' : '进行中 ') : '完成 ') + (ex.done || 0) + '/' + (ex.total || 0) +
        '（成功 ' + (ex.succeeded || 0) + '，失败 ' + (ex.failed || 0) + '）';
    }
    // 暂停/继续控件：仅在任务进行中显示
    const actions = $('loginPauseActions'), bar = $('loginPauseBar');
    const pauseBtn = $('loginPauseBtn'), resumeBtn = $('loginResumeBtn');
    const isRunning = !!(ex && ex.running), paused = !!(ex && ex.paused);
    if (actions) actions.hidden = !isRunning;
    if (pauseBtn) pauseBtn.hidden = paused;
    if (resumeBtn) resumeBtn.hidden = !paused;
    if (bar) bar.hidden = !paused;
    if (paused) renderLoginPending(ex.pending);
  }

  function appendLog(line) {
    const box = $('loginLog');
    if (!box || !line || !line.msg) return;
    const t = String(line.t || '').slice(11, 19) || '--:--:--';
    const text = '[' + t + '] ' + line.msg;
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
        if (ex) updateProgress(ex);
        if (ex && !ex.running && ex.finishedAt) {
          // 完成通知统一由主页面全局轮询负责（切到任意页面都能感知），这里不重复弹。
          running = false;
          pollTimer = null;
          return;
        }
      } catch {}
      if (running) pollTimer = setTimeout(tick, 1200);
    };
    pollTimer = setTimeout(tick, 200);
  }

  /** 解析一行账号：邮箱----密码----密钥（也兼容 Tab / | 分隔与 otpauth 链接）。 */
  function parseLine(raw) {
    let s = String(raw || '').trim().replace(/^\uFEFF/, '');
    if (!s || s.startsWith('#')) return null;
    const parts = s.split(/\s*(?:-{4,}|\t+|\s*\|\s*)\s*/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    const email = parts[0];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    const password = parts[1];
    if (!password) return null;
    let secret = '';
    if (parts.length >= 3) {
      const rawSecret = String(parts[2] || '').trim();
      secret = /^otpauth:\/\//i.test(rawSecret) ? rawSecret : rawSecret.replace(/\s+/g, '').toUpperCase();
      if (secret && !/^[A-Z2-7]{16,}$/.test(secret) && !/^otpauth:\/\//i.test(secret)) return null;
    }
    return { email, password, secret };
  }

  async function start() {
    if (running) { notice('正在执行中', 'error'); return; }
    const rawText = String(($('loginEmails') || {}).value || '');
    // 兼容两种格式：整行账号（邮箱----密码----密钥）→ accounts；纯邮箱 → emails（走仓库）
    const lines = rawText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const accounts = [];
    const emails = [];
    for (const line of lines) {
      const parsed = parseLine(line);
      if (parsed) accounts.push(parsed);
      else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(line)) emails.push(line);
      else { say('有格式不对的行：' + line.slice(0, 40), true); return; }
    }
    if (!accounts.length && !emails.length) {
      // 从账号仓库勾选的账号（读取本地 vault 快照）
      try {
        const v = await request('/api/vault');
        const picked = (v && (v.selected || v.accounts || [])) || [];
        emails = picked.filter((a) => a && a.email && (a.selected || a.checked)).map((a) => a.email);
        if (!emails.length && v && v.accounts) emails = v.accounts.slice(0, 1).map((a) => a.email);
      } catch {}
    }
    if (!accounts.length && !emails.length) { say('请先粘贴账号或填写邮箱', true); notice('请先选择账号', 'error'); return; }
    if (currentMode === 'login') {
      if (accounts.length > 1) accounts.length = 1;
      if (emails.length > 1) emails.length = 1;
    }
    const total = accounts.length + emails.length;
    const smsLink = String(($('loginSmsLink') || {}).value || '').trim();
    running = true;
    const box = $('loginLog');
    if (box) box.textContent = '';
    updateProgress({ running: true, done: 0, total });
    try {
      const dumbTest = !!($('loginDumbTest') || {}).checked;
      const r = await request('/api/login-import', { emails, accounts, smsLink, dumbTest });
      say('已提交 ' + (r.total || total) + ' 个账号的登录回传任务', false);
      pollEvents();
    } catch (e) {
      running = false;
      say('提交失败：' + e.message, true);
      notice('提交失败：' + e.message, 'error');
    }
  }

  /** 检查代理：探查当前梯子出口地区与稳定性，登录前先确认，避免登录后才发现网络问题。 */
  async function checkProxy() {
    const btn = $('loginCheckProxyBtn');
    const box = $('proxyCheckResult');
    if (btn) btn.disabled = true;
    if (box) { box.hidden = false; box.className = 'note'; box.textContent = '正在探查代理（多次采样，约 10~30 秒）…'; }
    try {
      const r = await request('/api/proxy/check');
      const s = r.summary || {};
      if (box) {
        box.className = 'note ' + (s.healthy ? 'success' : 'error');
        box.textContent = r.verdict || s.verdict || (s.healthy ? '代理正常' : '代理异常');
        const proxy = r.proxy ? '当前代理：' + r.proxy.replace(/\/\/.*@/, '//***@') : '未检测到代理环境变量';
        const detail = '采样 ' + r.samples + ' 次：地区正常 ' + (s.ok || 0) + '、地区被拒 ' + (s.blocked || 0) +
          '、超时/失败 ' + (s.failed || 0) + '、平均 ' + (s.avgMs || 0) + 'ms。' + proxy;
        box.title = detail;
        box.textContent += '（' + detail + '）';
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
    const btn = $('loginStartBtn');
    if (btn) btn.onclick = start;
    const cb = $('loginCheckProxyBtn');
    if (cb) cb.onclick = checkProxy;
    const pauseBtn = $('loginPauseBtn');
    if (pauseBtn) pauseBtn.onclick = async () => {
      try {
        const r = await request('/api/sub2api/export/pause', {});
        if (!r.ok) throw new Error(r.error || '暂停失败');
        say('已暂停：正在执行的账号跑完后停止'); notice('已暂停登录任务', 'info');
        try { updateProgress(((await request('/api/sub2api/status')).export) || {}); } catch {}
      } catch (e) { say('暂停失败：' + e.message, true); }
    };
    const resumeBtn = $('loginResumeBtn');
    if (resumeBtn) resumeBtn.onclick = async () => {
      const boxes = Array.from(document.querySelectorAll('.login-pending-box'));
      const picked = boxes.filter(b => b.checked).map(b => b.value);
      const sendAll = picked.length === 0 || picked.length === boxes.length;
      try {
        const r = await request('/api/sub2api/export/resume', sendAll ? {} : { emails: picked });
        if (!r.ok) throw new Error(r.error || '继续失败');
        say(sendAll ? '已继续：剩余账号' : ('已继续：' + picked.length + ' 个指定账号'));
        notice(sendAll ? '已继续登录任务' : ('已继续 ' + picked.length + ' 个账号'), 'success');
        try { updateProgress(((await request('/api/sub2api/status')).export) || {}); } catch {}
      } catch (e) { say('继续失败：' + e.message, true); }
    };
    const all = $('loginPendingAll');
    if (all) all.onclick = () => {
      const boxes = Array.from(document.querySelectorAll('.login-pending-box'));
      const allOn = boxes.length > 0 && boxes.every(b => b.checked);
      for (const b of boxes) b.checked = !allOn;
    };
  }

  window.LoginImportUI = { load, bind };
  document.addEventListener('DOMContentLoaded', bind);
  if (document.readyState !== 'loading') bind();
})();
