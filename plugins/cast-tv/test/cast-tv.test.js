// TwinDesk plugins. GPL-3.0, see LICENSE.
// End-to-end test for Cast to TV (DLNA): SSDP discovery, XML parsing, token-gated Range server,
// SOAP client, and app lifecycle against a local mock TV.
'use strict';

const assert = require('assert');
const dgram = require('dgram');
const { EventEmitter } = require('events');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ssdp = require('../lib/ssdp.js');
const dlna = require('../lib/dlna.js');
const cast = require('../lib/cast.js');
const { MediaServer, mimeFor, pickLocalIp, parseRange } = require('../lib/media-server.js');
const { start } = require('../lib/app.js');
const M = require('../../../tools/plugin-model.js');

const DEVICE_XML = (base) => `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
    <friendlyName>Living Room TV &amp; Bar</friendlyName>
    <manufacturer>ExampleCo</manufacturer>
    <modelName>TV-55</modelName>
    <UDN>uuid:mock-tv-1</UDN>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
        <controlURL>/upnp/avt</controlURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
        <controlURL>/upnp/rc</controlURL>
      </service>
    </serviceList>
  </device>
</root>`;

const EVIL_XML = `<?xml version="1.0"?>
<root><device><friendlyName>Bad</friendlyName><serviceList>
  <service>
    <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
    <controlURL>http://evil.example/control</controlURL>
  </service>
</serviceList></device></root>`;

