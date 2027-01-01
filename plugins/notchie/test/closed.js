// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The closed shape is drawn by the page (ui/notch.js) or, in TwinDesk 4, without one (lib/closed.js, lib/island.js): both must have the
// same sizes and places. The real page in Chromium, and what the other one says, for many looks. Needs Playwright.
//   node test/closed.js    SHOTS=<folder>: pictures of both
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../lib/closed.js');
const { APPS } = require('../lib/signs.js');

let chromium;
try { ({ chromium } = require('playwright')); } catch (_) { console.log('closed: needs Playwright'); return; }

const LOOK = { style: 'island', narrow: true, place: 'top', custom: false, moves: false, k: 1, aside: false, mid: 0, flat: { left: false, right: false, top: true, bottom: false }, back: '', bar: null, match: '', glass: 40, level: 20, shut: 'black', shutColour: '#000000', veil: 45, glassTint: '#24283a', tone: 'auto', real: '', sysLight: false, light: false, locked: false, paint: { colour: '#202020', clear: 0, desktop: '' },
  q: 1, notch: null, under: 0, theme: 'black', accent: '#7cc4ff', motion: 'none', open: 'click', wait: 450, edge: 300, waves: true, devicesMedia: true, wheel: true, face: 'notchie', looks: true, blink: false, sleep: false, acts: false, shift: false, dance: 'off', frames: 'smooth', saver: true, away: false, right: 'bars', lyrics: false, titles: false, stay: 4, private: false, windows: false, mac: false, sized: false,
  tabs: ['music'], minutes: { focus: 25, rest: 5 }, tuck: true, desks: false, clock: 'off', ring: 'battery', hours: '24', week: 'auto', topClock: true, tabColors: true, wider: 100, taller: 100, peek: 'hover', last: '', calm: false, tucked: false, wear: [], live: false, high: 0, beside: true, restLyrics: true, lineWide: 300, glow: false, popReply: true, pending: true, notchLine: true, cardNews: false, cardLive: false, cardShelf: false, hello: false,
  layout: { pages: [], names: {}, icons: {}, parts: {} } };
