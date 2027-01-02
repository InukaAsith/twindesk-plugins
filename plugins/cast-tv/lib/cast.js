// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE. By hardiksethi22.
// A Google Cast device (CastV2: JSON in small protobuf messages over TLS), playing with the receiver every one of them has.
'use strict';

const tls = require('tls');
const { local } = require('./find.js');

const PORT = 8009, PLAYER = 'CC1AD845', HOME = 'receiver-0';
const CONNECTION = 'urn:x-cast:com.google.cast.tp.connection', BEAT = 'urn:x-cast:com.google.cast.tp.heartbeat';
const RECEIVER = 'urn:x-cast:com.google.cast.receiver', MEDIA = 'urn:x-cast:com.google.cast.media';
const MAX = 4 * 1024 * 1024, WAIT = 8000, EVERY = 5000;

// ---- the messages: fields 1 version, 2 from, 3 to, 4 namespace, 5 kind (0: text), 6 text ----

function varint(n) {
  const out = [];
  while (n > 127) { out.push(n % 128 | 128); n = Math.floor(n / 128); }
  return Buffer.from([...out, n]);
}
const field = (k, s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([k << 3 | 2]), varint(b.length), b]); };
function pack({ from = 'sender-0', to, ns, text }) {
  const b = Buffer.concat([Buffer.from([8, 0]), field(2, from), field(3, to), field(4, ns), Buffer.from([40, 0]), field(6, text)]), head = Buffer.alloc(4);
  head.writeUInt32BE(b.length);
  return Buffer.concat([head, b]);
}
function unpack(b) {
  const got = {};
  let at = 0;
  const num = () => { let n = 0, by = 1; for (;;) { if (at >= b.length || by > 2 ** 49) throw new Error('not a Cast message'); const c = b[at++]; n += (c & 127) * by; if (c < 128) return n; by *= 128; } };
  while (at < b.length) {
    const t = num(), kind = t % 8;
    if (kind === 0) got[t >> 3] = num();
    else if (kind === 2) { const n = num(); if (at + n > b.length) throw new Error('not a Cast message'); got[t >> 3] = b.subarray(at, at += n); }
    else if (kind === 5 || kind === 1) at += kind === 5 ? 4 : 8;
    else throw new Error('not a Cast message');
  }
  const s = (k) => (got[k] && got[k].length ? got[k].toString('utf8') : '');
  return { from: s(2), to: s(3), ns: s(4), text: got[5] ? '' : s(6) };
}
// The messages in a stream of bytes.
function reader(each) {
  let b = Buffer.alloc(0);
  return (chunk) => {
    b = b.length ? Buffer.concat([b, chunk]) : chunk;
    while (b.length >= 4) {
      const n = b.readUInt32BE(0);
      if (n > MAX) throw new Error('The TV said something too long.');
      if (b.length < 4 + n) return;
      const m = b.subarray(4, 4 + n);
      b = b.subarray(4 + n);
      each(unpack(m));
    }
  };
}

// ---- one TV ----

// now: what it says it's doing {state: playing | paused | busy | idle, pos, at, duration, level, muted}. changed() as it says so by itself.
class Cast {
  constructor(tv, changed = () => {}) {
    Object.assign(this, { tv, changed, sock: null, coming: null, beat: null, id: 0, waits: new Map(), app: null, media: null, heard: 0 });
    this.now = { state: 'idle', pos: 0, at: 0, duration: 0, level: 0.5, muted: false };
  }

  open() {
    if (this.sock) return Promise.resolve();
    return this.coming ||= new Promise((resolve, reject) => {
      if (!local(this.tv.host)) throw new Error('That TV isn’t on your network.');
      // A Cast device's certificate is its own: there's no name to check. It only gets the address of what it plays.
      const s = tls.connect({ host: this.tv.host, port: this.tv.port || PORT, rejectUnauthorized: false });
      const late = setTimeout(() => s.destroy(new Error('The TV didn’t answer.')), WAIT);
      let why = null;
      s.on('error', (e) => { why = e; });
      s.on('close', () => { clearTimeout(late); const e = new Error(why && /^The TV/.test(why.message) ? why.message : 'The TV isn’t reachable.'); reject(e); if (this.sock === s) this.drop(e); });
      s.on('secureConnect', () => {
        clearTimeout(late);
        this.sock = s;
        const read = reader((m) => this.got(m));
        s.on('data', (c) => { this.heard = Date.now(); try { read(c); } catch (e) { s.destroy(e); } });
        this.say(HOME, CONNECTION, { type: 'CONNECT' });
        this.heard = Date.now();
        this.beat = setInterval(() => { if (Date.now() - this.heard > EVERY * 4) s.destroy(new Error('The TV went away.')); else this.say(HOME, BEAT, { type: 'PING' }); }, EVERY);
        resolve();
      });
    }).finally(() => { this.coming = null; });
  }

