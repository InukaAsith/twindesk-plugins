// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The file shelf: paths only, nothing is copied or moved. Kept in shelf.json between starts; a file that's gone leaves it.
'use strict';

const fs = require('fs');
const path = require('path');

const MAX = 60;
const PICTURE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const PICTURE_MAX = 6 * 1024 * 1024;

class Shelf {
  constructor(file) {
    this.file = file;
    this.list = null; // read when it's first looked at
  }

  _load() {
    if (this.list) return this.list;
    try { this.list = JSON.parse(fs.readFileSync(this.file, 'utf8')).filter((p) => typeof p === 'string' && path.isAbsolute(p)).slice(0, MAX); } catch (_) { this.list = []; }
    return this.list;
  }
  _save() {
    try { fs.writeFileSync(this.file + '.new', JSON.stringify(this.list)); fs.renameSync(this.file + '.new', this.file); } catch (_) { /* kept for this session */ }
  }

  get size() { return this._load().length; }
  paths(ids) { return this._load().filter((p) => (ids ? ids.includes(p) : true) && fs.existsSync(p)); }
  view() {
    const out = [];
    const before = this._load().length;
    this.list = this.list.filter((p) => {
      try {
        const st = fs.statSync(p);
        out.push({ id: p, name: path.basename(p), ext: st.isDirectory() ? '' : path.extname(p).slice(1, 6).toUpperCase(), folder: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, picture: !st.isDirectory() && path.extname(p).toLowerCase() in PICTURE && st.size <= PICTURE_MAX });
        return true;
      } catch (_) { return false; }
    });
    if (this.list.length !== before) this._save();
    return out;
  }
  add(paths) {
    this._load();
    const fresh = paths.filter((p) => typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p));
    this.list = [...new Set([...fresh, ...this.list])].slice(0, MAX);
    this._save();
    return fresh.length;
  }
  remove(id) { this._load(); this.list = this.list.filter((p) => p !== id); this._save(); }
  clear() { this.list = []; this._save(); }

  // A picture on the shelf, for its page to draw small. '' for anything else.
  async picture(id) {
    const type = PICTURE[path.extname(String(id)).toLowerCase()];
    if (!type || !this._load().includes(id)) return '';
    try {
      if ((await fs.promises.stat(id)).size > PICTURE_MAX) return '';
      return `data:${type};base64,${(await fs.promises.readFile(id)).toString('base64')}`;
    } catch (_) { return ''; }
  }
}

module.exports = { Shelf, MAX };
