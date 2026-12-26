// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What plays: here, else on a phone, or on the device picked in the Music tab. TwinDesk says when it changes (events media),
// and only then it's read. Another computer is asked by its own Notchie, and only while that tab is open.
'use strict';

const COVER_MS = 1200; // players show the new title before its cover
const PAUSED_MS = 90000; // paused this long: it's put away
const HERE = 'here', ASK_MS = 2500, FAR_MS = 5000;

class Music {
  // changed(started): what plays is another one now, or plays again after a pause (started: a song began)
  // devices(): also what plays on the connected devices, or only here
  constructor(ctx, changed, devices = () => true) {
    this.devices = devices;
    this.ctx = ctx;
    this.changed = changed;
    this.now = null; // {device, app, title, artist, album, playing, position, duration, art, at}
    this.here = null;
    this.phones = new Map();
    this.fars = new Map(); // what plays on the other computers, as they said when the tab was opened
    this.picked = ''; // 'here' or a device's id; '': what plays
    this.open = false;
    this.loud = null; // {id, level}: the volume of the device that is picked
    this.ends = [];
  }

  start() {
    this.ends.push(this.ctx.events.on('media', (m) => { this._heard(m).catch((e) => this.ctx.log(`media: ${e.message}`)); }));
    this.ends.push(this.ctx.events.on('device.disconnected', (d) => {
      const had = this.phones.delete(d.device), mine = this.picked === d.device;
      this.fars.delete(d.device);
      if (mine) { this.picked = ''; this._far(); }
      if (had || mine) this._pick();
      this.changed(false);
    }));
    this.ends.push(this.ctx.events.on('device.connected', () => this.changed(false)));
  }

  async _heard(m) {
    const { device } = m;
    if (device && !this.devices()) return undefined;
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
    if (same && was.art) { // paused, or on again: it is where it was, and the player is asked once as it plays on
      x.duration = was.duration;
      x.position = was.position === null ? null : Math.min(was.duration || Infinity, was.position + (was.playing ? (x.at - was.at) / 1000 : 0));
      this._pick();
      if (x.playing) { await this._read(x); if (this.now === x) this.changed(false); }
      return undefined;
    }
    await this._read(x);
    this._pick();
    this._cover(x, was);
    return undefined;
  }

  // Where there is music, playing or paused: only between those is there anything to switch.
  places() {
    return [this.here, ...this.phones.values(), ...this.fars.values()].filter((x) => x && !x.gone).map((x) => (x.device ? { id: x.device, name: this.ctx.deviceName(x.device), phone: !x.far } : { id: HERE, name: 'This computer' }));
  }
  // The one whose music shows: the one picked, else the one that plays.
  on() { return this.picked || (this.now && this.now.device) || HERE; }
  _isFar(id) { return this.fars.has(id); }

