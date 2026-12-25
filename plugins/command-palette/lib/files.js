// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// Finds files and folders of this person by name. Only names are read, never what is in a file, and only once something
// is searched: the home folder is gone through then, what is near its top first, a little at a time. The names are kept
// while the palette is open and dropped when it closes; nothing is written down, and nothing watches the disk.
//   new Files({home}).find(text) → Promise<[{path, name, dir, folder}]>   what is there by now, at the latest after WAIT_MS
//   .recent('screenshots' | 'downloads', text) → the newest there first, each with when (ms)
//   .settled → Promise: the whole folder was gone through   .stop()
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { fold } = require('../ui/search.js');

const MAX_NAMES = 20000;
const MAX_DEPTH = 7;
const MAX_MS = 5000;
const WAIT_MS = 350;
const SHOW = 12;
const RECENT = 3000; // looked at in one folder
const SHOT = /^(screen ?shot|screen_?shot|screen recording|bildschirmfoto|captura|schermata|capture)/i;
const PAUSE_EVERY = 25; // folders, then the app gets its turn
// Other apps' own folders: many files, none of them the person's.
const SKIP = new Set(['appdata', 'library', 'node_modules', 'application data', 'local settings', '__pycache__', 'venv', 'vendor', 'snap']);

class Files {
  constructor({ home = os.homedir() } = {}) {
    this.home = home;
    this.names = []; // [folded name, name, its folder, a folder itself]
    this.settled = null;
    this.stopped = false;
  }

  stop() { this.stopped = true; this.names = []; }

  async _walk() {
    const until = Date.now() + MAX_MS;
    let level = [this.home];
    let n = 0;
    for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
      const below = [];
      for (const dir of level) {
        let list;
        try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { continue; } // not ours to read
        if (this.stopped || Date.now() > until) return;
        for (const d of list) {
          const folder = d.isDirectory(); // a link isn't followed
          if (/^[.~$]/.test(d.name) || (!folder && !d.isFile()) || (folder && SKIP.has(d.name.toLowerCase())) || /^(desktop\.ini|thumbs\.db|ntuser\..*)$/i.test(d.name)) continue;
          if (this.names.length >= MAX_NAMES) return;
          this.names.push([` ${fold(d.name)}`, d.name, dir, folder]);
          if (folder && !/\.(app|photoslibrary|bundle)$/i.test(d.name)) below.push(path.join(dir, d.name));
        }
        if (++n % PAUSE_EVERY === 0) await new Promise((r) => { setImmediate(r); });
      }
      level = below;
    }
  }

  // Where this system puts them. OneDrive takes over Pictures and Desktop on many PCs.
  _places(what) {
    const { home } = this;
    if (what === 'downloads') return [{ dir: path.join(home, 'Downloads') }];
    const roots = [home, process.env.OneDrive && process.env.OneDrive.startsWith(home) ? process.env.OneDrive : path.join(home, 'OneDrive')];
    return [...roots.map((r) => ({ dir: path.join(r, 'Pictures', 'Screenshots') })), ...roots.flatMap((r) => ['Desktop', 'Pictures'].map((d) => ({ dir: path.join(r, d), only: SHOT })))];
  }

  async recent(what, text = '') {
    const toks = fold(text).split(' ').filter(Boolean).slice(0, 8);
    const out = [];
    for (const { dir, only } of this._places(what)) {
      let list;
      try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { continue; } // not on this computer
      const names = list.filter((d) => (d.isFile() || (d.isDirectory() && !only)) && !/^[.~$]|^desktop\.ini$|\.(crdownload|part|download|tmp)$/i.test(d.name) && (!only || only.test(d.name))
        && toks.every((t) => ` ${fold(d.name)}`.includes(t))).slice(0, RECENT);
      for (let i = 0; i < names.length && !this.stopped; i += 100) {
        await Promise.all(names.slice(i, i + 100).map(async (d) => {
          try { out.push({ path: path.join(dir, d.name), name: d.name, dir, folder: d.isDirectory(), when: (await fs.promises.stat(path.join(dir, d.name))).mtimeMs }); } catch (_) { /* gone meanwhile */ }
        }));
      }
    }
    return this.stopped ? [] : out.sort((a, b) => b.when - a.when).slice(0, SHOW);
  }

  async find(text) {
    const toks = fold(text).split(' ').filter(Boolean).slice(0, 8);
    if (!toks.length || this.stopped) return [];
    if (!this.settled) this.settled = this._walk();
    let timer;
    await Promise.race([this.settled, new Promise((r) => { timer = setTimeout(r, WAIT_MS); })]);
    clearTimeout(timer);
    const whole = ` ${toks.join(' ')}`;
    const hits = [];
    this.names.forEach((x, i) => {
      let s = 0;
      for (const t of toks) { if (x[0].includes(` ${t}`)) s += 2; else if (x[0].includes(t)) s += 1; else return; }
      hits.push({ x, i, s: s / toks.length + (x[0].startsWith(whole) ? 2 : 0) - Math.min(1, x[1].length / 80) });
    });
    return hits.sort((a, b) => b.s - a.s || a.i - b.i).slice(0, SHOW).map(({ x }) => ({ path: path.join(x[2], x[1]), name: x[1], dir: x[2], folder: x[3] }));
  }
}

module.exports = { Files, MAX_NAMES };
