// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Its logic, without a window. Run: node --test test/
'use strict';

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('../lib/geo.js');
const { Shelf, MAX } = require('../lib/shelf.js');
const { Lyrics, lines } = require('../lib/lyrics.js');
const { Music } = require('../lib/music.js');
const Pictures = require('../lib/pictures.js');
const Face = require('../ui/face.js');
const manifest = require('../twindesk-plugin.json');

test('where it is and what shows of it', () => {
  const s = { size: 'normal', place: 'top', style: 'auto', display: '' }, r = { w: 100, h: 40 }, { width: W, height: H } = G.FULL;
  assert.deepStrictEqual(G.cut(s, r), { x: (W - 100) / 2, y: 0, width: 100, height: 40 });
  assert.deepStrictEqual(G.cut({ ...s, place: 'bottom-right' }, r), { x: W - 100, y: H - 40, width: 100, height: 40 });
  assert.deepStrictEqual(G.cut({ ...s, place: 'top-left' }, { w: 9999, h: 9999 }), { x: 0, y: 0, width: W, height: H });
  const mac = { id: 1, primary: true, notch: { width: 190, height: 38 } };
  assert.strictEqual(G.styleOf(s, G.notchOf(mac, s)), 'notch', 'round a Mac’s own notch by itself');
  assert.strictEqual(G.styleOf({ ...s, style: 'island' }, G.notchOf(mac, s)), 'island', 'or an island, when picked');
  assert.strictEqual(G.styleOf(s, G.notchOf({ id: 2 }, s)), 'island');
  assert.strictEqual(G.notchOf(mac, { ...s, place: 'top-left' }), null, 'only at the top middle');
  for (const size of Object.keys(G.SIZES)) { const f = G.full({ ...s, size }, { width: 230, height: 44 }), k = G.scale({ size }); assert.ok(f.width >= 230 + 248 * k && f.height >= 44 + 277 * k, `${size}: room round a wide notch`); }
  assert.strictEqual(G.displayOf([{ id: 2 }, mac], s), mac);
});

test('set very wide, the closed shape is all in its window, and no larger a window than that', () => {
  const s = { size: 'normal', place: 'top', style: 'auto', display: '', clock: 'off', wider: 100 };
  for (const size of Object.keys(G.SIZES)) {
    const x = { ...s, size, wider: 300 }, k = G.scale(x), q = G.rest(x);
    // As ui/notch.js has them at 100 %: the date, the same with an unread icon, a song's title; and a notch's shoulders.
    for (const [what, o, at] of [['the date', { clock: 'date' }, 240], ['with an unread icon', { clock: 'date' }, 250], ['a title', {}, 196]]) {
      const w = at * q * 3 + 24;
      assert.strictEqual(G.cut({ ...x, ...o }, { w, h: 34 }).width, Math.ceil(w * k), `${size}: ${what}`);
    }
    for (const o of [{}, { clock: 'date' }, { clock: 'time' }]) assert.strictEqual(G.full({ ...s, size, ...o }).width, Math.round(588 * k), `${size}, 100 %`);
    assert.strictEqual(G.full({ ...s, size, lyrics: true, lyricsLook: 'beside' }).width, Math.round(668 * k), `${size}, lyrics beside`);
  }
  // Not where "Width" doesn't stretch: a spot, the Widget, a Mac's own notch.
  const notch = { width: 190, height: 38 }, wide = { ...s, wider: 300, clock: 'date' };
  assert.strictEqual(G.full({ ...wide, style: 'spot' }).width, 588);
  assert.strictEqual(G.full(wide, notch).width, 588);
  assert.ok(G.full({ ...wide, style: 'island' }, notch).width > 750, 'an island under a notch is stretched');
  assert.strictEqual(G.bar({ x: 0, y: 0, width: 1920, height: 1080 }, { ...wide, style: 'widget' }, 'win').width, 588);
});

test('set very wide on a narrow display, its window stays on it', () => {
  const d = { id: 1, primary: true, x: 0, y: 0, width: 910, height: 1080, work: { x: 0, y: 0, width: 910, height: 1032 } };
  const s = { size: 'large', style: 'auto', display: '', taskbar: 'above', moveX: 0, moveY: 0, clock: 'date', wider: 300 };
  for (const place of ['top', 'top-right', 'top-left']) {
    const p = G.spot(d, { ...s, place }, null, 'win');
    assert.deepStrictEqual([p.x, p.x + p.width], [0, 910], place);
  }
});

const twin = (() => { try { return require('./fake.js'); } catch (e) { if (!/TWINDESK_APP/.test(e.message)) throw e; return null; } })();
test('its window is sized again only when the closed shape needs another size', { skip: !twin && 'needs TWINDESK_APP' }, async () => {
  const placed = [], d = { id: '1', primary: true, x: 0, y: 0, width: 1920, height: 1080, work: { x: 0, y: 0, width: 1920, height: 1032 } };
  const win = { send: () => true, on: () => () => {}, close() {}, show() {}, hide() {}, shape: () => true, place: (p) => placed.push(p), keyboard() {} };
  const w = twin.setup({ windows: () => ({ open: () => win, displays: async () => [d], stop() {} }) });
  const set = async (v) => { placed.length = 0; await w.host.setSettings('notchie', v); await twin.tick(); return placed.map((p) => p.width).filter(Boolean); };
  try {
    assert.ok(w.host.run('notchie').ok, w.logs.join('\n'));
    await twin.tick(200);
    assert.deepStrictEqual(await set({ wider: 150 }), []);
    assert.deepStrictEqual(await set({ clock: 'date' }), []);
    assert.deepStrictEqual(await set({ wider: 300 }), [679]); // (at the default size, small: 0.86 of it)
    assert.deepStrictEqual(await set({ wider: 300, stay: 6 }), []);
    assert.deepStrictEqual(await set({ clock: 'off' }), [540]);
    assert.deepStrictEqual(await set({ wider: 100 }), [506]);
  } finally { w.done(); }
});

