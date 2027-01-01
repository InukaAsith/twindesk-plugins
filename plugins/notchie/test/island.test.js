// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The closed shape without a page (lib/island.js), in TwinDesk 4: what it draws, what it does with the pointer, and when main.js
// fetches the page and lets it go. With made-up windows. Run: node --test test/      main.js's part needs TWINDESK_APP
'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { Island } = require('../lib/island.js');

const LOOK = { style: 'island', narrow: true, place: 'top', moves: false, k: 1, aside: false, mid: 0, flat: {}, back: '', q: 1, under: 0, theme: 'black', paint: { colour: '#202020', clear: 0 }, accent: '#7cc4ff', motion: 'none', open: 'click', peek: 'hover', wait: 200, edge: 100, waves: true, face: 'notchie', looks: true, blink: false, sleep: false, acts: false, shift: false, dance: 'off', frames: 'smooth', saver: true, away: false, right: 'bars', titles: true, private: false, tuck: true, clock: 'off', hours: '24', wider: 100, taller: 100, calm: false, tucked: false, wear: [], live: false, pending: true };
const SONG = { title: 'Morning light', playing: true, art: '' };
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const mid = { x: 294, y: 20 };
function one(look = {}) {
  const did = [], win = { last: null, images: {}, draw(l) { this.last = l; }, image(n, d) { this.images[n] = d; } };
  const i = new Island(Object.fromEntries([['size', () => ({ w: 588, h: 436 })], ['cursor', () => i.cursor], ...['shape', 'away', 'told', 'fetch', 'give', 'unplay', 'move'].map((k) => [k, (...a) => did.push([k, ...a])])]));
  i.hear({ t: 'look', look: { ...LOOK, ...look } });
  i.open(win, { w: 588, h: 436 });
  const all = (l = win.last) => l.flatMap((x) => [x, ...(x.in ? all(x.in) : []), ...(x.reel ? x.reel.flatMap(all) : [])]);
  return { i, win, did, all, names: () => did.map((x) => x[0]), texts: () => all().filter((x) => x.text).map((x) => x.text), end: () => i.close() };
}

test('at rest: its shape, the face, and nothing drawn again', async () => {
  const o = one();
  await wait(60);
  assert.ok(o.all().some((x) => x.box && x.box[2] === 60 && x.box[3] === 34 && x.fill === '#000000'), 'the shape');
  assert.ok(o.all().some((x) => x.path && x.fill && x.fill.round), 'its body');
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'shape').pop(), ['shape', { w: 60, h: 40 }]);
  const was = o.win.last;
  await wait(150);
  assert.strictEqual(o.win.last, was);
  o.end();
});

test('a song, the time, the timer, a file on its way, what waits unread', async () => {
  const o = one({ motion: 'quick' });
  o.i.hear({ t: 'music', music: SONG }); await wait(30);
  assert.ok(o.all().some((x) => x.reel && x.ms === 1000), 'the sound wave, turned by the window itself');
  o.i.hear({ t: 'music', music: { ...SONG, playing: false } }); await wait(30);
  assert.ok(!o.all().some((x) => x.reel), 'still when it is paused');
  o.i.hear({ t: 'music', music: null }); o.i.hear({ t: 'focus', focus: { kind: 'focus', running: true, left: 24.5 * 60000, whole: 1500000 } }); await wait(30);
  assert.deepStrictEqual(o.texts(), ['25m']);
  o.i.hear({ t: 'focus', focus: null }); o.i.hear({ t: 'going', going: [{ out: true, part: 0.42 }] }); await wait(30);
  assert.deepStrictEqual(o.texts(), ['42%']);
  o.i.hear({ t: 'going', going: [] }); o.i.hear({ t: 'look', look: { ...LOOK, motion: 'quick', clock: 'time' } }); await wait(30);
  assert.match(o.texts()[0], /^\d\d:\d\d$/);
  o.i.hear({ t: 'look', look: LOOK });
  for (const id of ['a', 'b']) o.i.hear({ t: 'pop', pop: { kind: 'notify', id, device: 'p', app: 'Mail', title: 'x' } });
  await wait(30);
  assert.deepStrictEqual(o.texts(), ['2']);
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'told').pop()[1].map((x) => x.id), ['a', 'b']);
  o.i.hear({ t: 'unseen', gone: ['a', 'b'] }); await wait(30);
  assert.deepStrictEqual(o.texts(), []);
  o.end();
});

