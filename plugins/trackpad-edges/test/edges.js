// TwinDesk plugins, Trackpad edges. GPL-3.0, see LICENSE. Fingers, sound and screen made up: node test/edges.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { activate } = require('../main.js');
const { picture, time } = require('../lib/level.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../twindesk-plugin.json'), 'utf8'));

function world(change = {}) {
  const w = { set: { ...Object.fromEntries(manifest.settings.map((s) => [s.key, s.default])), ...change }, did: [], wins: [], timers: [], asked: null, slow: 0, flying: 0, most: 0 };
  const act = (...a) => async () => { w.most = Math.max(w.most, ++w.flying); await tick(w.slow); w.flying--; w.did.push(a); };
  w.sound = { level: 0.5, muted: false, mic: { level: 0.2 } };
  w.song = { title: 'Example', position: 60, duration: 300 };
  w.pad = { here: true, why: '' };
  const on = {};
  w.ctx = {
    settings: () => w.set, log() {}, onSettings: (f) => { on.set = f; }, onStop: (f) => { on.stop = f; }, handle() {},
    after: (ms, fn) => { const t = { ms, fn }; w.timers.push(t); return () => { w.timers = w.timers.filter((x) => x !== t); }; },
    ui: { page: (_id, f) => { w.page = f; }, refresh() {} },
    computer: {
      can: () => ({ sound: true, media: true, brightness: true, keyboard: false }),
      sound: { get: async () => w.sound, set: (o) => act('volume', o)(), mic: (o) => act('mic', o)() },
      brightness: { list: async () => [{ id: 'b', level: 0.9 }, { id: 'a', level: 0.4, internal: true }], set: (l, id) => act('light', l, id)() },
      keyboard: { get: async () => null, set: (l) => act('keys', l)() },
      media: { now: async () => w.song, act: (n, o) => act(n, o)() },
    },
    trackpad: { info: async () => w.pad, edges: (o, fn) => { w.asked = o; w.finger = fn; return () => { w.asked = null; }; } },
    window: { open: (o) => { const x = { o, drawn: [], on() {}, draw: (l) => x.drawn.push(l), show: () => { x.up = true; }, hide: () => { x.up = false; }, place: (p) => { x.at = p; }, close: () => { x.gone = true; } }; w.wins.push(x); return x; } },
  };
  w.change = (s) => { Object.assign(w.set, s); on.set(w.set); };
  w.stop = () => on.stop();
  w.slide = async (edge, ...by) => { w.finger({ at: 'start', edge, by: 0 }); await tick(); for (const b of by) { w.finger({ at: 'move', edge, by: b }); await tick(1); } w.finger({ at: 'end', edge, by: by.at(-1) }); await tick(10); };
  activate(w.ctx);
  return w;
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

(async () => {
  let w = world();
  assert.deepStrictEqual(w.asked, { edges: ['left', 'right', 'top'], size: 0.06 }, 'only the edges in use');

  await w.slide('right', 0.1, 0.3);
  near(w.did.at(-1)[1].level, 0.8);
  await w.slide('right', 0.9);
  assert.strictEqual(w.did.at(-1)[1].level, 1, 'no further than full');
  await w.slide('left', -0.1);
  assert.deepStrictEqual([w.did.at(-1)[0], w.did.at(-1)[2]], ['light', 'a'], 'the display that is built in');
  near(w.did.at(-1)[1], 0.3);

  // A tap in the edge changes nothing that a level has to be written for twice, and never the place in a song.
  w.did = [];
  await w.slide('top', 0);
  assert.deepStrictEqual(w.did, []);
  await w.slide('top', 0.1, 0.25);
  assert.deepStrictEqual(w.did, [['seek', { pos: 90 }]], 'once, as the finger lifts');
  w.song = null;
  await w.slide('top', 0.5);
  assert.strictEqual(w.did.length, 1, 'nothing plays: nothing happens');
  w.song = { title: 'Example', position: 1, duration: 0 };
  await w.slide('top', 0.5);
  assert.strictEqual(w.did.length, 1, 'a live stream has no place to go to');

  // A slow display: one change at a time, and the last one is where the finger stopped.
  w.did = []; w.slow = 20; w.most = 0;
  w.finger({ at: 'start', edge: 'left', by: 0 });
  for (let i = 1; i <= 40; i++) { w.finger({ at: 'move', edge: 'left', by: i / 100 }); await tick(1); }
  w.finger({ at: 'end', edge: 'left', by: 0.4 });
  await tick(100);
  assert.strictEqual(w.most, 1);
  assert.ok(w.did.length < 12, `${w.did.length} changes`);
  near(w.did.at(-1)[1], 0.8);
  w.slow = 0;

  // A finger down before the last slide's changes are done: each ends where it should.
  w.did = [];
  w.finger({ at: 'start', edge: 'right', by: 0 }); w.finger({ at: 'move', edge: 'right', by: 0.2 }); w.finger({ at: 'end', edge: 'right', by: 0.2 });
  await tick(20);
  near(w.did.at(-1)[1].level, 0.7);

  // More sound takes it out of silence; less doesn't.
  w.sound = { level: 0.5, muted: true, mic: { level: 0.2 } }; w.did = [];
  await w.slide('right', -0.1);
  assert.ok(!w.did.some((d) => 'muted' in d[1]));
  await w.slide('right', 0.1);
  assert.strictEqual(w.did.at(-1)[1].muted, false);

  // Settings: another thing at an edge, speed, the other way round.
  w.change({ bottom: 'track', right: 'mic', speed: '0.5', flip: true, width: '0.1' });
  assert.deepStrictEqual(w.asked, { edges: ['left', 'right', 'top', 'bottom'], size: 0.1 });
  w.did = [];
  await w.slide('right', -0.4);
  near(w.did.at(-1)[1].level, 0.4);
  w.song = { title: 'Example' }; w.did = [];
  await w.slide('bottom', 0.2);
  assert.deepStrictEqual(w.did, [], 'not far enough');
  await w.slide('bottom', 0.6);
  assert.deepStrictEqual(w.did.map((d) => d[0]), ['prev']);

  // Its window: one, no page, hidden after the slide and then closed.
  assert.strictEqual(w.wins.length, 1);
  const win = w.wins[0];
  assert.ok(win.o.draw && win.o.clickThrough && win.o.focusable === false && !win.o.html);
  assert.strictEqual(w.timers.length, 1);
  w.timers.pop().fn();
  assert.strictEqual(win.up, false);
  w.timers.pop().fn();
  assert.ok(win.gone && !w.timers.length, 'at rest: no window and no timer');
  w.change({ show: false });
  await w.slide('left', 0.1);
  assert.strictEqual(w.wins.length, 1, 'switched off: not shown');

  // All off: the trackpad isn't read.
  w.change({ left: 'none', right: 'none', top: 'none', bottom: 'none' });
  assert.strictEqual(w.asked, null);

  // The page says what isn't there.
  w = world({ bottom: 'keys' });
  w.page(); await tick();
  assert.match(w.page()[0].note.text, /Keyboard light/);
  w.pad = { here: false, why: 'No trackpad found' };
  w = world(); w.pad = { here: false, why: 'No trackpad found' };
  w.page(); await tick();
  assert.strictEqual(w.page()[0].note.text, 'No trackpad found');
  w.stop();

  assert.deepStrictEqual([time(5), time(65), time(3725)], ['0:05', '1:05', '1:02:05']);
  for (const e of ['left', 'top']) for (const [k, v] of [['volume', { level: 0 }], ['seek', { level: 0.5, pos: 30, duration: 60 }], ['track', { turn: '', title: 'x' }], ['keys', { level: 1 }]]) {
    const p = picture(e, k, v);
    assert.ok(p.list.every((x) => x.path || x.box) && !JSON.stringify(p).includes('null'), `${e} ${k}`);
  }
  console.log('trackpad-edges: ok');
})().catch((e) => { console.error(e); process.exit(1); });
