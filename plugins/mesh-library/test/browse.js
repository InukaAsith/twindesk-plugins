// Media Library. GPL-3.0, see LICENSE.
// What the page browses and arranges with: letters, the first page, favourites, what was played last, and the queue's order.
// node plugins/mesh-library/test/browse.js
'use strict';

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { sound, id3, JPEG } = require('./mp3.js');
const { tmp, wait, until, put, computer, link } = require('./mesh.js');

(async () => {
  const A = path.join(tmp, 'A', 'Music');
  const song = (f, t, a, b, n, y, k) => put(path.join(A, f), id3(3, 1, { TIT2: t, TPE1: a, TALB: b, TRCK: String(n), TYER: String(y), APIC: JPEG }), sound(4, k));
  song('1.mp3', 'Ámbar', 'Zoé', 'Uno', 1, 2001, 1); song('2.mp3', 'Beso', 'Zoé', 'Uno', 2, 2001, 2);
  song('3.mp3', '7 días', 'árbol', 'Dos', 1, 1999, 3); song('4.mp3', 'Barco', 'Árbol', 'Dos', 2, 1999, 4); song('5.mp3', 'Ñandú', '2 Minutos', 'Solo', 1, 2010, 5);
  const old = new Date('2020-03-05T12:00:00'), late = new Date('2024-07-05T12:00:00');
  for (const n of [1, 2]) fs.utimesSync(path.join(A, `${n}.mp3`), late, late);
  for (const n of [3, 4, 5]) fs.utimesSync(path.join(A, `${n}.mp3`), old, old);
  const a = computer('a').start(); await until('ready', () => a.sum());
  await a.lib('addFolder', A); await a.songs(5);

  // ---- letters: where each begins, in the order shown ----
  const L = async (o) => (await a.lib('letters', o)).map((x) => `${x.l}${x.i}`).join(' ');
  assert.strictEqual(await L({}), '#0 A1 Z3', 'by artist, as the list is; accents are the letter itself');
  assert.strictEqual(await L({ sort: 'title' }), '#0 A1 B2 N4');
  assert.strictEqual(await L({ sort: 'year', down: true }), '20100 20011 19993');
  assert.strictEqual(await L({ sort: 'added', down: true }), '2024-070 2020-032');
  assert.strictEqual(await L({ kind: 'album' }), 'D0 S1 U2'); assert.strictEqual(await L({ kind: 'artist' }), '#0 A1 Z2');
  assert.strictEqual(await L({ kind: 'album', sort: 'year' }), '20100 20011 19992');
  put(path.join(A, '6.mp3'), id3(3, 1, { TIT2: 'Đêm', TPE1: '土', TALB: '百' }), sound(4, 6)); put(path.join(A, '7.mp3'), id3(3, 1, { TIT2: 'Жук', TPE1: 'Яма', TALB: 'Два' }), sound(4, 7)); await a.lib('scanAll'); await a.songs(7);
  assert.strictEqual(await L({ sort: 'title' }), '#0 A1 B2 N4 …5 Ж6', 'an alphabet keeps its letters; the rest is together');
  fs.unlinkSync(path.join(A, '6.mp3')); fs.unlinkSync(path.join(A, '7.mp3')); await a.lib('scanAll'); await a.songs(5);
  for (const o of [{ q: 'zoe' }, { sort: 'length' }, { by: { album: 'x' } }, { kind: 'year' }, { kind: 'artist', q: 'nobody' }]) assert.strictEqual(await L(o), '', JSON.stringify(o));
  for (const bad of [null, 5, 'x', { by: 7, q: {} }, { sort: '__proto__' }]) assert.ok(Array.isArray(await a.lib('letters', bad)), 'odd questions are answered');
  // Every letter's place is where the list has it.
  const all = await a.list({ sort: 'title', n: 100 }); for (const x of await a.lib('letters', { sort: 'title' })) if (x.l !== '#') assert.strictEqual(all[x.i].t.normalize('NFD')[0].toUpperCase(), x.l);
  // The groups in another order.
  assert.deepStrictEqual((await a.lib('groups', { kind: 'artist', sort: 'most' })).rows.map((x) => x.n), [2, 2, 1]);

  // ---- the first page ----
  let h = await a.lib('home');
  assert.deepStrictEqual(h.fresh.map((x) => [x.name, x.who, x.n]), [['Uno', 'Zoé', 2], ['Dos', 'árbol', 2]].map((x, i) => (i ? [x[0], h.fresh[1].who, 2] : x)), 'the newest first, no album of one song');
  assert.ok(h.fresh[0].c); assert.deepStrictEqual([h.luck, h.watch], [[], []]);

  // ---- favourites: said at once, without going through every song again ----
  const id = Object.fromEntries((await a.list({})).map((x) => [x.t, x.i]));
  await wait(400); const t0 = Date.now(); await a.lib('fav', [id.Beso], true); await until('said', () => a.sum().lists.some((l) => l.id === 'favorites' && l.n === 1)); assert.ok(Date.now() - t0 < 300, `after ${Date.now() - t0} ms`); await a.lib('fav', [id.Barco, 'nonsense'], true); await a.lib('fav', [id.Beso], true);
  assert.deepStrictEqual(await a.titles({ by: { list: 'favorites' } }), ['Beso', 'Barco'], 'once each, the last one first');
  assert.deepStrictEqual((await a.list({ sort: 'title' })).filter((x) => x.fv).map((x) => x.t), ['Barco', 'Beso']);
  const b = computer('b').start(); await until('b ready', () => b.sum()); link('a', 'b'); await b.songs(5);
  await until('on the other one too', async () => (await b.list({})).filter((x) => x.fv).length === 2);
  await b.lib('fav', [id.Beso], false); await until('and off again', async () => (await a.titles({ by: { list: 'favorites' } })).join() === 'Barco');
  await a.lib('fav', 'x', true); await a.lib('fav', [], true); assert.strictEqual((await a.titles({ by: { list: 'favorites' } })).length, 1);

  // ---- the queue: put in a place, moved ----
  const P = (x) => a.call('ctl', { dev: 'a', ...x }), Q = async () => { const q = await a.call('queue', { dev: 'a', at: 0 }); return q.rows.map((x, i) => (i === q.i ? `[${x.t}]` : x.t)).join(' '); };
  const ids = ['Ámbar', 'Beso', 'Barco', 'Ñandú'].map((t) => id[t]);
  await P({ do: 'play', ids, at: 1, mix: false }); assert.strictEqual(await Q(), 'Ámbar [Beso] Barco Ñandú');
  await P({ do: 'shift', at: 3, id: ids[3], to: 2 }); assert.strictEqual(await Q(), 'Ámbar [Beso] Ñandú Barco');
  await P({ do: 'shift', at: 0, id: ids[0], to: 3 }); assert.strictEqual(await Q(), '[Beso] Ñandú Barco Ámbar', 'what plays goes on, wherever it is then');
  await P({ do: 'shift', at: 2, id: ids[2], to: 0 }); assert.strictEqual(await Q(), 'Barco [Beso] Ñandú Ámbar');
  await P({ do: 'shift', at: 1, id: ids[1], to: 3 }); assert.strictEqual(await Q(), 'Barco Ñandú Ámbar [Beso]');
  await P({ do: 'shift', at: 0, id: ids[1], to: 2 }); assert.strictEqual(await Q(), 'Barco Ñandú Ámbar [Beso]', 'another song is there now: nothing moves');
  for (const x of [{ at: 99, id: ids[0], to: 0 }, { at: 0 }, { at: -1, id: ids[0], to: 1 }, { at: 'a', id: 5, to: {} }]) await P({ do: 'shift', ...x });
  await P({ do: 'shift', at: 3, id: ids[1], to: 0 }); assert.strictEqual(await Q(), '[Beso] Barco Ñandú Ámbar');
  await P({ do: 'add', ids: [id['7 días']], at: 2 }); assert.strictEqual(await Q(), '[Beso] Barco 7 días Ñandú Ámbar', 'dropped between two');
  await P({ do: 'add', ids: [id['7 días']], at: 0 }); assert.strictEqual((await Q()).split(' ')[0], '[Beso]', 'never before what plays');
  await P({ do: 'shift', at: 4, id: ids[3], to: 999 }); assert.ok((await Q()).endsWith('Ñandú'));
  assert.strictEqual((await b.call('ctl', { dev: 'a', do: 'shift', at: 0, id: ids[1], to: 1 })).i, 1, 'from another computer too');

  // ---- what was played last ----
  const playing = () => a.wins.length && a.wins[a.wins.length - 1];
  await P({ do: 'play', ids, at: 0 });
  assert.ok(playing()); const rec = async () => (await a.call('recent')).map((x) => x.t);
  await until('kept once it has played', async () => (await rec())[0] === 'Ámbar');
  await P({ do: 'next' }); await until('the newest first', async () => (await rec())[0] === 'Beso'); assert.strictEqual(new Set(await rec()).size, (await rec()).length);
  assert.ok(a.state().recent >= 2);
  await a.stop(); await wait(50); const again = computer('a').start(); await until('again', () => again.sum()); await until('kept', async () => (await again.call('recent')).some((x) => x.t === 'Beso'));
  await again.stop(); await b.stop();
  console.log('browse: ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
