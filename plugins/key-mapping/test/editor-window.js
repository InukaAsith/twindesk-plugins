// TwinDesk plugins. GPL-3.0, see LICENSE.
// The plugin in TwinDesk's real phone window with a made-up phone picture: the editor used with a mouse and keys, a scheme
// saved and played, and the ways a finger could stay. In a temporary folder; no phone, nothing of the person's.
// Run: APP=<TwinDesk checkout> <electron> plugins/key-mapping/test/editor-window.js [windows|linux|mac]   (SHOTS=<dir>: pictures)
'use strict';
if (!process.versions.electron) { console.log('editor-window: run with Electron'); return; }
const { app, BrowserWindow } = require('electron');
for (const n of ['uncaughtException', 'unhandledRejection']) process.on(n, (e) => { console.error(e); app.exit(1); }); // never Electron's dialog on the person's screen
const assert = require('assert');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = process.env.APP;
const mode = process.argv.find((a) => /^(windows|linux|mac)$/.test(a)) || 'windows';
const { PluginHost } = require(path.join(APP, 'shared/plugin-host.js'));
const { PhoneWindows } = require(path.join(APP, 'shared/plugin-phonewindow.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-keymap-win-'));
app.setPath('userData', path.join(tmp, 'user'));
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
setTimeout(() => { console.error('editor-window timed out'); app.exit(1); }, 90000);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v) return v; if (Date.now() > end) throw new Error(`never: ${what}`); await delay(30); } };

