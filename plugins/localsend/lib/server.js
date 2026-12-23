// TwinDesk plugins. GPL-3.0, see LICENSE.
// The receiving side of the LocalSend protocol: who may ask, one session at a time, its tokens, its files. The person's
// answer comes from o.ask(). Everything here is reachable by anyone on the network, so every request is checked and counted.
//   new Receiver({on(), pin(), dir(), me(), seen(device), ask(request) → {ids} | null, message(who, text), changed(), done(session), share(), log})
//     request {id, who: info, ip, files, gone: AbortSignal}   me(): what register and info answer
//   .handle(req, res)   for https.createServer;  .cancel()  the person stops it;  .stop()
'use strict';

const crypto = require('crypto');
const Proto = require('./proto.js');
const { Saver, free, SPARE } = require('./save.js');

const WINDOW = 60 * 1000;
const ASKS = 12; // requests of one address in a minute
const PIN_TRIES = 5; // wrong ones of one address, and 20 of all, then five minutes of 429
const PIN_ALL = 20;
const PIN_WAIT = 5 * 60 * 1000;
const IDLE = 60 * 1000; // a session nobody sends to
const IDLE_FAILED = 15 * 1000; // only failed files are left
const STALL = 60 * 1000;

const ipOf = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
const token = () => crypto.randomBytes(16).toString('hex');
const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

// What came from an address lately.
class Counter {
  constructor(ms) { this.ms = ms; this.all = new Map(); }
  list(k) {
    const now = Date.now();
    const l = (this.all.get(k) || []).filter((t) => now - t < this.ms);
    if (l.length) this.all.set(k, l); else this.all.delete(k);
    return l;
  }
  add(k) { const l = this.list(k); l.push(Date.now()); this.all.set(k, l.slice(-200)); if (this.all.size > 1000) this.all.delete(this.all.keys().next().value); return l.length; }
}

// Wrong PINs, for receiving and sharing alike. → 0, or the status to answer
class PinGate {
  constructor() { this.wrong = new Counter(PIN_WAIT); }
  check(pin, given, ip) {
    if (!pin) return 0;
    if (this.wrong.list(ip).length >= PIN_TRIES || this.wrong.list('*').length >= PIN_ALL) return 429;
    if (given && same(pin, given)) return 0;
    if (given) { this.wrong.add(ip); this.wrong.add('*'); } // none given is only the first question
    return 401;
  }
}

function answer(res, status, json) {
  if (res.headersSent || res.destroyed) return;
  const body = json === undefined ? '' : JSON.stringify(json);
  const more = !res.req.complete; // the rest of what it sends isn't wanted
  res.writeHead(status, { 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(more ? { Connection: 'close' } : {}) });
  res.end(body);
  if (more) { const t = setTimeout(() => res.req.destroy(), 500); t.unref(); }
}
const say = (res, status, message) => answer(res, status, { message });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let n = 0;
    const t = setTimeout(() => reject(new Error('too slow')), 15000);
    const end = (fn, v) => { clearTimeout(t); fn(v); };
    req.on('data', (c) => { n += c.length; if (n > Proto.MAX_BODY) { req.pause(); end(reject, new Error('too large')); } else parts.push(c); });
    req.on('end', () => { try { end(resolve, JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (_) { end(reject, new Error('not JSON')); } });
    req.on('error', (e) => end(reject, e));
    req.on('close', () => end(reject, new Error('closed')));
  });
}

class Receiver {
  constructor(o) {
    this.o = o;
    this.asks = new Counter(WINDOW);
    this.gate = new PinGate();
    this.pending = null; // the question the person is looking at: {ip, gone: AbortController}
    this.session = null;
  }

  async handle(req, res) {
    res.on('error', () => {});
    req.on('error', () => {});
    let url;
    try { url = new URL(req.url, 'http://x'); } catch (_) { return say(res, 400, 'Bad request'); }
    const m = /^\/api\/localsend\/v([12])\/([a-z-]{1,30})$/.exec(url.pathname);
    const q = url.searchParams, ip = ipOf(req);
    const v = m && Number(m[1]);
    const what = m ? `${req.method} ${m[2]}` : '';
    try {
      if (what === 'GET info') return answer(res, 200, this.o.me());
      if (what === 'POST register') {
        if (this.asks.add(`r${ip}`) > 60) return say(res, 429, 'Too many requests');
        const d = Proto.info(await readBody(req));
        if (!d) return say(res, 400, 'Invalid body');
        this.o.seen({ ...d, host: ip });
        return answer(res, 200, this.o.me());
      }
      if (what === (v === 1 ? 'POST send-request' : 'POST prepare-upload')) return await this._prepare(req, res, q, ip, v);
      if (what === (v === 1 ? 'POST send' : 'POST upload')) return await this._upload(req, res, q, ip, v);
      if (what === 'POST cancel') return this._cancel(res, q, ip, v);
      const share = this.o.share();
      if (share && v === 2 && share.api(what, req, res, q, ip)) return undefined;
      return say(res, 404, 'Not found');
    } catch (e) {
      this.o.log(`request: ${e.message}`);
      return say(res, 500, 'Unknown error');
    }
  }

