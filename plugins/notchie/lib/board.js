// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What the pages of one's own show and do: the Deck's widgets, as far as a plugin can know of them, and the Deck's actions.
// Everything here is read only while such a page is looked at, and only for the widgets that are on it.
'use strict';

const Widget = require('./widget.js');
const LOAD_MS = 2000, SLOW_MS = 6000;

class Board {
  // o: {ctx, say, page() → the page that shows, or null, note() → the newest note}
  constructor(o) { Object.assign(this, o); this.stops = []; this.now = {}; }

  has(...l) { const p = this.page(); return !!p && p.items.some((x) => x.k === 'widget' && l.includes(x.what)); }
  tell() { const p = this.page(); if (p) this.say({ t: 'board', id: p.id, now: this.now }); }

  open() {
    this.close();
    if (!this.page()) return;
    const { ctx } = this;
    if (this.has('note')) this.now.note = this.note();
    if (this.has('cpu', 'memory')) { Widget.load(); this.stops.push(ctx.after(500, () => this._load()), ctx.every(LOAD_MS, () => this._load())); }
    if (this.has('mixer', 'brightness')) { this._slow(); this.stops.push(ctx.every(SLOW_MS, () => this._slow())); }
    this.tell();
  }
  close() { for (const f of this.stops) if (typeof f === 'function') f(); this.stops = []; }

  _load() { this.now.load = Widget.load(); this.tell(); }
  async _slow() {
    const C = this.ctx.computer, can = C.can();
    try { if (this.has('mixer')) this.now.mixer = can.mixer ? (await C.mixer.list()).slice(0, 6) : []; } catch (_) { this.now.mixer = []; }
    try { if (this.has('brightness')) this.now.bright = can.brightness ? (await C.brightness.list()).filter((x) => Number.isFinite(x.level)).slice(0, 3) : []; } catch (_) { this.now.bright = []; }
    this.tell();
  }

  // An action's button → a sentence when it didn't go.
  async run(id, itemId) {
    const p = this.page(), x = p && p.id === id && p.items.find((y) => y.id === itemId);
    if (!x || x.k !== 'action') return '';
    if (!this.ctx.actions) return 'TwinDesk doesn’t give this plugin the Deck’s actions';
    const r = await this.ctx.actions.run({ id: x.action, args: x.args });
    return r && r.ok === false ? r.why || 'It didn’t work' : '';
  }
  async bright(v, id) { await this.ctx.computer.brightness.set(Math.min(1, Math.max(0.02, Number(v) || 0)), id ? String(id) : undefined); }

  // For the settings: what can be added, by group. One that asks for steps is the Deck's own to make.
  catalog() { try { return this.ctx.actions ? this.ctx.actions.catalog().filter((x) => !(x.fields || []).some((f) => ['steps', 'paths'].includes(f.type))).map((x) => ({ id: x.id, label: x.label, group: x.group, ok: x.ok !== false, why: x.why || '', fields: (x.fields || []).map((f) => ({ key: f.key, type: f.type, label: f.label || f.key, min: f.min, max: f.max })) })) : []; } catch (_) { return []; } }
}

module.exports = { Board };