test('the pointer: the page is fetched as it comes, and asked as something is to open', async () => {
  const o = one();
  await wait(30);
  o.i.on({ type: 'enter', ...mid });
  assert.deepStrictEqual(o.names().filter((x) => x !== 'shape'), ['fetch']);
  o.i.on({ type: 'leave' }); await wait(130);
  assert.ok(!o.names().includes('give'), 'only passed by');
  o.i.on({ type: 'move', ...mid }); await wait(130);
  assert.ok(o.names().includes('give')); assert.strictEqual(o.i.want, 'hover'); assert.ok(o.i.move.to.w > 200, 'it grows already');
  o.i.on({ type: 'leave' }); await wait(30);
  assert.strictEqual(o.i.want, ''); assert.strictEqual(o.i.move.to.w, 60, 'and goes back');
  o.i.on({ type: 'down', button: 0, ...mid }); o.i.on({ type: 'up', button: 0, ...mid });
  assert.strictEqual(o.i.want, 'click');
  o.i.on({ type: 'leave' });
  assert.strictEqual(o.i.want, 'click', 'a click counts');
  o.end();
  const p = one({ peek: '', open: 'hold' });
  p.i.on({ type: 'down', button: 0, ...mid }); p.i.on({ type: 'up', button: 0, ...mid });
  assert.strictEqual(p.i.want, '', 'a click opens nothing there');
  p.i.on({ type: 'down', button: 0, ...mid }); await wait(240);
  assert.strictEqual(p.i.want, 'hold');
  p.end();
});

test('put away with the right button, and back from the edge', async () => {
  const o = one();
  await wait(30);
  o.i.on({ type: 'enter', ...mid }); o.i.on({ type: 'down', button: 2, ...mid }); o.i.on({ type: 'up', button: 2, ...mid });
  await wait(120);
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'away'), [['away', true]]);
  assert.strictEqual(o.i.mode, 'away');
  assert.ok(o.all().filter((x) => x.fill).every((x) => x.fill === '#00000003'), 'nothing of it is seen');
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'shape').pop(), ['shape', { w: 110, h: 3 }]);
  o.i.on({ type: 'leave' }); o.i.on({ type: 'move', x: 294, y: 1 }); await wait(90);
  assert.strictEqual(o.i.mode, 'bar');
  await wait(130);
  assert.strictEqual(o.i.want, 'bar'); assert.deepStrictEqual(o.did.filter((x) => x[0] === 'away').pop(), ['away', false]);
  o.end();
  const s = one();
  s.i.hear({ t: 'music', music: SONG });
  s.i.on({ type: 'down', button: 2, ...mid }); s.i.on({ type: 'up', button: 2, ...mid });
  assert.ok(s.names().includes('unplay')); assert.strictEqual(s.i.mode, 'rest', 'a song: only that goes');
  s.end();
});

test('live: it goes when nothing goes on, and comes with a song', async () => {
  const o = one({ live: true });
  assert.strictEqual(o.i.mode, 'away');
  o.i.hear({ t: 'music', music: SONG });
  assert.strictEqual(o.i.mode, 'rest');
  o.i.hear({ t: 'music', music: null }); await wait(1100);
  assert.strictEqual(o.i.mode, 'away');
  o.end();
});

test('dragged, where it may be', async () => {
  const o = one({ moves: true, peek: '' });
  o.i.cursor = { x: 900, y: 20 };
  o.i.on({ type: 'enter', ...mid }); o.i.on({ type: 'down', button: 0, ...mid });
  o.i.cursor = { x: 1000, y: 120 }; o.i.on({ type: 'move', x: 304, y: 20 }); o.i.on({ type: 'up', button: 0, ...mid });
  const m = o.did.filter((x) => x[0] === 'move').map((x) => x[1]);
  assert.deepStrictEqual([m[0].dx, m[0].dy], [100, 100]);
  assert.deepStrictEqual(m.pop(), { dx: 100, dy: 100, end: true, px: 264, py: 6, w: 60, h: 34, gap: 6 });
  assert.strictEqual(o.i.want, '', 'and that is no click');
  o.end();
});

