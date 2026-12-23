// TwinDesk plugins. GPL-3.0, see LICENSE.
// Times of day and "every few minutes", with one timer for all of them, set to the next one due. Nothing due: no timer.
// A timer doesn't count while a computer sleeps, and knows nothing of a changed clock or time zone: so the clock is read
// again when the computer wakes (check()), and at the latest every hour while something is due.
//
//   new Schedule({now, after(ms, fn) → stop, fire(key, trigger, late), missed(key, trigger, at)})
//   set([[key, trigger]])   check()   stop()   nextAt(key)
'use strict';

const LOOK_MS = 60 * 60 * 1000;
const LATE_MS = 2 * 60 * 1000; // up to here it's on time

// The next hh:mm on one of its days after a moment. In the night the clocks go forward a time that doesn't exist is an
// hour later; when they go back, a time there is twice is the first.
function next(t, after) {
  const [h, m] = t.at.split(':').map(Number);
  const d = new Date(after);
  for (let i = 0; i <= 8; i++) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
    if (t.days.length && !t.days.includes(day.getDay())) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
    if (at > after) return at;
  }
  return Infinity;
}
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

class Schedule {
  constructor(o) { Object.assign(this, o); this.all = new Map(); this.off = null; } // key → {t, same, at, done}

  set(list) {
    const was = this.all;
    this.all = new Map();
    for (const [key, t] of list) {
      const same = JSON.stringify(t), old = was.get(key);
      this.all.set(key, old && old.same === same ? old : { t, same, at: this._next(t, null), done: '' });
    }
    this._arm();
  }

  nextAt(key) { const e = this.all.get(key); return e ? e.at : 0; }

  _next(t, e) {
    const now = this.now();
    if (t.type === 'every') return now + t.minutes * 60000;
    const at = next(t, now);
    return e && e.done === dayOf(at) ? next(t, at) : at; // the clock was set back: not twice on one day
  }

  _arm() {
    if (this.off) { this.off(); this.off = null; }
    const at = Math.min(Infinity, ...[...this.all.values()].map((e) => e.at));
    if (at < Infinity) this.off = this.after(Math.min(LOOK_MS, Math.max(0, at - this.now())), () => { this.off = null; this.check(); });
  }

  check() {
    const now = this.now(), due = [];
    for (const [key, e] of this.all) {
      if (now >= e.at) {
        const late = now - e.at, at = e.at;
        e.done = dayOf(at);
        e.at = this._next(e.t, e);
        due.push([key, e.t, late, at]);
      } else {
        const at = this._next(e.t, e); // the clock or the zone may have changed
        if (e.t.type === 'time' || at < e.at) e.at = at;
      }
    }
    this._arm();
    for (const [key, t, late, at] of due) if (t.type === 'every' || late <= LATE_MS || t.late === 'run') this.fire(key, t, late > LATE_MS); else this.missed(key, t, at);
  }

  stop() { this.all.clear(); this._arm(); }
}

module.exports = { Schedule, next, LOOK_MS, LATE_MS };
