// 2026-12-23 · 版本更新/回退后的受控重启：提交 /api/version/restart 后等待
// start.ps1 守护循环重新拉起服务，健康检查恢复即刷新页面。
// 接入点：SettingsView.jsx（版本信息页）、VersionMenu.jsx（侧栏版本菜单）。

export async function requestServiceRestart(request, notify) {
  await request('/version/restart', {method: 'POST'});
  notify?.('服务正在重启，稍后自动刷新页面');
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    try {
      const response = await fetch('/api/health', {cache: 'no-store'});
      if (response.ok && (await response.json())?.ok) {
        globalThis.location?.reload();
        return;
      }
    } catch {
      // 重启期间连接会短暂失败，继续等待。
    }
  }
  throw new Error('等待服务重启超时，请手动刷新页面');
}
