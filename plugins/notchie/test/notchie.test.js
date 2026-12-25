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

test('this computer’s notifications: what a toast says', () => {
  const { System, toast } = require('../lib/system.js');
  assert.deepStrictEqual([System.on('win'), System.on('mac')], [true, false]);
  const t = toast('<toast><visual><binding template="ToastGeneric"><text>Ada &amp; Bo</text><text>Lunch at &quot;one&quot;?</text></binding></visual></toast>');
  assert.ok(JSON.stringify(t).includes('Ada & Bo') && JSON.stringify(t).includes('Lunch at'), JSON.stringify(t));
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