function httpGet(url, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

function makeCtx({ picked = [] } = {}) {
  const ops = new Map();
  const stops = [];
  let draw = null;
  let refreshes = 0;
  const notes = [];
  const ctx = {
    settings: () => ({ timeout: 1 }),
    handle: (op, fn) => ops.set(op, fn),
    onStop: (fn) => stops.push(fn),
    every: () => () => {},
    after: () => () => {},
    notify: (title, body) => notes.push([title, body]),
    pickFiles: async () => picked,
    ui: {
      page: (_id, fn) => { draw = fn; },
      refresh: () => { refreshes++; },
    },
    page: () => {},
  };
  return {
    ctx,
    call: (op, args) => ops.get(op)(args),
    draw: () => draw(),
    stop: async () => { for (const fn of stops) await fn(); },
    refreshes: () => refreshes,
    notes,
  };
}

async function run() {
  // 1. Unit tests for helpers.
  assert.strictEqual(ssdp.isPrivateOrLocalIpv4('192.168.1.20'), true);
  assert.strictEqual(ssdp.isPrivateOrLocalIpv4('127.0.0.1'), true);
  assert.strictEqual(ssdp.isPrivateOrLocalIpv4('8.8.8.8'), false);
  assert.strictEqual(ssdp.parseDeviceDescription(EVIL_XML, 'http://127.0.0.1:1234/desc.xml'), null, 'rejects cross-origin controlURL');

  assert.strictEqual(dlna.formatTime(3725), '01:02:05');
  assert.strictEqual(dlna.parseTime('01:02:05.500'), 3725);
  assert.strictEqual(dlna.validateMediaUrl('https://example.com/movie.mp4'), 'https://example.com/movie.mp4');
  assert.throws(() => dlna.validateMediaUrl('file:///etc/passwd'));

  assert.strictEqual(mimeFor('/tmp/clip.mp4'), 'video/mp4');
  assert.strictEqual(mimeFor('/tmp/song.flac'), 'audio/flac');
  assert.strictEqual(pickLocalIp('127.0.0.1'), '127.0.0.1');
  assert.strictEqual(pickLocalIp('10.20.30.40', {
    eth0: [{ family: 'IPv4', internal: false, address: '192.168.1.5', netmask: '255.255.255.0' }],
    tun0: [{ family: 'IPv4', internal: false, address: '10.20.30.1', netmask: '255.255.255.0' }],
  }), '10.20.30.1', 'picks interface on matching subnet');
  assert.deepStrictEqual(parseRange('bytes=0-9', 20), { start: 0, end: 9 });
  assert.deepStrictEqual(parseRange('bytes=-5', 20), { start: 15, end: 19 });
  assert.deepStrictEqual(parseRange('bytes=25-30', 20), { invalid: true });

  // 2. Real Range server checks.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-tv-test-'));
  const samplePath = path.join(tmpDir, 'sample video.mp4');
  fs.writeFileSync(samplePath, '0123456789abcdefghijklmnopqrstuvwxyz');
  const ms = new MediaServer({ bind: '127.0.0.1' });
  try {
    const shared = await ms.share(samplePath, '127.0.0.1');
    const full = await httpGet(shared.url);
    assert.strictEqual(full.status, 200);
    assert.strictEqual(full.headers['content-type'], 'video/mp4');
    assert.strictEqual(full.body.toString(), '0123456789abcdefghijklmnopqrstuvwxyz');

    const part = await httpGet(shared.url, { headers: { Range: 'bytes=10-15' } });
    assert.strictEqual(part.status, 206);
    assert.strictEqual(part.headers['content-range'], 'bytes 10-15/36');
    assert.strictEqual(part.body.toString(), 'abcdef');

    const head = await httpGet(shared.url, { method: 'HEAD' });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(head.body.length, 0);

    const oob = await httpGet(shared.url, { headers: { Range: 'bytes=99-120' } });
    assert.strictEqual(oob.status, 416);

    const badMethod = await httpGet(shared.url, { method: 'POST' });
    assert.strictEqual(badMethod.status, 405);

    const badToken = await httpGet(shared.url.replace(shared.token, '0'.repeat(32)));
    assert.strictEqual(badToken.status, 404);

    ms.revoke(shared.token);
    const revoked = await httpGet(shared.url);
    assert.strictEqual(revoked.status, 404);
  } finally {
    await ms.stop();
  }

  // 3. Mock UPnP/DLNA TV (HTTP description + SOAP + UDP SSDP responder).
  const soapLog = [];
  let state = 'STOPPED';
  let relTime = '00:00:00';
  let volume = 35;
  let muted = false;
  let lastUri = '';

  const tvHttp = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      if (req.url === '/desc.xml') {
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        return res.end(DEVICE_XML(`http://127.0.0.1:${tvHttp.address().port}`));
      }
      const action = String(req.headers.soapaction || '').replace(/"/g, '').split('#')[1];
      soapLog.push({ action, body });
      let inner = '';
      if (action === 'SetAVTransportURI') {
        lastUri = ssdp.tagText(body, 'CurrentURI');
      } else if (action === 'Play') {
        state = 'PLAYING';
      } else if (action === 'Pause') {
        state = 'PAUSED_PLAYBACK';
      } else if (action === 'Stop') {
        state = 'STOPPED';
      } else if (action === 'Seek') {
        relTime = ssdp.tagText(body, 'Target');
      } else if (action === 'GetTransportInfo') {
        inner = `<CurrentTransportState>${state}</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus>`;
      } else if (action === 'GetPositionInfo') {
        inner = `<TrackDuration>00:10:00</TrackDuration><RelTime>${relTime}</RelTime><TrackURI>${dlna.escXml(lastUri)}</TrackURI>`;
      } else if (action === 'GetVolume') {
        inner = `<CurrentVolume>${volume}</CurrentVolume>`;
      } else if (action === 'SetVolume') {
        volume = Number(ssdp.tagText(body, 'DesiredVolume'));
      } else if (action === 'GetMute') {
        inner = `<CurrentMute>${muted ? 1 : 0}</CurrentMute>`;
      } else if (action === 'SetMute') {
        muted = ssdp.tagText(body, 'DesiredMute') === '1';
      } else if (action === 'Bad') {
        res.writeHead(500, { 'Content-Type': 'text/xml' });
        return res.end('<s:Fault><detail><UPnPError><errorCode>714</errorCode><errorDescription>Illegal MIME-type</errorDescription></UPnPError></detail></s:Fault>');
      }
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      res.end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response>${inner}</u:${action}Response></s:Body></s:Envelope>`);
    });
  });

  await new Promise((r) => tvHttp.listen(0, '127.0.0.1', r));
  const tvPort = tvHttp.address().port;
  const tvUdp = dgram.createSocket('udp4');
  tvUdp.on('message', (_msg, rinfo) => {
    const reply = Buffer.from([
      'HTTP/1.1 200 OK',
      `LOCATION: http://127.0.0.1:${tvPort}/desc.xml`,
      'ST: urn:schemas-upnp-org:device:MediaRenderer:1',
      '', '',
    ].join('\r\n'));
    tvUdp.send(reply, rinfo.port, rinfo.address);
  });
  await new Promise((r) => tvUdp.bind(0, '127.0.0.1', r));
  const udpPort = tvUdp.address().port;

  // Test SOAP error parsing.
  await assert.rejects(
    () => dlna.soapCall(`http://127.0.0.1:${tvPort}/upnp/avt`, dlna.AVT_TYPE, 'Bad', {}),
    /Illegal MIME-type \(714\)/,
  );

  // Test end-to-end plugin lifecycle.
  const h = makeCtx({ picked: [samplePath] });
  const app = start(h.ctx, {
    mediaServer: new MediaServer({ bind: '127.0.0.1' }),
    discover: (opts) => ssdp.discover({ ...opts, addr: '127.0.0.1', port: udpPort, nets: () => ['127.0.0.1'], timeoutMs: 250 }),
    discoverCast: async () => [],
  });
  try {
    await h.call('scan');
    const devs = app._debug().devices;
    assert.strictEqual(devs.length, 1);
    assert.strictEqual(devs[0].name, 'Living Room TV & Bar');

    await h.call('pickFile');
    assert.ok(lastUri.startsWith('http://127.0.0.1:'), 'local file served to TV');
    const tvFetched = await httpGet(lastUri, { headers: { Range: 'bytes=0-9' } });
    assert.strictEqual(tvFetched.status, 206);
    assert.strictEqual(tvFetched.body.toString(), '0123456789');

    await h.call('toggle');
    assert.strictEqual(state, 'PAUSED_PLAYBACK');
    await h.call('toggle');
    assert.strictEqual(state, 'PLAYING');
    await h.call('seek', { value: 125 });
    assert.strictEqual(relTime, '00:02:05');
    await h.call('jump', { by: 30 });
    assert.strictEqual(relTime, '00:02:35');
    await h.call('volume', { value: 60 });
    assert.strictEqual(volume, 60);
    await h.call('mute', { value: true });
    assert.strictEqual(muted, true);

    const cards = h.draw();
    assert.strictEqual(cards[0].title, 'Now playing');
    assert.strictEqual(cards[0].rows.find((r) => r.label === 'Volume').value, '60%');
    const validated = M.page(cards);
    assert.strictEqual(validated[0].rows.find((r) => r.label === 'Volume').slider.value, 60);
    assert.ok(validated[1].rows.find((r) => r.label === 'Media URL').input, 'URL row has input');
    assert.ok(validated[1].rows.find((r) => r.label === 'Media URL').button, 'URL row has button');

    const castUri = lastUri;
    await h.call('stop');
    assert.strictEqual(state, 'STOPPED');
    await assert.rejects(() => httpGet(castUri), 'media server stopped on Stop');

    await assert.rejects(() => h.call('castUrl', { url: 'ftp://example.com/v.mp4' }), /http/);
    await h.call('castUrl', { url: 'http://example.com/v.mp4' });
    assert.strictEqual(lastUri, 'http://example.com/v.mp4');

    await h.stop();
  } finally {
    await new Promise((r) => tvUdp.close(r));
    await new Promise((r) => tvHttp.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 4. Google Cast: protobuf framing, mDNS response parsing, CastV2 client, and app integration.
  const encoded = cast.encodeMessage({
    sourceId: 'sender-0',
    destinationId: 'receiver-0',
    namespace: cast.NS_RECEIVER,
    payloadUtf8: JSON.stringify({ type: 'GET_STATUS', requestId: 7 }),
  });
  assert.deepStrictEqual(cast.decodeMessage(encoded), {
    protocolVersion: 0,
    sourceId: 'sender-0',
    destinationId: 'receiver-0',
    namespace: cast.NS_RECEIVER,
    payloadType: 0,
    payloadUtf8: JSON.stringify({ type: 'GET_STATUS', requestId: 7 }),
  });

  // FrameReader handles split chunks and rejects oversized frames.
  const framed = cast.frameMessage({
    sourceId: 'a', destinationId: 'b', namespace: cast.NS_HEARTBEAT, payloadUtf8: '{"type":"PING"}',
  });
  const gotFrames = [];
  const reader = new cast.FrameReader((m) => gotFrames.push(m), (e) => { throw e; });
  reader.push(framed.subarray(0, 3));
  reader.push(framed.subarray(3, 12));
  reader.push(framed.subarray(12));
  assert.strictEqual(gotFrames.length, 1);
  assert.strictEqual(gotFrames[0].payloadUtf8, '{"type":"PING"}');
  let frameErr = null;
  const badLen = Buffer.alloc(4);
  badLen.writeUInt32BE(10 * 1024 * 1024, 0);
  new cast.FrameReader(() => {}, (e) => { frameErr = e; }).push(badLen);
  assert.match(frameErr.message, /too large/);

  // mDNS response parser: PTR, SRV, TXT, A, plus public-IP rejection.
  const encName = (name) => Buffer.concat([...name.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
  const makeRec = (name, type, rdata) => {
    const h = Buffer.alloc(10);
    h.writeUInt16BE(type, 0); h.writeUInt16BE(1, 2); h.writeUInt32BE(120, 4); h.writeUInt16BE(rdata.length, 8);
    return Buffer.concat([encName(name), h, rdata]);
  };
  const makeMdnsPacket = (ipBytes) => {
    const hdr = Buffer.alloc(12);
    hdr.writeUInt16BE(4, 6); // ANCOUNT = 4
    const inst = 'Bedroom-TV._googlecast._tcp.local';
    const target = 'bedroom-tv.local';
    const srvData = Buffer.concat([Buffer.from([0, 0, 0, 0, 0x1f, 0x49]), encName(target)]); // port 8009
    const txtEntries = ['id=abc123', 'fn=Bedroom TV', 'md=Chromecast'].map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]));
    return Buffer.concat([
      hdr,
      makeRec(cast.CAST_SERVICE, 12, encName(inst)),
      makeRec(inst, 33, srvData),
      makeRec(inst, 16, Buffer.concat(txtEntries)),
      makeRec(target, 1, Buffer.from(ipBytes)),
    ]);
  };
  const parsedCast = cast.parseMdnsResponse(makeMdnsPacket([192, 168, 1, 50]), '192.168.1.50');
  assert.strictEqual(parsedCast.length, 1);
  assert.deepStrictEqual(parsedCast[0], {
    id: 'cast:abc123',
    kind: 'cast',
    name: 'Bedroom TV',
    manufacturer: 'Google Cast',
    model: 'Chromecast',
    host: '192.168.1.50',
    port: 8009,
    renderingControl: true,
  });
  assert.deepStrictEqual(cast.parseMdnsResponse(makeMdnsPacket([8, 8, 8, 8]), '8.8.8.8'), [], 'rejects public Cast IP');

  // Mock CastV2 TLS socket.
  const castSent = [];
  let castClosed = false;
  let castVolume = 0.4;
  let castMuted = false;
  let castPlayerState = 'IDLE';
  let castSessionId = 42;
  let castTime = 0;
  let castLoadedUri = '';
  let failNextLoad = false;

  const makeMockCastSocket = () => {
    const s = new EventEmitter();
    s.destroyed = false;
    s.destroy = () => { s.destroyed = true; castClosed = true; };
    const reply = (src, ns, payload) => process.nextTick(() => {
      if (!s.destroyed) s.emit('data', cast.frameMessage({ sourceId: src, destinationId: 'sender-0', namespace: ns, payloadUtf8: JSON.stringify(payload) }));
    });
    const inReader = new cast.FrameReader((m) => {
      const payload = JSON.parse(m.payloadUtf8 || '{}');
      castSent.push({ dest: m.destinationId, ns: m.namespace, payload });
      if (m.namespace === cast.NS_HEARTBEAT && payload.type === 'PING') return reply('receiver-0', cast.NS_HEARTBEAT, { type: 'PONG' });
      if (m.namespace === cast.NS_RECEIVER && payload.type === 'GET_STATUS') {
        return reply('receiver-0', cast.NS_RECEIVER, {
          type: 'RECEIVER_STATUS',
          requestId: payload.requestId,
          status: { applications: [], volume: { level: castVolume, muted: castMuted } },
        });
      }
      if (m.namespace === cast.NS_RECEIVER && payload.type === 'LAUNCH') {
        return reply('receiver-0', cast.NS_RECEIVER, {
          type: 'RECEIVER_STATUS',
          requestId: payload.requestId,
          status: { applications: [{ appId: cast.DEFAULT_MEDIA_RECEIVER, sessionId: 'sess-1', transportId: 'app-1' }], volume: { level: castVolume, muted: castMuted } },
        });
      }
      if (m.namespace === cast.NS_RECEIVER && payload.type === 'SET_VOLUME') {
        if (typeof payload.volume.level === 'number') castVolume = payload.volume.level;
        if (typeof payload.volume.muted === 'boolean') castMuted = payload.volume.muted;
        return reply('receiver-0', cast.NS_RECEIVER, { type: 'RECEIVER_STATUS', requestId: payload.requestId, status: { volume: { level: castVolume, muted: castMuted } } });
      }
      if (m.namespace === cast.NS_MEDIA && payload.type === 'LOAD') {
        if (failNextLoad) {
          failNextLoad = false;
          return reply('app-1', cast.NS_MEDIA, { type: 'LOAD_FAILED', requestId: payload.requestId, reason: 'UNSUPPORTED_CODEC' });
        }
        castLoadedUri = payload.media.contentId;
        castPlayerState = 'PLAYING';
        return reply('app-1', cast.NS_MEDIA, {
          type: 'MEDIA_STATUS',
          requestId: payload.requestId,
          status: [{ mediaSessionId: 42, playerState: castPlayerState, currentTime: 0, media: { contentId: castLoadedUri, duration: 300 } }],
        });
      }
      if (m.namespace === cast.NS_MEDIA && payload.type === 'PAUSE') {
        if (payload.mediaSessionId !== castSessionId) {
          return reply('app-1', cast.NS_MEDIA, { type: 'INVALID_REQUEST', requestId: payload.requestId, reason: 'INVALID_MEDIA_SESSION_ID' });
        }
        castPlayerState = 'PAUSED';
        return reply('app-1', cast.NS_MEDIA, { type: 'MEDIA_STATUS', requestId: payload.requestId, status: [{ mediaSessionId: castSessionId, playerState: castPlayerState, currentTime: castTime }] });
      }
      if (m.namespace === cast.NS_MEDIA && payload.type === 'PLAY') {
        castPlayerState = 'PLAYING';
        return reply('app-1', cast.NS_MEDIA, { type: 'MEDIA_STATUS', requestId: payload.requestId, status: [{ mediaSessionId: castSessionId, playerState: castPlayerState, currentTime: castTime }] });
      }
      if (m.namespace === cast.NS_MEDIA && payload.type === 'SEEK') {
        castTime = payload.currentTime;
        return reply('app-1', cast.NS_MEDIA, { type: 'MEDIA_STATUS', requestId: payload.requestId, status: [{ mediaSessionId: castSessionId, playerState: castPlayerState, currentTime: castTime }] });
      }
      if (m.namespace === cast.NS_MEDIA && payload.type === 'STOP') {
        castPlayerState = 'IDLE';
        return reply('app-1', cast.NS_MEDIA, { type: 'MEDIA_STATUS', requestId: payload.requestId, status: [{ mediaSessionId: castSessionId, playerState: castPlayerState, currentTime: 0 }] });
      }
      if (m.namespace === cast.NS_MEDIA && payload.type === 'GET_STATUS') {
        return reply('app-1', cast.NS_MEDIA, { type: 'MEDIA_STATUS', requestId: payload.requestId, status: castPlayerState === 'IDLE' ? [] : [{ mediaSessionId: castSessionId, playerState: castPlayerState, currentTime: castTime, media: { contentId: castLoadedUri, duration: 300 } }] });
      }
    }, (e) => { throw e; });
    s.write = (buf) => inReader.push(buf);
    process.nextTick(() => {
      s.emit('secureConnect');
      reply('receiver-0', cast.NS_HEARTBEAT, { type: 'PING' }); // verify sender answers PING with PONG
    });
    return s;
  };

  // End-to-end app test with Google Cast device.
  const tmpCastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-tv-gcast-'));
  const castFile = path.join(tmpCastDir, 'clip.mp4');
  fs.writeFileSync(castFile, 'cast-bytes-0123456789');
  const hc = makeCtx({ picked: [castFile] });
  const castApp = start(hc.ctx, {
    mediaServer: new MediaServer({ bind: '127.0.0.1' }),
    discover: async () => [],
    discoverCast: async () => [{ id: 'cast:abc123', kind: 'cast', name: 'Bedroom TV', manufacturer: 'Google Cast', model: 'Chromecast', host: '127.0.0.1', port: 8009, renderingControl: true }],
    createClient: (dev) => new cast.CastClient(dev, { connect: makeMockCastSocket, heartbeatMs: 60000 }),
  });
  try {
    await hc.call('scan');
    assert.strictEqual(castApp._debug().devices.length, 1);
    assert.match(hc.draw()[1].rows.find((r) => r.label === 'Bedroom TV').value, /Google Cast/);

    await assert.rejects(() => hc.call('addCast', { host: '8.8.8.8' }), /local TV IPv4/);
    await hc.call('addCast', { host: '127.0.0.1:8009' });
    assert.strictEqual(castApp._debug().selectedId, 'cast:127.0.0.1:8009');
    await hc.call('select', { id: 'cast:abc123' });

    failNextLoad = true;
    await assert.rejects(() => hc.call('pickFile'), /UNSUPPORTED_CODEC/);

    await hc.call('pickFile');
    assert.ok(castLoadedUri.startsWith('http://127.0.0.1:'));
    const fetched = await httpGet(castLoadedUri, { headers: { Range: 'bytes=0-9' } });
    assert.strictEqual(fetched.status, 206);
    assert.strictEqual(fetched.body.toString(), 'cast-bytes');
    assert.ok(castSent.some((x) => x.ns === cast.NS_HEARTBEAT && x.payload.type === 'PONG'), 'answered Cast PING with PONG');

    // Stale mediaSessionId refreshes via GET_STATUS and retries once.
    castSessionId = 99;
    await hc.call('toggle');
    assert.strictEqual(castPlayerState, 'PAUSED');
    await hc.call('toggle');
    assert.strictEqual(castPlayerState, 'PLAYING');
    await hc.call('seek', { value: 90 });
    assert.strictEqual(castTime, 90);
    await hc.call('volume', { value: 75 });
    assert.strictEqual(Math.round(castVolume * 100), 75);
    await hc.call('mute', { value: true });
    assert.strictEqual(castMuted, true);

    const stopUri = castLoadedUri;
    await hc.call('stop');
    assert.strictEqual(castPlayerState, 'IDLE');
    assert.strictEqual(castClosed, true, 'Cast TLS socket closed on Stop');
    await assert.rejects(() => httpGet(stopUri), 'media server stopped on Cast Stop');

    await hc.stop();
  } finally {
    fs.rmSync(tmpCastDir, { recursive: true, force: true });
  }

  // End-to-end check for macOS Local Network settings prompt when multicast fails.
  let openedSettings = 0;
  const hm = makeCtx({});
  hm.ctx.system = { os: 'mac' };
  start(hm.ctx, {
    discover: async ({ log }) => { log('ssdp send 192.168.1.5: EHOSTUNREACH'); return []; },
    discoverCast: async ({ log }) => { log('mdns send 192.168.1.5: EHOSTUNREACH'); return []; },
    openLocalNetwork: async () => { openedSettings++; },
  });
  await hm.call('scan');
  const tvRows = hm.draw().find((c) => c.title === 'TVs on your network').rows;
  const permRow = tvRows.find((r) => r.label === 'Local Network permission needed');
  assert.ok(permRow && permRow.button.op === 'openLocalNet', 'shows Open Settings prompt when multicast is blocked on macOS');
  await hm.call('openLocalNet');
  assert.strictEqual(openedSettings, 1, 'Open Settings invokes Local Network settings opener');
  await hm.stop();

  console.log('cast-tv: ok');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
