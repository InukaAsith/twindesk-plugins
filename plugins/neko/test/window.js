// The cat in TwinDesk 4's own window (window.js), against a fake one: `node test/window.js`. It walks as far as its speed says, stops
// by the pointer, goes to an edge and says so, changes level with a new window, and ends with it.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { can, Cat, SETS } = require('../window.js');
const sprites = require('../sprites.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sheet = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neko-')), 'x.png');
fs.writeFileSync(sheet, sprites.sheetPng());
const wins = [];
let pointer = { x: 900, y: 500 };
const ctx = { system: { os: 'win' }, window: {
  materials: () => [], pointer: () => ({ ...pointer }), displays: async () => [{ x: 0, y: 0, width: 1920, height: 1080 }],
  open: (o) => { const w = { o, msgs: [], places: [], on: (n, fn) => { w[n] = fn; }, send: (m) => w.msgs.push(m), place: (p) => w.places.push(p.at), show: () => { w.there = true; }, hide: () => { w.there = false; }, close: () => { w.gone = true; } }; wins.push(w); return w; },
} };

(async () => {
  assert.ok(can(ctx) && !can({ system: { os: 'win' } }) && !can({ system: { os: 'win' }, window: {} }), 'only where TwinDesk draws it');
  const c = new Cat(ctx, () => 0.5), said = [];
  let code = null;
  c.stdout.on('data', (s) => said.push(JSON.parse(s)));
  c.on('exit', (n) => { code = n; });
  const cmd = (o) => c.stdin.write(JSON.stringify(o) + '\n'), heard = (ev) => said.filter((m) => m.ev === ev);
  await sleep(50);
  assert.deepStrictEqual(heard('ready')[0].screens, [{ x: 0, y: 0, w: 1920, h: 1080 }]);
  assert.deepStrictEqual([heard('cur')[0].x, heard('cur')[0].y], [900, 500], 'the pointer');
  cmd({ cmd: 'cfg', sheet, scale: 1.5, speed: 20, level: 'top' });
  assert.strictEqual(heard('cfgd')[0].size, 48);
  const w = wins[0];
  assert.ok(w.o.clickThrough && w.o.over && !w.o.desktop && w.o.focusable === false && w.there === false, 'over the windows, not in the way');
  assert.ok(/^data:image\/png;base64,/.test(w.msgs[0].sheet) && w.msgs[0].size === 48, 'its sheet');

  cmd({ cmd: 'show', x: 200, y: 500 });
  cmd({ cmd: 'chase' });
  assert.ok(w.there, 'it shows');
  await sleep(1800); // it gets up for 0.7 s, then runs 300 points a second
  const ran = c.x - 200;
  assert.ok(ran > 200 && ran < 360, 'speed: ' + ran);
  assert.ok(w.msgs.some((m) => m.at === SETS.E[0]) && w.msgs.some((m) => m.at === SETS.E[1]), 'it runs to the right');
  await sleep(1600);
  const gap = 900 - c.x;
  assert.ok(gap > 50 && gap < 73, 'it stops by the pointer: ' + gap);
  const n = w.places.length;
  await sleep(300);
  assert.strictEqual(w.places.length, n, 'at rest it isn’t moved');
  assert.strictEqual(w.msgs[w.msgs.length - 1].at, SETS.idle[0], 'it sits');

  cmd({ cmd: 'goto', x: 1000, y: 500, side: 'right', id: 'a' });
  await sleep(2600);
  assert.deepStrictEqual(heard('arrived'), [{ ev: 'arrived', id: 'a' }], 'there, once');
  assert.ok(Math.abs(c.x - 1000) < 1 && w.msgs.some((m) => m.at === SETS.scratchWallE[1]), 'it scratches the wall');

  cmd({ cmd: 'cfg', sheet, scale: 2, speed: 20, level: 'desktop' });
  assert.ok(w.gone && wins[1].o.desktop && !wins[1].o.over && wins[1].o.width === 64 && wins[1].there !== false, 'on the desktop: another window, shown');
  assert.strictEqual(code, null, 'closing the old one isn’t the end');
  cmd({ cmd: 'hide' });
  assert.strictEqual(wins[1].there, false);
  cmd({ cmd: 'cfg', sheet: '/nowhere.png', scale: 2, speed: 20, level: 'desktop' });
  assert.ok(heard('error').length === 1 && code === null, 'a sheet that can’t be read is said');
  wins[1].closed();
  assert.strictEqual(code, 1, 'its window closed: it ended');
  assert.strictEqual(c.stdin.writable, false);
  console.log('neko window: ok');
})().catch((e) => { console.error(e); process.exit(1); });
