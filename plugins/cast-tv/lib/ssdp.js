// TwinDesk plugins. GPL-3.0, see LICENSE.
// SSDP discovery for DLNA / UPnP MediaRenderer devices and safe device-description XML parsing.
'use strict';

const dgram = require('dgram');
const http = require('http');
const os = require('os');

const SSDP_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const TARGETS = [
  'urn:schemas-upnp-org:device:MediaRenderer:1',
  'urn:schemas-upnp-org:service:AVTransport:1',
];
const MAX_XML_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 4000;

function isPrivateOrLocalIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host || ''));
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return false;
  return a === 10
    || a === 127
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 169 && b === 254);
}

function unescapeXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return c >= 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => { const c = parseInt(h, 16); return c >= 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; })
    .replace(/&amp;/g, '&');
}

function tagText(xml, name) {
  const re = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${name}>`, 'i');
  const m = re.exec(xml);
  return m ? unescapeXml(m[1].trim()) : '';
}

function serviceControlUrl(xml, serviceType, baseUrl) {
  const blocks = xml.match(/<(?:[\w-]+:)?service\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?service>/gi) || [];
  for (const b of blocks) {
    const type = tagText(b, 'serviceType');
    if (!type || !type.toLowerCase().startsWith(serviceType.toLowerCase())) continue;
    const raw = tagText(b, 'controlURL');
    if (!raw) continue;
    try {
      const u = new URL(raw, baseUrl);
      if (u.origin !== baseUrl.origin || (u.protocol !== 'http:' && u.protocol !== 'https:')) continue;
      return u.href;
    } catch (_) {
      continue;
    }
  }
  return '';
}

function parseDeviceDescription(xml, location) {
  const base = new URL(location);
  const urlBase = tagText(xml, 'URLBase');
  let resolveBase = base;
  if (urlBase) {
    try {
      const u = new URL(urlBase);
      if (u.origin === base.origin) resolveBase = u;
    } catch (_) { /* ignore invalid URLBase */ }
  }
  const avTransport = serviceControlUrl(xml, 'urn:schemas-upnp-org:service:AVTransport:', resolveBase);
  if (!avTransport) return null;
  const renderingControl = serviceControlUrl(xml, 'urn:schemas-upnp-org:service:RenderingControl:', resolveBase);
  const friendlyName = tagText(xml, 'friendlyName') || base.hostname;
  const manufacturer = tagText(xml, 'manufacturer');
  const modelName = tagText(xml, 'modelName');
  const udn = tagText(xml, 'UDN') || location;
  return {
    id: udn,
    kind: 'dlna',
    name: friendlyName.slice(0, 80),
    manufacturer: manufacturer.slice(0, 60),
    model: modelName.slice(0, 60),
    host: base.hostname,
    port: Number(base.port) || 80,
    location,
    avTransport,
    renderingControl,
  };
}

function parseHeaders(msg) {
  const out = {};
  const lines = String(msg).split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const idx = lines[i].indexOf(':');
    if (idx <= 0) continue;
    out[lines[i].slice(0, idx).trim().toLowerCase()] = lines[i].slice(idx + 1).trim();
  }
  return out;
}

function fetchXml(location, timeoutMs = FETCH_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(location); } catch (_) { return reject(new Error('Invalid SSDP location URL')); }
    if (u.protocol !== 'http:' || !isPrivateOrLocalIpv4(u.hostname)) {
      return reject(new Error('Refused non-local SSDP location'));
    }
    const req = http.get(u, { timeout: timeoutMs, headers: { Accept: 'text/xml, application/xml' } }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_XML_BYTES) {
          req.destroy(new Error('Device description too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('timeout', () => req.destroy(new Error('Timed out fetching device description')));
    req.on('error', reject);
  });
}

function localIpv4s() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
    }
  }
  return out;
}

// One-shot SSDP M-SEARCH. Sends nothing outside the discovery window and closes its socket when done.
function discover({ timeoutMs = 2500, addr = SSDP_ADDR, port = SSDP_PORT, nets = localIpv4s, fetch = fetchXml, onDevice = () => {}, log = () => {}, signal } = {}) {
  return new Promise((resolve) => {
    const found = new Map();
    const seenLoc = new Set();
    const pending = [];
    let closed = false;
    let sock = null;
    let timer = null;

    const finish = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', finish);
      try { if (sock) sock.close(); } catch (_) { /* already closed */ }
      Promise.allSettled(pending).then(() => resolve([...found.values()]));
    };

    if (signal && signal.aborted) return finish();
    if (signal) signal.addEventListener('abort', finish, { once: true });

    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch (_) {
      return finish();
    }
    sock.on('error', (e) => { log(`ssdp: ${e.code || e.message}`); finish(); });
    sock.on('message', (buf) => {
      const h = parseHeaders(buf.toString('utf8'));
      const loc = h.location;
      if (!loc || seenLoc.has(loc)) return;
      seenLoc.add(loc);
      const p = fetch(loc).then((xml) => {
        const d = parseDeviceDescription(xml, loc);
        if (!d || found.has(d.id)) return;
        found.set(d.id, d);
        onDevice(d);
      }).catch(() => { /* ignore non-DLNA or unreachable devices */ });
      pending.push(p);
    });

    sock.bind(0, '0.0.0.0', () => {
      if (closed) return;
      const sendSearch = (iface) => {
        if (closed) return;
        try { if (iface) sock.setMulticastInterface(iface); } catch (_) { /* fallback to default route */ }
        for (const st of TARGETS) {
          const msg = Buffer.from([
            'M-SEARCH * HTTP/1.1',
            `HOST: ${addr}:${port}`,
            'MAN: "ssdp:discover"',
            `MX: ${Math.max(1, Math.min(3, Math.ceil(timeoutMs / 1000) - 1))}`,
            `ST: ${st}`,
            '', '',
          ].join('\r\n'));
          try { sock.send(msg, port, addr, (e) => { if (e) log(`ssdp send ${iface || 'any'}: ${e.code || e.message}`); }); } catch (e) { log(`ssdp send ${iface || 'any'}: ${e.code || e.message}`); }
        }
      };
      const ifaces = nets();
      if (ifaces.length) for (const ip of ifaces) sendSearch(ip);
      else sendSearch('');
      timer = setTimeout(finish, timeoutMs);
      if (timer.unref) timer.unref();
    });
  });
}

module.exports = {
  SSDP_ADDR,
  SSDP_PORT,
  isPrivateOrLocalIpv4,
  unescapeXml,
  tagText,
  parseDeviceDescription,
  parseHeaders,
  fetchXml,
  discover,
};
