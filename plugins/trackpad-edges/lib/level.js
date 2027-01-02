// TwinDesk plugins, Trackpad edges. GPL-3.0, see LICENSE.
// The level on the screen while a finger slides: a small drawn window (no web page) at the same edge as on the trackpad. It goes
// a second after the last change, and its window is closed once it hasn't been needed for a while.
'use strict';

const { KINDS } = require('./slide.js');

const STAY = 1100, KEEP = 20000;
const LONG = 220, THICK = 52, GAP = 14;

// On 24 × 24, as lines.
const SPEAKER = 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z';
const PICTURES = {
  volume: `${SPEAKER}M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11`,
  quiet: `${SPEAKER}M16 9.500l5 5M21 9.500l-5 5`,
  mic: 'M12 3.500a2.800 2.800 0 0 1 2.800 2.800v5a2.800 2.800 0 0 1-5.600 0v-5a2.800 2.800 0 0 1 2.800-2.800zM6 11.500a6 6 0 0 0 12 0M12 17.500v3',
  brightness: 'M12 8a4 4 0 1 1 0 8a4 4 0 0 1 0-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400',
  keys: 'M4.500 11h15a1.500 1.500 0 0 1 1.500 1.500v5a1.500 1.500 0 0 1-1.500 1.500h-15a1.500 1.500 0 0 1-1.500-1.500v-5a1.500 1.500 0 0 1 1.500-1.500zM8 16h8M12 4v3M6.500 5l1.500 2.500M17.500 5l-1.500 2.500',
  seek: 'M12 4a8 8 0 1 1 0 16a8 8 0 0 1 0-16zM12 8v4.500l3 2',
  next: 'M6 6l9 6-9 6zM18 6v12',
  prev: 'M18 6l-9 6 9 6zM6 6v12',
};

const two = (n) => String(n).padStart(2, '0');
const time = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`; };

// What is drawn for a value: {size: [w, h], list}. Up and down at the sides, along the top and the bottom.
function picture(edge, kind, v) {
  const tall = edge === 'left' || edge === 'right', level = v.level || 0;
  const name = kind === 'track' ? v.turn || 'next' : kind === 'volume' && !level ? 'quiet' : kind;
  const text = kind === 'track' ? { next: 'Next', prev: 'Previous' }[v.turn] || v.title || KINDS.track.name : kind === 'seek' ? (tall ? time(v.pos) : `${time(v.pos)} / ${time(v.duration)}`) : `${Math.round(level * 100)}%`;
  const words = kind === 'track';
  const size = tall && !words ? [THICK, LONG] : [words ? LONG : kind === 'seek' ? LONG + 70 : LONG, THICK], [w, h] = size;
  const list = [{ box: [0.5, 0.5, w - 1, h - 1], round: 18, fill: '#1c1c20ee', stroke: '#ffffff24', width: 1 }];
  const icon = (x, y) => list.push({ path: PICTURES[name], at: [1, 0, 0, 1, x, y], stroke: kind === 'track' && !v.turn ? '#ffffff80' : '#ffffff', width: 1.8 });
  const words2 = (box, align) => list.push({ text, box, size: 12.5, weight: 600, fill: '#ffffff', align, even: !words });
  if (words) { icon(14, 14); words2([48, 0, w - 62, h], 'left'); return { size, list }; }
  if (tall) {
    const top = 36, long = h - top - 46, on = long * level;
    words2([0, 8, w, 24], 'middle');
    list.push({ box: [w / 2 - 4, top, 8, long], round: 4, fill: '#ffffff2e' });
    if (on > 0) list.push({ box: [w / 2 - 4, top + long - on, 8, on], round: Math.min(4, on / 2), fill: '#ffffff' });
    icon(w / 2 - 12, h - 36);
  } else {
    const right = kind === 'seek' ? 108 : 54, left = 48, long = w - left - right, on = long * level;
    icon(14, 14);
    list.push({ box: [left, h / 2 - 4, long, 8], round: 4, fill: '#ffffff2e' });
    if (on > 0) list.push({ box: [left, h / 2 - 4, on, 8], round: Math.min(4, on / 2), fill: '#ffffff' });
    words2([w - right, 0, right - 12, h], 'right');
  }
  return { size, list };
}

class Level {
  constructor(ctx) { Object.assign(this, { ctx, win: null, where: '', was: '', later: null }); }

  show(edge, kind, v) {
    const { size: [w, h], list } = picture(edge, kind, v);
    // The window is a little wider than the picture, which keeps it off the edge of the screen.
    const width = w + (w < h ? GAP : 0), height = h + (w < h ? 0 : GAP), where = [edge, width, height].join();
    const fresh = !this.win;
    if (fresh) {
      const win = this.win = this.ctx.window.open({ draw: true, at: edge, width, height, over: true, transparent: true, clickThrough: true, focusable: false, focus: false });
      win.on('closed', () => { if (this.win === win) this.win = null; });
    } else if (where !== this.where) this.win.place({ at: edge, width, height });
    this.where = where;
    const at = [1, 0, 0, 1, edge === 'left' ? width - w : 0, edge === 'top' ? height - h : 0], now = JSON.stringify([at, list]);
    if (fresh || now !== this.was) this.win.draw([{ in: list, at }]);
    this.was = now;
    if (!fresh && !this.up) this.win.show();
    this.up = true;
    this.wait(STAY, () => { this.up = false; if (this.win) this.win.hide(); this.wait(KEEP, () => this.close()); });
  }

  wait(ms, fn) { if (this.later) this.later(); this.later = this.ctx.after(ms, fn); }

  close() {
    if (this.later) this.later();
    this.later = null;
    const w = this.win;
    this.win = null; this.up = false;
    if (w) w.close();
  }
}

module.exports = { Level, picture, time };
