// TwinDesk plugins. GPL-3.0, see LICENSE.
// The Mac's apps by bundle ID, which a look-alike name can't copy.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { blocked } = require('./safety.js');

const ROOTS = ['/Applications', '/Applications/Utilities', '/System/Applications', path.join(os.homedir(), 'Applications')];

const plist = (file) => new Promise((resolve) => {
  execFile('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (e, out) => {
    try { resolve(e ? null : JSON.parse(out)); } catch { resolve(null); }
  });
});

async function listApps(roots = ROOTS, read = plist) {
  const found = new Map();
  for (const root of roots) {
    let names = [];
    try { names = fs.readdirSync(root).filter((n) => n.endsWith('.app')); } catch { continue; }
    await Promise.all(names.map(async (n) => {
      const info = await read(path.join(root, n, 'Contents', 'Info.plist'));
      const id = info && info.CFBundleIdentifier;
      if (typeof id === 'string' && id && !blocked(id) && !found.has(id.toLowerCase())) found.set(id.toLowerCase(), { id, name: n.slice(0, -4) });
    }));
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { listApps };
