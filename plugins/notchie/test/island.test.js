// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The closed shape without a page (lib/island.js), in TwinDesk 4: what it draws, what it does with the pointer, and when main.js
// fetches the page and lets it go. With made-up windows. Run: node --test test/      main.js's part needs TWINDESK_APP
'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { Island } = require('../lib/island.js');

const LOOK = { style: 'island', narrow: true, place: 'top', moves: false, k: 1, aside: false, mid: 0, flat: {}, back: '', q: 1, under: 0, theme: 'black', paint: { colour: '#202020', clear: 0 }, accent: '#7cc4ff', motion: 'none', open: 'click', peek: 'hover', wait: 200, edge: 100, waves: true, face: 'notchie', looks: true, blink: false, sleep: false, acts: false, shift: false, dance: 'off', frames: 'smooth', saver: true, away: false, right: 'bars', titles: true, private: false, tuck: true, clock: 'off', hours: '24', wider: 100, taller: 100, calm: false, tucked: false, wear: [], live: false, pending: true, tabs: ['music', 'note'], last: 'note', layout: { pages: [], names: {}, icons: {}, parts: { music: { order: ['time', 'lyrics', 'keys', 'loud'], off: [] }, today: { order: ['events', 'month'], off: [] }, windows: { order: ['apps', 'desks'], off: [] } } }, cardNews: true, cardLive: true, wheel: true };
const SONG = { title: 'Morning light', playing: true, art: '' };
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const mid = { x: 294, y: 20 };
const overWith = (o) => { o.i.waiting = []; o.i.popOff(); o.i.go(o.i.home()); }; // the news has been shown
function one(look = {}) {
  const did = [], win = { last: null, images: {}, draw(l) { this.last = l; }, image(n, d) { this.images[n] = d; } };
  const i = new Island(Object.fromEntries([['size', () => ({ w: 588, h: 436 })], ['cursor', () => i.cursor], ...['shape', 'away', 'told', 'fetch', 'give', 'unplay', 'move', 'play', 'skip', 'glance', 'look', 'send'].map((k) => [k, (...a) => did.push([k, ...a])])]));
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
  assert.strictEqual(o.i.mode, 'pop'); overWith(o); await wait(30);
  assert.deepStrictEqual(o.texts(), ['2']);
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'told').pop()[1].map((x) => x.id), ['a', 'b']);
  o.i.hear({ t: 'unseen', gone: ['a', 'b'] }); await wait(30);
  assert.deepStrictEqual(o.texts(), []);
  o.end();
});

test('the pointer, without the small card: the page is fetched as it comes, and asked as all of it is to open', async () => {
  const o = one({ peek: '', open: 'hover', wait: 90 });
  await wait(30);
  o.i.on({ type: 'enter', ...mid });
  assert.deepStrictEqual(o.names().filter((x) => x !== 'shape'), ['fetch']);
  o.i.on({ type: 'leave' }); await wait(130);
  assert.ok(!o.names().includes('give'), 'only passed by');
  o.i.on({ type: 'move', ...mid }); await wait(130);
  assert.ok(o.names().includes('give')); assert.strictEqual(o.i.want, 'hover'); assert.ok(o.i.move.to.w > 400, 'it grows already');
  o.i.on({ type: 'leave' }); await wait(30);
  assert.strictEqual(o.i.want, ''); assert.strictEqual(o.i.move.to.w, 60, 'and goes back');
  o.end();
  const p = one({ peek: '', open: 'hold' });
  p.i.on({ type: 'down', button: 0, ...mid }); p.i.on({ type: 'up', button: 0, ...mid });
  assert.strictEqual(p.i.want, '', 'a click opens nothing there');
  p.i.on({ type: 'down', button: 0, ...mid }); await wait(240);
  assert.strictEqual(p.i.want, 'hold');
  p.end();
});

// A place on the card, from its own left top corner.
const on = (o, x, y) => { const [l, t] = o.i.corner(o.i.v.w, o.i.v.h); return { x: l + x, y: t + y }; };
const click = (o, x, y, button = 0) => { o.i.on({ type: 'move', ...on(o, x, y) }); o.i.on({ type: 'down', button, ...on(o, x, y) }); o.i.on({ type: 'up', button, ...on(o, x, y) }); };

