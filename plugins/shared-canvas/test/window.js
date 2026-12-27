// The page in a real window, used with a real mouse and keyboard: electron test/window.js [folder for pictures]
'use strict';
const { app, BrowserWindow, nativeTheme, ipcMain } = require('electron'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const shots = process.argv.slice(2).find((x) => !x.startsWith('-')), root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-w-'));
app.setPath('userData', path.join(root, 'app'));
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const PRE = path.join(root, 'pre.js');
fs.writeFileSync(PRE, "const {contextBridge:c,ipcRenderer:i}=require('electron');c.exposeInMainWorld('TwinDesk',{call:async(o,a)=>{const r=await i.invoke('call',o,a);if(r.e)throw new Error(r.e);return r.v},onState:(f)=>{i.on('state',(_,s)=>f(s));i.invoke('state').then(f)}})");
app.whenReady().then(async () => {
  const ops = new Map(); let state, win, opened = '';
  const push = () => { if (win && !win.isDestroyed()) win.webContents.send('state', state()); };
  const ctx = { log: (x) => console.log('log', x), dataDir: () => { const d = path.join(root, 'd'); fs.mkdirSync(d, { recursive: true }); return d; }, system: { id: () => 'a', name: () => 'Here', os: 'win' }, after: (ms, fn) => setTimeout(fn, ms), onStop: () => {}, refresh: push, handle: (o, f) => ops.set(o, f), state: (f) => { state = f; }, clipboard: {}, open: async (p) => { opened = p; },
    screen: { capture: async () => ({ data: (await win.webContents.capturePage()).toJPEG(80), width: 900, height: 600 }) }, peer: { devices: () => [{ id: 'b', name: 'Studio', os: 'mac', has: true }], on: () => {}, send: () => {}, ask: async () => ({ boards: [] }), onChange: () => {} } };
  require('../main.js').activate(ctx);
  ops.set('theme', () => null);
  ipcMain.handle('call', async (_, o, a) => { try { return { v: await ops.get(o)(a) }; } catch (e) { return { e: e.message }; } });
  ipcMain.handle('state', () => state());
  win = new BrowserWindow({ width: 1100, height: 760, useContentSize: true, show: false, webPreferences: { preload: PRE, sandbox: true, contextIsolation: true, offscreen: true } });
  const w = win.webContents, js = (c) => w.executeJavaScript(c), bad = [];
  w.on('console-message', (e) => { if (['error', 'warning'].includes(e.level)) bad.push(e.message); });
  const shot = async (n) => { if (shots) { await wait(250); fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${n}.png`), (await w.capturePage()).toPNG()); } };
  const m = (type, x, y, o = {}) => w.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...o });
  const drag = async (pts, o) => { m('mouseMove', ...pts[0]); m('mouseDown', ...pts[0], o); for (const p of pts.slice(1)) { m('mouseMove', ...p, { modifiers: ['leftButtonDown'], ...o }); await wait(6); } m('mouseUp', ...pts[pts.length - 1], o); await wait(40); };
  const key = async (k, modifiers = []) => { w.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers }); if (k.length === 1 && !modifiers.length) w.sendInputEvent({ type: 'char', keyCode: k }); w.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers }); await wait(50); };
  const els = async () => { await wait(300); const id = state().boards[0].id; return (await ops.get('since')({ id, rev: 0 })).els.filter((e) => !e.isDeleted); };
  const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await wait(25); } throw new Error(`never: ${what}`); };
  try {
    await win.loadFile(path.join(__dirname, '../ui/index.html'));
    await until(() => state().boards.length === 1, 'a first board'); await wait(300); await shot('empty');
    const wave = (x, y, n = 40, a = 30) => Array.from({ length: n }, (_, i) => [x + i * 5, y + Math.sin(i / 4) * a]);
    await drag(wave(320, 200)); let l = await els();
    assert.strictEqual(l.length, 1); assert.strictEqual(l[0].type, 'freedraw'); assert.ok(l[0].points.length > 20 && l[0].width > 150);
    await key('r'); await drag([[320, 300], [400, 340], [500, 400]]); await key('o'); await drag([[560, 300], [650, 340], [720, 400]]); await key('d'); await drag([[780, 290], [850, 340], [920, 410]]);
    await key('a'); await drag([[505, 350], [530, 350], [555, 350]]); await key('l'); await drag([[725, 350], [750, 350], [775, 350]]);
    l = await els(); assert.deepStrictEqual(l.map((e) => e.type), ['freedraw', 'rectangle', 'ellipse', 'diamond', 'arrow', 'line']);
    assert.strictEqual(await js("document.querySelector('#tools [aria-pressed=true]').getAttribute('aria-label')"), 'Select', 'back to choosing after a shape');
    // text
    await key('t'); m('mouseDown', 340, 460); m('mouseUp', 340, 460); await wait(80); for (const c of 'Hello') await key(c); await key('Escape');
    l = await els(); const t = l.find((e) => e.type === 'text'); assert.ok(t && t.text.toLowerCase() === 'hello' && t.width > 20, JSON.stringify(t)); await shot('shapes');
    // move, fill, size, turn, undo
    await drag([[320, 350], [350, 380], [360, 390]]); l = await els(); const r = l.find((e) => e.type === 'rectangle'); assert.strictEqual(Math.round(r.width), 180); assert.ok(Math.abs(r.x - l.find((e) => e.type === 'ellipse').x + 200) < 4, `moved by 40: ${r.x}`);
    await js("[...document.querySelectorAll('#style .k')].find((k) => k.textContent === 'Fill').nextSibling.children[3].click()"); await js("document.querySelector('[aria-label=\"Lines\"]').click()"); l = await els(); assert.strictEqual(l.find((e) => e.id === r.id).fillStyle, 'hachure'); await shot('chosen');
    await drag([[546, 446], [580, 470], [600, 480]]); const big = (await els()).find((e) => e.id === r.id); assert.ok(big.width > r.width + 40 && big.x === r.x, 'from its corner');
    await key('z', ['control']); assert.strictEqual((await els()).find((e) => e.id === r.id).width, r.width, 'undone'); await key('z', ['control', 'shift']); assert.strictEqual((await els()).find((e) => e.id === r.id).width, big.width, 'and again');
    await key('z', ['control']);
    // somebody else's change shows, and is not undone by us
    ops.get('put')({ id: state().boards[0].id, els: [{ ...r, id: 'theirs', x: r.x, y: r.y + 170, backgroundColor: '#b2f2bb', fillStyle: 'cross-hatch', version: 1, z: 99 }] }); await wait(200);
    // eraser
    await key('e'); await drag([[600, 330], [640, 290], [660, 310]]); assert.ok(!(await els()).some((e) => e.type === 'ellipse'), 'rubbed out'); await key('z', ['control']); assert.ok((await els()).some((e) => e.type === 'ellipse') && (await els()).some((e) => e.id === 'theirs'));
    // an image, and part of it hidden for good
    await js(`(async () => { const c = document.createElement('canvas'); c.width = 600; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 300); g.fillStyle = '#c00'; g.font = '40px monospace'; g.fillText('key: SECRET-1234', 40, 150); const b = await new Promise((r) => c.toBlob(r)); const d = new DataTransfer(); d.items.add(new File([b], 'x.png', { type: 'image/png' })); const e = new Event('drop', { bubbles: true, cancelable: true }); Object.assign(e, { clientX: 760, clientY: 550 }); Object.defineProperty(e, 'dataTransfer', { value: d }); document.body.dispatchEvent(e); })()`);
    await until(async () => (await els()).some((e) => e.type === 'image'), 'an image'); const im = (await els()).find((e) => e.type === 'image'), sx = 760 - im.width / 2, sy = 550 - im.height / 2, k = im.width / 600;
    await key('b'); await drag([[sx + 130 * k, sy + 100 * k], [sx + 300 * k, sy + 140 * k], [sx + 480 * k, sy + 175 * k]]); await until(async () => (await els()).find((e) => e.id === im.id).fileId !== im.fileId, 'another image');
    const n = (await els()).find((e) => e.id === im.id), file = path.join(root, 'd', 'images', n.fileId), px = require('electron').nativeImage.createFromPath(file).toBitmap(); let red = 0; for (let y = 105; y < 170; y++) for (let x = 140; x < 470; x++) { const i = (y * 600 + x) * 4; if (px[i + 2] > 180 && px[i] < 40 && px[i + 1] < 40) red++; } assert.strictEqual(red, 0, 'nothing of it is left'); await shot('image');
    // out: a picture copied, files saved, and a file read back
    const more = async (what) => { await js("document.getElementById('more').click()"); await shot('menu'); await js(`[...document.querySelectorAll('#menu .m')].find((b) => b.textContent.startsWith(${JSON.stringify(what)})).click()`); };
    await key('Escape'); for (const [what, ext] of [['Save as PNG', 'png'], ['Save as SVG', 'svg'], ['Save as an Excalidraw', 'excalidraw']]) { await more(what); await until(() => fs.existsSync(path.join(root, 'd', 'exports', `Board 1.${ext}`)), ext); } assert.ok(opened.endsWith('exports'));
    const j = JSON.parse(fs.readFileSync(path.join(root, 'd', 'exports', 'Board 1.excalidraw'), 'utf8')); assert.strictEqual(j.type, 'excalidraw'); assert.ok(Object.keys(j.files).length === 1 && j.elements.every((e) => !e.isDeleted));
    if (shots) for (const x of ['png', 'svg']) fs.copyFileSync(path.join(root, 'd', 'exports', `Board 1.${x}`), path.join(shots, `out.${x}`));
    const count = (await els()).length; await js(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(JSON.stringify(j))}], 'Mine.excalidraw')); const e = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'dataTransfer', { value: d }); document.body.dispatchEvent(e); })()`);
    await until(() => state().boards.length === 2, 'a board from the file'); await wait(500); assert.strictEqual(state().boards[0].title, 'Mine'); assert.strictEqual((await els()).length, count); await shot('opened');
    // in the dark, and on a small screen
    nativeTheme.themeSource = 'dark'; await wait(600); await shot('dark'); win.setContentSize(390, 760); await wait(300); await js("document.getElementById('zoom').click()"); await shot('small'); await js("document.querySelector('#tools [aria-label=Pen]').click()"); await js("document.querySelector('#tools [aria-label=Pen]').click()"); await shot('small-style');
    assert.strictEqual(await js('document.documentElement.scrollWidth'), 390);
    assert.deepStrictEqual(bad, []); console.log('window: ok');
  } catch (e) { await shot('failed'); console.error(e, bad); process.exitCode = 1; }
  const code = process.exitCode || 0; win.destroy(); app.exit(code);
});
