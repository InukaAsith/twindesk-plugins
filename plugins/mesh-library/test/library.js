// Media Library. GPL-3.0, see LICENSE.
// Three computers on a made-up mesh, with real files and the real threads: what each has, search, playlists, corrections,
// playing from another one, downloads, and what goes wrong. node plugins/mesh-library/test/library.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { sound, id3, JPEG } = require('./mp3.js');

const { tmp, wait, until, put, all, computer, link, body } = require('./mesh.js');

(async () => {
  const A = path.join(tmp, 'A', 'Mi Música'), B = path.join(tmp, 'B', 'Music');
  const tag = (t, a, b, n, x = {}) => id3(3, 1, { TIT2: t, ...(a ? { TPE1: a } : {}), ...(b ? { TALB: b, TRCK: String(n) } : {}), ...x });
  const long = sound(100, 40);
  put(path.join(A, 'Shakira/Pies Descalzos (1995)/01 - Estoy Aquí.mp3'), sound(5, 1));
  put(path.join(A, 'Shakira/Pies Descalzos (1995)/02 - Antología.mp3'), sound(6, 2));
  put(path.join(A, 'Shakira/Pies Descalzos (1995)/folder.jpg'), JPEG);
  put(path.join(A, 'Varios/a.mp3'), tag('Música Ligera', 'Soda Stereo', 'Canción Animal', 3, { TCON: 'Rock', TYER: '1990', APIC: JPEG }), long);
  put(path.join(A, 'Varios/otra copia.mp3'), tag('Musica ligera', 'Soda', '', 0), long);
  put(path.join(A, 'Rotos/ruido.mp3'), Buffer.alloc(5000, 7));
  put(path.join(A, 'Notas.txt'), Buffer.from('x'));
  put(path.join(B, 'one.mp3'), tag('One', 'Metallica', 'Justice', 4), sound(4, 9));
  put(path.join(B, 'same as A.mp3'), tag('Antología', 'Shakira', 'Pies Descalzos', 2), sound(6, 2));

  // ---- one computer: folders, what is guessed, damaged, twice ----
  const a = computer('a').start();
  await until('ready', () => a.sum());
  await assert.rejects(a.lib('addFolder', path.join(tmp, 'none')), /ENOENT/);
  await a.lib('addFolder', A);
  await assert.rejects(a.lib('addFolder', path.join(A, 'Varios')), /already/);
  await a.songs(4);
  assert.deepStrictEqual(a.sum().fix, { guess: 3, bad: 1, dups: 1, cover: 0 });
  assert.deepStrictEqual(await a.titles({ q: 'musica' , sort: 'title' }).then((l) => l.length), 4, 'a folder’s name counts');
  assert.deepStrictEqual(await a.titles({ q: 'LIGÉRA soda' }), ['Música Ligera'], 'accents and capitals don’t matter');
  assert.deepStrictEqual(await a.titles({ by: { artist: 'shakira' } }), ['Estoy Aquí', 'Antología'], 'an album in its order');
  assert.deepStrictEqual((await a.lib('groups', { kind: 'album' })).rows.map((x) => [x.name, x.who, x.n]), [['Canción Animal', 'Soda Stereo', 1], ['Pies Descalzos', 'Shakira', 2]]);
  assert.deepStrictEqual((await a.lib('tree', 'a', 'Mi Música')).rows.map((x) => [x.name, x.n]), [['Rotos', 1], ['Shakira', 2], ['Varios', 2]]);
  assert.deepStrictEqual(await a.titles({ by: { fix: 'dups' } }), ['Música Ligera']);
  const song = async (c, q) => (await c.list({ q }))[0];
  const ligera = await song(a, 'ligera');
  assert.strictEqual((await a.lib('info', ligera.i)).copies.length, 2);
  // Pictures: in the file, or in its folder.
  for (const q of ['ligera', 'antologia']) assert.deepStrictEqual((await a.stream(`cover/${(await song(a, q)).i}`)).type, 'image/jpeg');
  assert.strictEqual(await a.stream(`cover/${(await a.list({ by: { fix: 'bad' } }))[0].i}`), null);
  for (const bad of ['song/zz', 'x', 'song/../../etc/passwd', `song/${'0'.repeat(20)}`]) assert.strictEqual(await a.stream(bad), null, bad);

  // ---- a second one: one list, on both ----
  const b = computer('b').start();
  b.pick = B; await until('b ready', () => b.sum()); await b.lib('addFolder', await b.call('pick')); await b.songs(2);
  link('a', 'b');
  await a.songs(5); await b.songs(5);
  assert.deepStrictEqual((await a.titles({})).sort(), (await b.titles({})).sort());
  assert.strictEqual((await song(b, 'antologia')).mine, true); assert.strictEqual((await song(b, 'antologia')).G, 0, 'the copy that has its details says them');
  const asked = a.asked; b.on.get('changed')({}, 'a'); await wait(200); assert.ok(b.asked < 200 && a.asked === asked, 'the same already: only the sums');

  // ---- playing what is on the other one ----
  const far = await b.stream(`song/${ligera.i}`), file = fs.readFileSync(path.join(A, 'Varios/a.mp3'));
  assert.ok([file.length, fs.statSync(path.join(A, 'Varios/otra copia.mp3')).size].includes(far.size)); assert.strictEqual(far.type, 'audio/mpeg');
  assert.ok((await body(far)).includes(long), 'every byte, over several messages');
  assert.ok((await far.read(200001, 1000)).equals((await body(far)).subarray(200001, 201001)), 'from the middle');
  assert.strictEqual((await b.stream(`cover/${ligera.i}`)).type, 'image/jpeg');
  const estoy = await song(b, 'estoy'), one = await song(b, 'one');
  await b.call('ctl', { dev: 'b', do: 'play', ids: [ligera.i, estoy.i, one.i], at: 0 });
  const w = b.wins[0], last = () => w.sent.filter((m) => m.load).at(-1);
  assert.strictEqual(last().load, `td-stream://mesh-library/song/${ligera.i}`); assert.strictEqual(last().play, true);
  await until('a hears what plays on b', () => { const p = a.state().players.find((x) => x.dev === 'b'); return p.playing && p.row && p.row.t === 'Música Ligera'; });
  await until('the next one brought before it plays', () => fs.existsSync(path.join(tmp, 'data-b', 'songs', `${estoy.i}.mp3`)));
  assert.strictEqual(b.state().down.n, 0, 'not a download');
  // Controlled from the other one.
  w.fns.message({ e: 'time', seq: last().seq, pos: 30, len: 100 });
  await a.call('ctl', { dev: 'b', do: 'next' }); assert.ok(last().load.endsWith(estoy.i));
  await a.call('ctl', { dev: 'b', do: 'vol', to: 50 }); assert.deepStrictEqual(w.sent.at(-1), { vol: 0.5 });
  w.fns.message({ e: 'ended', seq: 1 }); assert.ok(last().load.endsWith(estoy.i), 'the one before says nothing now');
  w.fns.message({ e: 'ended', seq: last().seq }); await until('the next by itself', () => last().load.endsWith(one.i));
  w.fns.message({ e: 'time', seq: last().seq, pos: 2.5, len: 4 });
  // On to the other, from the same moment.
  await b.call('move', { from: 'b', to: 'a' });
  const wa = a.wins[0].sent.filter((m) => m.load).at(-1); assert.ok(wa.load.endsWith(one.i) && wa.pos >= 2.5 && wa.pos < 3.5 && wa.play);
  assert.strictEqual(b.state().players[0].playing, false);
  for (const c of [a, b]) await until('both pages are told where it went', () => { const m = c.state().moved; return m && m.from === 'b' && m.to === 'a' && m.n === 1; });
  await assert.rejects(b.call('move', { from: 'b', to: 'z' })); assert.strictEqual(b.state().moved.n, 1, 'a move that failed is not told');
  const q = await b.call('queue', { dev: 'a', at: 0 }); assert.deepStrictEqual([q.total, q.i, q.rows.map((x) => x.t)], [3, 2, ['Música Ligera', 'Estoy Aquí', 'One']]);
  // The queue's own rules.
  const P = (x) => a.call('ctl', { dev: 'a', ...x });
  await P({ do: 'add', ids: [estoy.i], next: true }); assert.strictEqual((await P({ do: 'rep', how: 'all' })).n, 4);
  await P({ do: 'next' }); assert.strictEqual((await P({ do: 'next' })).i, 0, 'round again');
  await P({ do: 'rep', how: 'one' }); const seq = a.wins[0].sent.filter((m) => m.load).at(-1).seq; a.wins[0].fns.message({ e: 'ended', seq }); assert.strictEqual(a.state().players[0].i, 0, 'the same one'); await until('again', () => a.wins[0].sent.filter((m) => m.load).at(-1).seq > seq);
  assert.strictEqual((await P({ do: 'take', at: 1, id: estoy.i })).n, 3); assert.strictEqual((await P({ do: 'take', at: 0, id: ligera.i })).n, 3, 'not the one that plays');
  await P({ do: 'mix', on: true }); assert.strictEqual(a.state().players[0].id, ligera.i, 'mixing keeps the one that plays');
  await assert.rejects(P({ do: 'play', ids: ['x', 5] }), /nothing to play/); await assert.rejects(P({ do: 'format' }), /unknown/); await assert.rejects(a.call('ctl', { dev: 'z', do: 'next' }), /isn’t connected/);
  a.wins[0].fns.message({ key: 'pause' }); assert.strictEqual(a.state().players[0].playing, false, 'a media key');
  // A song nothing can play: another kind of it is tried once, then the next one, and it stops after a few.
  const bad = (await a.list({ by: { fix: 'bad' } }))[0].i;
  await P({ do: 'rep', how: 'off' }); await P({ do: 'play', ids: [bad, one.i] });
  const loads = () => a.wins.at(-1).sent.filter((m) => m.load), err = () => a.wins.at(-1).fns.message({ e: 'error', seq: loads().at(-1).seq });
  err(); await until('another kind', () => loads().at(-1).load.endsWith('?conv')); err(); await until('the next', () => loads().at(-1).load.endsWith(one.i)); assert.ok(/couldn’t be played/.test(a.state().players[0].note));

  // ---- playlists and corrections: on both, whoever makes them ----
  const p = await a.lib('listNew', 'Fiesta', [ligera.i, one.i]);
  await until('b has it', () => b.sum().lists.some((x) => x.name === 'Fiesta' && x.n === 2));
  assert.deepStrictEqual(await b.lib('listAdd', p, [one.i, estoy.i]), { added: 1, already: 1 });
  await b.lib('listMove', p, estoy.i, 0); await until('a has the order', async () => (await a.titles({ by: { list: p } })).join() === 'Estoy Aquí,Música Ligera,One');
  assert.deepStrictEqual((await a.lib('ids', { by: { list: p }, from: ligera.i })), { ids: [estoy.i, ligera.i, one.i], at: 1, total: 3 });
  assert.strictEqual((await a.lib('ids', { by: { list: p }, from: one.i, mix: true })).ids[0], one.i);
  await b.lib('edit', [estoy.i], { t: 'Estoy aquí (vivo)', y: '1996', g: 'Pop' });
  await until('a has them', async () => { const x = await song(a, 'vivo'); return x && x.y === 1996 && x.g === 'Pop'; });
  assert.ok(fs.readFileSync(path.join(A, 'Shakira/Pies Descalzos (1995)/01 - Estoy Aquí.mp3')).equals(sound(5, 1)), 'the file is as it was');
  await a.lib('edit', [estoy.i], { t: '' }); await until('its own name again', async () => (await song(a, 'estoy')).t === 'Estoy Aquí');
  await assert.rejects(a.lib('listAdd', 'nope00', [one.i]), /isn’t there/); await assert.rejects(a.lib('stop'), /unknown/); await assert.rejects(a.lib('answer', 'sums'), /unknown/);

  await until('b has it too', async () => (await song(b, 'estoy')).t === 'Estoy Aquí');
  // ---- downloads: kept, played while the other is away, taken off ----
  assert.strictEqual(await b.call('down', { do: 'add', ids: [ligera.i, estoy.i, one.i] }), 3);
  await until('two there', () => b.state().down.n === 2 && !b.state().down.waiting);
  assert.deepStrictEqual((await b.titles({ by: { dl: 1 }, sort: 'title' })), ['Estoy Aquí', 'Música Ligera'], 'its own needs none');
  link('a', 'b', false);
  await until('away', async () => (await b.list({ by: { fix: 'bad' } }))[0].on === false);
  assert.strictEqual((await song(b, 'ligera')).on, true); assert.ok((await body(await b.stream(`song/${ligera.i}`))).includes(long));
  assert.strictEqual(await b.stream(`song/${bad}`).catch(() => null), null, 'one that isn’t here');
  assert.deepStrictEqual((await b.lib('ids', { by: {} })).total, 4, 'only what can play');
  // Changed on each while apart: the newest wins, on both.
  await a.lib('listName', p, 'Fiesta A'); await wait(5); await b.lib('listName', p, 'Fiesta B'); await a.lib('listNew', 'De A'); await b.lib('listNew', 'De B');
  link('a', 'b');
  for (const c of [a, b]) await until('the same lists', () => c.sum().lists.map((x) => x.name).join() === 'De A,De B,Fiesta B');
  await b.call('down', { do: 'remove', ids: [ligera.i] }); await until('one', () => b.state().down.n === 1); await until('its file gone', () => !fs.existsSync(path.join(tmp, 'data-b', 'songs', `${ligera.i}.mp3`)));
  await a.lib('listDelete', p); await until('deleted there too', () => b.sum().lists.length === 2);

  // ---- files that come, change and go; a folder left out; a disk that is away ----
  put(path.join(A, 'Nueva/Nueva - Canción.mp3'), sound(3, 77)); fs.rmSync(path.join(A, 'Shakira/Pies Descalzos (1995)/02 - Antología.mp3'));
  await a.lib('scanAll'); await until('new there', () => song(b, 'nueva'));
  assert.deepStrictEqual((await until('gone from a', async () => { const i = await b.lib('info', (await song(b, 'antologia')).i); return i.copies.length === 1 && i; })).copies[0].dev, 'b');
  const root = a.sum().folders[0].id;
  await a.lib('skip', root, 'Varios', true); await until('left out', async () => !(await a.titles({ by: { dev: 'a' } })).includes('Música Ligera'));
  await a.lib('skip', root, 'Varios', false); await until('back', async () => (await a.titles({ by: { dev: 'a' } })).includes('Música Ligera'));
  await until('done', () => !a.sum().scan);
  for (const how of ['gone', 'empty']) {
    await until('its files let go of', () => { try { fs.renameSync(A, `${A} x`); return true; } catch (e) { if (e.code !== 'EPERM') throw e; return false; } }, 25000); if (how === 'empty') fs.mkdirSync(A);
    await a.lib('scanAll'); await until(`away: ${how}`, () => a.sum().folders[0].off && a.sum().folders[0].n === 5);
    if (how === 'empty') fs.rmdirSync(A); fs.renameSync(`${A} x`, A); await a.lib('scanAll'); await until('there again', () => !a.sum().folders[0].off && !a.sum().scan);
  }

  // ---- stopped and started: everything as it was, without reading the files again ----
  await a.songs(6); const before = await a.titles({}); assert.strictEqual(before.length, 6); await a.stop(); link('a', 'b', false);
  const a2 = computer('a').start(); await until('back', () => a2.sum()); assert.deepStrictEqual(await a2.titles({}), before);
  assert.strictEqual(a2.state().players[0].playing, false); assert.strictEqual(a2.state().players[0].id, one.i, 'the queue is kept, and doesn’t start by itself');
  await until('scan over', () => !a2.sum().scan); await wait(100); assert.strictEqual(a2.sum().songs, before.length);
  await a2.lib('removeFolder', root); await until('none of its own', () => a2.sum().folders.length === 0 && a2.sum().songs < before.length);
  await assert.rejects(a2.lib('forget'), /./).catch(() => {}); await a2.lib('forget', 'b'); await until('forgotten', () => a2.sum().songs === 0);
  assert.throws(() => require('../main.js').activate({ ...a.ctx, stream: undefined }), /newer TwinDesk/);
  await a2.stop(); await b.stop();
  assert.ok(![...a.logs, ...a2.logs, ...b.logs].some((x) => /stopped:|TypeError|undefined/.test(x)), [...a.logs, ...a2.logs, ...b.logs].join('\n'));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library: ok');
  process.exit(0);
})().catch((e) => { console.error(e); for (const c of all.values()) console.error(c.id, c.logs.slice(-8)); process.exit(1); });
