'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { check, download, items } = require('./migrationChecks');

// Existing exports use the sub2api- prefix. Never turn a path into a basename
// on behalf of a caller: in particular a delete must target exactly that name.
function allowed(name) {
  return typeof name === 'string' && /^sub2api-[a-z0-9_.-]{1,160}\.json$/i.test(name) &&
    !name.includes('..') && path.win32.basename(name) === name;
}

const same = (a, b) => a.dev === b.dev && a.ino === b.ino && b.isFile() && b.nlink === 1;

function migrationFiles(dataDir) {
  const root = path.resolve(dataDir);
  const dir = path.join(root, 'exports');

  function directory(create = false) {
    for (const target of [root, dir]) {
      let stat = fs.lstatSync(target, { throwIfNoEntry: false });
      if (!stat && !create) return false;
      if (!stat) {
        fs.mkdirSync(target, { mode: 0o700 });
        stat = fs.lstatSync(target);
      }
      check(stat.isDirectory() && !stat.isSymbolicLink() &&
        path.relative(target, fs.realpathSync.native(target)) === '', 403, '导出目录不可用');
    }
    return true;
  }

  function inspect(name) {
    check(allowed(name));
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat || !stat.isFile() || stat.nlink !== 1 || stat.isSymbolicLink() ||
        path.relative(file, fs.realpathSync.native(file)) !== '') return null;
    return { file, stat };
  }

  function get(name) {
    check(allowed(name));
    const found = directory() && inspect(name);
    check(found, 404, '导出文件不可用');
    return found;
  }

  function list() {
    if (!directory()) return [];
    const files = [];
    for (const name of fs.readdirSync(dir).filter(allowed)) {
      const found = inspect(name);
      if (found) files.push({ name, size: found.stat.size, modifiedAt: found.stat.mtime.toISOString() });
    }
    return files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  function read(name) {
    const { file, stat } = get(name);
    check(stat.size <= 4 * 1024 * 1024, 413, '文件过大');
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const opened = fs.fstatSync(fd);
      check(same(stat, opened) && opened.size === stat.size && same(stat, get(name).stat), 409, '文件已变化');
      const buf = Buffer.alloc(stat.size);
      check(fs.readSync(fd, buf, 0, buf.length, 0) === buf.length, 409, '文件读取不完整');
      return download(name, buf.toString('utf8'));
    } finally { fs.closeSync(fd); }
  }

  function remove(names) {
    check(new Set(items(names).map(n => { check(allowed(n)); return n.toLowerCase(); })).size === names.length);
    const before = names.map(get); // Validate the whole batch before the first unlink.
    const deleted = [], failed = [];
    names.forEach((name, index) => {
      try {
        const { file, stat } = get(name);
        check(same(before[index].stat, stat));
        fs.unlinkSync(file);
        deleted.push(name);
      } catch { failed.push(name); }
    });
    return { ok: true, deleted, failed };
  }

  function write(name, doc) {
    check(allowed(name));
    directory(true);
    const content = JSON.stringify(doc, null, 2);
    // Never truncate an existing export (or follow a pre-positioned link).
    const save = n => fs.writeFileSync(path.join(dir, n), content, { flag: 'wx', mode: 0o600 });
    try { save(name); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      name = name.replace(/\.json$/i, `-${randomUUID()}.json`);
      check(allowed(name));
      save(name);
    }
    return name;
  }

  return { list, read, remove, write };
}

module.exports = { migrationFiles };
