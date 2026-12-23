// TwinDesk plugins. GPL-3.0, see LICENSE.
// Files of schemes: what is accepted, what is refused and why, NectarLink's, and the folder they are kept in; then main.js
// in TwinDesk's real plugin host with made-up phone windows. Run: APP=<TwinDesk checkout> node plugins/key-mapping/test/model.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const K = require('../lib/keys.js');
const M = require('../lib/model.js');
const { Store } = require('../lib/store.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-keymap-'));
const base = (o) => ({ format: M.FORMAT, version: 1, name: 'X', ...o });
const no = (v, re) => assert.throws(() => M.parse(typeof v === 'string' ? v : JSON.stringify(v)), (e) => { assert.match(e.message, re); return true; });

// ---- keys ----
for (const k of ['KeyE', 'Ctrl+Digit1', 'KeyL+Digit6', 'Mouse2', 'WheelUp', 'Ctrl+WheelDown', 'Pad0', 'PadLUp', 'ShiftLeft']) assert.strictEqual(K.key(k), k);
for (const k of ['', 'E', 'KeyE+', 'KeyE+KeyE', 'WheelUp+KeyE', 'KeyA+KeyB+KeyC+KeyD', '__proto__', 'constructor', 'toString', 5, null, {}, 'Pad99']) assert.strictEqual(K.key(k), null, String(k));
assert.strictEqual(K.label('Ctrl+Digit1'), 'Ctrl + 1');
assert.ok(K.board('KeyE') && !K.board('Mouse0') && !K.board('Pad1') && !K.board('Ctrl') && !K.board('Ctrl+KeyE'));

// ---- schemes ----
const full = base({ app: 'com.example.game', note: 'n', landscape: Object.keys(M.KINDS).map((type) => ({ type, x: 0.5, y: 0.5 })) });
const s = M.parse(JSON.stringify(full));
assert.deepStrictEqual(M.parse(M.write(s)), s, 'the same after a round');
assert.strictEqual(s.landscape.length, 13);
for (const c of s.landscape) for (const f of M.KINDS[c.type].fields) assert.ok(c[f.k] !== undefined);
assert.strictEqual(M.parse('\ufeff' + JSON.stringify(full)).name, 'X');
no('nope', /isn’t a key mapping/); no('[]', /isn’t/); no('null', /isn’t/); no({}, /isn’t/); no(base({ version: 2 }), /newer version/); no(base({ version: 'a' }), /version/);
no(base({ name: '' }), /name/); no(base({ app: '../../x' }), /app/); no(base({ landscape: {} }), /landscape: a list/);
no(base({ landscape: Array(121).fill({ type: 'tap', x: 0, y: 0 }) }), /up to 120/); no('"' + 'x'.repeat(300000) + '"', /too large/);
const ctl = (c, re) => no(base({ portrait: [{ type: 'tap', x: 0.5, y: 0.5 }, c] }), re);
ctl({ type: 'tap', x: 1.2, y: 0.5 }, /portrait\[1\]\.x: a number from 0 to 1/); ctl({ type: 'tap', x: '0.5', y: 0.5 }, /x/); ctl({ type: 'tap', x: null, y: 0 }, /x/);
ctl({ type: 'constructor', x: 0, y: 0 }, /type/); ctl({ type: 'tilt', x: 0, y: 0 }, /type/); ctl({ type: 'tap', x: 0, y: 0, key: 'Nope' }, /key: not a key/); ctl({ type: 'tap', x: 0, y: 0, mode: 'eval' }, /mode/);
ctl({ type: 'repeat', x: 0, y: 0, rate: 1e6 }, /rate: a number from 1 to 25/); ctl({ type: 'dpad', x: 0, y: 0, double: 1 }, /double/); ctl({ type: 'aim', x: 0, y: 0, fireAt: { x: 2, y: 0 } }, /fireAt\.x/); ctl(7, /a control/);
const scr = (steps, re) => ctl({ type: 'script', x: 0, y: 0, steps }, re);
scr([{ do: 'eval', code: 'x' }], /steps\[0\]\.do/); scr([{ do: 'wait', ms: 1e9 }], /ms/); scr([{ do: 'down', x: 0, y: 0, finger: 1.5 }], /finger/); scr([{ do: 'key', key: 'Mouse0' }], /key of the keyboard/); scr(Array(101).fill({ do: 'wait', ms: 1 }), /up to 100/);
const extra = M.parse('{"format":"twindesk-keymap","version":1,"name":"a\\u0000b\\u202e<b>","evil":1,"__proto__":{"x":1},"landscape":[{"type":"tap","x":0.123456,"y":0,"js":"alert(1)"}]}');
assert.deepStrictEqual(Object.keys(extra), ['format', 'version', 'name', 'app', 'note', 'landscape', 'portrait']);
assert.ok(extra.name === 'a b <b>' && !('js' in extra.landscape[0]) && extra.landscape[0].x === 0.1235);

