// TwinDesk plugins. GPL-3.0, see LICENSE.
// The playing (ui/play.js) in a made-up window with its own clock: keys, mouse and controller in, touches out.
// Run: node plugins/key-mapping/test/play.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const K = require('../lib/keys.js');
const M = require('../lib/model.js');

const CODE = fs.readFileSync(path.join(__dirname, '../ui/play.js'), 'utf8');
const NAMES = Object.fromEntries(Object.entries(M.KINDS).map(([t, k]) => [t, k.keys.map((x) => x[0])]));
const BIT = [1, 4, 2, 8, 16];

// A window of 1000 x 500 with a layer in it. t: ms since the start; run(ms) lets time pass, a frame each 16 ms.
function win(controls, o = {}) {
  const size = o.size || { width: 1000, height: 500 };
  const w = { t: 1000, touches: [], scrolls: [], locks: [], phone: [], said: [], frames: 0, focus: true, pads: [] };
  let jobs = [], seq = 0, frame = null, fn = null;
  const on = {}, dom = {};
  const node = () => ({ style: {}, classList: { toggle() {}, remove() {} }, append() {}, replaceChildren(...x) { this.kids = x; }, addEventListener(n, f) { (dom[n] ||= new Set()).add(f); }, removeEventListener(n, f) { if (dom[n]) dom[n].delete(f); }, set textContent(x) { if (x) w.said.push(x); } });
  const scheme = M.scheme({ format: M.FORMAT, version: 1, name: 'Test', landscape: controls, ...(o.portrait ? { portrait: o.portrait } : {}) });
  const layer = {
    data: { scheme, chips: { landscape: scheme.landscape.flatMap(M.chips), portrait: scheme.portrait.flatMap(M.chips) }, keys: NAMES, fingers: o.fingers || 10,
      prefs: { overlay: true, opacity: 0.6, sens: 1, invertY: false, padSens: 1, dead: 0.15, typeKey: 'Backquote', typeLabel: '`', ...o.prefs } },
    root: node(), size, canvasRect: { x: 0, y: 32, width: 1000, height: 500 }, locked: false,
    capture(f) { fn = f; },
    touch: (a, id, x, y) => w.touches.push([a, id, Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000, w.t]),
    scroll: (...a) => w.scrolls.push(a),
    pointerLock(v) { w.locks.push(v); if (v !== layer.locked) { layer.locked = v; jobs.push({ id: ++seq, at: w.t + 1, fn: () => on.lock(v) }); } },
    on: (n, f) => { on[n] = f; },
  };
  const g = {
    layer, performance: { now: () => w.t }, Math, Set, Map, Object, String, Array, console,
    setTimeout: (f, ms) => { jobs.push({ id: ++seq, at: w.t + ms, fn: f }); return seq; }, clearTimeout: (id) => { jobs = jobs.filter((j) => j.id !== id); },
    requestAnimationFrame: (f) => { frame = f; return 1; }, cancelAnimationFrame: () => { frame = null; },
    document: { createElement: node, getElementById: node, documentElement: {}, hasFocus: () => w.focus }, ResizeObserver: class { observe() {} disconnect() {} },
    navigator: { getGamepads: () => { w.polls = (w.polls || 0) + 1; return w.pads; } },
    KeyboardEvent: class { constructor(type, x) { Object.assign(this, x, { type }); } },
  };
  const canvasNode = node();
  g.document.getElementById = () => canvasNode;
  g.window = { addEventListener: canvasNode.addEventListener, removeEventListener: canvasNode.removeEventListener, dispatchEvent: (e) => { if (!(fn && fn(e))) w.phone.push([e.type, e.code]); } };
  vm.runInNewContext(`(function (layer) {${CODE}\n})(layer)`, g);
  const mods = { shift: false, ctrl: false, alt: false, meta: false };
  const flag = (code, v) => { const m = /^(Shift|Control|Alt|Meta)/.exec(code); if (m) mods[{ Shift: 'shift', Control: 'ctrl', Alt: 'alt', Meta: 'meta' }[m[1]]] = v; };
  let buttons = 0, at = { x: 0.5, y: 0.5 };
  Object.defineProperties(w, Object.getOwnPropertyDescriptors({
    layer, mods,
    event: (e) => (fn ? fn(e) : false),
    get capturing() { return !!fn; }, get idle() { return !frame && !jobs.length; },
    down(code, x) { flag(code, true); return w.event({ type: 'keydown', code, repeat: false, ...mods, ...x }); },
    up(code) { flag(code, false); return w.event({ type: 'keyup', code, repeat: false, ...mods }); },
    // As the browser tells it: a second button while one is held is a move that names it, or (a newer TwinDesk) a press.
    mdown(b, x = at.x, y = at.y, raw) { const first = !buttons; buttons |= BIT[b]; at = { x, y }; return w.event({ type: first || !raw ? 'mousedown' : 'mousemove', button: b, buttons, ...at, dx: 0, dy: 0, pointer: 'mouse', ...mods }); },
    mup(b, raw) { buttons &= ~BIT[b]; return w.event({ type: !buttons || !raw ? 'mouseup' : 'mousemove', button: b, buttons, ...at, dx: 0, dy: 0, pointer: 'mouse', ...mods }); },
    move(x, y, dx = 0, dy = 0, more) { at = { x, y }; return w.event({ type: 'mousemove', button: -1, buttons, ...at, dx, dy, pointer: 'mouse', ...mods, ...more }); },
    lost(b) { buttons &= ~BIT[b]; },
    wheel: (dy) => w.event({ type: 'wheel', deltaX: 0, deltaY: dy, button: 0, buttons, ...at, dx: 0, dy: 0, pointer: 'mouse', ...mods }),
    blur() { return w.event({ type: 'blur' }); },
    size(s) { layer.size = s; on.size(s); }, stop: () => on.stop(), esc() { layer.locked = false; on.lock(false); },
    dom: (n, e = {}) => { for (const f of [...(dom[n] || [])]) f({ preventDefault() {}, stopImmediatePropagation() {}, ...e }); },
    run(ms) {
      const end = w.t + ms;
      while (w.t < end) {
        const next = Math.min(end, Math.floor(w.t / 16) * 16 + 16);
        for (;;) { const j = jobs.filter((x) => x.at <= next).sort((a, b) => a.at - b.at || a.id - b.id)[0]; if (!j) break; jobs = jobs.filter((x) => x !== j); w.t = Math.max(w.t, j.at); j.fn(); }
        w.t = next;
        if (next % 16 === 0 && frame) { const f = frame; frame = null; w.frames++; f(w.t); }
      }
    },
    take() { const x = w.touches.map((v) => v.slice(0, 4)); w.touches.length = 0; return x; },
    get down10() { const s = new Set(); for (const [a, id] of w.all) { if (a === 'down') { assert.ok(!s.has(id), 'one press for each finger'); s.add(id); } else { assert.ok(s.has(id), `${a} of a finger that is down`); if (a === 'up') s.delete(id); } } return s.size; },
    all: [],
  }));
  const push = w.touches.push.bind(w.touches);
  w.touches.push = (x) => { w.all.push(x); return push(x); };
  return w;
}
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const tap = (key, x, y, o) => ({ type: 'tap', key, x, y, ...o });
const clean = (w, what) => { assert.strictEqual(w.down10, 0, `${what}: no finger stays`); };

