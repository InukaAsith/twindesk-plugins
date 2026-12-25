// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What plays: here, else on a phone. TwinDesk says when it changes (events media), and only then it's read.
'use strict';

const COVER_MS = 1200; // players show the new title before its cover
const PAUSED_MS = 90000; // paused this long: it's put away

class Music {
  // changed(started): what plays is another one now, or plays again after a pause (started: a song began)
  constructor(ctx, changed) {
    this.ctx = ctx;
    this.changed = changed;
    this.now = null; // {device, app, title, artist, album, playing, position, duration, art, at}
    this.here = null;
    this.phones = new Map();
    this.turn = 0;
    this.ends = [];
  }

  start() {
    this.ends.push(this.ctx.events.on('media', (m) => { this._heard(m).catch((e) => this.ctx.log(`media: ${e.message}`)); }));
    this.ends.push(this.ctx.events.on('device.disconnected', (d) => { if (this.phones.delete(d.device)) this._pick(); }));
  }

  async _heard(m) {
    const { device } = m;
    if (!m.title) { if (device) this.phones.delete(device); else this.here = null; return this._pick(); }
    const was = device ? this.phones.get(device) : this.here;
    const same = was && was.title === m.title && was.artist === m.artist;
    const x = { device, app: m.app, title: m.title, artist: m.artist, album: m.album, playing: m.playing, position: null, duration: null, art: same ? was.art : '', at: Date.now() };
    const put = () => { if (device) this.phones.set(device, x); else this.here = x; };
    put();
    if (same && was.art) { x.position = null; return this._pick(); }
    await this._read(x);
    this._pick();
    this._cover(x, was);
    return undefined;
  }

  // Its cover, and where it is.
  async _read(x) {
    let r = null;
    try { r = x.device ? await this.ctx.phone.media.state(x.device) : await this.ctx.computer.media.now({ art: true }); } catch (_) { /* gone, or off in TwinDesk */ }
    if (!r || r.title !== x.title) return;
    const k = x.device ? 1000 : 1; // a phone says milliseconds
    Object.assign(x, { art: r.art || x.art, duration: r.duration > 0 ? r.duration / k : null, position: r.duration > 0 && Number.isFinite(r.position) ? r.position / k : null, at: Date.now() });
  }
  _cover(x, was) {
    if (x.art && !(was && was.art === x.art)) return; // there, and not the last one's
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (x !== this.here && x !== this.phones.get(x.device)) return;
      const art = x.art;
      await this._read(x);
      if (x.art !== art) this.changed(false);
    }, COVER_MS);
  }

  _pick() {
    const all = [this.here, ...this.phones.values()].filter(Boolean);
    const next = all.find((x) => x.playing) || all.find((x) => Date.now() - x.at < PAUSED_MS) || null;
    const was = this.now;
    this.now = next;
    clearTimeout(this.away);
    if (next && !next.playing) this.away = setTimeout(() => this._pick(), Math.max(1000, next.at + PAUSED_MS - Date.now()));
    if (next === was) return;
    const song = (x) => (x ? `${x.device}/${x.title}/${x.artist}` : '');
    this.changed(!!next && next.playing && song(next) !== this.said);
    if (next && next.playing) this.said = song(next);
  }

  // Where it is, asked when it's looked at.
  async look() { if (this.now) { await this._read(this.now); this.changed(false); } }

  async act(a, o) {
    const x = this.now;
    if (!x) return;
    if (x.device) await this.ctx.phone.media.act(a, a === 'seek' ? { pos: Math.round(o.pos * 1000) } : {}, x.device); else await this.ctx.computer.media.act(a, o);
    if (a === 'seek') { x.position = o.pos; x.at = Date.now(); this.changed(false); }
  }

  view() {
    const x = this.now;
    if (!x) return null;
    return { ...x, from: x.device ? this.ctx.deviceName(x.device) : '', ago: Date.now() - x.at };
  }

  stop() { clearTimeout(this.timer); clearTimeout(this.away); for (const f of this.ends) f(); this.ends = []; }
}

module.exports = { Music };
