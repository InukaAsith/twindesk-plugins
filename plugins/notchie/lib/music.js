// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What plays: here, else on a phone, or on the device picked in the Music tab. TwinDesk says when it changes (events media),
// and only then it's read. Another computer is asked by its own Notchie, and only while that tab is open.
'use strict';

const COVER_MS = 1200; // players show the new title before its cover
const PAUSED_MS = 90000; // paused this long: it's put away
const HERE = 'here', ASK_MS = 2500, FAR_MS = 5000;

class Music {
  // changed(started): what plays is another one now, or plays again after a pause (started: a song began)
  constructor(ctx, changed) {
    this.ctx = ctx;
    this.changed = changed;
    this.now = null; // {device, app, title, artist, album, playing, position, duration, art, at}
    this.here = null;
    this.phones = new Map();
    this.far = null; // what plays on the other computer that is picked
    this.picked = ''; // 'here' or a device's id; '': what plays
    this.open = false;
    this.loud = null; // {id, level}: the volume of the device that is picked
    this.ends = [];
  }

  start() {
    this.ends.push(this.ctx.events.on('media', (m) => { this._heard(m).catch((e) => this.ctx.log(`media: ${e.message}`)); }));
    this.ends.push(this.ctx.events.on('device.disconnected', (d) => {
      const had = this.phones.delete(d.device), mine = this.picked === d.device;
      if (mine) { this.picked = ''; this.far = null; this._far(); }
      if (had || mine) this._pick();
      this.changed(false);
    }));
    this.ends.push(this.ctx.events.on('device.connected', () => this.changed(false)));
  }

  async _heard(m) {
    const { device } = m;
    // Picked, it stays; but when music starts elsewhere while its own is still and nobody is looking, that is what plays.
    if (m.title && m.playing && this.picked && !this.open && this.picked !== (device || HERE) && !(this.now && this.now.playing)) {
      const last = device ? this.phones.get(device) : this.here;
      if (!last || !last.playing) this.picked = '';
    }
    if (!m.title) { if (device) this.phones.delete(device); else this.here = null; return this._pick(); }
    const was = device ? this.phones.get(device) : this.here;
    const same = was && was.title === m.title && was.artist === m.artist;
    const x = { device, app: m.app, title: m.title, artist: m.artist, album: m.album, playing: m.playing, position: null, duration: null, art: same ? was.art : '', at: Date.now(), gone: !!(same && was.gone && !(m.playing && !was.playing)) };
    const put = () => { if (device) this.phones.set(device, x); else this.here = x; };
    put();
    if (same && was.art) { x.position = null; return this._pick(); }
    await this._read(x);
    this._pick();
    this._cover(x, was);
    return undefined;
  }

  // The devices to pick from: this one, the phones, and the computers that have Notchie too. An iPhone doesn't tell what plays.
  places() {
    const peers = new Set(this.ctx.peer.devices().filter((p) => p.has).map((p) => p.id));
    return [{ id: HERE, name: 'This computer' }, ...this.ctx.control.devices.list().filter((d) => d.connected && (d.phone ? d.os !== 'ios' : peers.has(d.id))).map((d) => ({ id: d.id, name: d.name, phone: !!d.phone }))];
  }
  // The one whose music shows: the one picked, else the one that plays.
  on() { return this.picked || (this.now && this.now.device) || HERE; }
  _isFar(id) { return !!id && id !== HERE && this.places().some((p) => p.id === id && !p.phone); }

  // One is picked: what it has shows, also when it has been paused for long.
  async choose(id) {
    if (!this.places().some((p) => p.id === id)) return;
    this.picked = id;
    this.far = null;
    for (const x of [this.here, ...this.phones.values()]) if (x && (x.device || HERE) === id) x.gone = false;
    this._far();
    if (!this._isFar(id)) {
      const device = id === HERE ? '' : id;
      let r = null;
      try { r = device ? await this.ctx.phone.media.state(device) : await this.ctx.computer.media.now({ art: true }); } catch (_) { /* off in TwinDesk */ }
      if (r && r.title && !(device ? this.phones.get(device) : this.here)) { const x = this._of(device, r); if (device) this.phones.set(device, x); else this.here = x; }
    }
    await this._loud();
    if (this.picked !== id) return; // another one meanwhile
    this._pick();
    this.changed(false);
  }
  _of(device, r) {
    const k = device ? 1000 : 1; // a phone says milliseconds
    return { device, app: r.app || '', title: r.title, artist: r.artist || '', album: r.album || '', playing: !!r.playing, art: r.art || '', duration: r.duration > 0 ? r.duration / k : null, position: r.duration > 0 && Number.isFinite(r.position) ? r.position / k : null, at: Date.now() };
  }