test('the small card: no page for it; a click on it opens all of it', async () => {
  const o = one();
  await wait(30);
  o.i.on({ type: 'enter', ...mid }); await wait(150);
  assert.strictEqual(o.i.mode, 'peek'); assert.ok(o.names().includes('glance')); assert.ok(!o.names().includes('fetch') && !o.names().includes('give'));
  assert.match(o.texts()[0], /^\d\d:\d\d$/); assert.deepStrictEqual([o.i.move.to.w, o.i.move.to.h], [206, 72]);
  o.i.hear({ t: 'glance', list: [{ title: 'Dinner', at: Date.now() + 10 * 60000 }, { title: 'b' }] }); await wait(30);
  assert.ok(o.texts().includes('Dinner') && o.texts().includes('In 10 min, 1 more today')); assert.deepStrictEqual([o.i.move.to.w, o.i.move.to.h], [270, 122]);
  o.i.on({ type: 'leave' }); await wait(230);
  assert.strictEqual(o.i.mode, 'rest'); assert.ok(!o.names().includes('fetch'), 'looked at and left: still no page');
  o.i.on({ type: 'enter', ...mid }); await wait(150);
  click(o, 100, 20);
  assert.deepStrictEqual([o.i.want, o.i.onCard], ['click', { gp: 'home', row: null }]); assert.ok(o.names().includes('fetch') && o.names().includes('give')); assert.ok(o.i.move.to.w > 400, 'it grows at once');
  o.i.on({ type: 'leave' });
  assert.strictEqual(o.i.want, 'click', 'a click counts');
  o.end();
});

test('the small card: the song, what is unread, and from page to page', async () => {
  const o = one();
  o.i.hear({ t: 'music', music: { ...SONG, artist: 'The Larks' } });
  for (const id of ['a', 'b']) o.i.hear({ t: 'pop', pop: { kind: 'notify', id, app: 'Mail', title: `From ${id}`, text: 'x' } });
  overWith(o); await wait(30);
  o.i.on({ type: 'enter', ...mid }); await wait(160);
  assert.strictEqual(o.i.gp, 'home'); assert.ok(o.texts().includes('From a') && o.texts().includes('From b'));
  const at = (k) => { const { box: [x, y, w, h] } = o.i.hits.find((z) => z.key === k); return [x + w / 2, y + h / 2]; };
  click(o, ...at('notifb'), 2); await wait(30);
  assert.ok(!o.texts().includes('From b'), 'the right button: read');
  o.i.on({ type: 'wheel', dx: 0, dy: 100, ...on(o, 100, 20) }); await wait(30);
  assert.strictEqual(o.i.gp, 'music'); assert.ok(o.texts().includes('The Larks'));
  click(o, ...at('play')); click(o, ...at('x'));
  assert.ok(o.names().includes('play') && o.names().includes('unplay') && !o.names().includes('give'), 'its buttons open nothing');
  await wait(260);
  for (let k = 0; k < 4; k++) o.i.on({ type: 'wheel', dx: 30, dy: 0, ...on(o, 100, 20) });
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'skip'), [['skip', 'next']], 'swiped: once');
  await wait(260); o.i.on({ type: 'wheel', dx: 0, dy: -100, ...on(o, 100, 20) }); await wait(30);
  click(o, ...at('notifa'));
  assert.deepStrictEqual(o.i.onCard, { gp: 'home', row: { row: 'notif', news: 'a' } }); assert.ok(o.names().includes('give'));
  o.end();
});

test('the small card: what only its page has is left to that', async () => {
  for (const [look, m] of [[{ cardShelf: true, tabs: ['shelf'] }, { t: 'shelf', count: 2 }]]) {
    const o = one(look); o.i.hear(m); await wait(30);
    o.i.on({ type: 'enter', ...mid }); await wait(130);
    assert.ok(o.names().includes('fetch') && o.names().includes('give') && o.i.mode === 'rest'); assert.strictEqual(o.i.want, 'hover');
    o.end();
  }
});

