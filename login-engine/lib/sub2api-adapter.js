'use strict';

/**
 * 把本工具的账号对象 / 导出文档转换成 Sub2API 需要的载荷。
 * 不发送 HTTP，只做数据结构适配。
 */

const conv = require('./sub2api');

function asArray(accountsOrDoc) {
  if (Array.isArray(accountsOrDoc)) return accountsOrDoc;
  if (accountsOrDoc && Array.isArray(accountsOrDoc.accounts)) return accountsOrDoc.accounts;
  return [];
}

function accountEmail(account) {
  const c = (account && account.credentials) || {};
  return String(c.email || (account && account.name) || (account && account.email) || '');
}

function filterAccounts(accountsOrDoc, emails) {
  const all = asArray(accountsOrDoc);
  const wanted = (Array.isArray(emails) ? emails : String(emails || '').split(/[\s,;]+/))
    .map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  if (!wanted.length) return all;
  return all.filter((a) => wanted.includes(accountEmail(a).toLowerCase()));
}

function buildDataDocument(accountsOrDoc) {
  const accounts = asArray(accountsOrDoc);
  return conv.buildSub2apiDocument(accounts);
}

function buildCodexAccounts(accountsOrDoc) {
  return asArray(accountsOrDoc).filter((a) => {
    const c = (a && a.credentials) || {};
    return !!c.refresh_token && String(a.platform || 'openai') === 'openai';
  });
}

function summary(accountsOrDoc) {
  const accounts = asArray(accountsOrDoc);
  return {
    total: accounts.length,
    oauth: accounts.filter((a) => !!(a.credentials || {}).refresh_token).length,
    session: accounts.filter((a) => !(a.credentials || {}).refresh_token && !!(a.credentials || {}).access_token).length,
    emails: accounts.map(accountEmail).filter(Boolean),
  };
}

module.exports = { asArray, accountEmail, filterAccounts, buildDataDocument, buildCodexAccounts, summary };
