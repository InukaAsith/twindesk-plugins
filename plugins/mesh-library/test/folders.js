// Media Library. GPL-3.0, see LICENSE.
// As many folders as wanted: added, a bigger one in place of those inside it, another place for one, removed.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { tmp, wait, until, put, computer } = require('./mesh.js');
const { id3, sound } = require('./mp3.js');

(async () => {
  const song = (f, t, n) => put(path.join(tmp, f), id3(3, 0, { TIT2: t, TPE1: 'Ana' }), sound(5 + n, n));
  song('disk/Music/uno.mp3', 'Uno', 1); song('disk/Other/dos.mp3', 'Dos', 2); song('disk/tres.mp3', 'Tres', 3); song('usb/cuatro.mp3', 'Cuatro', 4); song('disk/Music 2/cinco.mp3', 'Cinco', 5);
  const at = (...p) => path.join(tmp, ...p), a = computer('a').start(); await until('ready', () => a.sum());
  const names = () => a.sum().folders.map((f) => path.relative(tmp, f.path)).sort(), done = async (n) => { await until(`${n} songs`, () => a.sum().songs === n && !a.sum().scan); await wait(350); assert.strictEqual(a.sum().songs, n); };

  await a.lib('addFolder', at('disk/Music')); await a.lib('addFolder', at('usb')); await a.lib('addFolder', at('disk/Music 2')); await done(3);
  assert.deepStrictEqual(names(), ['disk/Music', 'disk/Music 2', 'usb'], 'a name that begins the same is another folder'); assert.ok(a.sum().folders.every((f) => f.n === 1 && f.v === 0));
  const before = new Map((await a.list()).map((x) => [x.t, x.i]));

  // The one they are in: said first, and only then in their place.
  assert.deepStrictEqual((await a.lib('look', at('disk'))).holds.map((p) => path.relative(tmp, p)).sort(), ['disk/Music', 'disk/Music 2']);
  assert.deepStrictEqual((await a.lib('look', at('usb'))).holds, []);
  await assert.rejects(a.lib('addFolder', at('disk')), /inside the other/); await assert.rejects(a.lib('addFolder', at('disk/Music'), true), /already/); assert.strictEqual(names().length, 3);
  await a.lib('addFolder', at('disk'), true); await done(5); assert.deepStrictEqual(names(), ['disk', 'usb']);
  for (const x of await a.list()) if (before.has(x.t)) assert.strictEqual(x.i, before.get(x.t), 'the same songs, for the playlists');
  await assert.rejects(a.lib('addFolder', at('disk/Music'), true), /already/, 'never one inside another');

  // Another place for one.
  const f = (p) => a.sum().folders.find((x) => x.path === at(p)).id;
  await assert.rejects(a.lib('changeFolder', f('usb'), at('disk/Other')), /inside the other/); await assert.rejects(a.lib('changeFolder', 'x', at('usb')), /No such/); await assert.rejects(a.lib('changeFolder', f('usb'), at('none')), /ENOENT/);
  await assert.rejects(a.lib('changeFolder', f('usb'), at('usb/cuatro.mp3')), /isn’t a folder/); assert.deepStrictEqual(names(), ['disk', 'usb'], 'as they were');
  await a.lib('changeFolder', f('disk'), at('disk/Music')); await done(2); assert.deepStrictEqual(names(), ['disk/Music', 'usb']);
  await a.lib('changeFolder', f('disk/Music'), at('disk')); await done(5); await a.lib('changeFolder', f('disk'), at('disk')); await done(5);
  await a.lib('removeFolder', f('disk')); await done(1); assert.deepStrictEqual(names(), ['usb']);
  assert.ok(['disk/tres.mp3', 'disk/Music/uno.mp3', 'usb/cuatro.mp3'].every((p) => fs.existsSync(at(p))), 'no file is touched');

  // Kept when it starts again.
  await a.lib('addFolder', at('disk/Other')); await done(2); await a.stop(); const b = computer('a').start(); await until('back', () => b.sum() && b.sum().songs === 2); assert.strictEqual(b.sum().folders.length, 2); await b.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('mesh-library folders: ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