test('the small card: a title too long for it goes there and back; how wide it is the window says', async () => {
  const o = one({ motion: 'quick' }), asked = [];
  o.win.measure = async (l) => { asked.push(...l); return l.map((x) => (x.text === 'Long' ? 500 : 50)); };
  o.i.hear({ t: 'music', music: { ...SONG, title: 'Long', artist: 'x' } }); await wait(30);
  o.i.on({ type: 'enter', ...mid }); await wait(200);
  assert.ok(asked.some((x) => x.text === 'Long' && x.size === 14 && x.weight === 600));
  const where = () => o.all().find((x) => x.text === 'Long').box[0], a = where();
  o.i.move.waves.find((x) => x.name === 'slide').at -= 4000; await wait(60);
  assert.ok(a > 10 && where() < a - 40, `${a} ${where()}`);
  o.end();
});

const press = (o, x, y, button = 0) => click(o, x, y, button);
const middle = (o, k) => { const { box: [x, y, w, h] } = o.i.hits.find((z) => z.key === k); return [x + w / 2, y + h / 2]; };
test('news: drawn without the page, one after the other; a call first, its buttons, and what it is about opens', async () => {
  const o = one({ stay: 0.3, tabs: ['music', 'notifs'] }), N = (id, more) => ({ t: 'pop', pop: { kind: 'notify', id, app: 'Mail', title: `From ${id}`, text: 'Hello', ...more } });
  o.i.hear({ t: 'pop', pop: { kind: 'note', title: 'One' } }); o.i.hear({ t: 'pop', pop: { kind: 'sent', n: 2, name: 'Pixel' } }); await wait(30);
  assert.deepStrictEqual([o.texts(), o.i.move.to.w, o.i.move.to.h], [['One'], 312, 64]);
  await wait(330); assert.deepStrictEqual(o.texts(), ['On the way to Pixel', '2 files']);
  o.i.hear({ t: 'pop', pop: { kind: 'call', id: 'c', title: 'Ada', text: 'Mobile' } }); await wait(30);
  assert.ok(o.texts().includes('Ada') && o.texts().includes('Decline'), 'at once');
  press(o, ...middle(o, 'b0')); await wait(1260); // (under the pointer it stays a little longer)
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'send').pop(), ['send', 'call', { a: 'answer', id: 'c' }]); assert.strictEqual(o.i.mode, 'rest');
  o.i.on({ type: 'leave' });
  o.i.hear({ t: 'pop', pop: { kind: 'call', id: 'd', title: 'Bo' } }); o.i.hear({ t: 'unpop', kind: 'call' }); await wait(30); assert.strictEqual(o.i.mode, 'rest', 'it stopped ringing');
  o.i.hear(N('a')); await wait(30); assert.ok(!o.names().includes('fetch') && !o.names().includes('give'), 'no page for any of it');
  press(o, 100, 30);
  assert.deepStrictEqual([o.i.mode, o.i.menu.tab, o.i.menu.told, o.names().includes('give')], ['tray', 'notifs', 'a', false], 'its page is drawn too');
  o.end();
});
test('news: an app fills the screen, put away, the right button, and an answer', async () => {
  const o = one({ stay: 5, popReply: true }), N = (id, more) => ({ t: 'pop', pop: { kind: 'notify', id, device: 'p', app: 'Mail', title: `From ${id}`, text: 'Hello', ...more } });
  o.i.hear({ t: 'full', on: true }); o.i.hear(N('a')); await wait(20); assert.strictEqual(o.i.mode, 'rest');
  o.i.hear({ t: 'full', on: false }); await wait(20); assert.ok(o.texts().includes('From a'), 'after it');
  press(o, 100, 30, 2); await wait(20); assert.strictEqual(o.i.mode, 'rest'); assert.ok(!o.i.unseen.size, 'read');
  o.i.hear(N('b', { actions: [{ i: 3, label: 'Archive' }] })); await wait(20); press(o, ...middle(o, 'a0'));
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'send').pop(), ['send', 'alert', { a: 'act', id: 'b', device: 'p', i: 3 }]);
  await wait(1560); assert.strictEqual(o.i.mode, 'rest'); o.i.on({ type: 'leave' });
  o.i.hear(N('c', { reply: true })); await wait(20); press(o, ...middle(o, 'reply'));
  assert.strictEqual(o.i.onCard.opens.reply.id, 'c', 'typed in the page'); assert.ok(o.names().includes('give'));
  overWith(o); o.i.hear({ t: 'tuckit' }); o.i.hear(N('e')); await wait(20); assert.ok(!o.i.pop, 'put away: nothing');
  o.end();
});
test('lyrics: the line that is sung, on the closed shape and on the small card', async () => {
  const o = one({ lyrics: true, restLyrics: true, lineWide: 300 }), lines = [{ at: 0, text: 'First' }, { at: 10.3, text: 'Second' }, { at: 60, text: 'Third' }];
  o.i.hear({ t: 'music', music: { ...SONG, artist: 'The Larks', position: 10, duration: 200, ago: 0 } }); await wait(20);
  assert.ok(o.did.some((x) => x[0] === 'send' && x[1] === 'lyrics'), 'its words are asked for');
  o.i.hear({ t: 'lyrics', song: 'Morning light/The Larks', lines }); await wait(20);
  assert.deepStrictEqual([o.texts(), o.i.move.to.w], [['First'], 300]);
  await wait(200); assert.deepStrictEqual(o.texts(), ['Second'], 'the next one, as it is sung');
  o.i.on({ type: 'enter', ...mid }); await wait(150); assert.ok(o.i.mode === 'peek' && o.texts().includes('Second'));
  o.i.on({ type: 'leave' }); await wait(220);
  o.i.hear({ t: 'music', music: { ...SONG, artist: 'The Larks', playing: false, position: 11, duration: 200, ago: 0 } }); await wait(20);
  assert.ok(!o.texts().includes('Second')); assert.ok(!o.names().includes('fetch'));
  o.end();
});
test("what it is made of: Windows' own material stands behind it only while it is still", async () => {
  const o = one({ theme: 'mica', real: 'mica', light: false, sysLight: false, veil: 20, motion: 'smooth', glass: 40 }), mats = () => o.did.filter((x) => x[1] === 'mat').map((x) => x[2].r), back = () => o.all().find((x) => x.box && x.round !== undefined && x.seen === 1 && typeof x.fill === 'string').fill;
  await wait(900); const at = mats().pop(); assert.ok(at && Math.round(at.w) === 60 && Math.round(at.h) === 34, JSON.stringify(at)); assert.strictEqual(back(), '#1c1c1c33');
  const n = mats().length; o.i.hear({ t: 'mat' }); await wait(30); assert.strictEqual(mats().length, n + 1, 'said again as it is asked');
  o.i.hear({ t: 'music', music: SONG }); await wait(130); assert.deepStrictEqual([mats().pop(), back()], [null, '#1c1c1c'], 'a plain colour as it grows');
  await wait(900); assert.ok(mats().pop().w > 60); assert.strictEqual(back(), '#1c1c1c33');
  o.end();
});
test('glass: black while closed, a lens over what is behind it once open, light or dark as that is', async () => {
  let light = 220; const look = { theme: 'glass', shut: 'black', glass: 40, level: 20, tone: 'auto', light: false, glassTint: '#24283a' }, o = one(look);
  o.i.does.light = () => light; const lens = () => o.all().find((x) => x.lens), shot = { t: 'glass', whole: false, url: 'data:image/png;base64,AAAA', x: -40, y: -40, w: 668, h: 516 };
  await wait(30); assert.ok(o.did.some((x) => x[1] === 'grab')); assert.ok(!lens());
  o.i.hear(shot); await wait(20);
  assert.strictEqual(o.win.images.behind, shot.url); assert.ok(!lens(), 'closed it is black'); assert.strictEqual(o.i.fg, '#ffffff');
  o.i.on({ type: 'enter', ...mid }); await wait(150);
  const l = lens(); assert.ok(l && l.mend && l.box[2] > 150); assert.ok(Math.abs(l.of[0] + 40 + o.i.corner(l.box[2], l.box[3])[0]) < 1, 'the picture stays where it is'); assert.strictEqual(o.i.fg, '#141416', 'dark words over a light window');
  o.win.images.behind = 'kept'; o.i.hear(shot); assert.strictEqual(o.win.images.behind, 'kept', 'not with itself in it');
  o.i.on({ type: 'leave' }); await wait(200); assert.strictEqual(o.i.fg, '#ffffff');
  light = 20; o.i.hear({ t: 'look', look: { ...LOOK, ...look, theme: 'dynamic', shut: 'glass' } }); o.i.hear(shot); await wait(30);
  assert.ok(lens() && lens().melt, 'closed as glass too');
  o.i.hear({ t: 'look', look: { ...LOOK } }); await wait(20); assert.ok(!lens() && o.win.images.behind === null, 'and the picture goes');
  o.end();
});
test('the wheel: the volume, without the page', async () => {
  const o = one({ peek: '' });
  o.i.hear({ t: 'sound', sound: { level: 0.5, muted: false } });
  o.i.on({ type: 'wheel', dx: 0, dy: 100, ...mid }); await wait(20);
  assert.deepStrictEqual(o.did.filter((x) => x[0] === 'send').pop(), ['send', 'sound', { level: 0.46, muted: false }]); assert.ok(o.texts().includes('Volume 46%') && !o.names().includes('give'));
  o.end();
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
  assert.strictEqual(o.i.mode, 'peek', 'the bar is full: the small card'); assert.deepStrictEqual(o.did.filter((x) => x[0] === 'away').pop(), ['away', false]);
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
test('the menu: drawn, with no page; its tabs, its sliders, and one that is typed in goes to the page', async () => {
  const o = one({ tabs: ['music', 'focus', 'today', 'note'], last: 'music', peek: '', minutes: { focus: 25, rest: 5 }, topClock: true, tabColors: true, ring: 'off', week: 'mon' }), { i } = o, { menu } = i, sends = (t) => o.did.filter((x) => x[0] === 'send' && x[1] === t).map((x) => x[2]);
  const at = (key) => { const { box } = menu.hits.find((z) => z.key === key), [x, y] = i.corner(i.v.w, i.v.h); return [x + box[0] + box[2] / 2, y + box[1] + box[3] / 2]; }, click = async (key) => { const [x, y] = at(key); for (const type of ['move', 'down', 'up']) i.on({ type, button: 0, x, y }); await wait(20); };
  i.hear({ t: 'music', music: { ...SONG, artist: 'The Larks', position: 10, duration: 200, ago: 0, can: {} } }); i.hear({ t: 'sound', sound: { level: 0.5, muted: false, outputs: [] } }); await wait(20);
  press(o, 20, 17); await wait(40);
  assert.deepStrictEqual([i.mode, menu.tab, sends('tab')], ['tray', 'music', [{ id: 'music' }]]); assert.ok(o.texts().includes('The Larks'));
  // A slider goes where it is pulled, and is said as it goes.
  const [x, y] = at('volume'); i.on({ type: 'down', button: 0, x, y }); i.on({ type: 'move', x: x + 5000, y }); i.on({ type: 'up', button: 0, x: x + 5000, y });
  assert.strictEqual(sends('sound').pop().level, 1);
  await click('tab focus'); assert.strictEqual(menu.tab, 'focus'); await click('min 50'); assert.deepStrictEqual(sends('focus').pop(), { a: 'start', minutes: 50 });
  i.hear({ t: 'focus', focus: { kind: 'focus', running: true, left: 3000000, whole: 3000000 } }); await wait(20); assert.ok(o.texts().includes('Focusing') && o.texts().includes('50:00'));
  // The wheel over the icons: the next one.
  const [wx, wy] = at('tab focus'); i.on({ type: 'wheel', dx: 0, dy: 60, x: wx, y: wy }); await wait(20); assert.strictEqual(menu.tab, 'today');
  const day = menu.dayKey(Date.now()); i.hear({ t: 'today', events: [], tasks: [{ id: 't', text: 'Buy milk', day, time: '', done: false }], linked: true, why: '' }); await wait(20);
  await click('t0 tick'); assert.deepStrictEqual(sends('task').pop(), { a: 'done', id: 't', on: true });
  assert.ok(!o.names().includes('give') && !o.names().includes('fetch'), 'no page for any of it');
  await click('t0 name'); const { was, ...opens } = i.onCard.opens; assert.deepStrictEqual([opens, !!i.grown, was.h > 300], [{ tab: 'today', box: 'add', day, edit: 't' }, true, true]); assert.ok(o.names().includes('give'));
  o.end();
  // Left, it closes and says so.
  const p = one({ tabs: ['music', 'note'], last: 'music', peek: '' }); press(p, 20, 17); await wait(30); assert.strictEqual(p.i.mode, 'tray');
  p.i.on({ type: 'leave' }); await wait(400); assert.strictEqual(p.i.mode, 'rest'); assert.deepStrictEqual(p.did.filter((z) => z[1] === 'tab').pop(), ['send', 'tab', { id: '' }]);
  p.end();
});
test('the menu: a window that is held goes where it is let go; files are pulled out; the right button clears', async () => {
  const o = one({ tabs: ['windows', 'shelf', 'notifs', 'note'], last: 'windows', peek: '' }), { i } = o, { menu } = i, sends = (t) => o.did.filter((x) => x[0] === 'send' && x[1] === t).map((x) => x[2]), at = (key) => { const { box } = menu.hits.find((z) => z.key === key), [x, y] = i.corner(i.v.w, i.v.h); return { x: x + box[0] + box[2] / 2, y: y + box[1] + box[3] / 2 }; };
  press(o, 20, 17); await wait(20);
  i.hear({ t: 'windows', board: { displays: [{ id: 'd', width: 1600, height: 900, primary: true }], desktops: [], apps: [{ name: 'Mail', icon: '', windows: [{ id: 7, title: 'Inbox', display: 'd', x: 0, y: 0, width: 1, height: 1 }] }] } }); await wait(20);
  const p = at('app 7'); i.on({ type: 'down', button: 0, ...p }); i.on({ type: 'move', x: p.x + 9, y: p.y }); await wait(20);
  const [[l, t, w, h], [cx, cy]] = [menu.grab.screens[0].box, i.corner(i.v.w, i.v.h)], to = { x: cx + l + w * 0.1, y: cy + t + h / 2 };
  i.on({ type: 'move', ...to }); await wait(20); i.on({ type: 'up', button: 0, ...to });
  assert.deepStrictEqual(sends('window').pop(), { a: 'snap', id: 7, display: 'd', part: [0, 0, 0.5, 1] });
  menu.show('shelf'); i.hear({ t: 'shelf', count: 1, items: [{ id: '/a', name: 'a.txt', ext: 'TXT' }] }); await wait(20);
  const f = at('f0'); i.on({ type: 'down', button: 0, ...f }); i.on({ type: 'move', x: f.x + 9, y: f.y }); assert.deepStrictEqual(sends('drag').pop(), { ids: ['/a'] });
  menu.show('notifs'); i.hear({ t: 'notifs', icons: {}, phones: 1, list: [{ id: 'n', device: 'p', app: 'x', appName: 'X', title: 'Hi', text: 'You', at: Date.now(), from: '', reply: true, actions: [] }] }); await wait(20);
  const n = at('n0 head'); for (const type of ['move', 'down', 'up']) i.on({ type, button: 2, ...n }); assert.deepStrictEqual(sends('alert').pop(), { a: 'dismiss', id: 'n', device: 'p' });
  o.end();
});
test('main.js: no page at rest, one as it is needed, and none again', { skip: !twin && 'needs TWINDESK_APP' }, async () => {
  const made = [], d = { id: '1', primary: true, x: 0, y: 0, width: 1920, height: 1080, work: { x: 0, y: 0, width: 1920, height: 1080 } };
  const open = global.notchieOpens = (o) => {
    const on = {}, w = { o, got: [], closed: false, shapes: [], on: (n, f) => { (on[n] ||= []).push(f); return () => {}; }, tell: (n, x) => { for (const f of on[n] || []) f(x); }, close() { w.closed = true; w.tell('closed'); }, send: (m) => { w.got.push(m); return true; }, draw(l) { w.last = l; }, image() {}, show() {}, hide() {}, shape: (r) => { w.shapes.push(r); return true; }, place() {}, keyboard() {}, taskbar() {}, material() {}, clickThrough() {} };
    made.push(w); return w;
  };
  const w = twin.setup({ windows: () => ({ open, displays: async () => [d], stop() {} }) }), main = path.join(w.dir, 'plugins/notchie/main.js'), now = () => made.filter((x) => !x.closed).map((x) => (x.o.draw ? 'drawn' : 'page')).join();
  fs.writeFileSync(main, fs.readFileSync(main, 'utf8').replace('exports.activate = (ctx) => {', 'exports.activate = (ctx3) => { const ctx = Object.create(ctx3, { window: { value: { ...ctx3.window, draws: true, open: global.notchieOpens } } });'));
  fs.writeFileSync(path.join(w.dir, 'data/notchie/tab.txt'), 'note'); // (a page that is typed in, where a click opens it)
  try {
    assert.ok(w.host.run('notchie').ok, w.logs.join('\n'));
    await twin.tick(200);
    assert.strictEqual(now(), 'drawn');
    const isle = made[0];
    // The pointer on it and the small card: still none. A click: the page is fetched, and has it once it is there. The drawn one stays till it has painted.
    isle.tell('pointer', { type: 'enter', x: isle.o.width / 2, y: 15 }); await twin.tick(300);
    assert.strictEqual(now(), 'drawn');
    isle.tell('pointer', { type: 'down', button: 0, x: isle.o.width / 2, y: 15 });
    assert.strictEqual(now(), 'drawn,page');
    const page = made[1];
    assert.ok(!page.got.length, 'told nothing before it is there');
    isle.tell('pointer', { type: 'up', button: 0, x: isle.o.width / 2, y: 15 });
    page.tell('message', { t: 'shape', r: { w: 60, h: 40 } }); page.tell('message', { t: 'ready' });
    const said = page.got.map((m) => m.t);
    assert.ok(said[0] === 'wait' && said.includes('look') && said.includes('music') && said.at(-1) === 'take', said.join());
    assert.deepStrictEqual([page.got.at(-1).how, page.got.at(-1).inside, page.got.at(-1).tucked, page.got.at(-1).card], ['click', true, false, { gp: 'home', row: null }]);
    assert.strictEqual(now(), 'drawn,page');
    page.tell('message', { t: 'here' }); await twin.tick(90);
    assert.strictEqual(now(), 'page');
    page.tell('message', { t: 'done', at: {} }); await twin.tick(300);
    assert.strictEqual(now(), 'drawn', 'closed for a while: no page');
    // News: drawn too.
    await twin.tick(4000); // (what TwinDesk says as it starts isn't news)
    w.notice({ id: 'n1', app: 'mail', appName: 'Mail', title: 'Hi', text: 'There' }); await twin.tick(300);
    const last = made.at(-1); assert.strictEqual(now(), 'drawn'); assert.ok(JSON.stringify(last.last).includes('"Hi"'));
    // What it is about opens without a page too, and closes again.
    for (const type of ['enter', 'down', 'up']) last.tell('pointer', { type, button: 0, x: last.o.width / 2 - 60, y: 30 });
    await twin.tick(300);
    assert.strictEqual(now(), 'drawn'); assert.ok(JSON.stringify(last.last).includes('"Notifications"'));
    last.tell('pointer', { type: 'leave' }); await twin.tick(700);
    assert.ok(!JSON.stringify(last.last).includes('"Notifications"'));
    // A look the window can't draw by itself: the page, as ever.
    await w.host.setSettings('notchie', { theme: 'glass' }); await twin.tick(100);
    made.at(-1).tell('message', { t: 'done', at: {} }); await twin.tick(100);
    assert.strictEqual(now(), 'page');
    assert.deepStrictEqual(w.logs.filter((x) => /rror|not a function/.test(x)), []);
  } finally { delete global.notchieOpens; w.done(); }
});