  // One is picked: what it has shows, also when it has been paused for long.
  async choose(id) {
    if (!this.places().some((p) => p.id === id)) return;
    this.picked = id;
    this._far();
    this._pick();
    await Promise.all([this._loud(), this.now && this._read(this.now)]);
    if (this.picked === id) this.changed(false);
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
  level() { const id = this.on(), far = this.fars.get(id); if (far) return far.level; return this.loud && this.loud.id === id ? this.loud.level : null; }

  // Looked at or not. As it opens each device is asked once what it has; the other computer that is picked, every few seconds.
  setOpen(on) {
    if (this.open === on) return;
    this.open = on;
    this._far();
    if (on) this._survey().catch((e) => this.ctx.log(`media: ${e.message}`)); else { const far = this._isFar(this.picked); this.fars.clear(); if (far) this.picked = ''; this._pick(); }
  }
  async _survey() {
    const all = this.devices() ? this.ctx.control.devices.list().filter((d) => d.connected) : [], peers = this.ctx.peer.devices().filter((p) => p.has).map((p) => p.id);
    const one = async (device, read, put) => { let r = null; try { r = await read(); } catch (_) { /* it doesn't tell */ } if (r && r.title) put({ ...this._of(device, r), at: r.playing ? Date.now() : 0 }); };
    await Promise.all([
      this.here ? null : one('', () => this.ctx.computer.media.now({ art: true }), (x) => { this.here = this.here || x; }),
      ...all.filter((d) => d.phone && d.os !== 'ios' && !this.phones.has(d.id)).map((d) => one(d.id, () => this.ctx.phone.media.state(d.id), (x) => { if (!this.phones.has(d.id)) this.phones.set(d.id, x); })),
      ...all.filter((d) => !d.phone && peers.includes(d.id)).map((d) => this._ask(d.id)),
    ]);
    if (!this.open) return;
    this._pick();
    this.changed(false);
  }
  _far() {
    if (this.asking) { this.asking(); this.asking = null; }
    if (this.open && this._isFar(this.picked)) this.asking = this.ctx.every(FAR_MS, () => this._ask(this.picked));
  }
  async _ask(id) {
    let r = null;
    try { r = await this.ctx.peer.ask(id, 'now', null, ASK_MS); } catch (_) { /* gone, or busy */ }
    if (!this.open) return;
    const m = r && r.media, was = this.fars.get(id);
    if (m && m.title) this.fars.set(id, { ...this._of('', m), device: id, far: true, level: Number.isFinite(r.level) ? r.level : null, gone: !!(was && was.gone && was.title === m.title && !(m.playing && !was.playing)) }); else this.fars.delete(id);
    if (this.picked !== id) return;
    this._far();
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
    const all = [this.here, ...this.phones.values()].filter((x) => x && !x.gone), far = this.fars.get(this.picked);
    const mine = far && !far.gone ? far : all.find((x) => (x.device || HERE) === this.picked);
    if (this.picked && !mine) this.picked = ''; // it has none any more
    const next = mine || all.find((x) => x.playing) || all.find((x) => Date.now() - x.at < PAUSED_MS) || null;
    const was = this.now;
    this.now = next;
    clearTimeout(this.away);
    if (next && !next.playing && !this.picked) this.away = setTimeout(() => this._pick(), Math.max(1000, next.at + PAUSED_MS - Date.now()));
    const where = this.places().map((p) => p.id).join(), moved = where !== this.where; // there is music in one place more, or less
    this.where = where;
    if (next === was) { if (moved) this.changed(false); return; }
    const song = (x) => (x ? `${x.device}/${x.title}/${x.artist}` : '');
    this.changed(!!next && next.playing && song(next) !== this.said);
    if (next && next.playing) this.said = song(next);
  }

  // Where it is, asked when it's looked at.
  async look() {
    if (this.open) await (this._isFar(this.picked) ? this._ask(this.picked) : this._loud());
    if (this.now) { await this._read(this.now); this.changed(false); }
  }

  // Here: asked of the player itself. A page or an app that doesn't offer it gets the keyboard's media key instead.
  async _here(a, o) {
    try { await this.ctx.computer.media.act(a, o); } catch (e) {
      const what = { toggle: 'playpause', play: 'playpause', pause: 'playpause', next: 'next', prev: 'prev' }[a], keys = this.ctx.actions;
      const r = what && keys ? await keys.run({ k: 'media', what }) : null;
      if (!r || !r.ok) { this.changed(false); throw e; }
    }
  }

  async act(a, o) {
    const x = this.now;
    if (!x) return;
    if (x.far) { await this.ctx.peer.ask(x.device, 'act', { a, ...o }, ASK_MS); this.ctx.after(700, () => { if (this.open && this.picked === x.device) this._ask(x.device); }); return; }
    if (x.device) await this.ctx.phone.media.act(a, a === 'seek' ? { pos: Math.round(o.pos * 1000) } : {}, x.device); else await this._here(a, o);
    if (a === 'seek') { x.position = o.pos; x.at = Date.now(); this.changed(false); }
  }

  // The connected devices were left out, or are wanted again.
  reset() {
    if (!this.devices()) { this.phones.clear(); this.fars.clear(); this.picked = ''; this._far(); }
    this._pick();
    this.changed(false);
    if (this.open) this._survey().catch((e) => this.ctx.log(`media: ${e.message}`));
  }

  // Taken away by the person: it stays away until it's played again after a pause, or another song comes. It plays on.
  dismiss() {
    const x = this.now;
    if (!x) return;
    x.gone = true;
    for (const o of [this.here, ...this.phones.values(), ...this.fars.values()]) if (o && !o.playing) o.gone = true; // nor does one that is only paused take its place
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