const twin = (() => { try { return require('./fake.js'); } catch (e) { if (!/TWINDESK_APP/.test(e.message)) throw e; return null; } })();
test('main.js: no page at rest, one as it is needed, and none again', { skip: !twin && 'needs TWINDESK_APP' }, async () => {
  const made = [], d = { id: '1', primary: true, x: 0, y: 0, width: 1920, height: 1080, work: { x: 0, y: 0, width: 1920, height: 1080 } };
  const open = global.notchieOpens = (o) => {
    const on = {}, w = { o, got: [], closed: false, shapes: [], on: (n, f) => { (on[n] ||= []).push(f); return () => {}; }, tell: (n, x) => { for (const f of on[n] || []) f(x); }, close() { w.closed = true; w.tell('closed'); }, send: (m) => { w.got.push(m); return true; }, draw() {}, image() {}, show() {}, hide() {}, shape: (r) => { w.shapes.push(r); return true; }, place() {}, keyboard() {}, taskbar() {}, material() {}, clickThrough() {} };
    made.push(w); return w;
  };
  const w = twin.setup({ windows: () => ({ open, displays: async () => [d], stop() {} }) }), main = path.join(w.dir, 'plugins/notchie/main.js'), now = () => made.filter((x) => !x.closed).map((x) => (x.o.draw ? 'drawn' : 'page')).join();
  fs.writeFileSync(main, fs.readFileSync(main, 'utf8').replace('exports.activate = (ctx) => {', 'exports.activate = (ctx3) => { const ctx = Object.create(ctx3, { window: { value: { ...ctx3.window, draws: true, open: global.notchieOpens } } });'));
  try {
    assert.ok(w.host.run('notchie').ok, w.logs.join('\n'));
    await twin.tick(200);
    assert.strictEqual(now(), 'drawn');
    const isle = made[0];
    // A click: the page is fetched, and has it once it is there. The drawn one stays till it has painted.
    isle.tell('pointer', { type: 'enter', x: isle.o.width / 2, y: 15 });
    assert.strictEqual(now(), 'drawn,page');
    const page = made[1];
    assert.ok(!page.got.length, 'told nothing before it is there');
    isle.tell('pointer', { type: 'down', button: 0, x: isle.o.width / 2, y: 15 }); isle.tell('pointer', { type: 'up', button: 0, x: isle.o.width / 2, y: 15 });
    page.tell('message', { t: 'shape', r: { w: 60, h: 40 } }); page.tell('message', { t: 'ready' });
    const said = page.got.map((m) => m.t);
    assert.ok(said[0] === 'wait' && said.includes('look') && said.includes('music') && said.at(-1) === 'take', said.join());
    assert.deepStrictEqual([page.got.at(-1).how, page.got.at(-1).inside, page.got.at(-1).tucked], ['click', true, false]);
    assert.strictEqual(now(), 'drawn,page');
    page.tell('message', { t: 'here' }); await twin.tick(90);
    assert.strictEqual(now(), 'page');
    page.tell('message', { t: 'done', at: {} }); await twin.tick(300);
    assert.strictEqual(now(), 'drawn', 'closed for a while: no page');
    // News: the page shows it. Put away: nothing does.
    await twin.tick(4000); // (what TwinDesk says as it starts isn't news)
    w.notice({ id: 'n1', app: 'mail', appName: 'Mail', title: 'Hi', text: 'There' }); await twin.tick(300);
    assert.strictEqual(now(), 'drawn,page');
    made.at(-1).tell('message', { t: 'ready' }); made.at(-1).tell('message', { t: 'here' }); await twin.tick(90);
    assert.ok(made.at(-1).got.some((m) => m.t === 'pop' && m.pop.title === 'Hi')); assert.strictEqual(now(), 'page');
    // A look the window can't draw by itself: the page, as ever.
    await w.host.setSettings('notchie', { theme: 'glass' }); await twin.tick(100);
    made.at(-1).tell('message', { t: 'done', at: {} }); await twin.tick(100);
    assert.strictEqual(now(), 'page');
    assert.deepStrictEqual(w.logs.filter((x) => /rror|not a function/.test(x)), []);
  } finally { delete global.notchieOpens; w.done(); }
});