async function main() {
  const dir = path.join(tmp, 'plugins');
  fs.cpSync(path.join(__dirname, '..'), path.join(dir, 'key-mapping'), { recursive: true });
  const input = [], logs = [];
  const views = Object.assign(new EventEmitter(), { views: new Map(), activeApp: '', _input: (v, m) => input.push(m) });
  const S = { el: require('electron'), units: () => [{ id: 'p', views }], phoneIds: () => ['p'], onUp: () => () => {}, hear: () => () => {}, log: (x) => logs.push(x) };
  const pw = new PhoneWindows(S);
  const saved = {};
  const host = new PluginHost({ system: 'win', version: '3.4.0', dir, dataDir: path.join(tmp, 'data'), log: (...x) => logs.push(x.join(' ')), push: () => {},
    store: { settings: (id) => saved[id], saveSettings: (id, v) => { saved[id] = v; }, secret: () => '', saveSecret() {} }, services: { v2: (cap, h) => (cap === 'phonewindow' ? pw.api(h) : null) } });

  const win = new BrowserWindow({ show: false, width: 1240, height: 512, useContentSize: true, frame: false, webPreferences: { preload: path.join(APP, mode, 'preload-phoneview.js'), contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (/Uncaught|Refused|TypeError/.test(e.message)) errors.push(e.message); });
  await win.loadFile(path.join(APP, mode, 'phoneview.html'), { query: { kind: 'app', title: 'Game' } });
  win.webContents.on('ipc-message', (_e, ch, m) => { if (ch === 'phoneview:in') views._input(null, { ...m, own: true }); });
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const picture = async (w, h) => {
    await js(`(() => { document.getElementById('status').hidden = true; document.getElementById('status').style.display = 'none'; const c = document.getElementById('screen'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d');
      const s = g.createLinearGradient(0, 0, 0, ${h}); s.addColorStop(0, '#5b86a8'); s.addColorStop(0.55, '#a9b8a0'); s.addColorStop(0.56, '#5d6b45'); s.addColorStop(1, '#38452c'); g.fillStyle = s; g.fillRect(0, 0, ${w}, ${h});
      g.fillStyle = 'rgba(255,255,255,.25)'; for (const [x, y, r] of [[.15,.72,.16],[.86,.62,.09],[.94,.72,.06],[.9,.9,.06],[.93,.45,.05],[.72,.9,.05]]) { g.beginPath(); g.arc(x*${w}, y*${h}, r*${Math.min(w, h)}, 0, 7); g.fill(); } })()`);
    v.size = { width: w, height: h };
    win.webContents.send('phoneview:size', v.size); views.emit('size', v);
    await delay(120);
  };
  const v = { id: 5, kind: 'app', app: 'com.example.game', title: 'Game', win, size: null };
  await picture(2400, 1080);
  views.views.set(5, v);
  assert.deepStrictEqual(host.run('key-mapping'), { ok: true });
  const wc = win.webContents;
  wc.focus();
  const q = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), text: e.textContent }; })()`);
  const find = (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent === ${JSON.stringify(text)} || x.title === ${JSON.stringify(text)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) }; })()`);
  const mouse = (type, x, y, button = 'left', o = {}) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1, ...o });
  const press = async (p, button) => { mouse('mouseMove', p.cx, p.cy); mouse('mouseDown', p.cx, p.cy, button); mouse('mouseUp', p.cx, p.cy, button); await delay(60); };
  const click = async (sel, text) => { await press(await until(`${sel} ${text}`, () => find(sel, text))); };
  const drag = async (a, b) => { mouse('mouseMove', a.cx, a.cy); mouse('mouseDown', a.cx, a.cy); for (let i = 1; i <= 5; i++) { mouse('mouseMove', a.cx + ((b.cx - a.cx) * i) / 5, a.cy + ((b.cy - a.cy) * i) / 5, 'left', { modifiers: ['leftButtonDown'] }); await delay(15); } mouse('mouseUp', b.cx, b.cy); await delay(80); };
  const key = async (keyCode, modifiers = [], hold = 0) => { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (hold) await delay(hold); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await delay(40); };
  const shot = async (name, w = win) => { if (process.env.SHOTS) { await delay(200); fs.writeFileSync(path.join(process.env.SHOTS, `keymap-${name}.png`), (await w.webContents.capturePage()).toPNG()); } };
  const touches = () => input.filter((m) => m.t === 'touch' && !m.own).map((m) => [m.action, m.pointer, Math.round((m.x / v.size.width) * 100) / 100, Math.round((m.y / v.size.height) * 100) / 100]);
  const items = () => js("[...document.querySelectorAll('.tdkm-item')].map((x) => x.getAttribute('aria-label'))");
  const file = (n) => JSON.parse(fs.readFileSync(path.join(tmp, 'data/key-mapping/schemes', `${n}.json`), 'utf8'));

  // ---- opened by its button ----
  assert.strictEqual(await q('.tdkm-over'), null);
  await click('.ctl', 'Key mapping');
  await until('the editor', () => q('.tdkm-panel'));
  await shot('1-first');
  const before = await js("(() => { const s = document.getElementById('stage'); return [s.clientWidth, s.clientHeight]; })()");
  const pic = await q('#screen'), side = await q('.tdkm-panel');
  assert.ok(pic.x + pic.w <= side.x + 1, 'the picture is beside the panel');
  assert.ok(Math.abs(pic.w / pic.h - 2400 / 1080) < 0.05, 'in its own shape');
  assert.ok(!input.some((m) => m.t === 'resize' && m.cw !== before[0]), 'the app’s window isn’t told of another size');

  // ---- from nothing: a tap dragged on, its key pressed ----
  await click('.tdkm-starts .tdkm-btn', 'Empty');
  await until('the kinds', () => q('.tdkm-tile'));
  const o = await q('.tdkm-over');
  const spot = (x, y) => ({ cx: o.x + o.w * x, cy: o.y + o.h * y });
  await drag(await find('.tdkm-tile', 'A finger there while you hold the key'), spot(0.8, 0.6));
  assert.deepStrictEqual(await items(), ['Tap spot, no key yet']);
  input.length = 0;
  await key('E');
  assert.deepStrictEqual(await items(), ['Tap spot: E']);
  await key('L', [], 0); assert.deepStrictEqual(await items(), ['Tap spot: L']);
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'L' }); wc.sendInputEvent({ type: 'keyDown', keyCode: '6' }); await delay(30); wc.sendInputEvent({ type: 'keyUp', keyCode: '6' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'L' }); await delay(40);
  assert.deepStrictEqual(await items(), ['Tap spot: L + 6']);
  await key('Z', ['control']); assert.deepStrictEqual(await items(), ['Tap spot: L']);
  await key('Y', ['control']); assert.deepStrictEqual(await items(), ['Tap spot: L + 6']);
  assert.ok(!input.some((m) => m.t === 'key' || m.t === 'touch'), 'nothing of it reaches the phone');

  // ---- moved, made bigger, duplicated by the menu, deleted ----
  await drag(await find('.tdkm-tile', 'A movement stick') || (await key('Escape'), await until('the kinds again', () => find('.tdkm-tile', 'A movement stick'))), spot(0.2, 0.6));
  assert.strictEqual((await items())[1], 'D-pad: W, A, S, D');
  const h = await q('.tdkm-handle');
  await drag(h, { cx: h.cx + 20, cy: h.cy - 20 });
  await drag(await q('.tdkm-item.on .tdkm-mid'), spot(0.25, 0.65));
  await shot('2-dpad');
  await press(await q('.tdkm-item.tap .tdkm-chip'), 'right');
  await until('its menu', () => q('.tdkm-menu'));
  await shot('3-menu');
  await click('.tdkm-menu .tdkm-btn', 'Duplicate');
  assert.strictEqual((await items()).length, 3);
  assert.ok(/L \+ 6 is used twice/.test((await q('.tdkm-warn')).text) && (await js("document.querySelectorAll('.tdkm-chip.twice').length")) === 2);
  // A mouse button for it, asked for.
  await press(await q('.tdkm-key'));
  await until('listening', () => q('.tdkm-key.hear'));
  await press(spot(0.5, 0.2), 'right');
  assert.strictEqual((await items())[2], 'Tap spot: Right click');
  await key('Right', ['shift']);
  // Typing in the panel is typing there.
  await js("(() => { const n = document.querySelector('.tdkm-opts input, .tdkm-opts select'); n.focus(); })()");
  await key('Delete'); assert.strictEqual((await items()).length, 3);
  await click('.tdkm-btn', 'Save');
  await until('saved', async () => file('my-keys').landscape.length === 3);
  const kept = file('my-keys').landscape;
  assert.ok(Math.abs(kept[0].x - 0.8) < 0.01 && kept[0].key === 'KeyL+Digit6' && Math.abs(kept[1].x - 0.25) < 0.02 && kept[1].r > 0.2 && kept[2].key === 'Mouse2', JSON.stringify(kept.map((c) => [c.x, c.r, c.key])));

  // ---- something not saved is asked about ----
  await press(await q('.tdkm-item.tap .tdkm-chip')); await key('Down');
  await click('.tdkm-ib', 'Close (Esc)');
  await until('the question', () => q('.tdkm-ask')); await shot('4-ask');
  await click('.tdkm-ask .tdkm-btn', 'Discard');
  await until('closed', async () => !(await q('.tdkm-panel')));
  assert.strictEqual(await js("document.getElementById('stage').style.transform"), '');
  assert.strictEqual(file('my-keys').landscape[0].y, kept[0].y);

  // ---- it plays ----
  await until('the keys on the picture', () => q('.tdkm-keys span'));
  await shot('5-playing');
  input.length = 0;
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'W' }); await delay(60); await key('Q'); wc.sendInputEvent({ type: 'keyUp', keyCode: 'W' }); await delay(80);
  let t = touches();
  assert.deepStrictEqual([t[0][0], t[0][1], t[1][0], t[t.length - 1][0]], [0, 9, 2, 1], JSON.stringify(t));
  assert.ok(input.some((m) => m.t === 'key' && m.code === 'KeyQ') && !input.some((m) => m.code === 'KeyW'), 'Q isn’t mapped: the phone’s');
  // Right button pressed on the picture and let go over the title bar.
  input.length = 0;
  const g = await q('#screen');
  mouse('mouseMove', g.cx, g.cy); mouse('mouseDown', g.cx, g.cy, 'right', { modifiers: ['rightButtonDown'] }); await delay(60);
  mouse('mouseMove', 200, 10, 'right', { modifiers: ['rightButtonDown'] }); mouse('mouseUp', 200, 10, 'right'); await delay(80);
  assert.deepStrictEqual(touches().map((x) => x[0]), [0, 1], 'let go over the bar: no finger stays');
  // Two buttons at once.
  input.length = 0;
  mouse('mouseDown', g.cx, g.cy, 'left', { modifiers: ['leftButtonDown'] }); mouse('mouseDown', g.cx, g.cy, 'right', { modifiers: ['leftButtonDown', 'rightButtonDown'] }); await delay(60);
  mouse('mouseUp', g.cx, g.cy, 'left', { modifiers: ['rightButtonDown'] }); await delay(60); mouse('mouseUp', g.cx, g.cy, 'right'); await delay(80);
  t = touches(); assert.ok(t.filter((x) => x[0] === 0).length === 2 && t.filter((x) => x[0] === 1).length === 2, JSON.stringify(t));
  assert.ok(!input.some((m) => m.own && m.t === 'nav'), 'no Back from the mapped right button');
  // To typing and back.
  await key('`'); input.length = 0; await key('W');
  assert.ok(input.some((m) => m.t === 'key' && m.code === 'KeyW') && !touches().length, 'typing');
  await key('`'); input.length = 0; await key('W'); assert.ok(touches().length, 'playing');

  // ---- held while the picture turns, the app changes, the plugin stops ----
  const up = () => { const d = new Set(); for (const [a, id] of touches()) if (a === 0) d.add(id); else if (a === 1) d.delete(id); return d.size === 0; };
  const held = async (what, fn) => { input.length = 0; wc.sendInputEvent({ type: 'keyDown', keyCode: 'D' }); await until(`${what}: pressed`, () => touches().length); await fn(); await until(`${what}: lifted`, up); wc.sendInputEvent({ type: 'keyUp', keyCode: 'D' }); await delay(60); };
  await held('turned', () => picture(1080, 2400));
  await picture(2400, 1080);
  await held('another app', async () => { v.app = 'com.other'; views.emit('change'); });
  await until('nothing on the picture', async () => !(await q('.tdkm-keys')));
  v.app = 'com.example.game'; views.emit('change'); await until('back', () => q('.tdkm-keys span'));

  // ---- opened and closed at once: nothing stays behind ----
  for (let i = 0; i < 6; i++) { v.app = i % 2 ? 'com.example.game' : 'com.other'; views.emit('change'); }
  v.app = 'com.other'; views.emit('change'); await delay(300);
  assert.strictEqual(await js("document.querySelectorAll('.tdkm-keys').length"), 0);
  input.length = 0; await key('W'); assert.ok(input.some((m) => m.t === 'key' && m.code === 'KeyW'), 'the window’s own keys');

  // ---- a template, all kinds, a small upright window ----
  await click('.ctl', 'Key mapping'); await until('the editor', () => q('.tdkm-starts'));
  await click('.tdkm-starts .tdkm-btn', 'Shooter'); await until('its controls', async () => (await items()).length === 15);
  await shot('6-shooter');
  await press(await q('.tdkm-item.aim .tdkm-mid')); await shot('7-aim');
  const all = Object.keys(require('../lib/model.js').KINDS);
  await key('Escape');
  for (const [i, type] of all.entries()) { await js(`document.querySelectorAll('.tdkm-tile')[${i}].click()`); await delay(30); await key('Escape'); }
  assert.strictEqual((await items()).length, 15 + all.length);
  if (await js('document.hasFocus()')) await js("document.querySelector('.tdkm-item.script').focus()"); else { console.log('(no window focus here: chosen with the mouse)'); await press(await q('.tdkm-item.script .tdkm-chip')); } await delay(60); await click('.tdkm-btn', 'Add a step'); await shot('8-script');
  await click('.tdkm-btn', 'Save'); await until('saved', async () => file('shooter').landscape.length === 15 + all.length);
  win.setContentSize(420, 860); await picture(1080, 2100); await delay(250); await shot('9-upright');
  const low = await q('.tdkm-panel'), pic2 = await q('#screen'); assert.ok(pic2.y + pic2.h <= low.y + 1, 'the panel is under the picture');
  host.stop('key-mapping'); await delay(150);
  assert.strictEqual(await js("document.querySelectorAll('[class^=tdkm]').length + document.querySelectorAll('.ctl[title=\"Key mapping\"]').length"), 0, 'stopped: nothing left');
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(logs.filter((x) => /phone window:|Error/.test(x)), []);
  console.log(`editor-window (${mode}): ok`);
  app.exit(0);
}
app.whenReady().then(main).catch((e) => { console.error(e); app.exit(1); });
