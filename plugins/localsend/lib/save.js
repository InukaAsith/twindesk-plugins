// TwinDesk plugins. GPL-3.0, see LICENSE.
// Puts what arrives in its folder: written to a part file first, then given a free name in one step, never over a file
// and never through a link. A folder that's sent gets a new folder of its own, so nothing lands in one that was there.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { safePath } = require('./proto.js');

const PART = /^\.localsend-[0-9a-f]{16}\.part$/;
const SPARE = 256 * 1024 * 1024; // stays free on the drive

async function free(dir) { try { const s = await fsp.statfs(dir); return Number(s.bavail) * Number(s.bsize); } catch (_) { return Infinity; } }

const numbered = (name, i) => { if (i < 2) return name; const ext = path.extname(name); return `${name.slice(0, name.length - ext.length)} ${i}${ext}`; };
// The first free name for which make(path) doesn't say EEXIST.
async function firstFree(dir, name, make) {
  for (let i = 1; i < 10000; i++) {
    const p = path.join(dir, numbered(name, i));
    try { await make(p); return p; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('no free name');
}

class Saver {
  constructor(dir) { this.dir = dir; this.tops = new Map(); }

  // The folder a file goes in, made if it's part of a sent folder.
  async _folder(parts) {
    if (!parts.length) return this.dir;
    const key = parts[0].toLowerCase();
    if (!this.tops.has(key)) this.tops.set(key, firstFree(this.dir, parts[0], (p) => fsp.mkdir(p)));
    const p = path.join(await this.tops.get(key), ...parts.slice(1));
    await fsp.mkdir(p, { recursive: true });
    return p;
  }

  // src → a file named as f.name says. onBytes(n) as it comes. → its path; throws {code: 'SIZE' | 'HASH' | the system's}, and leaves nothing.
  async save(src, f, onBytes, signal) {
    const tmp = path.join(this.dir, `.localsend-${crypto.randomBytes(8).toString('hex')}.part`);
    const hash = f.sha256 ? crypto.createHash('sha256') : null;
    let got = 0;
    const bad = (code) => Object.assign(new Error(code), { code });
    const count = new Transform({
      transform(c, _e, cb) {
        got += c.length;
        if (got > f.size) return cb(bad('SIZE'));
        if (hash) hash.update(c);
        onBytes(c.length);
        return cb(null, c);
      },
    });
    try {
      await pipeline(src, count, fs.createWriteStream(tmp, { flags: 'wx' }), { signal });
      if (got !== f.size) throw bad('SIZE');
      if (hash && hash.digest('hex') !== f.sha256) throw bad('HASH');
      if (f.modified) await fsp.utimes(tmp, new Date(), new Date(f.modified)).catch(() => {});
      const parts = safePath(f.name);
      const dir = await this._folder(parts.slice(0, -1));
      if (signal && signal.aborted) throw bad('ABORT');
      // The name is taken with an empty file of ours, which the finished one then replaces.
      return await firstFree(dir, parts[parts.length - 1], async (p) => {
        await (await fsp.open(p, 'wx')).close();
        try { await fsp.rename(tmp, p); } catch (e) { await fsp.rm(p, { force: true }).catch(() => {}); throw e.code === 'EEXIST' ? bad('RENAME') : e; }
      });
    } catch (e) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  }
}

// Part files a crash left behind, a day old: once, when receiving is switched on.
async function sweep(dir, olderMs = 86400000) {
  let names = [];
  try { names = await fsp.readdir(dir); } catch (_) { return; }
  for (const n of names.filter((x) => PART.test(x))) {
    const p = path.join(dir, n);
    try { const st = await fsp.lstat(p); if (st.isFile() && Date.now() - st.mtimeMs > olderMs) await fsp.rm(p); } catch (_) { /* gone */ }
  }
}

module.exports = { Saver, free, sweep, SPARE };