test('tap spot: in the key’s own event, held, let go; repeats and other keys', () => {
  const w = win([tap('KeyE', 0.8, 0.6)]);
  assert.strictEqual(w.down('KeyE'), true);
  assert.deepStrictEqual(w.take(), [['down', 9, 0.8, 0.6]]);
  w.run(100);
  assert.strictEqual(w.down('KeyE', { repeat: true }), true);
  assert.strictEqual(w.up('KeyE'), true);
  assert.deepStrictEqual(w.take(), [['up', 9, 0.8, 0.6]]);
  assert.strictEqual(w.down('KeyQ'), false, 'a key not mapped is the phone’s');
  assert.strictEqual(w.up('KeyQ'), false);
  assert.ok(w.idle || w.run(3000) || w.idle, 'nothing runs with nothing held');
});
test('the shortest press still lasts two frames; pressed again meanwhile is another finger', () => {
  const w = win([tap('KeyE', 0.8, 0.6)]);
  w.down('KeyE'); w.up('KeyE');
  assert.strictEqual(w.take().length, 1);
  w.down('KeyE');
  assert.deepStrictEqual(w.take(), [['down', 8, 0.8, 0.6]]);
  w.run(50);
  assert.deepStrictEqual(w.take(), [['up', 9, 0.8, 0.6]]);
  w.up('KeyE');
  clean(w, 'tap');
});
test('tap: toggle and one short tap', () => {
  const w = win([tap('KeyE', 0.8, 0.6, { mode: 'toggle' }), tap('KeyT', 0.2, 0.2, { mode: 'tap', time: 80 })]);
  w.down('KeyE'); w.run(50); w.up('KeyE'); w.run(200);
  assert.strictEqual(w.down10, 1);
  w.down('KeyE'); w.up('KeyE'); w.run(50);
  clean(w, 'toggle');
  w.take(); w.down('KeyT'); w.run(100);
  assert.deepStrictEqual(w.take().map((x) => x[0]), ['down', 'up'], 'while still held');
  w.up('KeyT');
});
test('repeated tap: rate, count, toggle', () => {
  const w = win([{ type: 'repeat', key: 'KeyR', x: 0.5, y: 0.5, rate: 10 }, { type: 'repeat', key: 'KeyC', x: 0.4, y: 0.5, rate: 20, mode: 'count', count: 3 }, { type: 'repeat', key: 'KeyT', x: 0.3, y: 0.5, rate: 10, mode: 'toggle' }]);
  const n = () => w.take().filter((x) => x[0] === 'down').length;
  w.down('KeyR'); w.run(1000); w.up('KeyR'); w.run(100);
  assert.ok(Math.abs(n() - 10) <= 1); clean(w, 'held');
  w.down('KeyC'); w.up('KeyC'); w.run(1000);
  assert.strictEqual(n(), 3); clean(w, 'count');
  w.down('KeyT'); w.up('KeyT'); w.run(500); w.down('KeyT'); w.up('KeyT'); const got = n(); w.run(500);
  assert.ok(got >= 5 && n() === 0); clean(w, 'toggle');
});
const PAD = { type: 'dpad', x: 0.2, y: 0.6, r: 0.2, far: 0.3, up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', fast: 'ShiftLeft' };
test('D-pad: middle first, then out; eight directions; back to the middle key by key; the longer distance', () => {
  const w = win([PAD]); // shorter side 500 of 1000: 0.2 is 0.1 sideways
  w.down('KeyW');
  assert.deepStrictEqual(w.take(), [['down', 9, 0.2, 0.6], ['move', 9, 0.2, 0.4]]);
  w.down('KeyD');
  assert.deepStrictEqual(w.take(), [['move', 9, 0.271, 0.459]]);
  w.up('KeyW');
  assert.deepStrictEqual(w.take(), [['move', 9, 0.3, 0.6]]);
  w.down('ShiftLeft');
  assert.deepStrictEqual(w.take(), [['move', 9, 0.35, 0.6]]);
  w.up('ShiftLeft'); w.down('KeyA');
  assert.deepStrictEqual(w.take().pop(), ['move', 9, 0.1, 0.6], 'both: the later one');
  w.up('KeyA'); w.run(50); w.up('KeyD'); w.run(50);
  clean(w, 'dpad');
});
test('D-pad: twice goes further', () => {
  const w = win([{ ...PAD, double: true }]);
  w.down('KeyW'); w.run(50); w.up('KeyW'); w.run(60); w.take(); w.down('KeyW');
  assert.strictEqual(w.take().pop()[3], 0.3);
  w.up('KeyW'); w.run(500); w.take(); w.down('KeyW');
  assert.strictEqual(w.take().pop()[3], 0.4, 'not when it was long ago');
});
const AIM = { type: 'aim', x: 0.6, y: 0.5, key: 'F1', fire: 'Mouse0', pause: 'Alt', fireAt: { x: 0.9, y: 0.7 }, range: 0.4 };
test('aim: holds the mouse, one move a frame, starts again in the middle, fires', () => {
  const w = win([AIM]);
  w.down('F1'); w.up('F1'); w.run(5);
  assert.deepStrictEqual(w.locks, [true]);
  for (let i = 0; i < 5; i++) w.move(0.5, 0.5, 4, 2);
  assert.deepStrictEqual(w.take(), [], 'waits for the frame');
  w.run(16);
  assert.deepStrictEqual(w.take(), [['down', 9, 0.6, 0.5], ['move', 9, 0.62, 0.52]], 'five moves, one touch');
  w.mdown(0);
  assert.deepStrictEqual(w.take(), [['down', 8, 0.9, 0.7]]);
  w.run(50); w.mup(0);
  assert.deepStrictEqual(w.take(), [['up', 8, 0.9, 0.7]]);
  w.move(0.5, 0.5, 250, 0); w.run(32); w.move(0.5, 0.5, 10, 0); w.run(16);
  assert.deepStrictEqual(w.take().map((x) => x[0]), ['move', 'up', 'down', 'move'], 'too far: lifted, and on from the middle');
  w.down('F1'); w.run(5);
  clean(w, 'aim off'); assert.deepStrictEqual(w.locks, [true, false]);
});
test('aim: freed while a key is held, a click is then a plain finger; Esc ends it', () => {
  const w = win([AIM]);
  w.down('F1'); w.up('F1'); w.run(5); w.move(0.5, 0.5, 5, 5); w.run(16); w.take();
  w.down('AltLeft'); w.run(5);
  clean(w, 'freed'); assert.strictEqual(w.locks.pop(), false);
  w.take(); w.mdown(0, 0.3, 0.3); w.run(50); w.mup(0);
  assert.deepStrictEqual(w.take(), [['down', 9, 0.3, 0.3], ['up', 9, 0.3, 0.3]]);
  w.up('AltLeft'); w.run(5);
  assert.strictEqual(w.locks.pop(), true);
  w.move(0.5, 0.5, 5, 5); w.run(16); assert.strictEqual(w.down10, 1);
  w.esc(); clean(w, 'Esc'); w.take();
  w.move(0.5, 0.5, 5, 5); w.run(16); assert.deepStrictEqual(w.take(), []);
});
test('aim: a pause before it starts again, a rest, up and down turned round', () => {
  const w = win([{ ...AIM, gap: 60, rest: 100 }], { prefs: { invertY: true, sens: 2 } });
  w.down('F1'); w.run(5); w.move(0.5, 0.5, 10, 10); w.run(16);
  assert.deepStrictEqual(w.take().pop(), ['move', 9, 0.62, 0.46]);
  w.run(200); clean(w, 'at rest'); w.take();
  w.move(0.5, 0.5, 200, 0); w.run(16); w.take(); w.move(0.5, 0.5, 1, 0); w.run(32);
  assert.deepStrictEqual(w.take(), []); w.run(64); assert.strictEqual(w.take()[0][0], 'down');
});
test('free look with the mouse and with keys', () => {
  const w = win([{ type: 'look', x: 0.5, y: 0.5, key: 'KeyV', up: 'ArrowUp', right: 'ArrowRight', speed: 1 }]);
  w.down('KeyV'); w.run(5); w.move(0.5, 0.5, 10, 0); w.run(16);
  assert.deepStrictEqual(w.take().pop(), ['move', 9, 0.51, 0.5]);
  w.up('KeyV'); clean(w, 'look'); w.take();
  w.down('ArrowRight'); w.run(160); const x = w.take().pop()[2]; assert.ok(x > 0.55 && x < 0.62, String(x));
  w.up('ArrowRight'); clean(w, 'arrows'); w.run(3000); assert.ok(w.idle);
});
test('swipe: direction, distance, time, both ways, by the wheel; and staying down', () => {
  const w = win([{ type: 'swipe', x: 0.5, y: 0.5, key: 'WheelDown', back: 'WheelUp', r: 0.2, angle: 90, time: 100 }, { type: 'swipe', x: 0.3, y: 0.5, key: 'KeyF', r: 0.2, time: 50, stay: true }]);
  assert.strictEqual(w.wheel(100), true); w.run(200);
  let t = w.take();
  assert.deepStrictEqual([t[0], t[t.length - 1]], [['down', 9, 0.5, 0.5], ['up', 9, 0.5, 0.7]]);
  assert.ok(t.length >= 6 && t.length <= 10, `${t.length} touches`);
  w.wheel(-100); w.run(200); assert.strictEqual(w.take().pop()[3], 0.3);
  for (let i = 0; i < 10; i++) w.wheel(4); w.run(100); assert.strictEqual(w.take().length, 0, 'a touchpad’s small steps add up');
  for (let i = 0; i < 13; i++) w.wheel(4); w.run(200); assert.strictEqual(w.take().filter((x) => x[0] === 'down').length, 1);
  w.down('KeyF'); w.run(200); assert.strictEqual(w.down10, 1); w.up('KeyF'); t = w.take();
  assert.deepStrictEqual(t.pop(), ['up', 9, 0.4, 0.5]);
});
test('zoom and rotate: two fingers, held and by the wheel', () => {
  const w = win([{ type: 'zoom', x: 0.5, y: 0.5, r: 0.4, in: 'WheelUp', out: 'KeyO' }, { type: 'rotate', x: 0.5, y: 0.5, r: 0.2, left: 'KeyL', right: 'KeyR', speed: 90 }]);
  const gap = (t) => { const p = {}; for (const [a, id, x] of t) if (a !== 'up') p[id] = x; return Math.abs(p[9] - p[8]); };
  w.wheel(-100); w.run(64); w.wheel(-100); w.run(64); let t = w.take();
  assert.strictEqual(t.filter((x) => x[0] === 'down').length, 2, 'notches in a row are one pinch');
  const first = Math.abs(t[0][2] - t[1][2]);
  assert.ok(gap(t) > first + 0.1);
  w.run(300); clean(w, 'pinch'); w.take();
  w.down('KeyO'); w.run(300); t = w.take(); assert.ok(gap(t) < 0.4); w.run(1500); w.up('KeyO'); w.run(300); clean(w, 'zoom out'); w.take();
  w.down('KeyR'); w.run(1000); t = w.take(); w.up('KeyR'); w.run(300); clean(w, 'rotate');
  const a = t.filter((x) => x[1] === 9).pop(); assert.ok(Math.abs(a[2] - 0.5) < 0.03 && a[3] > 0.68, `a quarter turn ${a}`);
});
test('MOBA: walk to a click for as long as it is far, stop, follow while held', () => {
  const w = win([{ type: 'walk', x: 0.2, y: 0.7, r: 0.2, key: 'Mouse2', stop: 'KeyS', pace: 1000 }]);
  assert.strictEqual(w.mdown(2, 0.75, 0.5), true); assert.strictEqual(w.mup(2), true);
  assert.deepStrictEqual(w.take(), [['down', 9, 0.2, 0.7], ['move', 9, 0.3, 0.7]]);
  w.run(400); assert.strictEqual(w.down10, 1); w.run(150); clean(w, 'there (half the shorter side, 500 ms)');
  w.mdown(2, 0.1, 0.5); w.mup(2); w.down('KeyS'); clean(w, 'stop'); w.up('KeyS');
  const h = win([{ type: 'walk', x: 0.2, y: 0.7, r: 0.2, key: 'Mouse2', mode: 'hold' }]);
  h.mdown(2, 0.9, 0.5); h.move(0.5, 0.9); h.run(16); assert.deepStrictEqual(h.take().pop(), ['move', 9, 0.2, 0.9]);
  h.run(50); h.mup(2); clean(h, 'held');
});
test('MOBA skill: aim by the pointer’s distance, cast, cancel, quick', () => {
  const S = { type: 'skill', x: 0.8, y: 0.7, r: 0.2, key: 'KeyQ', cancel: 'KeyX', reach: 0.4, cancelAt: { x: 0.9, y: 0.1 } };
  const w = win([S, { ...S, key: 'KeyW', x: 0.7, mode: 'quick' }]);
  assert.strictEqual(w.down('KeyX'), true); assert.deepStrictEqual(w.take(), [], 'nothing to cancel'); w.up('KeyX');
  w.move(0.6, 0.5); w.down('KeyQ');
  assert.deepStrictEqual(w.take(), [['down', 9, 0.8, 0.7], ['move', 9, 0.85, 0.7]], 'half the reach, half the throw');
  w.run(48); w.move(0.5, 0.95); w.up('KeyQ');
  assert.deepStrictEqual(w.take(), [['move', 9, 0.8, 0.9], ['up', 9, 0.8, 0.9]], 'where the mouse is now');
  w.down('KeyQ'); w.run(50); w.take(); w.down('KeyX'); w.run(80); w.up('KeyQ'); w.run(80);
  assert.deepStrictEqual(w.take(), [['move', 9, 0.9, 0.1], ['up', 9, 0.9, 0.1]]);
  w.up('KeyX'); w.down('KeyW'); w.run(80); assert.deepStrictEqual(w.take().map((x) => x[0]), ['down', 'move', 'up']); w.up('KeyW');
});
test('edge scroll: only at the edge, stops when the pointer leaves', () => {
  const w = win([{ type: 'edge', x: 0.5, y: 0.5, speed: 1 }]);
  w.move(0.5, 0.5); w.run(50); assert.deepStrictEqual(w.take(), []); assert.ok(w.idle || w.run(3000) || w.idle);
  w.move(0.999, 0.5); w.run(160); const t = w.take(); assert.ok(t[0][0] === 'down' && t[t.length - 1][2] < 0.45, 'the map comes from the right');
  w.dom('pointerleave'); clean(w, 'left'); w.run(50); assert.ok(w.idle);
  w.move(0.001, 0.5); w.run(50); w.move(0.5, 0.5); clean(w, 'middle');
});
test('scroll, again while held', () => {
  const w = win([{ type: 'scroll', x: 0.5, y: 0.4, up: 'PageUp', down: 'PageDown', amount: 2, rate: 10 }]);
  w.down('PageDown'); w.run(250); w.up('PageDown'); w.run(500);
  assert.deepStrictEqual(w.scrolls, [[0.5, 0.4, 0, -2], [0.5, 0.4, 0, -2], [0.5, 0.4, 0, -2]]);
});
test('script: its steps, a mapped key and a phone’s key; never itself; again while held', () => {
  const steps = [{ do: 'down', finger: 1, x: 0.1, y: 0.1 }, { do: 'move', finger: 1, x: 0.3, y: 0.1, ms: 64 }, { do: 'tap', x: 0.5, y: 0.5, ms: 40 }, { do: 'wait', ms: 30 }, { do: 'key', key: 'KeyE', ms: 40 }, { do: 'key', key: 'KeyP', ms: 40 }, { do: 'key', key: 'KeyG', ms: 40 }];
  const w = win([{ type: 'script', key: 'KeyG', x: 0.5, y: 0.5, steps }, tap('KeyE', 0.8, 0.6)]);
  w.down('KeyG'); w.run(16); w.up('KeyG'); w.run(1000);
  const t = w.take();
  assert.deepStrictEqual(t.filter((x) => x[0] !== 'move'), [['down', 9, 0.1, 0.1], ['down', 8, 0.5, 0.5], ['up', 8, 0.5, 0.5], ['down', 8, 0.8, 0.6], ['up', 8, 0.8, 0.6], ['up', 9, 0.3, 0.1]]);
  assert.deepStrictEqual(w.phone, [['keydown', 'KeyP'], ['keyup', 'KeyP']], 'a key nothing is mapped to is typed on the phone, and its own starts nothing');
  const h = win([{ type: 'script', key: 'KeyG', mode: 'hold', x: 0.5, y: 0.5, steps: steps.slice(0, 1).concat({ do: 'key', key: 'KeyP', ms: 500 }) }]);
  h.down('KeyG'); h.run(100); h.up('KeyG'); clean(h, 'script stopped'); assert.deepStrictEqual(h.phone.pop(), ['keyup', 'KeyP']); h.run(2000); assert.strictEqual(h.take().filter((x) => x[0] === 'down').length, 1);
});
test('keys together: the longer one wins, let go by either', () => {
  const w = win([tap('Digit1', 0.1, 0.1), tap('Ctrl+Digit1', 0.2, 0.2), tap('KeyL+Digit1', 0.3, 0.3)]);
  w.down('Digit1'); assert.strictEqual(w.take()[0][2], 0.1); w.run(50); w.up('Digit1'); w.take();
  w.down('ControlRight'); assert.deepStrictEqual(w.take(), []); w.down('Digit1'); assert.deepStrictEqual(w.take(), [['down', 9, 0.2, 0.2]]);
  w.run(50); w.up('ControlRight'); assert.strictEqual(w.take()[0][0], 'up'); w.up('Digit1');
  w.down('KeyL'); w.down('Digit1'); assert.strictEqual(w.take()[0][2], 0.3); w.run(50); w.up('Digit1'); w.up('KeyL'); clean(w, 'together');
});
test('ten fingers, an eleventh does nothing, and all come up', () => {
  const codes = 'ABCDEFGHIJKL'.split('').map((c) => 'Key' + c);
  const w = win(codes.map((c, i) => tap(c, i / 20, 0.5)));
  for (const c of codes) w.down(c);
  const ids = w.take().map((x) => x[1]);
  assert.deepStrictEqual([...ids].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]); w.run(50);
  for (const c of codes) w.up(c);
  clean(w, 'ten'); w.take(); w.down('KeyL'); assert.strictEqual(w.take().length, 1, 'and there is room again');
  const one = win([PAD, tap('KeyE', 0.5, 0.5)], { fingers: 1 });
  one.down('KeyW'); one.down('KeyE'); assert.deepStrictEqual(one.take().map((x) => [x[0], x[1]]), [['down', 0], ['move', 0]], 'one finger: pointer 0 only');
  const z = win([{ type: 'zoom', x: 0.5, y: 0.5, in: 'KeyZ' }], { fingers: 1 }); z.down('KeyZ'); z.run(100); clean(z, 'half a pinch is none');
});
const BUSY = [PAD, AIM, tap('KeyE', 0.8, 0.6, { mode: 'toggle' }), { type: 'repeat', key: 'KeyR', x: 0.5, y: 0.5, mode: 'toggle' }, { type: 'zoom', x: 0.5, y: 0.5, in: 'KeyZ' }, { type: 'swipe', x: 0.5, y: 0.5, key: 'KeyF', stay: true }, { type: 'script', key: 'KeyG', x: 0.5, y: 0.5, mode: 'toggle', steps: [{ do: 'down', x: 0.1, y: 0.1 }, { do: 'wait', ms: 5000 }] }];
const busy = (w) => { for (const k of ['KeyW', 'F1', 'KeyE', 'KeyR', 'KeyZ', 'KeyF', 'KeyG']) w.down(k); w.move(0.5, 0.5, 5, 5); w.run(20); assert.ok(w.down10 >= 6); };
test('no finger stays: focus lost, the picture turned, typing, the layer gone', () => {
  for (const [what, fn] of [['blur', (w) => w.blur()], ['turned', (w) => w.size({ width: 500, height: 1000 })], ['started again', (w) => w.size({ width: 1000, height: 500 })], ['typing', (w) => w.down('Backquote')], ['gone', (w) => w.stop()]]) {
    const w = win(BUSY); busy(w); fn(w);
    clean(w, what); w.take(); w.run(3000);
    assert.deepStrictEqual(w.take(), [], `${what}: nothing after`); assert.strictEqual(w.locks.pop(), false, `${what}: the mouse is free`);
    assert.ok(w.idle, `${what}: nothing runs`);
  }
});
test('typing: TwinDesk’s window has everything again; the same key plays', () => {
  const w = win([tap('KeyE', 0.8, 0.6)]);
  assert.strictEqual(w.down('Backquote'), true); assert.strictEqual(w.capturing, false);
  w.dom('keydown', { code: 'KeyE' }); assert.strictEqual(w.capturing, false);
  w.dom('keydown', { code: 'Backquote' }); assert.strictEqual(w.capturing, true);
  w.down('KeyE'); assert.strictEqual(w.take().length, 1);
});
test('upright and sideways have their own; none for this way: nothing is caught', () => {
  const w = win([tap('KeyE', 0.8, 0.6)], { portrait: [] });
  w.size({ width: 500, height: 1000 }); assert.strictEqual(w.capturing, false);
  w.size({ width: 1000, height: 500 }); assert.strictEqual(w.capturing, true);
});
test('releases that never came: a modifier, a mouse button, macOS with Command held', () => {
  const w = win([tap('ShiftLeft', 0.1, 0.1), tap('Mouse2', 0.2, 0.2), tap('KeyE', 0.3, 0.3)]);
  w.down('ShiftLeft'); w.run(50); w.mods.shift = false; w.move(0.4, 0.4); clean(w, 'Shift');
  w.mdown(2); w.run(50); w.lost(2); w.move(0.4, 0.4); clean(w, 'right button');
  w.down('MetaLeft'); w.down('KeyE'); w.run(50); w.up('MetaLeft'); clean(w, 'Command');
});
test('the mouse: a click is a finger, Back stays, hovering stays here, buttons together', () => {
  for (const raw of [false, true]) {
    const w = win([tap('Mouse1', 0.1, 0.1), tap('Mouse2', 0.2, 0.2)]);
    assert.strictEqual(w.move(0.3, 0.3), true);
    assert.strictEqual(w.mdown(0, 0.5, 0.5, raw), true); assert.strictEqual(w.mdown(2, 0.5, 0.5, raw), true); w.run(50);
    w.move(0.6, 0.5); w.run(16); w.mup(0, raw); assert.strictEqual(w.down10, 1); w.mup(2, raw); clean(w, 'both');
    assert.deepStrictEqual(w.take(), [['down', 9, 0.5, 0.5], ['down', 8, 0.2, 0.2], ['move', 9, 0.6, 0.5], ['up', 9, 0.6, 0.5], ['up', 8, 0.2, 0.2]]);
  }
  const w = win([tap('KeyE', 0.1, 0.1)]);
  assert.strictEqual(w.mdown(2), false, 'Back'); assert.strictEqual(w.move(0.2, 0.2), false); assert.strictEqual(w.mup(2), false); assert.strictEqual(w.move(0.2, 0.2), true);
  const d = win([tap('KeyE', 0.1, 0.1)]); // a drag begun before the scheme was on belongs to the window
  assert.strictEqual(d.move(0.2, 0.2, 0, 0, { buttons: 1 }), false); assert.strictEqual(d.event({ type: 'mouseup', button: 0, buttons: 0, x: 0.2, y: 0.2, dx: 0, dy: 0, ...d.mods }), false);
  assert.deepStrictEqual(d.take(), []); assert.strictEqual(d.move(0.2, 0.2), true);
  assert.strictEqual(d.event({ type: 'mousedown', pointer: 'touch', button: 0, buttons: 1, x: 0.2, y: 0.2 }), false, 'this computer’s own touchscreen');
});
test('controller: buttons, sticks, dead zone; looked at only while it matters', () => {
  const g = { connected: true, buttons: Array.from({ length: 17 }, () => ({ value: 0 })), axes: [0, 0, 0, 0] };
  const w = win([{ ...PAD, stick: 'left' }, { ...AIM, stick: 'right' }, tap('Pad0', 0.9, 0.9), tap('PadRUp', 0.4, 0.4)]);
  w.run(200); assert.ok(!w.frames, 'none connected: not looked at');
  w.pads = [g]; w.dom('gamepadconnected'); w.run(32); assert.ok(w.frames >= 2);
  g.buttons[0].value = 1; w.run(16); assert.deepStrictEqual(w.take(), [['down', 9, 0.9, 0.9]]); w.run(48); g.buttons[0].value = 0; w.run(16); clean(w, 'A'); w.take();
  g.axes = [0.1, 0, 0, 0]; w.run(32); assert.deepStrictEqual(w.take(), [], 'dead zone');
  g.axes = [1, 0, 0, 0]; w.run(16); assert.deepStrictEqual(w.take(), [['down', 9, 0.2, 0.6], ['move', 9, 0.3, 0.6]]);
  g.axes = [0, 0, 1, 0]; w.run(64); assert.ok(w.take().some((x) => x[0] === 'down' && x[2] === 0.6), 'the right stick looks without aiming on');
  g.axes = [0, 0, 0, 0]; w.run(80); clean(w, 'sticks');
  g.buttons[0].value = 1; w.run(16); w.focus = false; w.blur(); clean(w, 'blur'); const n = w.polls; w.run(500); assert.strictEqual(w.polls, n, 'not looked at without the focus');
  w.focus = true; g.buttons[0].value = 0; w.dom('focus'); w.run(32); assert.ok(w.polls > n);
  g.buttons[0].value = 1; w.run(16); w.pads = []; w.run(80); clean(w, 'unplugged'); const m = w.polls; w.run(500); assert.strictEqual(w.polls, m);
  const plain = win([tap('KeyE', 0.1, 0.1)]); plain.pads = [g]; plain.run(500); assert.ok(!plain.polls, 'a scheme without one never looks');
});
test('at random, ten thousand events: every finger pressed once, moved only while down, and up at the end', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const w = win([...BUSY, { type: 'walk', x: 0.2, y: 0.3, key: 'Mouse2' }, { type: 'skill', x: 0.7, y: 0.3, key: 'KeyQ', cancel: 'KeyX' }, { type: 'look', x: 0.5, y: 0.2, key: 'KeyV', left: 'ArrowLeft' }, { type: 'edge', x: 0.5, y: 0.5, key: 'KeyN' }, { type: 'rotate', x: 0.5, y: 0.5, left: 'WheelUp', right: 'KeyM' }]);
  const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'F1', 'AltLeft', 'KeyE', 'KeyR', 'KeyZ', 'KeyF', 'KeyG', 'KeyQ', 'KeyX', 'KeyV', 'ArrowLeft', 'KeyN', 'KeyM'];
  for (let i = 0; i < 10000; i++) {
    const c = codes[rnd(codes.length)];
    [() => w.down(c), () => w.up(c), () => w.move(rnd(100) / 100, rnd(100) / 100, rnd(60) - 30, rnd(60) - 30), () => w.mdown(rnd(3)), () => w.mup(rnd(3)), () => w.wheel(rnd(2) ? 100 : -100), () => w.run(rnd(40)), () => (rnd(60) ? 0 : w.blur()), () => (rnd(60) ? 0 : w.esc())][rnd(9)]();
  }
  w.blur(); clean(w, 'random');
});
test('the cost of an event', () => {
  const w = win([...BUSY, ...Array.from({ length: 60 }, (_, i) => tap('F' + ((i % 11) + 2), i / 60, 0.1))]);
  const time = (n, fn) => { const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) fn(i); return Number(process.hrtime.bigint() - t) / n / 1000; };
  time(2000, () => { w.down('F5'); w.up('F5'); w.run(40); }); w.take();
  const key = time(5000, (i) => { if (i % 2) w.up('F5'); else w.down('F5'); }), move = time(20000, () => w.move(0.5, 0.5, 1, 1));
  console.log(`  a key ${key.toFixed(1)} µs, a mouse move ${move.toFixed(2)} µs (67 controls)`);
  assert.ok(key < 1000 && move < 200);
});

let bad = 0;
for (const [name, fn] of tests) { try { fn(); console.log(`ok  ${name}`); } catch (e) { bad++; console.error(`FAIL ${name}\n${e.stack}`); } }
if (bad) process.exit(1);
console.log(`play: ${tests.length} ok (${Object.keys(K.LABELS).length} keys)`);
