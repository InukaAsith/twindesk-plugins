// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The to-do list in Today: one small file, read when it is first looked at.
'use strict';

const fs = require('fs');

const KEEP_DAYS = 60, MOST = 500;
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const isDay = (v) => /^\d{4}-\d\d-\d\d$/.test(v);

// "13:30 Team call", "Team call 1:30 pm" → {text, time: '13:30'}
function read(line) {
  const s = String(line || '').replace(/\s+/g, ' ').trim().slice(0, 200), T = '(\\d{1,2}):(\\d\\d)(?: ?([ap])\\.?m\\.?)?';
  const m = new RegExp(`^${T}\\s+(.+)$`, 'i').exec(s), n = m ? null : new RegExp(`^(.+?)\\s+(?:at )?${T}$`, 'i').exec(s);
  const [h, min, half, text] = m ? [m[1], m[2], m[3], m[4]] : n ? [n[2], n[3], n[4], n[1]] : [];
  if (!text || Number(min) > 59 || Number(h) > (half ? 12 : 23) || (half && Number(h) < 1)) return { text: s, time: '' };
  const hour = half ? (Number(h) % 12) + (/p/i.test(half) ? 12 : 0) : Number(h);
  return { text, time: `${String(hour).padStart(2, '0')}:${min}` };
}

class Tasks {
  constructor(file) { this.file = file; this.list = null; }

  _load() {
    if (this.list) return this.list;
    let l = [];
    if (fs.existsSync(this.file)) l = JSON.parse(fs.readFileSync(this.file, 'utf8')); // one that can't be read isn't written over
    return this.list = (Array.isArray(l) ? l : []).filter((x) => x && typeof x.text === 'string' && isDay(x.day)).map((x) => ({ id: String(x.id), text: x.text, time: String(x.time || ''), day: x.day, done: x.done === true }));
  }
  _save(now) {
    const old = dayOf(now - KEEP_DAYS * 86400000);
    this.list = this.list.filter((x) => !(x.done && x.day < old));
    fs.writeFileSync(`${this.file}.new`, JSON.stringify(this.list));
    fs.renameSync(`${this.file}.new`, this.file);
  }
  view() { return this._load().map((x) => ({ ...x })); }

  act(m, now = Date.now()) {
    const l = this._load(), x = l.find((y) => y.id === String(m.id)), is = read(m.text);
    if (m.a === 'add' && is.text && l.length < MOST) l.push({ id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...is, day: isDay(m.day) ? m.day : dayOf(now), done: false });
    else if (m.a === 'edit' && x && is.text) Object.assign(x, is);
    // One left from an earlier day is done today, and counts there.
    else if (m.a === 'done' && x) { x.done = m.on === true; if (x.done && x.day < dayOf(now)) x.day = dayOf(now); } else if (m.a === 'remove' && x) l.splice(l.indexOf(x), 1);
    else return;
    this._save(now);
  }
}

module.exports = { Tasks, read, dayOf };
