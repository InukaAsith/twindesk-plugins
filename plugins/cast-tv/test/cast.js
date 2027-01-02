// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE. The plugin against two made-up TVs (tvs.js): node test/cast.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { activate } = require('../main.js');
const { castTv, dlnaTv, fetch } = require('./tvs.js');
const { castTvs, dlnaTv: read, local } = require('../lib/find.js');
const { pack, unpack, reader } = require('../lib/cast.js');
const { part, facing } = require('../lib/serve.js');

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await tick(); assert.ok(f(), String(f)); };

(async () => {
  // The small parts.
  assert.ok(local('192.168.1.5') && local('10.0.0.1') && local('172.31.0.1') && !local('172.32.0.1') && !local('8.8.8.8') && !local('tv.local') && !local('192.168.1.999'));
  const big = { to: 'receiver-0', ns: 'n', text: JSON.stringify({ a: 'é'.repeat(9000) }) }, got = [], feed = reader((m) => got.push(m)), bytes = Buffer.concat([pack(big), pack({ ...big, text: '{}' })]);
  assert.strictEqual(unpack(pack(big).subarray(4)).text, big.text);
  for (let i = 0; i < bytes.length; i += 1000) feed(bytes.subarray(i, i + 1000));
  assert.deepStrictEqual(got.map((m) => m.text), [big.text, '{}'], 'put together from pieces');
  assert.throws(() => reader(() => {})(Buffer.from([255, 0, 0, 0])), /too long/);
  for (const b of [Buffer.from([0x12, 200]), Buffer.from(Array(30).fill(255))]) assert.throws(() => unpack(b));
  assert.deepStrictEqual([part('bytes=0-', 10), part('bytes=-3', 10), part('bytes=4-99', 10), part('bytes=10-', 10), part('bytes=5-2', 10), part('x', 10)], [{ from: 0, to: 9 }, { from: 7, to: 9 }, { from: 4, to: 9 }, false, false, null]);
  const nets = [{ address: '10.1.2.3', netmask: '255.0.0.0' }, { address: '192.168.1.4', netmask: '255.255.255.0' }, { address: '127.0.0.1', netmask: '255.0.0.0', internal: true }];
  assert.deepStrictEqual([facing('192.168.1.9', nets), facing('10.9.9.9', nets), facing('172.16.0.1', nets)], ['192.168.1.4', '10.1.2.3', '10.1.2.3']);
  for (let i = 0; i < 300; i++) castTvs(Buffer.from(Array.from({ length: 60 }, (_, k) => (i * 31 + k * k * 7) & 255)), '127.0.0.1'); // whatever comes, it ends
  const loop = Buffer.alloc(40); loop[5] = 1; loop[12] = 0xc0; loop[13] = 12;
  assert.deepStrictEqual(castTvs(loop, '127.0.0.1'), []);
  const away = '<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>http://203.0.113.5/x</controlURL></service>';
  assert.ok(!read(away, 'http://192.168.1.5/d.xml'), 'a TV’s address is its own');

  // The plugin with its TVs.
  const gc = await castTv(), tv = await dlnaTv(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-')), film = path.join(dir, 'My film é.mp4'), song = path.join(dir, 'song.flac');
  fs.writeFileSync(film, '0123456789'); fs.writeFileSync(song, 'abcdefghij');
  const ops = {}, every = new Set();
  let page, stop, picked = film;
  activate({
    settings: () => ({ timeout: 0.3 }), system: { os: 'mac' }, log() {}, handle: (n, f) => { ops[n] = f; }, onStop: (f) => { stop = f; }, pickFiles: async () => (picked ? [picked] : null),
    every: (_ms, fn) => { every.add(fn); return () => every.delete(fn); }, ui: { page: (_i, f) => { page = f; }, refresh() {} },
  }, { to: { ips: ['127.0.0.1'], mdns: { addr: '127.0.0.1', port: gc.udp }, ssdp: { addr: '127.0.0.1', port: tv.udp } } });
  const card = (t) => page().find((c) => c.title === t), row = (t, l) => card(t).rows.find((r) => r.label.startsWith(l)), tvs = () => card('TVs and speakers').rows.filter((r) => r.hint);
  const play = (n) => ops.here(tvs().find((r) => r.label === n).buttons[0].args);

  assert.ok(!every.size, 'nothing at rest');
  await ops.find({}); await tick(450);
  assert.deepStrictEqual(tvs().map((r) => [r.label, r.hint]).sort(), [['Bedroom TV é', 'Google Cast · Chromecast · 127.0.0.1'], ['Living Room & Bar', 'DLNA · Example One · 127.0.0.1']]);
  assert.strictEqual(card('What to play').note, null);
  await assert.rejects(ops.here({}), /Choose a file/);
  await ops.link({ value: 'ftp://x/y' }); await assert.rejects(ops.here({}), /http/); await ops.link({ value: '' });

  // Google Cast.
  await ops.tv({ id: 'cast:abc' });
  gc.refuse = 'LOAD_FAILED';
  await assert.rejects(ops.pick({}), /can’t play this/);
  assert.ok(!card('Playing'));
  gc.refuse = '';
  await ops.here({ id: 'cast:abc' });
  const url = gc.loaded.contentId;
  assert.deepStrictEqual([gc.loaded.contentType, gc.loaded.metadata.title], ['video/mp4', 'My film é']);
  let r = await fetch(url, 'bytes=2-5');
  assert.deepStrictEqual([r.code, r.body.toString(), r.range, r.type], [206, '2345', 'bytes 2-5/10', 'video/mp4']);
  assert.strictEqual((await fetch(url)).body.toString(), '0123456789');
  assert.strictEqual((await fetch(url, 'bytes=10-')).code, 416);
  assert.strictEqual((await fetch(url.replace(/\/[0-9a-f]{32}\//, `/${'0'.repeat(32)}/`))).code, 404, 'only for who has the address');
  assert.ok(gc.said.includes('PONG'));
  assert.match(row('Playing', 'My film').hint, /Bedroom TV é · Playing/);
  await ops.toggle({});
  assert.strictEqual(gc.media.playerState, 'PAUSED'); assert.match(row('Playing', 'My film').hint, /Paused/);
  Object.assign(gc.media, { mediaSessionId: 9 }); // it began anew by itself
  await ops.toggle({});
  assert.strictEqual(gc.media.playerState, 'PLAYING');
  await ops.seek({ value: 50 }); await ops.jump({ by: 30 });
  assert.ok(Math.abs(gc.media.currentTime - 90.25) < 1, String(gc.media.currentTime));
  await ops.jump({ by: -500 }); assert.strictEqual(gc.media.currentTime, 0);
  await ops.volume({ value: 70 }); await ops.mute({ value: true });
  assert.deepStrictEqual(gc.volume, { level: 0.7, muted: true });
  gc.media.playerState = 'PAUSED'; gc.playing(); // its own remote
  await until(() => /Paused/.test(row('Playing', 'My film').hint));

  // On to the DLNA one: the first stops, and its file is no longer there.
  await play('Living Room & Bar');
  await until(() => gc.said.includes('STOP') && !gc.sockets.size);
  await assert.rejects(fetch(url));
  assert.strictEqual((await fetch(tv.url, 'bytes=0-0')).body.toString(), '0');
  assert.match(tv.meta, /videoItem/);
  assert.strictEqual(row('Playing', 'Volume').slider.value, 30);
  for (const f of every) await f();
  await ops.toggle({}); assert.strictEqual(tv.state, 'PAUSED_PLAYBACK'); await ops.toggle({}); assert.strictEqual(tv.state, 'PLAYING');
  await ops.seek({ value: 20 }); assert.strictEqual(tv.at, '00:12:01');
  await ops.volume({ value: 15 }); await ops.mute({ value: true }); assert.deepStrictEqual([tv.volume, tv.mute], [15, 1]);
  assert.strictEqual(every.size, 1);
  for (const f of every) await f();
  assert.match(row('Playing', 'Position').value, /^12:0\d \/ 1:00:05/);
  picked = song; tv.refuse = true;
  await assert.rejects(ops.pick({}), /Illegal MIME-type/);
  tv.refuse = false;
  await ops.stop({});
  assert.ok(tv.state === 'STOPPED' && !card('Playing') && !every.size);
  await assert.rejects(fetch(tv.url)); await assert.rejects(ops.toggle({}), /Nothing is cast/);

  // A link, and a TV that goes away or is taken by another app.
  await ops.link({ value: 'https://example.com/a/clip%20one.webm?x=1' }); await play('Bedroom TV é');
  assert.deepStrictEqual([gc.loaded.contentId, gc.loaded.contentType, gc.loaded.metadata.title], ['https://example.com/a/clip%20one.webm?x=1', 'video/webm', 'clip one']);
  gc.app = { appId: 'other', transportId: 'web-2' }; gc.home();
  await until(() => !card('Playing')); assert.match(card('What to play').note.text, /something else/);
  await play('Bedroom TV é'); for (const s of gc.sockets) s.destroy();
  await until(() => !card('Playing')); assert.match(card('What to play').note.text, /reachable/);

  // By its address.
  for (const value of ['8.8.8.8', 'tv', '127.0.0.1:99999']) { await ops.ip({ value }); await assert.rejects(ops.add({}), /192\.168/); }
  await ops.ip({ value: `127.0.0.1:${gc.port}` }); await ops.add({});
  assert.strictEqual(tvs().length, 3);
  assert.match(card('What to play').note.text, /answered/);

  // A file no TV plays; the end.
  picked = path.join(dir, 'x.txt'); fs.writeFileSync(picked, 'x'); await assert.rejects(ops.pick({}), /can’t play/);
  picked = film; await ops.pick({}); stop();
  await assert.rejects(fetch(gc.loaded.contentId)); await until(() => !gc.sockets.size && !every.size); // nothing is left open
  gc.close(); tv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log('cast-tv: ok');
})().catch((e) => { console.error(e); process.exit(1); });