test('the shelf keeps paths, not files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-shelf-')), at = (n) => path.join(dir, n), file = at('shelf.json');
  try {
    for (const n of ['a.txt', 'b.png']) fs.writeFileSync(at(n), n);
    const s = new Shelf(file);
    assert.strictEqual(s.add([at('a.txt'), at('b.png'), at('gone'), 'relative', 5]), 2);
    s.add([at('a.txt')]);
    assert.deepStrictEqual(new Shelf(file).view().map((x) => [x.name, x.picture]), [['a.txt', false], ['b.png', true]], 'the newest first, once, after a restart too');
    assert.ok((await s.picture(at('b.png'))).startsWith('data:image/png'));
    assert.strictEqual(await s.picture(path.join(dir, 'shelf.json')), '', 'only what is on it');
    fs.rmSync(at('a.txt'));
    assert.deepStrictEqual([s.view().length, s.paths().length], [1, 1], 'a file that is gone leaves it');
    s.clear();
    assert.ok(fs.existsSync(at('b.png')), 'the file itself stays');
    assert.ok(MAX >= 20);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('lyrics: their times, one question a song, another recording refused', async () => {
  assert.deepStrictEqual(lines('[ar:X]\n[00:12.50]One <00:13.1>two\n[00:01.00][01:01.00]Again\nno time'), [{ at: 1, text: 'Again' }, { at: 12.5, text: 'One two' }, { at: 61, text: 'Again' }]);
  const asked = [];
  const answers = { get: null, search: [{ duration: 300, syncedLyrics: '[00:01.00]Wrong' }, { duration: 201, syncedLyrics: '[00:02.00]Right' }] };
  const L = new Lyrics(async (u) => { const x = new URL(u); asked.push(x); const a = answers[x.pathname.split('/').pop()]; return a ? new Response(JSON.stringify(a)) : new Response('', { status: 404 }); });
  const song = { title: 'Boats (Live)', artist: 'Made Up', album: '', duration: 200.4 };
  assert.deepStrictEqual(await L.of(song), [{ at: 2, text: 'Right' }]);
  await L.of(song);
  assert.deepStrictEqual([asked.length, asked[0].host, asked[1].searchParams.get('track_name')], [2, 'lrclib.net', 'Boats']);
  const down = new Lyrics(async () => { throw new Error('offline'); });
  await assert.rejects(down.of(song));
  assert.strictEqual(down.kept.size, 0, 'asked again another time');
});

test('music: what plays here, else on a phone; a song counts as started once', async () => {
  let hear = null;
  const now = { '': { title: 'Here', art: 'x', duration: 100, position: 10 }, p: { title: 'There', art: 'y', duration: 60000, position: 3000 } }, started = [];
  const ctx = { events: { on: (n, fn) => { if (n === 'media') hear = fn; return () => {}; } }, log() {}, deviceName: () => 'Pixel', computer: { media: { now: async () => now[''] } }, phone: { media: { state: async () => now.p }, toggles: { get: async () => null } }, peer: { devices: () => [] }, control: { devices: { list: () => [] } } };
  const m = new Music(ctx, (s) => { if (s) started.push(m.now.title); });
  m.start();
  const say = async (device, title, playing) => { hear({ device, app: 'a', title, artist: 'b', album: '', playing }); await new Promise((r) => { setTimeout(r, 5); }); };
  await say('p', 'There', true);
  assert.deepStrictEqual([m.view().from, m.view().duration, m.view().position], ['Pixel', 60, 3], 'a phone’s milliseconds as seconds');
  await say('', 'Here', true);
  assert.strictEqual(m.view().title, 'Here');
  await say('', 'Here', false);
  assert.strictEqual(m.view().title, 'There', 'paused here: the phone’s again');
  await say('', '', false);
  assert.deepStrictEqual(started, ['There', 'Here', 'There']);
  m.stop();
});

test('music: the device that is picked, another computer asked only while it is looked at', async () => {
  const hear = {}, asked = [];
  let polls = 0;
  const list = [{ id: 'p', name: 'XPAD', phone: true, os: 'android', connected: true }, { id: 'i', name: 'iPhone', phone: true, os: 'ios', connected: true }, { id: 'c', name: 'Studio', os: 'mac', connected: true }, { id: 'd', name: 'Old', os: 'linux', connected: true }];
  const ctx = { events: { on: (n, fn) => { hear[n] = fn; return () => {}; } }, log() {}, deviceName: (id) => id, control: { devices: { list: () => list } }, after() {}, every: () => { polls++; return () => { polls--; }; },
    computer: { media: { now: async () => ({ title: 'Here', playing: true }) } }, phone: { media: { state: async () => ({ title: 'There', duration: 60000, position: 3000 }) }, toggles: { get: async () => ({ volume: 0.4 }) } },
    peer: { devices: () => [{ id: 'c', has: true }, { id: 'd', has: false }], ask: async (...a) => { asked.push(a); return { media: { title: 'Far', artist: 'b', playing: true }, level: 0.6 }; } } };
  const m = new Music(ctx, () => {}), say = async (device, title, playing) => { hear.media({ device, title, artist: '', playing }); await new Promise((r) => { setTimeout(r, 5); }); };
  m.start();
  await say('', 'Here', true);
  const names = () => m.places().map((p) => p.name).join(), soon = () => new Promise((r) => { setTimeout(r, 10); });
  assert.deepStrictEqual([names(), m.on(), asked.length], ['This computer', 'here', 0], 'closed: nobody is asked');
  m.setOpen(true); await soon();
  assert.deepStrictEqual([names(), m.view().title, asked.length, polls], ['This computer,p,c', 'Here', 1, 0], 'where there is music: not the iPhone, nor a computer without Notchie');
  await m.choose('p');
  assert.deepStrictEqual([m.view().title, m.view().duration, m.level(), polls], ['There', 60, 0.4, 0], 'paused, but picked');
  await m.choose('c'); await soon();
  assert.deepStrictEqual([m.view().title, m.level(), polls], ['Far', 0.6, 1]);
  await m.act('next');
  assert.deepStrictEqual(asked.at(-1).slice(0, 3), ['c', 'act', { a: 'next' }]);
  m.setOpen(false);
  assert.deepStrictEqual([m.view().title, polls, names()], ['Here', 0, 'This computer,p'], 'closed: what plays shows');
  await m.choose('p');
  await say('', 'Next one', true);
  assert.strictEqual(m.view().title, 'There', 'it played already: the pick stays');
  await say('', 'Next one', false); await say('', 'Next one', true);
  assert.deepStrictEqual([m.view().title, m.picked], ['Next one', ''], 'started here while the phone is still');
  await m.choose('p'); await say('p', '', false);
  assert.deepStrictEqual([names(), m.on(), m.view().title], ['This computer', 'here', 'Next one'], 'nothing on the phone any more');
  await say('p', 'There', false); await m.choose('p'); hear['device.disconnected']({ device: 'p' });
  assert.deepStrictEqual([names(), m.view().title], ['This computer', 'Next one'], 'gone');
  m.dismiss();
  assert.deepStrictEqual([names(), m.view()], ['', null]);
  m.stop();
});

test('its faces and pictures: every mood of every kind can be drawn', () => {
  for (const kind of Object.keys(Face.KINDS)) for (const mood of Object.keys(Face.MOODS)) assert.ok(!/NaN|undefined/.test(Face.picture(kind, mood)), `${kind} ${mood}`);
  for (const mood of Object.values(Face.MOODS)) for (const k of Object.keys(mood)) assert.ok(k in Face.BASE, k);
  let n = 0;
  for (const s of manifest.settings) if (Pictures.has(s.key)) for (const o of s.options) { if (o.value === 'auto') continue; const p = Pictures.of(s.key, o.value); assert.ok(/^data:image\/svg/.test(p) && p.length < 32768 && !/undefined/.test(Buffer.from(p.split(',')[1], 'base64').toString()), `${s.key} ${o.value}: ${p.length}`); n += 1; }
  assert.ok(n > 15);
});

test('every setting its code uses is there, and the other way round', () => {
  const code = ['main.js', 'lib/geo.js', 'lib/music.js', 'lib/devices.js', 'lib/clips.js', 'ui/notch.js', 'ui/face.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  for (const s of manifest.settings) assert.ok(new RegExp(`\\b${s.key}\\b`).test(code) || /^tab/.test(s.key), s.key);
  assert.ok(manifest.settings.length <= 80);
});

test('today: summer time, repeats, what was moved or left out, the meeting’s link', () => {
  const { events, between, Calendar } = require('../lib/calendar.js');
  const ev = (...l) => ['BEGIN:VEVENT', ...l, 'END:VEVENT', ''].join('\r\n');
  const ics = ev('UID:1', 'SUMMARY:Stand-up', 'DTSTART;TZID=Europe/Berlin:20260105T090000', 'DTEND;TZID=Europe/Berlin:20260105T091500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', 'EXDATE;TZID=Europe/Berlin:20260708T090000', 'DESCRIPTION:Join https://meet.google.com/abc-', ' defg-hij now', 'BEGIN:VALARM', 'SUMMARY:no', 'END:VALARM')
    + ev('UID:1', 'RECURRENCE-ID;TZID=Europe/Berlin:20260706T090000', 'SUMMARY:Later', 'DTSTART;TZID=Europe/Berlin:20260706T100000', 'DURATION:PT15M')
    + ev('UID:2', 'SUMMARY:Second Tuesday', 'DTSTART:20260113T120000Z', 'RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=7');
  const on = (a, b) => between(events(ics), Date.parse(a), Date.parse(b)).map((x) => `${x.title} ${new Date(x.start).toISOString().slice(5, 16)}`);
  assert.deepStrictEqual(on('2026-01-05T00:00Z', '2026-01-08T00:00Z'), ['Stand-up 01-05T08:00', 'Stand-up 01-07T08:00']);
  assert.deepStrictEqual(on('2026-07-05T00:00Z', '2026-07-16T00:00Z'), ['Later 07-06T08:00', 'Stand-up 07-13T07:00', 'Second Tuesday 07-14T12:00', 'Stand-up 07-15T07:00']);
  assert.deepStrictEqual(on('2026-08-11T00:00Z', '2026-08-12T00:00Z'), [], 'seven times only');
  assert.strictEqual(events(ics)[0].join, 'https://meet.google.com/abc-defg-hij');
  assert.deepStrictEqual([Calendar.link('webcal://a.b/c.ics'), Calendar.link('http://a.b'), Calendar.link('x')], ['https://a.b/c.ics', '', '']);
});

test('the clipboard: the newest first, once, 50 of them, gone when cleared', () => {
  const { Clips } = require('../lib/clips.js');
  let n = 0;
  const c = new Clips(() => { n += 1; }), written = [];
  for (const x of ['a', 'b', 'a', '  ']) c.add(x);
  assert.deepStrictEqual([c.view().map((x) => x.text), n], [['a', 'b'], 3]);
  c.copy(c.view()[1].id, { write: (t) => written.push(t) });
  for (let i = 0; i < 70; i++) c.add(`n${i}`);
  assert.deepStrictEqual([written, c.view().length], [['b'], 50]);
  c.clear();
  assert.strictEqual(c.view().length, 0);
});

test('the to-do list: a time in what is typed, what is left over, kept in its file', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Tasks, read } = require('../lib/tasks.js');
  assert.deepStrictEqual(['13:30 Team call', 'Team call at 1:30 pm', '12:05 am Sleep', 'Ratio 25:70', 'Read 3 pages', '9:00'].map((x) => { const r = read(x); return `${r.time}|${r.text}`; }), ['13:30|Team call', '13:30|Team call', '00:05|Sleep', '|Ratio 25:70', '|Read 3 pages', '|9:00']);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-notchie-')), 'tasks.json'), now = +new Date(2026, 10, 20, 12), t = new Tasks(f);
  t.act({ a: 'add', text: 'Old', day: '2026-11-18' }, now); t.act({ a: 'add', text: 'New' }, now); t.act({ a: 'add', text: '  ' }, now);
  t.act({ a: 'done', id: t.view()[0].id, on: true }, now);
  assert.deepStrictEqual(new Tasks(f).view().map((x) => [x.text, x.day, x.done]), [['Old', '2026-11-20', true], ['New', '2026-11-20', false]]);
  fs.writeFileSync(f, '{oops');
  assert.throws(() => new Tasks(f).act({ a: 'add', text: 'x' }, now));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '{oops', 'not written over');
});

