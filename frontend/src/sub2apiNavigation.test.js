import test from 'node:test';
import assert from 'node:assert/strict';

import {DEFAULT_SUB2API_SECTION, SUB2API_SECTIONS, normalizeSub2ApiSection} from './sub2apiNavigation.js';

test('defines the Sub2API secondary navigation sections in product order', () => {
  assert.deepEqual(SUB2API_SECTIONS.map(section => section.value), [
    'cards', 'automation', 'revive', 'accounts', 'config', 'login', 'login-batch', 'migration', 'vault', 'activity',
  ]);
  assert.equal(SUB2API_SECTIONS[0].label, 'JSON 推送');
  assert.equal(SUB2API_SECTIONS[1].label, '定时自动化与一键复活');
  assert.equal(SUB2API_SECTIONS[2].label, '一键复活');
  assert.equal(SUB2API_SECTIONS[3].label, '账号列表');
  assert.equal(SUB2API_SECTIONS[4].label, 'Sub2API 设置');
  assert.equal(SUB2API_SECTIONS[5].label, '单账号登录');
  assert.equal(SUB2API_SECTIONS[6].label, '批量登录');
  assert.equal(SUB2API_SECTIONS[7].label, '授权与转换工作台');
  assert.equal(SUB2API_SECTIONS[8].label, '账号仓库');
  assert.equal(SUB2API_SECTIONS[9].label, '运行日志');
  assert.equal(SUB2API_SECTIONS[7].adminOnly, true);
});

test('every section declares an icon token', () => {
  assert.ok(SUB2API_SECTIONS.every(section => typeof section.icon === 'string' && section.icon.length > 0));
});

test('normalizes unknown Sub2API sections to the card workflow', () => {
  assert.equal(DEFAULT_SUB2API_SECTION, 'cards');
  assert.equal(normalizeSub2ApiSection('accounts'), 'accounts');
  assert.equal(normalizeSub2ApiSection('login-batch'), 'login-batch');
  assert.equal(normalizeSub2ApiSection('activity'), 'activity');
  assert.equal(normalizeSub2ApiSection('unknown'), 'cards');
  assert.equal(normalizeSub2ApiSection(''), 'cards');
});
