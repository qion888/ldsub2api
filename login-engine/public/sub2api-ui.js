'use strict';

/** Sub2API 连接与一键导入界面模块。独立于主页面脚本，避免继续膨胀 index.html。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

  function selectedGroupIds() {
    const checked = Array.from(document.querySelectorAll('[data-s2-group]:checked'))
      .map((el) => Number(el.value)).filter((n) => Number.isFinite(n) && n > 0);
    const typed = String(($('s2GroupIds') || {}).value || '')
      .split(/[\s,;]+/).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
    return Array.from(new Set(checked.concat(typed)));
  }

  function collectConfig() {
    const num = (id, d) => { const v = parseInt(($(id) || {}).value, 10); return Number.isFinite(v) ? v : d; };
    const cfg = {
      enabled: !!($('s2Enabled') || {}).checked,
      baseUrl: String(($('s2BaseUrl') || {}).value || '').trim(),
      authMode: ($('s2AuthMode') || {}).value || 'admin-key',
      apiKeyEnv: String(($('s2ApiKeyEnv') || {}).value || '').trim(),
      groupIds: selectedGroupIds(),
      importMode: ($('s2ImportMode') || {}).value || 'data',
      proxyMode: ($('s2ProxyMode') || {}).value || 'direct',
      proxyId: num('s2ProxyId', 0),
      concurrency: num('s2Concurrency', 10),
      priority: num('s2Priority', 1),
      autoImportAfter2fa: !!($('s2AutoImport') || {}).checked,
      keepLocalExport: !!($('s2KeepExport') || {}).checked,
      dedupeOnImport: ($('s2Dedupe') ? !!$('s2Dedupe').checked : true),
      timeoutMs: num('s2Timeout', 15000),
      verifyTls: true,
      skipDefaultGroupBind: false,
    };
    const key = String(($('s2ApiKey') || {}).value || '').trim();
    if (key) cfg.apiKeyStored = key;
    return cfg;
  }

  const DEFAULT_PRESETS = ['Ciallo', 'hi', 'Hello, who are you?', '用一句话介绍你自己'];
  let dumbPresets = DEFAULT_PRESETS.slice();

  function collectDumbTest() {
    return {
      prompt: String(($('dtPromptSetting') || {}).value || '').trim() || 'Ciallo',
      model: String(($('dtModelSetting') || {}).value || '').trim(),
      presets: dumbPresets.slice(),
    };
  }

  function renderPromptDrawer() {
    const list = $('promptList');
    if (!list) return;
    list.innerHTML = dumbPresets.map((p, i) => `<div class="dt-preset-item" data-prompt-idx="${i}">
      <input type="text" class="prompt-edit" value="${esc(p)}" spellcheck="false" aria-label="提示词 ${i + 1}">
      <div class="actions"><button class="small" data-prompt-pick="${i}">选用</button><button class="text danger small" data-prompt-del="${i}">删除</button></div>
    </div>`).join('') || '<div class="empty">还没有预设，下面添加一个。</div>';
  }

  function fillConfig(data) {
    const c = (data && data.sub2api) || {};
    if ($('s2Enabled')) $('s2Enabled').checked = !!c.enabled;
    if ($('s2BaseUrl')) $('s2BaseUrl').value = c.baseUrl || '';
    if ($('s2AuthMode')) $('s2AuthMode').value = c.authMode || 'admin-key';
    if ($('s2ApiKey')) { $('s2ApiKey').value = ''; $('s2ApiKey').placeholder = c.hasStoredKey ? ('已保存：' + (c.apiKeyMasked || '••••')) : '填写管理员密钥 admin-...'; }
    if ($('s2ApiKeyEnv')) $('s2ApiKeyEnv').value = c.apiKeyEnv || 'SUB2API_ADMIN_API_KEY';
    if ($('s2GroupIds')) $('s2GroupIds').value = (c.groupIds || []).join(',');
    if ($('s2ImportMode')) $('s2ImportMode').value = c.importMode || 'data';
    if ($('s2ProxyMode')) $('s2ProxyMode').value = c.proxyMode || 'direct';
    if ($('s2ProxyId')) $('s2ProxyId').value = c.proxyId || 0;
    if ($('s2Concurrency')) $('s2Concurrency').value = c.concurrency || 10;
    if ($('s2Priority')) $('s2Priority').value = c.priority || 1;
    if ($('s2AutoImport')) $('s2AutoImport').checked = !!c.autoImportAfter2fa;
    if ($('s2KeepExport')) $('s2KeepExport').checked = c.keepLocalExport !== false;
    if ($('s2Dedupe')) $('s2Dedupe').checked = c.dedupeOnImport !== false;
    if ($('s2Timeout')) $('s2Timeout').value = c.timeoutMs || 15000;
    // 降智测试配置
    const dt = (data && data.dumbTest) || {};
    const dtPrompt = String(dt.prompt || 'Ciallo');
    if ($('dtPromptSetting')) $('dtPromptSetting').value = dtPrompt;
    if ($('dtModelSetting')) $('dtModelSetting').value = dt.model || '';
    dumbPresets = Array.isArray(dt.presets) && dt.presets.length ? dt.presets.slice() : DEFAULT_PRESETS.slice();
    renderPromptDrawer();
    updateConnectStatus(c);
    syncGroupSelect();
    loadGroups(null, true);
  }

  function updateConnectStatus(c) {
    const targets = [$('s2ConnectStatus'), $('s2SettingsStatus')].filter(Boolean);
    let label = '未启用', cls = 'tag warn';
    if (c.enabled && !c.baseUrl) { label = '未填写网站地址'; }
    else if (c.enabled) {
      label = (c.hasStoredKey || c.apiKeyEnv ? '已配置 · ' : '缺少密钥 · ') + c.baseUrl;
      cls = c.hasStoredKey || c.apiKeyEnv ? 'tag ok' : 'tag warn';
    }
    for (const el of targets) { el.textContent = label; el.className = cls; }
  }

  async function loadConfig() {
    try { fillConfig(await request('/api/settings')); say('s2SettingsMsg', '已读取本机配置'); }
    catch (e) { say('s2SettingsMsg', '读取失败：' + e.message, true); }
  }

  async function saveConfig() {
    say('s2SettingsMsg', '保存中…');
    try {
      const result = await request('/api/settings', { sub2api: collectConfig(), dumbTest: collectDumbTest() });
      // 保存后只更新连接状态，不重填表单，避免把用户刚填的内容改掉。
      updateConnectStatus(result.settings.sub2api);
      say('s2SettingsMsg', 'Sub2API 配置已保存');
      notice('Sub2API 配置已保存', 'success');
      await loadFiles();
    } catch (e) { say('s2SettingsMsg', '保存失败：' + e.message, true); notice('保存失败：' + e.message, 'error'); }
  }

  async function clearKey() {
    if (!await (typeof window.askConfirm === 'function'
      ? window.askConfirm('清除密钥', '清除本机已保存的 Sub2API 管理员密钥？其他连接配置会保留。', { danger: true })
      : Promise.resolve(typeof confirm === 'function' && confirm('清除本机已保存的 Sub2API 管理员密钥？')))) return;
    try {
      const cfg = collectConfig();
      cfg.apiKeyStored = '__CLEAR__';
      const result = await request('/api/settings', { sub2api: cfg });
      fillConfig(result.settings);
      if ($('s2ApiKey')) $('s2ApiKey').value = '';
      say('s2SettingsMsg', '已清除本机保存的密钥');
      notice('已清除本机保存的密钥', 'success');
    } catch (e) { say('s2SettingsMsg', '清除失败：' + e.message, true); }
  }

  async function testConfig() {
    say('s2SettingsMsg', '正在测试连接…');
    try {
      const result = await request('/api/sub2api/config/test', { config: collectConfig() });
      if (!result.ok) throw new Error(result.error || '连接失败');
      say('s2SettingsMsg', `连接成功：账号 ${result.accountsTotal || 0} 个，分组 ${result.groups || 0} 个 · ${result.baseUrl}`);
      await loadGroups(result.groupPreview);
      notice('Sub2API 连接成功', 'success');
    } catch (e) { say('s2SettingsMsg', '连接失败：' + e.message, true); notice('连接失败：' + e.message, 'error'); }
  }

  function syncGroupSelect() {
    const sel = $('s2GroupSelect');
    if (!sel) return;
    const ids = selectedGroupIds();
    for (const opt of sel.options) opt.selected = ids.includes(Number(opt.value));
  }

  async function loadGroups(preview, silent) {
    let groups = preview;
    if (!groups) {
      try {
        const r = await request('/api/sub2api/groups');
        if (!r.ok) throw new Error(r.error);
        groups = r.groups;
      } catch (e) {
        const sel = $('s2GroupSelect');
        if (sel) sel.innerHTML = '<option disabled>请先连接 Sub2API 后再获取分组</option>';
        if (!silent) say('s2SettingsMsg', '拉取分组失败：' + e.message, true);
        return;
      }
    }
    const sel = $('s2GroupSelect');
    if (!sel) return;
    sel.innerHTML = (groups || []).map((g) => `<option value="${Number(g.id)}">${esc(g.name)} #${Number(g.id)}${g.platform ? ' · ' + esc(g.platform) : ''}</option>`).join('') || '<option disabled>没有拉取到分组，或密钥没有 groups.read 权限</option>';
    syncGroupSelect();
  }

  async function loadFiles() {
    const sel = $('s2ImportFile');
    if (!sel) return;
    try {
      const data = await request('/api/sub2api/status');
      const files = data.files || [];
      const old = sel.value;
      sel.innerHTML = files.map((f) => `<option value="${esc(f.name)}">${esc(f.name)} · ${f.accounts || 0} 个账号</option>`).join('') || '<option value="">暂无导出文件</option>';
      if (old && files.some((f) => f.name === old)) sel.value = old;
    } catch {}
  }

  function renderJobs(jobs) {
    const box = $('s2ImportJobs');
    if (!box) return;
    box.innerHTML = (jobs || []).map((j) => {
      const cls = j.status === 'succeeded' ? 'ok' : j.status === 'failed' ? 'bad' : 'warn';
      const label = j.status === 'succeeded' ? '成功' : j.status === 'failed' ? '失败' : '进行中';
      const when = typeof window.fmtLocal === 'function' ? window.fmtLocal(j.createdAt) : String(j.createdAt || '').slice(0, 19).replace('T', ' ');
      return `<div class="item"><span class="tag ${cls}">${label}</span> ${esc(j.email)} <span class="note">${esc(j.mode)} · ${esc(when)}</span>${j.remoteAccountId ? ' <span class="note">远端 #' + esc(j.remoteAccountId) + '</span>' : ''}${j.error ? '<br><span class="note error">' + esc(j.error) + '</span>' : ''}</div>`;
    }).join('') || '<div class="empty">暂无导入记录</div>';
  }

  async function loadJobs() {
    try { const r = await request('/api/sub2api/import/jobs'); if (r.ok) renderJobs(r.jobs); } catch {}
  }

  async function importFile() {
    const file = ($('s2ImportFile') || {}).value || '';
    if (!file) { say('s2ImportMsg', '请先选择一个本机导出文件', true); return; }
    const mode = ($('s2ImportMode2') || {}).value || 'data';
    say('s2ImportMsg', '正在导入…');
    try {
      const r = await request('/api/sub2api/import', { file, importMode: mode });
      if (!r.ok) throw new Error(r.error);
      say('s2ImportMsg', `导入完成：成功 ${r.succeeded}，失败 ${r.failed}`);
      await loadJobs();
      notice('导入完成：成功 ' + r.succeeded + '，失败 ' + r.failed, r.failed ? 'error' : 'success');
    } catch (e) { say('s2ImportMsg', '导入失败：' + e.message, true); notice('导入失败：' + e.message, 'error'); }
  }

  function selectedEmails() {
    return Array.from(document.querySelectorAll('input.sub2Pick:checked'))
      .map((el) => {
        const row = el.closest('tr');
        const cell = row && row.querySelector('td.email');
        return cell ? cell.textContent.trim() : '';
      }).filter(Boolean);
  }

  async function oneClick() {
    const emails = selectedEmails();
    if (!emails.length) { notice('请先在账号仓库勾选账号', 'error'); return; }
    const mode = document.querySelector('input[name="sub2Mode"]:checked')?.value || 'oauth';
    const smsLink = ($('exportSmsLink') || {}).value || '';
    const importMode = ($('s2ImportMode2') || {}).value || 'data';
    if (!await (typeof window.askConfirm === 'function'
      ? window.askConfirm('导出并一键导入', [
          '确认对 ' + emails.length + ' 个账号执行「导出并一键导入 Sub2API」？',
          '方式：' + (mode === 'oauth' ? 'Codex OAuth' : 'Web session') + '；导入方式：' + (importMode === 'data' ? '通用数据导入' : 'Codex 会话导入') + '。',
        ], { okText: '开始导入' })
      : Promise.resolve(typeof confirm === 'function' && confirm('确认导出并一键导入 Sub2API？')))) return;
    try {
      const r = await request('/api/sub2api/export', { emails, mode, split: 'one', smsLink, importToSub2: true, importMode });
      if (!r.ok) throw new Error(r.error);
      notice('导出并导入已开始 · ' + r.total + ' 个账号', 'success');
    } catch (e) { notice(e.message, 'error'); }
  }

  function wire() {
    if ($('s2SaveBtn')) $('s2SaveBtn').onclick = saveConfig;
    if ($('s2ReloadBtn')) $('s2ReloadBtn').onclick = loadConfig;
    if ($('s2ClearKeyBtn')) $('s2ClearKeyBtn').onclick = clearKey;
    if ($('s2TestBtn')) $('s2TestBtn').onclick = testConfig;
    // 提示词预设抽屉
    if ($('promptManageBtn')) $('promptManageBtn').onclick = () => { renderPromptDrawer(); $('promptDrawer').showModal(); };
    if ($('promptDrawerClose')) $('promptDrawerClose').onclick = () => $('promptDrawer').close();
    if ($('promptDrawerDone')) $('promptDrawerDone').onclick = () => $('promptDrawer').close();
    if ($('promptAddBtn')) $('promptAddBtn').onclick = () => {
      const v = String(($('promptNewInput') || {}).value || '').trim();
      if (!v) return;
      if (!dumbPresets.includes(v)) dumbPresets.push(v);
      $('promptNewInput').value = '';
      renderPromptDrawer();
      say('s2SettingsMsg', '已添加预设，记得点「保存连接配置」');
    };
    if ($('promptList')) $('promptList').onclick = (e) => {
      const pick = e.target.closest('[data-prompt-pick]');
      if (pick) {
        const v = dumbPresets[Number(pick.dataset.promptPick)];
        if (v !== undefined) { if ($('dtPromptSetting')) $('dtPromptSetting').value = v; say('s2SettingsMsg', '已选用，记得保存'); }
        return;
      }
      const del = e.target.closest('[data-prompt-del]');
      if (del) { dumbPresets.splice(Number(del.dataset.promptDel), 1); renderPromptDrawer(); say('s2SettingsMsg', '已删除，记得保存'); }
    };
    if ($('promptList')) $('promptList').onchange = (e) => {
      if (!e.target.classList.contains('prompt-edit')) return;
      const item = e.target.closest('[data-prompt-idx]');
      if (item) dumbPresets[Number(item.dataset.promptIdx)] = e.target.value.trim();
    };
    if ($('s2ImportBtn')) $('s2ImportBtn').onclick = importFile;
    if ($('s2OneClickBtn')) $('s2OneClickBtn').onclick = oneClick;
    if ($('s2RefreshJobsBtn')) $('s2RefreshJobsBtn').onclick = loadJobs;
    if ($('s2GroupSelect')) $('s2GroupSelect').onchange = () => {
      const ids = Array.from($('s2GroupSelect').selectedOptions).map((o) => Number(o.value)).filter((n) => Number.isFinite(n) && n > 0);
      if ($('s2GroupIds')) $('s2GroupIds').value = ids.join(',');
      say('s2SettingsMsg', '有未保存的更改');
    };
    if ($('s2GroupIds')) $('s2GroupIds').oninput = () => { syncGroupSelect(); say('s2SettingsMsg', '有未保存的更改'); };
    if ($('s2ImportJobs')) $('s2ImportJobs').onclick = (e) => {
      const btn = e.target.closest('[data-s2-retry]');
      if (!btn) return;
      request('/api/sub2api/import/retry', { id: btn.dataset.s2Retry })
        .then((r) => { if (!r.ok) throw new Error(r.error); return loadJobs(); })
        .catch((err) => say('s2ImportMsg', '重试失败：' + err.message, true));
    };
  }

  async function openPromptDrawer() {
    try {
      const data = await request('/api/settings');
      const dt = (data && data.dumbTest) || {};
      dumbPresets = Array.isArray(dt.presets) && dt.presets.length ? dt.presets.slice() : DEFAULT_PRESETS.slice();
    } catch {}
    renderPromptDrawer();
    const dlg = $('promptDrawer');
    if (dlg && !dlg.open) dlg.showModal();
  }

  window.Sub2UI = { loadConfig, loadGroups, saveConfig, testConfig, loadJobs, openPromptDrawer };

  function init() {
    wire();
    loadConfig();
    loadFiles();
    loadJobs();
    setInterval(() => {
      if (document.hidden) return;
      const page = document.querySelector('[data-page="export"]');
      if (page && !page.hidden) { loadJobs(); loadFiles(); }
    }, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
