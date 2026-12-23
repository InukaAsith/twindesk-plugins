// TwinDesk plugins. GPL-3.0, see LICENSE.
// Finding devices: LocalSend's multicast announcement and its answers, and, only when the person presses Search, asking
// every address of the local networks. There is no timer that looks for devices.
//   new Discovery({udp, me(announce), seen(device), answers(), log})
//     udp {bind, port, group, nets()}   answers(): whether others' announcements are answered (receiving is on)
'use strict';

const dgram = require('dgram');
const net = require('net');
const os = require('os');
const Proto = require('./proto.js');
const { Client, fail } = require('./client.js');

const AGAIN = [0, 500, 2000]; // the announcement: datagrams get lost
const SCAN_AT_ONCE = 50;
const SCAN_MS = 1000;
const MAX_NETS = 6;

// This computer's own IPv4 networks.
function networks() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push({ address: a.address, netmask: a.netmask });
  return out.slice(0, MAX_NETS);
}
const isMulticast = (g) => /^2(2[4-9]|3\d)\./.test(g);

// The other addresses of a network, at most the 254 around ours.
function hosts({ address, netmask }) {
  const n = (ip) => ip.split('.').reduce((v, x) => v * 256 + Number(x), 0);
  const me = n(address);
  const size = Math.min(256, 2 ** 32 - n(netmask || '255.255.255.0'));
  const first = me - (me % size);
  const out = [];
  for (let i = first + 1; i < first + size - 1; i++) if (i !== me) out.push([24, 16, 8, 0].map((s) => Math.floor(i / 2 ** s) % 256).join('.'));
  return out;
}

// Introduces this computer to an address → the device there, its fingerprint the certificate's own. Throws what went wrong.
async function contact({ host, port, protocol, me, fp = '', connectMs, signal }) {
  let last = null;
  for (const p of protocol ? [protocol] : ['https', 'http']) {
    const c = new Client({ host, port, protocol: p, fp, connectMs });
    try {
      let r = await c.request('POST', '/api/localsend/v2/register', { json: me, idle: 4000, signal });
      let old = false;
      if (r.status === 404 || r.status === 405) { old = true; r = await c.request('GET', `/api/localsend/v1/info?fingerprint=${encodeURIComponent(me.fingerprint)}`, { idle: 4000, signal }); }
      const d = r.status === 200 && Proto.info(r.json);
      if (!d) throw fail('NOTLS', 'It isn’t a LocalSend device');
      return { ...d, version: old ? '1.0' : d.version, host, port, protocol: p, fp: p === 'https' ? c.cert : d.fp };
    } catch (e) {
      last = e;
      if (['ETIMEDOUT', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'FINGERPRINT', 'ABORT'].includes(e.code)) break; // http won't do better
    } finally { c.close(); }
  }
  throw last;
}

class Discovery {
  constructor(o) { Object.assign(this, o); this.socket = null; this.joined = new Set(); this.timers = new Set(); this.answered = new Map(); this.scan = null; this.deaf = ''; }

  // Hears announcements. Another program on the same port is fine; if it won't share it, this one still announces, and
  // others answer over HTTP.
  async start() {
    const open = (port) => new Promise((resolve, reject) => {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.once('error', (e) => { try { s.close(); } catch (_) { /* never opened */ } reject(e); });
      s.bind(port, this.udp.bind, () => { s.removeAllListeners('error'); s.on('error', (e) => this.log(`udp: ${e.message}`)); resolve(s); });
    });
    this.deaf = '';
    try { this.socket = await open(this.udp.port); } catch (e) {
      this.deaf = e.code || e.message;
      try { this.socket = await open(0); } catch (_) { return; } // no network at all: Search and addresses still work
    }
    this.socket.on('message', (b, from) => this._hear(b, from));
    this.join();
  }

  stop() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.scan) this.scan.abort();
    this.scan = null;
    if (this.socket) this.socket.close();
    this.socket = null;
    this.joined.clear();
    this.answered.clear();
  }

  // On every network there is now → whether one is new.
  join() {
    if (!this.socket) return false;
    const now = new Set(this.udp.nets().map((n) => n.address));
    let fresh = false;
    for (const a of now) {
      if (this.joined.has(a)) continue;
      fresh = true;
      if (isMulticast(this.udp.group)) try { this.socket.addMembership(this.udp.group, a); } catch (e) { if (e.code !== 'EADDRINUSE') this.log(`multicast on ${a}: ${e.code}`); }
    }
    this.joined = now;
    return fresh;
  }

  announce() {
    for (const ms of AGAIN) {
      const t = setTimeout(() => { this.timers.delete(t); this._say(true); }, ms);
      this.timers.add(t);
    }
  }

  async _say(announce) {
    const s = this.socket;
    // v1 devices know "announcement".
    const data = Buffer.from(JSON.stringify({ ...this.me(), announce, announcement: announce }));
    for (const a of isMulticast(this.udp.group) ? [...this.joined] : ['']) {
      if (this.socket !== s || !s) return;
      try {
        if (a) s.setMulticastInterface(a);
        await new Promise((r) => { s.send(data, this.udp.to || this.udp.port, this.udp.group, () => r()); });
      } catch (_) { /* that network went away */ }
    }
  }

  _hear(b, from) {
    if (b.length > 4096) return;
    let v;
    try { v = JSON.parse(b.toString('utf8')); } catch (_) { return; }
    const d = Proto.info(v);
    if (!d || !d.fp || d.fp === Proto.print(this.me().fingerprint)) return; // this computer's own
    d.host = from.address;
    this.seen(d);
    if ((v.announce !== true && v.announcement !== true) || !this.answers()) return;
    const last = this.answered.get(d.host) || 0; // three announcements are one
    if (Date.now() - last < 5000) return;
    this.answered.delete(d.host);
    this.answered.set(d.host, Date.now());
    if (this.answered.size > 200) this.answered.delete(this.answered.keys().next().value);
    const c = new Client({ host: d.host, port: d.port, protocol: d.protocol, connectMs: 3000 });
    c.request('POST', `/api/localsend/v${Proto.isV1(d) ? 1 : 2}/register`, { json: this.me(), idle: 4000 })
      .then((r) => { if (r.status !== 200) throw new Error(`status ${r.status}`); })
      .catch(() => this._say(false)) // the protocol's fallback
      .finally(() => c.close());
  }

  // Search: every address of this computer's networks. onStep() as it goes.
  async search(port = Proto.PORT) {
    if (this.scan) return;
    const stop = this.scan = new AbortController();
    const all = [...new Set(this.udp.nets().flatMap(hosts))];
    const me = this.me();
    const one = async () => {
      while (all.length && !stop.signal.aborted) {
        const host = all.shift();
        // A bare connection first: nearly every address has nothing there.
        if (!await reachable(host, port, stop.signal)) continue;
        try { const d = await contact({ host, port, me, connectMs: 3000, signal: stop.signal }); if (d.fp !== me.fingerprint) this.seen(d); } catch (_) { /* something else */ }
      }
    };
    await Promise.all(Array.from({ length: SCAN_AT_ONCE }, one));
    if (this.scan === stop) this.scan = null;
  }
}

function reachable(host, port, signal) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const end = (v) => { clearTimeout(t); signal.removeEventListener('abort', no); s.destroy(); resolve(v); };
    const no = () => end(false);
    const t = setTimeout(no, SCAN_MS);
    signal.addEventListener('abort', no, { once: true });
    s.once('connect', () => end(true));
    s.on('error', no);
  });
}

module.exports = { Discovery, contact, networks, hosts };