  async _prepare(req, res, q, ip, v) {
    if (!this.o.on()) return say(res, 403, 'Receiving is off');
    if (this.asks.add(ip) > ASKS) return say(res, 429, 'Too many requests');
    const pin = this.gate.check(this.o.pin(), q.get('pin') || '', ip);
    if (pin) return say(res, pin, pin === 401 ? (q.get('pin') ? 'Invalid PIN' : 'PIN required') : 'Too many requests');
    let who, files;
    try {
      const b = await readBody(req);
      who = Proto.info(b && b.info);
      if (!who) throw new Error('info');
      files = Proto.files(b.files);
    } catch (e) { return say(res, 400, `Invalid body: ${e.message}`); }
    if (v === 1) who.version = '1.0';
    const text = Proto.message(files);
    if (text) { this.o.message({ ...who, host: ip }, text); return answer(res, 204); }

    // What only waits for a repeat of failed files gives way to a new request of the same device.
    if (this.session && this.session.ip === ip && !this.session.busy && ![...this.session.files.values()].some((f) => f.state === 'wait')) this._end('failed');
    if (this.pending || this.session) return say(res, 409, 'Blocked by another session');
    const gone = new AbortController();
    this.pending = { ip, gone };
    const left = () => { if (!res.writableEnded) gone.abort(); };
    res.on('close', left);
    let ids = null, saver = null, why = '';
    try {
      const dir = this.o.dir();
      const total = files.reduce((n, f) => n + f.size, 0);
      if (total + SPARE > await free(dir)) why = 'Not enough space';
      const a = await this.o.ask({ who, ip, files, total, why, gone: gone.signal });
      if (a && !why && !gone.signal.aborted && this.o.on()) { ids = new Set(a.ids); saver = new Saver(dir); }
    } finally { this.pending = null; }
    if (gone.signal.aborted) return res.destroy();
    if (why) return say(res, 500, why);
    const chosen = ids ? files.filter((f) => ids.has(f.id)) : [];
    if (!chosen.length) return say(res, 403, 'Rejected');
    const s = { id: token(), v, ip, who, saver, busy: 0, at: Date.now(), got: 0, total: chosen.reduce((n, f) => n + f.size, 0), stop: new AbortController(), paths: [], state: 'on', timer: null, files: new Map(chosen.map((f) => [f.id, { ...f, preview: '', token: token(), state: 'wait' }])) };
    this.session = s;
    this._arm();
    this.o.changed();
    const tokens = Object.fromEntries([...s.files].map(([id, f]) => [id, f.token]));
    return answer(res, 200, v === 1 ? tokens : { sessionId: s.id, files: tokens });
  }

  // A session without anything on its way ends by itself.
  _arm() {
    const s = this.session;
    clearTimeout(s.timer);
    if (s.busy) return;
    const states = [...s.files.values()].map((f) => f.state);
    if (states.every((x) => x === 'done')) return this._end('done');
    s.timer = setTimeout(() => { if (this.session === s) this._end('failed'); }, states.includes('wait') ? IDLE : IDLE_FAILED);
    s.timer.unref();
  }

  _end(state) {
    const s = this.session;
    this.session = null;
    clearTimeout(s.timer);
    s.state = state;
    if (state !== 'done') s.stop.abort();
    this.o.done(s);
    this.o.changed();
  }

  async _upload(req, res, q, ip, v) {
    const id = q.get('fileId'), tok = q.get('token');
    if (!id || !tok || (v === 2 && !q.get('sessionId'))) return say(res, 400, 'Missing parameters');
    const s = this.session;
    const f = s && s.v === v && s.ip === ip && (v === 1 || same(s.id, q.get('sessionId'))) ? s.files.get(id) : null;
    if (!f || !same(f.token, tok) || f.state === 'done') return say(res, 403, 'Invalid token or IP address');
    if (f.state === 'busy') return say(res, 409, 'Already on its way');
    const len = req.headers['content-length'];
    if (len !== undefined && Number(len) !== f.size) return say(res, 400, 'Not the size it said');
    f.state = 'busy';
    s.busy++;
    clearTimeout(s.timer);
    req.setTimeout(STALL, () => req.destroy(new Error('stalled')));
    let mine = 0, status = 200, message = '';
    try {
      const p = await s.saver.save(req, f, (n) => { mine += n; s.got += n; }, s.stop.signal);
      f.state = 'done';
      s.paths.push(p);
    } catch (e) {
      f.state = 'failed';
      s.got -= mine;
      const stopped = s.stop.signal.aborted;
      f.why = stopped ? 'Stopped' : { HASH: 'Arrived damaged', SIZE: 'Not the size it said', ENOSPC: 'Not enough space' }[e.code] || 'The connection was lost';
      [status, message] = stopped ? [403, 'Cancelled'] : e.code === 'HASH' ? [422, 'Checksum mismatch'] : e.code === 'SIZE' ? [400, 'Not the size it said'] : [500, f.why];
      if (!stopped) this.o.log(`${f.why} (${e.code || e.message})`);
    }
    s.busy--;
    if (message) say(res, status, message); else answer(res, 200);
    if (this.session === s) { this._arm(); this.o.changed(); }
    return undefined;
  }

  // The sender stops: with its session, or while the person is still being asked, when it has none to name.
  _cancel(res, q, ip, v) {
    const s = this.session, id = q.get('sessionId') || '';
    if (s && s.ip === ip && s.v === v && (v === 1 || same(s.id, id))) this._end('cancelled');
    else if (this.pending && this.pending.ip === ip && !id) this.pending.gone.abort();
    else if (!(id && this.o.cancelled && this.o.cancelled(id, ip))) return say(res, 403, 'No such session');
    return answer(res, 200);
  }

  cancel() { if (this.session) this._end('stopped'); }
  stop() { if (this.pending) this.pending.gone.abort(); this.cancel(); }
}

module.exports = { Receiver, PinGate, ipOf, answer, say, token };
