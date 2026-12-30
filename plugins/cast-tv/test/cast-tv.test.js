// TwinDesk plugins. GPL-3.0, see LICENSE.
// End-to-end test for Cast to TV (DLNA): SSDP discovery, XML parsing, token-gated Range server,
// SOAP client, and app lifecycle against a local mock TV.
'use strict';

const assert = require('assert');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ssdp = require('../lib/ssdp.js');
const dlna = require('../lib/dlna.js');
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

  console.log('cast-tv: ok');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
