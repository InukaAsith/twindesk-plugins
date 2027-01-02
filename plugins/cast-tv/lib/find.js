// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE. By hardiksethi22.
// The TVs and speakers on this network: asked once, when you press Find. Google Cast answers over mDNS, DLNA over SSDP.
'use strict';

const dgram = require('dgram');
const http = require('http');
const os = require('os');

const MDNS = { addr: '224.0.0.251', port: 5353 };
const SSDP = { addr: '239.255.255.250', port: 1900 };
const CAST = '_googlecast._tcp.local';
const RENDERERS = ['urn:schemas-upnp-org:device:MediaRenderer:1', 'urn:schemas-upnp-org:service:AVTransport:1'];
const MAX_XML = 256 * 1024;

// Nothing outside your own network is ever asked, whatever an answer says.
function local(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host || ''));
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

const addresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && (a.family === 'IPv4' || a.family === 4));
const mine = () => addresses().filter((a) => !a.internal).map((a) => a.address);

// ---- mDNS ----

function query() {
  const name = Buffer.concat(CAST.split('.').map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)])));
  return Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), name, Buffer.from([0, 0, 12, 0, 1])]); // one question: PTR, IN
}

// A name, which may end in a pointer to an earlier one: [name, where it ends].
function name(b, at) {
  const out = [];
  let end = -1;
  for (let i = 0; i < 64 && at < b.length; i++) {
    const n = b[at];
    if (!n) { at++; break; }
    if (n >= 0xc0) {
      if (at + 1 >= b.length) break;
      if (end < 0) end = at + 2;
      at = (n & 0x3f) << 8 | b[at + 1];
    } else {
      if (n > 63 || at + 1 + n > b.length) break;
      out.push(b.toString('utf8', at + 1, at + 1 + n));
      at += 1 + n;
    }
  }
  return [out.join('.'), end < 0 ? at : end];
}

function txt(b, at, len) {
  const out = {};
  for (const end = at + len; at < end;) {
    const n = b[at++];
    if (!n || at + n > end) break;
    const s = b.toString('utf8', at, at + n), i = s.indexOf('=');
    if (i > 0) out[s.slice(0, i).toLowerCase()] = s.slice(i + 1);
    at += n;
  }
  return out;
}

function castTvs(b, from) {
  if (b.length < 12) return [];
  let at = 12;
  for (let i = b.readUInt16BE(4); i > 0; i--) { at = name(b, at)[1] + 4; if (at > b.length) return []; }
  const found = new Set(), places = new Map(), says = new Map(), hosts = new Map();
  for (let i = b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10); i > 0; i--) {
    const [n, o] = name(b, at);
    if (o + 10 > b.length) break;
    const type = b.readUInt16BE(o), len = b.readUInt16BE(o + 8), d = o + 10;
    if (d + len > b.length) break;
    if (type === 12 && n.toLowerCase() === CAST) found.add(name(b, d)[0]);
    else if (type === 33 && len > 6) places.set(n, { port: b.readUInt16BE(d + 4), host: name(b, d + 6)[0].toLowerCase() });
    else if (type === 16) says.set(n, txt(b, d, len));
    else if (type === 1 && len === 4) hosts.set(n.toLowerCase(), [...(hosts.get(n.toLowerCase()) || []), [...b.subarray(d, d + 4)].join('.')]);
    at = d + len;
  }
  return [...found].map((n) => {
    const p = places.get(n), t = says.get(n) || {}, ips = p ? hosts.get(p.host) || [] : [];
    const host = ips.includes(from) ? from : ips[0] || from;
    return p && p.port && local(host) && { id: `cast:${t.id || `${host}:${p.port}`}`, kind: 'cast', name: (t.fn || n.slice(0, -CAST.length - 1) || host).slice(0, 80), about: (t.md || '').slice(0, 60), host, port: p.port };
  }).filter(Boolean);
}

// ---- SSDP ----

const unescape = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(lt|gt|quot|apos|amp));/gi, (_, d, x, n) => {
  if (n) return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n.toLowerCase()];
  const c = d ? Number(d) : parseInt(x, 16);
  return c <= 0x10ffff ? String.fromCodePoint(c) : '';
});
// What one tag holds, whatever its namespace.
function tag(xml, n) {
  const m = new RegExp(`<(?:[\\w-]+:)?${n}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${n}>`, 'i').exec(xml);
  return m ? unescape(m[1].trim()) : '';
}