test('ask: the talk, the web, a translation, what went wrong, stopped', async () => {
  const { Ask } = require('../lib/ask.js');
  let sent = null, answer = null;
  const a = new Ask(() => {}, async (_u, o) => { sent = JSON.parse(o.body); return answer(o); });
  const ok = (text, more) => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, ...more }] }));
  answer = ok('x'); await a.ask('nothing without a key'); assert.strictEqual(sent, null);
  a.key = 'k';
  answer = ok('* one\n* **two**', { groundingMetadata: { webSearchQueries: ['q r'], groundingChunks: [{ web: { uri: 'https://a.b/', title: 'a.b' } }, { web: { uri: 'javascript:1' } }] } });
  await a.ask('Hi', { search: true });
  assert.deepStrictEqual([sent.tools, a.view().talk[1].text, a.view().talk[1].links.map((x) => x.url)], [[{ googleSearch: {} }], '• one\n• two', ['https://www.google.com/search?q=q%20r', 'https://a.b/']]);
  answer = ok('Hallo'); await a.ask('Hello', { translate: 'German' });
  assert.deepStrictEqual([sent.contents.length, /into German/.test(sent.systemInstruction.parts[0].text), sent.tools], [1, true, undefined]);
  answer = async () => new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 400 });
  await a.ask('Again'); assert.ok(/key/.test(a.error) && a.back === 'Again' && a.talk.length === 4);
  answer = async () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } })); await a.ask('Bad'); assert.strictEqual(a.error, 'Gemini won’t answer that');
  answer = (o) => new Promise((_r, no) => { o.signal.addEventListener('abort', () => no(new Error('aborted'))); });
  const p = a.ask('Long'); a.stop(); await p; assert.deepStrictEqual([a.view().busy, a.error, a.talk.length], [false, '', 4]);
});

test('its place: clear of the taskbar or over it, offsets, dragged, and as it was without them', () => {
  const d = { id: 1, primary: true, x: 0, y: 0, width: 1536, height: 864, work: { x: 0, y: 0, width: 1536, height: 816 } };
  const s = { size: 'normal', style: 'auto', display: '', taskbar: 'above', moveX: 0, moveY: 0, atX: 50, atY: 0 };
  const low = G.spot({ ...d }, { ...s, place: 'bottom-right' }, null, 'win');
  assert.strictEqual(low.y + low.height, 816, 'above the taskbar');
  const over = G.spot({ ...d }, { ...s, place: 'bottom-right', taskbar: 'over' }, null, 'win');
  assert.strictEqual(over.y + over.height, 864);
  for (const place of ['top', 'top-left', 'top-right', 'bottom', 'bottom-left', 'bottom-right']) for (const [x, y] of [[0, 0], [9000, 9000], [-9000, 0]]) {
    const r = G.spot(d, { ...s, place, moveX: x, moveY: y }, null, 'win');
    assert.ok(r.x >= -r.width && r.x < 1536 && r.y > -r.height && r.y < 864, `${place} ${x} ${y}: some of it on the screen`);
  }
  // Let go somewhere, it is there again after.
  const spot = G.dropped(d, { ...s, place: 'manual' }, { x: 300, y: 400, width: 120, height: 34 }, 6, 'win'), at = G.here(d, { ...s, place: 'manual', ...spot }, null, 'win');
  assert.ok(Math.abs(at.atX - spot.atX) < 1 && Math.abs(at.atY - spot.atY) < 1, JSON.stringify([spot, at]));
});

