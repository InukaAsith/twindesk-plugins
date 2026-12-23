// TwinDesk plugins. GPL-3.0, see LICENSE.
// The command without TwinDesk running: made-up profiles of Windows, Mac and Linux, one-to-one and Multi-device, read back
// with each app's own code. Many at once, damaged files, an app that starts meanwhile. node test/offline.js
'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const T = require('./lib.js');

const SYS = { win: 'windows', mac: 'mac', linux: 'linux' };
const TOKEN = 'SECRETTOKEN';
function make(system, multi, x = {}) {
  const p = T.profile(`${system}${multi ? '-multi' : ''}`);
  T.left(p, { system });
  const kvm = { pcSide: system === 'mac' ? 'left' : 'right', linked: true, linkedBy: { aa: true } };
  p.put('settings.json', { rev: 30, ...(system === 'mac' ? { macId: 'me', macName: 'My Mac' } : {}), kvm, clipboard: { enabled: true, send: false }, deckObs: { port: 4455, pass: TOKEN }, ...x });
  if (system !== 'mac') p.put('device.json', { id: 'me', name: 'My PC' });
  const pc = { id: 'aa', name: 'Work', os: 'win', token: TOKEN }, two = { id: 'bb', name: 'Box', os: 'linux', tokenHash: TOKEN };
  if (system === 'mac') { p.put('hosts.json', [pc]); p.put('paired.json', [two]); } else { p.put('pairing.json', { macId: 'aa', macName: 'Work', os: 'win', token: TOKEN }); p.put('paired.json', [two]); }
  if (multi) p.put('multi.json', { on: true, mesh: { autoJoin: false, chosen: true, debug: { allow: ['aa'] } }, mgr: { x: 1 }, kvm: { edges: { left: 'aa' } }, layout: { rev: 5, by: 'aa', cells: { me: { x: 0, y: 0 }, aa: { x: 1, y: 0 }, bb: { x: 2, y: 0 } } }, layoutDisplays: { aa: [{ id: '1', x: 0, y: 0, w: 1000, h: 800, scale: 1, primary: true }] } });
  return p;
}
const cli = async (p, args, o) => { const r = await T.run(p, args, o); assert.ok(!(r.out + r.err).includes(TOKEN), 'no key is ever printed'); return r; };
const ok = async (p, ...a) => { const r = await cli(p, a); assert.strictEqual(r.code, 0, `${a.join(' ')}: ${r.err}`); return r.out; };
const js = async (p, ...a) => JSON.parse(await ok(p, ...a, '--json'));

// What Chromium leaves while TwinDesk runs on that profile.
function pretend(p) {
  if (process.platform !== 'win32') { fs.symlinkSync(`host-${process.pid}`, path.join(p.user, 'SingletonLock')); return Promise.resolve(() => fs.rmSync(path.join(p.user, 'SingletonLock'))); }
  // Held open and shared for reading only, as Chromium does; Node can't, so PowerShell does.
  const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f = [IO.File]::Open($env:TD_LOCK, 'Create', 'Write', 'Read'); [Console]::Out.WriteLine('held'); [void][Console]::In.ReadLine(); $f.Close(); [IO.File]::Delete($env:TD_LOCK); [Console]::Out.WriteLine('gone')"], { env: { ...process.env, TD_LOCK: path.join(p.user, 'lockfile') } });
  return new Promise((resolve) => c.stdout.once('data', () => resolve(() => new Promise((r) => { c.on('close', r); c.stdin.end('\n'); }))));
}