  say(to, ns, o) { if (this.sock) this.sock.write(pack({ to, ns, text: JSON.stringify(o) })); }

  async ask(to, ns, o) {
    await this.open();
    const requestId = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waits.delete(requestId); reject(new Error('The TV didn’t answer.')); }, WAIT);
      this.waits.set(requestId, { resolve, reject, timer });
      this.say(to, ns, { ...o, requestId });
    });
  }

  got({ from, ns, text }) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (ns === BEAT) { if (m.type === 'PING') this.say(from || HOME, BEAT, { type: 'PONG' }); return; }
    if (m.type === 'RECEIVER_STATUS' && m.status) this.home(m.status);
    if (m.type === 'MEDIA_STATUS' && Array.isArray(m.status)) this.playing(m.status[0]);
    if (m.type === 'CLOSE' && this.app && from === this.app.transportId) this.gone();
    const w = this.waits.get(m.requestId);
    if (!w) { this.changed(); return; }
    clearTimeout(w.timer);
    this.waits.delete(m.requestId);
    if (/^(INVALID|LOAD_(FAILED|CANCELLED)|LAUNCH_ERROR)/.test(m.type)) w.reject(Object.assign(new Error(m.type === 'LOAD_FAILED' ? 'The TV can’t play this.' : `The TV refused: ${m.reason || m.type}`), { reason: m.reason }));
    else w.resolve(m);
  }

  home({ volume: v, applications: apps }) {
    if (v && Number.isFinite(v.level)) this.now.level = v.level;
    if (v && typeof v.muted === 'boolean') this.now.muted = v.muted;
    // Another app took the TV, or it was switched off.
    if (this.app && !(Array.isArray(apps) && apps.some((a) => a.transportId === this.app.transportId))) this.gone();
  }
  gone() { this.app = null; this.media = null; this.now.state = 'idle'; }

  playing(s) {
    if (!s) { this.media = null; this.now.state = 'idle'; return; }
    if (s.mediaSessionId != null) this.media = s.mediaSessionId;
    this.now.state = { PLAYING: 'playing', PAUSED: 'paused', BUFFERING: 'busy', LOADING: 'busy' }[s.playerState] || 'idle';
    if (Number.isFinite(s.currentTime)) Object.assign(this.now, { pos: s.currentTime, at: Date.now() });
    if (s.media && Number.isFinite(s.media.duration)) this.now.duration = s.media.duration;
  }

  async load({ url, title, type }) {
    const player = (r) => ((r.status && r.status.applications) || []).find((a) => a.appId === PLAYER && a.transportId);
    const app = player(await this.ask(HOME, RECEIVER, { type: 'GET_STATUS' })) || player(await this.ask(HOME, RECEIVER, { type: 'LAUNCH', appId: PLAYER }));
    if (!app) throw new Error('The TV didn’t start its player.');
    if (!this.app || this.app.transportId !== app.transportId) this.say(app.transportId, CONNECTION, { type: 'CONNECT' });
    this.app = app;
    await this.ask(app.transportId, MEDIA, { type: 'LOAD', autoplay: true, media: { contentId: url, contentType: type, streamType: 'BUFFERED', metadata: { metadataType: 0, title } } });
  }

  async act(o) {
    const send = () => { if (!this.app || this.media == null) throw new Error('Nothing plays on the TV.'); return this.ask(this.app.transportId, MEDIA, { ...o, mediaSessionId: this.media }); };
    try { await send(); } catch (e) {
      if (e.reason !== 'INVALID_MEDIA_SESSION_ID') throw e;
      await this.look(); // it began anew since
      await send();
    }
  }
  play() { return this.act({ type: 'PLAY' }); }
  pause() { return this.act({ type: 'PAUSE' }); }
  seek(s) { return this.act({ type: 'SEEK', currentTime: s }); }
  async volume(v) { await this.ask(HOME, RECEIVER, { type: 'SET_VOLUME', volume: v }); }
  async stop() { const a = this.app; try { if (a && this.sock) await this.ask(HOME, RECEIVER, { type: 'STOP', sessionId: a.sessionId }); } finally { this.close(); } }
  // Asks what it's doing; it says so by itself too, whenever that changes.
  async look() { await (this.app ? this.ask(this.app.transportId, MEDIA, { type: 'GET_STATUS' }) : this.ask(HOME, RECEIVER, { type: 'GET_STATUS' })); }

  drop(e) {
    clearInterval(this.beat);
    this.sock = null;
    this.gone();
    for (const w of this.waits.values()) { clearTimeout(w.timer); w.reject(e); }
    this.waits.clear();
    this.changed(e);
  }
  close() { const s = this.sock; this.changed = () => {}; if (s) { this.drop(new Error('Stopped.')); s.destroy(); } }
}

module.exports = { Cast, PORT, pack, unpack, reader };