test('Wayland: which desktop can place it, and what each is told', () => {
  const { Wayland, kindOf, swayArgs, hyprArgs, kwinScript } = require('../lib/wayland.js');
  const way = { WAYLAND_DISPLAY: 'wayland-0' };
  assert.deepStrictEqual([kindOf('win32', way), kindOf('linux', {}), kindOf('linux', way, true), kindOf('linux', { ...way, SWAYSOCK: 'x' }), kindOf('linux', { ...way, HYPRLAND_INSTANCE_SIGNATURE: 'x' }), kindOf('linux', { ...way, XDG_CURRENT_DESKTOP: 'KDE' }), kindOf('linux', { ...way, XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' })], ['', '', '', 'sway', 'hyprland', 'kde', 'other']);
  const r = { x: 10, y: -4, width: 588, height: 436 };
  assert.ok(/pid=7 .*move absolute position 10 px -4 px/.test(swayArgs(7, r)[0]));
  assert.ok(/movewindowpixel exact 10 -4,address:0xa/.test(hyprArgs('0xa', r, true)[1]) && !/pin/.test(hyprArgs('0xa', r, false)[1]));
  assert.doesNotThrow(() => new Function('workspace', kwinScript(7, r)));
  const none = new Wayland({ platform: 'linux', env: { ...way, XDG_CURRENT_DESKTOP: 'GNOME' } });
  none.put(r); assert.ok(/X11/.test(none.said) && !none.busy);
});

test('Wayland: Hyprland in Lua and before it, larger text, and a window no bigger than what shows', async () => {
  const { Wayland } = require('../lib/wayland.js'), G = require('../lib/geo.js');
  // As in TwinDesk #871: a display at scale 1, text at 1.3636, Notchie at the top middle.
  const display = { x: 0, y: 1105, width: 1920, height: 1080 }, full = { x: 707, y: 1105, width: 506, height: 375, place: 'top', dpr: 1.3636, display };
  const hypr = (answer, scale = 1) => { const did = [], w = new Wayland({ platform: 'linux', pid: 7, env: { WAYLAND_DISPLAY: 'w', HYPRLAND_INSTANCE_SIGNATURE: 'x' }, exec: async (file, args) => { did.push(args); return args[0] === 'clients' ? JSON.stringify([{ pid: 7, title: 'TwinDesk', address: '0x1' }, { pid: 7, title: 'Notchie', address: '0xa' }]) : args[0] === 'monitors' ? JSON.stringify([{ ...display, scale, transform: 0 }]) : answer(args); } }); return [w, did]; };
  const idle = async (w) => { for (let i = 0; i < 50 && (w.busy || w.next); i++) await new Promise((ok) => { setTimeout(ok, 2); }); };
  const [w, did] = hypr((a) => (a[0] === 'eval' ? 'ok\n' : 'error')); w.put(full); await idle(w);
  let lua = did.at(-1)[1];
  assert.ok(lua.includes('resize({ window = "address:0xa", x = 690, y = 511 })') && lua.includes('move({ window = "address:0xa", x = 615, y = 1105 })'), lua);
  for (const p of ['border_size', 'no_blur', 'no_shadow', 'hyprbars:no_bar']) assert.ok(lua.includes(`prop = "${p}"`), p);
  assert.strictEqual(615 + 690 / 2, 960, 'in the middle');
  const n = did.length; w.put({ ...full, x: 921, width: 78, height: 28 }); await idle(w); lua = did.at(-1)[1];
  assert.ok(did.length === n + 1 && lua.includes('x = 106, y = 38') && lua.includes('x = 907, y = 1105') && !lua.includes('set_prop'), 'closed: only as big as it is, in one call');
  // A display that is scaled is no larger text.
  const [w2, did2] = hypr(() => 'ok', 1.3636); w2.put(full); await idle(w2); assert.ok(did2.at(-1)[1].includes('x = 506, y = 375'));
  // Settings in the older form: eval isn't known, and is not asked for again.
  const [w3, did3] = hypr((a) => (a[0] === 'eval' ? 'unknown request' : 'ok\nok\nok\nok')); w3.put(full); await idle(w3);
  assert.ok(did3.some((a) => /resizewindowpixel exact 690 511,address:0xa/.test(a[1])) && did3.some((a) => /no_blur 1/.test(a[1])) && !w3.said);
  const m = did3.length; w3.put(full); await idle(w3); assert.ok(did3.length === m + 1 && did3.at(-1)[0] === '--batch');
  // Neither: it says why.
  const [w4] = hypr(() => 'no such thing'); w4.put(full); await idle(w4); assert.ok(/no such thing/.test(w4.said));
  assert.deepStrictEqual([G.grown({ x: 100, y: 0, width: 100, height: 50 }, 'top-right', 2), G.grown({ x: 0, y: 950, width: 100, height: 50 }, 'bottom-left', 2, { x: 0, y: 0, width: 1000, height: 1000 }), G.grown({ x: 0, y: 400, width: 40, height: 200 }, 'left', 1.5)],
    [{ x: 0, y: 0, width: 200, height: 100 }, { x: 0, y: 900, width: 200, height: 100 }, { x: 0, y: 350, width: 60, height: 300 }]);
});

test('this computer’s notifications: what a toast says', () => {
  const { System, toast } = require('../lib/system.js');
  assert.deepStrictEqual([System.on('win'), System.on('mac')], [true, false]);
  const t = toast('<toast><visual><binding template="ToastGeneric"><text>Ada &amp; Bo</text><text>Lunch at &quot;one&quot;?</text></binding></visual></toast>');
  assert.ok(JSON.stringify(t).includes('Ada & Bo') && JSON.stringify(t).includes('Lunch at'), JSON.stringify(t));
});

test('Windows toast pictures: logo first, then inline and hero pictures', () => {
  const { sources, imagePath } = require('../lib/toast-icons.js');
  const xml = '<toast><visual><binding><image placement="hero" src="hero.jpg"/><image src="inline.png"/><image src="a&amp;b.png" placement="appLogoOverride"/></binding></visual></toast>';
  assert.deepStrictEqual(sources(xml, (s) => s.replace('&amp;', '&')), ['a&b.png', 'inline.png', 'hero.jpg']);
  assert.deepStrictEqual(sources(xml, (s) => s, true), ['inline.png', 'hero.jpg'], 'the sender’s logo is no picture of what it says');
  const app = 'Example_123456789abcd!App', entry = { root: path.resolve('example') };
  for (const uri of ['https://example.org/logo.png', 'file://host/share.png', 'ms-appx:///../outside.png',
    'ms-appdata:///local/%2e%2e/outside.png', 'ms-appx:///logo.svg']) {
    assert.strictEqual(imagePath(uri, app, entry), '', uri);
  }
});

test('Windows toast pictures stay with their own notification and are only announced once', async () => {
  const { Windows } = require('../lib/system.js');
  const heard = [], win = new Windows({ heard: (x) => heard.push(x.icon), changed() {} });
  win.db = {};
  win.name = win.logo = { get: () => ({}) };
  win.icons = { get: async (_app, images) => images[0] || 'app logo' };
  win.last = 0;
  win.now = [];
  const row = (id, image) => ({ id, app: 'Example', handler: 1, at: id, xml: '<toast><text>News</text>' + image + '</toast>' });
  win.q = { all: () => [row(2, '<image src="second.png"/>'), row(1, '<image src="first.png"/>')] };
  win.look();
  win.look();
  await new Promise((done) => setImmediate(done));
  assert.deepStrictEqual(heard, ['first.png', 'second.png']);
  assert.deepStrictEqual(win.list().map((x) => x.icon), ['second.png', 'first.png']);
  win.drop(['sys:2']);
  win.look();
  assert.deepStrictEqual(win.list().map((x) => x.icon), ['first.png']);
});

test('Windows toasts keep their order across lookups and announce only the latest revision', async () => {
  const { Windows } = require('../lib/system.js');
  const heard = [], win = new Windows({ heard: (x) => heard.push([x.title, x.icon]), changed() {} });
  win.db = {};
  win.name = win.logo = { get: () => ({}) };
  win.now = [];
  win.last = 0;
  let finish;
  const slow = new Promise((done) => { finish = done; });
  win.icons = { get: async (_app, images) => images[0] === 'slow.png' ? slow : images[0] };
  const row = (id, title, image) => ({ id, app: 'Example', handler: 1, at: id, xml: `<toast><text>${title}</text><image src="${image}"/></toast>` });
  const first = row(1, 'First', 'slow.png'), second = row(2, 'Second', 'fast.png');
  let rows = [first];
  win.q = { all: () => rows };
  win.look();
  rows = [second, first];
  win.look();
  await new Promise((done) => setImmediate(done));
  assert.deepStrictEqual(heard, [], 'a fast picture cannot jump ahead');
  rows = [second, row(1, 'Revised', 'new.png')];
  win.look();
  await new Promise((done) => setImmediate(done));
  assert.deepStrictEqual(heard, [['Revised', 'new.png'], ['Second', 'fast.png']]);
  finish('old.png');
  await new Promise((done) => setImmediate(done));
  assert.deepStrictEqual(heard, [['Revised', 'new.png'], ['Second', 'fast.png']]);
  rows = [row(4, 'Fourth', 'fourth.png'), row(3, 'Third', 'slow.png')];
  win.look();
  win.drop(['sys:3']);
  await new Promise((done) => setImmediate(done));
  assert.deepStrictEqual(heard.slice(2), [['Fourth', 'fourth.png']]);
});

test('Windows toast pictures are reread and local fallbacks survive missing app metadata', async () => {
  const { Icons } = require('../lib/toast-icons.js');
  const local = 'file:///C:/Local/image.png', missing = 'ms-appx:///missing.png';
  let picture = 'first';
  const icons = new Icons(async (uri) => uri === local ? picture : '');
  icons.appEntry = async () => null;
  assert.strictEqual(await icons.get('Example', [local], ''), 'first');
  picture = 'second';
  assert.strictEqual(await icons.get('Example', [local], ''), 'second');
  assert.strictEqual(await icons.get('Example', [missing, local], ''), 'second');
  assert.strictEqual(await icons.get('Example', [missing], local), 'second');
  assert.strictEqual(await icons.get('Example', [missing], ''), '');
});

test('Bluetooth: only what changed is told, and nothing at the start', async () => {
  const { Blue } = require('../lib/blue.js');
  const { EventEmitter } = require('events');
  let l = [{ id: 'a', name: 'Buds', connected: false, audio: true }, { id: 'b', name: 'Mouse', connected: true }], reads = 0;
  const said = [], out = Object.assign(new EventEmitter(), { setEncoding() {} }), proc = Object.assign(new EventEmitter(), { stdout: out, kill() { proc.dead = true; } });
  const b = new Blue({ os: 'linux', soon: [5, 20], log() {}, window: () => null, spawn: () => proc, read: async () => { reads++; return l; }, said: (d) => said.push([d.name, d.connected]) });
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  b.start(); await wait(10); assert.deepStrictEqual([said, reads], [[], 1]);
  out.emit('data', "/org/bluez/hci0/dev_1: org.freedesktop.DBus.Properties.PropertiesChanged ('org.bluez.Device1', {'RSSI': <int16 -60>}, @as [])\n"); await wait(30); assert.strictEqual(reads, 1, 'not for each signal');
  l = [{ ...l[0], connected: true }, l[1]]; out.emit('data', "… {'Connected': <true>}, @as [])\n"); await wait(40); assert.deepStrictEqual(said, [['Buds', true]], 'once');
  l = [l[0]]; b.heard(); await wait(40); assert.strictEqual(said.length, 1);
  b.stop(); assert.ok(proc.dead); b.heard(); await wait(20); assert.strictEqual(reads, 5);
});

test('music: a page that doesn’t offer next gets the media key', async () => {
  const keys = [], ctx = { log() {}, computer: { media: { act: async (a) => { if (a === 'next' || a === 'seek') throw new Error('The app didn’t take it'); } } }, actions: { run: async (a) => { keys.push(a); return { ok: true }; } } };
  const m = new Music(ctx, () => {}); m.now = { device: '', title: 'x' };
  await m.act('toggle', {}); await m.act('next', {}); assert.deepStrictEqual(keys, [{ k: 'media', what: 'next' }]);
  await assert.rejects(m.act('seek', { pos: 3 }), /take it/, 'no key for that');
  ctx.actions = undefined; await assert.rejects(m.act('next', {}));
});

test('at a side it is upright, and flat only at the edges it touches', () => {
  const d = { id: 1, primary: true, x: 0, y: 0, width: 1920, height: 1080, work: { x: 0, y: 0, width: 1920, height: 1032 } };
  const s = (o) => ({ size: 'normal', style: 'notch', place: 'top', taskbar: 'above', moveX: 0, moveY: 0, atX: 50, atY: 0, display: '', ...o }), at = (o) => G.spot(d, s(o), null, 'win');
  const flat = (o) => Object.entries(at(o).flat).filter(([, v]) => v).map(([k]) => k).join();
  assert.deepStrictEqual([{ place: 'bottom-left' }, { place: 'bottom-left', moveX: 60 }, { place: 'manual', atX: 5, atY: 100 }, { place: 'left' }, { place: 'manual', atX: 100, atY: 50 }].map(flat), ['left,bottom', 'bottom', 'bottom', 'left', 'right']);
  assert.deepStrictEqual([at({ place: 'bottom-right' }).back, at({ place: 'top-right' }).back, at({ place: 'bottom-right', taskbar: 'over' }).back], ['right', '', ''], 'over a taskbar the screen’s own edge is the one at the side');
  for (const atY of [13, 50, 87]) { const p = at({ place: 'manual', atX: 0, atY }), c = G.cut(s({ place: 'manual', atX: 0, atY }), { w: 34, h: 126 }, null, p); assert.ok(p.y >= 0 && p.y + p.height <= 1032 && Math.abs(p.y + c.y + 63 - 1032 * atY / 100) < 2, `round its middle: ${atY}`); }
  assert.deepStrictEqual(G.dropped(d, s({ place: 'manual' }), { x: 4, y: 500, width: 126, height: 34 }, 0, 'win'), { atX: 0, atY: 50.1 }, 'let go of at a side');
});

test('the Widget has a place in every bar, on every display', () => {
  const s = (o) => ({ size: 'small', style: 'widget', widgetAt: 'left', widgetX: 0, display: '', ...o });
  for (const [os, w, h, work, facts] of [['win', 1920, 1080, { y: 0, h: 1032 }, {}], ['win', 1280, 720, { y: 0, h: 672 }, { widgets: true }], ['win', 1920, 1080, { y: 0, h: 1080 }, { left: true }], ['mac', 1512, 982, { y: 33, h: 870 }, { dock: 860 }], ['mac', 1280, 800, { y: 25, h: 700 }, { dock: 1240 }], ['mac', 1512, 982, { y: 33, h: 949 }, { dock: 0 }], ['linux', 1920, 1080, { y: 32, h: 1048 }, {}], ['linux', 1920, 1080, { y: 0, h: 1036 }, {}]]) {
    const d = { id: 1, primary: true, x: 100, y: 50, width: w, height: h, work: { x: 100, y: 50 + work.y, width: w, height: work.h } };
    for (const o of [{}, { widgetAt: 'right' }, ...[0, 20, 50, 80, 100].map((widgetX) => ({ widgetAt: 'manual', widgetX }))]) for (const size of Object.keys(G.SIZES)) {
      const x = s({ ...o, size, facts }); x.bar = G.bar(d, x, os); const p = G.spot(d, x, null, os), c = G.cut(x, { w: 100, h: 40 }, null, p);
      assert.ok(p.x >= d.x && p.x + p.width <= d.x + w && p.y >= d.y && p.y + p.height <= d.y + h && x.bar.side >= 0 && x.bar.side < p.width, JSON.stringify([os, w, o, size, p, x.bar]));
      assert.ok(c.width === 100 * G.scale(x) || c.width === Math.ceil(100 * G.scale(x)));
      assert.strictEqual(x.bar.edge, os === 'linux' && work.y ? 'top' : 'bottom');
    }
  }
  assert.strictEqual(G.styleOf(s(), null), 'widget');
});

test('what the Widget is made of: the Dock, a colour, and the person’s own choices', () => {
  const Bar = require('../lib/bar.js'), Widget = require('../lib/widget.js');
  const dock = (n, more = '') => `{\n "persistent-apps" = (\n${'{ "tile-type" = "file-tile"; }\n'.repeat(n)});\n tilesize = 48;\n${more}}`;
  assert.ok(Bar.dockOf(dock(12)).dock > Bar.dockOf(dock(6)).dock && Bar.dockOf(dock(12)).dock > 14 * 48);
  assert.deepStrictEqual([Bar.dockOf(dock(5, ' orientation = left;\n')), Bar.dockOf('')], [{ dock: 0 }, null]);
  assert.strictEqual(Bar.most(Buffer.from([34, 33, 32, 255, 34, 33, 32, 255, 0, 0, 255, 255])), '#202122', 'the colour there is most of');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-widget-')), file = path.join(dir, 'widget.json');
  try {
    const w = new Widget.Options(file);
    assert.deepStrictEqual([w.set('wShow', 'device'), w.set('wShow', 'nonsense'), w.set('wFont', 99), w.set('gone', 1), w.set('wSong', 'yes')], [true, false, true, false, false]);
    assert.deepStrictEqual([new Widget.Options(file).now.wShow, new Widget.Options(file).now.wFont, new Widget.Options(file).now.wSong], ['device', 16, true], 'kept');
    fs.writeFileSync(file, '{"wShow":5,"wTitle":"Hi"}'); assert.deepStrictEqual([new Widget.Options(file).now.wShow, new Widget.Options(file).now.wTitle], ['date', 'Hi']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const l = Widget.load(); assert.ok(l.memory > 0 && l.memory <= 100);
  const { Layout } = require('../lib/layout.js'), { pages } = require('../lib/pages.js'), base = { ...Object.fromEntries(manifest.settings.map((x) => [x.key, x.default])), ...new Widget.Options('').now };
  const view = (o, style, kind = 'windows') => pages({ s: { ...base, ...o }, os: 'win', kind, picks: true, devices: [], style, displays: [], opening: 'click', whyKeys: {}, keys: {}, KEYS: {}, layout: new Layout('', ['music', 'devices', 'today', 'clips', 'note', 'power']), titleOf: (x) => x, PAGES: {}, catalog: () => [], calendar: {}, key: '' });
  const keys = (l2, id) => l2.find((p) => p.id === id).cards.flatMap((c) => c.rows.map((r) => r.key || r.label));
  assert.deepStrictEqual([view({}, 'widget')[0].id, keys(view({ style: 'widget' }, 'widget', 'mac'), 'type')], ['type', ['style', 'widget', 'tone', 'glassTint', 'glass', 'wPlate', 'wRound']]);
  assert.ok(!view({ style: 'widget' }, 'widget').some((p) => p.id === 'shape') && view({}, 'island').some((p) => p.id === 'shape'), 'no sizes of a shape the Widget has not');
  assert.ok(keys(view({ wPanel: 'solid' }, 'widget'), 'type').includes('wBack') && !keys(view({}, 'widget'), 'type').includes('wBack'), 'Solid has a colour');
  assert.ok(keys(view({ theme: 'dynamic' }, 'island'), 'type').includes('level') && !keys(view({ theme: 'glass' }, 'island'), 'type').includes('level'), 'how far the black reaches');
  assert.ok(keys(view({ theme: 'glass', shut: 'black' }, 'island'), 'type').includes('shut') && keys(view({ theme: 'dynamic', shut: 'colour' }, 'island'), 'type').includes('shutColour') && !keys(view({ theme: 'black' }, 'island'), 'type').includes('shut'), 'how it looks closed');
  assert.ok(!keys(view({ style: 'widget' }, 'widget'), 'media').includes('titles') && keys(view({ theme: 'glass' }, 'island'), 'type').includes('tone'));
  assert.ok(keys(view({ wShow: 'lines', wLine1: 'text1', wLine2: 'deviceName' }, 'widget'), 'widget').join().includes('wLine1,wLine2,wDevice,wTitle,wText'), 'what its lines need');
  for (const p of [...view({ theme: 'acrylic', wShow: 'lines' }, 'widget'), ...view({}, 'island')]) for (const c of p.cards) for (const r of c.rows) if (r.kind === 'pick') for (const x of r.options) assert.ok(/^data:image\/svg/.test(x.image) && !Buffer.from(x.image.split(',')[1], 'base64').toString().includes('undefined'), `${r.key} ${x.value}: a picture`);
  assert.ok(keys(view({ theme: 'custom' }, 'notch'), 'type').includes('back') && !view({}, 'notch').some((p) => p.id === 'widget'), 'colours for the notch, no page for the Widget');
  assert.ok(keys(view({ place: 'manual' }, 'island'), 'position').includes('lock') && keys(view({ widgetAt: 'manual' }, 'widget'), 'position').includes('lock'), 'a place of one’s own can be locked');
});

test('What is behind it is TwinDesk’s: what it is told, and what of it reaches a window that opens again', () => {
  const { Back, real, cards } = require('../lib/back.js'), { Capsules } = require('../lib/capsules.js'), told = [], w = () => ({ material: (k, r) => told.push([k, r]), taskbar: (on) => told.push(on) }), ctx = { window: { materials: () => ['mica'], pill: (fn) => { if (!fn) return true; ctx.say = fn; return () => { ctx.say = null; }; } } };
  const b4 = new Back(ctx); assert.ok(real(ctx) && !real({ window: { materials: () => [] } }));
  b4.use('mica'); b4.onBar('main'); assert.deepStrictEqual(told, [], 'no window yet'); b4.own(w()); assert.deepStrictEqual(told.splice(0), [true, ['mica', null]]);
  b4.put({ x: 1, y: 2, w: 30, h: 4 }); b4.onBar(''); b4.use(''); b4.put(null); assert.deepStrictEqual(told.splice(0), [['mica', { x: 1, y: 2, width: 30, height: 4 }], false, ['', { x: 1, y: 2, width: 30, height: 4 }]]);
  b4.drop(); b4.onBar('2'); assert.deepStrictEqual(told, [], 'gone');
  const K = 'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000';
  assert.deepStrictEqual(cards(`${K}\r\n    MatchingDeviceId    REG_SZ    PCI\\VEN_8086&DEV_5916\r\n\r\nEnd of search: 1 match(es) found.\r\n${K}\r\n    DriverVersion    REG_SZ    27.20.100.8681\r\n`), [{ vendorId: 0x8086, driverVersion: '27.20.100.8681' }]);
  let n = 0; const c4 = new Capsules(() => { n++; }, ctx); assert.ok(c4.on); ctx.say(false); assert.ok(!c4.on && n === 1); c4.stop(); assert.strictEqual(ctx.say, null);
});

test('the pages: their order, names and parts, and a page of one’s own, kept and checked', () => {
  const { Layout } = require('../lib/layout.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-notchie-lay-')), file = path.join(dir, 'layout.json'), OWN = ['music', 'devices', 'today', 'note'];
  try {
    const l = new Layout(file, OWN);
    assert.deepStrictEqual([l.pages.length, new Layout(file, OWN, true).pages.map((p) => [p.name, p.items.length]), new Layout(file, OWN, true).order.at(-1)], [0, [['Widgets', 6]], 'p-widgets'], 'the widgets are there from the start');
    assert.deepStrictEqual([l.sort(['today', 'music']), l.act({ a: 'move', id: 'today', by: -1 }), l.order], [['music', 'today'], true, ['music', 'today', 'devices', 'note']]);
    { // dragged; an icon of one's own; and the widgets of 2.2.0 go along, unless somebody changed them
      const f2 = path.join(dir, 'drag.json'), d = new Layout(f2, OWN, true), its = () => d.find('p-widgets').items, first = its()[0].id;
      assert.deepStrictEqual([d.act({ a: 'place', id: 'note', before: 'music' }), d.act({ a: 'place', id: 'music', before: '' }), d.act({ a: 'place', id: 'note', before: 'nobody' }), d.act({ a: 'place', id: 'note', before: 'note' }), d.order], [true, true, false, false, ['note', 'devices', 'today', 'p-widgets', 'music']]);
      assert.ok(d.act({ a: 'itemplace', id: 'p-widgets', item: first, before: its()[2].id }) && its()[1].id === first && d.act({ a: 'partplace', id: 'music', part: 'loud', before: 'time' }) && !d.act({ a: 'partplace', id: 'note', part: 'names', before: '' }));
      assert.ok(d.act({ a: 'icon', id: 'note', value: 'star' }) && !d.act({ a: 'icon', id: 'note', value: '<b>' }) && !d.act({ a: 'icon', id: 'nobody', value: 'star' }));
      const r = new Layout(f2, OWN, true); assert.deepStrictEqual([r.order[0], r.part('music').order[0], r.look().icons], ['note', 'loud', { note: 'star' }]); assert.ok(r.act({ a: 'icon', id: 'note', value: '' }) && !Object.keys(r.icons).length);
      const old = (n) => ['clock', 'cpu', 'memory', 'volume', 'brightness', 'media', 'mixer'].slice(0, n).map((what) => ({ k: 'widget', what })), read = (n) => { fs.writeFileSync(f2, JSON.stringify({ pages: [{ id: 'p-widgets', name: 'Widgets', items: old(n) }] })); return new Layout(f2, OWN, true).find('p-widgets').items.map((x) => x.what); };
      assert.deepStrictEqual([read(7).some((x) => ['clock', 'media'].includes(x)), read(6).includes('clock')], [false, true]);
    }
    assert.deepStrictEqual([l.act({ a: 'move', id: 'music', by: -1 }), l.act({ a: 'move', id: 'nobody', by: 1 }), l.act({ a: 'constructor' })], [false, false, false]);
    assert.ok(l.act({ a: 'name', id: 'music', value: ' Songs\n ' }) && l.act({ a: 'part', id: 'music', part: 'loud', value: false }) && l.act({ a: 'partmove', id: 'music', part: 'keys', by: -1 }));
    assert.ok(l.act({ a: 'part', id: 'today', part: 'events', value: false }) && !l.part('today').off.length, 'the events stay');
    for (const p of ['list', 'sound', 'bluetooth']) l.act({ a: 'part', id: 'devices', part: p, value: false });
    assert.strictEqual(l.part('devices').off.length, 2, 'one of its parts stays');
    assert.ok(l.act({ a: 'add' }));
    const id = l.made;
    assert.ok(l.act({ a: 'put', id, value: { k: 'action', action: 'volume.set', args: { level: 30, evil: { a: 1 } }, label: 'Quiet', icon: '<b>' } }) && !l.act({ a: 'put', id, value: { k: 'widget', what: 'nope' } }));
    const x = l.find(id).items.at(-1);
    assert.deepStrictEqual([x.args, x.icon, x.w], [{ level: 30 }, '', 1]);
    assert.ok(l.act({ a: 'item', id, item: x.id, value: { args: { level: 40 }, w: 9 } }) && l.act({ a: 'itemmove', id, item: x.id, by: -1 }));
    const again = new Layout(file, OWN), y = again.find(id).items.at(-2);
    assert.deepStrictEqual([again.order, again.names, again.part('music'), y.args, y.w], [['music', 'today', 'devices', 'note', id], { music: 'Songs' }, { order: ['time', 'keys', 'lyrics', 'loud'], off: ['loud'] }, { level: 40 }, 4]);
    assert.deepStrictEqual(new Layout(file, [...OWN, 'ask']).order.includes('ask'), true, 'a page that is new finds its place');
    assert.ok(again.act({ a: 'remove', id }) && !new Layout(file, OWN, true).pages.length, 'deleted, it stays away');
    fs.writeFileSync(file, '{"order":5,"pages":[{"id":"../x"},null],"parts":{"music":{"off":"x"},"__proto__":{}},"names":{"music":7}}');
    assert.deepStrictEqual([new Layout(file, OWN).order, new Layout(file, OWN).pages], [OWN, []]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Bluetooth: seen to be there, off and on again when Windows did nothing, and it says when it can’t', async () => {
  const { join } = require('../lib/blue.js'), wait = async () => {}, make = (rule) => { const w = { on: false, did: [] }; return { w, get: async () => ({ devices: [{ id: 'b', connected: w.on }] }), connect: async (_id, on) => { w.did.push(on); rule(w, on); } }; };
  const good = make((w, on) => { w.on = on; }), stuck = make((w, on) => { if (on && w.did.length > 2) w.on = true; }), far = make((_w, on) => { if (on) throw new Error('Is it nearby?'); });
  assert.deepStrictEqual([await join(good, 'b', true, wait), good.w.did, await join(stuck, 'b', true, wait), stuck.w.did], ['', [true], '', [true, false, true]]);
  assert.strictEqual(await join(far, 'b', true, wait), 'Is it nearby?');
});

test('notes: its own, and those of Shared notepad, where only what was changed goes out', () => {
  const { Notes, NAME } = require('../lib/notes.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-notchie-notes-')), file = path.join(dir, 'notes.json');
  try {
    const n = new Notes(file, { want: () => true, changed() {} });
    fs.writeFileSync(file, '["one","two"]');
    assert.deepStrictEqual(n.list().map((x) => x.text), ['one', 'two']);
    n.keep([{ id: 'o1', text: 'two!' }]); assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), ['two!']);
    const did = [], docs = [{ id: 'a', title: 'A', text: 'aa' }, { id: 'b', title: 'B', text: 'bb' }];
    globalThis[NAME] = { v: 1, list: () => docs, create: (t, x) => { did.push(['new', t, x]); return 'c'; }, change: (id, x) => did.push(['change', id, x]), remove: (id) => did.push(['remove', id]), on: () => () => {} };
    assert.deepStrictEqual(n.list().map((x) => x.id), ['a', 'b']);
    docs.push({ id: 'z', title: 'Z', text: 'from another computer' });
    assert.deepStrictEqual(n.keep([{ id: 'a', text: 'aa!' }, { id: 'n1', text: 'New\nmore' }]), { n1: 'c' });
    assert.deepStrictEqual(did, [['change', 'a', 'aa!'], ['new', 'New', 'New\nmore'], ['remove', 'b']], 'the one that came meanwhile stays');
  } finally { delete globalThis[NAME]; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('notes: with the real Shared notepad, a change is told once, here and from another computer', () => {
  const { Notes, NAME } = require('../lib/notes.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-notchie-both-')), no = () => {}, stops = [], on = {};
  const ctx = { dataDir: () => dir, log: no, after: () => no, every: () => no, onStop: (f) => stops.push(f), refresh: no, state: no, handle: no, system: { id: () => 'a', name: () => 'A', os: 'win' }, peer: { devices: () => [], on: (op, f) => { on[op] = f; }, onChange: no, allowed: () => true, send: no } };
  try {
    require('../../shared-notepad/main.js').activate(ctx);
    let told = 0;
    const n = new Notes(path.join(dir, 'own.json'), { want: () => true, changed() { if (++told > 50) process.exit(1); n.hear(); n.list(); } }); // as Notchie does with the Note page open
    n.hear(); n.list();
    const { n1 } = n.keep([{ id: 'n1', text: 'Buy f' }]);
    assert.strictEqual(told, 0, 'its own change is no news');
    n.keep([{ id: n1, text: 'Buy film' }]);
    assert.deepStrictEqual(n.list().map((x) => [x.id, x.title, x.text]), [[n1, 'Buy film', 'Buy film']], 'named by its first line, all of it');
    on.put({ id: 'far1', title: 'Far', text: 'from there', createdAt: 1, updatedAt: Date.now(), by: 'b', byName: 'B' });
    assert.strictEqual(told, 1);
    // One that is too long: the others are kept, and their ids are told.
    assert.throws(() => n.keep([{ id: n1, text: '\u0d85'.repeat(150000) }, { id: 'n2', text: 'Short' }, { id: 'far1', text: 'from there' }]), (e) => /too long/.test(e.message) && !!e.made.n2);
    assert.deepStrictEqual(n.list().map((x) => x.text).sort(), ['Buy film', 'Short', 'from there'], 'nothing lost');
    for (const f of stops) f();
    assert.strictEqual(n.stop, null, 'and off with it');
  } finally { delete globalThis[NAME]; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Sway: never asked for less than it gives, and the pill stays in the middle of what it gives', () => {
  const { sized } = require('../lib/geo.js'), screen = { x: 0, y: 0, width: 1920, height: 1080 };
  const r = { x: 930, y: 0, width: 60, height: 32 }, g = sized(r, 'top', 75, 50, screen);
  assert.deepStrictEqual([g.width, g.height, g.y], [75, 50, 0]);
  assert.ok(Math.abs(g.x + g.width / 2 - 960) <= 1, 'in the middle');
});

test('Liquid glass: the lens is loaded before it is used, and there is a way without it', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '../ui', f), 'utf8'), html = read('notch.html');
  assert.ok(html.indexOf('src="lens.js"') > 0 && html.indexOf('src="lens.js"') < html.indexOf('src="notch.js"'));
  assert.match(read('notch.js'), /if \(!lens\.has\) for/);
  assert.match(read('notch.js'), /toggle\('shot', glass && !!shotAt\)/, 'a changed setting does not lose the picture');
});

test('Liquid glass on a Mac is Apple\'s own: told where it goes only once it is there, given up after three failures', () => {
  const { AppleGlass, SCRIPT } = require('../lib/apple-glass.js'), { EventEmitter } = require('events');
  assert.doesNotThrow(() => new Function('ObjC', '$', SCRIPT)); // it can be read
  assert.ok(!new AppleGlass({ platform: 'darwin', release: '24.6.0' }).can && !new AppleGlass({ platform: 'linux', release: '25.0.0' }).can, 'macOS 26 and later');
  const made = [], said = [], g = new AppleGlass({ platform: 'darwin', release: '25.1.0', changed: (v) => said.push(v), spawn: () => { const c = new EventEmitter(); Object.assign(c, { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: Object.assign(new EventEmitter(), { got: [], write(t) { this.got.push(t); }, end() {} }), kill() { c.killed = true; } }); made.push(c); return c; } });
  g.start(); g.start(); g.put({ w: 1 }); assert.strictEqual(made.length, 1); assert.deepStrictEqual(made[0].stdin.got, []);
  made[0].stdout.emit('data', 'ready\n'); g.put({ w: 1 }); g.put({ w: 1 }); g.put(null);
  assert.deepStrictEqual([said, made[0].stdin.got], [[true], ['{"w":1}\n', '{}\n']]);
  g.stop(); assert.ok(made[0].killed); made[0].emit('exit'); assert.strictEqual(g.fails, 0, 'stopped by us');
  for (let i = 0; i < 3; i++) { g.start(); made[made.length - 1].emit('exit'); }
  g.start(); assert.deepStrictEqual([made.length, g.can], [4, false]);
});

test('The wallpaper on Linux, for glass where the screen may not be looked at', async () => {
  const Bar = require('../lib/bar.js'), home = fs.mkdtempSync(path.join(require('os').tmpdir(), 'paper-')), was = { ...process.env }, f = path.join(home, 'my wall, 1.png');
  fs.writeFileSync(f, 'x'); fs.mkdirSync(path.join(home, 'hypr'));
  try {
    process.env.XDG_CONFIG_HOME = home; process.env.PATH = home; // no program is there
    process.env.XDG_CURRENT_DESKTOP = 'KDE'; fs.writeFileSync(path.join(home, 'plasma-org.kde.plasma.desktop-appletsrc'), `[Wallpaper]\nImage=file://${encodeURI(f)}\n`);
    assert.strictEqual(await Bar.paper(home), f);
    process.env.XDG_CURRENT_DESKTOP = 'Hyprland'; fs.writeFileSync(path.join(home, 'hypr/hyprpaper.conf'), 'preload = ~/my wall, 1.png\nwallpaper = , ~/my wall, 1.png\n');
    assert.strictEqual(await Bar.paper(home), f);
    fs.rmSync(f); assert.strictEqual(await Bar.paper(home), '');
  } finally { for (const k of ['XDG_CONFIG_HOME', 'PATH', 'XDG_CURRENT_DESKTOP']) { if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; } fs.rmSync(home, { recursive: true, force: true }); }
});

test('The glass without the graphics card: the picture bends at the rim, the tint and the black are as asked', () => {
  const paintLens = new Function(`${fs.readFileSync(path.join(__dirname, '../ui/lens.js'), 'utf8')};return paintLens`)(), W = 200, H = 120;
  const pic = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }; for (let i = 0; i < W * H; i++) pic.data.fill(i % W, i * 4, i * 4 + 3); // greyer to the right
  const draw = (n, flat = [0, 0, 0, 0]) => { const px = new Uint8ClampedArray(W * H * 4); paintLens(px, W, H, 1, { w: W, h: H, r: 20 }, { x: 0, y: 0, w: W, h: H }, flat, 0, n, 0, pic, pic); return (x, y) => px[(y * W + x) * 4]; };
  const clear = draw([0, 0, 0, 0, 0, 0, -1, -0.5]), red = draw([1, 0, 0, 1, 0, 0, -1, -0.5]), melt = draw([0, 0, 0, 0, 0, 0, 0.5, 1]);
  assert.ok(Math.abs(clear(100, 60) - 100) <= 1, 'the middle is as it is'); assert.ok(clear(3, 60) > 30 && clear(196, 60) < 170, 'the rim shows what is further in');
  assert.strictEqual(red(100, 60), 255); assert.deepStrictEqual([melt(100, 20), Math.abs(melt(100, 119) - clear(100, 119)) < 3], [0, true]);
});

test('Windows fullscreen watcher tracks transitions and window/display coordinates without leaking processes', () => {
  const { FullWatch, SCRIPT } = require('../lib/full.js'), { EventEmitter } = require('events');
  assert.match(SCRIPT(1234), /IsFullscreen/);
  const procs = [], seen = [];
  const fw = new FullWatch({
    spawn: () => {
      const c = new EventEmitter();
      c.killed = false;
      c.stdout = new EventEmitter();
      c.stderr = new EventEmitter();
      c.stdin = { writable: true, sent: [], write(v) { this.sent.push(v); }, end() { this.writable = false; } };
      c.kill = () => { c.killed = true; };
      procs.push(c);
      return c;
    },
  });
  fw.setDisplay({ x: 100, y: 0, width: 500, height: 300 });
  const unwatch = fw.watch((on) => seen.push(on));
  assert.strictEqual(procs.length, 1);
  assert.deepStrictEqual(procs[0].stdin.sent, ['pt:350,150\n']);
  procs[0].stdout.emit('data', '0\n0\n1\n1\n0\n');
  assert.deepStrictEqual(seen, [false, true, false]);
  fw.setWindow({ isDestroyed: () => false, getNativeWindowHandle: () => Buffer.from([0x39, 0x30, 0, 0]) });
  assert.ok(procs[0].stdin.sent.includes('12345\n'));
  unwatch();
  assert.strictEqual(procs[0].killed, true);
});