const ART = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SONG = { title: 'Morning light', artist: 'The Larks', app: 'Music', from: '', device: '', playing: true, art: ART, duration: 200, position: 10, ago: 0, can: {} };
const [W, H] = [588, 436];

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: W, height: H } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.sent = []; window.TwinDesk = { send: (m) => window.sent.push(m), onMessage: (f) => { window.hear = f; }, call: async () => '' }; });
  await page.goto(`file://${path.join(__dirname, '../ui/notch.html')}`);
  const say = (...l) => page.evaluate((all) => { for (const m of all) window.hear(m); }, l);
  let n = 0;
  const check = async (look, now, what) => {
    const L = { ...LOOK, ...look };
    await say({ t: 'focus', focus: now.focus || null }, { t: 'going', going: now.going || [] }, { t: 'look', look: L }, { t: 'music', music: now.music || null, places: [], on: '', level: null });
    // eslint-disable-next-line no-undef
    const page2 = await page.evaluate(({ pend, turn: t, words: w2 }) => { words = w2 || null; unseen.clear(); if (pend) unseen.set('a', { id: 'a', app: 'Mail', title: 'x' }); turn = t; stale = false; const of = (m) => { const s = size(m); return { size: s, spots: spots(m, s[0], s[1]), reach: reach(m) }; }; return { rest: of('rest'), bar: of('bar'), away: of('away'), gap: gap(), besides: besides(), top: L.aside ? asideTop(size('rest')[1]) : 0 }; }, { pend: !!now.pend, turn: !!now.turn, words: now.words || null });
    const x = { sings: !!now.words, L, music: now.music || null, stale: false, focus: now.focus || null, going: now.going || [], pend: !!now.pend, titled: false, turn: !!now.turn, w: W / L.k, h: H / L.k };
    for (const m of ['rest', 'bar', 'away']) {
      const s = C.size(x, m), mine = { size: s, spots: C.spots(x, m, s[0], s[1]), reach: C.reach(x, m) }, round = (o) => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)));
      const drop = (o) => { for (const p of o.spots) if (!p[3]) p.length = 0; return o; }; // where it isn't seen is no matter
      assert.deepStrictEqual(drop(round(mine)), drop(round(page2[m])), `${what}, ${m}: ${JSON.stringify(look)} ${Object.keys(now)}`);
    }
    assert.deepStrictEqual([C.gap(L), C.besides(L), L.aside ? C.asideTop(x, C.size(x, 'rest')[1]) : 0], [page2.gap, page2.besides, page2.top], what);
    n++;
  };
  const places = [{}, { place: 'top-left', flat: { left: true, right: false, top: true, bottom: false } }, { place: 'bottom-right', flat: { left: false, right: false, top: false, bottom: true }, back: '' }, { place: 'left', aside: true, narrow: false, mid: 200, flat: { left: true } }, { place: 'top-right', flat: { left: false, right: true }, back: 'right' }];
  const nows = [{}, { music: SONG }, { music: SONG, turn: true }, { music: { ...SONG, playing: false } }, { music: { ...SONG, art: '' } }, { focus: { kind: 'focus', left: 600000, whole: 1500000, running: false } }, { going: [{ id: 'g', out: true, name: 'a', to: 'b', files: 1, part: 0.4, speed: 1, left: 1, stop: true }] }, { pend: true }, { pend: true, music: SONG }];
  for (const style of ['island', 'notch', 'spot']) for (const place of places) for (const narrow of [true, false]) for (const clock of ['off', 'round', 'time', 'date']) for (const now of nows) await check({ style, narrow: narrow && !place.aside, clock, ...(place.aside ? { ...place } : { ...place, narrow }) }, now, 'looks');
  for (const face of ['none', 'cat']) for (const right of ['bars', 'pause', 'dots']) for (const now of nows) await check({ face, right }, now, 'sides');
  for (const more of [{ q: 0.66, k: 0.68 }, { wider: 180, taller: 140 }, { wider: 40, taller: 50 }]) for (const now of nows) await check(more, now, 'sizes');
  const sung = { song: 'Morning light/The Larks', lines: [{ at: 1, text: 'One' }, { at: 15, text: 'Two' }] };
  for (const more of [{}, { style: 'notch' }, { style: 'spot' }, { private: true }, { taller: 140 }, { q: 0.8, k: 0.8 }, { place: 'left', aside: true, narrow: false, mid: 200, flat: { left: true } }]) for (const now of [{ music: SONG, words: sung }, { music: SONG, words: sung, pend: true }, { music: { ...SONG, playing: false }, words: sung }]) await check({ lyrics: true, ...more }, now, 'lyrics');
  await page.evaluate(() => { words = null; });
  // The small card: which pages it has, its size and where the cover and the face are, and every word on it.
  const N = (id, app, title) => ({ kind: 'notify', id, app, title, text: 'Shall I wait for you at the station?' }), { Island } = require('../lib/island.js'), Card = require('../lib/card.js');
  const going = [{ id: 'g', out: false, name: 'a.zip', to: 'Pixel', files: 1, part: 0.4, speed: 1, left: 25, stop: true }], phone = [{ id: 'p', phone: true, name: 'Pixel 9', battery: 62, charging: true, connected: true }], soon = [{ title: 'Stand-up', at: Date.now() + 25.2 * 60000, end: Date.now() + 55 * 60000 }, { title: 'b', at: 0 }];
  const cards = [{}, { glance: soon }, { glance: [{ title: 'Milk', at: 0, task: true }] }, { pops: [N('a', 'WhatsApp', 'Ada')] }, { pops: [N('a', 'Mail', 'Ada'), N('b', 'Calendar', 'Dinner')], music: SONG }, { music: SONG }, { music: { ...SONG, art: '', playing: false } }, { focus: { kind: 'focus', left: 600000, whole: 1500000, running: false } }, { focus: { kind: 'watch', left: 65000, whole: 0, running: false } }, { going }, { going, devices: phone, offer: { title: 'Read', app: 'Chrome' } }];
  let c2 = 0;
  for (const look of [{}, { hours: '12' }, { face: 'none' }, { private: true }, { cardLive: false, cardNews: false }]) for (const now of cards) {
    const L = { ...LOOK, cardNews: true, cardLive: true, ...look }, msgs = [{ t: 'rezume', offer: now.offer || null }, { t: 'devices', devices: now.devices || [], came: ['p'] }, { t: 'glance', list: now.glance || [] }, { t: 'shelf', count: 0, items: [] }, { t: 'focus', focus: now.focus || null }, { t: 'going', going: now.going || [] }, { t: 'look', look: L }, { t: 'music', music: now.music || null, places: [], on: '', level: null }];
    await say(...msgs);
    const i = new Island({ size: () => ({ w: W, h: H }), cursor: () => null, ...Object.fromEntries(['shape', 'away', 'told', 'fetch', 'give', 'unplay', 'move', 'play', 'glance', 'look'].map((k) => [k, () => {}])) });
    for (const m of msgs) i.hear(m);
    for (const p of now.pops || []) i.hear({ t: 'pop', pop: p });
    i.open({ draw() {}, image() {} }, { w: W, h: H }); i.inside = true; i.card();
    const count = await page.evaluate((pops) => { unseen.clear(); for (const p of pops) unseen.set(p.id, p); newsLeft(); mode = 'rest'; inside = true; go('peek'); return gpages().length; }, now.pops || []);
    for (let k = 0; k < count; k++) {
      const theirs = await page.evaluate((k2) => { gp = gpages()[k2]; go('peek'); drawGlance(); const s = cardSize(), on = document.getElementById(`gp-${gp}`), words = []; const walk = (n) => { if (n.nodeType === 3) { if (n.data.trim()) words.push(n.data); } else if (n.id !== 'g-hello') n.childNodes.forEach(walk); }; walk(on); return { gp, pages: gpages(), size: s, spots: spots('peek', s[0], s[1]), words }; }, k);
      i.gp = theirs.gp; i.go('peek');
      const s = i.size('peek'), words = Card.page(i, i.gp, s[0], s[1], { icon: () => ({}), picture: () => ({}), at: 0, hover: '', bg: '' }).items.flatMap((x) => (x.in && x.seen === undefined ? x.in : [x])).filter((x) => x.text).map((x) => x.text), drop = (o) => { if (!o.spots[0][3]) o.spots[0].length = 0; o.words.sort(); return JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e3) / 1e3 : v))); };
      assert.deepStrictEqual(drop({ gp: i.gp, pages: Card.pages(i), size: s, spots: i.spots('peek', s[0], s[1]), words }), drop(theirs), `a card: ${JSON.stringify(look)} ${Object.keys(now)}`);
      c2++;
    }
    i.close();
  }
  // The pop-ups: their size, where the cover and the face are, every word, and where the words and the buttons are.
  const Pops = require('../lib/pops.js'), LONG = 'The train leaves at 10:20 from the second platform. Shall I wait for you at the station, or do we meet inside where it is warm and there is coffee?';
  const pops = [{ kind: 'song' }, { kind: 'volume' }, { kind: 'hello' }, { kind: 'answer' }, { kind: 'kept', n: 3 }, { kind: 'going', id: 'g' }, { kind: 'arrived', title: 'a.zip', name: 'Pixel', id: 'z', can: ['open', 'show'] }, { kind: 'arrived', title: 'a.zip', out: true }, { kind: 'failed', title: 'a.zip' }, { kind: 'sent', n: 1, name: 'Pixel' }, { kind: 'note', title: 'A word' }, { kind: 'here', title: 'Pixel', phone: true, level: 62 }, { kind: 'blue', on: true, audio: true, title: 'Buds' }, { kind: 'gone', title: 'Pixel' }, { kind: 'charge', level: 40 }, { kind: 'unplugged', level: 90 }, { kind: 'low', level: 12 }, { kind: 'files', n: 1, one: true, title: 'b.pdf', name: 'Pixel' }, { kind: 'rezume', title: 'Read', app: 'Chrome' }, { kind: 'call', title: 'Ada', text: 'Mobile', id: 'c' }, { kind: 'break', minutes: 5 }, { kind: 'back' }, { kind: 'meeting', title: 'Stand-up', minutes: 5, join: 'https://x.y' }, { kind: 'meeting', title: 'Stand-up', minutes: 1 },
    { kind: 'notify', id: 'n', app: 'WhatsApp', title: 'Ada', text: 'Hi' }, { kind: 'notify', id: 'n', app: 'Mail', title: 'Ada', text: LONG }, { kind: 'notify', id: 'n', app: 'WhatsApp', title: 'Ada', text: LONG, reply: true }, { kind: 'notify', id: 'n', app: 'Mail', title: 'Ada', text: 'Hi', actions: [{ i: 0, label: 'Archive' }, { i: 1, label: 'Mark as read' }] }];
  const same = (a, b2) => Math.abs(a - b2) <= 1.1;
  let c3 = 0;
  for (const look of [{}, { face: 'none' }, { private: true }, { popReply: false }]) for (const p of pops) {
    const L = { ...LOOK, tabs: ['music', 'notifs'], stay: 60, ...look }, sound = { level: 0.6, muted: false, outputs: [] }, what = `a pop-up: ${JSON.stringify(look)} ${JSON.stringify(p)}`;
    await page.evaluate(() => { clearTimeout(popTimer); pop = null; waiting = []; unseen.clear(); mode = 'rest'; inside = false; });
    await say({ t: 'focus', focus: null }, { t: 'look', look: L }, { t: 'sound', sound }, { t: 'going', going }, { t: 'music', music: SONG, places: [], on: '', level: null }, { t: 'pop', pop: p });
    const theirs = await page.evaluate(() => { const s = size('pop'), box = (e) => { const r = e.getBoundingClientRect(), o = document.getElementById('pill').getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.width, r.height]; }; move.hold(false); move.set({ w: s[0], h: s[1] }, true); return { size: s, spots: spots('pop', s[0], s[1]), title: document.getElementById('pop-title').textContent, text: document.getElementById('pop-text').textContent }; });
    await page.waitForTimeout(40);
    Object.assign(theirs, await page.evaluate(() => { const o = document.getElementById('pill').getBoundingClientRect(), box = (e) => { const r = e.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.width, r.height]; }, seen = (e) => e.getClientRects().length; return { at: box(document.getElementById('pop-title')), buttons: [...document.querySelectorAll('#pop-buttons .btn, #pop-reply .btn')].filter(seen).map((e) => [e.textContent, ...box(e)]), reply: [...document.querySelectorAll('#pop-reply input')].filter(seen).map(box)[0] }; }));
    const i = new Island({ size: () => ({ w: W, h: H }), cursor: () => null, pixels: () => null, ...Object.fromEntries(['shape', 'away', 'told', 'fetch', 'give', 'unplay', 'move', 'play', 'glance', 'look', 'send'].map((k) => [k, () => {}])) });
    for (const m of [{ t: 'look', look: L }, { t: 'sound', sound }, { t: 'going', going }, { t: 'music', music: SONG }]) i.hear(m);
    let asked = 0;
    i.open({ draw() {}, image() {}, measure: (l) => { asked++; return page.evaluate((z) => z.map((t) => { const e = document.createElement('span'); e.style.cssText = `position:absolute;white-space:pre;font-size:${t.size}px;font-weight:${t.weight}`; e.textContent = t.text; document.body.append(e); const w = e.getBoundingClientRect().width; e.remove(); return w; }), l); } }, { w: W, h: H });
    i.hear({ t: 'pop', pop: p });
    assert.ok(i.pop, what);
    const of = { icon: () => ({}), picture: () => ({}), accent: '#7cc4ff', hover: '', meter: 1 };
    let s, got;
    for (let k = 0; k < 6; k++) { s = i.size('pop'); got = Pops.page(i, s[0], s[1], of); await new Promise((ok) => { setTimeout(ok, 1); }); while (i.asked) await new Promise((ok) => { setTimeout(ok, 4); }); }
    const words = got.items.filter((x) => x.text).sort((x, y) => (y.size === 13 && y.weight === 600) - (x.size === 13 && x.weight === 600)), a = i.spots('pop', s[0], s[1]), cut = (o) => { const [x, f] = JSON.parse(JSON.stringify(o)); if (!x[3]) x.length = 0; if (!f[3]) f.length = 0; return [x, f]; };
    assert.deepStrictEqual([s, cut(a)], [theirs.size, cut(theirs.spots)], what);
    assert.strictEqual(words[0].text, theirs.title, what);
    assert.ok(same(words[0].box[0], theirs.at[0]) && same(words[0].box[1], theirs.at[1]) && same(words[0].box[2], theirs.at[2]), `${what}\n${words[0].box}\n${theirs.at}`);
    if (i.pop.level !== true) assert.ok(`${theirs.text.replace(/\s+/g, ' ')}`.startsWith(words.slice(1, 3).filter((x) => x.size === 12 && x.weight === 400).map((x) => x.text).join(' ').slice(0, theirs.text.length)), `${what}\n${words.map((x) => x.text).join('|')}`);
    const mine = got.hits.filter((x) => x.go.b);
    assert.strictEqual(mine.length, theirs.buttons.length, what);
    for (const b2 of theirs.buttons) assert.ok(mine.some((x) => x.box.every((v, k) => same(v, b2[k + 1]))), `${what}\n${JSON.stringify(theirs.buttons)}\n${JSON.stringify(mine.map((x) => x.box))}`);
    if (theirs.reply) assert.ok(same(got.items.find((x) => x.round === 16).box[1], theirs.reply[1]) && same(got.items.find((x) => x.round === 16).box[2], theirs.reply[2]), what);
    i.close(); c3++;
  }
  // eslint-disable-next-line no-undef
  assert.strictEqual(await page.evaluate(() => APPS.map(String).join('\n')), APPS.map(String).join('\n'), 'the signs');
  // Fetched while it was put away, and taken over as it comes back: it is back. And the other way round.
  const other = await b.newPage({ viewport: { width: W, height: H } });
  await other.addInitScript(() => { window.TwinDesk = { send() {}, onMessage: (f) => { window.hear = f; }, call: async () => '' }; });
  for (const was of [true, false]) {
    await other.goto(`file://${path.join(__dirname, '../ui/notch.html')}`);
    // eslint-disable-next-line no-undef
    const homes = await other.evaluate(({ look, was: t }) => { window.hear({ t: 'look', look: { ...look, tucked: t } }); const one = [home(), mode]; window.hear({ t: 'take', how: '', inside: false, tucked: !t }); return [...one, home(), mode]; }, { look: LOOK, was });
    assert.deepStrictEqual(homes, was ? ['away', 'away', 'rest', 'rest'] : ['rest', 'rest', 'away', 'away'], `put away before: ${was}`);
  }
  assert.deepStrictEqual(errors, []);
  if (process.env.SHOTS) fs.mkdirSync(process.env.SHOTS, { recursive: true });
  await b.close();
  console.log(`closed: ${n} looks, ${c2} small cards and ${c3} pop-ups the same with the page and without`);
})().catch((e) => { console.error(e.message.slice(0, 1500)); process.exit(1); });
