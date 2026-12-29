// Shared notepad's pictures and files, with made-up computers that send real files. Run with: node plugins/shared-notepad/test/files.js
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const plugin = require(path.join(ROOT, 'main.js'));
const Files = require(path.join(ROOT, 'files.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-notepad-files-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await wait(5); } throw new Error('timed out: ' + what); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

const nodes = new Map();
// old: a version of the plugin from before files (it drops what it doesn't know); plain: a TwinDesk that can't send files
function computer(id, { plain = false, old = false, dir = path.join(tmp, id) } = {}) {
  const n = { id, on: new Map(), files: new Map(), h: new Map(), links: new Set(), change: [], stops: [], every: [], after: new Set(), sent: [], spoil: null, no: new Set(), late: [] };
  const strip = (op, d) => { if (old && d && op === 'put') { const { files, ...rest } = d; return rest; } return d; };
  const other = (to) => { const o = nodes.get(to); if (!o || !n.links.has(to) || o.stopped) throw new Error('not connected'); return o; };
  const ctx = {
    system: { os: 'linux', id: () => id, name: () => id }, log: () => {}, dataDir: () => { fs.mkdirSync(dir, { recursive: true }); return dir; },
    handle: (op, fn) => n.h.set(op, async (a) => fn(a)), refresh: () => {}, state: (fn) => { n.state = fn; }, deviceName: (x) => x, open: async () => {},
    every: (ms, fn) => { n.every.push(fn); return () => {}; },
    after: (ms, fn) => { if (ms >= 30000) { n.late.push({ ms, fn }); const x = n.late.at(-1); return () => { x.fn = () => {}; }; } const t = setTimeout(fn, ms); n.after.add(t); return () => clearTimeout(t); },
    onStop: (fn) => n.stops.push(fn),
    peer: {
      devices: () => [...n.links].filter((x) => !nodes.get(x).stopped).map((x) => ({ id: x, name: x, os: 'linux', has: true, files: !plain && !nodes.get(x).plain })),
      on: (op, fn) => n.on.set(op, fn), onChange: (fn) => n.change.push(fn), allowed: (x) => !n.no.has(x),
      send: (to, op, d) => { const m = clone(strip(op, d)); setImmediate(() => { try { const f = other(to).on.get(op); if (f) f(m, id); } catch (_) { /* gone */ } }); return 1; },
      ask: async (to, op, d) => { await wait(1); const f = other(to).on.get(op); if (!f) throw new Error('no ' + op); return clone(await f(clone(d), id)); },
    },
  };
  n.ph = new Map();
  if (!plain) ctx.phonePage = { handle: (op, fn) => n.ph.set(op, async (a, dev) => fn(a, dev)), state: (fn) => { n.phState = fn; }, refresh: () => {} };
  if (!plain) {
    ctx.peer.onFile = (op, o, fn) => n.files.set(op, { o, fn });
    ctx.peer.sendFile = async (to, op, file, { data, name }) => {
      const r = other(to).files.get(op);
      const size = fs.statSync(file).size;
      if (size > r.o.max || !(await r.o.accept({ name, size, data }, id))) throw new Error('refused');
      await wait(5);
      if (n.spoil === 'gone') throw new Error('not connected');
      const at = path.join(tmp, `t-${crypto.randomUUID()}`);
      fs.copyFileSync(file, at);
      if (n.spoil === 'bytes') fs.writeFileSync(at, Buffer.alloc(size, 1));
      r.o.onProgress({ got: size, size }, id);
      n.sent.push(data.sha);
      try { return await r.fn({ path: at, name, size, data }, id); } finally { fs.rmSync(at, { force: true }); }
    };
  }
  n.plain = plain;
  n.call = (op, a) => n.h.get(op)(a);
  n.note = (x) => n.state().notes.find((y) => y.id === x);
  n.here = () => fs.readdirSync(path.join(dir, 'files')).sort();
  n.stop = () => { n.stopped = true; for (const f of n.stops) f(); for (const t of n.after) clearTimeout(t); };
  n.add = async (note, b, name) => { const { t, piece } = await n.call('up', { name, size: b.length }); for (let at = 0; at < b.length; at += piece) await n.call('part', { t, at, b: new Uint8Array(b.subarray(at, at + piece)) }); return n.call('attach', { id: note, t }); };
  n.sweep = () => { for (const f of n.every) f(); };
  nodes.set(id, n);
  plugin.activate(ctx);
  return n;
}
const link = (a, b) => { a.links.add(b.id); b.links.add(a.id); for (const f of [...a.change, ...b.change]) f(); };
const cut = (a, b) => { a.links.delete(b.id); b.links.delete(a.id); for (const f of [...a.change, ...b.change]) f(); };

(async () => {
  // ---- names and lists from anywhere ----
  assert.deepStrictEqual(['a.png', '../../x', 'C:\\a\\b.txt', '', 'nul.txt', '.bashrc', 'a<b>.txt'].map(Files.cleanName), ['a.png', 'x', 'b.txt', 'file', '_nul.txt', 'bashrc', 'a_b_.txt']);
  assert.ok(Files.cleanName('é'.repeat(400) + '.jpeg').length <= 100 && Files.cleanName('é'.repeat(400) + '.jpeg').endsWith('.jpeg'));
  const S = 'a'.repeat(64);
  assert.strictEqual(Files.cleanList(undefined), undefined);
  assert.deepStrictEqual(Files.cleanList([{ sha: S, name: '../x', size: 1, junk: 2 }, { sha: S, size: 1 }, { sha: '../../etc', size: 1 }, { sha: 'b'.repeat(64), size: -1 }, { sha: 'c'.repeat(64), size: 1e12 }, null]), [{ sha: S, name: 'x', size: 1 }]);
  assert.strictEqual(Files.cleanList(Array.from({ length: 50 }, (_, i) => ({ sha: String(i).padStart(64, '0'), size: 1 }))).length, 20);

  // ---- a picture added on one shows on the other, whole ----
  const A = computer('a'), B = computer('b');
  link(A, B);
  const n = (await A.call('new', { title: 'Trip' })).id;
  const pic = crypto.randomBytes(2.5 * 1024 * 1024), P = sha(pic);
  await A.add(n, pic, 'beach.png');
  await until(() => B.note(n)?.files[0]?.here, 'the picture');
  assert.deepStrictEqual(B.note(n).files, [{ sha: P, name: 'beach.png', size: pic.length, here: true }]);
  const parts = [];
  for (let at = 0, r = { more: true }; r.more; at += r.b.length) { r = await B.call('read', { sha: P, at }); parts.push(Buffer.from(r.b)); }
  assert.strictEqual(sha(Buffer.concat(parts)), P, 'read there, in pieces');
  assert.strictEqual(B.state().files, true);
  assert.deepStrictEqual(await B.call('search', { q: 'BEACH' }), [n], 'found by a file’s name');
  assert.strictEqual((await A.add(n, pic, 'again.png')).already, true, 'the same one twice: once');
  assert.deepStrictEqual(A.here(), [P]);

  // ---- editing the text keeps them; a duplicate shares them ----
  await B.call('save', { id: n, text: 'sun' });
  await until(() => A.note(n).snippet === 'sun', 'text');
  assert.strictEqual(A.note(n).files.length, 1);
  const dup = (await A.call('duplicate', { id: n })).id;
  await until(() => B.note(dup)?.files[0].here, 'the duplicate');
  assert.strictEqual(A.sent.length, 1, 'its bytes went once');

  // ---- an edit from an earlier version says nothing of files: they stay, also for one that hears it from there first ----
  const O = computer('o', { old: true, plain: true });
  link(O, A);
  await until(() => O.note(n), 'the old one has the note');
  await O.call('save', { id: n, text: 'from the old one' });
  await until(() => A.note(n).snippet === 'from the old one', 'its edit');
  assert.strictEqual(A.note(n).files.length, 1, 'kept');
  const C = computer('c');
  C.on.get('put')({ ...clone(O.on.get('get')({ id: n })), files: undefined }, 'o');
  assert.strictEqual(C.note(n).files.length, 0);
  link(C, A);
  await until(() => C.note(n).files[0]?.here, 'told by one that knows');
  assert.strictEqual(O.state().files, false);
  await assert.rejects(O.call('up', { name: 'x', size: 1 }), /newer TwinDesk/);

  // ---- a computer that was away; one that breaks off, sends other bytes, or has none ----
  cut(A, B);
  const doc = crypto.randomBytes(5000);
  await A.add(n, doc, 'plan.pdf');
  link(A, B);
  await until(() => B.note(n).files[1]?.here, 'caught up');
  for (const bad of ['bytes', 'gone']) {
    A.spoil = bad; cut(C, A); cut(A, O);
    const x = crypto.randomBytes(3000 + bad.length);
    await A.add(n, x, `${bad}.bin`);
    await until(() => B.note(n).files.some((f) => f.sha === sha(x)), 'listed');
    await wait(60);
    assert.ok(!B.note(n).files.find((f) => f.sha === sha(x)).here, `${bad}: not taken`);
    assert.ok(!B.here().includes(sha(x)));
    A.spoil = null;
    const again = B.late.find((l) => l.ms === 60000 && !l.ran); again.ran = true; again.fn();
    await until(() => B.note(n).files.find((f) => f.sha === sha(x)).here, `${bad}: asked for again`);
  }
  assert.deepStrictEqual(A.on.get('want')({ sha: S }, 'b'), { has: false }, 'one it hasn’t');
  A.no.add('b'); assert.deepStrictEqual(A.on.get('want')({ sha: P }, 'b'), { has: false }, 'not allowed: nothing'); A.no.clear();
  assert.strictEqual(B.files.get('file').o.accept({ size: 5, data: { sha: S } }, 'a'), false, 'one that wasn’t asked for');
  await assert.rejects(async () => B.files.get('file').fn({ path: __filename, size: 5, data: { sha: S } }, 'a'), /not asked/);

  // ---- taken off and back; deleted everywhere once nothing lists it, not before ----
  const now = Date.now;
  await A.call('detach', { id: n, sha: sha(doc) });
  await until(() => B.note(n).files.every((f) => f.sha !== sha(doc)), 'taken off there');
  A.sweep(); B.sweep();
  assert.ok(A.here().includes(sha(doc)), 'kept for Undo');
  await A.call('attach', { id: n, file: { sha: sha(doc), name: 'plan.pdf', size: doc.length } });
  await until(() => B.note(n).files.some((f) => f.sha === sha(doc) && f.here), 'back');
  await A.call('delete', { id: n });
  await until(() => !B.note(n), 'deleted');
  A.sweep(); B.sweep();
  Date.now = () => now() + 61 * 60000;
  A.sweep(); B.sweep();
  Date.now = now;
  assert.deepStrictEqual([A.here(), B.here()], [[P], [P]], 'only what the duplicate lists');

  // ---- pictures in the text: taken out with it, put back with it; one the page doesn't know of yet stays ----
  {
    const y = (await A.call('new', { title: 'In' })).id, b1 = Buffer.from('one'), b2 = Buffer.from('two');
    const f1 = { sha: sha(b1), name: 'one.png', size: 3 }, m1 = `![one.png](td-file:${f1.sha.slice(0, 16)})`;
    assert.strictEqual((await A.add(y, b1, 'one.png')).added, f1.sha);
    await A.call('save', { id: y, text: `a ${m1} b` });
    await until(() => B.note(y)?.snippet === 'a [one.png] b' && B.note(y).files[0].here, 'the marker reads as its name');
    assert.deepStrictEqual(await A.call('copy', { id: y }).catch((e) => e.message.slice(0, 7)), 'Copying');
    assert.strictEqual(fs.readFileSync((await B.call('export', { id: y })).file, 'utf8'), 'a [one.png] b');
    await B.add(y, b2, 'two.png');
    await until(() => A.note(y).files.length === 2, 'two');
    await A.call('save', { id: y, text: 'a  b', gone: [f1.sha] });
    await until(() => B.note(y).files.length === 1, 'out there too');
    assert.strictEqual(B.note(y).files[0].name, 'two.png', 'the other one stays');
    await A.call('save', { id: y, text: `a ${m1} b`, back: [f1, { sha: 'x' }], gone: 'junk' });
    await until(() => B.note(y).files.length === 2 && B.note(y).files.every((f) => f.here), 'back');
    await A.call('delete', { id: y });
    await until(() => !B.note(y), 'gone');
  }

  // ---- Notchie, on the same computer: it sees a picture's name in brackets, and what it writes keeps the picture's place ----
  {
    const N = computer('n'), notes = globalThis[Symbol.for('twindesk.shared-notepad')];
    const y = (await N.call('new', { title: 'one.png' })).id, b1 = Buffer.from('one'), b2 = Buffer.from('two');
    const m = (b, n) => `![${n}](td-file:${sha(b).slice(0, 16)})`, m1 = m(b1, 'one.png'), m2 = m(b2, 'one.png');
    await N.add(y, b1, 'one.png'); await N.add(y, b2, 'one.png');
    const seen = () => notes.list().find((d) => d.id === y), kept = async () => (await N.call('get', { id: y })).text;
    const set = (text) => N.call('save', { id: y, text });
    await set(`${m1}\nmilk [ ] [one.png] ${m2}`);
    assert.strictEqual(seen().text, '[one.png]\nmilk [ ] [one.png] [one.png]');
    notes.change(y, '[one.png]\nbread, milk [x] [one.png] [one.png]!');
    assert.strictEqual(await kept(), `${m1}\nbread, milk [x] [one.png] ${m2}!`, 'each in its place, and typed brackets stay');
    assert.strictEqual(seen().text, '[one.png]\nbread, milk [x] [one.png] [one.png]!', 'it reads back what it wrote');
    await set(`a ${m1} b ${m2}`); notes.change(y, 'a [one.png] b');
    assert.strictEqual(await kept(), `a ${m1} b`); assert.strictEqual(N.note(y).files.length, 2, 'a picture is never lost there');
    notes.change(y, `a ${m1} b [one.png] $& [two.png]`);
    assert.strictEqual(await kept(), `a ${m1} b ${m1} $& [two.png]`);
    await set(`${m1} trip`); await N.call('save', { id: y, title: '[one.png] trip' }); notes.change(y, '[one.png] trip to the sea\nmore');
    assert.strictEqual(seen().title, '[one.png] trip to the sea', 'named by its first line, as read');
    N.stop();
  }

  // ---- exports ----
  const e1 = await A.call('export', { id: dup }), e2 = await A.call('export', { id: dup });
  assert.deepStrictEqual(fs.readdirSync(path.dirname(e1.file)).sort(), ['Trip (copy).txt', 'beach.png']);
  assert.notStrictEqual(e1.file, e2.file, 'never over an earlier one');
  const [s1, s2] = [await A.call('saveFile', { id: dup, sha: P }), await A.call('saveFile', { id: dup, sha: P })];
  assert.deepStrictEqual([s1, s2].map((x) => path.basename(x.file)), ['beach.png', 'beach (1).png'.replace('1', '2')]);
  await assert.rejects(A.call('saveFile', { id: dup, sha: S }), /isn’t on this/);

  // ---- bad input from the page ----
  for (const size of [-1, 1.5, '5', undefined]) await assert.rejects(A.call('up', { name: 'x', size }), /can’t be added/);
  await assert.rejects(A.call('up', { name: 'x', size: 100 * 1024 * 1024 + 1 }), /too big/);
  const half = () => A.here().filter((f) => f.startsWith('up-'));
  for (const p of [{ at: 1, b: new Uint8Array(3) }, { at: 0, b: new Uint8Array(9) }, { at: 0, b: 'abc' }, { at: 0 }]) {
    const { t } = await A.call('up', { name: 'x', size: 5 });
    await assert.rejects(A.call('part', { t, ...p }), /couldn’t be read/);
    await assert.rejects(A.call('attach', { id: dup, t }), /any more/);
  }
  { const { t } = await A.call('up', { name: 'x', size: 5 }); await assert.rejects(A.call('attach', { id: dup, t }), /couldn’t be read/); }
  { const { t } = await A.call('up', { name: 'x', size: 5 }); assert.strictEqual(half().length, 1); await A.call('cancel', { t }); }
  await A.call('up', { name: 'x', size: 5 }); A.late.filter((l) => l.ms === 120000).at(-1).fn();
  assert.deepStrictEqual(half(), [], 'nothing half there');
  for (const x of ['../notes.json', '', null, S]) await assert.rejects(A.call('read', { sha: x }), /isn’t on this/);
  await assert.rejects(A.call('attach', { id: dup, file: { sha: '../x', size: 1 } }), /can’t be added/);
  await assert.rejects(A.call('attach', { id: 'nope', file: { sha: S, name: 'x', size: 1 } }), /isn’t there/);
  const many = (await A.call('new', {})).id;
  for (let i = 0; i < 20; i++) await A.add(many, Buffer.from(`f${i}`), `${i}.txt`);
  await assert.rejects(A.add(many, Buffer.from('one more'), 'x'), /20 files/);
  await A.add((await A.call('new', {})).id, Buffer.alloc(0), 'empty.txt');

  // ---- a phone: its messages are text, 256 KB at most, and it can't reach what only the page here may do ----
  const tel = async (op, a) => { const q = JSON.stringify(a), r = JSON.stringify(await A.ph.get(op)(JSON.parse(q), 'Pixel') || null); assert.ok(Math.max(q.length, r.length) < 256 * 1024, `${op}: too big for a phone`); return JSON.parse(r); };
  const pn = (await tel('new', { title: 'From the phone', text: 'x' })).id, shot = crypto.randomBytes(400000);
  assert.ok(A.phState('Pixel').files && A.phState('Pixel').notes.some((x) => x.id === pn));
  const pu = await tel('up', { name: 'shot.jpg', size: shot.length });
  for (let at = 0; at < shot.length; at += pu.piece) await tel('part', { t: pu.t, at, b: shot.subarray(at, at + pu.piece).toString('base64') });
  const pm = await tel('attach', { id: pn, t: pu.t });
  assert.strictEqual(pm.added, sha(shot)); assert.strictEqual(pm.byName, 'Pixel');
  const got = []; for (let at = 0, r; !r || r.more; at += got.at(-1).length) { r = await tel('read', { sha: pm.added, at }); got.push(Buffer.from(r.b, 'base64')); }
  assert.strictEqual(sha(Buffer.concat(got)), sha(shot), 'the same picture back');
  await until(() => B.note(pn) && B.note(pn).files.length === 1 && B.note(pn).files[0].here, 'the phone’s picture on the other computer');
  const bad = await tel('up', { name: 'y', size: 9 });
  await assert.rejects(tel('part', { t: bad.t, at: 0, b: 5 }), /couldn’t be read/); await assert.rejects(tel('read', { sha: '../../etc' }), /isn’t on this computer/); await assert.rejects(tel('up', { name: 'z', size: 1e12 }), /too big/);
  for (const op of ['saveFile', 'export', 'copy', 'theme']) assert.ok(!A.ph.has(op), op);
  assert.strictEqual((await tel('detach', { id: pn, sha: pm.added })).files.length, 0); await tel('delete', { id: pn });

  // ---- stopped halfway, and started again: its files are there, halves aren't ----
  await A.call('up', { name: 'x', size: 5 });
  A.stop();
  assert.deepStrictEqual(half(), []);
  fs.writeFileSync(path.join(tmp, 'a', 'files', 'up-crash'), 'x');
  const A2 = computer('a');
  assert.ok(A2.note(dup).files[0].here && !half().length);
  for (const x of [A2, B, C, O]) x.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('shared-notepad files: ok');
})().catch((e) => { console.error(e); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* */ } process.exit(1); });
