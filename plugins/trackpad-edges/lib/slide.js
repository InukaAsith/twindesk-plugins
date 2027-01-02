// TwinDesk plugins, Trackpad edges. GPL-3.0, see LICENSE.
// One slide of a finger: from what the level was as it began, by how far the finger went. Moves come up to 80 times a second and
// a display may take longer than that to change, so only one change is on its way at a time, and the newest comes next.
'use strict';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SEEK = 120; // seconds for one whole side of the trackpad
const TURN = 0.2; // this much of a side: the next song

// The display that is changed: the one built in, else the first.
const screen = async (c) => { const all = await c.brightness.list(); return all.find((d) => d.internal) || all[0]; };

// needs: the name in computer.can(). read → what the slide starts from, or null when there's nothing to change.
// at(start, by) → what it is now, 0 to 1 in `level`. write: changed while the finger moves; done: once, as it lifts.
const slider = (name, needs, read, write) => ({
  name, needs, read, write,
  at: (s, by) => ({ level: clamp(s.level + by, 0, 1) }),
});

const KINDS = {
  volume: slider('Volume', 'sound', async (c) => c.sound.get(), (c, s, v) => c.sound.set({ level: v.level, ...(s.muted && v.level > s.level ? { muted: false } : {}) })),
  mic: slider('Microphone', 'sound', async (c) => (await c.sound.get()).mic, (c, s, v) => c.sound.mic({ level: v.level })),
  brightness: slider('Brightness', 'brightness', screen, (c, s, v) => c.brightness.set(v.level, s.id)),
  keys: slider('Keyboard light', 'keyboard', (c) => c.keyboard.get(), (c, s, v) => c.keyboard.set(v.level)),
  seek: {
    name: 'Seek', needs: 'media',
    read: async (c) => { const m = await c.media.now(); return m && m.duration > 0 && Number.isFinite(m.position) ? m : null; },
    at: (s, by) => { const pos = clamp(s.position + by * SEEK, 0, s.duration); return { level: pos / s.duration, pos, duration: s.duration }; },
    done: (c, s, v) => (Math.abs(v.pos - s.position) >= 1 ? c.media.act('seek', { pos: v.pos }) : null),
  },
  track: {
    name: 'Next and previous', needs: 'media',
    read: (c) => c.media.now(),
    at: (s, by) => ({ turn: by >= TURN ? 'next' : by <= -TURN ? 'prev' : '', title: s.title }),
    done: (c, s, v) => (v.turn ? c.media.act(v.turn) : null),
  },
};

class Slide {
  // shown(value): for the screen. failed(error).
  constructor(computer, kind, { speed = 1, flip = false, shown = () => {}, failed = () => {} } = {}) {
    Object.assign(this, { c: computer, k: KINDS[kind], gain: speed * (flip ? -1 : 1), shown, failed, by: 0, start: null, sent: null, busy: false, ended: false, over: false });
    this.work(async () => { this.start = await this.k.read(this.c); if (!this.start) this.over = true; });
  }

  move(by) { this.by = by * this.gain; this.step(); }
  end() { this.ended = true; this.step(); }

  step() {
    if (this.busy || this.over) return;
    const v = this.k.at(this.start, this.by), now = JSON.stringify(v);
    if (now !== this.sent) {
      this.sent = now;
      this.shown(v);
      if (this.k.write) return this.work(() => this.k.write(this.c, this.start, v));
    }
    if (!this.ended) return;
    this.over = true;
    if (this.k.done) this.work(() => this.k.done(this.c, this.start, v));
  }

  async work(fn) {
    this.busy = true;
    try { await fn(); } catch (e) { this.over = true; this.failed(e); }
    this.busy = false;
    this.step();
  }
}

module.exports = { Slide, KINDS, SEEK, TURN };
