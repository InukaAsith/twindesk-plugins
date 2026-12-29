// Media Library. GPL-3.0, see LICENSE.
// Everything big that comes from another computer goes through here, so that the library never fills the line: the pointer
// and the keyboard use the same one. One piece at a time from each computer, the most needed first; each piece only as big
// as arrives quickly, smaller as soon as the line slows down, and a pause after each for the others.
//   new Flow(ctx) · get(dev, op, data, {prio, ms}) → Promise: data gets `most`, the most bytes to answer with (base64's own on top)
//     prio: 0 what plays now, 1 what is looked at, 2 downloads, 3 lists; an answer's w: ms it waited there for something else
//   pace(rate, head) → wait(bytes) → Promise: no faster than rate bytes a second, but for the first `head`
'use strict';

const LEAST = 8000, MOST = 180000, START = 32000;
const QUICK = 45, SLOW = 90; // ms a piece takes, without the line's own delay: more, or less, in the next one
const HELLO_MS = 4000; // the line's own delay is measured again after, with an empty question
const REST = [0.4, 1, 1.2, 1.5]; // the pause after a piece, in times what it took

class Flow {
  constructor(ctx, o = {}) { this.ctx = ctx; this.all = new Map(); this.now = o.now || (() => performance.now()); ctx.onStop(() => { this.off = true; for (const d of this.all.values()) for (const j of d.line.splice(0)) j.no(new Error('off')); }); }
  _dev(dev) { let d = this.all.get(dev); if (!d) this.all.set(dev, d = { n: START, line: [], busy: false }); return d; }
  size(dev) { return this._dev(dev).n; }
  get(dev, op, data, { prio = 2, ms = 30000 } = {}) {
    return new Promise((ok, no) => {
      if (this.off) return no(new Error('off'));
      const d = this._dev(dev), j = { op, data, prio, ms, ok, no };
      let i = d.line.length; while (i > 0 && d.line[i - 1].prio > prio) i--; // after those as needed as it
      d.line.splice(i, 0, j);
      this._run(dev, d);
    });
  }
  async _run(dev, d) {
    if (d.busy) return;
    d.busy = true;
    while (d.line.length && !this.off) {
      if (this.now() - (d.asked ?? -1e9) > HELLO_MS) { const t = this.now(); d.asked = t; const had = () => { const x = this.now() - t; if (x < 2000) d.own = d.own === undefined ? x : Math.min(x, d.own * 1.5 + 5); }; await this.ctx.peer.ask(dev, 'hello', {}, 5000).then(had, had); if (this.off) break; d.line.sort((a, b) => a.prio - b.prio); }
      const j = d.line.shift(), n = d.n, from = this.now();
      if (!j) break;
      let took = 0;
      try {
        const r = await this.ctx.peer.ask(dev, j.op, { ...j.data, most: n }, j.ms);
        took = Math.max(1, this.now() - from - (Number(r && r.w) || 0));
        const cost = took - Math.min(d.own || 0, took * 0.9), got = r && typeof r.b === 'string' ? r.b.length * 0.75 : 0;
        if (cost > SLOW) d.n = Math.max(LEAST, Math.round(n * (cost > SLOW * 3 ? 0.25 : 0.5))); else if (cost < QUICK && got > n * 0.8) d.n = Math.min(MOST, Math.round(n * 1.4));
        j.ok(r);
      } catch (e) { d.n = Math.max(LEAST, n >> 1); took = 100; j.no(e); }
      // What is asked for next by the one just answered counts too, before the rest is chosen.
      await new Promise((r) => setTimeout(r, Math.min(600, Math.round(took * REST[j.prio]))));
    }
    d.busy = false;
  }
}

function pace(rate, head = 0, now = () => performance.now()) {
  const from = now(); let sent = 0;
  return (bytes) => { sent += bytes; const due = ((sent - head) / rate) * 1000 - (now() - from); return due > 5 ? new Promise((r) => setTimeout(r, Math.min(due, 5000))) : Promise.resolve(); };
}

module.exports = { Flow, pace, LEAST, MOST };