  // A phone's volume, asked when it's looked at; another computer says its own.
  async _loud() {
    const id = this.on();
    if (id === HERE || this._isFar(id)) return;
    let t = null;
    try { t = await this.ctx.phone.toggles.get(id); } catch (_) { /* it doesn't tell */ }
    this.loud = t && Number.isFinite(t.volume) ? { id, level: t.volume } : null;
  }
  level() { const id = this.on(); return this.loud && this.loud.id === id ? this.loud.level : null; }

  // Looked at or not: only then is another computer asked, every few seconds.
  setOpen(on) {
    if (this.open === on) return;
    this.open = on;
    this._far();
    if (this._isFar(this.picked)) this._pick();
  }
  _far() {
    if (this.asking) { this.asking(); this.asking = null; }
    if (!this.open || !this._isFar(this.picked)) return;
    this.asking = this.ctx.every(FAR_MS, () => this._ask());
    this._ask();
  }
  async _ask() {
    const id = this.picked;
    let r = null;
    try { r = await this.ctx.peer.ask(id, 'now', null, ASK_MS); } catch (_) { /* gone, or busy */ }
    if (this.picked !== id || !this.open) return;
    const m = r && r.media;
    this.loud = r && Number.isFinite(r.level) ? { id, level: r.level } : null;
    this.far = m && m.title ? { ...this._of('', m), device: id, far: true } : null;
    this._pick();
    this.changed(false);
  }

  // Its cover, and where it is.
  async _read(x) {
    if (x.far) return;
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
    const all = [this.here, ...this.phones.values()].filter((x) => x && !x.gone), far = this._isFar(this.picked);
    const one = () => (far ? this.far : all.find((x) => (x.device || HERE) === this.picked)) || null;
    const next = this.picked && (this.open || !far) ? one() : all.find((x) => x.playing) || all.find((x) => Date.now() - x.at < PAUSED_MS) || null;
    const was = this.now;
    this.now = next;
    clearTimeout(this.away);
    if (next && !next.playing && !this.picked) this.away = setTimeout(() => this._pick(), Math.max(1000, next.at + PAUSED_MS - Date.now()));
    if (next === was) return;
    const song = (x) => (x ? `${x.device}/${x.title}/${x.artist}` : '');
    this.changed(!!next && next.playing && song(next) !== this.said);
    if (next && next.playing) this.said = song(next);
  }

  // Where it is, asked when it's looked at.
  async look() {
    if (this.open) await (this._isFar(this.picked) ? this._ask() : this._loud());
    if (this.now) { await this._read(this.now); this.changed(false); }
  }

  async act(a, o) {
    const x = this.now;
    if (!x) return;
    if (x.far) { await this.ctx.peer.ask(x.device, 'act', { a, ...o }, ASK_MS); this.ctx.after(700, () => { if (this.open && this.picked === x.device) this._ask(); }); return; }
    if (x.device) await this.ctx.phone.media.act(a, a === 'seek' ? { pos: Math.round(o.pos * 1000) } : {}, x.device); else await this.ctx.computer.media.act(a, o);
    if (a === 'seek') { x.position = o.pos; x.at = Date.now(); this.changed(false); }
  }

  // Taken away by the person: it stays away until it's played again after a pause, or another song comes. It plays on.
  dismiss() {
    const x = this.now;
    if (!x) return;
    x.gone = true;
    for (const o of [this.here, ...this.phones.values()]) if (o && !o.playing) o.gone = true; // nor does one that is only paused take its place
    if (x.far) this.far = null;
    this.picked = '';
    this._far();
    this._pick();
    this.changed(false);
  }

  view() {
    const x = this.now;
    if (!x) return null;
    return { ...x, from: x.device ? this.ctx.deviceName(x.device) : '', ago: Date.now() - x.at };
  }

  stop() { if (this.asking) { this.asking(); this.asking = null; } clearTimeout(this.timer); clearTimeout(this.away); for (const f of this.ends) f(); this.ends = []; }
}

module.exports = { Music };
