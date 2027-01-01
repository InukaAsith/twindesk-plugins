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
    const page2 = await page.evaluate(({ pend, turn: t }) => { unseen.clear(); if (pend) unseen.set('a', { id: 'a', app: 'Mail', title: 'x' }); turn = t; stale = false; const of = (m) => { const s = size(m); return { size: s, spots: spots(m, s[0], s[1]), reach: reach(m) }; }; return { rest: of('rest'), bar: of('bar'), away: of('away'), gap: gap(), besides: besides(), top: L.aside ? asideTop(size('rest')[1]) : 0 }; }, { pend: !!now.pend, turn: !!now.turn });
    const x = { L, music: now.music || null, stale: false, focus: now.focus || null, going: now.going || [], pend: !!now.pend, titled: false, turn: !!now.turn, w: W / L.k, h: H / L.k };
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
  console.log(`closed: ${n} looks the same with the page and without`);
})().catch((e) => { console.error(e.message.slice(0, 1500)); process.exit(1); });
