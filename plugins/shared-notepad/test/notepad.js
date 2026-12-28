// Shared notepad, with made-up computers linked as a small mesh. Run with: node plugins/shared-notepad/test/notepad.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'twindesk-plugin.json'), 'utf8'));
const plugin = require(path.join(ROOT, manifest.main));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-notepad-test-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const nodes = new Map();
function fakeCtx(id, name, { caps = manifest.needs.concat(manifest.wants || []), dataDir, extra = [] } = {}) {
  const r = { id, handlers: new Map(), peerOn: new Map(), timers: new Set(), stops: [], stateFn: null, refreshes: 0, opened: [], clip: null, change: [], links: new Set(), no: new Set() };
  const dd = dataDir || path.join(tmpRoot, id);
  const deliver = (to, op, data) => {
    const n = nodes.get(to);
    if (!n || !r.links.has(to)) throw new Error('Not connected');
    const fn = n.r.peerOn.get(op);
    if (!fn) throw new Error('Not on there');
    return fn(JSON.parse(JSON.stringify(data)), id);
  };
  const devices = () => [...r.links].filter((x) => nodes.has(x)).map((x) => ({ id: x, name: nodes.get(x).name, os: 'win', has: true })).concat(extra);
  const ctx = {
    id: manifest.id, version: manifest.version, dir: ROOT,
    system: { os: 'win', mesh: true, version: '3.3.4', api: 1, id: () => id, name: () => name, language: () => 'en' },
    can: (c) => caps.includes(c),
    log: () => {},
    dataDir: () => { fs.mkdirSync(dd, { recursive: true }); return dd; },
    settings: () => ({}), save: () => {}, onSettings: () => {},
    handle: (op, fn) => r.handlers.set(op, async (...a) => fn(...a)),
    page: () => {}, refresh: () => { r.refreshes += 1; },
    state: (fn) => { r.stateFn = fn; }, t: (s) => s,
    every: (ms, fn) => { const h = setInterval(fn, ms); r.timers.add(h); return () => { clearInterval(h); r.timers.delete(h); }; },
    after: (ms, fn) => { const h = setTimeout(() => { r.timers.delete(h); fn(); }, ms); r.timers.add(h); return () => { clearTimeout(h); r.timers.delete(h); }; },
    onStop: (fn) => r.stops.push(fn),
    deviceName: (x) => (nodes.get(x) || {}).name || '',
    peer: {
      devices,
      on: (op, fn) => r.peerOn.set(op, fn),
      onChange: (fn) => r.change.push(fn),
      allowed: (x) => !r.no.has(x),
      send: (to, op, data) => {
        const targets = to === '*' ? devices().filter((d) => d.has).map((d) => d.id) : [to];
        for (const t of targets) setImmediate(() => { try { deliver(t, op, data); } catch (_) { /* gone */ } });
        return targets.length;
      },
      ask: async (to, op, data) => { await wait(1); return deliver(to, op, data); },
    },
  };
  if (caps.includes('open')) ctx.open = async (u) => { r.opened.push(u); };
  if (caps.includes('clipboard')) ctx.clipboard = { read: async () => r.clip, write: async (t) => { r.clip = t; } };
  r.call = (op, a) => { const h = r.handlers.get(op); if (!h) throw new Error('no ' + op); return h(a); };
  r.state = () => JSON.parse(JSON.stringify(r.stateFn()));
  r.stop = () => { for (const fn of r.stops) fn(); for (const h of r.timers) { clearInterval(h); clearTimeout(h); } r.timers.clear(); };
  nodes.set(id, { ctx, r, name });
  return { ctx, r };
}
function link(a, b) { nodes.get(a).r.links.add(b); nodes.get(b).r.links.add(a); for (const x of [a, b]) for (const fn of nodes.get(x).r.change) fn(); }

