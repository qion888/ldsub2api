import {MigrationInputError, parseMigrationAccounts, vaultEmails} from './gptMigrationModel.js';

const ROOT = '/sub2api/login/migration/';
const SECRET = /^[A-Z2-7]{16,256}$/;
const EMAIL = /^[a-z0-9_+.%~-]+@[a-z0-9.-]+\.[a-z0-9-]+$/i;

function normalizeSecret(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

// 2026-12-23 · 同名邮箱默认更新仓库凭证（upsert），未在行内填写的字段不覆盖已有值。
// 批内重复邮箱保留最后一条的密码/2FA，兼容引擎侧单请求不允许重复邮箱的约束。
function validateAccounts(accounts) {
  if (!Array.isArray(accounts) || !accounts.length) throw new MigrationInputError('请先选择或填写账号。');
  if (accounts.length > 100) throw new MigrationInputError('每次最多提交 100 个账号。');
  const deduped = new Map();
  accounts.forEach((item, index) => {
    const email = String(item?.email || '').trim();
    if (email.length > 254 || email.includes('..') || !EMAIL.test(email)) {
      throw new MigrationInputError(`第 ${index + 1} 行邮箱格式不正确。`);
    }
    const account = {email};
    if (item?.password) account.password = String(item.password).trim();
    if (item?.twofaSecret) {
      const secret = normalizeSecret(item.twofaSecret);
      if (!SECRET.test(secret)) {
        throw new MigrationInputError(`第 ${index + 1} 行 2FA 密钥格式不正确，请填写 Base32 密钥（A-Z、2-7，至少 16 位），或留空。`);
      }
      account.twofaSecret = secret;
    }
    deduped.set(email.toLowerCase(), account);
  });
  return [...deduped.values()];
}

// 2026-12-23 · 支持 邮箱 / 邮箱----密码 / 邮箱----密码----2FA密钥；
// 保留原始行号用于错误提示，密码和密钥只用于核对标记，不回显明文。
export function registrationDraft(text, single) {
  const accounts = parseMigrationAccounts(text, {single});
  for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue;
    const parts = line.split('----');
    if (parts[2]?.trim() && !SECRET.test(normalizeSecret(parts[2]))) {
      throw new MigrationInputError(`第 ${index + 1} 行 2FA 密钥格式不正确，请填写 Base32 密钥（A-Z、2-7，至少 16 位），或留空。`);
    }
  }
  return validateAccounts(accounts);
}

export function registrationMode(request, signal) {
  return request(ROOT + 'capabilities', {cache:'no-store', signal}).then(caps => {
    if (caps?.ok !== true || typeof caps.busy !== 'boolean') throw new MigrationInputError('无法确认仓库状态，请重试。');
    if (caps.preview === true) return 'preview';
    if (caps.features?.vaultAdd !== true) throw new MigrationInputError('当前引擎未开放账号入库。');
    // 新增账号只写已提供的字段，不覆盖已有凭证，与登录任务互不干扰，不受 caps.busy 阻塞。
    return 'write';
  });
}

// The existing endpoint is an upsert. Check for duplicates again immediately
// before sending and never populate unrelated fields, even with empty strings.
export async function registerAddresses(request, accounts, signal) {
  signal.throwIfAborted();
  if (await registrationMode(request, signal) !== 'write') throw new MigrationInputError('只读预览不会写入账号。');
  signal.throwIfAborted();
  const latest = await request('/sub2api/login/vault', {cache:'no-store', signal});
  if (latest?.preview || (latest?.ok !== undefined && latest.ok !== true)) {
    throw new MigrationInputError('无法核对仓库，请刷新后再试。');
  }
  vaultEmails(latest);
  const checked = validateAccounts(accounts);
  const same = checked.length === accounts.length && checked.every((item, index) =>
    item.email === accounts[index]?.email &&
    (item.password || '') === (accounts[index]?.password || '') &&
    (item.twofaSecret || '') === (accounts[index]?.twofaSecret || ''));
  if (!same) throw new MigrationInputError('核对清单已变化，请重新填写。');
  signal.throwIfAborted();
  const result = await request(ROOT + 'vault/add', {method:'POST', signal, cache:'no-store',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({accounts: checked})});
  if (result?.ok !== true || result.added !== checked.length) {
    throw new MigrationInputError('未确认完整写入，请关闭弹窗并刷新仓库核对。');
  }
  return checked.length;
}
