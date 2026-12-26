// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The notes of the Note page: Notchie's own, kept in notes.json, or those of the Shared notepad plugin, which the other computers
// have too. That plugin says it is there, with what it can do, under one name both know.
'use strict';

const fs = require('fs');
const NAME = Symbol.for('twindesk.shared-notepad');
const LONG = 200000;

class Notes {
  // want(): the person wants the shared ones; changed(): they changed, here or on another computer
  constructor(file, { want, changed, log = () => {} }) { Object.assign(this, { file, want, changed, log }); this.stop = null; this.at = null; this.busy = false; this.told = new Map(); }

  there() { const x = globalThis[NAME]; return x && x.v === 1 ? x : null; }
  shared() { return this.want() ? this.there() : null; }
  // Asked for again while it is being told of a change: whoever is listened to already stays so. What keep() does itself is no news.
  hear() { const x = this.shared(); if (this.stop && this.at === x) return; this.close(); if (x) { this.at = x; this.stop = x.on(() => { if (!this.busy) this.changed(); }); } }
  close() { if (this.stop) this.stop(); this.stop = this.at = null; }

  _own() {
    let l = [];
    try { l = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { /* none yet */ }
    return (Array.isArray(l) ? l : []).filter((x) => typeof x === 'string').map((text, i) => ({ id: `o${i}`, text }));
  }
  // → [{id, text, title}]; title only where a note has one apart from its first line
  list() {
    const x = this.shared();
    if (!x) return this._own();
    const l = x.list().map((d) => ({ id: d.id, text: d.text, title: d.title }));
    this.told = new Map(l.map((d) => [d.id, d.text]));
    return l;
  }
  // The page's notes, all of them. Of the shared ones only what was changed here goes out: a note that came meanwhile stays.
  // → the ids of the new ones, {the page's: the note's}, or null for its own. One that can't be kept: the others are, then it throws, with `made`.
  keep(l) {
    const notes = l.filter((x) => x && typeof x.text === 'string').map((x) => ({ id: String(x.id || ''), text: x.text.slice(0, LONG) })), x = this.shared();
    if (!x) { fs.writeFileSync(`${this.file}.new`, JSON.stringify(notes.map((n) => n.text))); fs.renameSync(`${this.file}.new`, this.file); return null; }
    const made = {}, here = new Set(notes.map((n) => n.id)); let bad = null;
    const one = (f) => { try { f(); } catch (e) { bad = e; } };
    this.busy = true;
    for (const n of notes) {
      if (this.told.has(n.id)) { if (this.told.get(n.id) !== n.text) one(() => { x.change(n.id, n.text); this.told.set(n.id, n.text); }); } else if (n.text.trim()) one(() => { const id = x.create(n.text.trim().split('\n')[0].slice(0, 60), n.text); made[n.id] = id; this.told.set(id, n.text); });
    }
    for (const id of [...this.told.keys()]) if (!here.has(id) && !Object.values(made).includes(id)) { this.told.delete(id); one(() => x.remove(id)); }
    this.busy = false;
    if (bad) throw Object.assign(bad, { made });
    return made;
  }
  // (not list(): what the page was told of stays as it is)
  last() { const x = this.shared(), l = x ? x.list() : this._own(); return l.length ? l[l.length - 1].text.slice(0, 400) : ''; }
}

module.exports = { Notes, NAME };
