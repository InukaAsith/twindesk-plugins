// TwinDesk plugins. GPL-3.0, see LICENSE.
// The command with TwinDesk running: the plugin in TwinDesk's real plugin host and services, over made-up devices; the
// command as its own program over the real pipe. node test/online.js
'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const T = require('./lib.js');
const W = require('../wire.js');

const link = (p) => JSON.parse(fs.readFileSync(path.join(p.dir, 'link.json'), 'utf8'));
// Says things to the pipe by hand → what came back until it closed (or 400 ms).
const talk = (address, say) => new Promise((resolve) => {
  const s = net.connect(address);
  let got = '';
  const end = () => { clearTimeout(t); s.destroy(); resolve(got); };
  const t = setTimeout(() => { got += '<open>'; end(); }, 700);
  s.on('error', () => {});
  s.on('close', end);
  s.on('data', (d) => { got += d; say(s, String(d)); });
  s.on('connect', () => say(s, ''));
});

(async () => {
  // ---- a fresh install does nothing ----
  {
    const p = T.profile('fresh'), a = T.app(p);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepStrictEqual(fs.readdirSync(p.dir), [], 'no pipe, no file');
    const s = a.host.surface('twindesk-cli', 'general', 'cli');
    assert.ok(s.running && s.cards[0].rows[0].buttons[0].confirm, 'asks before it adds');
    const r = await T.run(p, ['status']);
    assert.deepStrictEqual([r.code, r.out], [3, '']);
    assert.match(r.err, /Press Add/);
    a.host.stop('twindesk-cli');
  }

  // ---- one-to-one ----
  const p = T.profile('on');
  T.added(p);
  const pc = { id: 'pc2', name: 'Work PC', os: 'win' };
  const a = T.app(p, { system: 'win', up: [pc], state: { paired: { macId: 'pc2', macName: 'Work PC', os: 'win', token: 'SECRETTOKEN' }, guests: [{ id: 'ph', name: 'Pi\u001b[31mxel', os: 'android' }], pcScreen: { mode: 'off' } },
    plugins: () => ({ list: () => [{ id: 'twindesk-cli', name: 'TwinDesk CLI', version: '1.0.0', on: true, running: true }], set: (id, on) => { if (!on) setImmediate(() => a.host.stop(id)); return { ok: true }; } }),
    actions: ({ state, up, calls }) => ({ connectPhone: (id) => { calls.push(['connectPhone', id]); up.push({ id, name: 'Pixel', os: 'android' }); a.link.current = { deviceId: id, name: 'Pixel', os: 'android' }; }, setLayout: (s) => { calls.push(['setLayout', s]); a.settings.kvm.pcSide = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }[s]; }, setPcScreenMode: (m) => { state.pcScreen.mode = m; } }) });
  await T.listening(p);
  const cli = (...x) => T.run(p, x);
  const ok = async (...x) => { const r = await cli(...x); assert.strictEqual(r.code, 0, `${x.join(' ')}: ${r.err}`); return r.out; };
  const js = async (...x) => JSON.parse(await ok(...x, '--json'));

  const st = await js('status');
  assert.deepStrictEqual([st.running, st.multi, st.name, st.devices.map((d) => d.name), st.kvm.mode, st.layout], [true, false, 'My PC', ['Work PC'], 'home', { side: 'right', along: null }]);
  assert.match(await ok('status'), /is running\nConnected: Work PC\nPaired devices: 2\nThe keyboard and mouse are here\n$/);
  const dev = await ok('devices');
  assert.ok(!/\u001b|SECRETTOKEN/.test(dev + JSON.stringify(st)), 'no escape codes of a device’s name, no token');

  assert.strictEqual(await ok('mouse', 'speed', '1.5'), 'kvm.speed = 1.5\n');
  assert.strictEqual(a.settings.kvm.speed, 1.5);
  assert.deepStrictEqual(await js('settings', 'set', 'keys.hotkey', 'controlright'), { path: 'keys.hotkey', value: 'ControlRight', applies: 'now' });
  for (const [x, code, why] of [[['mouse', 'speed', '9'], 2, /0.25 to 3/], [['settings', 'set', 'clipboard.receive', 'on'], 1, /Only you/], [['settings', 'get', 'ui.token'], 1, /No setting/], [['mouse', 'acceleration'], 1, /no setting for acceleration/], [['mouse', 'corners', 'on'], 1, /no setting for corners/],
    [['nope'], 2, /No command/], [['status', 'x'], 2, /Too many/], [['connect', 'zz'], 1, /No device/], [['kvm', 'to', 'Work PC'], 1, /Multi-device/], [['layout', 'reset'], 1, /Multi-device/], [['layout', 'set', 'Work PC', '--cell', '1,0'], 1, /no grid/], [['pair', 'new'], 1, /person/]]) {
    const r = await cli(...x);
    assert.strictEqual(r.code, code, `${x.join(' ')}: ${r.err}`);
    assert.match(r.err, why); assert.strictEqual(r.out, '', 'errors on stderr only');
  }
  assert.deepStrictEqual(JSON.parse((await cli('mouse', 'speed', '9', '--json')).err), { error: 'kvm.speed: 0.25 to 3', exit: 2 });

  assert.match(await ok('layout', 'set', 'left'), /on the left/);
  assert.match(await ok('layout', 'set', 'this', 'left', 'of', 'Work PC'), /on the right/);
  await ok('layout', 'save', 'desk'); await ok('layout', 'set', 'above');
  assert.strictEqual((await js('layout', 'load', 'desk')).side, 'right');

  // Text goes through as it is: from the words, and any at all from standard input.
  const odd = 'a "b" $HOME %PATH% & | > < ^ é日本 😀';
  await ok('clipboard', 'set', odd);
  assert.strictEqual(a.clip(), odd);
  const big = 'x\ny\u0001'.repeat(100000);
  assert.strictEqual((await T.run(p, ['clipboard', 'set', '-'], { input: big })).code, 0);
  assert.strictEqual(a.clip(), big);
  assert.strictEqual(await ok('clipboard', 'get'), big);
  assert.strictEqual((await T.run(p, ['clipboard', 'set', '-'], { input: 'x'.repeat(5e6) })).code, 1);
  await ok('clipboard', 'send', 'hello', '--device', 'work');
  assert.ok(a.sent.some(([id, m]) => id === 'pc2' && m.text === 'hello'));

  const file = path.join(p.user, 'a b.txt');
  fs.writeFileSync(file, 'x');
  await ok('send', file, '--to', 'Work PC');
  assert.deepStrictEqual(a.calls.filter((c) => c[0] === 'send').pop(), ['send', [file]]);
  assert.match((await cli('send', path.join(p.user, 'none'))).err, /There is no/);
  await ok('notify', 'Hi', 'there');
  assert.strictEqual(a.shown.length, 1);
  await ok('actions', 'run', 'volume.set', 'level=30');
  assert.ok(a.calls.some((c) => c[0] === 'volume'));
  assert.strictEqual((await cli('actions', 'run', 'volume.set', 'level=x')).code, 2);
  assert.strictEqual((await js('share', 'start')).on, true);
  assert.match(await ok('share', 'list'), /Shared, mirror/);
  assert.match((await cli('share', 'start', '--device', 'pi', '--wait', '1')).err, /in time/);
  await ok('share', 'stop');

  // ---- export and import ----
  const x = path.join(p.user, 'my settings.json');
  await ok('settings', 'export', x);
  const o = JSON.parse(fs.readFileSync(x, 'utf8'));
  assert.ok(o.settings['kvm.speed'] === 1.5 && !('ui.token' in o.settings));
  Object.assign(o.settings, { 'kvm.speed': 2, 'clipboard.receive': true, '__proto__.x': 1, 'ui.theme': { a: 1 } });
  fs.writeFileSync(x, JSON.stringify(o));
  const im = await cli('settings', 'import', x);
  assert.strictEqual(im.code, 1, 'not all of it could be');
  assert.match(im.err, /clipboard.receive: Only you/);
  assert.ok(a.settings.kvm.speed === 2 && a.settings.clipboard.receive === false && a.settings.ui.theme === 'system');
  for (const t of ['{', '[]', 'null', '{"twindesk":"settings"}']) assert.strictEqual((await T.run(p, ['settings', 'import', '-'], { input: t })).code, 1, t);

  // ---- many at once ----
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => cli('settings', 'set', 'kvm.speed', String(1 + i / 10))));
  assert.ok(all.every((r) => r.code === 0), all.map((r) => r.err).join());
  assert.strictEqual((await T.wait(async () => JSON.stringify(await js('mouse', 'speed')).includes('value'), 'an answer')), true);

  // ---- watch: a line for each, and it lets go ----
  {
    const w = spawn(T.EXE, [path.join(p.plugin, 'cli', 'twindesk.js'), 'watch', 'device.connected', 'device.disconnected', '--json'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    let got = '';
    w.stdout.on('data', (d) => { got += d; });
    await T.wait(() => a.services.heard.size === 1, 'listening');
    a.link.emit('closed');
    await T.wait(() => got.includes('\n'), 'a line');
    const e = JSON.parse(got);
    assert.deepStrictEqual([e.event, e.data.device], ['device.disconnected', 'pc2']);
    w.kill();
    await T.wait(() => a.services.heard.size === 0, 'let go');
  }

  // ---- who may not ----
  const { address, key } = link(p);
  if (process.platform !== 'win32') { assert.strictEqual(fs.statSync(path.join(p.dir, 'link.json')).mode & 0o777, 0o600); assert.strictEqual(fs.statSync(address).mode & 0o777, 0o600); }
  const n = W.nonce(), count = a.calls.length;
  const set = JSON.stringify({ q: 1, call: 'set', args: ['kvm.speed', 3] }) + '\n';
  // Hello, then this. The answer to hello never holds the key, and nothing is done.
  for (const [what, then] of [['a wrong proof', () => JSON.stringify({ proof: 'a'.repeat(64) }) + '\n' + set], ['no proof', () => set], ['the proof the app gave', (d) => JSON.stringify({ proof: JSON.parse(d).proof }) + '\n' + set]]) {
    let said = 0;
    const got = await talk(address, (s, d) => { if (!said++) s.write(JSON.stringify({ hello: 1, n }) + '\n'); else if (said === 2) s.write(then(d)); });
    assert.ok(!got.includes('<open>') && !got.includes(key) && got.split('\n').length === 2, what);
  }
  for (const bad of ['GET / HTTP/1.1\r\n\r\n', '[]\n', '{"hello":1}\n', '{"hello":1,"n":"x"}\n', 'x'.repeat(5000)]) { let once = false; assert.strictEqual(await talk(address, (s) => { if (!once) { once = true; s.write(bad); } }), '', bad.slice(0, 20)); }
  assert.strictEqual(a.calls.length, count);
  // With the key, still only what is in its list.
  {
    const c = await require('../cli/client.js').open(p.dir);
    for (const bad of ['constructor', '__proto__', 'pairs.set', 'settings', 'toString', '']) await assert.rejects(c.call(bad), /Not something/);
    await assert.rejects(c.call('set', 'hub.messages', true).then((r) => { if (!r.ok) throw new Error(r.why); }), /./);
    c.close();
  }
  // Something else that took the pipe's name: the command asks nothing of it.
  {
    const q = T.profile('fake');
    T.left(q);
    const at = process.platform === 'win32' ? `\\\\.\\pipe\\td-cli-fake-${process.pid}` : path.join(q.dir, 's');
    let heard = '';
    const s = net.createServer((c) => { c.on('error', () => {}); c.on('data', (d) => { heard += d; c.write(JSON.stringify({ n: W.nonce(), proof: 'b'.repeat(64) }) + '\n'); }); });
    await new Promise((r) => s.listen(at, r));
    fs.writeFileSync(path.join(q.dir, 'link.json'), JSON.stringify({ address: at, key: 'c'.repeat(64), pid: 1 }));
    const r = await T.run(q, ['clipboard', 'set', 'private']);
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /isn’t TwinDesk/);
    assert.ok(!heard.includes('private') && !heard.includes('cccc'));
    s.close();
  }

  // ---- it stops itself, and answers first ----
  assert.match(await ok('plugins', 'off', 'twindesk-cli'), /is off/);
  await T.wait(() => !fs.existsSync(path.join(p.dir, 'link.json')), 'the link gone');
  assert.strictEqual(await talk(address, () => {}), '', 'nobody listens');
  a.host.stop('twindesk-cli');

  // ---- Multi-device ----
  {
    const m = T.profile('mesh');
    T.added(m);
    const up = [{ id: 'aa', name: 'Mac', os: 'mac', role: 'guest', selected: true }, { id: 'bb', name: 'Box', os: 'linux', role: 'guest' }];
    const LayoutSync = require(path.join(T.APP, 'windows/mesh/layout-sync.js'));
    let stored = null;
    const mine = [{ id: '1', x: 0, y: 0, w: 1920, h: 1080, scale: 1, primary: true, name: '' }];
    const sync = new LayoutSync({ bus: { on() {}, onPeer() {}, send() {} }, mesh: { peers: () => [], get: () => null }, selfId: 'me', knownIds: () => ['me', 'aa', 'bb'], storage: { get: () => stored, set: (l) => { stored = l; } }, myDisplays: () => mine });
    const api = { layout: require(path.join(T.APP, 'shared/mesh-layout-api.js')).createMeshLayoutApi({ layoutSync: () => sync, consent: () => null, hub: null, selfId: 'me', knownIds: () => ['me', 'aa', 'bb'] }) };
    const b = T.app(m, { system: 'win', mesh: true, up, api, actions: ({ calls }) => ({ getState: () => ({ peers: up.map((u) => ({ ...u, connected: true, state: 'connected' })), layout: sync.state(), pcScreen: { mode: 'off', targets: [] } }),
      setLayoutCell: (...x) => sync.place(...x), moveOnMap: (...x) => sync.move(...x), resetMap: () => sync.resetWorld(), setMapSkip: (on) => sync.setSkip(on), setActivePeer: (id) => calls.push(['pick', id]), disconnect: () => calls.push(['disconnect']) }) });
    await T.listening(m);
    const run = async (...x) => { const r = await T.run(m, [...x, '--json']); assert.strictEqual(r.code, 0, `${x.join(' ')}: ${r.err}`); return JSON.parse(r.out); };
    const at = (l, id) => { const c = l.cells.find((k) => k.id === id), me = l.cells.find((k) => k.id === 'me'); return [c.x - me.x, c.y - me.y]; };
    assert.deepStrictEqual(at(await run('layout', 'set', 'Mac', 'left'), 'aa'), [-1, 0]);
    assert.deepStrictEqual(at(await run('layout', 'set', 'Box', 'above', 'of', 'mac'), 'bb'), [-1, -1]);
    const grid = await run('layout', 'show');
    assert.strictEqual(grid.arranged, false);
    await run('layout', 'save', 'grid');
    // An exact place: the Mac 200 down from our top edge, on the right.
    const map = await run('layout', 'set', 'Mac', 'right', '--offset', '200');
    const spot = (l, id) => { const f = (d) => l.monitors.find((k) => k.device === d); return [f(id).x - f('me').x, f(id).y - f('me').y]; };
    assert.ok(map.arranged);
    assert.deepStrictEqual(spot(map, 'aa'), [1920, 200]);
    await run('layout', 'save', 'exact');
    assert.strictEqual((await run('layout', 'load', 'grid')).arranged, false);
    assert.deepStrictEqual(at(await run('layout', 'show'), 'bb'), at(grid, 'bb'));
    const back = await run('layout', 'load', 'exact');
    assert.deepStrictEqual([spot(back, 'aa'), spot(back, 'bb')], [spot(map, 'aa'), spot(map, 'bb')], 'every monitor where it was');
    assert.strictEqual((await run('layout', 'skip', 'off')).skip, false);
    assert.strictEqual((await T.run(m, ['layout', 'set', 'Mac', '--cell', '50,50'])).code, 1);
    assert.strictEqual((await T.run(m, ['layout', 'set', 'left'])).code, 1, 'which of the two?');
    assert.match((await T.run(m, ['layout'])).out, /My PC \*/);
    await run('kvm', 'to', 'Mac');
    assert.deepStrictEqual(b.calls.pop(), ['jumpTo', 'aa']);
    await run('disconnect', 'Box');
    assert.deepStrictEqual(b.calls.slice(-2), [['pick', 'bb'], ['disconnect']]);
    b.host.stop('twindesk-cli');
  }
  console.log('online: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
