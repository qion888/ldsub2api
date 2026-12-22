// 2026-12-22 · Display-only task reporting. Counters never imply individual account results.
const count = value => Number.isSafeInteger(value) && value >= 0;
export function migrationTotals(task) {
  const total = count(task?.total) ? task.total : null;
  const completed = count(task?.completed) ? task.completed : null;
  const succeeded = count(task?.succeeded) ? task.succeeded : null;
  const failed = count(task?.failed) ? task.failed : null;
  const conflict = (total != null && completed != null && completed > total) ||
    (completed != null && succeeded != null && succeeded > completed) ||
    (completed != null && failed != null && failed > completed) ||
    (completed != null && succeeded != null && failed != null && succeeded + failed > completed);
  return {
    total, completed, succeeded, failed, conflict,
    remaining: !conflict && total != null && completed != null ? total - completed : null,
    percent: !conflict && total > 0 && completed != null ? Math.round(completed * 100 / total) : null,
    fileCount: count(task?.fileCount) ? task.fileCount : null,
  };
}

// Summary lines mentioning failure counts are progress, not individual failures.
export function migrationLogKind(text) {
  if (/^(?:✗|❌|错误[：:]|导出失败|任务超时|浏览器关闭未确认)|^任务结束[：:]\s*(?:failed|error|timeout|timed_out)\b/.test(text)) return 'error';
  if (/^(?:✓|✅|导出成功)|^任务结束[：:]\s*(?:done|finished|complete|completed|success|succeeded)\b/.test(text)) return 'success';
  if (/^(?:⚠|提醒[：:]|警告[：:]|已暂停|正在暂停|已请求取消)|^任务结束[：:]\s*(?:partial|cancelled|canceled|stopped|aborted)\b/.test(text)) return 'warning';
  return 'log';
}
export function migrationLogRows(task) {
  if (!task?.id || !Array.isArray(task.lines)) return [];
  const occurrence = new Map();
  return task.lines.filter(line => line.source === task.kind && Number.isFinite(line.time) && typeof line.msg === 'string' && line.msg.trim())
    .map(line => {
      const seed = `${line.time}:${line.source}:${line.msg}`;
      const n = occurrence.get(seed) ?? 0;
      occurrence.set(seed, n + 1);
      return {time: line.time, text: line.msg, kind: migrationLogKind(line.msg), key: `${task.id}:${seed}:${n}`};
    });
}
