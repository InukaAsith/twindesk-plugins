// Media Library. GPL-3.0, see LICENSE.
// Looking details up, against made-up answers: what goes out, what is taken over, what is left to the person.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../lib/library.js');
const { sound, id3, JPEG } = require('./mp3.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-net-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn) => { for (let i = 0; i < 400; i++) { if (await fn()) return; await wait(10); } throw new Error(`timed out: ${what}`); };
const put = (f, ...b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.concat(b)); };
const RG = '11111111-2222-3333-4444-555555555555', RG2 = '99999999-2222-3333-4444-555555555555';
const rec = (title, artist, length, o = {}) => ({ id: 'x', score: 100, title, length: length * 1000, 'artist-credit': [{ name: artist }], 'first-release-date': '1995-10-06', tags: [{ count: 3, name: 'latin pop' }, { count: 0, name: 'junk' }],
  releases: [{ title: 'Grandes Éxitos', status: 'Official', date: '1990', 'release-group': { id: RG2, 'primary-type': 'Album', 'secondary-types': ['Compilation'] }, media: [{ track: [{ number: '9' }] }] }, { title: 'Pies Descalzos', status: 'Official', date: '1995-10-06', 'release-group': { id: RG, 'primary-type': 'Album' }, media: [{ track: [{ number: '1' }] }] }], ...o });

(async () => {
  const M = path.join(tmp, 'm');
  put(path.join(M, 'Shakira - Estoy aqui.mp3'), sound(230, 1));
  put(path.join(M, 'Rayando el Sol - Maná.mp3'), sound(250, 2)); // the other way round
  put(path.join(M, 'Alguien - Parecida.mp3'), sound(100, 3));
  put(path.join(M, 'Nadie - Nada.mp3'), sound(50, 4));
  put(path.join(M, 'bien.mp3'), id3(3, 1, { TIT2: 'Bien "puesta" \\ aquí', TPE1: 'Shakira' }), sound(230, 5));
  put(path.join(M, 'rota.mp3'), Buffer.alloc(3000, 3));
  const asked = [], fail = [];
  const fetch = async (url, o) => {
    asked.push({ url: decodeURIComponent(url), o });
    if (fail.length) { const f = fail.shift(); if (f === 'net') throw new Error('offline'); return { ok: false, status: f }; }
    if (url.includes('coverartarchive')) return url.includes(RG) ? { ok: true, status: 200, arrayBuffer: async () => JPEG } : { ok: false, status: 404 };
    const q = decodeURIComponent(url);
    const l = /recording:"Estoy aqui" AND artist:"Shakira"/i.test(q) ? [rec('Estoy aquí', 'Shakira', 500), rec('Estoy aquí', 'Shakira', 232), rec('Estoy aquí', 'Otra', 232)] : /recording:"Rayando el Sol" AND artist:"Maná"/.test(q) ? [rec('Rayando el sol', 'Maná', 252)] : /Parecida/.test(q) ? [rec('Parecida', 'Alguien Más Conocido', 101, { score: 85, 'artist-credit': [{ name: 'Otro' }] })] : /puesta/.test(q) ? [rec('Bien puesta aquí', 'Shakira', 231)] : [];
    return { ok: true, status: 200, json: async () => ({ recordings: l }) };
  };
  const notes = [];
  const lib = new Library({ dir: path.join(tmp, 'd'), me: 'me', settle: 0, ask: async () => { throw new Error('none'); }, say: (e, d) => { if (e === 'note') notes.push(d); }, wait: () => wait(0), fetch, pace: 0 });
  await lib.addFolder(M); await until('read', () => !lib.scan && lib.songs.size === 6);
  const get = (q) => { lib.rebuild(); return lib.list({ q }).rows[0]; };
  assert.strictEqual(await lib.net.art(RG), null); assert.strictEqual(asked.length, 0, 'nothing goes out before the person asks');
  const files = fs.readdirSync(M).map((n) => [n, fs.readFileSync(path.join(M, n))]);
  fail.push(503, 'net'); // busy, then away for a moment: asked again
  lib.net.start('all'); await until('over', () => !lib.net.run);
  const e = get('estoy'); assert.deepStrictEqual([e.t, e.a, e.b, e.y, e.n, e.g, e.G, e.c], ['Estoy aquí', 'Shakira', 'Pies Descalzos', 1995, 1, 'Latin Pop', 0, 1], 'the right length, its own album');
  const r = get('rayando'); assert.deepStrictEqual([r.t, r.a], ['Rayando el sol', 'Maná'], 'title and artist put the right way');
  const b = get('puesta'); assert.deepStrictEqual([b.t, b.b], ['Bien "puesta" \\ aquí', 'Pies Descalzos'], 'its own title stays; what was missing is there');
  assert.ok(asked.some((x) => x.url.includes('recording:"Bien \\"puesta\\" \\\\ aquí"')), 'signs in a title stay a title');
  assert.ok(!asked.some((x) => /rota|\.mp3|\/m\//.test(x.url)), 'no file names'); assert.ok(asked.every((x) => /^https:\/\/(musicbrainz|coverartarchive)\.org\//.test(x.url) && x.o.headers['User-Agent'] === 'MediaLibrary/3.0.2 ( https://github.com/InukaAsith/twindesk-plugins )'));
  assert.deepStrictEqual(lib.net.reviews(0, 9).rows.map((x) => [x.song.t, x.maybe[0].a]), [['Parecida', 'Otro']], 'one that may be it is for the person');
  const n = asked.length; lib.net.start('all'); await until('over', () => !lib.net.run); assert.strictEqual(asked.length, n, 'nothing is asked twice');
  const p = get('parecida').i; lib.net.pick(p, 0); assert.strictEqual(get('parecida').a, 'Otro'); assert.strictEqual(lib.net.state().review, 0);
  // What a person wrote stays, and everything found can be undone.
  lib.edit([e.i], { b: 'Mi disco' }); lib.net.start([e.i]); await until('over', () => !lib.net.run); assert.strictEqual(get('estoy').b, 'Mi disco');
  assert.strictEqual(lib.undoFound(), 4); assert.deepStrictEqual([get('estoy').b, get('estoy').y, get('rayando').G], ['Mi disco', 0, 1]);
  assert.deepStrictEqual((await lib.net.art(RG)).data, JPEG); assert.strictEqual(await lib.net.art(RG2), null); assert.strictEqual(await lib.net.art('../x'), null);
  // No connection: it stops and says so. Stopped by the person: it stops.
  fail.push(...Array(12).fill('net')); lib.net.start([p]); await until('gave up', () => !lib.net.run); assert.ok(/No connection/.test(notes.at(-1))); fail.length = 0;
  lib.net.start([e.i, r.i, p]); lib.net.halt(); await until('stopped', () => !lib.net.run);
  assert.ok(files.every(([name, was]) => fs.readFileSync(path.join(M, name)).equals(was)), 'no file changed');
  lib.stop(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library online: ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
