// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// What the palette keeps, in one small file of its own folder: the shortcut, what was used and when, what is pinned and
// the saved layouts. Nobody's name, number or app is written there: those entries are kept as a salted hash.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_USED = 300;
const MAX_PINS = 50;
const MAX_LAYOUTS = 20;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

class Used {
  constructor(file) {
    this.file = file;
    let v = {};
    try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* the first time, or not readable */ }
    if (!isObj(v)) v = {};
    this.salt = typeof v.salt === 'string' && /^[0-9a-f]{32}$/.test(v.salt) ? v.salt : crypto.randomBytes(16).toString('hex');
    this.shortcut = typeof v.shortcut === 'string' ? v.shortcut.slice(0, 80) : null; // null: the one it comes with, '': none
    this.pins = (Array.isArray(v.pins) ? v.pins : []).filter((k) => typeof k === 'string' && k.length <= 300).slice(0, MAX_PINS);
    this.used = new Map((isObj(v.used) ? Object.entries(v.used) : []).filter(([k, x]) => k.length <= 300 && Array.isArray(x) && x.every((n) => Number.isFinite(n) && n > 0)).slice(0, MAX_USED).map(([k, x]) => [k, { n: x[0], at: x[1] }]));
    this.layouts = (Array.isArray(v.layouts) ? v.layouts : []).filter((x) => isObj(x) && typeof x.name === 'string' && x.name && isObj(x.value)).slice(0, MAX_LAYOUTS).map((x) => ({ name: x.name.slice(0, 60), value: x.value }));
  }

  save() {
    const v = { salt: this.salt, ...(this.shortcut === null ? {} : { shortcut: this.shortcut }), pins: this.pins, used: Object.fromEntries([...this.used].map(([k, x]) => [k, [x.n, x.at]])), layouts: this.layouts };
    fs.writeFileSync(`${this.file}.tmp`, `${JSON.stringify(v)}\n`, { mode: 0o600 });
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  // The name an entry is remembered by. once: a notification or a copy is never remembered.
  key(e) { return e.once ? '' : e.secret ? `h:${e.kind}:${crypto.createHash('sha256').update(this.salt + e.id).digest('hex').slice(0, 24)}` : e.id.slice(0, 300); }

  // Is one of that kind among what was used or pinned?
  has(kind) { return [...this.used.keys(), ...this.pins].some((k) => k.startsWith(`h:${kind}:`)); }

  of(key) {
    const u = key && this.used.get(key);
    const p = key ? this.pins.indexOf(key) : -1;
    return { ...(u ? { n: u.n, at: u.at } : {}), ...(p >= 0 ? { fav: p + 1 } : {}) };
  }

  add(key, now = Date.now()) {
    if (!key) return;
    this.used.set(key, { n: Math.min(1000, ((this.used.get(key) || {}).n || 0) + 1), at: now });
    if (this.used.size > MAX_USED) this.used.delete([...this.used].sort((a, b) => a[1].at - b[1].at)[0][0]);
    this.save();
  }

  pin(key, on) {
    if (!key) return;
    this.pins = this.pins.filter((k) => k !== key);
    if (on) { if (this.pins.length >= MAX_PINS) throw new Error(`Up to ${MAX_PINS} can be pinned`); this.pins.push(key); }
    this.save();
  }

  forget(key) { if (this.used.delete(key)) this.save(); }
  clear() { this.used.clear(); this.save(); }

  saveLayout(name, value) {
    this.layouts = [{ name, value }, ...this.layouts.filter((x) => x.name !== name)].slice(0, MAX_LAYOUTS);
    this.save();
  }
  dropLayout(name) { this.layouts = this.layouts.filter((x) => x.name !== name); this.save(); }
}

module.exports = { Used };
