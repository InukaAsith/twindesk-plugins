// Media Library. GPL-3.0, see LICENSE.
// What every computer keeps the same: playlists ('p:<id>'), corrected details ('e:<song>') and how far a film was watched ('w:<film>'). Each entry is {t: when, by,
// v: its value, or null once deleted}; the newest wins, everywhere the same way. Compared in 64 buckets, so two computers
// that agree exchange 64 short sums and nothing else.
'use strict';

const crypto = require('crypto');

const BUCKETS = 64;
const KEY = /^(p:[a-z0-9]{6,20}|[ew]:[0-9a-f]{20})$/;
const MAX_LIST = 5000;
const sum = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const bucketOf = (key) => crypto.createHash('sha1').update(key).digest()[0] % BUCKETS;
const str = (s, n) => String(s === undefined || s === null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const int = (n, max) => { n = Math.round(Number(n)); return n > 0 && n <= max ? n : 0; };

// A value as it may be kept, wherever it came from.
function value(key, v) {
  if (v === null) return null;
  if (!v || typeof v !== 'object') return undefined;
  if (key[0] === 'p') {
    const name = str(v.name, 100);
    if (!name || !Array.isArray(v.ids)) return undefined;
    return { name, at: int(v.at, 1e14), ids: v.ids.filter((x) => typeof x === 'string' && /^[0-9a-f]{20}$/.test(x)).slice(0, MAX_LIST) };
  }
  if (key[0] === 'w') { const len = int(v.len, 1e6), at = int(v.at, 1e6); return len ? { at, len, ...(v.done === true ? { done: true } : {}) } : null; }
  const o = {};
  for (const k of ['t', 'a', 'A', 'b', 'g', 'sh']) if (typeof v[k] === 'string') o[k] = str(v[k], 300);
  for (const k of ['y', 'n', 'd', 'sn', 'en']) if (int(v[k], 9999)) o[k] = int(v[k], 9999);
  if (/^[0-9a-f-]{36}$/.test(v.cv || '')) o.cv = v.cv;
  const me = Array.isArray(v.me) ? v.me.filter((k) => ['t', 'a', 'A', 'b', 'g', 'y', 'n', 'd', 'sh', 'sn', 'en'].includes(k)) : [];
  if (me.length) o.me = [...new Set(me)]; // the ones a person wrote: nothing found online replaces them
  return Object.keys(o).length ? o : null;
}
const newer = (a, b) => !b || a.t > b.t || (a.t === b.t && String(a.by) > String(b.by));

class Shared {
  constructor(o) { this.me = o.me; this.all = new Map(); this.sums = new Array(BUCKETS).fill(null); this.changed = o.changed || (() => {}); }

  load(entries) { for (const [k, e] of entries || []) this._take(k, e); }
  dump() { return [...this.all]; }
  get(key) { const e = this.all.get(key); return e ? e.v : null; }
  *of(kind) { for (const [k, e] of this.all) if (k[0] === kind && e.v) yield [k.slice(2), e.v, e.t]; }

  _take(key, e) {
    if (!KEY.test(key) || !e || !(e.t > 0) || e.t > Date.now() + 864e5) return false; // a clock a day ahead would win for ever
    const v = value(key, e.v);
    if (v === undefined) return false;
    const x = { t: e.t, by: str(e.by, 80), v };
    if (!newer(x, this.all.get(key))) return false;
    this.all.set(key, x);
    this.sums[bucketOf(key)] = null;
    return true;
  }
  set(key, v) {
    const was = this.all.get(key);
    if (!this._take(key, { t: Math.max(Date.now(), was ? was.t + 1 : 0), by: this.me, v })) throw new Error('That can’t be saved.');
    this.changed(key);
  }

  check() {
    const lists = new Array(BUCKETS).fill(null);
    for (const [k, e] of this.all) { const b = bucketOf(k); if (this.sums[b] === null) (lists[b] ||= []).push(`${k} ${e.t} ${e.by}`); }
    for (let b = 0; b < BUCKETS; b++) if (this.sums[b] === null) this.sums[b] = lists[b] ? sum(lists[b].sort().join('\n')) : '';
    return this.sums;
  }
  bucket(n) { return [...this.all].filter(([k]) => bucketOf(k) === n); }
  merge(entries) { let n = 0; for (const x of Array.isArray(entries) ? entries : []) if (Array.isArray(x) && this._take(String(x[0]), x[1])) n++; return n; }
}

module.exports = { Shared, sum, str, int, MAX_LIST };
