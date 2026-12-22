// 2026-12-23 · Browser-local summaries only. Never persist account/file names, raw errors or JSON bodies.
export const JSON_IMPORT_HISTORY_KEY = 'ldxp-json-import-summary-v1';
const states = new Set(['running','success','partial','failed','unconfirmed']);
const count = (value, max = 5000) => Number.isInteger(value) && value >= 0 && value <= max ? value : null;
export function cleanJsonImportRecord(value, restoring = false) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value.id) ||
    !Number.isFinite(value.at) || value.at < 0 || value.at > 8640000000000000 || !states.has(value.status)) return null;
  return {id:value.id, at:value.at, source:value.source === 'engine' ? 'engine' : 'upload',
    files:count(value.files,50), accounts:count(value.accounts), expected:count(value.expected),
    matched:count(value.matched), accepted:count(value.accepted), failed:count(value.failed),
    status:restoring && value.status === 'running' ? 'unconfirmed' : value.status};
}
export function beginJsonImportRecord({id, at = Date.now(), source = 'upload', files, accounts}) {
  return cleanJsonImportRecord({id,at,source,files,accounts,status:'running'});
}
export function finishJsonImportRecord(record, result, failureStatus) {
  if (failureStatus !== undefined) return {...record,status:[400,401,403,404,413,422].includes(failureStatus) ? 'failed' : 'unconfirmed'};
  const verification = result?.import_verification;
  const upstream = result?.result;
  const expected = count(verification?.expected);
  const matched = count(verification?.matched);
  const accepted = count(verification?.accepted ?? upstream?.success ?? upstream?.account_created);
  const failed = count(verification?.failed ?? upstream?.failed ?? upstream?.account_failed);
  const countsComplete = [expected,matched,accepted,failed].every(value => value !== null);
  const consistent = countsComplete && expected > 0 && matched <= expected && matched <= accepted && accepted <= expected && failed <= expected && accepted + failed <= expected;
  const status = consistent && verification?.confirmed === true && matched === expected && accepted === expected && failed === 0 ? 'success' :
    consistent && matched > 0 && matched < expected ? 'partial' :
    consistent && matched === 0 && accepted === 0 && failed > 0 ? 'failed' : 'unconfirmed';
  return {...record,expected,matched,accepted,failed,status};
}
export function readJsonImportHistory(storage) {
  try {
    storage ??= window.localStorage;
    const parsed = JSON.parse(storage.getItem(JSON_IMPORT_HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.map(row => cleanJsonImportRecord(row,true)).filter(Boolean).slice(0,150) : [];
  } catch { return []; }
}
export function saveJsonImportHistory(rows, storage) {
  try {
    storage ??= window.localStorage;
    storage.setItem(JSON_IMPORT_HISTORY_KEY, JSON.stringify(rows.map(row => cleanJsonImportRecord(row)).filter(Boolean).slice(0,150)));
    return true;
  } catch { return false; }
}
