'use strict';

/** Sub2API 账号管理编排层：只暴露本工具需要的字段，避免误写敏感凭据。 */

const store = require('../lib/store');
const client = require('../lib/sub2api-client');

function config() { return store.loadSettings().sub2api; }

function assertConfig() {
  const cfg = config();
  if (!cfg.enabled) throw new Error('请先在「设置 → Sub2API 连接」里启用并保存配置');
  client.normalizeBaseUrl(cfg.baseUrl);
  client.resolveApiKey(cfg);
  return cfg;
}

function normalizePatch(input) {
  const src = input && typeof input === 'object' ? input : {};
  const patch = {};
  if (src.name !== undefined) patch.name = String(src.name).trim().slice(0, 200);
  if (src.concurrency !== undefined) patch.concurrency = Math.min(1000, Math.max(0, parseInt(src.concurrency, 10) || 0));
  if (src.priority !== undefined) patch.priority = Math.min(1000, Math.max(0, parseInt(src.priority, 10) || 0));
  if (src.rate_multiplier !== undefined) patch.rate_multiplier = Number(src.rate_multiplier) || undefined;
  if (src.status !== undefined && ['active', 'disabled', 'error'].includes(String(src.status))) patch.status = String(src.status);
  if (src.schedulable !== undefined) patch.schedulable = !!src.schedulable;
  if (src.proxy_id !== undefined) patch.proxy_id = Math.max(0, parseInt(src.proxy_id, 10) || 0);
  if (src.base_url !== undefined) patch.base_url = String(src.base_url).trim();
  if (src.compact_mode !== undefined) patch.compact_mode = !!src.compact_mode;
  if (src.group_ids !== undefined) {
    patch.group_ids = (Array.isArray(src.group_ids) ? src.group_ids : String(src.group_ids).split(/[\s,;]+/))
      .map(Number).filter((n) => Number.isFinite(n) && n > 0);
  }
  if (src.model_mapping !== undefined) {
    try {
      patch.model_mapping = typeof src.model_mapping === 'string' ? JSON.parse(src.model_mapping) : src.model_mapping;
    } catch { throw new Error('模型映射不是合法 JSON'); }
  }
  if (!Object.keys(patch).length) throw new Error('没有可更新的字段');
  return patch;
}

async function list(params) {
  const cfg = assertConfig();
  return client.listAccounts(cfg, params || {});
}

async function get(id) {
  const cfg = assertConfig();
  return client.getAccount(id, cfg);
}

async function update(id, patch) {
  const cfg = assertConfig();
  const safe = normalizePatch(patch);
  return client.updateAccount(id, safe, cfg);
}

async function action(id, actionName, body) {
  const cfg = assertConfig();
  return client.accountAction(id, actionName, cfg, body);
}

async function bulkUpdate(ids, patch) {
  const cfg = assertConfig();
  const safe = normalizePatch(patch);
  return client.bulkUpdate(ids, safe, cfg);
}

async function listProxies(params) {
  const cfg = assertConfig();
  return client.listProxies(cfg, params || {});
}

module.exports = { config, assertConfig, normalizePatch, list, get, update, action, bulkUpdate, listProxies };