(async () => {
  for (const system of ['win', 'mac', 'linux']) {
    // ---- one-to-one ----
    const p = make(system, false, { pairSync: { aa: { clipboard: { out: false, in: false } }, bb: { clipboard: { out: false, in: false } } } });
    const before = p.get('settings.json');
    const st = await js(p, 'status');
    assert.deepStrictEqual([st.running, st.multi, st.paired, st.layout.side], [false, false, 2, 'left'], system);
    assert.deepStrictEqual((await js(p, 'pair', 'list')).map((d) => d.name), ['Work', 'Box']);
    assert.deepStrictEqual(p.get('settings.json'), before, 'reading writes nothing');
    assert.ok(!fs.existsSync(path.join(p.dir, 'backup')));

    const r = await cli(p, ['mouse', 'speed', '1.75']);
    assert.deepStrictEqual([r.code, r.out], [0, 'kvm.speed = 1.75\n']);
    assert.match(r.err, /applies when it starts/);
    const now = p.get('settings.json');
    assert.strictEqual(now.kvm.speed, 1.75);
    assert.strictEqual(now.deckObs.pass, TOKEN, 'what isn’t the command’s stays');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(p.dir, 'backup', 'settings.json'), 'utf8')), before, 'the copy');
    const best = system === 'mac' ? '4' : '3';
    assert.strictEqual((await cli(p, ['mouse', 'speed', '4.5'])).code, 2);
    await ok(p, 'mouse', 'speed', best);

    assert.strictEqual((await js(p, 'layout', 'set', 'above')).side, 'top');
    assert.strictEqual(p.get('settings.json').kvm.pcSide, system === 'mac' ? 'top' : 'bottom');
    const l = await js(p, 'layout', 'set', 'Work', 'right', '--offset', '-120');
    assert.deepStrictEqual([l.side, l.along, l.applies], ['right', -120, 'start']);

    // Remembered for each pair: off goes for all, on doesn't switch on what was off with one of several.
    await ok(p, 'kvm', 'off');
    assert.deepStrictEqual([p.get('settings.json').kvm.linked, p.get('settings.json').kvm.linkedBy.aa], [false, false]);
    const on = await cli(p, ['settings', 'set', 'clipboard.send', 'on']);
    assert.match(on.err, /Still off with Work, Box/);
    assert.strictEqual(p.get('settings.json').pairSync.aa.clipboard.out, false);
    assert.match((await cli(p, ['settings', 'set', 'clipboard.receive', 'on'])).err, /Only you/);

    // Back to a new TwinDesk's values.
    await ok(p, 'settings', 'reset', 'kvm.speed');
    assert.strictEqual(p.get('settings.json').kvm.speed, 1);
    await ok(p, 'mouse', 'speed', '2');
    const all = await cli(p, ['settings', 'reset', '--all']);
    assert.ok([0, 1].includes(all.code), all.err);
    assert.strictEqual(p.get('settings.json').kvm.speed, 1);
    assert.ok(!fs.readdirSync(p.dir).some((f) => f.startsWith('new-')));

    for (const x of [['kvm', 'home'], ['mouse', 'lock', 'on'], ['clipboard', 'get'], ['connect', 'Work'], ['send', __filename], ['watch'], ['actions', 'list'], ['plugins', 'list'], ['share', 'list']]) {
      const n = await cli(p, x);
      assert.deepStrictEqual([n.code, n.out], [3, ''], x.join(' '));
      assert.match(n.err, /needs TwinDesk running.*--hidden/);
    }
    assert.ok((await js(p, 'monitors')).length === 1);

    // ---- Multi-device ----
    const m = make(system, true), was = m.get('multi.json');
    const at = (x) => Object.fromEntries(x.cells.map((c) => [c.id, [c.x - x.cells.find((k) => k.id === 'me').x, c.y - x.cells.find((k) => k.id === 'me').y]]));
    const g = await js(m, 'layout', 'set', 'Work', 'left');
    assert.deepStrictEqual(at(g).aa, [-1, 0], system);
    const got = m.get('multi.json');
    assert.ok(got.layout.rev > 5 && got.layout.by === 'me', 'newer, so the other devices take it');
    assert.deepStrictEqual([got.on, got.mgr, got.mesh.autoJoin, got.mesh.debug.allow, got.layoutDisplays], [true, was.mgr, false, ['aa'], was.layoutDisplays]);
    assert.ok(!('layout' in m.get('settings.json')) && !('mesh' in m.get('settings.json')));
    // The app's own code reads the same layout from it.
    const load = system === 'mac' ? `const s=require(process.argv[1]+'/mac/mesh/store.js');s.init(process.argv[2]);console.log(JSON.stringify(s.loadSettings().layout))` : `const fs=require('fs');const s=require(process.argv[1]+'/${SYS[system]}/mesh/settings.js');console.log(JSON.stringify(s.load({read:(n,d)=>{try{return JSON.parse(fs.readFileSync(process.argv[2]+'/'+n))}catch(_){return d}}}).layout))`;
    const seen = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', load, T.APP, m.user], { encoding: 'utf8' }));
    assert.deepStrictEqual(seen.cells, got.layout.cells);
    // On the map: Work's monitor is 1000 by 800, ours 1920 by 1080.
    assert.match((await cli(m, ['layout', 'set', 'Work', 'right', '--offset', '100'])).err, /in the way/, 'Box is there');
    await ok(m, 'layout', 'set', 'Box', 'above');
    const map = await js(m, 'layout', 'set', 'Work', 'right', '--offset', '100');
    const mon = (id) => map.monitors.find((k) => k.device === id);
    assert.deepStrictEqual([mon('aa').x - mon('me').x, mon('aa').y - mon('me').y], [1920, 100]);
    await ok(m, 'layout', 'save', 'one'); await ok(m, 'layout', 'reset');
    assert.strictEqual((await js(m, 'layout', 'show')).arranged, false);
    const again = await js(m, 'layout', 'load', 'one');
    assert.deepStrictEqual(again.monitors, map.monitors);
  }

  // ---- damaged files: nothing written, and it says so ----
  for (const [file, text] of [['settings.json', '{"kvm": {'], ['settings.json', ''], ['multi.json', 'x']]) {
    const p = make('win', false);
    p.put(file, text);
    for (const x of [['mouse', 'speed', '2'], ['settings', 'list']]) { const r = await cli(p, x); assert.strictEqual(r.code, 4, r.err); assert.match(r.err, new RegExp(`${file} is damaged. Nothing was changed`)); }
    assert.strictEqual(fs.readFileSync(path.join(p.user, file), 'utf8'), text);
    assert.strictEqual((await cli(p, ['doctor'])).code, 1);
  }
  { // odd, but whole: the app's own code makes sense of it
    const p = make('win', false);
    p.put('settings.json', { kvm: 7, keys: null, ui: [] });
    await ok(p, 'mouse', 'speed', '2');
    assert.strictEqual(p.get('settings.json').kvm.speed, 2);
  }

  // ---- ten at once: each one's change is there, no file half written, no lock left ----
  {
    const p = make('win', false);
    const sets = [['kvm.speed', '2'], ['kvm.resistancePx', '200'], ['kvm.reverseScroll', 'on'], ['keys.hotkey', 'ShiftRight'], ['app.hud', 'off'], ['ui.theme', 'dark'], ['clipboard.historySize', '7'], ['notifs.hideText', 'on'], ['ui.accent', '#112233'], ['kvm.shakeLevel', 'firm']];
    let stop = false, reads = 0;
    const reader = (async () => { while (!stop) { try { p.get('settings.json'); reads++; } catch (e) { if (e instanceof SyntaxError) throw e; } await new Promise((r) => setTimeout(r, 2)); } })();
    const all = await Promise.all(sets.map((s) => cli(p, ['settings', 'set', ...s])));
    stop = true; await reader;
    assert.ok(all.every((r) => r.code === 0), all.map((r) => r.err).join(''));
    const s = p.get('settings.json');
    assert.deepStrictEqual([s.kvm.speed, s.kvm.resistancePx, s.kvm.reverseScroll, s.keys.hotkey, s.app.hud, s.ui.theme, s.clipboard.historySize, s.notifs.hideText, s.ui.accent, s.kvm.shakeLevel], [2, 200, true, 'ShiftRight', false, 'dark', 7, true, '#112233', 'firm']);
    assert.ok(reads > 10);
    assert.ok(![...fs.readdirSync(p.dir), ...fs.readdirSync(p.user)].some((f) => /\.lock|\.tmp/.test(f)));
    // A lock a killed command left doesn't stop the next.
    fs.writeFileSync(path.join(p.dir, 'files.lock'), '999999');
    await ok(p, 'mouse', 'speed', '1');
    fs.writeFileSync(path.join(p.dir, 'files.lock'), String(process.pid));
    assert.strictEqual((await cli(p, ['mouse', 'speed', '2'])).code, 4, 'one that lives does');
    fs.rmSync(path.join(p.dir, 'files.lock'));
  }

  // ---- TwinDesk runs, but the plugin doesn't answer; or it starts just then ----
  {
    const p = make('win', false), before = p.get('settings.json');
    const gone = await pretend(p);
    const r = await cli(p, ['mouse', 'speed', '2']);
    assert.strictEqual(r.code, 3, r.err);
    assert.match(r.err, /running but doesn’t answer/);
    assert.deepStrictEqual(p.get('settings.json'), before);
    await gone();
    assert.strictEqual(require('../cli/offline.js').running(p.user), false);
    const { Files } = require('../cli/offline.js');
    const f = new Files({ userData: p.user, dir: p.dir, app: T.APP, system: 'win', info: JSON.parse(fs.readFileSync(path.join(p.dir, 'cli.json'), 'utf8')) });
    let off;
    await assert.rejects(f.batch(async () => { await f.call('set', 'kvm.speed', 2); off = await pretend(p); }), (e) => e.exit === 4 && /started just now/.test(e.message));
    await off();
    assert.deepStrictEqual(p.get('settings.json'), before, 'the app has them now');
    // Another program changed the file after it was read.
    await assert.rejects(f.batch(async () => { await f.call('set', 'kvm.speed', 2); p.put('settings.json', { ...before, extra: 1 }); }), (e) => e.exit === 4);
    assert.strictEqual(p.get('settings.json').extra, 1);
    // An import that fails half way changes nothing.
    await assert.rejects(f.batch(async () => { await f.call('set', 'kvm.speed', 2.5); throw new Error('x'); }), /x/);
    assert.notStrictEqual(p.get('settings.json').kvm.speed, 2.5);
  }
  { // switched off in TwinDesk: the command is too
    const p = make('win', false);
    p.put('plugins.json', { installed: { 'twindesk-cli': { on: false } } });
    assert.match((await cli(p, ['status'])).err, /switched off/);
  }
  { // share start and start: what TwinDesk is started with (a small program stands in for it)
    const p = make('win', false), out = path.join(p.user, 'started.json'), fake = path.join(p.user, 'fake.js');
    fs.writeFileSync(fake, `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({ a: process.argv.slice(2), node: process.env.ELECTRON_RUN_AS_NODE || '' }))`);
    T.left(p, { start: process.execPath, args: [fake] });
    await ok(p, 'start', '--hidden');
    await T.wait(() => fs.existsSync(out) && fs.statSync(out).size, 'started');
    assert.deepStrictEqual(p.get('started.json'), { a: ['--hidden'], node: '' }, 'as TwinDesk, not as Node');
    T.left(p, { start: path.join(p.user, 'nothing') });
    assert.strictEqual((await cli(p, ['start'])).code, 3);
  }
  console.log('offline: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
