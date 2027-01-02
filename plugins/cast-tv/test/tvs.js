// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE.
// Two made-up TVs on this computer, a Google Cast one (real TLS) and a DLNA one. They fetch what they're told to play, as TVs do.
// On its own (node test/tvs.js) it prints where they are and stays. Needs openssl, for the certificate.
'use strict';

const cp = require('child_process');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const tls = require('tls');
const { pack, reader } = require('../lib/cast.js');

const fetch = (url, range) => new Promise((resolve, reject) => http.get(url, { headers: range ? { Range: range } : {} }, (r) => { const b = []; r.on('data', (c) => b.push(c)); r.on('end', () => resolve({ code: r.statusCode, type: r.headers['content-type'], range: r.headers['content-range'], body: Buffer.concat(b) })); }).on('error', reject));

async function castTv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-tv-'));
  cp.execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=tv', '-keyout', 'k', '-out', 'c'], { cwd: dir, stdio: 'ignore' });
  const tv = { said: [], refuse: '', session: 7, media: null, app: null, volume: { level: 0.4, muted: false }, sockets: new Set() };
  const server = tls.createServer({ key: fs.readFileSync(path.join(dir, 'k')), cert: fs.readFileSync(path.join(dir, 'c')) }, (s) => {
    tv.sockets.add(s);
    s.on('close', () => tv.sockets.delete(s)); s.on('error', () => {});
    const say = (from, ns, o) => s.write(pack({ from, to: 'sender-0', ns, text: JSON.stringify(o) }));
    tv.say = say;
    const R = 'urn:x-cast:com.google.cast.receiver', M = 'urn:x-cast:com.google.cast.media', B = 'urn:x-cast:com.google.cast.tp.heartbeat';
    const home = (requestId) => say('receiver-0', R, { type: 'RECEIVER_STATUS', requestId, status: { volume: tv.volume, applications: tv.app ? [tv.app] : [] } });
    const playing = (requestId) => say('web-1', M, { type: 'MEDIA_STATUS', requestId, status: tv.media ? [tv.media] : [] });
    tv.home = () => home(0); tv.playing = () => playing(0);
    say('receiver-0', B, { type: 'PING' });
    s.on('data', reader(({ to, ns, text }) => {
      const m = JSON.parse(text);
      tv.said.push(m.type);
      if (ns === R) {
        if (m.type === 'LAUNCH') tv.app = { appId: m.appId, transportId: 'web-1', sessionId: 's1' };
        if (m.type === 'STOP') { tv.app = null; tv.media = null; }
        if (m.type === 'SET_VOLUME') Object.assign(tv.volume, m.volume);
        home(m.requestId);
      } else if (ns === M && to === 'web-1') {
        if (m.type === 'LOAD') {
          if (tv.refuse) { say('web-1', M, { type: tv.refuse, requestId: m.requestId }); return; }
          tv.loaded = m.media;
          tv.media = { mediaSessionId: tv.session, playerState: 'PLAYING', currentTime: 0, media: { duration: 120.5 } };
        } else if (m.type !== 'GET_STATUS') {
          if (!tv.media || m.mediaSessionId !== tv.media.mediaSessionId) { say('web-1', M, { type: 'INVALID_REQUEST', reason: 'INVALID_MEDIA_SESSION_ID', requestId: m.requestId }); return; }
          if (m.type === 'PAUSE') tv.media.playerState = 'PAUSED';
          if (m.type === 'PLAY') tv.media.playerState = 'PLAYING';
          if (m.type === 'SEEK') tv.media.currentTime = m.currentTime;
        }
        playing(m.requestId);
      }
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  tv.port = server.address().port;
  // Its mDNS answer: PTR, SRV, TXT, A.
  const name = (s) => Buffer.concat([...s.split('|').map((x) => Buffer.concat([Buffer.from([Buffer.byteLength(x)]), Buffer.from(x)])), Buffer.from([0])]);
  const rec = (n, type, d) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(1, 2); h.writeUInt16BE(d.length, 8); return Buffer.concat([name(n), h, d]); };
  const num = (...n) => Buffer.concat(n.map((x) => { const b = Buffer.alloc(2); b.writeUInt16BE(x); return b; }));
  const me = 'Example-abc|_googlecast|_tcp|local', texts = Buffer.concat(['id=abc', 'fn=Bedroom TV é', 'md=Chromecast'].map((t) => Buffer.concat([Buffer.from([Buffer.byteLength(t)]), Buffer.from(t)])));
  const answer = Buffer.concat([num(0, 0x8400, 0, 1, 0, 3), rec('_googlecast|_tcp|local', 12, name(me)), rec(me, 33, Buffer.concat([num(0, 0, tv.port), name('abc|local')])), rec(me, 16, texts), rec('abc|local', 1, Buffer.from([127, 0, 0, 1]))]);
  const u = dgram.createSocket('udp4');
  u.on('message', (b, r) => { tv.asked = b; u.send(answer, r.port, r.address); });
  await new Promise((r) => u.bind(0, '127.0.0.1', r));
  tv.udp = u.address().port;
  tv.close = () => { u.close(); for (const s of tv.sockets) s.destroy(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return tv;
}

async function dlnaTv() {
  const tv = { said: [], state: 'NO_MEDIA_PRESENT', at: '00:00:00', volume: 30, mute: 0, refuse: false };
  const server = http.createServer((q, s) => {
    const b = [];
    q.on('data', (c) => b.push(c));
    q.on('end', () => {
      if (q.url === '/tv.xml') {
        s.end(`<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>Living Room &amp; Bar</friendlyName><manufacturer>Example</manufacturer><modelName>One</modelName><UDN>uuid:1</UDN><serviceList>
          <service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/play</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/sound</controlURL></service></serviceList></device></root>`);
        return;
      }
      const xml = Buffer.concat(b).toString(), action = /#(\w+)"/.exec(q.headers.soapaction)[1], of = (t) => (new RegExp(`<${t}>([^<]*)`).exec(xml) || [])[1];
      tv.said.push(action);
      if (tv.refuse) { s.statusCode = 500; s.end('<s:Fault><errorCode>714</errorCode><errorDescription>Illegal MIME-type</errorDescription></s:Fault>'); return; }
      if (action === 'SetAVTransportURI') { tv.url = of('CurrentURI').replace(/&amp;/g, '&'); tv.meta = of('CurrentURIMetaData'); }
      if (action === 'Play') tv.state = 'PLAYING';
      if (action === 'Pause') tv.state = 'PAUSED_PLAYBACK';
      if (action === 'Stop') tv.state = 'STOPPED';
      if (action === 'Seek') tv.at = of('Target');
      if (action === 'SetVolume') tv.volume = Number(of('DesiredVolume'));
      if (action === 'SetMute') tv.mute = Number(of('DesiredMute'));
      s.end(`<u:${action}Response><CurrentTransportState>${tv.state}</CurrentTransportState><RelTime>${tv.at}</RelTime><TrackDuration>01:00:05</TrackDuration><CurrentVolume>${tv.volume}</CurrentVolume><CurrentMute>${tv.mute}</CurrentMute></u:${action}Response>`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const u = dgram.createSocket('udp4');
  u.on('message', (_b, r) => u.send(`HTTP/1.1 200 OK\r\nLOCATION: http://127.0.0.1:${server.address().port}/tv.xml\r\nST: x\r\n\r\n`, r.port, r.address));
  await new Promise((r) => u.bind(0, '127.0.0.1', r));
  tv.udp = u.address().port;
  tv.close = () => { u.close(); server.closeAllConnections(); server.close(); };
  return tv;
}

module.exports = { castTv, dlnaTv, fetch };
if (require.main === module) {
  Promise.all([castTv(), dlnaTv()]).then(([c, d]) => {
    console.log(JSON.stringify({ cast: c.udp, castPort: c.port, dlna: d.udp }));
    setInterval(async () => { // what each fetches of what it was told to play
      for (const [n, url] of [['cast', c.loaded && c.loaded.contentId], ['dlna', d.url]]) if (url && url !== (c.was ||= {})[n]) { c.was[n] = url; try { const r = await fetch(url, 'bytes=2-5'); console.log(n, r.code, r.type, r.range, r.body.toString()); } catch (e) { console.log(n, e.message); } }
    }, 200);
  });
}
