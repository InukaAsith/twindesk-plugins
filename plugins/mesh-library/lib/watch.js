// Media Library. GPL-3.0, see LICENSE.
// Notices what is added, changed or taken away in the library's folders, and says which folders to read again, a little
// later: files come in crowds when a disk is being filled. One quiet watcher per folder; nothing is polled but a folder that
// isn't there, for its disk to come back.
//   new Watch({found(folder, changes), back(folder), skip(folder, rel), log, quiet, most})
//     found: changes is null (look at all of it), or {dirs: those whose own files to look at, trees: those to look through}
//   set(folders)   watches these, {id, path, off}, and lets go of the others
'use strict';

const fs = require('fs');
const path = require('path');

const QUIET_MS = 4000, MOST_MS = 20000; // after the last change, and at most after the first
const BACK_MS = 20000;
const MANY = 400; // more than these at once: look at all of it

class Watch {
  constructor(o) {
    Object.assign(this, { quiet: QUIET_MS, most: MOST_MS, every: BACK_MS, ...o });
    this.on = new Map(); // folder id → {f, w, dirs, trees, all, first, timer}
    this.timer = setInterval(() => this._back(), this.every);
    if (this.timer.unref) this.timer.unref();
  }
  set(folders) {
    const now = new Map(folders.map((f) => [f.id, f]));
    for (const [id, x] of this.on) if (!now.has(id)) { this._let(x); this.on.delete(id); }
    for (const f of folders) {
      let x = this.on.get(f.id);
      if (!x) this.on.set(f.id, x = { f, w: null, dirs: new Set(), trees: new Set(), all: false, first: 0, timer: null });
      x.f = f;
      if (f.off) this._let(x); // the watcher would stay with what was there
      else if (!x.w) this._start(x);
    }
  }
  ok(id) { const x = this.on.get(id); return !!x && !!x.w; }
  stop() { clearInterval(this.timer); for (const x of this.on.values()) this._let(x); this.on.clear(); this.stopped = true; }
  _let(x) { clearTimeout(x.timer); x.timer = null; if (x.w) { const w = x.w; x.w = null; try { w.close(); } catch (_) { /* gone already */ } } }

  _start(x) {
    try {
      const w = x.w = fs.watch(x.f.path, { recursive: true, persistent: false }, (how, name) => { if (x.w === w) this._heard(x, how, name); });
      w.on('error', (e) => { // its disk went, or more changed than the system keeps
        if (x.w !== w) return;
        this._let(x); this.log(`Watching ${path.basename(x.f.path) || x.f.path} stopped: ${e.code || e.message}`);
        x.lost = true; x.all = true; this._soon(x);
      });
    } catch (e) { x.w = null; if (!x.said) { x.said = true; this.log(`${path.basename(x.f.path) || x.f.path} can’t be watched (${e.code || e.message}): it’s looked at every half hour.`); } }
  }
  _heard(x, how, name) {
    if (name === null || name === undefined) x.all = true; // the system lost count
    else {
      const rel = String(name).split(/[\\/]+/).filter(Boolean).join('/');
      if (this.skip(x.f, rel)) return;
      const cut = rel.lastIndexOf('/');
      x.dirs.add(cut < 0 ? '' : rel.slice(0, cut));
      if (how === 'rename' && rel) x.trees.add(rel); // there, or not, or by another name: a folder is looked through
      if (x.dirs.size + x.trees.size > MANY * 10) { x.all = true; x.dirs.clear(); x.trees.clear(); }
    }
    this._soon(x);
  }
  // One that wasn't finished: looked at again.
  again(id, dirs) { const x = this.on.get(id); if (!x) return; for (const d of dirs) x.dirs.add(d); this._soon(x); }
  _soon(x) {
    if (this.stopped) return;
    const now = Date.now();
    x.first ||= now;
    clearTimeout(x.timer);
    x.timer = setTimeout(() => {
      x.timer = null; x.first = 0;
      const all = x.all || x.dirs.size > MANY, c = all ? null : { dirs: [...x.dirs], trees: [...x.trees] };
      x.all = false; x.dirs.clear(); x.trees.clear();
      this.found(x.f, c);
    }, Math.max(0, Math.min(this.quiet, x.first + this.most - now)));
    if (x.timer.unref) x.timer.unref();
  }
  async _back() {
    for (const x of [...this.on.values()]) {
      if (x.w || x.said || (!x.f.off && !x.lost)) continue;
      const there = await fs.promises.readdir(x.f.path).then((l) => l.length > 0, () => false);
      if (!there || x.w || this.stopped) continue;
      x.lost = false; this._start(x); this.back(x.f);
    }
  }
}

module.exports = { Watch };