// ---- NectarLink's ----
const nectar = { format: 1, name: 'My game', app: 'com.example.game', orientation: 'landscape', switch_key: 'Backquote', items: [{ type: 'tap', key: 'KeyE', x: 0.82, y: 0.64 }, { type: 'tap', key: 'MouseX1', x: 0.5, y: 0.5 }, { type: 'joystick', x: 0.15, y: 0.72, r: 0.08, keys: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' } }] };
const n = M.parse(JSON.stringify(nectar));
assert.ok(n.app === 'com.example.game' && n.landscape[1].key === 'Mouse3' && n.landscape[2].type === 'dpad' && Math.abs(n.landscape[2].r - 0.1778) < 0.001 && n.portrait.length === 0);
no({ ...nectar, orientation: 'x' }, /orientation/); no({ ...nectar, items: [{ type: 'tap', key: 'KeyE', x: 5, y: 0 }] }, /x/); no({ ...nectar, items: [{ type: 'gun' }] }, /tap or joystick/);

// ---- the folder ----
const st = new Store(path.join(tmp, 'a'));
const a = st.add(M.scheme(base({ name: 'Shooter!' })));
assert.strictEqual(a, 'shooter');
assert.strictEqual(st.add(M.scheme(base({ name: 'Shooter' }))), 'shooter-2');
assert.strictEqual(st.add(M.scheme(base({ name: 'CON' }))), 'con-keys');
assert.strictEqual(st.add(M.scheme(base({ name: '../../etc' }))), 'etc');
assert.strictEqual(st.add(M.scheme(base({ name: '日本' }))), 'keys');
assert.strictEqual(st.of('com.x'), '', 'none until one is picked');
st.choose('com.x', a); st.choose('__proto__', a); st.choose('com.y', 'nope'); st.choose('../x', a);
fs.writeFileSync(path.join(st.dir, 'broken.json'), '{'); fs.writeFileSync(path.join(st.dir, 'mine.json'), JSON.stringify(nectar));
const st2 = new Store(path.join(tmp, 'a'));
assert.ok(st2.of('com.x') === a && st2.of('com.y') === '' && st2.get('mine').name === 'My game' && !st2.get('broken'));
assert.ok(fs.existsSync(path.join(st.dir, 'broken.json')), 'left alone');
const f1 = st2.export(a, tmp), f2 = st2.export(a, tmp);
assert.ok(f1 !== f2 && fs.existsSync(f1));
assert.strictEqual(st2.get(st2.import(f1)).name, 'Shooter! 2');
st2.remove(a); assert.ok(st2.of('com.x') === '' && !fs.existsSync(path.join(st.dir, 'shooter.json')));
assert.throws(() => st2.import(tmp), /isn’t a file/);

// ---- main.js in the real host ----
async function hosted() {
  const app = process.env.APP;
  if (!app) { console.log('model: ok (set APP to a TwinDesk checkout for the plugin itself)'); return; }
  const { PluginHost } = require(path.join(app, 'shared/plugin-host.js'));
  const dir = path.join(tmp, 'plugins');
  fs.cpSync(path.join(__dirname, '..'), path.join(dir, 'key-mapping'), { recursive: true });
  const subs = {}, layers = [], buttons = [];
  let wins = [{ id: 1, device: 'p', kind: 'app', app: 'com.example.game', title: 'Game', width: 1000, height: 500, fingers: 10 }];
  const phoneWindow = {
    on: (name, fn) => { subs[name] = fn; return () => { delete subs[name]; }; }, list: () => wins,
    button: (w, o) => { const b = { w, o, gone: false, remove() { b.gone = true; } }; buttons.push(b); return b; },
    layer: (w, o) => { const l = { w, o, on1: {}, sent: [], gone: false, on(k, fn) { l.on1[k] = fn; }, send: (m) => l.sent.push(m), remove() { if (l.gone) return; l.gone = true; if (l.on1.closed) l.on1.closed(); } }; layers.push(l); return l; },
  };
  const saved = {}, opened = [];
  let picks = [];
  const host = new PluginHost({ system: 'win', version: '3.4.0', dir, dataDir: path.join(tmp, 'data'), log: () => {}, push: () => {},
    store: { settings: (id) => saved[id], saveSettings: (id, v) => { saved[id] = v; }, secret: () => '', saveSecret() {} }, services: { v2: (cap) => (cap === 'phonewindow' ? phoneWindow : null), open: (x) => opened.push(x), pick: async () => picks } });
  const call = async (op, args) => { const r = await host.call('key-mapping', op, args); return r; };
  const ok = async (op, args) => { const r = await call(op, args); assert.ok(r.ok, r.error); return r.value; };
  const live = () => layers.filter((l) => !l.gone);
  const tick = () => new Promise((r) => setTimeout(r, 5));
  assert.deepStrictEqual(host.run('key-mapping'), { ok: true });
  assert.ok(buttons.length === 1 && !layers.length, 'nothing set up: a button, and the window untouched');
  let card = host.surface('key-mapping', 'card', 'keys').cards[0];
  assert.ok(/ban accounts/.test(card.note.text) && card.rows[0].switch && card.rows.some((r) => r.select && r.select.options.length === 1));

  await ok('edit', { win: { id: 1 } });
  const ed = live()[0];
  assert.ok(ed.o.js === 'ui/editor.js' && ed.o.data.app === 'com.example.game' && ed.o.data.scheme === null);
  structuredClone(ed.o.data);
  const say = async (m) => { ed.on1.message(m); await tick(); return ed.sent[ed.sent.length - 1]; };
  let r = await say({ t: 'new', from: 'shooter' });
  assert.ok(r.scheme.name === 'Shooter' && r.id === 'shooter' && r.scheme.app === 'com.example.game');
  assert.strictEqual(live().length, 1, 'no playing while it is edited');
  r = await say({ t: 'save', id: 'shooter', scheme: { ...r.scheme, landscape: [{ type: 'tap', x: 5, y: 0 }] } });
  assert.ok(r.bad && r.keep && /from 0 to 1/.test(r.say));
  r = await say({ t: 'save', id: 'shooter', scheme: { ...ed.sent[0].scheme, portrait: [{ type: 'tap', key: 'KeyE', x: 0.1, y: 0.1 }] } });
  assert.ok(r.saved && r.scheme.portrait.length === 1);
  r = await say({ t: 'rename', id: 'shooter', name: 'Mine' }); assert.strictEqual(r.scheme.name, 'Mine');
  r = await say({ t: 'copy', id: 'shooter' }); assert.ok(r.id === 'mine-2' && r.list.length === 2);
  r = await say({ t: 'delete', id: 'mine-2' }); assert.ok(r.id === '' && r.scheme === null);
  await say({ t: '__proto__' }); await say(null); await say({ t: 'choose', id: '../../x' });
  r = await say({ t: 'choose', id: 'shooter' }); assert.strictEqual(r.id, 'shooter');
  await say({ t: 'close' });
  assert.ok(live().length === 1 && live()[0].o.js === 'ui/play.js' && live()[0].o.data.chips.portrait[0].text === 'E');
  structuredClone(live()[0].o.data);

  const first = live()[0];
  subs.app({ ...wins[0], app: 'com.other' }); assert.strictEqual(live().length, 0, 'another app: nothing on it');
  subs.app(wins[0]); assert.ok(live().length === 1 && live()[0] !== first, 'its own again');
  await ok('set', { key: 'sens', value: 200 }); assert.strictEqual(live()[0].o.data.prefs.sens, 2);
  assert.ok(!(await call('typeKey', { value: 'Mouse2' })).ok); await ok('typeKey', { value: 'F8' }); assert.strictEqual(live()[0].o.data.prefs.typeLabel, 'F8');
  const phone = { id: 2, device: 'p', kind: 'screen', app: '', title: 'Pixel', width: 500, height: 1000, fingers: 1 };
  wins.push(phone); subs.open(phone); subs.open({ id: 3, kind: 'camera', app: '' }); assert.ok(buttons.length === 2 && live().length === 1);
  await ok('pick', { app: '', value: 'shooter' }); assert.ok(live().length === 2 && live()[1].o.data.fingers === 1);
  wins.pop(); for (const x of [...layers, ...buttons]) if (x.w.id === 2) x.gone = true; subs.close(phone); await ok('folder'); // TwinDesk ends what was in it assert.ok(/schemes$/.test(opened[0]));
  const file = path.join(tmp, 'n.json'); fs.writeFileSync(file, JSON.stringify(nectar)); picks = [file]; await ok('import');
  picks = [path.join(tmp, 'missing.json')]; assert.ok(!(await call('import')).ok);
  card = host.surface('key-mapping', 'card', 'keys').cards[0]; assert.strictEqual(card.list.length, 2);
  await ok('edit', { win: { id: 1 } });
  assert.match((await call('delete', { id: 'shooter' })).error, /Close the editor/);
  host.setSettings('key-mapping', { on: false });
  assert.ok(!live().length && buttons.every((b) => b.gone) && !Object.keys(subs).length, 'off: nothing left');
  host.setSettings('key-mapping', { on: true }); assert.ok(live().length >= 1);
  host.stop('key-mapping'); assert.ok(buttons.every((b) => b.gone) && !live().length && !Object.keys(subs).length, 'stopped: nothing left');
  console.log('model: ok, and the plugin in TwinDesk’s host');
}
hosted().then(() => fs.rmSync(tmp, { recursive: true, force: true }), (e) => { console.error(e); process.exit(1); });
