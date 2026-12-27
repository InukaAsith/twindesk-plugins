// Two computers and a page, without TwinDesk: node test/canvas.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { Boards, element, newer } = require('../boards.js');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (fn()) return; await wait(10); } throw new Error(`never: ${what}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-'));
const MAX = 256 * 1024; // TwinDesk's own limit for a message

const net = new Map();
function computer(id, os2 = 'win') {
  const c = { id, on: new Map(), ops: new Map(), phone: new Map(), stops: [], away: new Set(), dir: path.join(root, id), sent: 0, timers: new Set(), says: () => {} };
  const seen = () => [...net.values()].filter((x) => x !== c && !c.away.has(x.id) && !x.away.has(id)).map((x) => ({ id: x.id, name: x.id, os: 'win', has: true }));
  const pass = async (to, op, d) => { const s = JSON.stringify(d === undefined ? null : d); assert.ok(s.length <= MAX, `${op} fits a message: ${s.length}`); c.sent++; await wait(1); if (!seen().some((x) => x.id === to)) throw new Error('away'); const r = await net.get(to).on.get(op)(JSON.parse(s), id); const back = JSON.stringify(r === undefined ? null : r); assert.ok(back.length <= MAX, `${op}'s answer fits: ${back.length}`); return JSON.parse(back); };
  c.ctx = {
    log: () => {}, dataDir: () => { fs.mkdirSync(c.dir, { recursive: true }); return c.dir; }, system: { id: () => id, name: () => id, os: os2 },
    after: (ms, fn) => { const t = setTimeout(() => { c.timers.delete(t); fn(); }, Math.min(ms, 60)); c.timers.add(t); return t; }, onStop: (fn) => c.stops.push(fn), refresh: () => {},
    handle: (op, fn) => c.ops.set(op, fn), state: (fn) => { c.state = fn; },
    peer: { devices: seen, on: (op, fn) => c.on.set(op, fn), send: (to, op, d) => { pass(to, op, d).catch(() => {}); }, ask: (to, op, d) => pass(to, op, d), onChange: (fn) => { c.says = fn; } },
    phonePage: { handle: (op, fn) => c.phone.set(op, fn), state: (fn) => { c.phoneState = fn; }, refresh: () => {} },
  };
  net.set(id, c);
  require('../main.js').activate(c.ctx);
  c.call = async (op, a) => c.ops.get(op)(a);
  c.stop = () => { c.stops.forEach((f) => f()); c.timers.forEach(clearTimeout); net.delete(id); };
  return c;
}
const rect = (id, more) => ({ id, type: 'rectangle', x: 0, y: 0, width: 10, height: 10, version: 1, versionNonce: 5, updated: Date.now(), seed: 1, strokeColor: '#1e1e1e', z: 1, ...more });
const all = async (c, id) => { const m = new Map(); let rev = 0, r; do { r = await c.call('since', { id, rev }); r.els.forEach((e) => m.set(e.id, e)); rev = r.rev; } while (r.more); return m; };