(async () => {
  // ---- two computers: a note made on one shows on the other ----
  const A = fakeCtx('pc-a', 'Office PC', { extra: [{ id: 'mac-x', name: 'MacBook Air', os: 'mac', has: false }, { id: 'ph', name: 'Pixel', os: 'android', has: false }] });
  const B = fakeCtx('pc-b', 'Laptop');
  await plugin.activate(A.ctx);
  await plugin.activate(B.ctx);
  link('pc-a', 'pc-b');
  await wait(30);

  const n1 = await A.r.call('new', {});
  assert.ok(n1.id && n1.title === 'Note 1', 'new note');
  assert.strictEqual(n1.snippet, '', 'empty snippet');
  await wait(30);
  assert.deepStrictEqual(B.r.state().notes.map((n) => n.id), [n1.id], 'the other computer has the note');
  assert.deepStrictEqual(A.r.state().shared, ['Laptop'], 'state names who it’s shared with');
  assert.deepStrictEqual(A.r.state().off, ['MacBook Air'], 'state names computers where it’s off, not phones');
  assert.strictEqual(A.r.state().me, 'Office PC', 'state names this computer');
  assert.strictEqual(typeof A.r.state().syncing, 'boolean', 'state says whether it’s syncing');
  assert.deepStrictEqual(A.r.state().prefs, { font: 'mono', size: 14, wrap: true, sort: 'edited' }, 'default view');

  await A.r.call('save', { id: n1.id, text: 'hello\n  world', title: 'Groceries' });
  await wait(30);
  const nb = await B.r.call('get', { id: n1.id });
  assert.strictEqual(nb.text, 'hello\n  world', 'text synced');
  assert.strictEqual(nb.title, 'Groceries', 'title synced');
  assert.strictEqual(nb.byName, 'Office PC', 'says who edited');
  assert.ok(nb.createdAt > 0, 'get gives when it was made');
  assert.strictEqual(B.r.state().notes[0].snippet, 'hello world', 'snippet on one line');
  await B.r.call('save', { id: n1.id, text: 'eggs' });
  await wait(30);
  assert.strictEqual((await A.r.call('get', { id: n1.id })).text, 'eggs', 'edit from the other side');
  assert.ok(A.r.state().notes[0].updatedAt >= nb.updatedAt, 'state shows the newer edit');

  // older or bad copies from another computer are refused
  const putA = A.r.peerOn.get('put');
  assert.strictEqual(putA({ id: n1.id, title: 'Old', text: 'old', updatedAt: 5, createdAt: 1, by: 'zz' }, 'pc-b').ok, false, 'older ignored');
  assert.strictEqual(putA({ id: '../x', title: 'x', text: 'x', updatedAt: Date.now() + 5000 }, 'pc-b').ok, false, 'bad id refused');
  assert.strictEqual(putA({ id: 'abc', title: 'x', text: 5, updatedAt: Date.now() }, 'pc-b').ok, false, 'bad text refused');
  assert.strictEqual(putA(null, 'pc-b').ok, false, 'nothing refused');

  // bad input from the page
  await assert.rejects(() => A.r.call('save', { id: n1.id, text: 'x'.repeat(300000) }), /too long/, 'too long refused');
  await assert.rejects(() => A.r.call('save', { id: n1.id, text: 42 }), /must be text/, 'text must be text');
  await assert.rejects(() => A.r.call('get', {}), /isn’t there/, 'get without an id');
  await assert.rejects(() => A.r.call('get', null), /isn’t there/, 'get with nothing');
  await assert.rejects(() => A.r.call('new', { text: {} }), /must be text/, 'new with bad text');
  await assert.rejects(() => A.r.call('duplicate', { id: 'nope' }), /isn’t there/, 'duplicate a missing note');
  assert.strictEqual((await A.r.call('get', { id: n1.id })).text, 'eggs', 'nothing changed by bad input');

  // copy and export
  const n2 = await A.r.call('new', { title: 'My: notes?', text: 'second tab' });
  assert.strictEqual(n2.len, 10, 'new with text');
  assert.deepStrictEqual(await A.r.call('copy', { id: n2.id }), { copied: 10 }, 'copy');
  assert.strictEqual(A.r.clip, 'second tab', 'copied text');
  const ex = await A.r.call('export', { id: n2.id });
  assert.strictEqual(path.basename(ex.file), 'My_ notes_.txt', 'safe file name');
  assert.strictEqual(fs.readFileSync(ex.file, 'utf8'), 'second tab', 'exported text');
  assert.ok(ex.file.startsWith(A.ctx.dataDir()), 'export inside its data folder');
  assert.ok(A.r.opened.some((p) => p.endsWith('exports')), 'exports folder opened');

  // search: titles and the whole text, any case; nothing asked: every note
  assert.deepStrictEqual(await A.r.call('search', { q: 'SECOND' }), [n2.id], 'search the text');
  assert.deepStrictEqual(await A.r.call('search', { q: 'grocer' }), [n1.id], 'search the title');
  assert.deepStrictEqual(await A.r.call('search', { q: 'zzz' }), [], 'no match');
  assert.deepStrictEqual((await A.r.call('search', {})).length, 2, 'empty search: all');
  assert.deepStrictEqual((await A.r.call('search', null)).length, 2, 'no args: all');

  // duplicate: a new note with the same text, on every computer
  const dup = await A.r.call('duplicate', { id: n2.id });
  assert.ok(dup.id !== n2.id && dup.title === 'My: notes? (copy)', 'duplicate title');
  await wait(30);
  assert.strictEqual((await B.r.call('get', { id: dup.id })).text, 'second tab', 'duplicate synced');
  await A.r.call('delete', { id: dup.id });

  // view choices: checked, kept per computer, not sent
  assert.deepStrictEqual(await A.r.call('prefs', { size: 99, font: 'sans', wrap: false, sort: 'title', junk: 1 }), { font: 'sans', size: 22, wrap: false, sort: 'title' }, 'prefs clamped');
  assert.deepStrictEqual(await A.r.call('prefs', { font: 'comic', sort: 'x', size: 'big' }), { font: 'sans', size: 22, wrap: false, sort: 'title' }, 'bad prefs ignored');
  assert.deepStrictEqual(await A.r.call('prefs', null), { font: 'sans', size: 22, wrap: false, sort: 'title' }, 'no prefs: unchanged');
  assert.strictEqual(A.r.state().prefs.size, 22, 'state has the prefs');
  assert.strictEqual(B.r.state().prefs.size, 14, 'the other computer keeps its own');

  // clear (an empty save) and delete reach every computer; a deleted note stays gone
  await A.r.call('save', { id: n2.id, text: '' });
  await wait(30);
  assert.strictEqual((await B.r.call('get', { id: n2.id })).text, '', 'cleared everywhere');
  const before = B.r.peerOn.get('get')({ id: n2.id });
  await A.r.call('delete', { id: n2.id });
  await wait(30);
  assert.ok(!B.r.state().notes.some((n) => n.id === n2.id), 'deleted on the other computer');
  assert.strictEqual(B.r.peerOn.get('put')(before, 'pc-c').ok, false, 'an old copy can’t bring it back');
  await assert.rejects(() => A.r.call('copy', { id: n2.id }), /isn’t there/, 'acting on a deleted note says why');
  await assert.rejects(() => A.r.call('delete', { id: n2.id }), /isn’t there/, 'twice: not there');

  // ---- not allowed here: nothing goes there either, and allowed again it catches up ----
  A.r.no.add('pc-b');
  await A.r.call('save', { id: n1.id, text: 'private' });
  await wait(30);
  assert.strictEqual((await B.r.call('get', { id: n1.id })).text, 'eggs', 'not sent');
  assert.deepStrictEqual(A.r.state().shared, [], 'nor named as shared with');
  for (const fn of A.r.change) fn();
  A.r.no.clear();
  await A.r.call('save', { id: n1.id, text: 'eggs' });
  for (const fn of A.r.change) fn();
  await wait(30);
  assert.strictEqual((await B.r.call('get', { id: n1.id })).updatedAt, (await A.r.call('get', { id: n1.id })).updatedAt, 'caught up');

  // ---- a computer that was away catches up both ways ----
  const C = fakeCtx('pc-c', 'MacBook');
  await plugin.activate(C.ctx);
  const nc = await C.r.call('new', {});
  link('pc-c', 'pc-a');
  await wait(60);
  assert.deepStrictEqual(C.r.state().notes.map((n) => n.id).sort(), [n1.id, nc.id].sort(), 'C got A’s notes, not the deleted ones');
  assert.ok(A.r.state().notes.some((n) => n.id === nc.id), 'A got C’s note');
  assert.strictEqual(A.r.state().syncing, false, 'done syncing');

  // ---- missing clipboard ----
  {
    const D = fakeCtx('pc-d', 'Spare', { caps: ['peer'] });
    await plugin.activate(D.ctx);
    const d = await D.r.call('new', {});
    assert.strictEqual(D.r.state().clipboard, false, 'page told there’s no clipboard');
    await assert.rejects(() => D.r.call('copy', { id: d.id }), /Select the text/, 'says what to do');
    assert.ok(fs.existsSync((await D.r.call('export', { id: d.id })).file), 'exported, though the folder can’t be opened');
    D.r.stop();
  }

  // ---- stop: timers gone, notes and view kept on disk ----
  A.r.stop();
  assert.strictEqual(A.r.timers.size, 0, 'no timer left');
  const A2 = fakeCtx('pc-a', 'Office PC', { dataDir: path.join(tmpRoot, 'pc-a') });
  await plugin.activate(A2.ctx);
  assert.strictEqual((await A2.r.call('get', { id: n1.id })).text, 'eggs', 'notes kept on disk');
  assert.strictEqual(A2.r.state().prefs.font, 'sans', 'view kept on disk');
  A2.r.stop(); B.r.stop(); C.r.stop();

  // 1.0.0's file (with its old token) still loads
  const old = path.join(tmpRoot, 'pc-old');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'notes.json'), JSON.stringify({ v: 1, token: 'a'.repeat(48), docs: { abc123: { id: 'abc123', title: 'Kept', text: 'from v1', createdAt: 1, updatedAt: 2, by: 'x', byName: 'X', deleted: false } } }));
  fs.writeFileSync(path.join(old, 'prefs.json'), '{broken');
  const O = fakeCtx('pc-old', 'Old', { dataDir: old });
  await plugin.activate(O.ctx);
  assert.strictEqual((await O.r.call('get', { id: 'abc123' })).text, 'from v1', 'notes from 1.0.0 kept');
  assert.strictEqual(O.r.state().prefs.size, 14, 'a broken view file: defaults');
  O.r.stop();

  // a broken file is kept aside, not lost
  const bad = path.join(tmpRoot, 'pc-e');
  fs.mkdirSync(bad, { recursive: true });
  fs.writeFileSync(path.join(bad, 'notes.json'), '{broken');
  const E = fakeCtx('pc-e', 'E', { dataDir: bad });
  await plugin.activate(E.ctx);
  E.r.stop();
  assert.ok(fs.readdirSync(bad).some((f) => f.startsWith('notes.unreadable-')), 'broken file kept aside');

  // one that can't even be moved aside isn't written over
  const stuck = path.join(tmpRoot, 'pc-g');
  fs.mkdirSync(path.join(stuck, 'notes.json', 'x'), { recursive: true }); // it can't be read as a file…
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('no'); };                         // …nor moved
  const G = fakeCtx('pc-g', 'G', { dataDir: stuck });
  try { assert.throws(() => plugin.activate(G.ctx), /no/); } finally { fs.renameSync = rename; }
  assert.strictEqual(G.r.stops.length, 0, 'nothing is saved when it stops');

  // ---- a computer that doesn't let us, and one that doesn't answer ----
  const H = fakeCtx('pc-h', 'H'), I = fakeCtx('pc-i', 'I');
  let why = 'not allowed', asked = 0;
  const waits = [];
  const after = H.ctx.after;
  H.ctx.after = (ms, fn) => { if (ms === 30000) { waits.push(fn); return () => {}; } return after(ms, fn); };
  H.ctx.peer.ask = async () => { asked += 1; throw new Error(why); };
  await plugin.activate(H.ctx);
  await plugin.activate(I.ctx);
  link('pc-h', 'pc-i');
  await wait(20);
  assert.deepStrictEqual([asked > 0, waits.length], [true, 0], 'not allowed: not asked again soon');
  why = 'no answer';
  for (const fn of H.r.change) fn();
  await wait(20);
  assert.strictEqual(waits.length, 1, 'no answer: tried again later');
  const before2 = asked;
  waits[0]();
  await wait(20);
  assert.ok(asked > before2);
  H.r.stop(); I.r.stop();

  // ---- its page: every op it calls exists, every id is there, no network, storage, dialogs or HTML strings ----
  const at = path.join(ROOT, 'ui');
  const html = fs.readFileSync(path.join(at, 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(at, m[1])), 'file ' + m[1]);
  const app = fs.readFileSync(path.join(at, 'app.js'), 'utf8');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|confirm|alert)\s*\(|localStorage|innerHTML/.test(app), 'no network, storage, dialogs or HTML strings in the page');
  for (const m of app.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${m[1]}"`), `#${m[1]} is in page.html`);
  for (const m of html.matchAll(/<button[^>]*>/g)) assert.ok(/aria-label=|>[^<]/.test(m[0] + html.slice(m.index + m[0].length, m.index + m[0].length + 3)) , 'button labelled: ' + m[0]);
  const F = fakeCtx('pc-f', 'F');
  await plugin.activate(F.ctx);
  assert.ok(!/innerHTML|insertAdjacentHTML|execCommand\('insert/.test(fs.readFileSync(path.join(at, 'editor.js'), 'utf8')), 'the editor builds no HTML');
  const used = [...app.matchAll(/call\('([\w.-]+)'/g)].map((m) => m[1]);
  for (const op of ['get', 'save', 'new', 'delete', 'copy', 'export', 'search', 'duplicate', 'prefs']) assert.ok(used.includes(op), `page uses "${op}"`);
  for (const op of used) assert.ok(F.r.handlers.has(op), `op "${op}" has a ctx.handle`);
  // Other plugins here: Notchie reads the notes, writes in them, and hears when one changes. Off, it isn't there.
  const NAME = Symbol.for('twindesk.shared-notepad'), notes = globalThis[NAME];
  assert.strictEqual(notes.v, 1);
  let heard = 0;
  const off = notes.on(() => { heard++; }), made = notes.create('From Notchie', 'one');
  notes.change(made, 'one and two');
  assert.deepStrictEqual(notes.list().filter((x) => x.id === made).map((x) => [x.title, x.text]), [['From Notchie', 'one and two']]);
  notes.remove(made); assert.ok(!notes.list().some((x) => x.id === made)); assert.strictEqual(heard, 3);
  off(); notes.create('', 'x'); assert.strictEqual(heard, 3);
  // One that listens anew each time it is told is told once a change, not for ever.
  let again = 0, stop = null;
  const anew = () => { if (++again > 50) process.exit(1); stop(); stop = notes.on(anew); };
  stop = notes.on(anew); const named = notes.create('Buy f', 'Buy f'); assert.strictEqual(again, 1); stop();
  const title = () => notes.list().find((x) => x.id === named).title;
  notes.change(named, 'Buy film\nand bread'); assert.strictEqual(title(), 'Buy film', 'named by its first line');
  await F.r.call('save', { id: named, title: 'Shop' }); notes.change(named, 'Milk'); assert.strictEqual(title(), 'Shop', 'a name of its own stays');
  F.r.stop();
  assert.strictEqual(globalThis[NAME], undefined);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log(manifest.id + ': ok');
})().catch((e) => { console.error(e); try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (_) { /* */ } process.exit(1); });
