// Neko's test (no TwinDesk needed): `node test.js` next to twindesk-plugin.json.
// Geometry, the sprite sheets (built-in and The Neko Archive's), the look picker, and two fake computers on a
// fake mesh with fake cat windows: the pointer goes from A to B, the cat walks to A's right edge and comes in on
// B's left edge. Only on the desktop, on both. Linux's window, zoomies, and a system it doesn't run on.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const zlib = require('zlib');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'twindesk-plugin.json'), 'utf8'));
const plugin = require(path.join(ROOT, manifest.main || 'main.js'));
const geo = require('../geo.js');
const sprites = require('../sprites.js');
const skins = require('../skins.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const dataRoot = fs.mkdtempSync(path.join(require('os').tmpdir(), 'neko-test-'));
const PATHS = 'paths-2.json';
const pathsOf = (id) => JSON.parse(fs.readFileSync(path.join(dataRoot, id, PATHS), 'utf8'));

// ---- a fake cat window ----
function fakeHelper() {
  const c = new EventEmitter();
  c.cmds = [];
  c.stdout = new PassThrough();
  c.stderr = new PassThrough();
  let buf = '';
  c.stdin = new PassThrough();
  c.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { c.cmds.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
  });
  c.killed = false;
  c.kill = () => { c.killed = true; };
  c.emitEv = (o) => c.stdout.write(JSON.stringify(o) + '\n');
  c.last = (name) => [...c.cmds].reverse().find((m) => m.cmd === name);
  c.count = (name) => c.cmds.filter((m) => m.cmd === name).length;
  return c;
}

// ---- a fake mesh of ctxs ----
// Settings are kept to their definition, as TwinDesk does: a key it doesn't define isn't kept.
function fakeMesh() {
  const nodes = new Map();
  function add(id, devName, os = 'win', caps = manifest.needs.concat(manifest.wants || []), extra = {}) {
    const defs = Object.fromEntries((manifest.settings || []).map((d) => [d.key, d.default]));
    const st = { ...defs, ...extra };
    const r = { handlers: new Map(), peerOn: new Map(), timers: new Set(), stops: [], pages: null, refreshes: 0, logs: [], changes: [], onSet: [], state: null };
    const dir = path.join(dataRoot, id);
    const ctx = {
      id: manifest.id, version: manifest.version, dir: ROOT,
      system: { os, mesh: true, version: '3.3.4', api: 1, id: () => id, name: () => devName, language: () => 'en' },
      can: (c) => caps.includes(c),
      log: (...a) => r.logs.push(a.join(' ')),
      dataDir: () => { fs.mkdirSync(dir, { recursive: true }); return dir; },
      settings: () => ({ ...st }),
      save: (v) => {
        for (const k of Object.keys(v)) if (k in defs) st[k] = v[k];
        for (const fn of r.onSet) fn({ ...st });
      },
      onSettings: (fn) => r.onSet.push(fn),
      handle: (op, fn) => r.handlers.set(op, fn),
      page: (fn) => { r.pages = fn; }, refresh: () => { r.refreshes += 1; },
      state: (fn) => { r.state = fn; }, t: (s) => s,
      every: (ms, fn) => { const h = setInterval(fn, ms); r.timers.add(h); return () => { clearInterval(h); r.timers.delete(h); }; },
      after: (ms, fn) => { const h = setTimeout(fn, ms); r.timers.add(h); return () => { clearTimeout(h); r.timers.delete(h); }; },
      onStop: (fn) => r.stops.push(fn),
      deviceName: (x) => (nodes.get(x) || {}).name || '',
      peer: {
        devices: () => [...nodes.values()].filter((n) => n.id !== id).map((n) => ({ id: n.id, name: n.name, os: n.os, has: n.on })),
        on: (op, fn) => r.peerOn.set(op, fn),
        onChange: (fn) => r.changes.push(fn),
        send: (to, op, data) => {
          let n = 0;
          for (const o of nodes.values()) {
            if (o.id === id || !o.on || (to !== '*' && to !== o.id)) continue;
            const fn = o.r.peerOn.get(op);
            if (fn) { n += 1; setImmediate(() => { try { fn(JSON.parse(JSON.stringify(data)), id); } catch (e) { /* a send has no answer */ } }); }
          }
          return n;
        },
        ask: async (to, op, data) => {
          await tick(1);
          const o = nodes.get(to);
          if (!o || !o.on) throw new Error('Not on there');
          const fn = o.r.peerOn.get(op);
          if (!fn) throw new Error('no ' + op);
          return fn(JSON.parse(JSON.stringify(data)), id);
        },
      },
    };
    r.stop = () => { for (const fn of r.stops) fn(); for (const h of r.timers) { clearInterval(h); clearTimeout(h); } r.timers.clear(); };
    const node = { id, name: devName, os, ctx, r, on: false, helper: null };
    nodes.set(id, node);
    return node;
  }
  const changed = () => { for (const n of nodes.values()) if (n.on) for (const fn of n.r.changes) fn(); };
  return { nodes, add, changed };
}