(async () => {
  // what is kept of an element from anywhere
  assert.strictEqual(element({ id: '../x', type: 'rectangle' }), null);
  assert.strictEqual(element(rect('a', { type: 'iframe' })), null, 'only what can be drawn');
  assert.strictEqual(element(rect('a', { strokeColor: 'red;}</style>' })).strokeColor, '#1e1e1e');
  assert.strictEqual(element(rect('a', { link: 'x', x: NaN })).link, undefined);
  assert.strictEqual(element(rect('a', { type: 'line', points: [[0, 0], ['a', 1]] })), null);
  assert.strictEqual(element(rect('a', { type: 'image', fileId: '../../etc' })), null);
  assert.ok(newer({ version: 2, versionNonce: 9 }, { version: 1, versionNonce: 1 }) && newer({ version: 1, versionNonce: 1 }, { version: 1, versionNonce: 2 }) && !newer({ version: 1, versionNonce: 2 }, { version: 1, versionNonce: 2 }));

  const a = computer('a'), b = computer('b');
  await wait(100);
  const m = await a.call('new', { title: 'Plan' });
  await until(() => b.state().boards.some((x) => x.title === 'Plan'), 'the board is there too');
  const put = await a.call('put', { id: m.id, els: [rect('r1'), { id: 'bad' }] });
  assert.strictEqual(put.rev, put.was + 1, 'only the good one');
  await wait(50);
  assert.ok((await all(b, m.id)).has('r1'));

  // both change the same one while apart: the same one wins on both
  a.away.add('b'); a.says(); b.says();
  await a.call('put', { id: m.id, els: [rect('r1', { version: 3, versionNonce: 70, x: 1 }), rect('onA')] });
  await b.call('put', { id: m.id, els: [rect('r1', { version: 3, versionNonce: 7, x: 2 }), { id: 'onB', version: 1, versionNonce: 1, isDeleted: true }, ...Array.from({ length: 900 }, (_, i) => rect(`n${i}`, { type: 'freedraw', points: Array.from({ length: 60 }, (_x, j) => [j, i]) }))] });
  assert.strictEqual((await all(a, m.id)).size, 2);
  a.away.clear(); a.says(); b.says();
  await until(() => !a.state().syncing && a.state().boards[0].rev > 900, 'the rest came');
  await wait(200);
  const A = await all(a, m.id), B = await all(b, m.id);
  assert.strictEqual(A.size, 903); assert.strictEqual(A.get('r1').x, 2, 'the lower nonce');
  assert.deepStrictEqual([...A.values()].sort((x, y) => (x.id < y.id ? -1 : 1)), [...B.values()].sort((x, y) => (x.id < y.id ? -1 : 1)));
  const before = a.sent + b.sent; a.says(); b.says(); await wait(100);
  assert.strictEqual(a.sent + b.sent, before, 'nothing more to say');

  // an image, in parts, over to the other one
  const pic = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), crypto.randomBytes(400000)]), n = 141000;
  let r;
  for (let i = 0; i < pic.length; i += n) r = await a.call('addFile', { key: 'k', from: i, size: pic.length, data: pic.subarray(i, i + n).toString('base64') });
  assert.strictEqual(r.id, crypto.createHash('sha1').update(pic).digest('hex'));
  await assert.rejects(a.call('addFile', { key: 'z', from: 0, size: 20, data: Buffer.alloc(20, 65).toString('base64') }), /isn’t an image/);
  await assert.rejects(a.call('addFile', { key: 'y', from: 50, size: 90, data: 'AAAA' }), /whole/);
  await a.call('put', { id: m.id, els: [rect('pic', { type: 'image', fileId: r.id })] });
  await until(() => fs.existsSync(path.join(b.dir, 'images', r.id)), 'the image is there too');
  assert.ok(fs.readFileSync(path.join(b.dir, 'images', r.id)).equals(pic));
  assert.strictEqual(await b.call('file', { id: '../boards/x', at: 0 }), null);

  // what a phone's page may ask for
  assert.deepStrictEqual([...a.phone.keys()].sort(), ['addFile', 'delete', 'file', 'new', 'put', 'rename', 'since']);
  assert.ok(a.phoneState().phone && !a.phoneState().can.save);

  // a name, a deletion: also for a computer that was away
  await b.call('rename', { id: m.id, title: 'Our\nplan' }); await wait(50);
  assert.strictEqual(a.state().boards[0].title, 'Our plan');
  a.away.add('b'); a.says(); b.says(); await a.call('delete', { id: m.id }); assert.strictEqual(a.state().boards.length, 0);
  await assert.rejects(a.call('since', { id: m.id }), /any more/);
  a.away.clear(); a.says(); b.says();
  await until(() => !b.state().boards.length, 'deleted there too');
  // on disk, over a restart, and a broken file is kept
  const k = await a.call('new', {}); await a.call('put', { id: k.id, els: [rect('x1', { x: 7 })] });
  a.stop(); b.stop();
  fs.writeFileSync(path.join(a.dir, 'boards', 'broken.json'), '{');
  const again = new Boards(a.dir);
  assert.strictEqual(again.list().length, 1); assert.strictEqual(again.since(k.id, 0).els[0].x, 7);
  assert.ok(fs.readdirSync(path.join(a.dir, 'boards')).some((f) => f.startsWith('broken.json.unreadable')));
  fs.rmSync(root, { recursive: true, force: true });
  console.log('canvas: ok');
})().catch((e) => { console.error(e); process.exit(1); });
