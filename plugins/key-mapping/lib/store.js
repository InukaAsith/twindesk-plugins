// TwinDesk plugins. GPL-3.0, see LICENSE.
// The schemes on this computer: one readable file each in <plugin data>/schemes, so they can be copied, shared and put
// there by hand; and which one each app uses (chosen.json). A file that isn't a scheme is left alone and not listed.
'use strict';

const fs = require('fs');
const path = require('path');
const M = require('./model.js');

const MAX_SCHEMES = 300;
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'keys';
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/; // not a file's name on Windows

function put(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
// Up to MAX_FILE of a plain file, never more read.
function read(file) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('This isn’t a file');
  if (st.size > M.MAX_FILE) throw new Error('The file is too large for a key mapping');
  return fs.readFileSync(file, 'utf8');
}

class Store {
  constructor(dir, log = () => {}) {
    this.root = dir;
    this.dir = path.join(dir, 'schemes');
    this.log = log;
    this.all = new Map(); // id (the file's name) → scheme
    this.chosen = new Map(); // app ('' the phone's screen, the app in front unknown) → id, '' none
    this.load();
    try {
      const v = JSON.parse(read(path.join(dir, 'chosen.json')));
      for (const [app, id] of Object.entries(v)) if (M.APP.test(app) && typeof id === 'string' && (!id || ID.test(id))) this.chosen.set(app, id);
    } catch (_) { /* nothing chosen yet */ }
  }

  load() {
    this.all.clear();
    let names = [];
    try { names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json') && ID.test(n.slice(0, -5))).sort().slice(0, MAX_SCHEMES); } catch (_) { return; }
    for (const n of names) try { this.all.set(n.slice(0, -5), M.parse(read(path.join(this.dir, n)))); } catch (e) { this.log(`${n}: ${e.message}`); }
  }

  get(id) { return this.all.get(id) || null; }
  list() { return [...this.all].map(([id, s]) => ({ id, name: s.name, app: s.app })).sort((a, b) => a.name.localeCompare(b.name)); }
  // The scheme an app plays with: the one picked for it. None until one is.
  of(app) { const id = this.chosen.get(app); return id && this.all.has(id) ? id : ''; }

  save(id, scheme) {
    const s = M.scheme(scheme);
    fs.mkdirSync(this.dir, { recursive: true });
    put(path.join(this.dir, `${id}.json`), M.write(s));
    this.all.set(id, s);
    return s;
  }
  add(scheme) {
    if (this.all.size >= MAX_SCHEMES) throw new Error(`There are ${MAX_SCHEMES} already: delete one first`);
    let id = slug(scheme.name);
    if (RESERVED.test(id)) id += '-keys';
    for (let i = 2, base = id; this.all.has(id) || fs.existsSync(path.join(this.dir, `${id}.json`)); i++) id = `${base}-${i}`;
    this.save(id, scheme);
    return id;
  }
  // A name no other has: "Shooter", "Shooter 2"…
  name(want) {
    const names = new Set([...this.all.values()].map((s) => s.name));
    let n = want;
    for (let i = 2; names.has(n); i++) n = `${want.slice(0, 55)} ${i}`;
    return n;
  }
  remove(id) {
    if (!this.all.delete(id)) return;
    fs.rmSync(path.join(this.dir, `${id}.json`), { force: true });
    for (const [app, x] of this.chosen) if (x === id) this.chosen.delete(app);
    this._keep();
  }
  choose(app, id) {
    if (!M.APP.test(app) || (id && !this.all.has(id))) return;
    if (id) this.chosen.set(app, id); else this.chosen.delete(app);
    this._keep();
  }
  _keep() { fs.mkdirSync(this.root, { recursive: true }); put(path.join(this.root, 'chosen.json'), JSON.stringify(Object.fromEntries(this.chosen), null, 2) + '\n'); }

  import(file) {
    const s = M.parse(read(file));
    s.name = this.name(s.name);
    return this.add(s);
  }
  // Into a folder, beside what is there already → the file.
  export(id, folder) {
    const s = this.get(id);
    if (!s) throw new Error('That scheme is gone');
    for (let i = 1; i < 1000; i++) {
      const file = path.join(folder, `${slug(s.name)}${i > 1 ? `-${i}` : ''}.keymap.json`);
      try { fs.writeFileSync(file, M.write(s), { flag: 'wx' }); return file; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    throw new Error('Too many files of that name');
  }
}

module.exports = { Store };