// A TV's description of itself. Its addresses must be its own.
function dlnaTv(xml, from) {
  const home = new URL(from);
  let base = home;
  try { const u = new URL(tag(xml, 'URLBase')); if (u.origin === home.origin) base = u; } catch { /* it says none */ }
  const control = (type) => {
    for (const s of xml.match(/<(?:[\w-]+:)?service\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?service>/gi) || []) {
      const at = tag(s, 'controlURL');
      if (!at || !tag(s, 'serviceType').toLowerCase().startsWith(`urn:schemas-upnp-org:service:${type}:`)) continue;
      try { const u = new URL(at, base); if (u.origin === home.origin) return u.href; } catch { /* not an address */ }
    }
    return '';
  };
  const play = control('avtransport');
  return play && { id: tag(xml, 'UDN') || from, kind: 'dlna', name: (tag(xml, 'friendlyName') || home.hostname).slice(0, 80), about: [tag(xml, 'manufacturer'), tag(xml, 'modelName')].filter(Boolean).join(' ').slice(0, 60), host: home.hostname, play, sound: control('renderingcontrol') };
}

const get = (url) => new Promise((resolve, reject) => {
  const u = new URL(url);
  if (u.protocol !== 'http:' || !local(u.hostname)) throw new Error('not on this network');
  const req = http.get(u, { timeout: 4000 }, (res) => {
    const parts = [];
    let size = 0;
    res.on('data', (c) => { size += c.length; if (size > MAX_XML) req.destroy(new Error('too long')); else parts.push(c); });
    res.on('end', () => (res.statusCode === 200 ? resolve(Buffer.concat(parts).toString('utf8')) : reject(new Error(`HTTP ${res.statusCode}`))));
  });
  req.on('timeout', () => req.destroy(new Error('no answer')));
  req.on('error', reject);
});

// ---- both ----

// Asks on every network this computer is on, listens for `ms`, and closes everything. found(tv) as each answers.
// → {stop(), done: a promise of the errors' codes}. `to`: for the tests.
function find({ ms, found, to = {} }) {
  const sockets = [], errors = new Set(), busy = [], seen = new Set();
  const { ips = mine(), mdns = MDNS, ssdp = SSDP } = to;
  let timer, end, over = false;
  const done = new Promise((r) => { end = r; });
  const stop = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    for (const s of sockets) try { s.close(); } catch { /* it is */ }
    Promise.allSettled(busy).then(() => end([...errors]));
  };
  const oops = (e) => errors.add((e && e.code) || String(e));
  const ask = (ip, { addr, port }, messages, heard) => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sockets.push(s);
    s.on('error', oops);
    s.on('message', (b, r) => { try { heard(b, r.address); } catch (e) { oops(e); } });
    s.bind(0, ip, () => {
      if (over) return;
      try { s.setMulticastInterface(ip); } catch { /* the system's own way out */ }
      for (const m of messages) s.send(m, port, addr, (e) => { if (e) oops(e); });
    });
  };
  // Most answer the one who asked; some answer everyone, at mDNS's own port.
  const everyone = () => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sockets.push(s);
    s.on('error', () => { /* taken by a program that doesn't share it */ });
    s.on('message', (b, r) => { try { castTvs(b, r.address).forEach(found); } catch { /* not one of these */ } });
    s.bind(MDNS.port, '0.0.0.0', () => { if (!over) for (const ip of ips) try { s.addMembership(MDNS.addr, ip); } catch { /* not on that network */ } });
  };
  if (mdns === MDNS) everyone();
  const search = RENDERERS.map((st) => Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: ${SSDP.addr}:${SSDP.port}\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${st}\r\n\r\n`));
  for (const ip of ips) {
    ask(ip, mdns, [query()], (b, from) => castTvs(b, from).forEach(found));
    ask(ip, ssdp, search, (b) => {
      const at = (/^location:\s*(\S+)/im.exec(b.toString('utf8')) || [])[1];
      if (!at || seen.has(at)) return;
      seen.add(at);
      busy.push(get(at).then((xml) => { const tv = dlnaTv(xml, at); if (tv) found(tv); }).catch(() => { /* not a TV, or it has gone */ }));
    });
  }
  timer = setTimeout(stop, ms);
  return { stop, done };
}

module.exports = { find, local, addresses, castTvs, dlnaTv, tag };
