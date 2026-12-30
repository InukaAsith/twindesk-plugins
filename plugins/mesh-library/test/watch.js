// Media Library. GPL-3.0, see LICENSE.
// Files that come, grow, move and go while the library is on: noticed, and only the folders that changed are read.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../lib/library.js');
const { sound, id3 } = require('./mp3.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-watch-')), M = path.join(tmp, 'Mi Música'), aside = path.join(tmp, 'aside');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 9000) => { const end = Date.now() + ms; while (!(await fn())) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(20); } };
const put = (rel, ...b) => { const f = path.join(M, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.concat(b)); return f; };
const tag = (t) => id3(3, 1, { TIT2: t, TPE1: 'Quien' });

(async () => {
  for (let i = 0; i < 40; i++) put(`Viejas/${i % 8}/v${i}.mp3`, tag(`Vieja ${i}`), sound(1, i));
  const logs = [];
  const lib = new Library({ dir: path.join(tmp, 'd'), me: 'me', ask: async () => {}, say: (e, d) => { if (e === 'log') logs.push(d); }, settle: 500, watch: { quiet: 150, most: 800, every: 200 } });
  const listed = [], walk = lib._walk; lib._walk = function (f, dirs, deep, found, closed, seen, s) { return walk.call(this, f, dirs, deep, found, closed, seen, s).then(() => { listed.push(...seen); }); };
  lib.start(); await lib.addFolder(M);
  const titles = () => [...lib.own.values()].map((r) => r.t).sort(), has = (t) => titles().includes(t), idle = () => until('idle', () => !lib.scan && !lib.parts.size);
  await until('the first ones, once they are finished', () => lib.own.size === 40); await idle(); await wait(700); await idle();
  assert.ok(lib.summary().folders[0].watched);

  // One more: only its folder is looked at.
  listed.length = 0; put('Viejas/3/nueva.mp3', tag('Nueva'), sound(1, 100));
  await until('a new file', () => has('Nueva')); await idle();
  const near = [path.join(M, 'Viejas', '3'), path.join(M, 'Viejas')]; // Windows says the folder above changed too
  assert.ok(listed.includes(near[0]) && listed.every((d) => near.includes(d)), listed.join());
  // Whole folders, with folders in them, made one after the other as a copy does.
  for (let i = 0; i < 30; i++) { put(`Copiadas/Artista ${i % 3}/Disco ${i % 6}/c${i}.mp3`, tag(`Copiada ${i}`), sound(1, 200 + i)); await wait(15); }
  await until('a copied tree', () => lib.own.size === 71);
  assert.ok(!listed.some((d) => d.startsWith(path.join(M, 'Viejas')) && !near.includes(d)), 'the others are left alone');
  // One that is still being copied: never taken for a damaged one, there once it's whole.
  const big = Buffer.concat([tag('Grande'), sound(60, 300)]), f = path.join(M, 'grande.mp3'), fd = fs.openSync(f, 'w'); let odd = false;
  for (let i = 0; i < 12; i++) { fs.writeSync(fd, big.subarray(Math.floor((big.length * i) / 12), Math.floor((big.length * (i + 1)) / 12))); await wait(150); odd = odd || lib.own.has(f); }
  fs.closeSync(fd); assert.ok(!odd, 'not read halfway');
  await until('whole', () => lib.own.has(f)); assert.strictEqual(lib.own.get(f).l, 60); assert.ok(!lib.own.get(f).z);
  // A damaged one, copied again whole: the same size and the same date, as Windows and cp -p leave it.
  const whole = Buffer.concat([tag('Entera'), sound(3, 700)]), when = new Date('2009-05-01T10:00:00Z'), bad = put('vacia.mp3', Buffer.alloc(whole.length)); fs.utimesSync(bad, when, when);
  await until('damaged', () => lib.own.has(bad) && lib.own.get(bad).z); fs.writeFileSync(bad, whole); fs.utimesSync(bad, when, when);
  await until('whole now', () => has('Entera') && !lib.own.get(bad).z); assert.strictEqual(lib.own.get(bad).m, when / 1000); fs.rmSync(bad); await until('off again', () => !lib.own.has(bad));
  // Changed, renamed, moved in and out, deleted.
  put('Viejas/0/v0.mp3', tag('Vieja cambiada'), sound(1, 0)); await until('changed', () => has('Vieja cambiada') && !has('Vieja 0'));
  fs.renameSync(path.join(M, 'Copiadas'), path.join(M, 'Otro nombre')); await until('a folder renamed', () => lib.own.size === 72 && [...lib.own.keys()].filter((p) => p.includes('Otro nombre')).length === 30 && ![...lib.own.keys()].some((p) => p.includes('Copiadas')));
  fs.renameSync(path.join(M, 'Otro nombre'), aside); await until('moved out', () => lib.own.size === 42);
  fs.renameSync(aside, path.join(M, 'De vuelta')); await until('moved in', () => lib.own.size === 72);
  fs.rmSync(path.join(M, 'De vuelta'), { recursive: true }); fs.rmSync(path.join(M, 'Viejas/3/nueva.mp3')); await until('deleted', () => lib.own.size === 41);
  // Left out: nothing in it wakes anything up.
  await lib.skip(lib.folders[0].id, 'Fuera', true); await idle(); await wait(400); await idle(); listed.length = 0;
  put('Fuera/x.mp3', tag('X'), sound(1, 400)); put('.oculta/y.mp3', tag('Y'), sound(1, 401)); await wait(1200); assert.ok(!has('X') && !has('Y')); assert.ok(!listed.some((d) => /Fuera|oculta/.test(d)));
  // Its disk goes and comes back: nothing is lost, and it's watched again.
  fs.renameSync(M, `${M} fuera`); lib.scanAll(); await until('away', () => lib.folders[0].off); assert.strictEqual(lib.own.size, 41);
  fs.renameSync(`${M} fuera`, M); await until('back by itself', () => !lib.folders[0].off && lib.summary().folders[0].watched); await idle();
  put('tras volver.mp3', tag('Tras volver'), sound(1, 500)); await until('and new ones too', () => has('Tras volver'));
  // Taken out of the library: let go of.
  const id = lib.folders[0].id; lib.removeFolder(id); assert.ok(!lib.watch.on.has(id)); put('nadie mira.mp3', tag('N'), sound(1, 600)); await wait(700); assert.strictEqual(lib.own.size, 0);
  lib.stop(); assert.ok(!logs.some((x) => /stopped:.*Error/.test(x)), logs.join('\n'));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library watch: ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
