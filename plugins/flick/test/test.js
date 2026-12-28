// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// Every scene, side, size and speed: the file goes from the edge to its place (or over the edge), never jumps, and it ends.
// The page itself runs here, without a screen: a canvas that only checks its numbers. No TwinDesk needed.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dir = path.join(__dirname, '..'), manifest = require('../twindesk-plugin.json');

const options = (key) => manifest.settings.find((s) => s.key === key).options.map((o) => o.value);
function page() {
  let depth = 0;
  const grad = { addColorStop: (k, c) => assert(k >= 0 && k <= 1 && /^(#[0-9a-f]{3,6}|rgba?\([\d., e-]+\))$/i.test(c), `colour ${k} ${c}`) };
  const g = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 20 }) : (...a) => {
      for (const v of a) if (typeof v === 'number') assert(Number.isFinite(v), `${String(k)}(${a})`);
      if (k === 'arc' || k === 'createRadialGradient' || k === 'ellipse') assert(a.slice(2, k === 'ellipse' ? 4 : 3).every((r) => r >= 0), `${String(k)}: a radius under 0`);
      if (k === 'save') depth++;
      if (k === 'restore') assert(--depth >= 0);
      if (/Gradient/.test(k)) return grad;
    }),
    set: (t, k, v) => { if (typeof v === 'number') assert(Number.isFinite(v), String(k)); t[k] = v; return true; },
  });
  const canvas = () => ({ getContext: () => g });
  const w = { console, Math, matchMedia: () => ({ matches: false }), document: { getElementById: canvas, createElement: canvas }, Image: class {}, closed: 0 };
  let cb = null, t = 1000;
  w.requestAnimationFrame = (f) => { cb = f; return 1; };
  w.TwinDesk = { onMessage: (f) => { w.say = f; }, close: () => { w.closed++; } };
  vm.createContext(w);
  for (const f of ['engine.js', 'water.js', 'scenes.js', 'backdrop.js', 'swirl.js', 'gate.js', 'run.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), w, { filename: f });
  vm.runInContext('globalThis.names = Object.keys(SCENES); const draw0 = drawFiles; drawFiles = (g, p, Z) => { globalThis.last = { ...p }; draw0(g, p, Z); }', w);
  w.run = (ms, seen) => { for (let i = 0; i < ms / 16; i++) { const f = cb; cb = null; if (!f) return; f(t += 16); if (seen) seen(w.last); assert.equal(depth, 0); } };
  w.idle = () => !cb;
  return w;
}

const w = page();
assert.deepEqual(options('style'), ['none', 'surprise', ...w.names]);
assert.deepEqual(options('drag'), options('style'));
for (const v of options('style')) for (const of of ['', 'drag']) assert(fs.statSync(path.join(dir, 'pictures', of, v + '.png')).size < 24e3, 'its picture');
const W = 1920, H = 1080, sides = { left: [0, 1, 0], right: [1, -1, 0], top: [0, 0, 1], bottom: [1, 0, -1] };
const event = (side, at, o) => { const [far, dx, dy] = sides[side], x = dx ? far * W : at * W, y = dx ? at * H : far * H; return { side, at, x, y, dx, dy, width: W, height: H, land: { x: x + dx * 520, y: y + dy * 389 }, count: 2, files: [{ name: 'a.jpg', thumb: 'x' }, { name: 'b', dir: true }], drag: false, leaving: false, ...o }; };
for (const style of w.names) for (const side of Object.keys(sides)) for (const at of [0, 0.4, 1]) for (const size of side === 'left' ? options('size') : ['normal']) {
  const data = { style, size, speed: size === 'small' ? 'slow' : 'quick', much: 'more', colour: at ? '#2f8cff' : 'own' }, who = `${style} ${side} ${at} ${size}`;
  const e = event(side, at, { data });
  // Held, moved, let go: it lands in its place, and goes.
  w.closed = 0;
  w.say({ ...e, do: 'hold' }); w.run(700); w.say({ do: 'at', x: e.x, y: e.y, at }); w.run(100);
  let there = 1e9, was = null, jump = 0;
  w.say({ ...e, do: 'go' });
  w.run(7000, (p) => { if (p.a > 0.5) there = Math.min(there, Math.hypot(p.x - e.land.x, p.y - e.land.y)); if (was && p.a > 0.5 && was.a > 0.5 && p.s > 0.2) jump = Math.max(jump, Math.hypot(p.x - was.x, p.y - was.y)); was = p; });
  assert(there < 8, `${who}: lands (${there.toFixed(0)} px off)`);
  assert(jump < (style === 'storm' ? 900 : 230), `${who}: never jumps (${jump.toFixed(0)} px)`);
  assert(w.closed === 1 && w.idle(), `${who}: ends, and nothing runs`);
  // Leaving without being held first; and taken back.
  w.say({ ...e, do: 'go', leaving: true, land: undefined }); w.run(7000);
  assert.equal(w.closed, 2, `${who}: leaves`);
  w.say({ ...e, do: 'hold' }); w.run(500); w.say({ do: 'off' }); w.run(3000);
  assert.equal(w.closed, 3, `${who}: taken back`);
}
// Carried: with the pointer until it's dropped, and idle while that keeps still.
for (const style of [...w.names, 'surprise']) {
  w.closed = 0;
  w.say({ ...event('left', 0.5, { data: { style } }), do: 'go', drag: true });
  w.run(300); w.say({ do: 'follow', x: 900, y: 500 }); w.run(9000);
  assert(!w.closed && w.idle(), `${style}: carried, still, nothing runs`);
  assert(Math.hypot(w.last.x - 900, w.last.y - 500) < 170, `${style}: by the pointer`);
  w.say({ do: 'follow', x: 1200, y: 700 }); w.run(2000);
  assert(Math.abs(w.last.x - 1200) < 5, `${style}: and after it`);
  w.say({ do: 'drop' }); w.run(3000);
  assert.equal(w.closed, 1, `${style}: dropped`);
}

// The plugin: one scene for each change, none for TwinDesk's own.
const calls = [], drags = [], card = {}, ops = {};
let settings = { style: 'ufo', drag: 'none', colour: 'own', size: 'normal', speed: 'normal', much: 'normal' }, changed;
require('../main.js').activate({ settings: () => settings, save: (o) => { settings = { ...settings, ...o }; changed(); }, handle: (n, f) => { ops[n] = f; }, onSettings: (f) => { changed = f; }, flick: { set: (s) => calls.push(s), setDrag: (s) => drags.push(s), why: () => '', preview: () => {} }, ui: { refresh() {}, card: (_id, f) => { card.rows = f; } } });
changed();
const { drag: _d, ...look } = settings;
assert.deepEqual(calls, [{ html: 'scene.html', data: look, light: '#2bff77' }]);
assert.deepEqual(drags, [null]);
assert.equal(card.rows().rows[0].pick.options.length, 11);
for (const n of [0, 1]) assert(card.rows().rows[n].pick.options.every((o) => o.image.startsWith('data:image/png;base64,') && o.image.length < 32 * 1024));
ops.style({ value: 'none' });
assert.equal(calls[1], null);
assert.equal(card.rows().rows.length, 3);
for (const value of options('drag').slice(1)) { ops.drag({ value }); assert.equal(drags.pop().data.style, value); }
assert.equal(calls.length, 2, 'the flick keeps its own');
assert.equal(card.rows().rows.length, 7);
console.log('flick: ok');
