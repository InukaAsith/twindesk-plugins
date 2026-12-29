// Media Library. GPL-3.0, see LICENSE.
// Details and covers from MusicBrainz and its Cover Art Archive: free, without an account. Only once the person asks here,
// and what goes out is a song's title and artist, nothing else. MusicBrainz takes one question a second: a few thousand
// songs take hours, so it goes on by itself, remembers what it asked, and stops when told.
// What is surely the same song is taken over (into the library, never into the files); what may be is kept for the person.
'use strict';

const fs = require('fs');
const path = require('path');
const { norm, kind } = require('./tags.js');

const API = 'https://musicbrainz.org/ws/2/recording', ART = 'https://coverartarchive.org/release-group';
const HEADERS = { 'User-Agent': 'MediaLibrary/3.0.2 ( https://github.com/InukaAsith/twindesk-plugins )', Accept: 'application/json' };
const PACE = 1100, AGAIN = 60 * 864e5; // ms between two questions; a song not found is asked for again after
const MAX_REVIEW = 2000;

const quote = (s) => `"${String(s).replace(/([\\"])/g, '\\$1')}"`;
// Titles as people write them: without what is in brackets, or who else sings.
const plain = (s) => norm(String(s || '').replace(/[([].*?[)\]]/g, ' ').replace(/\s(feat|ft|con|with)\.?\s.*$/i, ' ')) || norm(s);
const who = (r) => (r['artist-credit'] || []).map((c) => (c.name || (c.artist && c.artist.name) || '') + (c.joinphrase || '')).join('').trim();
const close = (a, b) => { a = plain(a).replace(/^(the|los|las|la|el) /, ''); b = plain(b).replace(/^(the|los|las|la|el) /, ''); return !!a && (a === b || (Math.min(a.length, b.length) >= 5 && (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `)))); };

// The album it's best known from: official, an album, not a compilation, the earliest; the one it says already first.
function release(r, album) {
  const l = (r.releases || []).filter((x) => x['release-group']);
  const score = (x) => (album && close(x.title, album) ? 100 : 0) + (x.status === 'Official' ? 20 : 0) + (x['release-group']['primary-type'] === 'Album' ? 10 : 0) - ((x['release-group']['secondary-types'] || []).length ? 15 : 0);
  const when = (x) => x.date || '9999';
  return l.sort((a, b) => score(b) - score(a) || (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0))[0] || null;
}
function found(r, album) {
  const x = release(r, album), m = x && x.media && x.media[0], t = m && m.track && m.track[0];
  const genres = (r.tags || []).filter((g) => g.count > 0 && /^[\p{L}&' -]{3,30}$/u.test(g.name)).sort((a, b) => b.count - a.count);
  const y = Number(String((r['first-release-date'] || (x && x.date)) || '').slice(0, 4)) || 0;
  return { t: r.title, a: who(r), b: x ? x.title : '', y, n: t && Number(t.number) > 0 ? Number(t.number) : 0, g: genres[0] ? genres[0].name.replace(/(^|[ -])\p{L}/gu, (c) => c.toUpperCase()) : '', cv: x ? x['release-group'].id : '', l: Math.round((r.length || 0) / 1000), score: Number(r.score) || 0 };
}

class Online {
  constructor({ lib, dir, fetch: f, wait, pace }) {
    Object.assign(this, { lib, dir, fetch: f || globalThis.fetch, wait, pace: pace === undefined ? PACE : pace, run: null, next: 0 });
    const j = lib._json('online.json', {});
    this.on = j.on === true; // the person asked for it here, at least once: covers may be fetched too
    this.tried = new Map(j.tried || []);
    this.review = new Map(j.review || []); // song → [candidates]
    this.noArt = new Map();
  }
  state() { return { on: this.on, review: this.review.size, run: this.run && { done: this.run.done, total: this.run.total, found: this.run.found, now: this.run.now, wait: this.run.wait || '' } }; }
  _save() { const f = path.join(this.dir, 'online.json'); try { fs.writeFileSync(`${f}.new`, JSON.stringify({ on: this.on, tried: [...this.tried], review: [...this.review] })); fs.renameSync(`${f}.new`, f); } catch (e) { this.lib.say('log', `Couldn’t save what was looked up: ${e.message}`); } }
  stop() { if (this.run) this.run.stop = true; if (this.on) this._save(); }
  halt() { if (this.run) this.run.stop = true; }
  allow(on) { this.on = on === true; if (!on && this.run) this.run.stop = true; this._save(); this.lib.say('state'); }

  async _get(url, type = 'json') {
    for (let n = 0; ; n++) {
      const ms = this.next - Date.now();
      this.next = Math.max(Date.now(), this.next) + this.pace;
      if (ms > 0) await this.wait(ms);
      let r;
      try { r = await this.fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) }); } catch (e) { r = null; }
      if (r && r.ok) return type === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
      if (r && r.status !== 503 && r.status !== 429 && r.status < 500) return null;
      if (n >= 9 || (this.run && this.run.stop)) throw new Error(r ? 'MusicBrainz is busy. Try again later.' : 'No connection to MusicBrainz.');
      await this.wait(this.pace * 3 * (n + 1)); // too many questions, or it's away: slower
    }
  }

  // → {sure: patch} | {maybe: [candidates]} | null
  async look(x) {
    const ask = async (t, a) => {
      const j = await this._get(`${API}?query=${encodeURIComponent(`recording:${quote(t)}${a ? ` AND artist:${quote(a)}` : ''}`)}&limit=8&fmt=json`);
      return ((j && j.recordings) || []).filter((r) => r && r.title && !r.video).map((r) => ({ ...found(r, x.b), ask: [t, a] }));
    };
    const title = String(x.t).replace(/\s*[([].*?[)\]]\s*/g, ' ').trim() || x.t;
    if (plain(title).length < 2) return null;
    let l = await ask(title, x.a);
    const right = (c) => c.score >= 80 && close(c.t, c.ask[0]) && close(c.a, c.ask[1]);
    const near = (c) => !x.l || !c.l || Math.abs(c.l - x.l) <= 7;
    if (x.a && x.G && !l.some(right)) l = l.concat(await ask(x.a, title)); // the file's name may say "Title - Artist"
    const best = (c) => (near(c) && c.l ? 0 : 1) + (c.b ? 0 : 2) + (x.b && close(c.b, x.b) ? -3 : 0);
    const good = x.a ? l.filter((c) => right(c) && near(c)).sort((p, q) => best(p) - best(q)) : [];
    const patch = (c) => { const o = {}; for (const k of ['b', 'y', 'n', 'g']) if (c[k] && (!x[k] || (x.G && k !== 'g'))) o[k] = c[k]; if (x.G) { o.t = c.t; o.a = c.a; } if (o.n && x.b && !close(c.b, x.b)) delete o.n; if (!x.c && c.cv && (!x.b || o.b || close(c.b, x.b))) o.cv = c.cv; return o; };
    if (good.length) return { sure: patch(good[0]) };
    const seen = new Set(), maybe = l.filter((c) => c.score >= 60 && near(c) && close(c.t, c.ask[0])).filter((c) => { const k = `${plain(c.t)}|${plain(c.a)}`; return !seen.has(k) && seen.add(k); }).slice(0, 4);
    return maybe.length ? { maybe: maybe.map(({ ask: _a, ...c }) => c) } : null;
  }

  // which: 'guess' (what was guessed from names), 'all' (whatever misses something), or songs' ids
  start(which) {
    if (this.run) return;
    this.on = true;
    const want = Array.isArray(which) ? new Set(which) : null, now = Date.now(), jobs = [];
    for (const x of this.lib.songs.values()) {
      if (x.z || x.v || (want ? !want.has(x.i) : which === 'guess' ? !x.G : !(x.G || !x.b || !x.y || !(x.c || x.cv)))) continue;
      if (!want && (now - (this.tried.get(x.i) || 0) < AGAIN || this.review.has(x.i))) continue;
      jobs.push(x.i);
    }
    const run = this.run = { done: 0, total: jobs.length, found: 0, now: '', stop: false };
    this._go(run, jobs).catch((e) => { this.error = e.message; this.lib.say('note', e.message); }).then(() => { this.run = null; this._save(); this.lib.say('state'); });
  }
  async _go(run, jobs) {
    let kept = Date.now();
    for (const id of jobs) {
      if (run.stop || this.lib.stopped) return;
      const x = this.lib.songs.get(id);
      if (x) {
        run.now = x.a ? `${x.a} – ${x.t}` : x.t;
        this.lib.say('state');
        const r = await this.look(x);
        if (run.stop || this.lib.stopped) return;
        this.tried.set(id, Date.now());
        if (r && r.sure && Object.keys(r.sure).length) { this.lib.found(id, r.sure); this.review.delete(id); run.found++; } else if (r && r.maybe && this.review.size < MAX_REVIEW) this.review.set(id, r.maybe);
      }
      run.done++;
      if (Date.now() - kept > 60000) { kept = Date.now(); this._save(); }
    }
  }
  reviews(at, n) { const l = [...this.review].filter(([i]) => this.lib.songs.has(i)); return { total: l.length, rows: l.slice(at, at + n).map(([i, c]) => ({ song: this.lib.row(this.lib.songs.get(i)), file: this.lib.songs.get(i).copies[0].F, maybe: c })) }; }
  // The person picked one of those (its number), or none (-1).
  pick(id, n) {
    const c = (this.review.get(id) || [])[n];
    if (c) { const { score, l, ...v } = c; this.lib.found(id, v); }
    this.review.delete(id); this._save();
  }

  async art(group) { // a release group's front cover → {type, data} | null
    if (!this.on || !/^[0-9a-f-]{36}$/.test(group) || Date.now() - (this.noArt.get(group) || 0) < 864e5) return null;
    let b = null;
    try { const r = await this.fetch(`${ART}/${group}/front-500`, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: AbortSignal.timeout(20000) }); if (r.ok) b = Buffer.from(await r.arrayBuffer()); } catch (_) { return null; }
    if (!b || !kind(b) || b.length > 8e6) { this.noArt.set(group, Date.now()); return null; }
    return { type: kind(b), data: b };
  }
}

module.exports = { Online, found, close };
