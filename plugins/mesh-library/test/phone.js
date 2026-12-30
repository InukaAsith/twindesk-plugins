// Media Library. GPL-3.0, see LICENSE.
// A phone connected to one of the computers: sees the whole library, controls every computer, and is never taken for one.
'use strict';

const assert = require('assert');
const path = require('path');
const { tmp, wait, until, put, all, link, computer } = require('./mesh.js');
const { id3, sound } = require('./mp3.js');

(async () => {
  const song = (dir, f, t, a, b, n) => put(path.join(tmp, dir, f), id3(3, 0, { TIT2: t, TPE1: a, TALB: b, TRCK: String(n) }), sound(6 + n, n));
  song('A', 'x/uno.mp3', 'Uno', 'Ana', 'Primero', 1); song('A', 'x/dos.mp3', 'Dos', 'Ana', 'Primero', 2); song('B', 'y/tres.mp3', 'Tres', 'Beto', 'Otro', 3);
  // The plugin's own page on the phone (phone/): the same words, but only those the page needs.
  const page = { ops: new Map(), told: 0, handle: (op, fn) => page.ops.set(op, fn), state: (fn) => { page.view = fn; }, refresh: () => { page.told++; }, open: () => ['p'] };
  const a = computer('a', { phonePage: page }).start(), b = computer('b').start(); link('a', 'b');
  await a.lib('addFolder', path.join(tmp, 'A')); await b.lib('addFolder', path.join(tmp, 'B')); await a.songs(3); await b.songs(3);

  // The phone: only what the app does.
  const heard = [], p = { id: 'p', os: 'android', on: new Map([['players', (m) => heard.push(m)]]), changes: [], off: false };
  all.set('p', p); link('a', 'p');
  const ask = (op, x = {}) => Promise.resolve().then(() => a.on.get('page')({ op, ...x }, 'p')).then((r) => (r === undefined ? null : JSON.parse(JSON.stringify(r))));
  assert.deepStrictEqual(a.state().players.map((x) => x.dev), ['a', 'b'], 'the phone is not a player');
  await assert.rejects(Promise.resolve().then(() => a.on.get('page')({ op: 'state' }, 'b')), /unknown/, 'only for phones');

  let s = await ask('state');
  assert.deepStrictEqual([s.me, s.players.map((x) => x.dev), s.sum.songs, s.sum.artists], ['a', ['a', 'b'], 3, 2]);
  assert.ok(!JSON.stringify(s).includes(tmp), 'no folder of the computer is said');
  assert.deepStrictEqual((await ask('lib', { call: 'list', args: [{ q: 'ana' }] })).rows.map((x) => x.t), ['Dos', 'Uno']);
  assert.deepStrictEqual((await ask('lib', { call: 'groups', args: [{ kind: 'artist' }] })).rows.map((x) => [x.name, x.n]), [['Ana', 2], ['Beto', 1]]);
  for (const call of ['addFolder', 'removeFolder', 'edit', 'file', 'scanAll', 'constructor']) await assert.rejects(ask('lib', { call, args: [] }), /unknown/, call);
  await assert.rejects(ask('toString'), /unknown/);

  const own = (op, x = {}) => Promise.resolve().then(() => page.ops.get('page')({ ...x, op }, 'p'));
  assert.deepStrictEqual((await own('lib', { call: 'list', args: [{ q: 'uno' }] })).rows.map((x) => x.t), ['Uno']); assert.strictEqual(page.view('p').sum.songs, 3);
  for (const op of ['read', 'film', 'now', 'all', 'state', 'nothing']) await assert.rejects(own(op, { id: 'x' }), /unknown/, op);
  await assert.rejects(own('lib', { call: 'addFolder', args: ['/'] }), /unknown/);

  // It plays on the other computer, and is told what goes on there.
  const tres = (await ask('lib', { call: 'list', args: [{ q: 'tres' }] })).rows[0].i;
  assert.deepStrictEqual(await ask('play', { dev: 'b', q: {}, from: tres }), { n: 3 });
  await until('told of it', () => heard.some((m) => { const x = m.players.find((y) => y.dev === 'b'); return x.playing && x.row && x.row.t === 'Tres' && x.n === 3; }));
  assert.ok(heard.every((m) => !m.sum), 'the numbers only when they change');
  assert.strictEqual((await ask('queue', { dev: 'b', at: 0 })).rows.length, 3);
  await until('the page hears of it too', () => page.told > 0);
  await ask('ctl', { dev: 'b', do: 'pause' }); assert.strictEqual(b.state().players[0].playing, false);
  await ask('ctl', { dev: 'b', do: 'vol', to: 30 }); assert.strictEqual(b.state().players[0].vol, 30);
  await ask('ctl', { dev: 'b', do: 'resume' }); await ask('move', { from: 'b', to: 'a' });
  await until('moved', () => heard.some((m) => m.moved && m.moved.to === 'a')); assert.ok(a.state().players[0].playing);
  await assert.rejects(ask('ctl', { dev: 'p', do: 'pause' }), /isn’t connected/); await assert.rejects(ask('play', { dev: 'a', q: { q: 'zzz' } }), /Nothing/);
  assert.deepStrictEqual(await ask('add', { dev: 'a', q: { q: 'uno' }, next: true }), { n: 1 }); assert.strictEqual(a.state().players[0].n, 4);

  // A playlist made on the phone is on every computer.
  const id = await ask('lib', { call: 'listNew', args: ['Del teléfono', [tres]] });
  await until('on the other', () => b.sum().lists.some((l) => l.name === 'Del teléfono' && l.id === id));
  await until('told of the new numbers', () => heard.some((m) => m.sum && m.sum.lists.length === 1));
  assert.deepStrictEqual(await ask('pic', { id: tres }), { none: 1 });

  // Songs for the phone itself, whole and in the right order, from this computer and through it from the other.
  const uno = (await ask('lib', { call: 'list', args: [{ q: 'uno' }] })).rows[0].i, fs = require('fs');
  for (const [id, f] of [[uno, 'A/x/uno.mp3'], [tres, 'B/y/tres.mp3']]) {
    const want = fs.readFileSync(path.join(tmp, f)), bits = [];
    for (let at = 0; ;) { const r = await ask('read', { id, at, most: 3000 }); assert.strictEqual(r.size, want.length); assert.strictEqual(r.type, 'audio/mpeg'); const b = Buffer.from(r.b, 'base64'); if (!b.length) break; assert.ok(b.length <= 3000); bits.push(b); at += b.length; }
    assert.ok(Buffer.concat(bits).equals(want), f);
    const end = Buffer.from((await ask('read', { id, at: want.length - 10, most: 50 })).b, 'base64'); assert.ok(end.equals(want.subarray(-10)), 'from anywhere');
  }
  await assert.rejects(ask('read', { id: 'f'.repeat(20), at: 0 }), /No computer/); await assert.rejects(ask('read', { id: '../../etc/passwd', at: 0 }), /No computer/);
  const q = await ask('ids', { q: {}, from: uno }); assert.deepStrictEqual([q.ids.length, q.ids[q.at]], [3, uno]);
  await ask('ctl', { dev: 'a', do: 'play', ids: q.ids, at: 0, pos: 2, paused: true }); assert.deepStrictEqual((await ask('all', { dev: 'a' })).ids, q.ids);

  // What the phone plays: one more player for this computer, never for the phone, controlled from here.
  const did = []; let what = { ids: [uno, tres], at: 1, pos: 4, playing: true, mix: false };
  p.on.set('ctl', (x) => { did.push(x); return {}; }); p.on.set('all', () => what);
  await assert.rejects(b.call('move', { from: 'b', to: 'p' }), /isn’t connected|Nothing/);
  await ask('now', { id: uno, playing: true, pos: 5, len: 9, vol: 40, n: 2, i: 0, rep: 'x', row: { i: uno, t: 'Uno', a: 'Ana', evil: 1 } });
  const seen = a.state().players.find((x) => x.dev === 'p'); assert.deepStrictEqual([seen.phone, seen.playing, seen.rep, seen.row.t, seen.row.evil, seen.n], [1, true, 'off', 'Uno', undefined, 2]);
  assert.ok(!b.state().players.some((x) => x.dev === 'p')); assert.ok(!(await ask('state')).players.some((x) => x.dev === 'p'), 'not told of itself');
  await a.call('ctl', { dev: 'p', do: 'vol', to: 20 }); assert.deepStrictEqual([did[0].do, did[0].to], ['vol', 20]);
  await a.call('move', { from: 'p', to: 'a' }); assert.deepStrictEqual([a.state().players[0].id, did.at(-1).do], [tres, 'pause']);
  assert.deepStrictEqual((({ from, to }) => [from, to])((await ask('state')).moved), ['phone', 'a']);
  await ask('went', { from: 'a', to: 'phone' }); assert.strictEqual(a.state().moved.to, 'p');

  // Mixed, and as it was again; what was added meanwhile stays.
  const P = (x) => ask('ctl', { dev: 'a', ...x }), l = Array.from({ length: 40 }, (_, i) => i.toString(16).padStart(20, '0')), queue = async () => (await ask('all', { dev: 'a' }));
  await P({ do: 'play', ids: l, at: 5, paused: true }); await P({ do: 'mix', on: true });
  let m = await queue(); assert.notDeepStrictEqual(m.ids, l); assert.deepStrictEqual([...m.ids].sort(), l); assert.strictEqual(m.ids[m.at], l[5]); assert.deepStrictEqual(m.order.map((i) => m.ids[i]), l);
  await P({ do: 'add', ids: [uno], next: true }); await P({ do: 'mix', on: false }); m = await queue();
  assert.deepStrictEqual(m.ids, [...l.slice(0, 6), uno, ...l.slice(6)]); assert.deepStrictEqual([m.at, m.order], [5, undefined]);
  await P({ do: 'mix', on: true }); await P({ do: 'mix', on: true }); m = await queue(); await ask('ctl', { dev: 'b', do: 'play', ids: m.ids, at: m.at, mix: true, order: m.order, paused: true });
  await ask('ctl', { dev: 'b', do: 'mix', on: false }); assert.deepStrictEqual((await ask('all', { dev: 'b' })).ids, [...l.slice(0, 6), uno, ...l.slice(6)], 'after a move too');
  const x = await ask('ids', { q: {}, mix: true }); assert.deepStrictEqual(x.order.map((i) => x.ids[i]), q.ids);
  await P({ do: 'play', ids: l, mix: true, order: [1, 1] }); await P({ do: 'mix', on: false }); assert.deepStrictEqual((await queue()).ids, l, 'a wrong order is no order'); await P({ do: 'pause' });

  // Not watched any more: silence.
  await ask('unwatch'); await wait(400); const n = heard.length; await ask('ctl', { dev: 'a', do: 'next' }); await wait(500); assert.strictEqual(heard.length, n);
  await a.stop(); await b.stop();
  require('fs').rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library phone: ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
