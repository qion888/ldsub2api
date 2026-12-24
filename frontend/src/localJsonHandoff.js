import {isJsonName, MigrationInputError} from './gptMigrationModel.js';

export const MAX_LOCAL_JSON_FILES = 50;
const MB = 1024 * 1024;

function addSize(total, size) {
  if (size > 8 * MB) throw new MigrationInputError('单个 JSON 文件不能超过 8 MB。');
  if (total + size > 24 * MB) throw new MigrationInputError('JSON 文件总大小不能超过 24 MB，请分批选择。');
  return total + size;
}

// Snapshot the full selection, not the current page. Listed sizes can be missing or stale.
function selectedNames(selection) {
  if (!Array.isArray(selection) || !selection.length || selection.length > MAX_LOCAL_JSON_FILES) {
    throw new MigrationInputError(`请选择 1 至 ${MAX_LOCAL_JSON_FILES} 个 JSON 文件。`);
  }
  const names = new Set();
  let total = 0;
  for (const file of selection) {
    if (!isJsonName(file?.name) || names.has(file.name)) {
      throw new MigrationInputError('所选文件无效，请刷新列表后重新选择。');
    }
    names.add(file.name);
    total = addSize(total, file.size ?? 0);
  }
  return names;
}

export async function handoffLocalJsonFiles({selection, request, signal, onPrepareJsonFiles}) {
  signal.throwIfAborted();
  if (typeof onPrepareJsonFiles !== 'function') throw new MigrationInputError('JSON 推送暂不可用。');
  const files = [];
  let total = 0;
  for (const name of selectedNames(selection)) {
    let result;
    try {
      result = await request('/sub2api/login/migration/files/download', {
        method: 'POST', signal, cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name}),
      });
    } catch {
      signal.throwIfAborted();
      throw new MigrationInputError('读取本机文件失败，请刷新列表后重试。');
    }
    signal.throwIfAborted();
    if (result?.ok !== true || result.name !== name || result.mime !== 'application/json' ||
        typeof result.content !== 'string' || !result.content.trim()) {
      throw new MigrationInputError('本机文件响应无效，请刷新列表后重试。');
    }
    const file = new File([result.content], name, {type: result.mime});
    total = addSize(total, file.size);
    files.push(file);
  }

  // The parent owns parsing, navigation and feedback on false. Never surface raw parser errors.
  let prepared;
  try {
    prepared = await onPrepareJsonFiles(files, {signal});
  } catch {
    signal.throwIfAborted();
    throw new MigrationInputError('无法准备 JSON 推送，请重试。');
  }
  signal.throwIfAborted();
  return prepared === true;
}