const pointerOn = (node) => node.r.pages().flatMap((c) => c.rows).find((r) => r.label === 'Your pointer is on').value;
const lookOf = (node) => node.r.state().skin;

(async () => {
  fs.rmSync(dataRoot, { recursive: true, force: true });

  // ---- geometry ----
  {
    const one = [{ x: 0, y: 0, w: 1920, h: 1080 }];
    assert.deepStrictEqual(geo.snap(one, { x: 1915, y: 500 }).side, 'right', 'near the right edge');
    assert.deepStrictEqual(geo.snap(one, { x: 3, y: 300 }), { x: 0, y: 300, side: 'left', dist: 3 }, 'snaps to the left edge');
    const two = [{ x: 0, y: 0, w: 1920, h: 1080 }, { x: 1920, y: 0, w: 1920, h: 1080 }];
    const s = geo.snap(two, { x: 1915, y: 500 });
    assert.notStrictEqual(s.side, 'right', 'the edge between two screens of one computer is not an outside edge');
    assert.strictEqual(geo.snap(two, { x: 3830, y: 500 }).side, 'right', 'the far right edge is');
    const neg = [{ x: -1440, y: 100, w: 1440, h: 900 }, { x: 0, y: 0, w: 1920, h: 1080 }];
    assert.strictEqual(geo.snap(neg, { x: -1438, y: 400 }).side, 'left', 'a screen at negative coordinates');
    const three = [{ x: 0, y: 0, w: 1920, h: 1080 }, { x: -1920, y: 0, w: 1920, h: 1080 }, { x: 1920, y: 0, w: 1920, h: 1080 }];
    assert.strictEqual(geo.snap(three, { x: 900, y: 3 }).side, 'top', 'three screens side by side: the middle one’s top edge');
    assert.strictEqual(geo.snap(three, { x: 900, y: 1075 }).side, 'bottom', 'and its bottom edge');
    assert.deepStrictEqual(geo.inset(one, { x: 1919, y: 500, side: 'right' }, 48), { x: 1920 - 25, y: 500 }, 'stands inside the edge');
    assert.deepStrictEqual(geo.inset(one, { x: 0, y: 2, side: 'left' }, 48), { x: 25, y: 25 }, 'kept on the screen');
    const links = { 'a>b': { from: 'a', to: 'b' }, 'b>c': { from: 'b', to: 'c' }, 'c>a': { from: 'c', to: 'a' } };
    assert.strictEqual(geo.route(links, 'a', 'c', new Set(['a', 'b', 'c'])), 'b', 'through b to reach c');
    assert.strictEqual(geo.route(links, 'a', 'c', new Set(['a', 'c'])), null, 'not through a computer without Neko');
    assert.strictEqual(geo.route(links, 'a', 'a', new Set(['a'])), null, 'already there');
    assert.strictEqual(geo.snap([], { x: 1, y: 1 }), null, 'no screens');
    assert.ok(!geo.validEdge({ x: 1, y: 2, side: 'middle' }) && geo.validEdge({ x: 1, y: 2, side: 'top' }), 'edges checked');
  }

  // ---- the built-in sprite sheet ----
  {
    const png = sprites.sheetPng();
    assert.strictEqual(png.slice(1, 4).toString(), 'PNG', 'a PNG');
    assert.strictEqual(png.readUInt32BE(16), 256, 'width 256');
    assert.strictEqual(png.readUInt32BE(20), 128, 'height 128');
    const tiles = new Set(sprites.LAYOUT.map(([c, r]) => c + ',' + r));
    assert.strictEqual(tiles.size, 32, 'all 32 tiles of the oneko layout are drawn');
    for (const [, , art] of sprites.LAYOUT) assert.ok(sprites.ART[art] && sprites.ART[art].length === 16, art + ' is 16 rows');
    for (const [k, rows] of Object.entries(sprites.ART)) for (const row of rows) assert.ok(/^[.kwpg]{16}$/.test(row), k + ': ' + row);
    const idat = png.indexOf('IDAT');
    const len = png.readUInt32BE(idat - 4);
    const raw = zlib.inflateSync(png.slice(idat + 4, idat + 4 + len));
    assert.strictEqual(raw.length, 128 * (1 + 256 * 4), 'pixels inflate to the right size');
    const back = skins.decodePng(png);
    assert.strictEqual(back.w, 256, 'our own decoder reads our own PNG');
  }

  // ---- The Neko Archive's sheets, kept in the plugin ----
  {
    const ids = skins.list().map((s) => s.id);
    assert.strictEqual(ids.length, 3, 'all 3 sheets are listed');
    assert.strictEqual(new Set(ids).size, 3, 'each once');
    for (const id of ids) assert.ok(fs.existsSync(path.join(ROOT, 'sheets', id + '.png')), id + ' has its sheet');
    assert.strictEqual(skins.find('neko').license, 'Public domain', 'the classic ones are public domain');
    assert.ok(skins.list().every((s) => s.license === 'Public domain'), 'and there are no others');
    const T = 32;
    const opaqueIn = (img, c, r) => {
      let n = 0;
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (img.px[((r * T + y) * img.w + c * T + x) * 4 + 3] > 127) n += 1;
      return n;
    };
    for (const id of ids) {
      const img = skins.decodePng(skins.archivePng(id));
      assert.ok(skins.isArchiveLayout(img), id + ' is laid out like the archive (' + img.w + ' x ' + img.h + ')');
      const out = skins.toCatLayout(img);
      assert.strictEqual(out.w, 256, id + ': 256 wide');
      assert.strictEqual(out.h, 128, id + ': 128 high');
      // Every frame the windows use has a cat in it (a stand-in where the sheet has none) and a see-through background.
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 8; c++) {
          const n = opaqueIn(out, c, r);
          assert.ok(n > 30, id + ': frame ' + c + ',' + r + ' has a cat in it');
          assert.ok(n < T * T * 0.9, id + ': frame ' + c + ',' + r + ' has a background you can see through');
        }
      }
    }
    // A sheet with a missing frame: without its sitting frame, the cat sits as another of its frames.
    {
      const src = skins.decodePng(skins.archivePng('neko'));
      const bg = src.px.slice(0, 4);
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) bg.copy(src.px, (y * src.w + x) * 4);
      assert.ok(opaqueIn(skins.toCatLayout(src), 3, 3) > 30, 'a missing idle frame is filled in');
    }
    // Neko's sitting frame (the archive's first) is the cat windows' idle frame, pixel for pixel but its background.
    const src = skins.decodePng(skins.archivePng('neko'));
    const out = skins.toCatLayout(src);
    const at = (img, x, y) => [...img.px.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
    assert.strictEqual(at(out, 3 * 32, 3 * 32)[3], 0, 'the classic background is see-through');
    // A windows' frame (oc, or) is the archive's frame (ac, ar), pixel for pixel where it isn't see-through.
    const isFrame = (oc, or, ac, ar) => {
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
        const a = at(src, ac * 33 + x, ar * 33 + y); const b = at(out, oc * 32 + x, or * 32 + y);
        if (b[3] !== 0 && (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2])) return false;
      }
      return true;
    };
    assert.ok(isFrame(3, 3, 0, 0), 'idle is Neko sitting');
    assert.ok(isFrame(3, 0, 4, 1), 'running right is the archive’s row 1, column 4');
    assert.ok(isFrame(4, 2, 4, 2), 'running left is its row 2, column 4');
    // Which way it faces, checked by eye on neko.png: running down shows its face (row 1, column 0), running up its
    // back and tail (row 2, column 0); up-right is row 1, column 6, down-right row 1, column 2; up-left row 2,
    // column 2, down-left row 2, column 6; the claws are at the top in row 3, columns 4-5, at the bottom in columns 0-1.
    assert.ok(isFrame(1, 2, 0, 2) && isFrame(1, 3, 1, 2), 'running up shows its back');
    assert.ok(isFrame(6, 3, 0, 1) && isFrame(7, 2, 1, 1), 'running down shows its face');
    assert.ok(isFrame(0, 2, 6, 1) && isFrame(0, 3, 7, 1), 'up-right');
    assert.ok(isFrame(5, 1, 2, 1) && isFrame(5, 2, 3, 1), 'down-right');
    assert.ok(isFrame(1, 0, 2, 2) && isFrame(1, 1, 3, 2), 'up-left');
    assert.ok(isFrame(5, 3, 6, 2) && isFrame(6, 1, 7, 2), 'down-left');
    assert.ok(isFrame(0, 0, 4, 3) && isFrame(0, 1, 5, 3), 'scratching the top edge: claws up');
    assert.ok(isFrame(7, 1, 0, 3) && isFrame(6, 2, 1, 3), 'scratching the bottom edge: claws down');
    // The claws of the top-edge scratch are near its top: more of the cat in its top quarter than in the bottom-edge one's.
    const topRows = (c, r) => { let n = 0; for (let y = 0; y < 3; y++) for (let x = 0; x < 32; x++) if (at(out, c * 32 + x, r * 32 + y)[3] > 127) n += 1; return n; };
    assert.ok(topRows(0, 0) > topRows(7, 1), 'the top-edge scratch reaches the top of its frame');
    // A sheet already in the windows' layout is given as it is; a picture of another shape is refused.
    const builtin = skins.decodePng(sprites.sheetPng());
    assert.strictEqual(skins.toCatLayout(builtin), builtin, 'oneko layout kept');
    assert.throws(() => skins.toCatLayout({ w: 100, h: 50, px: Buffer.alloc(100 * 50 * 4) }), /8 × 4/, 'odd sheet refused');
    assert.throws(() => skins.decodePng(Buffer.from('not a png')), /Not a PNG/, 'not a picture refused');
    assert.throws(() => skins.archivePng('../main'), /No sheet/, 'only the sheets in the list');
  }

  // ---- two computers: the cat follows the pointer from A to B ----
  const mesh = fakeMesh();
  const A = mesh.add('aaa', 'Ryzen9', 'win');
  const B = mesh.add('bbb', 'MacBook', 'mac');
  plugin._setSpawn((ctx) => {
    const n = mesh.nodes.get(ctx.system.id());
    n.helper = fakeHelper();
    return n.helper;
  });
  A.on = true;
  await plugin.activate(A.ctx);
  assert.ok(A.helper, 'A started its cat window');
  assert.strictEqual(lookOf(A), 'neko', 'the original Neko at first');
  A.helper.emitEv({ ev: 'ready', screens: [{ x: 0, y: 0, w: 1920, h: 1080 }] });
  await tick();
  const cfgA = A.helper.last('cfg');
  assert.ok(cfgA && fs.existsSync(cfgA.sheet), 'the cat’s pictures were written and given to the window');
  assert.ok(cfgA.sheet.startsWith(path.join(dataRoot, 'aaa')), 'in the plugin’s data folder');
  assert.ok(/skin-neko-/.test(cfgA.sheet), 'the original Neko');
  assert.strictEqual(cfgA.level, 'top', 'above every window at first');
  A.helper.emitEv({ ev: 'cur', x: 900, y: 500, vis: true });
  A.helper.emitEv({ ev: 'cfgd', size: 48 });
  await tick(20);
  assert.ok(A.helper.last('show'), 'A has the cat: nobody else had it');
  assert.strictEqual(A.helper.last('chase').cmd, 'chase', 'and it chases the pointer');

  B.on = true;
  await plugin.activate(B.ctx);
  mesh.changed();
  B.helper.emitEv({ ev: 'ready', screens: [{ x: 0, y: 0, w: 1440, h: 900 }] });
  await tick();
  B.helper.emitEv({ ev: 'cfgd', size: 48 });
  await tick(20);
  assert.ok(!B.helper.last('show'), 'B doesn’t get a second cat');

  // ---- the look picker on the page ----
  {
    const looks = await A.r.handlers.get('looks')({});
    const items = looks.groups.flatMap((g) => g.items);
    assert.strictEqual(items.length, 4, 'every look is in the picker: the 3 sheets and the built-in cat');
    assert.deepStrictEqual(looks.groups.map((g) => g.items.length), [3, 1], 'in their groups');
    assert.strictEqual(looks.current, 'neko', 'it knows the one shown');
    for (const it of items) {
      assert.ok(it.thumb && it.thumb.w === 32 && it.thumb.h === 32, it.id + ': a picture');
      const px = Buffer.from(it.thumb.rgba, 'base64');
      assert.strictEqual(px.length, 32 * 32 * 4, it.id + ': its pixels');
      let opaque = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 127) opaque += 1;
      assert.ok(opaque > 30, it.id + ': a cat in its picture');
    }
    // Every look can be picked.
    for (const it of items) {
      await A.r.handlers.get('pick')({ skin: it.id });
      assert.strictEqual(lookOf(A), it.id, it.id + ' is picked');
    }
    const said = await A.r.handlers.get('pick')({ skin: 'dog' });
    assert.match(said, /Dog/, 'it says which');
    await tick(30);
    assert.strictEqual(lookOf(A), 'dog', 'the last look of the list, picked on A');
    assert.strictEqual(lookOf(B), 'dog', 'and on B');
    assert.ok(/skin-dog-/.test(A.helper.last('cfg').sheet) && /skin-dog-/.test(B.helper.last('cfg').sheet), 'both windows draw it');
    assert.ok(A.r.pages().flatMap((c) => c.rows).some((r) => r.label === 'Shown now' && /Dog/.test(r.value)), 'the page says which');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dataRoot, 'aaa', 'look.json'), 'utf8')), { skin: 'dog' }, 'kept in its data folder');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dataRoot, 'bbb', 'look.json'), 'utf8')), { skin: 'dog' }, 'on B too');
    // A size changed: the same cat still.
    A.ctx.save({ scale: '2' });
    assert.ok(/skin-dog-/.test(A.helper.last('cfg').sheet) && A.helper.last('cfg').scale === 2, 'bigger, the same cat');
    A.ctx.save({ scale: '1.5' });
    // Wrong ones are refused.
    await assert.rejects(async () => A.r.handlers.get('pick')({ skin: '../main' }), /no look/, 'only looks of the list');
    await assert.rejects(async () => A.r.handlers.get('pick')({}), /no look/, 'a look is needed');
    B.r.peerOn.get('skin')({ skin: '../../etc' }, 'aaa');
    assert.strictEqual(lookOf(B), 'dog', 'a look from another computer that isn’t in the list is ignored');
    await A.r.handlers.get('pick')({ skin: 'builtin' });
    await tick(30);
    assert.ok(/neko-sheet-/.test(B.helper.last('cfg').sheet), 'the built-in cat too');
    await A.r.handlers.get('pick')({ skin: 'neko' });
    await tick(30);
    assert.strictEqual(lookOf(B), 'neko', 'back to Neko');
    // The page's own HTML calls only ops the plugin has, and never goes online.
    const html = fs.readFileSync(path.join(ROOT, manifest.page.html), 'utf8');
    assert.ok(!/_td\//.test(html) && !/https?:/.test(html), 'only its own files: TwinDesk gives the page its bridge');
    const js = fs.readFileSync(path.join(ROOT, 'ui', 'looks.js'), 'utf8');
    for (const m of js.matchAll(/TwinDesk\.call\('([a-z]+)'/g)) assert.ok(A.r.handlers.has(m[1]), 'the page’s op ' + m[1] + ' is handled');
    assert.ok(!/fetch\(|XMLHttpRequest|WebSocket/.test(js), 'the page never goes online');
    assert.ok(!manifest.settings.some((s) => s.key === 'skin'), 'the look isn’t a choice setting');
  }

  // ---- only on the desktop: switched on one computer, the same on every one ----
  {
    const def = manifest.settings.find((s) => s.key === 'behind');
    assert.ok(def && def.type === 'bool' && def.default === false, 'a switch, off at first');
    assert.ok(A.r.pages().flatMap((c) => c.rows).some((r) => r.setting === 'behind'), 'on the page');
    const sentBefore = B.helper.count('cfg');
    A.ctx.save({ behind: true });
    assert.strictEqual(A.helper.last('cfg').level, 'desktop', 'A’s window goes on the desktop');
    await tick(30);
    assert.strictEqual(B.ctx.settings().behind, true, 'B’s switch follows');
    assert.strictEqual(B.helper.last('cfg').level, 'desktop', 'and its window goes on the desktop');
    assert.ok(B.helper.count('cfg') === sentBefore + 1, 'once: no echo back and forth');
    assert.ok(B.r.logs.some((l) => /on the desktop now.*Ryzen9/.test(l)), 'B’s log says where it was set');
    assert.strictEqual((await B.r.peerOn.get('who')({}, 'aaa')).behind, true, 'a computer that starts learns it');
    B.r.peerOn.get('behind')({ behind: 'yes' }, 'aaa');
    assert.strictEqual(B.ctx.settings().behind, true, 'a value that isn’t true or false is ignored');
    B.ctx.save({ behind: false });
    await tick(30);
    assert.strictEqual(A.ctx.settings().behind, false, 'switched off on B: off on A too');
    assert.strictEqual(A.helper.last('cfg').level, 'top', 'above every window again');
  }

  // A computer that starts again keeps its look; one from an older version keeps the one picked there.
  {
    const m4 = fakeMesh();
    const K = m4.add('kkk', 'Again', 'win');
    fs.mkdirSync(path.join(dataRoot, 'kkk'), { recursive: true });
    fs.writeFileSync(path.join(dataRoot, 'kkk', 'look.json'), JSON.stringify({ skin: 'tabby' }));
    K.on = true;
    plugin._setSpawn(() => fakeHelper());
    await plugin.activate(K.ctx);
    assert.strictEqual(lookOf(K), 'tabby', 'the look kept in its data folder');
    K.r.stop();
    const O = m4.add('ooo', 'Older', 'win', undefined, { skin: 'tabby' });
    O.on = true;
    await plugin.activate(O.ctx);
    assert.strictEqual(lookOf(O), 'tabby', 'the look of an older version');
    O.r.stop();
    const Bad = m4.add('bad', 'Odd', 'win');
    fs.mkdirSync(path.join(dataRoot, 'bad'), { recursive: true });
    fs.writeFileSync(path.join(dataRoot, 'bad', 'look.json'), JSON.stringify({ skin: '../x' }));
    Bad.on = true;
    await plugin.activate(Bad.ctx);
    assert.strictEqual(lookOf(Bad), 'neko', 'an odd file: the original Neko');
    Bad.r.stop();
    plugin._setSpawn((ctx) => {
      const n = mesh.nodes.get(ctx.system.id());
      n.helper = fakeHelper();
      return n.helper;
    });
  }

  // The pointer leaves A by its right edge...
  for (const x of [1700, 1800, 1880, 1919]) A.helper.emitEv({ ev: 'cur', x, y: 400, vis: true });
  await tick(10);
  // ...and moves on B from its left edge.
  for (const x of [0, 30, 70, 120, 160]) B.helper.emitEv({ ev: 'cur', x, y: 380, vis: true });
  await tick(30);
  const go = A.helper.last('goto');
  assert.ok(go, 'the cat walks to an edge on A');
  assert.strictEqual(go.side, 'right', 'the right edge, where the pointer left');
  assert.deepStrictEqual([go.x, go.y], [1920 - 25, 400], 'at the height it left');
  assert.strictEqual(pathsOf('aaa')['aaa>bbb'].entry.side, 'left', 'A learned that it comes in on B’s left edge');
  await tick(10);
  assert.ok(pathsOf('bbb')['aaa>bbb'], 'B learned the path too');

  A.helper.emitEv({ ev: 'arrived', id: go.id });
  await tick(30);
  const showB = B.helper.last('show');
  assert.ok(showB, 'the cat comes in on B');
  assert.deepStrictEqual([showB.x, showB.y], [25, 380], 'on B’s left edge, where the pointer came in');
  assert.strictEqual(B.helper.last('chase').cmd, 'chase', 'and chases the pointer on B');
  assert.strictEqual(A.helper.cmds[A.helper.cmds.length - 1].cmd, 'hide', 'A’s cat is gone');

  // The page says where the cat and the pointer are, and the path.
  const cardsA = A.r.pages();
  assert.ok(Array.isArray(cardsA) && cardsA.every((c) => c && Array.isArray(c.rows)), 'page cards');
  const rowsA = cardsA.flatMap((c) => c.rows);
  assert.strictEqual(rowsA.find((r) => r.label === 'The cat is on').value, 'MacBook', 'A knows the cat is on B');
  assert.ok(rowsA.some((r) => r.label === 'Ryzen9 → MacBook' && /right edge.*left edge/.test(r.value)), 'the path on the page');

  // The pointer comes back: the cat goes back the way the pointer came (B's left edge, then A's right edge).
  for (const x of [1919, 1880, 1820, 1760, 1700]) A.helper.emitEv({ ev: 'cur', x, y: 420, vis: true });
  await tick(30);
  const back = B.helper.last('goto');
  assert.ok(back && back.side === 'left', 'back to B’s left edge');
  B.helper.emitEv({ ev: 'arrived', id: back.id });
  await tick(30);
  const showA = A.helper.last('show');
  assert.ok(showA && showA.x === 1920 - 25, 'and it comes in on A’s right edge');

  // ---- negative ----
  await assert.rejects(async () => A.r.peerOn.get('cat')({ entry: { x: 1, y: 1, side: 'up' } }, 'bbb'), /No edge/, 'a bad edge is refused');
  A.r.peerOn.get('active')({ seq: 'x' }, 'bbb');
  A.r.peerOn.get('hop')({ from: 'zzz', to: 'aaa', exit: {}, entry: {} }, 'bbb');
  assert.ok(!pathsOf('aaa')['zzz>aaa'], 'a bad hop isn’t learned');
  // A move made by a single jump (the pointer parked somewhere) doesn't take the pointer.
  B.helper.emitEv({ ev: 'cur', x: 700, y: 450, vis: true });
  await tick(20);
  assert.strictEqual(pointerOn(A), 'Ryzen9', 'a jump isn’t a person moving');
  // A hidden pointer doesn't take it either.
  for (const x of [100, 200, 300, 400, 500]) B.helper.emitEv({ ev: 'cur', x, y: 450, vis: false });
  await tick(20);
  assert.strictEqual(pointerOn(A), 'Ryzen9', 'a hidden pointer isn’t a person moving');
  // Your own sheet that isn't there: the cat picked, and the page says why.
  A.ctx.save({ sheet: 'C:\\nowhere\\cat.png' });
  await tick(10);
  assert.ok(/skin-neko-/.test(A.helper.last('cfg').sheet), 'a missing sheet falls back to the cat picked');
  assert.ok(A.r.pages().some((c) => c.note && c.note.kind === 'warn' && /wasn’t found/.test(c.note.text)), 'with a note');
  A.ctx.save({ sheet: '' });

  // The pointer stopped on A a while ago and turns up on B (it went through a computer without Neko):
  // B has it now, but no path A → B is learned from that.
  {
    const before = pathsOf('aaa')['aaa>bbb'].at;
    await tick(1700);
    for (const x of [1400, 1300, 1200, 1100, 1000]) B.helper.emitEv({ ev: 'cur', x, y: 10, vis: true });
    await tick(30);
    assert.strictEqual(pointerOn(A), 'MacBook', 'B has the pointer');
    assert.strictEqual(pathsOf('aaa')['aaa>bbb'].at, before, 'no path learned from a pointer that didn’t go straight');
    assert.ok(A.r.logs.some((l) => /didn’t go straight/.test(l)), 'and the log says why');
  }

  // Forget paths: on every computer.
  {
    const out = await A.r.handlers.get('forget')({});
    assert.match(out, /every computer/, 'says where');
    await tick(20);
    assert.deepStrictEqual(pathsOf('aaa'), {}, 'A forgot');
    assert.deepStrictEqual(pathsOf('bbb'), {}, 'B forgot too');
  }

  // Linux: its window starts, and what it can't do well there is on the page (it still runs).
  {
    const m2 = fakeMesh();
    const L = m2.add('lll', 'nitro', 'linux');
    L.on = true;
    plugin._setSpawn(() => { L.helper = fakeHelper(); return L.helper; });
    await plugin.activate(L.ctx);
    assert.ok(L.helper, 'the cat’s window starts on Linux');
    L.helper.emitEv({ ev: 'ready', screens: [{ x: 0, y: 0, w: 1080, h: 1920 }] });
    await tick();
    assert.ok(L.helper.last('cfg'), 'and gets its pictures');
    L.helper.emitEv({ ev: 'note', msg: 'this Wayland desktop doesn’t tell other programs where the pointer is' });
    L.helper.emitEv({ ev: 'cfgd', size: 48 });
    await tick(20);
    const row = L.r.pages()[0].rows.find((r) => r.label === 'Here on nitro');
    assert.match(row.value, /^Running, but this Wayland desktop/, 'the page says what it can’t do there');
    assert.strictEqual(row.kind, 'warn', 'as a warning');
    assert.ok(L.helper.last('show'), 'it has the cat: alone in its mesh');

    // Zoomies: top speed, corner to corner clockwise from the one nearest the pointer, then chasing again.
    plugin._setZoomMs(300);
    L.helper.emitEv({ ev: 'cur', x: 1000, y: 100, vis: true });
    await tick(10);
    assert.match(await L.r.handlers.get('zoomies')({}), /Zoomies/, 'it says so');
    assert.strictEqual(L.helper.last('cfg').speed, 40, 'at top speed');
    const z1 = L.helper.last('goto');
    assert.deepStrictEqual([z1.x, z1.y, z1.side], [1080 - 25, 25, 'right'], 'first to the corner nearest the pointer');
    assert.match(await L.r.handlers.get('zoomies')({}), /already/, 'once at a time');
    L.helper.emitEv({ ev: 'cur', x: 900, y: 300, vis: true });
    L.helper.emitEv({ ev: 'arrived', id: z1.id });
    await tick(10);
    const z2 = L.helper.last('goto');
    assert.deepStrictEqual([z2.x, z2.y, z2.side], [1080 - 25, 1920 - 25, 'bottom'], 'then on, clockwise');
    assert.ok(L.r.pages()[0].rows.some((r) => r.button && r.button.op === 'zoomies' && r.value === 'Running laps…'), 'the page says so');
    await tick(350);
    assert.strictEqual(L.helper.last('cfg').speed, 10, 'then the speed set again');
    assert.strictEqual(L.helper.cmds[L.helper.cmds.length - 1].cmd, 'chase', 'and it chases the pointer again');
    plugin._setZoomMs(null);

    L.r.stop();
    assert.ok(L.helper.killed, 'its window closed');
    assert.strictEqual(L.r.timers.size, 0, 'no timer left');
    // The Linux window's file is in the plugin, and runs with python3.
    const py = fs.readFileSync(path.join(ROOT, 'helper', 'neko-linux.py'), 'utf8');
    assert.ok(/def main\(\)/.test(py) && /workspace\.cursorPos/.test(py) && /unloadScript/.test(py), 'the Linux window, with its KWin script and its unloading');
    // A system it doesn't run on: says so, starts nothing.
    const X = m2.add('xxx', 'Other', 'freebsd');
    X.on = true;
    let spawned = false;
    plugin._setSpawn(() => { spawned = true; return fakeHelper(); });
    await plugin.activate(X.ctx);
    assert.ok(!spawned, 'nothing started on another system');
    await assert.rejects(async () => X.r.handlers.get('summon')({}), /Windows, macOS and Linux/, 'summon says why');
    await assert.rejects(async () => X.r.handlers.get('zoomies')({}), /Windows, macOS and Linux/, 'zoomies too');
    await assert.rejects(async () => X.r.peerOn.get('cat')({ entry: { x: 0, y: 0, side: 'left' } }, 'x'), /isn’t running/, 'a cat can’t come to it');
    X.r.stop();
    assert.strictEqual(X.r.timers.size, 0, 'no timer left');
  }

  // The window that fails to start: shown, not thrown.
  {
    const m3 = fakeMesh();
    const W = m3.add('www', 'Office', 'win');
    W.on = true;
    plugin._setSpawn(() => { throw new Error('powershell.exe not found'); });
    await plugin.activate(W.ctx);
    const row = W.r.pages()[0].rows.find((r) => r.label === 'Here on Office');
    assert.ok(/powershell\.exe not found/.test(row.value) && row.kind === 'bad', 'the error is on the page');
    W.r.stop();
  }

  // ---- stop: nothing left behind, and the cat isn't lost ----
  const helperA = A.helper;
  const shownOnB = B.helper.count('show');
  A.r.stop();
  A.on = false;
  assert.ok(helperA.killed, 'A’s cat window was closed');
  assert.ok(helperA.cmds.some((m) => m.cmd === 'quit'), 'and told to quit');
  assert.strictEqual(A.r.timers.size, 0, 'no timer left on A');
  await tick(20);
  assert.strictEqual(B.helper.count('show'), shownOnB + 1, 'Neko switched off on A, which had the cat: B takes it in');
  B.r.stop();
  B.on = false;
  assert.strictEqual(B.r.timers.size, 0, 'no timer left on B');
  plugin._setSpawn(null);

  // ---- manifest ----
  assert.match(manifest.id, /^[a-z][a-z0-9-]{1,39}$/, 'id');
  assert.match(manifest.version, /^\d+\.\d+\.\d+(-[\w.]+)?$/, 'version');
  assert.strictEqual(manifest.engines && manifest.engines.api, 1, 'engines.api');
  assert.match((manifest.engines && manifest.engines.twindesk) || '', /^>=\d+\.\d+(\.\d+)?( <\d+(\.\d+)*)?$/, 'engines.twindesk');
  for (const p of manifest.platforms || []) assert.ok(['mac', 'win', 'linux'].includes(p), 'platform ' + p);
  assert.deepStrictEqual(manifest.platforms, ['win', 'mac', 'linux'], 'on Windows, the Mac and Linux');
  const firstParty = ['messages', 'app', 'hooks', 'settings', 'electron', 'helper', 'shell', 'screen', 'input', 'windows', 'accessibility', 'power', 'pairs', 'plugins'];
  for (const c of [...(manifest.needs || []), ...(manifest.wants || [])]) assert.ok(!firstParty.includes(c), c + ' is only for plugins that come with TwinDesk');
  assert.ok(manifest.needs.includes('exec'), 'it runs programs: exec is declared');
  assert.ok(!manifest.needs.includes('net'), 'it never goes online: the sheets are in the plugin');
  const ops = new Set();
  for (const c of cardsA) for (const row of c.rows || []) { if (row.button) ops.add(row.button.op); if (row.toggle) ops.add(row.toggle.op); }
  for (const t of manifest.tools || []) ops.add(t.op);
  for (const op of ops) assert.ok(A.r.handlers.has(op), `op "${op}" has a ctx.handle`);
  for (const c of cardsA) for (const row of c.rows) if (row.setting) assert.ok(manifest.settings.some((s) => s.key === row.setting), 'setting ' + row.setting);

  fs.rmSync(dataRoot, { recursive: true, force: true });
  console.log(manifest.id + ': ok');
})().catch((e) => { console.error(e); process.exit(1); });
