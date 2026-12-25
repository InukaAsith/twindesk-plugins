// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// The real window in TwinDesk's real sandbox (shared/plugin-windows.js), with a made-up phone and 3,000 contacts, a
// profile of its own and no network. Run with Electron: electron test/window.js   PALETTE_SHOTS=<folder>: pictures.
'use strict';

if (!process.versions.electron) { console.log('window: run with Electron'); return; }
const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ran, setup, APP, PEOPLE, T, tick } = require('./fake.js');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-palette-profile-'));
app.setPath('userData', temp);
app.on('window-all-closed', () => {});
const watchdog = setTimeout(() => { console.error('window: timed out'); app.exit(1); }, 60000);
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await tick(25); } throw new Error(`never: ${what}`); };

async function run() {
  const people = [...PEOPLE, ...Array.from({ length: 3000 }, (_, i) => ({ name: `Person ${i} Schäfer`, numbers: [{ n: `+49 151 ${1000000 + i}`, label: 'Mobile' }] }))];
  let windows = null;
  const { PluginWindows } = require(path.join(APP, 'shared/plugin-windows.js'));
  const w = setup({ people, windows: (host) => (windows ||= new PluginWindows({ host, mainWin: () => null, language: () => 'en', accent: () => '#0a84ff', log() {} })) });
  assert.ok(w.host.run('command-palette').ok, w.logs.join('\n'));
  assert.strictEqual(BrowserWindow.getAllWindows().length, 0, 'no window until it is used');
  const press = () => [...w.keys.values()][0]();
  const shots = process.env.PALETTE_SHOTS;
  let win, page;
  const errors = [];
  const js = (code) => page.executeJavaScript(code);
  const key = async (keyCode, modifiers = []) => { page.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (keyCode.length === 1 && !modifiers.length) page.sendInputEvent({ type: 'char', keyCode }); if (keyCode === 'Enter') page.sendInputEvent({ type: 'char', keyCode: '\r' }); page.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await tick(30); };
  const type = async (text) => { await page.insertText(text); await tick(40); };
  const items = () => js("[...document.querySelectorAll('#list .item .name')].map((x) => x.textContent)");
  const on = () => js("(document.querySelector('.item[aria-selected=\"true\"] .name') || {}).textContent");
  const text = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e && !e.hidden ? e.textContent : ''; })()`);
  const shot = async (name) => { if (process.env.PALETTE_LOG) console.log(name, win.isVisible(), win.isFocused()); if (!shots || !win.isVisible()) return; await tick(120); fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${name}.png`), (await page.capturePage()).toPNG()); };
  const open = async () => { const t = Date.now(); press(); win = BrowserWindow.getAllWindows()[0]; page = win.webContents; await until(() => win.isVisible(), 'shown'); await until(() => js("document.querySelectorAll('#list .item').length > 0 || !document.querySelector('#empty').hidden"), 'drawn'); return Date.now() - t; };
  const gone = () => until(() => !win.isVisible(), 'hidden');

  nativeTheme.themeSource = 'light';
  const first = await open();
  page.on('console-message', (e) => { if (['error', 'warning'].includes(e.level)) errors.push(e.message); });
  const b = win.getBounds(), a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  assert.ok(b.width === 680 && Math.abs(b.x + b.width / 2 - a.x - a.width / 2) < 4, 'in the middle of the display with the pointer');
  assert.ok(win.isAlwaysOnTop() && await js("document.activeElement.id === 'q'"));
  assert.ok((await items()).length >= 5, 'something to start from');
  await shot('light-glass-home');

  // Typing, arrows, the roles a screen reader goes by.
  await type('zoe');
  await until(async () => (await on()) === 'Zoë Müller', 'the contact, once the phone answered');
  const roles = await js("(() => { const q = document.getElementById('q'); const o = document.getElementById(q.getAttribute('aria-activedescendant')); return [q.getAttribute('role'), document.getElementById(q.getAttribute('aria-controls')).getAttribute('role'), o.getAttribute('role'), o.getAttribute('aria-selected')]; })()");
  assert.deepStrictEqual(roles, ['combobox', 'listbox', 'option', 'true']);
  await key('Tab');
  assert.deepStrictEqual(await items(), ['Message', 'Call', 'Pin to the top']);
  await shot('light-glass-more');
  await key('Enter');
  assert.deepStrictEqual(await items(), ['+49 151 2345 (Mobile)', '030 1234 (Work)']);
  await key('Down');
  await key('Enter');
  assert.ok(await js("document.activeElement.id === 'long'"), 'the message is written in a field of several lines');
  await type('On my way <b>now</b>');
  await shot('light-glass-write');
  await key('Enter');
  assert.strictEqual(await text('#ask-title'), 'Send to Zoë Müller, 030 1234?');
  assert.ok(await js("document.querySelectorAll('#ask-text b').length === 0"));
  await shot('light-glass-ask');
  await key('Enter');
  assert.ok(!w.sent.some((m) => m.t === T.SMS_SEND), 'the Enter that came too soon sends nothing');
  await key('Escape');
  assert.strictEqual(await js("document.getElementById('long').value"), 'On my way <b>now</b>', 'back: what was written is there');
  await key('Enter');
  await tick(500);
  await key('Enter');
  await until(() => w.sent.some((m) => m.t === T.SMS_SEND), 'sent');
  await gone();
  assert.ok(!/Zo|030|On my way/.test(await js('document.body.innerText + document.getElementById("q").value + document.getElementById("long").value')), 'nothing left in the hidden window');

  // How long a key press takes, drawn, with all contacts in.
  const again = await open();
  await type('pers');
  await until(async () => /Person/.test(await on()), 'contacts');
  const times = await js(`(() => { const q = document.getElementById('q'); const out = []; for (const s of ['p', 'pe', 'schafer 12', 'person 2999', 'prsn', 'volume', 'xyzzy', 's']) for (let i = 0; i < 5; i++) { q.value = s; const t = performance.now(); q.dispatchEvent(new Event('input')); document.body.offsetHeight; out.push(performance.now() - t); } return out.sort((a, b) => a - b); })()`);
  console.log(`open: first ${first} ms, again ${again} ms; a key press found and laid out, ${people.length} contacts: median ${times[20].toFixed(1)} ms, slowest ${times.at(-1).toFixed(1)} ms`);
  const { PaletteTime } = await js("(() => { const l = []; for (let i = 0; i < 3000; i++) l.push(PaletteSearch.prep({ t: 'Person ' + i, kind: 'person', s: '', g: '', k: '' })); const t = performance.now(); for (let i = 0; i < 20; i++) PaletteSearch.find(l, 'person ' + i); return { PaletteTime: (performance.now() - t) / 20 }; })()");
  assert.ok(PaletteTime < 10, `${PaletteTime} ms`);

  // A setting, by mouse, in the dark; the number keys; a sum.
  nativeTheme.themeSource = 'dark';
  await key('Escape');
  await gone();
  await open();
  await shot('dark-glass-home');
  await type('#clipboard');
  await shot('dark-glass-settings');
  const at = await js("(() => { const x = [...document.querySelectorAll('.item')].find((i) => i.querySelector('.name').textContent === 'Clipboard sharing').getBoundingClientRect(); return { x: Math.round(x.x + 40), y: Math.round(x.y + 12) }; })()");
  page.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 });
  page.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 });
  await until(async () => (await text('#note')) === 'Clipboard sharing: Off', 'it stays and says so');
  assert.strictEqual(await on(), 'Clipboard sharing');
  await shot('dark-glass-changed');
  await js("document.getElementById('q').select()");
  await type('12*(3+4)');
  assert.strictEqual(await on(), '84');
  await key('1', ['control']);
  await gone();
  assert.deepStrictEqual(w.did.pop(), ['copied', '84']);

  // "volume 40", and an app of this computer.
  await open();
  await type('volume 40');
  assert.strictEqual(await on(), 'Set volume: 40%');
  await key('Enter');
  await gone();
  await until(() => w.did.some((d) => d[0] === 'volume' && d[1].level === 0.4), 'set');
  await open();
  await type('/edit');
  await until(async () => (await on()) === 'Editor', 'the app');
  await key('Enter');
  await gone();
  await until(() => w.did.some((d) => d[0] === 'launch' && d[1] === 'editor'), 'opened');

  // Restart asks, with Cancel first: a second Enter doesn't restart.
  await open();
  await type('restart');
  assert.strictEqual(await on(), 'Restart');
  await key('Enter');
  assert.strictEqual(await text('#ask-title'), 'Restart this computer?');
  assert.strictEqual(await js('document.activeElement.id'), 'no');
  await shot('dark-glass-restart');
  await tick(500);
  await key('Enter');
  assert.deepStrictEqual(ran, []);
  await key('Escape');
  await gone();

  // Simple, a source that is off, nothing found.
  w.app.ui.style = 'simple';
  w.app.hub.calls = false;
  await open();
  await type('volume');
  await shot('dark-simple-find');
  await js("document.getElementById('q').select()");
  await type('@zoe');
  assert.match(await text('#empty'), /Nothing found\nContacts: Calls is off in TwinDesk/);
  await shot('dark-simple-off');
  nativeTheme.themeSource = 'light';
  await js("document.getElementById('q').select()");
  await type('set volume');
  await shot('light-simple-find');
  await key('Enter');
  await type('900');
  await key('Enter');
  assert.strictEqual(await text('#note'), 'A number from 0 to 100');
  await shot('light-simple-number');
  await key('Escape');
  await key('Escape');
  await gone();
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1);
  const mem = app.getAppMetrics().filter((m) => m.pid === page.getOSProcessId()).map((m) => Math.round(m.memory.workingSetSize / 1024))[0];
  w.host.stop('command-palette');
  windows.stop('command-palette');
  await until(() => !BrowserWindow.getAllWindows().length, 'its window closed with it');
  assert.deepStrictEqual(errors, []);
  console.log(`window: ok (its process while hidden: ${mem} MB)`);
  w.done();
}

app.whenReady().then(run).then(() => 0, (e) => { console.error(e); return 1; }).then((code) => { clearTimeout(watchdog); app.exit(code); });
app.on('quit', () => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* still held on Windows */ } });
