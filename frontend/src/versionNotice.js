// D14 · 2026-12-23. A preview is a visual state, never a version response.
export function readVersionDemo(search) {
  const value = new URLSearchParams(search).get('versionNotice');
  if (value === 'demo') return 'update';
  if (value === 'demo-restart') return 'restart';
  return '';
}

export function versionNotice({admin, info, demo}) {
  const simulated = Boolean(admin && (demo === 'update' || demo === 'restart'));
  const canRequest = Boolean(admin && !simulated);
  const needsRestart = Boolean(canRequest && info?.needs_restart);
  const updateAvailable = Boolean(canRequest && info?.update_available && !needsRestart);
  const updateReady = Boolean(updateAvailable && info?.update_ready);
  const kind = simulated ? demo : needsRestart ? 'restart' : updateAvailable ? 'update' : '';
  return {kind, simulated, canRequest, updateAvailable, updateReady};
}
