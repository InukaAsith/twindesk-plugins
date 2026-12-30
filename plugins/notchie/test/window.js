// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The real window in TwinDesk's real sandbox, with everything it hears made up (fake.js). Not seen and not clickable while it
// is tested. Run with Electron: electron test/window.js   NOTCHIE_SHOTS=<folder>: pictures.
'use strict';

if (!process.versions.electron) { console.log('window: run with Electron'); return; }
const { app, BrowserWindow } = require('electron');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setup, APP, SONG, SONG2, tick } = require('./fake.js');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-notchie-profile-'));
app.setPath('userData', temp);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (process.env.NOTCHIE_SCALE) { app.commandLine.appendSwitch('force-device-scale-factor', process.env.NOTCHIE_SCALE); app.disableHardwareAcceleration(); } // sharper pictures
app.on('window-all-closed', () => {});
app.on('browser-window-created', (_e, w) => { w.setOpacity(0); w.setIgnoreMouseEvents(true); });
const watchdog = setTimeout(() => { console.error('window: timed out'); app.exit(1); }, process.env.NOTCHIE_PART ? 90000 : 300000);
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await tick(25); } throw new Error(`never: ${what}`); };
const PART = process.env.NOTCHIE_PART || ''; // 'dock', 'widget', 'made', 'music', 'new', 'tray', 'more', 'looks' or 'mac': only that part
const shots = process.env.NOTCHIE_SHOTS;

async function run() {
  app.getGPUInfo = async () => ({ gpuDevice: [] }); // whatever graphics the computer has it is tested on
  let windows = null;
  if (process.env.NOTCHIE_SCALE) { // sharper pictures, on a display of the usual size
    const { screen } = require('electron'), d = { ...screen.getPrimaryDisplay(), bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 }, size: { width: 1920, height: 1080 } };
    screen.getAllDisplays = () => [d]; screen.getPrimaryDisplay = () => d; screen.getDisplayNearestPoint = () => d;
  }
  const { PluginWindows } = require(path.join(APP, 'shared/plugin-windows.js'));
  const w = setup({ fresh: PART === 'next', settings: { popDevice: true, ...(!PART || PART === 'music' ? { width: 'wide' } : {}) }, windows: (host) => (windows ||= new PluginWindows({ host, mainWin: () => null, language: () => 'en', accent: () => '#0a84ff', log() {} })) });
  const cuts = [], panes = []; // what stands behind it is not seen here either
  { const { BaseWindow } = require('electron'), put = BaseWindow.prototype.setBounds; const showIt = BaseWindow.prototype.showInactive; BaseWindow.prototype.showInactive = function shown() { return this instanceof BrowserWindow ? showIt.call(this) : undefined; }; BaseWindow.prototype.setBounds = function bounds(b) { if (!(this instanceof BrowserWindow)) panes.push(b); return put.call(this, b); }; }
  const setShape = BrowserWindow.prototype.setShape;
  BrowserWindow.prototype.setShape = function shape(r) { cuts.push(r[0] || null); return setShape.call(this, r); };
  const ran = performance.now();
  assert.ok(w.host.run('notchie').ok, w.logs.join('\n'));
  const errors = [];
  let win, page;
  const js = (code) => page.executeJavaScript(code);
  const take = async () => {
    win = await until(() => BrowserWindow.getAllWindows()[0], 'the window');
    if (page === win.webContents) return;
    page = win.webContents;
    page.on('console-message', (e) => { if (['error', 'warning'].includes(e.level)) errors.push(`${e.message} ${e.lineNumber}`); });
    await until(() => js("typeof mode === 'string' && mode !== ''").catch(() => false), 'drawn');
  };
  await take();
  report = async () => console.error(await js('mode'), await js('JSON.stringify([pop, waiting, inside, music && music.title])').catch(String), errors, w.logs, w.did.slice(-4));
  const mode = (m) => until(async () => (await js('mode')) === m, m);
  const box = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`);
  const mouse = (type, x, y, o) => page.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...o });
  const move = async (sel, dx = 0, dy = 0) => { const b = await box(sel); mouse('mouseMove', b.x + dx, b.y + dy); await tick(30); };
  const click = async (sel) => { const b = await box(sel); mouse('mouseMove', b.x, b.y); mouse('mouseDown', b.x, b.y, { button: 'left', clickCount: 1 }); mouse('mouseUp', b.x, b.y, { button: 'left', clickCount: 1 }); await tick(30); };
  const away = async () => { mouse('mouseMove', 2, 295); page.sendInputEvent({ type: 'mouseLeave', x: 0, y: 0 }); await js("document.documentElement.dispatchEvent(new MouseEvent('mouseleave'))"); };
  const shot = async (name) => { if (!shots) return; await tick(650); fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${name}.png`), (await page.capturePage()).toPNG()); };
  const set = async (v) => { await w.host.setSettings('notchie', v); await tick(120); await take(); };
  const settled = async () => { await tick(120); await until(() => js('!move.frame'), 'still'); await tick(40); };

  // ---- at rest: a face, and only so much of the window there as shows ----
  await mode('rest');
  await settled();
  const [W] = win.getSize();
  assert.ok(cuts.at(-1).width < 140 && cuts.at(-1).height < 50 && Math.abs(cuts.at(-1).x * 2 + cuts.at(-1).width - W) <= 2, `the pill alone, in the middle: ${JSON.stringify(cuts.at(-1))}`);
  assert.ok(win.isAlwaysOnTop() && !win.isFocused());
  await shot('rest-face');

  if (PART === 'next') { await next22(); return end(); }
  if (!PART || ['dock', 'widget', 'made'].includes(PART)) {
  // ---- where it is, and what it is made of ----
  const rest = async () => { await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go('rest')"); await settled(); };
  const at = (sel = '#wrap') => js(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, w: r.width, h: r.height }; })()`);
  const corners = () => js("(() => { const c = getComputedStyle($('back')); return [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomRightRadius, c.borderBottomLeftRadius].map((x) => parseFloat(x) > 0 ? 1 : 0).join(''); })()");
  const ears = () => js("[...document.querySelectorAll('#ears path')].filter((p) => getComputedStyle(p).display !== 'none' && getComputedStyle($('ears')).display !== 'none').map((p) => p.className.baseVal).join('')");
  const inside = async (what) => { if (process.env.NOTCHIE_SCALE) return; /* for pictures: its display is made up */ const b = await at(), c = cuts.at(-1), k = await js('L.k'); assert.ok(b.l >= -1 && b.t >= -1 && b.r >= -1 && b.b >= -1, `${what}: in its window ${JSON.stringify(b)}`); if (c) assert.ok(c.x <= b.l + 1 && c.y <= b.t + 1 && c.x + c.width >= b.l + b.w - 1 && c.y + c.height >= b.t + b.h - 1, `${what}: nothing cut off ${JSON.stringify([b, c, k])}`); };
  w.play(SONG); await until(() => js('!!music && !!music.art'), 'a song');
  if (!PART || PART === 'dock') {
  // A notch is flat only at an edge it is really at.
  for (const [name, v, round, ear] of [
    ['corner', { place: 'bottom-left' }, '0100', 'r'], ['off-corner', { place: 'bottom-left', moveX: 200 }, '1100', 'lr'], ['right-corner', { place: 'top-right' }, '0001', 'l'], ['off-right', { place: 'top-right', moveX: -90 }, '0011', 'lr'],
    ['dropped', { place: 'manual', atX: 10, atY: 100 }, '1100', 'lr'], ['dropped-corner', { place: 'manual', atX: 100, atY: 100 }, '1000', 'l'], ['afloat', { place: 'manual', atX: 10, atY: 60 }, '1111', ''],
    ['side-left', { place: 'left' }, '0110', 'tb'], ['side-right', { place: 'right' }, '1001', 'tb'], ['dropped-side', { place: 'manual', atX: 100, atY: 40 }, '1001', 'tb'],
  ]) {
    await set({ style: 'notch', moveX: 0, moveY: 0, ...v }); await rest();
    assert.deepStrictEqual([await corners(), await ears()], [round, ear], name); await inside(name); await shot(`dock-${name}`);
  }
  // At a side: upright, and a pane that opens to the middle of the screen.
  for (const style of ['notch', 'island']) for (const side of ['left', 'right']) {
    await set({ style, place: side, moveX: 0 }); await rest();
    const b = await at(); assert.ok(b.h > b.w * 2.5 && (side === 'left' ? b.l : b.r) <= 7, `${style} ${side}: upright ${JSON.stringify(b)}`);
    const got2 = await js("(() => { const a = $('art').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), r = $('right').getBoundingClientRect(); return [a.bottom <= f.top + 2, f.bottom <= r.top + 14, Math.abs(a.left + a.width / 2 - f.left - f.width / 2) < 2].join(); })()");
    assert.strictEqual(got2, 'true,true,true', 'the song, Notchie and the wave, one under the other'); await shot(`side-${style}-${side}`);
    await click('#pill'); await mode('tray'); await settled(); await inside('the pane'); await shot(`side-${style}-${side}-tray`);
    for (const t of ['devices', 'notifs', 'today', 'note', 'windows', 'shelf', 'notchie']) { if (!await js(`L.tabs.includes('${t}')`)) continue; await js(`show('${t}'); go('tray')`); await settled(); await inside(t); const p = await at(); assert.ok(p.h > p.w || process.env.NOTCHIE_SCALE, `${t}: higher than wide`); if (side === 'left' && style === 'island') await shot(`pane-${t}`); }
    await away(); await mode('rest');
  }
  await set({ clock: 'time' }); w.play(null); await until(() => js('!music'), 'quiet').catch(() => js('HEAR.music({ music: null })')); await rest(); await shot('side-clock');
  assert.ok(await js("(() => { const t = $('left-time').getBoundingClientRect(), p = $('pill').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(); return t.width > 10 && t.left >= p.left && t.bottom <= f.top; })()"), 'the time over Notchie');
  // Put away there, that edge brings it back.
  await js("tuck(99)"); await mode('away'); await settled(); { const c = cuts.at(-1); assert.ok(c.width <= 4 && c.height > 60, `an upright strip: ${JSON.stringify(c)}`); } await js('untuck(); go(home())'); await mode('rest');
  // Beside the taskbar, in the corner: the screen's right edge brings it back, not the taskbar's upper one.
  await set({ clock: 'off', style: 'island', place: 'bottom-right' }); await rest();
  if (await js('!!L.back')) {
    await js("tuck(99)"); await mode('away'); await settled(); const c = cuts.at(-1), [ww, wh2] = win.getSize(); assert.ok(c.width <= 4 && c.x + c.width >= ww - 1 && c.height > 60 && c.y + c.height >= wh2 - 1, `at the right: ${JSON.stringify(c)}`);
    await js('near = false'); mouse('mouseMove', ww - 1, wh2 - 40); await mode('bar'); await shot('back-from-right'); await js('untuck()'); await rest();
  }
  }
  if (!PART || PART === 'widget') {
  // The Widget: in the bar, two lines and a picture, and a panel over the bar.
  await set({ style: 'widget' }); w.play(SONG); await until(() => js('!!music && !!music.art'), 'a song');
  for (const widget of ['windows', 'mac', 'gnome', 'kde']) {
    await set({ widget }); await rest(); const b = await at(), px = await js('L.bar.px');
    assert.ok(b.h < px && b.b >= 0 && b.b + b.h <= px + 1, `${widget}: in the bar ${JSON.stringify([b, px])}`); await inside(widget);
    const fits = await js("(() => { const p = $('pill').getBoundingClientRect(), t = $('w-title').getBoundingClientRect(), a = art.getBoundingClientRect(); return [t.width > 20, a.right <= t.left + 1, t.right <= p.right, a.top >= p.top, a.bottom <= p.bottom + 1, $('w-title').scrollWidth <= $('w-title').clientWidth + 1].join(); })()");
    assert.strictEqual(fits, 'true,true,true,true,true,true', `${widget}: all of it shows`); await shot(`widget-${widget}`);
    // The pointer comes to it, the small card opens there, and a click without moving opens the rest.
    const spot = await box('#w-title'); mouse('mouseMove', spot.x, spot.y); await mode('peek'); await settled(); await shot(`widget-${widget}-on`);
    { const c = await at(); assert.ok(spot.x > c.l && spot.x < c.l + c.w && spot.y > c.t && spot.y < c.t + c.h && await js('inside'), `${widget}: the pointer is still on it`); }
    mouse('mouseDown', spot.x, spot.y, { button: 'left', clickCount: 1 }); mouse('mouseUp', spot.x, spot.y, { button: 'left', clickCount: 1 }); await mode('tray'); await tick(60); await shot(`widget-${widget}-open`); await settled(); await inside(`${widget} panel`); const o = await at(); assert.ok(Math.abs(o.b - b.b) < 1 && Math.abs(o.l - b.l) < 1, `${widget}: opens where it is, under the pointer`); if (await js('L.real')) { const p = panes.at(-1), [wx, wy] = win.getPosition(); assert.ok(Math.abs(p.x - wx - o.l) < 1.5 && Math.abs(p.width - o.w) < 1.5 && Math.abs(p.height - o.h) < 1.5, `the system’s own, as big: ${JSON.stringify([p, o])}`); } await away(); await mode('rest'); await settled();
    { const c = await at(); assert.deepStrictEqual([c.l, c.b, c.w, c.h], [b.l, b.b, b.w, b.h], 'and back in its place'); }
  }
  if (shots) { await set({ widget: 'gnome' }); await js("HEAR.look({ look: { ...L, bar: { ...L.bar, px: 34 } } })"); await rest(); assert.ok(await js("body.classList.contains('w-low')"), 'a low bar: one line'); await shot('widget-gnome-line'); }
  await w.call('set', { key: 'wGrow', value: 'above' }); await set({ widget: 'windows' }); await rest(); await click('#w-title'); await mode('tray'); await settled(); assert.ok((await at()).b > await js('L.bar.px'), 'or over the bar'); await away(); await mode('rest'); await w.call('set', { key: 'wGrow', value: 'here' }); await tick(120);
  // Its buttons work where it is, without opening it.
  await set({ widget: 'mac' }); await rest(); { const n = w.did.length; await click('#w-play'); await tick(120); assert.ok(w.did.length > n && await js("mode === 'rest'"), 'paused from the Dock'); }
  w.play(null); await until(() => js('!music'), 'quiet').catch(() => js('HEAR.music({ music: null })')); await set({ widget: 'windows' }); await rest(); await shot('widget-day'); assert.ok(await js("$('w-title').textContent.length > 2 && $('w-text').textContent.length > 2"), 'the day, when there is nothing else');
  const real2 = require(path.join(w.dir, 'plugins/notchie/lib/back.js')).real();
  // What it says is the person's own choice, and so is how it looks.
  const pick = async (key, value) => { await w.call('set', { key, value }); await tick(120); await take(); await rest(); }, said = () => js("[$('w-title').textContent, $('w-text').textContent].join('/')");
  for (const [what, like] of [['device', /^Pixel\/80%/], ['date', /^\w+day\//], ['time', /\d:\d\d/], ['system', /^CPU .*Memory \d+%$/], ['shelf', /file/], ['notif', /\/./], ['battery', /./], ['next', /./], ['text', /^TwinDesk\//], ['turns', /./]]) {
    await pick('wShow', what); if (what === 'system') await tick(150); assert.match(await said(), like, what); await inside(what); if (['device', 'system', 'time', 'battery', 'text'].includes(what)) await shot(`widget-says-${what}`);
  }
  await pick('wShow', 'lines'); assert.match(await said(), /^Pixel\/80%/, 'each line on its own'); await pick('wLine1', 'cpu'); await pick('wLine2', 'date'); assert.match(await said(), /^CPU .*\/\w/); await shot('widget-lines');
  // On the left at rest, on the left in what opens, and nothing under him.
  await pick('wShow', 'date'); { const f = () => js("(() => { const p = $('pill').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), g = (mode === 'peek' ? $('glance') : $('now')).getBoundingClientRect(); return [f.left + f.width / 2 < p.left + p.width / 2, mode === 'rest' || f.right <= g.left + 1].join(); })()");
    assert.strictEqual(await f(), 'true,true'); await js("inside = true; look(); go('peek')"); await settled(); await tick(250); assert.strictEqual(await f(), 'true,true', 'the small card'); await shot('widget-left-card'); await js("open('devices')"); await settled(); await tick(250); assert.strictEqual(await f(), 'true,true', 'the menu'); await shot('widget-left-menu'); await js("inside = false; go('rest')"); await settled(); }
  await pick('wPanel', 'solid'); await pick('wBack', '#17324d'); assert.strictEqual(await js("getComputedStyle(body).getPropertyValue('--solid').trim()"), '#17324d', 'its own colour'); await pick('wBack', '#f3f3f3'); assert.ok(await js("body.classList.contains('t-white')")); await pick('wPanel', 'acrylic'); assert.ok(!real2 || await js("L.real === 'acrylic'")); await pick('wPanel', 'taskbar'); assert.strictEqual(await js('L.real'), '');
  await pick('wShow', 'text'); await pick('wTitle', 'Hello there'); await pick('wText', 'From TwinDesk'); assert.strictEqual(await said(), 'Hello there/From TwinDesk');
  await pick('wShow', 'device'); const studio = await js("info.device.id"); assert.ok(studio); await click('#w-title'); await mode('tray'); assert.strictEqual(await js('tab'), 'devices', 'a click opens the page of what it says'); await away(); await mode('rest'); await settled();
  const two2 = await at(); await pick('wLines', 'one'); assert.ok((await at()).w > two2.w, 'on one line, wider'); await shot('widget-one'); await pick('wLines', 'icon'); { const b = await at(); assert.ok(Math.abs(b.w - b.h) < 1.5, 'only its icon: square'); } await shot('widget-icon'); await pick('wLines', 'two');
  await pick('wIcon', 'none'); assert.ok((await at()).w < two2.w, 'no icon, narrower'); await pick('wIcon', 'notchie'); assert.strictEqual(await js("getComputedStyle(faceAt).opacity"), '1', 'Notchie on it'); await pick('wIcon', 'auto');
  await pick('wPlate', 'always'); await pick('wRound', 'round'); await pick('wFont', 14); assert.ok(parseFloat(await js("getComputedStyle($('back')).borderTopLeftRadius")) >= (await at()).h / 2 - 1); await shot('widget-round'); for (const [k, v] of [['wPlate', 'auto'], ['wRound', 'auto'], ['wFont', 12], ['wShow', 'auto']]) await pick(k, v);
  assert.ok((await w.call('settings')).find((x) => x.id === 'widget').cards[0].rows.length >= 5 && (await w.call('settings'))[0].id === 'type', 'its page, and the type first');
  // It belongs to the taskbar, so it goes up with it as Start opens; elsewhere it doesn't.
  if (process.platform === 'win32') {
    const { Back } = require(path.join(w.dir, 'plugins/notchie/lib/back.js')), b = new Back((x) => w.logs.push(x)), made = new BrowserWindow({ show: false, width: 60, height: 40 });
    assert.ok(!w.logs.some((x) => /taskbar:/.test(x)), w.logs.join('\n'));
    b.own(made); b.onBar('main'); assert.strictEqual(await b.belongs, 'ok', w.logs.join('\n')); { let n = 0; made.moveTop = () => { n++; }; b.up(); assert.strictEqual(n, 0, 'the taskbar isn’t raised with it'); delete made.moveTop; } 
    { // A new taskbar says so to every window: it belongs to that one then.
      const { execFileSync } = require('child_process'), h = b.root.getNativeWindowHandle().readBigInt64LE(), was = b.belongs;
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -Namespace T -Name W -MemberDefinition '[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern uint RegisterWindowMessage(string s);[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);[DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtr(IntPtr h,int i,IntPtr v);'; [void][T.W]::SetWindowLongPtr([IntPtr]${h},-8,[IntPtr]::Zero); [void][T.W]::PostMessage([IntPtr]${h},[T.W]::RegisterWindowMessage('TaskbarCreated'),[IntPtr]::Zero,[IntPtr]::Zero)`], { windowsHide: true });
      await until(() => b.belongs !== was, 'the new taskbar'); assert.strictEqual(await b.belongs, 'ok', 'and to the new one');
    }
    b.onBar(''); assert.strictEqual(await b.belongs, 'ok', 'and to none again'); b.drop(); made.destroy();
    // Closed by something else, it is back by itself.
    const gone = win; win.destroy(); await until(() => BrowserWindow.getAllWindows().some((x) => x !== gone), 'back'); await take(); await rest();
  }
  // Dragged along its bar, never off it; locked it stays.
  await w.call('set', { key: 'widgetAt', value: 'manual' }); await tick(150); await take(); await rest(); assert.ok(await js('L.moves && L.custom'), 'it can be dragged');
  const y0 = win.getPosition()[1], x0 = w.settings.widgetX; await js("send('move', { x: screenX + 400, y: screenY - 300, dx: 400, dy: -300 })"); await tick(150); assert.strictEqual(win.getPosition()[1], y0, 'along the bar only');
  await js("(() => { const r = wrap.getBoundingClientRect(); send('move', { x: screenX, y: screenY, dx: 400, dy: 0, end: true, px: r.left, py: r.top, w: r.width, h: r.height, gap: 0 }); })()"); await tick(250); await take(); assert.ok(w.settings.widgetX > x0 + 5, `and stays: ${x0}, ${w.settings.widgetX}`);
  await js("open(); 0"); await mode('tray'); await settled(); await shot('lock'); await js("$('lock').click()"); await tick(250); assert.ok(w.settings.lock === true && await js('!L.moves && L.locked'), 'locked'); await js("$('lock').click()"); await tick(250); assert.strictEqual(w.settings.lock, false); await away(); await mode('rest');
  // No button on the taskbar: its window belongs to one that never shows.
  if (process.platform === 'win32') assert.ok(win.getParentWindow(), 'it has an owner');
  }
  if (!PART || PART === 'widget') {
  // TwinDesk's own pill, its real window: not said twice, and at the top middle Notchie makes way for it.
  const { NotifPop } = require(path.join(APP, 'shared/notifpop.js')), look = { now: 'capsule' }, own = new NotifPop({ corner: 'bottom', look: () => look.now });
  const both = (id) => { const x = { id, app: 'a.b', appName: 'Mail', title: `Hello ${id}`, body: 'There' }; own.show(x); w.notice(x); };
  await set({ style: 'widget', widget: 'windows', widgetAt: 'left' }); await rest();
  both('p1'); await tick(500); assert.strictEqual(await js('mode + waiting.length'), 'rest0', 'in the taskbar it stays, and says nothing'); own.closeAll(); await tick(150);
  look.now = 'card'; both('p2'); await mode('pop'); own.closeAll(); await rest(); look.now = 'capsule'; // a card in the corner is no pill
  w.notice({ id: 'p3', app: 'a.b', appName: 'Mail', title: 'Alone', body: 'x' }); await mode('pop'); await rest();
  await set({ style: 'island', place: 'top' }); await rest(); both('p4'); await mode('away'); await tick(300); assert.strictEqual(await js('mode'), 'away', 'out of its way');
  await js("HEAR.pop({ pop: { kind: 'note', title: 'Later' } })"); await tick(100); assert.strictEqual(await js('mode + waiting.length'), 'away1', 'other news waits');
  own.closeAll(); await mode('pop'); assert.strictEqual(await js("$('pop-title').textContent"), 'Later'); await rest();
  both('p5'); await mode('away'); await js("HEAR.pop({ pop: { kind: 'call', id: 'phone1', title: 'Ada' } })"); await mode('pop'); assert.strictEqual(await js('pop.kind'), 'call', 'a call shows all the same'); await js("HEAR.unpop({ kind: 'call' })"); await mode('away'); own.closeAll(); await mode('rest');
  await set({ place: 'bottom' }); await rest(); both('p6'); await tick(500); assert.strictEqual(await js('mode'), 'rest', 'elsewhere it isn’t in its way'); own.closeAll(); await tick(100);
  await set({ place: 'top' }); await rest();
  }
  if (!PART || PART === 'made') {
  // What it is made of.
  await set({ style: 'island', place: 'top' }); w.play(SONG); await until(() => js('!!music'), 'a song');
  const real11 = require(path.join(w.dir, 'plugins/notchie/lib/back.js')).real();
  for (const [name, v, white] of [['acrylic', { theme: 'acrylic' }], ['mica', { theme: 'mica' }], ['glass', { theme: 'glass' }], ['dynamic', { theme: 'dynamic' }, false], ['notch-dynamic', { theme: 'dynamic', style: 'notch' }, false], ['custom', { theme: 'custom', back: '#3b2a6b', clear: 30 }, false], ['custom-light', { theme: 'custom', back: '#f3f3f3', clear: 0 }, true], ['notch-glass', { theme: 'glass', style: 'notch' }], ['notch-mica', { theme: 'mica', style: 'notch' }]]) {
    await set(v); await rest(); await shot(`made-${name}`); if (white !== undefined) assert.strictEqual(await js("body.classList.contains('t-white')"), white, `${name}: words that can be read`);
    await click('#pill'); await mode('tray'); await settled(); if (['glass', 'dynamic'].includes(v.theme)) { await until(() => js('!!shotAt'), 'what is behind the glass'); await tick(80); } if (['acrylic', 'mica'].includes(v.theme) && real11) { const b = await at(), p = panes.at(-1), [wx, wy] = win.getPosition(); assert.ok(Math.abs(p.x - wx - b.l) < 1.5 && Math.abs(p.width - b.w) < 2 && Math.abs(p.y + p.height - wy - b.t - b.h) < 2, `${name}: the system’s own is right behind it ${JSON.stringify([p, b, wx, wy])}`); } await shot(`made-${name}-tray`); await away(); await mode('rest');
  }
  await set({ theme: 'glass' }); await w.call('set', { key: 'tone', value: 'light' }); await tick(150); assert.strictEqual(await js("body.classList.contains('shut') && !body.classList.contains('t-white')"), true, 'closed it is black, with light words');
  await w.call('set', { key: 'shut', value: 'glass' });
  for (const [tone, white] of [['light', true], ['dark', false]]) for (const theme of ['acrylic', 'mica', 'glass']) { await set({ theme }); await w.call('set', { key: 'tone', value: tone }); await tick(150); assert.strictEqual(await js("body.classList.contains('t-white')"), white, `${theme}, ${tone}`); await shot(`made-${tone}-${theme}`); }
  await w.call('set', { key: 'tone', value: 'auto' }); await w.call('set', { key: 'shut', value: 'black' });
  await set({ theme: 'custom', back: '#3b2a6b', clear: 30 }); assert.strictEqual(await js("getComputedStyle($('back')).backgroundColor"), 'rgba(59, 42, 107, 0.7)', 'see-through by 30%');
  // Still: nothing of it runs once it is there.
  await rest(); assert.strictEqual(await js('!!move.frame || document.getAnimations().length > 0'), false, 'still');
  }
  await js('HEAR.music({ music: null })');
  await set({ theme: 'black', clear: 0, style: 'island', place: 'top' });
  if (PART) return end();
  }
  if (!PART || PART === 'music') {
  // ---- the pointer: it looks, and a click opens it; it closes once the pointer left ----
  await move('#pill', 20, 5);
  assert.notStrictEqual(await js("face.springs.to.gx"), 0, 'it looks at the pointer');
  await click('#pill');
  await mode('tray');
  assert.strictEqual(cuts.at(-1), null, 'all of the window while it moves');
  await settled();
  assert.ok(cuts.at(-1).width > 360, 'the tray');
  assert.strictEqual(await js('tab'), 'music');
  await shot('tray-music-none');
  await away();
  await mode('rest');

  // ---- a song: the face, a wink, then what plays, then its cover at rest ----
  await tick(Math.max(0, 4100 - performance.now() + ran));
  w.play(SONG);
  await mode('pop');
  if (shots) { await tick(380); await shot('song'); }
  await until(() => js("getComputedStyle(document.getElementById('pop')).visibility === 'visible' && document.getElementById('pop-title').textContent === 'Paper Lanterns'"), 'the song');
  await mode('rest');
  await settled();
  assert.ok(await js("document.getElementById('art').src.startsWith('data:image')"));
  await shot('rest-music');
  await move('#pill');
  await mode('peek'); await settled();
  await shot('peek');
  await click('#peek-play');
  await until(() => w.did.some((x) => x[0] === 'media' && x[1] === 'toggle'), 'paused');
  assert.strictEqual(await js('mode'), 'peek', 'its button doesn’t open the tray');
  w.playing = { ...SONG, state: 'playing' };
  await click('#face');
  await mode('tray');
  assert.strictEqual(await js('tab'), 'music', 'Notchie in the small card opens the song too, not its own tab');
  await until(() => js("document.getElementById('m-at').textContent.startsWith('0:4')"), 'where the song is');
  await settled();
  assert.ok(await js("(() => { const t = $('t-music').getBoundingClientRect(); return ['m-at', 'm-long'].every((id) => { const r = $(id).getBoundingClientRect(); return r.left >= t.left - 1 && r.right <= t.right + 1; }); })()"), 'the times stay inside');
  await shot('tray-music');
  await js("(() => { const v = document.getElementById('m-volume'); v.value = 80; v.dispatchEvent(new Event('input')); })()");
  await until(() => w.sound.volume === 0.8, 'louder');
  await js("(() => { const v = document.getElementById('m-seek'); v.value = 500; v.dispatchEvent(new Event('input')); v.dispatchEvent(new Event('change')); })()");
  await until(() => w.did.some((x) => x[0] === 'media' && x[1] === 'seek' && Math.round(x[2]) === 107), 'another place in it');

  // ---- beside the song it is awake; in the other tabs nothing of it runs or waits ----
  await until(() => js("!!face.jamming && face.mood === 'groove' && faceAt.classList.contains('strip')"), 'it dances along, in ready-made pictures');
  assert.ok(await js("!face.partying && !!face.next && HillBeat.of.has('wave')"), 'awake beside the song, and the hills sway');
  for (const [frames, least, most] of [['saver', 5, 9], ['full', 40, 70], ['smooth', 10, 14]]) {
    w.host.setSettings('notchie', { frames }); await until(() => js(`L.frames === '${frames}'`), frames);
    const n = await js("(async () => { SongBeat.add('test', () => {}); const a = SongBeat.n, t = performance.now(); await new Promise((r) => setTimeout(r, 1000)); const b = SongBeat.n; SongBeat.drop('test'); return (b - a) / (performance.now() - t) * 1000; })()");
    assert.ok(n > least && n < most, `${frames}: ${n} a second`);
  }
  await js("show('shelf'); 0"); await until(() => js("!face.partying && !face.jamming && !face.next && !face.dull && !Beat.of.size && !SongBeat.of.size && !HillBeat.of.size && !face.springs.frame"), 'in another tab nothing runs');
  await js("show('music'); 0"); await settled();
  assert.strictEqual(await js("!!document.querySelector('#tabs [data-tab=notchie]')"), false, 'its own tab comes with a click on it');

  // ---- clicked: its own tab, where it dances as long as music plays, drawn as it goes ----
  await click('#face');
  await until(() => js("tab === 'notchie' && face.home && face.partying && face.mood === 'groove'"), 'its tab, and it dances');
  assert.strictEqual(await js("[...document.querySelectorAll('#tabs button')].pop().dataset.tab"), 'notchie', 'the last one');
  await settled();
  const d0 = await js("document.querySelector('#face [data-p=\"body\"]').getAttribute('transform')"); await tick(300);
  assert.notStrictEqual(await js("document.querySelector('#face [data-p=\"body\"]').getAttribute('transform')"), d0, 'it moves');
  assert.ok(!(await js("faceAt.classList.contains('strip')")), 'live, not pictures');
  await shot('tray-notchie-dance');
  await js('face.way = undefined; 0'); await click('#face'); await until(() => js("face.mood === 'kiss'"), 'a kiss'); await until(() => js("!!document.querySelector('.kiss')"), 'its heart'); if (shots) { await tick(420); await shot('tray-kiss'); }
  await until(() => js("face.partying && face.mood === 'groove' && !document.querySelector('.kiss')"), 'and it dances on');
  await tick(1100); await click('#face'); await tick(230); assert.ok(await js("Number(document.querySelector('#face [data-p=paw]').getAttribute('opacity')) > 0"), 'a tap back'); await shot('tray-tap');
  await tick(1150); for (let i = 0; i < 4; i++) await js('face.poke(); 0'); await until(() => js("face.mood === 'angry'"), 'too many: it is cross'); await tick(260); await shot('tray-angry');
  for (let i = 0; i < 4; i++) await js('face.poke(); 0'); assert.strictEqual(await js('face.mood'), 'sulk', 'and it sulks');
  await until(() => js("face.partying && face.mood === 'groove'"), 'good again');
  assert.deepStrictEqual(await js("[getComputedStyle($('wardrobe')).visibility, $('wear').children.length]"), ['hidden', 0], 'its clothes stay away');
  await click('#dress'); await until(() => js("getComputedStyle($('wardrobe')).visibility === 'visible' && $('wear').children.length === 8"), 'until asked for');
  await js("document.querySelector('#wear [data-id=\"hat\"]').click()");
  await until(() => js("L.wear.join() === 'hat' && $('wear').querySelector('.on').dataset.id === 'hat' && !!face.at.top.innerHTML"), 'a hat');
  await js("document.querySelector('#wear [data-id=\"glasses\"]').click()"); await until(() => js("L.wear.join() === 'hat,glasses'"), 'and glasses');
  await js("document.querySelector('#wear [data-id=\"phones\"]').click()"); await until(() => js("L.wear.join() === 'glasses,phones' && face.springs.to.hp === 1"), 'one thing on its head');
  await tick(1100); await shot('tray-notchie');
  await js("document.querySelector('#ears-of [data-id=\"cat\"]').click()"); await until(() => js("L.face === 'cat' && face.kind === 'cat' && face.partying"), 'a cat, still dancing');
  await tick(1100); await shot('tray-notchie-cat');
  await js("document.querySelector('#ears-of [data-id=\"notchie\"]').click()"); await until(() => js("L.face === 'notchie'"), 'itself again');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(w.dir, 'data', 'notchie', 'wear.json'), 'utf8')), ['glasses', 'phones'], 'kept');
  for (const id of ['glasses', 'phones']) { await js(`document.querySelector('#wear [data-id="${id}"]').click()`); await until(() => js(`!L.wear.includes('${id}')`), 'taken off'); }
  await js("(() => { const r = faceAt.getBoundingClientRect(); for (let i = 0; i < 12; i++) face.stroke(); })()");
  await until(() => js("face.mood === 'love' && document.querySelectorAll('.love').length > 0"), 'petted');
  await click('#dress'); await until(() => js("getComputedStyle($('wardrobe')).visibility === 'hidden'"), 'put away'); await settled();
  await js("for (let i = 0; i < 40; i++) face.stroke(); 0"); await tick(250); await shot('tray-notchie-love');
  await until(() => js("!document.querySelector('.love')"), 'the hearts go');
  await js("show('music'); 0");
  await until(() => js("!face.home && !face.partying && face.mood !== 'groove'"), 'it stops with its tab');
  await until(() => js('!face.springs.frame'), 'nothing is drawn');

  // ---- closed, it dances in ready-made pictures: nothing is drawn; on battery it stands still ----
  await js('power(true); 0');
  await away();
  await mode('rest');
  await js('clearTimeout(turnBy); turn = true; go("rest"); face.dance(60000); 0');
  await until(() => js("faceAt.classList.contains('strip')"), 'the pictures');
  await settled();
  await until(() => js('!face.springs.frame'), 'nothing drawn under them');
  if (shots) for (let i = 0; i < 4; i++) { await tick(220); fs.writeFileSync(path.join(shots, `strip-${i}.png`), (await page.capturePage()).toPNG()); }
  await js('power(false); 0');
  assert.ok(!await js("faceAt.classList.contains('strip')"));
  await until(() => js('!face.springs.frame && !face.next && !face.dull'), 'nothing runs, nothing waits');
  await js('power(true); 0');
  await js('HEAR.look({ look: { ...L, away: true } }); power(false); 0');
  assert.deepStrictEqual(await js('[L.face, faceAt.style.opacity]'), ['none', '0'], 'hidden on battery, when wanted');
  await js('power(true); 0');
  assert.deepStrictEqual(await js('[L.face, faceAt.style.opacity]'), ['notchie', '1']);
  await click('#pill');
  await mode('tray');
  await settled();

  // ---- live lyrics: only once asked for (the words here are made up) ----
  const words = [];
  globalThis.fetch = async (u) => { words.push(u); return new Response(JSON.stringify({ syncedLyrics: '[00:00.00]Paper boats and paper light\n[01:40.00]Down the river, through the night\n[02:50.00]Home again' })); };
  assert.ok(!await js('L.lyrics'));
  await js('music.position = 107; music.heard = performance.now(); 0'); // the made-up player forgets a seek
  await click('#m-lyrics');
  await until(() => js("(document.querySelector('#lines .on') || {}).textContent === 'Down the river, through the night'"), 'the line that is sung');
  assert.deepStrictEqual(words.map((u) => [new URL(u).host, new URL(u).searchParams.get('track_name')]), [['lrclib.net', 'Paper Lanterns']]);
  await settled();
  await shot('tray-lyrics');
  assert.ok(await js("(() => { const a = document.getElementById('m-volume').getBoundingClientRect(), b = wrap.getBoundingClientRect(); return a.bottom < b.bottom - 4; })()"), 'the tray made room');
  await click('#m-lyrics');
  await until(() => js('!L.lyrics'), 'off again');

  // ---- the shelf ----
  const files = ['Plan.pdf', 'Beach.png', 'Notes.txt', 'Songs'].map((n) => path.join(w.dir, n));
  fs.writeFileSync(files[0], 'x'); fs.writeFileSync(files[2], 'x'); fs.mkdirSync(files[3]);
  fs.writeFileSync(files[1], (await win.webContents.capturePage({ x: 20, y: 55, width: 80, height: 70 })).toPNG());
  w.inside().shelf.add(files);
  await js("show('shelf')");
  await until(() => js("document.querySelectorAll('.file').length === 4"), 'the files');
  await until(() => js("[...document.querySelectorAll('.file .pic')].some((p) => p.style.backgroundImage.startsWith('url'))"), 'the picture, small');
  await shot('tray-shelf');
  await js("document.querySelector('.file').click()");
  await until(() => js("document.querySelectorAll('.file.on').length === 1"), 'one is picked');
  await js("[...document.querySelectorAll('#shelf-foot .btn')].find((b) => b.textContent === 'Studio').click()");
  await until(() => w.did.some((x) => /files|sendFiles/.test(x[0]) && JSON.stringify(x).includes('Plan.pdf') && !JSON.stringify(x).includes('Notes.txt')), `sent: ${JSON.stringify(w.did.slice(-3))} ${w.logs.slice(-3)}`);

  await js("[...document.querySelectorAll('#shelf-foot .btn')].find((b) => b.textContent === 'Share').click()");
  await until(() => w.did.some((x) => x[0] === 'share' && x[1].length === 1), 'the system’s Share');

  // ---- a file on its way: how far, and that it got there ----
  w.tx.start('b1', { dir: 'out', kind: 'send', peer: 'phone1', peerName: 'Pixel', name: 'Holiday.zip', files: 1, bytes: 1000, root: 'b1' });
  w.tx.file('b1', 'f', 'Holiday.zip', 1000);
  w.tx.add('b1', 'f', 420);
  await until(() => js("document.getElementById('going').textContent.includes('42%')"), 'how far');
  await shot('tray-sending');
  await away();
  await mode('rest');
  await until(() => js("document.getElementById('circle').style.opacity === '1'"), 'at rest too');
  await shot('rest-sending');
  w.tx.add('b1', 'f', 580); w.tx.fileEnd('b1', 'f', true); w.tx.finish('b1', 'done');
  await until(() => js("pop && pop.kind === 'arrived'"), 'it is there');
  await shot('pop-sent');
  await js('popNext(0.001)');
  await mode('rest');
  await settled();
  // The closed tray: none of its buttons is there to be clicked.
  assert.ok(await js("document.getElementById('t-shelf').classList.contains('on') && [...Array(40)].every((_, i) => { const r = wrap.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width * (i + 0.5) / 40, r.top + r.height / 2); return !e || !e.closest('#tray, #drop, #pop, #peek'); })"), 'nothing of the closed tray under the pointer');
  await click('#pill');
  await mode('tray');

  // ---- whose music: this computer's or the phone's, picked; its keys and its volume with it ----
  await js("show('music')"); await tick(150); assert.deepStrictEqual(await js("[places.length, getComputedStyle($('places')).display]"), [1, 'none'], 'only here is music: nothing to switch'); await settled(); await shot('tray-music-one');
  w.phonePlay({ title: 'Slow Tides', artist: 'Ada North', app: 'x', appName: 'Player', playing: false, duration: 188000, position: 3000 });
  await until(() => js("document.querySelectorAll('#places button').length === 2"), 'here and on the phone'); await settled(); assert.strictEqual(await js('music.title'), SONG.title, 'what plays, by itself');
  await shot('tray-music-places');
  await js("document.querySelectorAll('#places button')[1].click()");
  await until(() => js("music && music.title === 'Slow Tides'"), 'the phone’s, paused as it is');
  await until(() => js("Math.round($('m-volume').value) === 40"), 'the phone’s volume'); await settled();
  assert.strictEqual(await js("$('m-out').hidden"), true); await shot('tray-music-phone');
  const vol = w.did.length; await js("$('m-volume').value = 70; $('m-volume').oninput()"); await until(() => w.did.slice(vol).some((d) => d[0] === 'ctl'), 'its volume set');
  assert.ok(!w.did.slice(vol).some((d) => d[0] === 'volume'), 'not this computer’s');
  await js("document.querySelectorAll('#places button')[0].click()"); await until(() => js(`music && music.title === ${JSON.stringify(SONG.title)}`), 'back here');
  w.play(null); await until(() => js("places.length === 1 && getComputedStyle($('places')).display === 'none'"), 'nothing here: no switch');
  w.phonePlay({ none: true, title: '' }); await until(() => js("!music && $('m-none').textContent === 'Nothing is playing'"), 'nothing anywhere'); await settled(); await shot('tray-music-nothing');
  assert.strictEqual(await js("getComputedStyle($('places')).display"), 'none');
  w.play(SONG); await until(() => js('!!music'), 'again');

  // ---- taken away with its x, back when it is played again; the tab is remembered; straight to the tray ----
  await js("$('m-x').click()"); await until(() => js('!music'), 'taken away');
  w.play({ ...SONG, position: 60 }); await tick(150); assert.strictEqual(await js('music'), null, 'and stays away');
  w.play({ ...SONG, state: 'paused' }); await tick(150); w.play(SONG); await until(() => js('!!music'), 'played again');
  await js("show('devices')"); await until(() => fs.existsSync(path.join(w.dir, 'data/notchie/tab.txt')) && fs.readFileSync(path.join(w.dir, 'data/notchie/tab.txt'), 'utf8') === 'devices', 'kept');
  await away(); await mode('rest'); await settled();
  // What opens the card and what the tray: a click each, a hold for one of them, or no card and the pointer alone.
  const press = async (ms) => { const b = await box('#pill'); mouse('mouseMove', b.x, b.y); mouse('mouseDown', b.x, b.y, { button: 'left', clickCount: 1 }); await tick(ms); mouse('mouseUp', b.x, b.y, { button: 'left', clickCount: 1 }); };
  await set({ peekOpen: 'click' }); await until(() => js("L.peek === 'click'"), 'the card with a click');
  await move('#pill'); await tick(350); assert.strictEqual(await js('mode'), 'rest', 'the pointer alone does nothing');
  await press(30); await mode('peek'); await press(30); await mode('tray'); await away(); await mode('rest'); await settled();
  await set({ open: 'hold', wait: 300 }); await until(() => js("L.open === 'hold'"), 'the tray with a hold');
  await press(30); await mode('peek'); await press(420); await mode('tray'); await tick(100); assert.strictEqual(await js('mode'), 'tray'); await away(); await mode('rest'); await settled();
  await set({ open: 'click', peekOpen: 'hold' }); await until(() => js("L.peek === 'hold'"), 'the card with a hold');
  await press(420); await mode('peek'); await tick(150); assert.strictEqual(await js('mode'), 'peek', 'letting go is not a click'); await away(); await mode('rest'); await settled();
  await set({ open: 'hover' }); await until(() => js('L.open'), 'open'); assert.strictEqual(await js('L.open'), 'click', 'with the card on, the pointer doesn’t open the tray');
  await set({ peek: 'tray' }); await until(() => js("!L.peek && L.open === 'hover'"), 'no small card');
  await js("last = 'devices'; 0");
  await move('#pill'); await mode('tray'); assert.strictEqual(await js('tab'), 'devices', 'where it was');
  await away(); await mode('rest'); await set({ peek: 'card', peekOpen: 'hover', open: 'click', wait: 450 });

  if (PART) return end();
  } else { w.play(SONG); await until(() => js('!!music'), 'the song'); }

  if (!PART || PART === 'new') {
  const set2 = (v) => w.call('set', v).then(() => tick(150)).then(take);
  // Hidden, without a small card: from the bar right to the menu.
  await set({ style: 'hidden', peek: 'tray', edge: 150 }); await mode('away');
  await js("window.modes = []; { const g = go; go = (m) => { modes.push(m); return g(m); }; } 0");
  mouse('mouseMove', W / 2, 1); await mode('tray');
  assert.deepStrictEqual(await js('modes'), ['bar', 'tray'], 'nothing between'); await away(); await mode('away');
  await set({ style: 'island', peek: 'card', clock: 'time', edge: 300, popSong: false }); await mode('rest');
  // The time, also with a song that is paused, or one without a cover.
  w.play({ ...SONG, state: 'paused' }); await until(() => js("!!music && !music.playing"), 'a paused song'); await settled();
  assert.ok(/\d/.test(await js("$('left-time').textContent")), 'the time all the same'); assert.ok(await js("+getComputedStyle($('art')).opacity < 0.05"), 'and no cover under it'); await shot('time-paused');
  w.play({ ...SONG, art: undefined, title: 'Bare' }); await until(() => js("!!music && music.title === 'Bare'"), 'one without a cover'); await settled(); await shot('time-bare');
  assert.ok(/\d/.test(await js("$('left-time').textContent")), 'the time in the cover’s place');
  w.play(SONG); await until(() => js("music.title === 'Paper Lanterns' && music.playing"), 'the song'); await settled(); await shot('waves');
  assert.ok(await js('!!wavingBy')); await set({ waves: false }); await until(() => js('!wavingBy'), 'the wave stands still');
  // A page that is smaller, picked with the pointer low in the big one: it stays open until the pointer has been on it.
  await click('#pill'); await mode('tray'); await js("show('today')"); await settled();
  const tall = await js("wrap.getBoundingClientRect().height"); await js("keep(() => show('focus'))"); await settled();
  const low = await js("wrap.getBoundingClientRect().height"); assert.ok(low < tall - 20, `${tall} → ${low}`);
  mouse('mouseMove', W / 2, tall - 4); await tick(500); assert.strictEqual(await js('mode'), 'tray', 'still there');
  mouse('mouseMove', W / 2, 60); await tick(80); assert.strictEqual(await js('roomy'), null, 'seen'); mouse('mouseMove', W / 2, tall + 20); await mode('rest');
  // What plays on the devices, left out with one click on the page and back.
  w.play(null); w.phonePlay({ app: 'Radio', title: 'Morning Show', artist: 'FM', state: 'playing', playing: true, position: 0, duration: 0 });
  await until(() => js("!!music && music.title === 'Morning Show'"), 'the phone’s'); await click('#pill'); await mode('tray'); await js("show('music')"); await settled(); await shot('media-devices');
  await click('#m-devs'); await until(() => js('!music && !L.devicesMedia'), 'left out'); await settled(); await shot('media-none');
  w.phonePlay({ app: 'Radio', title: 'Evening Show', artist: 'FM', state: 'playing', playing: true, position: 0, duration: 0 }); await tick(300); assert.strictEqual(await js('music'), null, 'and stays out');
  await click('#m-devs'); await until(() => js("!!music && music.title === 'Evening Show'"), 'back'); w.phonePlay({}); await away(); await mode('rest');
  // One device: its page, back again.
  await click('#pill'); await mode('tray'); await js("show('devices')"); await until(() => js("document.querySelectorAll('.dev').length === 2"), 'the devices'); await settled(); await shot('devices');
  await js("[...document.querySelectorAll('.dev')].find((d) => d.textContent.includes('Pixel')).click()");
  await until(() => js("document.querySelectorAll('#one .tile').length > 4"), 'all it can do'); await settled(); await shot('device-phone');
  await js("$('one-body').scrollTop = 9999"); await shot('device-phone-end');
  await js("[...document.querySelectorAll('#one .tile')].find((b) => b.textContent === 'Mirror screen').click()"); await until(() => w.did.some((x) => x[0] === 'screen'), 'its screen');
  await js("[...document.querySelectorAll('#one .tile')].find((b) => b.textContent === 'Lock').click()"); await until(() => w.did.some((x) => x[0] === 'ctl' && x[1].do === 'lock'), 'locked');
  await js("[...document.querySelectorAll('#one .tile')].find((b) => b.textContent === 'Torch').click()"); await tick(100);
  assert.ok(JSON.stringify([w.did, w.sent]).includes('torch'), 'its torch');
  // A long title keeps to its line, and the buttons stay beside it.
  assert.ok(await js("(() => { const l = [...document.querySelectorAll('#one .line2')].find((x) => x.querySelector('.what') && x.querySelector('button')); if (!l) return true; const t = l.querySelector('.what'), was = t.textContent; t.textContent = 'A very long title '.repeat(12); const o = l.getBoundingClientRect().right <= $('one-body').getBoundingClientRect().right + 1 && [...l.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= $('one-body').getBoundingClientRect().right); t.textContent = was; return o; })()"), 'a long title');
  await js("$('one-back').click()"); await js("[...document.querySelectorAll('.dev')].find((d) => d.textContent.includes('Studio')).click()"); await until(() => js("one && one.name === 'Studio' && !!document.querySelector('#one .tile')"), 'the computer'); await settled(); await shot('device-computer');
  await js("$('one-back').click()"); assert.strictEqual(await js('sect'), 'list');
  // Scrolled over the three: the next of them, not the next page.
  { const b = await box('#parts'); for (const [y, to] of [[-120, 'sound'], [120, 'list']]) { page.sendInputEvent({ type: 'mouseWheel', x: Math.round(b.x), y: Math.round(b.y), deltaX: 0, deltaY: y, canScroll: true }); await until(() => js(`sect === '${to}'`), `scrolled: ${to}`); await tick(300); } assert.strictEqual(await js('tab'), 'devices'); }
  // Sound: the output, each app.
  await js("[...$('parts').children][1].click()"); await until(() => js("document.querySelectorAll('#sound .mix').length === 3 && document.querySelectorAll('#sound .out').length === 2"), 'its volume, two outputs, two apps'); await settled(); await shot('sound');
  await js("document.querySelectorAll('#sound .out')[1].click()"); await until(() => w.did.some((d) => d[0] === 'output' && d[1] === 'mon'), 'the monitor');
  await js("document.querySelectorAll('#sound .mix button')[1].click()"); await until(() => w.did.some((d) => d[0] === 'mix' && d[1].name === 'Web' && d[1].mute === true), 'one app muted');
  await js("[...$('parts').children][2].click()"); await until(() => js("document.querySelectorAll('.blue').length === 2"), 'Bluetooth'); await settled(); await shot('bluetooth');
  await away(); await mode('rest'); await settled();
  // Its place: from the edge, over the taskbar, dragged.
  const wa = require('electron').screen.getPrimaryDisplay(), y0 = win.getBounds().y;
  await set2({ key: 'moveY', value: 40 }); assert.strictEqual(win.getBounds().y, y0 + 40, 'lower');
  await set2({ key: 'place', value: 'bottom-right' }); assert.deepStrictEqual([w.settings.moveY, win.getBounds().y + win.getBounds().height <= wa.workArea.y + wa.workArea.height], [0, true], 'clear of the taskbar');
  await set2({ key: 'taskbar', value: 'over' }); assert.strictEqual(win.getBounds().y + win.getBounds().height, wa.bounds.y + wa.bounds.height, 'or over it');
  await set2({ key: 'place', value: 'top' }); await set2({ key: 'place', value: 'manual' }); await mode('rest'); await settled();
  const b0 = win.getBounds(), at0 = w.settings.atX, p = await box('#pill');
  await js(`(() => { const e = (t, x, y) => new PointerEvent(t, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y, screenX: x + ${b0.x}, screenY: y + ${b0.y} }); $('pill').setPointerCapture = () => {}; $('pill').dispatchEvent(e('pointerdown', ${p.x}, ${p.y})); document.dispatchEvent(e('pointermove', ${p.x + 200}, ${p.y + 150})); window.ends = () => document.dispatchEvent(e('pointerup', ${p.x + 200}, ${p.y + 150})); })()`);
  await tick(120); assert.deepStrictEqual([win.getBounds().x - b0.x, win.getBounds().y - b0.y], [200, 150], 'it goes along');
  await js('ends()'); await tick(250); await take(); assert.ok(w.settings.atX > at0 && w.settings.atY > 5, `and stays: ${w.settings.atX}, ${w.settings.atY}`); await shot('dragged');
  // Headphones connect: Windows tells every window that a device came, and it looks once.
  await set({ place: 'top', stay: 2, tabColors: false }); await away(); await mode('rest'); await tick(4200);
  if (process.platform === 'win32') {
    assert.ok(win.isWindowMessageHooked(0x0219)); w.buds = true;
    const hwnd = win.getNativeWindowHandle().readUInt32LE(0);
    require('child_process').execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Name U -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'; [void][N.U]::PostMessage([IntPtr]${hwnd}, 0x0219, [IntPtr]7, [IntPtr]0)`]);
    await until(() => js("pop && pop.kind === 'blue' && pop.on && $('pop-title').textContent === 'Studio Buds'"), 'the headphones'); await settled(); await shot('pop-bluetooth'); await until(() => js('!pop'), 'gone again');
  }
  for (const [name, x] of [['charge', { kind: 'charge', level: 76 }], ['low', { kind: 'low', level: 12 }], ['here', { kind: 'here', title: 'Pixel', phone: true, level: 80 }], ['notify', { kind: 'notify', id: 'q', title: 'Ada North', text: 'The train leaves at 10:20. Shall I wait for you at the station?', app: 'Messages', icon2: SONG.art }]]) {
    await js(`popNext(); HEAR.pop({ pop: ${JSON.stringify(x)} })`); await until(() => js(`pop && pop.kind === '${name}'`), name); await tick(500); await shot(`pop-${name}`); await js('popNext()'); await tick(60);
  }
  // Its settings page: each of its tabs draws, a change is kept.
  const sp = new BrowserWindow({ width: 900, height: 660, show: false, webPreferences: { preload: path.join(APP, 'shared/plugin-page-preload.js'), sandbox: true, backgroundThrottling: false } });
  sp.webContents.ipc.handle('plugin-page', async (_e, m) => { if (!m.op) return { ok: true, value: null }; return w.host.call('notchie', m.op, m.args); });
  sp.webContents.on('console-message', (e) => { if (['error', 'warning'].includes(e.level)) errors.push(`settings: ${e.message}`); });
  await sp.loadFile(path.join(w.dir, 'plugins/notchie/ui/settings.html'), { query: { accent: '#0a84ff' } });
  const sj = (c) => sp.webContents.executeJavaScript(c); await until(() => sj("document.querySelectorAll('nav button').length > 8"), 'its tabs');
  for (const id of await sj('all.map((x) => x.id)')) { await sj(`document.querySelector('[data-tab="${id}"]').click()`); assert.ok(await sj("document.querySelectorAll('.row').length > 0"), id); if (shots) { await tick(120); fs.writeFileSync(path.join(shots, `settings-${id}.png`), (await sp.webContents.capturePage()).toPNG()); } }
  // The Widget has a page of its own, and its styles under the type.
  await set({ style: 'widget' }); await until(async () => { await sj('load()'); return sj("!!document.querySelector('[data-tab=\"widget\"]')"); }, 'the Widget’s page');
  for (const id of ['type', 'widget', 'position']) { await sj(`document.querySelector('[data-tab="${id}"]').click()`); assert.ok(await sj("document.querySelectorAll('.row').length > 0"), id); if (shots) { await tick(120); fs.writeFileSync(path.join(shots, `settings-w-${id}.png`), (await sp.webContents.capturePage()).toPNG()); } }
  await set({ style: 'island' }); await until(async () => { await sj('load()'); return sj("!document.querySelector('[data-tab=\"widget\"]')"); }, 'and only then');
  await sj("document.querySelector('[data-tab=\"shape\"]').click()"); await sj("(() => { const i = document.querySelector('[data-key=\"wider\"] input'); i.value = 130; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()"); await until(() => w.settings.wider === 130, 'the slider');
  // The pages by dragging: a widget to another place, wider, a page along the bar, a part hidden with a click.
  { const drag = (from, dx, dy) => sj(`(() => { const e = document.querySelector('${from}'), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, go = (k, a, b, on) => on.dispatchEvent(new PointerEvent(k, { bubbles: true, button: 0, clientX: a, clientY: b })); go('pointerdown', x, y, e); for (let i = 1; i <= 8; i++) go('pointermove', x + ${dx} * i / 8, y + ${dy} * i / 8, e); go('pointerup', x + ${dx}, y + ${dy}, e); })()`);
    const has = () => sj("[...document.querySelectorAll('.stage .tile')].map((x) => x.title)"), pagesNow = () => sj("[...document.querySelectorAll('.dock > div')].map((x) => x.dataset.id)");
    const mine = await w.call('layout', { a: 'add' }); await sj('load()'); await sj(`chosen = '${mine}'; document.querySelector('[data-tab="pages"]').click(); drawn = ''; draw()`); await until(async () => (await has())[0] === 'CPU', 'its widgets'); assert.deepStrictEqual((await has()).slice(0, 3), ['CPU', 'Memory', 'Batteries']);
    if (shots) { await tick(150); fs.writeFileSync(path.join(shots, 'editor.png'), (await sp.webContents.capturePage()).toPNG()); }
    const wide = await sj("document.querySelector('.stage .tile').offsetWidth"); await drag('.stage .tile', wide + 6, 0); await until(async () => (await has())[0] === 'Memory', 'dragged behind the next');
    await drag('.stage .tile .grip', wide + 6, 0); await until(() => sj("all.find((x) => x.id === 'pages').cards[0].rows[0].pages.find((x) => x.own).own.items[0].w === 2"), 'wider'); await until(() => js('L.layout.pages[0].items[0].w === 2'), 'on Notchie too'); await tick(80);
    const at = await pagesNow(); await sj(`document.querySelector('.dock [data-id="${at[1]}"]').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`); await until(async () => (await pagesNow())[0] === at[1], 'by the keyboard');
    await sj("(() => { for (const k of ['pointerdown', 'pointerup']) document.querySelector('.dock [data-id=\"music\"]').dispatchEvent(new PointerEvent(k, { bubbles: true, button: 0 })); })()"); await until(async () => (await has()).includes('Volume: shown'), 'another page');
    await sj("(() => { for (const k of ['pointerdown', 'pointerup']) document.querySelector('.stage [data-id=\"loud\"]').dispatchEvent(new PointerEvent(k, { bubbles: true, button: 0 })); })()"); await until(async () => (await has()).includes('Volume: hidden'), 'a part hidden');
    if (shots) { await tick(150); fs.writeFileSync(path.join(shots, 'editor-music.png'), (await sp.webContents.capturePage()).toPNG()); }
    await w.call('layout', { a: 'part', id: 'music', part: 'loud', value: true }); await w.call('layout', { a: 'move', id: at[1], by: 1 }); await w.call('layout', { a: 'remove', id: mine }); }
  await sj("document.querySelector('[data-tab=\"keys\"]').click()"); await sj("document.querySelector('[data-key=\"key:devices\"] .keys').click(); dispatchEvent(new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, altKey: true }))"); await until(() => sj("/Control \\+ Alt \\+ D/.test(document.querySelector('[data-key=\"key:devices\"]').textContent)"), 'a shortcut');
  sp.destroy();
  if (PART) return end();
  }
  if (!PART || PART === 'tray') {
  if (PART) { await click('#pill'); await mode('tray'); }
  // ---- devices ----
  w.phonePlays = { app: 'x', appName: 'Radio', title: 'Morning Show', artist: 'Radio One', playing: true, duration: 0, position: 0, art: SONG2.art };
  await js("show('devices')");
  await until(() => js("document.querySelectorAll('.dev:not(.blue)').length === 2"), 'both devices');
  await until(() => js("document.querySelector('#devices').textContent.includes('Morning Show')"), 'what the phone plays');
  await shot('tray-devices');
  await js("[...document.querySelectorAll('.dev')].find((d) => d.textContent.includes('Pixel')).querySelector('[title=\"Mirror its screen\"]').click()");
  await until(() => w.did.some((x) => x[0] === 'screen'), 'its screen');

  // ---- ReZume ----
  w.rezume({ id: '1', kind: 'web', title: 'How paper lanterns are made', url: 'https://example.com/', appName: 'Browser', ways: ['open'] });
  await until(() => js('!!offer'), 'the offer');
  await js("show('rezume')");
  await shot('tray-rezume');
  await js("document.querySelector('#o-foot .go').click()");
  await until(() => w.did.some((x) => x[0] === 'rezume' && x[1].a === 'take'), 'taken');
  w.rezume(null);
  await away();
  await mode('rest');

  // ---- the focus timer ----
  await click('#pill');
  await mode('tray');
  await js("show('focus')");
  await tick(60);
  await js("document.querySelector('#f-foot .go').click()");
  await until(() => js('!!focus && focus.running'), 'it runs');
  await shot('tray-focus');
  await js("[...document.querySelectorAll('#f-foot .btn')].at(-1).click()");
  await until(() => js('!focus'), 'it stops');
  await away();
  await mode('rest');

  // ---- files over it ----
  await js("(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.txt')); window.dt = d; document.getElementById('pill').dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: d })); })()");
  await mode('drop');
  await until(() => js("document.querySelectorAll('.target').length === 4"), 'where to');
  await js("document.querySelectorAll('.target')[1].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.dt }))");
  await shot('drop');
  await js("document.querySelectorAll('.target')[1].dispatchEvent(new DragEvent('dragleave', { bubbles: true, relatedTarget: null }))");
  await mode('rest');

  // ---- louder with the wheel ----
  await settled();
  const p = await box('#pill');
  mouse('mouseMove', p.x, p.y);
  await tick(200);
  w.sound.volume = 0.5; await js('setSound(0.5)');
  page.sendInputEvent({ type: 'mouseWheel', x: Math.round(p.x), y: Math.round(p.y), deltaX: 0, deltaY: 120, canScroll: true });
  await until(() => js("mode === 'pop' && pop.kind === 'volume'"), 'the volume');
  await shot('volume');
  await away();
  await until(() => js("mode === 'rest'"), 'and away');

  // ---- hidden: nothing at all, and a bar for the pointer at the edge ----
  await set({ style: 'hidden' });
  await mode('away');
  await settled();
  assert.ok(cuts.at(-1).height <= 4, 'a line at the edge, no more');
  await shot('hidden');
  mouse('mouseMove', W / 2, 1);
  await mode('bar');
  if (shots) { await tick(330); fs.writeFileSync(path.join(shots, 'hidden-bar.png'), (await page.capturePage()).toPNG()); }
  await until(() => js("mode === 'rest' || mode === 'peek'"), 'the pill');
  await away();
  await mode('away');
  mouse('mouseMove', W / 2, 1);
  await mode('bar');
  await away();
  await mode('away');

  // ---- behind an app in full screen ----
  w.full(true);
  await until(() => !win.isVisible(), 'out of the way');
  await js("window.late = []; new MutationObserver(() => late.push($('pop-title').textContent)).observe($('pop-title'), { childList: true, characterData: true, subtree: true }); 0");
  w.notice({ id: 'f1', app: 'a.b', appName: 'Mail', title: 'In the film', body: 'x' }); await until(() => js('waiting.length === 1'), 'it waits'); assert.strictEqual(await js("late.length + (mode === 'pop' ? 1 : 0)"), 0, 'not shown to nobody');
  w.full(false);
  await until(() => win.isVisible(), 'back'); await until(() => js("late.includes('In the film') && !waiting.length"), 'and then it shows');
  // While the tray is open they wait too, and show once it has closed; in its Notifications tab they are read already.
  await js("pop = null; waiting = []; clearTimeout(popTimer); inside = false; open('focus')"); await mode('tray'); w.notice({ id: 'f2', app: 'a.b', appName: 'Mail', title: 'Meanwhile', body: 'x' }); await until(() => js('waiting.length === 1'), 'it waits for the tray');
  await js('inside = false; settle(); 0'); await until(() => js("late.includes('Meanwhile')"), 'the tray closes all the same, and it shows');
  await js("pop = null; waiting = []; clearTimeout(popTimer); open('focus')"); await mode('tray'); w.notice({ id: 'f3', app: 'a.b', appName: 'Mail', title: 'Read', body: 'x' }); await until(() => js('waiting.length === 1'), 'one more'); await js("show('notifs')"); assert.strictEqual(await js('waiting.length'), 0, 'seen in the list');
  { const was = w.notifs.history; await js("HEAR.notifs({ list: [], phones: 1, off: true, system: false, why: '' })"); await tick(80); const b = await js("(() => { const p = $('n-none').getBoundingClientRect(), r = $('n-none').querySelector('.btn').getBoundingClientRect(); return { w: r.width / p.width, mid: Math.abs(r.left + r.width / 2 - p.left - p.width / 2) }; })()"); assert.ok(b.w < 0.6 && b.mid < 2, `its button has its own size, in the middle ${JSON.stringify(b)}`); await settled(); await shot('notifs-off'); w.notifs.history = was; }
  await js("inside = false; go(home())");

  if (PART) return end();
  }

  if (!PART || PART === 'more') {
  // ---- windows: apps in a row, an app's windows after its icon; one grabbed snaps where it's let go ----
  w.play(SONG);
  await until(() => js('!!music'), 'a song');
  await until(async () => !(await js('pop || waiting.length')), 'its news over');
  await click('#pill');
  await mode('tray');
  await js("show('windows')");
  await until(() => js("document.querySelectorAll('.app').length === 4"), 'four apps');
  assert.deepStrictEqual(await js("[...document.querySelectorAll('.app')].map((a) => a.querySelectorAll('.win').length)"), [2, 0, 0, 0]);
  await settled();
  await move('.app .win:last-child');
  await shot('tray-windows');
  const drag = async (from, x, y, name) => {
    const a = await box(from);
    mouse('mouseMove', a.x, a.y); mouse('mouseDown', a.x, a.y, { button: 'left', clickCount: 1 });
    mouse('mouseMove', a.x + 12, a.y + 12, { button: 'left', modifiers: ['leftButtonDown'] });
    await until(() => js("body.classList.contains('snapping')"), 'the screens');
    const s = await js("(() => { const r = document.querySelectorAll('.screen')[1].getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()");
    const to = [s[0] + s[2] * x, s[1] + s[3] * y];
    mouse('mouseMove', ...to, { button: 'left', modifiers: ['leftButtonDown'] });
    await tick(60);
    if (name) await tick(200);
    const lit = await js("[...document.querySelectorAll('.screen')].map((x) => [getComputedStyle(x.lastChild).opacity, x.lastChild.getBoundingClientRect().width / x.getBoundingClientRect().width])");
    if (name) assert.ok(lit[0][0] === '0' && Number(lit[1][0]) > 0.5 && Math.abs(lit[1][1] - 0.5) < 0.05, `where it goes is lit: ${JSON.stringify(lit)}`);
    if (name) await shot(name);
    mouse('mouseUp', ...to, { button: 'left', clickCount: 1 });
    await until(() => js("!body.classList.contains('snapping')"), 'let go');
    await tick(80);
    return w.did.filter((d) => d[0] === 'frame').at(-1);
  };
  assert.deepStrictEqual(await drag('.app .win:last-child', 0.9, 0.5, 'tray-snap'), ['frame', 12, [2880, 0, 960, 1040]], 'the right half of the other screen');
  assert.deepStrictEqual(await drag('.app:nth-child(2) .icon', 0.1, 0.1), ['frame', 21, [1920, 0, 960, 520]], 'a corner');
  assert.deepStrictEqual(await drag('.app:nth-child(2) .icon', 0.5, 0.5), ['frame', 21, [1920, 0, 1920, 1040]], 'all of it');
  assert.deepStrictEqual(await drag('.app:nth-child(2) .icon', 0.5, 0.9), ['frame', 21, [2560, 0, 640, 1040]], 'the middle third');
  // ---- the virtual desktops: a window dropped on one, a click goes there, folded away and back ----
  assert.strictEqual(await js("document.querySelectorAll('#desks .desk').length"), 4, 'three and a new one');
  const dropOn = async (from, to) => {
    const a = await box(from);
    mouse('mouseMove', a.x, a.y); mouse('mouseDown', a.x, a.y, { button: 'left', clickCount: 1 });
    mouse('mouseMove', a.x + 12, a.y + 12, { button: 'left', modifiers: ['leftButtonDown'] });
    await until(() => js("body.classList.contains('snapping')"), 'the screens');
    const b = await box(to);
    mouse('mouseMove', b.x, b.y, { button: 'left', modifiers: ['leftButtonDown'] });
    await tick(200);
    await shot('tray-desk-drop');
    mouse('mouseUp', b.x, b.y, { button: 'left', clickCount: 1 });
    await until(() => js("!body.classList.contains('snapping')"), 'let go');
  };
  await dropOn('.app:nth-child(2) .icon', '#snap-desks .desk:nth-child(3)');
  await until(() => w.did.some((d) => d[0] === 'deskmove' && d[1] === 21 && d[2] === 'd3'), 'moved to the third desktop');
  await js("document.querySelector('#w-foot .fold').click()");
  await until(() => js("!$('t-windows').classList.contains('desks')"), 'folded away');
  await js("document.querySelector('#w-foot .fold').click()");
  await until(() => js("$('t-windows').classList.contains('desks')"), 'and back');
  await click('#desks .desk:nth-child(2)');
  await until(() => w.did.some((d) => d[0] === 'desk' && d[1] === 'd2'), 'to the second desktop');
  w.desks.forEach((d) => { d.on = d.id === 'd1'; });
  await away(); await mode('rest');

  // ---- a window of any app, held by its title bar and brought here ----
  const hold = (at, x, y, id = 99) => js(`HEAR.carry({ ...${JSON.stringify({ at, x, y, id })}, w: innerWidth, h: innerHeight })`);
  const { board } = { board: await js('JSON.stringify(board)') };
  await js(`HEAR.carry({ at: 'start', id: 99, x: 230, y: 20, w: innerWidth, h: innerHeight, board: ${board} })`);
  await mode('carry'); await settled();
  const third = await box('#carry-desks .desk:nth-child(3)');
  await hold('move', third.x, third.y); await tick(150);
  await shot('carry');
  assert.strictEqual(await js("document.querySelectorAll('#carry-desks .over').length"), 1);
  await hold('end', third.x, third.y);
  await until(() => w.did.some((d) => d[0] === 'deskmove' && d[1] === 99 && d[2] === 'd3'), 'that window moved');
  await mode('rest');
  await js(`HEAR.carry({ at: 'start', id: 99, x: 230, y: 20, w: innerWidth, h: innerHeight, board: ${board} })`);
  await mode('carry');
  // On a part of a screen: it goes there.
  await js('pop = null; clearTimeout(popTimer); 0');
  const half = await js("(() => { const r = $('carry-screens').firstChild.getBoundingClientRect(); return { x: r.left + r.width * 0.92, y: r.top + r.height / 2 }; })()");
  await hold('move', half.x, half.y); await tick(200);
  await shot('carry-screen');
  await hold('end', half.x, half.y, 21);
  await until(() => w.did.some((d) => d[0] === 'frame' && d[1] === 21 && d[2].join() === '960,0,960,1040'), 'on the right half');
  await mode('rest');
  await js(`HEAR.carry({ at: 'start', id: 99, x: 230, y: 20, w: innerWidth, h: innerHeight, board: ${board} })`);
  await mode('carry');
  const n0 = w.did.length;
  await hold('off', 0, 0);
  await mode('rest');
  assert.strictEqual(w.did.length, n0, 'taken away again: nothing moved');

  // ---- the sound wave: two pictures in turn while it plays, still when paused or on battery ----
  const turns = async () => { const seen = new Set(); for (let i = 0; i < 12; i++) { seen.add(await js("$('right').querySelector('.bars').classList.contains('two')")); await tick(100); } return seen.size; };
  w.play(SONG); await until(() => js("!!(music && music.playing && $('right').querySelector('.bars'))"), 'the wave'); await away(); await mode('rest');
  assert.strictEqual(await turns(), 2, 'it waves');
  await js('power(false); 0'); assert.strictEqual(await turns(), 1, 'still on battery'); await js('power(true); 0');
  w.play({ ...SONG, state: 'paused' }); await until(() => js('!music || !music.playing'), 'paused');
  assert.strictEqual(await js('wavingBy'), 0, 'nothing runs when paused');
  // Paused for a while: the cover and the wave go, and are back with the song.
  await js("clearTimeout(staleBy); staleBy = 0; stale = true; go('rest')"); await settled(); assert.deepStrictEqual(await js("[$('right').hidden, getComputedStyle(art).opacity, wrap.getBoundingClientRect().width < 80]"), [true, '0', true], 'collapsed');
  w.play(SONG); await until(() => js('music && music.playing && !stale'), 'on again'); await settled(); assert.strictEqual(await js('getComputedStyle(art).opacity'), '1');
  await set({ alive: 'off' }); assert.strictEqual(await js('wavingBy'), 0, 'still, if that is wanted'); assert.ok(!await js('turnBy && turn')); await set({ alive: 'on' });
  w.play({ ...SONG, state: 'paused' }); await until(() => js('!music || !music.playing'), 'paused again');

  // ---- put away with a right click; held at the edge it comes back ----
  const p0 = await box('#pill');
  mouse('mouseMove', p0.x, p0.y); await tick(60);
  mouse('mouseDown', p0.x, p0.y, { button: 'right', clickCount: 1 }); await until(() => js("body.classList.contains('holding')"), 'the bar fills');
  await until(() => js('tucked && tucking'), 'going'); mouse('mouseUp', p0.x, p0.y, { button: 'right', clickCount: 1 });
  await tick(620); await shot('tuck');
  await mode('away');
  await js("HEAR.pop({ pop: { kind: 'note', title: 'x' } })");
  await tick(80);
  assert.strictEqual(await js('mode'), 'away', 'quiet while put away');
  await until(() => js('!move.frame && !face.springs.frame'), 'still'); await tick(500);
  assert.deepStrictEqual(await js("[!!face.springs.frame, !!move.frame, SongBeat.of.size, Beat.of.size, HillBeat.of.size, !!face.jamming, !!face.next, !!wavingBy, document.getAnimations().filter((a) => a.playState === 'running').length]"), [false, false, 0, 0, 0, false, false, false, 0], 'nothing runs');
  { const before = await js('music && music.title'); w.play({ ...SONG2 }); await tick(300); assert.strictEqual(await js('music && music.title'), before, 'and it hears of nothing'); }
  await set({ edge: 1000 }); await away(); await tick(60);
  mouse('mouseMove', p0.x, 1);
  await mode('bar');
  await away(); await mode('away'); // passed by only
  // Only the middle of the edge: not beside it, and at the side of the bar nothing flickers.
  mouse('mouseMove', p0.x - 80, 1); await tick(420); assert.strictEqual(await js('mode'), 'away', 'beside it: nothing'); await away();
  await js("window.modes = []; { const g = go; go = (m) => { modes.push(m); return g(m); }; } 0");
  for (let i = 0; i < 9; i++) { mouse('mouseMove', p0.x - 38 - (i % 3) * 3, 1 + (i % 2)); await tick(90); }
  assert.deepStrictEqual(await js('modes'), ['bar'], 'once, and it stays'); await away(); await mode('away');
  mouse('mouseMove', p0.x, 1);
  await mode('bar'); await tick(250); await shot('untuck');
  await until(() => js("!tucked && mode === 'peek'"), 'right to the small card, no pill first');
  await until(() => js(`!!music && music.title === ${JSON.stringify(SONG2.title)}`), 'the song that plays by now'); w.play(SONG); await until(() => js("music.title === 'Paper Lanterns'"), 'and the next');
  await away(); await mode('rest'); await tick(300);
  assert.strictEqual(await js('mode'), 'rest', 'and it stays');
  await click('#pill'); await mode('tray');
  await js("show('windows')");
  await until(() => js("document.querySelectorAll('.app').length === 4"), 'the apps again');
  await settled();
  w.did.length = 0;
  await click('.app:nth-child(3) .icon');
  await until(() => w.did.some((d) => d[0] === 'winRaise') || w.did.some((d) => d[0] === 'win'), 'to the front');
  await away();
  await mode('rest');

  // ---- where the sound goes, Bluetooth, the focus timer's lengths ----
  await click('#pill'); await mode('tray');
  await js("show('music')"); await settled();
  await until(() => js("!$('m-out').hidden"), 'two outputs');
  await click('#m-out'); await tick(60); await shot('tray-outputs');
  await click('#outs button:last-child');
  await until(() => w.did.some((d) => d[0] === 'output' && d[1] === 'mon'), 'the monitor');
  await js("show('devices'); toPart('bluetooth')");
  await until(() => js("document.querySelectorAll('.blue').length === 2 && document.querySelectorAll('.blue .btn').length === 1"), 'the headphones to connect, the mouse only listed');
  await shot('tray-bluetooth');
  await js("show('focus')"); await shot('tray-focus-lengths');
  await js("[...document.querySelectorAll('#f-foot button')][2].click()");
  await until(() => js('focus && focus.whole === 3000000'), '50 minutes');
  await js("[...document.querySelectorAll('#f-foot button')].find((b) => b.textContent === '+5').click()");
  await until(() => js('focus && focus.whole === 3300000'), 'and five');
  await js("send('focus', { a: 'stop' })");

  // ---- the phone's messages and notifications: read, answered, cleared ----
  await js("show('notifs')"); await until(() => js("document.querySelector('#t-notifs').classList.contains('empty') && /Nothing new/.test($('n-none').textContent)"), 'none yet');
  const note = (id, title, text, more) => ({ id, from: 'phone1', app: 'a.b', appName: 'Messages', title, body: text, at: Date.now() - 4 * 60000, ...more });
  w.notifs.history = [note('n1', 'Ada North', 'The train leaves at 10:20. Shall I wait for you at the station, or do we meet on the platform?', { reply: true, actions: ['Mark as read'] }), note('n2', 'Your parcel is here', 'At the desk downstairs', { appName: 'Post' }), note('n3', 'Weather', 'Rain from four', { appName: 'Weather' })];
  w.notice({ ...w.notifs.history.shift() });
  await until(() => js("document.querySelectorAll('.alert').length === 3"), 'three');
  assert.strictEqual(await js("document.querySelector('#tabs [aria-selected=true]').innerText.trim()"), 'Notifications', 'the open tab says its name');
  await js("document.querySelector('.alert .head').click()");
  await js("$('reply').value = 'On my way'; $('reply').oninput(); drawAlerts()"); assert.strictEqual(await js("$('reply').value"), 'On my way', 'news leaves what is typed');
  await shot('tray-notifs');
  assert.strictEqual(await js("[...document.querySelectorAll('.alert, .alert .top')].every((a) => a.scrollWidth <= a.clientWidth + 1 && a.getBoundingClientRect().right <= $('t-notifs').getBoundingClientRect().right + 1)"), true, 'nothing past the edge');
  await js("$('reply').onkeydown({ key: 'Enter' })"); await until(() => w.did.some((x) => x[0] === 'nreply' && x[1].id === 'n1' && x[1].text === 'On my way'), 'answered');
  await js("document.querySelector('.alert .head').click(); [...document.querySelectorAll('.alert .quick')].at(-1).click()");
  await until(() => js("document.querySelectorAll('.alert').length === 2"), 'cleared');
  await set({ private: true }); await until(() => js("!document.querySelector('.alert')"), 'hidden in privacy mode'); await set({ private: false });
  w.notifs.history = [];
  // Several at once: each has its turn.
  await away(); await mode('rest');
  await js("window.seenPops = []; new MutationObserver(() => seenPops.push($('pop-title').textContent)).observe($('pop-title'), { childList: true, characterData: true, subtree: true }); 0");
  for (const n of ['One', 'Two', 'Three']) w.notice({ id: `m${n}`, app: 'a.b', appName: 'Messages', title: n, body: 'A longer message that would not have fitted on the one line there was for it before' });
  await until(() => js("pop && pop.kind === 'notify'"), 'the first'); await settled(); await shot('pop-notify');
  await until(() => js("['One', 'Two', 'Three'].every((x) => seenPops.includes(x))"), 'all three', 12000);
  w.notifs.history = []; await js('pop = null; waiting = []; clearTimeout(popTimer); go(home())'); await mode('rest');
  await click('#pill'); await mode('tray'); await js("show('notifs')");

  // ---- batteries: every device's, behind the ring ----
  await until(() => js("cells.length === 2"), 'the phone and the laptop');
  await js("drawNow(); document.querySelector('#now svg').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
  await until(() => js("tab === 'power' && document.querySelectorAll('#cells .dev').length >= 2"), 'all of them'); await settled(); await shot('tray-power');
  await js("document.querySelector('#now svg').dispatchEvent(new MouseEvent('click', { bubbles: true }))"); assert.strictEqual(await js('tab'), 'notifs', 'and back');

  // ---- left while open: it closes, and only the pill opens it again, not where it was open ----
  await set({ open: 'hover' }); await js('inside = true; 0'); const px = await js('[innerWidth / 2, 150]');
  const reopened = await js("(async () => { let n = 0; const o = go; await new Promise((r) => { inside = true; leave(); setTimeout(r, 420); }); const m = mode; const e = new MouseEvent('mousemove', { bubbles: true, clientX: innerWidth / 2, clientY: Math.min(innerHeight - 4, 150) }); for (let i = 0; i < 12; i++) { document.documentElement.dispatchEvent(new MouseEvent('mouseenter', { clientX: innerWidth / 2, clientY: 150 })); document.body.dispatchEvent(e); await new Promise((r) => setTimeout(r, 60)); } return [m, mode, inside]; })()");
  assert.deepStrictEqual(reopened, ['rest', 'rest', false], `closed and stays so ${px}`);
  await set({ open: 'click' }); await js("open('focus')"); await mode('tray');

  // ---- the clipboard: kept only once asked for, copied back, hidden in privacy mode ----
  assert.deepStrictEqual(await js("[...document.querySelectorAll('#tabs button')].map((b) => b.dataset.tab)"), ['music', 'shelf', 'windows', 'devices', 'notifs', 'today', 'note', 'focus'], 'only the tabs there is something for, Notchie’s own not among them');
  await set({ clips: true });
  await until(() => js("L.tabs.includes('clips')"), 'the clipboard, once it is kept');
  await js("show('clips')"); await tick(80);
  for (const text of ['Platform 4, 10:20', 'https://example.com/trails', 'Bread, tea, two lemons']) w.inside().clips.add(text);
  await until(() => js("document.querySelectorAll('#clips .row').length === 3"), 'three');
  await shot('tray-clips');
  await js("$('find').value = 'TRAILS'; $('find').oninput()");
  assert.strictEqual(await js("document.querySelectorAll('#clips .row').length"), 1, 'found');
  await js("$('find').value = ''; $('find').oninput()");

  // ---- today ----
  const tray0 = () => BrowserWindow.getAllWindows()[0];
  const at = (min) => new Date(Date.now() + min * 60000).toISOString().replace(/[-:]|\.\d+/g, '');
  globalThis.fetch = async () => new Response(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Design review\r\nDTSTART:${at(12)}\r\nDTEND:${at(42)}\r\nLOCATION:https://meet.google.com/abc-defg-hij\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:b\r\nSUMMARY:Lunch with Ada\r\nDTSTART:${at(-10)}\r\nDTEND:${at(35)}\r\nLOCATION:Harbour cafe\r\nEND:VEVENT\r\nEND:VCALENDAR`);
  await w.call('calendar', { value: 'webcal://example.com/me.ics' });
  await js("show('today')");
  await until(() => js("document.querySelectorAll('#events .row').length === 2"), 'two events');
  await settled();
  await click('#add');
  await until(() => tray0().isFocusable(), 'the keyboard for a task');
  const write = async (text) => { for (const c of text) page.sendInputEvent({ type: 'char', keyCode: c }); await tick(40); page.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); };
  await write('Water the plants');
  await until(() => js("document.querySelectorAll('.task').length === 1"), 'a task');
  await write('23:59 Plan the sprint');
  await until(() => js("document.querySelectorAll('.task').length === 2"), 'one with a time');
  await js("[...document.querySelectorAll('.task')].find((x) => /Water/.test(x.textContent)).querySelector('.tick').click()");
  await until(() => js("$('tally').textContent === '1/2'"), 'done');
  await until(() => js("(() => { const m = (r) => (r.top + r.bottom) / 2; return Math.abs(m(document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect()) - m($('time').getBoundingClientRect())) < 1.6; })()"), 'Notchie level with the time');
  await shot('tray-today');
  assert.ok(await js("(() => { const p = $('pill').getBoundingClientRect(), t = $('tabs').getBoundingClientRect(), y = $('t-today').getBoundingClientRect(), n = $('now').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), b = document.querySelector('#tabs [aria-selected=\"true\"]').getBoundingClientRect(); const c = $('time').getBoundingClientRect(); return n.left <= c.left && c.right <= n.right + 1 && n.right <= f.left && n.bottom <= y.top + 1 && y.bottom <= t.top && t.bottom <= p.bottom && b.left >= t.left && b.right <= t.right; })()"), 'the date and Notchie on top, the page, the icons');
  assert.ok(await js("(() => { const p = $('pill').getBoundingClientRect(), g = $('month').getBoundingClientRect(), l = [...document.querySelectorAll('#grid button')].pop().getBoundingClientRect(); return document.querySelectorAll('#grid .today').length === 1 && document.querySelectorAll('#grid button').length % 7 === 0 && l.bottom <= p.bottom - 4 && g.right <= p.right; })()"), 'the month, inside');
  await js("[...document.querySelectorAll('.task')].find((x) => /Water/.test(x.textContent)).querySelector('.text').click()");
  assert.strictEqual(await js("$('add').value"), 'Water the plants');
  await js("$('add').value = 'Water the trees'"); page.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  await until(() => js("[...document.querySelectorAll('.task')].some((x) => /trees/.test(x.textContent))"), 'changed');
  await js("$('after').click()"); await js("[...document.querySelectorAll('#grid button:not(.other)')][9].click()");
  assert.strictEqual(await js("document.querySelectorAll('#events .row').length"), 0, 'another day has its own');
  await js("$('which').click()");
  await until(() => js("document.querySelectorAll('#events .row').length === 4"), 'back to today');
  await js("document.querySelector('.task .off').click()");
  await until(() => js("document.querySelectorAll('.task').length === 1"), 'removed');
  await js("document.querySelector('#events .btn').click()");
  await until(() => w.opened.includes('https://meet.google.com/abc-defg-hij'), 'joined');

  // ---- the ring: the battery, and nothing on a computer without one ----
  await js('HEAR.battery({ has: false }); 0'); assert.deepStrictEqual(await js("[$('gone').style.display, $('now').title]"), ['', 'Pixel 80%'], 'a computer without a battery: a connected device’s');
  await js('var kept0 = cells; cells = []; drawNow(); 0'); assert.strictEqual(await js("$('gone').style.display"), 'none', 'none at all, no ring'); await js('cells = kept0; 0');
  await js('var kept = battery; battery = { level: 0.15 }; HEAR.battery({ has: true }); power(false); drawNow(); 0');
  assert.deepStrictEqual(await js("[$('gone').style.display, $('gone').getAttribute('class'), $('gone').querySelector('.on').style.strokeDashoffset, $('now').title]"), ['', 'low', '0.85', 'Battery 15%']);
  await js('battery.level = 0.6; power(true); drawNow(); 0'); assert.deepStrictEqual(await js("[$('gone').getAttribute('class'), $('now').title]"), ['charging', 'Battery 60%, charging']);
  await shot('tray-battery');
  await js('battery = kept; HEAR.battery({ has: false }); 0');

  // ---- nothing plays: the small card has the time, the date and what comes next ----
  await js("var tune = music; music = null; body.classList.remove('song'); go('rest'); look(); go('peek')");
  await until(() => js("(document.querySelector('[data-id=next] b') || { textContent: '' }).textContent !== ''"), 'what comes next'); await settled(); await shot('glance');
  assert.deepStrictEqual(await js("(() => { const p = wrap.getBoundingClientRect(), f = document.querySelector('#face [data-p=skin]').getBoundingClientRect(), g = document.querySelector('[data-id=next] .sub').getBoundingClientRect(); return [$('g-time').textContent === hm(Date.now()), $('g-date').textContent === dateOf(Date.now()), document.querySelector('[data-id=next] .sub').textContent !== '', g.bottom <= p.bottom, f.right <= p.right && f.left > p.left + p.width / 2, getComputedStyle($('gp-music')).display]; })()"), [true, true, true, true, true, 'none']);
  assert.ok(await js("(() => { const r = ['#g-time', '#g-date', '[data-id=next] b', '[data-id=next] .sub'].map((q) => document.querySelector(q).getBoundingClientRect()); return r.every((x, i) => (!i || x.top >= r[i - 1].bottom - 0.5)); })()"), 'one below the other');
  await js("HEAR.glance({ list: [] })"); await settled(); await shot('glance-free'); assert.ok(await js("wrap.getBoundingClientRect().height < 90"), 'shorter with nothing on');
  await js("music = tune; go('rest')"); await mode('rest'); await js("HEAR.toggle({ tab: 'today' })"); await mode('tray');

  // ---- a shortcut for each page: listed, set, cleared ----
  const key = async (id) => (await w.call('settings')).find((x) => x.id === 'keys').cards.flatMap((c) => c.rows).find((x) => x.args.id === id);
  assert.deepStrictEqual([(await key('today')).value, (await key('sound')).label], ['', 'Open Sound'], 'all there from the start');
  await w.call('key', { id: 'today', value: 'Control+Alt+T' }); assert.strictEqual((await key('today')).value, 'Control+Alt+T', 'set');
  await w.call('key', { id: 'today', value: '' }); assert.strictEqual((await key('today')).value, '', 'cleared');
  await js("HEAR.toggle({ tab: 'today' })"); await mode('rest').catch(() => {}); await js("HEAR.toggle({ tab: 'today' })"); await mode('tray');
  assert.strictEqual(await js('tab'), 'today', 'what the keys do');
  await until(() => js("document.activeElement.id === 'add'"), 'ready to type');

  // ---- ask: only with a key ----
  assert.ok(!(await js("L.tabs.includes('ask')")));
  await w.call('gemini', { value: 'k' });
  await until(() => js("L.tabs.includes('ask')"), 'its tab');
  let told = null, say2 = null;
  globalThis.fetch = (url, o) => { told = { url, key: o.headers['x-goog-api-key'], body: JSON.parse(o.body) }; return new Promise((r) => { say2 = (x, status = 200) => r(new Response(JSON.stringify(x), { status })); }); };
  await js("show('ask')"); await settled(); await shot('tray-ask-empty');
  await click('#ask'); await write('Plan a weekend in Bandung');
  await until(() => js('talk.busy'), 'asked'); await settled(); await shot('tray-ask-busy');
  say2({ candidates: [{ content: { parts: [{ text: 'hm', thought: true }, { text: 'Saturday: coffee and a slow walk along **Braga Street**. Sunday: sunrise at the volcano crater, then the hot springs.' }] } }] });
  await until(() => js("document.querySelectorAll('#talk .it').length === 1 && !talk.busy"), 'answered');
  assert.deepStrictEqual([/gemini-3\.5-flash-lite:generateContent$/.test(told.url), told.key, /\*|hm/.test(await js("$('talk').textContent"))], [true, 'k', false]);
  await settled(); await tick(200); await shot('tray-ask');
  await write('And Monday?'); await until(() => told.body.contents.length === 3, 'with the talk so far');
  say2({ error: { message: 'x' } }, 429);
  await until(() => js("!!document.querySelector('#talk .bad')"), 'why it failed');
  assert.strictEqual(await js("$('ask').value"), 'And Monday?', 'to send again');
  await js("$('ask').value = ''; [...document.querySelectorAll('#a-foot .btn')].pop().click()");
  await until(() => js("!document.querySelector('#talk .me')"), 'a new chat');
  await js("document.activeElement.blur(); type(false)");
  await js("show('today')"); await tick(150);

  // ---- privacy mode ----
  await set({ private: true });
  await until(() => js('L.private'), 'private');
  assert.ok(await js("$('t-note').classList.contains('empty')"), 'the notes too');
  const seen = await js("document.getElementById('pill').textContent");
  for (const x of ['Paper Lanterns', 'Design review', 'lemons']) assert.ok(!seen.includes(x), `${x} is hidden`);
  await shot('tray-private');
  await set({ private: false });
  await until(() => js('!L.private'), 'no longer');

  // ---- the note ----
  const tray = BrowserWindow.getAllWindows()[0];
  assert.strictEqual(tray.isFocusable(), false);
  await js("show('note')"); await settled();
  await click('#note');
  await until(() => tray.isFocusable(), 'the keyboard, once the note is clicked');
  for (const c of 'Buy film') page.sendInputEvent({ type: 'char', keyCode: c });
  await until(() => js("$('note').value === 'Buy film'"), 'typed');
  await shot('tray-note');
  await away(); await tick(700);
  assert.strictEqual(await js('mode'), 'tray', 'it stays while something is typed');
  const kept = () => { const f = fs.readdirSync(w.dir, { recursive: true }).find((x) => /notes\.json$/.test(x)); return f ? JSON.parse(fs.readFileSync(path.join(w.dir, f), 'utf8')).join('|') : ''; };
  await until(() => kept() === 'Buy film', 'saved');
  await js("document.querySelector('#notes > button').click()");
  for (const c of 'Call Ada') page.sendInputEvent({ type: 'char', keyCode: c });
  await until(() => kept() === 'Buy film|Call Ada', 'a second note');
  assert.strictEqual(await js("[...document.querySelectorAll('#notes > div button')].map((b) => b.textContent).join('|')"), 'Buy film|Call Ada');
  await shot('tray-note');
  await js("document.querySelector('#notes > div button').click()");
  assert.strictEqual(await js("$('note').value"), 'Buy film');
  await js("document.querySelector('#notes .bin').click()");
  await until(() => kept() === 'Call Ada', 'deleted');
  await js("document.querySelector('#notes .bin').click()");
  await until(() => kept() === 'Buy film|Call Ada', 'and back');
  await js("notes = null; $('note').value = ''; HEAR.note({ notes: [{ id: 'x0', text: 'Buy film' }, { id: 'x1', text: 'Call Ada' }] })");
  assert.strictEqual(await js("$('note').value"), 'Buy film', 'read while the keyboard is already here');
  // Shared ones. Merely open, with the keyboard: what another computer wrote is taken, the caret stays, and a deleted one goes. Unsaved: what is typed stays.
  const said = (l) => js(`HEAR.note(${JSON.stringify({ shared: true, notes: l })})`), noteIs = () => js("[$('note').value, notes.length, $('note').selectionStart].join('|')");
  await said([{ id: 's1', text: 'one' }, { id: 's2', text: 'two' }]); await js("$('note').focus(); $('note').setSelectionRange(1, 1)");
  await said([{ id: 's1', text: 'one more' }, { id: 's2', text: 'two' }]); assert.strictEqual(await noteIs(), 'one more|2|1');
  await js("$('note').value = 'typed'; $('note').oninput()"); await said([{ id: 's1', text: 'far' }, { id: 's2', text: 'two' }]);
  assert.strictEqual(await js("$('note').value"), 'typed'); await js('clearTimeout(noteLater); noteLater = 0');
  await said([{ id: 's2', text: 'two' }]); assert.strictEqual(await js("[$('note').value, notes.length].join('|')"), 'two|1');
  // A new one, saved: its id comes, then the notes. It is there once.
  await js("freshNote(); $('note').value = 'new'; $('note').oninput(); clearTimeout(noteLater); noteLater = 0; HEAR.noted({ made: { [notes[noteAt].id]: 's3' } })");
  await said([{ id: 's2', text: 'two' }, { id: 's3', text: 'new' }]); assert.strictEqual(await js("notes.map((x) => x.id).join('|') + $('note').value"), 's2|s3new');
  await js("$('note').focus()");
  page.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await until(() => !tray.isFocusable(), 'and given back');
  assert.ok(tray.isAlwaysOnTop());
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1, 'all in the one window');
  await mode('rest');

  // ---- scrolled over the tray: the next tab, the one before ----
  await click('#pill'); await mode('tray');
  await js("show('music')"); await settled();
  const p1 = { ...await box('#tray'), y: (await box('#now')).y }, roll = async (deltaY) => { page.sendInputEvent({ type: 'mouseWheel', x: Math.round(p1.x), y: Math.round(p1.y), deltaX: 0, deltaY, canScroll: true }); await tick(330); return js('tab'); };
  assert.deepStrictEqual([await roll(-120), await roll(120)], ['music', 'music'], 'up and down over a page never leaves it');
  const swipe = async (deltaX, deltaY = 0) => { page.sendInputEvent({ type: 'mouseWheel', x: Math.round(p1.x), y: Math.round(p1.y), deltaX, deltaY, canScroll: true }); await tick(330); return js('tab'); };
  assert.deepStrictEqual([await swipe(-120), await swipe(-120, -30), await swipe(120), await swipe(120), await swipe(120)], ['shelf', 'windows', 'shelf', 'music', 'music'], 'to the side it does, from anywhere');
  // A swipe that drifts keeps the way it started: mostly down later, still one tab; and one that starts down never turns the page.
  const drift = (steps) => js(`(() => { const at = $('now'); for (const [deltaX, deltaY] of ${JSON.stringify(steps)}) at.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true })); return tab; })()`);
  await tick(320); assert.strictEqual(await drift([[20, 4], [20, 30], [20, 30]]), 'shelf', 'started to the side'); await tick(320); await js("show('music')");
  await tick(320); assert.strictEqual(await drift([[2, 20], [40, 20], [60, 10]]), 'music', 'started down'); await tick(320);
  // The volume: a notch is 4 %, a touchpad's small steps add up to it.
  { const lvl = () => js('Math.round(sound.level * 100)'), small = (dy, n) => js(`(() => { const r = wrap.getBoundingClientRect(), was = mode; mode = 'rest'; for (let i = 0; i < ${n}; i++) dispatchEvent(new WheelEvent('wheel', { deltaY: ${dy}, clientX: r.left + r.width / 2, clientY: r.top + 5 })); mode = was; clearTimeout(popTimer); pop = null; })()`);
    await js("sound = { ...(sound || {}), level: 0.4, muted: false }; popNow2 = popNow; 0"); await js('popNow = () => {}; 0'); await small(-5, 20); assert.strictEqual(await lvl(), 44, 'twenty small ones are a notch'); await tick(300); await small(100, 1); assert.strictEqual(await lvl(), 40); await js('popNow = popNow2; 0'); }
  // Over the icons the wheel turns the pages.
  const p2 = await box('#tabs'); await tick(300); page.sendInputEvent({ type: 'mouseWheel', x: Math.round(p2.x), y: Math.round(p2.y), deltaX: 0, deltaY: -120, canScroll: true });
  await until(() => js("tab === 'shelf'"), 'the wheel over the icons');

  // ---- the title now and then ----
  await away();
  await mode('rest');
  await settled();
  w.play(SONG); await until(() => js('music && music.playing && !stale'), 'it plays');
  const wide = () => js("Math.round(wrap.getBoundingClientRect().width / L.k / L.q)");
  await settled(); const short = await wide(); assert.ok(short <= 128, `short as it rests: ${short}`);
  await js("$('rest-title').textContent = music.title; widen(true); 0"); await settled(); assert.strictEqual(await wide(), 196, 'room for the title');
  await shot('rest-title');
  await js('widen(false); 0'); await settled(); assert.strictEqual(await wide(), short, 'and back');
  await js('titles()');
  if (PART) return end();
  }
  if (PART !== 'mac') {

  // ---- every shape, place, face and colour, drawn ----
  for (const [name, v] of Object.entries({ notch: { style: 'notch' }, spot: { style: 'spot' }, mini: { style: 'island', size: 'mini' }, micro: { style: 'island', size: 'micro' }, 'micro-spot': { style: 'spot', size: 'micro' }, 'white-notchie': { style: 'island', theme: 'white', face: 'notchie' }, 'white-cat': { style: 'island', theme: 'white', face: 'cat' }, 'corner-pause': { place: 'bottom-right', theme: 'plum', face: 'bunny', right: 'pause' }, 'notch-left': { place: 'top-left', style: 'notch', theme: 'ocean', face: 'cat', right: 'bars' }, 'large-pixel': { place: 'bottom', style: 'island', size: 'large', face: 'eyes', theme: 'graphite' } })) {
    await set(v);
    await mode('rest');
    await shot(`look-${name}`);
    if (v.style === 'notch' || v.place) { await click('#pill'); await mode('tray'); await shot(`look-${name}-tray`); const o = await js("(() => { const r = document.getElementById('pill').getBoundingClientRect(); return [r.left >= -12, r.top >= -1, r.right <= innerWidth + 1, r.bottom <= innerHeight + 1]; })()"); assert.deepStrictEqual(o, [true, true, true, true], `${name}: inside its window`); await away(); await mode('rest'); }
  }

  // ---- the time at rest ----
  w.play(null); await until(() => js('!music'), 'quiet').catch(() => js("HEAR.music({ music: null })"));
  for (const [name, v] of Object.entries({ time: { clock: 'time', width: 'wide' }, date: { clock: 'date', width: 'wide' }, narrow: { clock: 'date', width: 'narrow' } })) {
    await set({ style: 'island', place: 'top', size: 'small', theme: 'black', ...v }); await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go('rest')"); await settled(); await tick(250); await shot(`clock-${name}`);
    const c = await js("(() => { const p = $('pill').getBoundingClientRect(), t = $('left-time').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(); return [t.width > 20, t.left > p.left, t.right <= f.left, f.right <= p.right].join(); })()");
    assert.strictEqual(c, 'true,true,true,true', `the clock, ${name}`);
  }
  await set({ clock: 'round', width: 'narrow' }); await js("go('rest')"); await settled(); { const b = await box('#wrap'); assert.ok(Math.abs(b.w - b.h) < 2, `round: ${b.w} by ${b.h}`); } await shot('rest-round');
  // ---- its own width and height, as it rests ----
  await set({ clock: 'off' }); await js("go('rest')"); await settled(); const b1 = await box('#wrap');
  await set({ wider: 200, taller: 150 }); await settled(); const b2 = await box('#wrap');
  assert.ok(Math.abs(b2.w / b1.w - 2) < 0.05 && Math.abs(b2.h / b1.h - 1.5) < 0.05, `${b1.w} by ${b1.h}, then ${b2.w} by ${b2.h}`); await shot('rest-larger');
  await set({ wider: 70, taller: 75 }); await settled(); await shot('rest-smaller');
  await set({ wider: 100, taller: 100 });
  await set({ clock: 'off', width: 'wide' });

  // ---- its moods: each drawn, and still again once it's over: nothing runs ----
  await set({ style: 'island', place: 'top', size: 'large', theme: 'black', face: 'notchie', blink: false, shift: false, acts: true, sleep: false });
  w.play(null);
  await until(() => js('!music'), 'quiet').catch(() => js("HEAR.music({ music: null })"));
  await click('#pill');
  await mode('tray');
  await js("face.setPhones(false)");
  for (const m of ['happy', 'joy', 'naughty', 'cheeky', 'sad', 'love', 'kiss', 'angry', 'sulk', 'cat', 'bunny', 'yawn', 'asleep']) { await js(`face._stop(); face._be('${m}', { px: 0, py: 0, lx: 0, ly: 0 })`); await tick(shots ? 100 : 60); await shot(`mood-${m}`); }
  await js("void face.act('charge')"); await tick(300);
  if (shots) fs.writeFileSync(path.join(shots, 'mood-zapped.png'), (await page.capturePage()).toPNG());
  await tick(3400);
  await js("face._stop(); clearTimeout(face.always)");
  await until(() => js('!face.springs.frame && !move.frame'), 'still');
  await js("face.setPhones(true)"); await tick(1300);
  if (shots) fs.writeFileSync(path.join(shots, 'mood-phones.png'), (await page.capturePage()).toPNG());
  await away();
  await mode('rest');

  if (PART) return end();
  }
  // ---- a Mac's own notch: round it, with nothing drawn on it, or an island under it ----
  { const real = BrowserWindow.getAllWindows()[0], z = real.getBounds(); real.setBounds({ ...z, x: z.x - Math.round((580 - z.width) / 2), width: 580, height: 400 }); await tick(150); } // as big as on a Mac at this size
  const mac = (o) => js(`HEAR.look({ look: { ...L, k: 1, q: 1, ...${JSON.stringify(o)} } })`);
  w.play(SONG2);
  await until(() => js('!!music'), 'a song');
  await js("send('targets'); clearTimeout(popTimer); pop = null; waiting = []; body.classList.remove('hush')");
  await mac({ style: 'notch', notch: { width: 190, height: 38 }, under: 0, edge: 2000 });
  // Put away there and back again: a square out of the notch, with Notchie in it.
  await js("go('rest')"); await settled(); await js('tuck(20)'); await tick(430);
  const id = await js("(() => { const p = wrap.getBoundingClientRect(), s = $('scan').getBoundingClientRect(), f = document.querySelector('#face [data-p=skin]').getBoundingClientRect(); return [mode, p.width >= 190, f.top >= 38, f.left >= s.left && f.right <= s.right && f.bottom <= s.bottom, s.bottom <= p.bottom, getComputedStyle($('bar')).opacity]; })()");
  if (!id.slice(0, 5).every(Boolean)) console.error(await js("JSON.stringify([wrap, $('scan'), document.querySelector('#face [data-p=skin]'), $('bar')].map((e) => e.getBoundingClientRect()))"));
  await shot('mac-tuck');
  assert.deepStrictEqual(id, ['bar', true, true, true, true, '0'], 'below the notch, inside its marks');
  await mode('away'); await js('near = false; enter()'); await tick(430); await shot('mac-id'); await until(() => js("!tucked && ['rest', 'peek'].includes(mode)"), 'and back'); await js('leave()'); await mode('rest');
  // Nothing plays: the time and the rest below the notch.
  await js("clear(); inside = true; var tune = music; music = null; go('rest'); look(); go('peek')"); await settled(); await js("HEAR.glance({ list: [{ title: 'Design review', at: Date.now() + 720000, end: Date.now() + 2520000 }] })"); await settled(); await shot('mac-glance');
  assert.ok(await js("$('g-time').getBoundingClientRect().top >= 38 && document.querySelector('[data-id=next] .sub').getBoundingClientRect().bottom <= wrap.getBoundingClientRect().bottom"), 'all below it');
  await js("inside = false; music = tune; go('rest')"); await mode('rest'); await settled();
  // Without Notchie: a line that fills round the notch, below it and beside it.
  await mac({ face: 'none' }); await js("go('rest')"); await settled(); await js('tuck(20)'); await mode('away'); await js('near = false; enter()'); await mode('bar'); await tick(500); await shot('mac-rim');
  assert.deepStrictEqual(await js("(() => { const r = $('rim').querySelector('.on').getBoundingClientRect(), p = wrap.getBoundingClientRect(); return [getComputedStyle($('rim')).opacity, getComputedStyle($('scan')).opacity, getComputedStyle($('bar')).opacity, r.width > 190, r.bottom > 38 && r.bottom <= p.bottom]; })()"), ['1', '0', '0', true, true], 'round it');
  await until(() => js("!tucked && ['rest', 'peek'].includes(mode)"), 'back'); await js('leave()'); await mode('rest'); await mac({ face: 'notchie' }); await settled();
  const NEWSES = { charge: { kind: 'charge', level: 76 }, blue: { kind: 'blue', on: true, audio: true, title: 'Studio Buds' }, notify: { kind: 'notify', id: 'q', title: 'Ada North', text: 'The train leaves at 10:20. Shall I wait for you at the station?', app: 'Messages', icon2: SONG.art }, arrived: { kind: 'arrived', id: 'f', title: 'Report.pdf', can: ['open', 'show'] } };
  for (const m of ['rest', 'peek', 'charge', 'blue', 'notify', 'arrived', 'devices', 'sound', 'bluetooth', 'one', 'tray', 'today', 'drop']) {
    if (NEWSES[m]) { await js("clearTimeout(popTimer); pop = null; waiting = []; go('rest')"); await js(`HEAR.pop({ pop: ${JSON.stringify(NEWSES[m])} }); clearTimeout(popTimer)`); await mode('pop'); } else if (['devices', 'sound', 'bluetooth', 'one'].includes(m)) {
      await js("clearTimeout(popTimer); pop = null; waiting = []; open('devices')"); await until(() => js('devs.length > 1'), 'the devices');
      if (m !== 'devices') { await js(m === 'one' ? "toPart('one', devs.find((d) => d.phone).id)" : `toPart('${m}')`); await until(() => js(`!!document.querySelector('${{ one: '#one .tile', sound: '#sound .mix', bluetooth: '.blue' }[m]}')`), m); }
    } else await js(m === 'tray' ? "open('music')" : m === 'today' ? "open('today')" : `go('${m}')`);
    await settled();
    await shot(`mac-${m}`);
    const hits = await js(`(() => { const p = wrap.getBoundingClientRect(), a = p.left + p.width / 2 - 95, b = a + 190; return [...document.querySelectorAll('#art, #pop-icon, .tile, .mix, .dev, #face [data-p="skin"], #left-time, #circle, #now, #time, button, b, .sub, input, .target')].filter((e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); let o = 1; for (let x = e; x; x = x.parentElement) o *= getComputedStyle(x).opacity; return s.visibility === 'visible' && o > 0.05 && r.width && r.top < 37.5 && r.right > a + 1 && r.left < b - 1; }).map((e) => e.id || e.className || e.tagName); })()`);
    assert.deepStrictEqual(hits, [], `${m}: nothing behind the notch`);
    if (m === 'tray') assert.ok(await js("(() => { const b = $('m-devs').getBoundingClientRect(), p = wrap.getBoundingClientRect(), t = $('time').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), off = (x) => x.width === 0 || b.right <= x.left || b.left >= x.right || b.bottom <= x.top || b.top >= x.bottom; return b.right <= p.right && b.top >= p.top && off(t) && off(f); })()"), 'its button clear of the time and Notchie');
    if (m === 'today') assert.ok(await js("(() => { const p = wrap.getBoundingClientRect(), c = p.left + p.width / 2, n = $('now').getBoundingClientRect(), d = $('time').getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(); return n.top >= p.top && n.bottom <= p.top + 38 && n.right <= c - 95 && $('date').scrollWidth <= $('date').clientWidth + 1 && d.left >= c + 95 && d.right <= f.left && f.right <= p.right && f.bottom <= p.top + 40; })()"), 'the date left of the notch, the time and Notchie right of it');
  }
  // Every size, round the same notch: Notchie stands beside it, whatever else is there.
  // The wave has Notchie's place while the song plays; Notchie comes for a moment, and stays when it is paused.
  await js('saw(); aging = () => {}; clearTimeout(staleBy); stale = false; 0'); // (a paused song stays, for these)
  const who = () => js("[getComputedStyle(faceAt).opacity === '1', !$('right').hidden, Math.round(wrap.getBoundingClientRect().width)].join()");
  await mac({ right: 'bars', style: 'notch', notch: { width: 190, height: 38 }, under: 0 });
  await js("go('rest')"); await settled(); await shot('mac-wave');
  assert.strictEqual(await who(), 'false,true,266', 'the wave');
  await js("turn = true; go('rest')"); await settled(); await shot('mac-turn');
  assert.strictEqual(await who(), 'true,false,266', 'Notchie, no wider');
  await js("turn = false; go('rest')"); await settled();
  w.play({ ...SONG2, state: 'paused' }); await until(() => js('!music.playing'), 'paused'); await settled(); await tick(250);
  assert.strictEqual(await who(), 'true,false,266', 'paused: Notchie');
  for (const [size, [k, q]] of Object.entries(require('../lib/geo.js').SIZES)) for (const right of ['bars', 'dots', 'pause']) {
    await js("go('rest')");
    await mac({ k, q, right, style: 'notch', notch: { width: 190 / k, height: 38 / k }, under: 0 });
    await settled();
    if (right !== 'pause' || size === 'mini') await shot(`mac-rest-${size}-${right}`);
    const at = await js("(() => { const p = wrap.getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), a = art.getBoundingClientRect(), mid = p.left + p.width / 2; return { high: Math.round(p.height), wide: Math.round(p.width), seen: getComputedStyle(faceAt).opacity, free: f.left >= mid + 94 || f.right <= mid - 94, in: f.left >= p.left && f.right <= p.right, art: a.right <= mid - 94 && (f.left > a.right || f.left > mid) }; })()");
    assert.deepStrictEqual({ ...at, wide: 0 }, { high: 38, wide: 0, seen: '1', free: true, in: true, art: true }, `${size} ${right}, ${at.wide} wide`);
  }
  // Narrow, on a computer without a notch: the cover and Notchie, or the wave, close together and apart.
  for (const style of ['island', 'notch']) for (const [size, [k, q]] of Object.entries(require('../lib/geo.js').SIZES)) {
    await js("go('rest')");
    await mac({ k, q, style, narrow: true, notch: null, under: 0, right: 'bars' }); // (the song is paused: Notchie)
    await js("go('rest')"); await settled(); await tick(200);
    if (['small', 'micro'].includes(size)) await shot(`narrow-${style}-${size}`);
    const at = await js("(() => { const p = wrap.getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), a = art.getBoundingClientRect(); return { wide: Math.round(p.width), seen: getComputedStyle(faceAt).opacity, wave: !$('right').hidden, apart: a.right <= f.left, in: a.left >= p.left && f.right <= p.right && f.bottom <= p.bottom + 1 }; })()");
    assert.deepStrictEqual(at, { wide: Math.round(90 * q * k), seen: '1', wave: false, apart: true, in: true }, `${style} ${size}`);
  }
  w.play({ ...SONG2, state: 'playing' }); await until(() => js('music.playing'), 'playing'); await mac({ narrow: true, style: 'island', notch: null, under: 0, right: 'bars' });
  await js("go('rest')"); await settled(); await tick(250); await shot('narrow-wave');
  assert.strictEqual(await who(), 'false,true,90', 'narrow, the wave');
  await js('HEAR.music({ music: null })'); await js("go('rest')"); await settled(); await tick(250); await shot('narrow-alone');
  assert.strictEqual(await who(), 'true,false,60', 'narrow, Notchie alone');
  w.play({ ...SONG2, state: 'playing', title: 'Again' }); await until(() => js('!!music'), 'a song');
  await js('clearTimeout(popTimer); pop = null; waiting = []');
  await mac({ style: 'island', narrow: false, notch: null, under: 38 });
  await js("go('rest')"); await settled(); await shot('mac-island');
  assert.ok(await js('wrap.getBoundingClientRect().top >= 38'), 'the island is under it');
  return end();

  // ---- 2.2: lyrics beside the song and on the closed shape, answers in the pop-up, pages of one's own, and what the wheel does ----
  async function next22() {
    const T = (code) => js(`(() => { ${code} })()`), opt = async (key, value) => { await w.call('set', { key, value }); await tick(120); await take(); };
    const wheel = async (sel, dy) => { const b = await box(sel); mouse('mouseMove', b.x, b.y); page.sendInputEvent({ type: 'mouseWheel', x: Math.round(b.x), y: Math.round(b.y), deltaX: 0, deltaY: -dy, canScroll: true }); await tick(80); };
    globalThis.fetch = async () => new Response(JSON.stringify({ syncedLyrics: ['[00:10.00]We fold the summer light', '[00:30.00]into paper birds tonight', '[00:40.00]and send them through the sky', '[01:40.00]to find you by the sea', '[02:50.00]Home again, over the hills and the harbour and every light that is still on'].join('\n') }));
    await set({ lyrics: true, popSong: false, motion: 'none', clock: 'time' });
    w.play({ ...SONG, title: 'Paper Sky', position: 50 }); await until(() => js("!!music && music.title === 'Paper Sky' && !!music.art"), 'a song');
    await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; music.position = 50; music.heard = performance.now(); go('rest')");
    await until(() => js("body.classList.contains('lined') && $('rest-line').textContent === 'and send them through the sky'"), 'the line on the closed shape'); await settled();
    assert.ok(await T("const p = wrap.getBoundingClientRect(), l = $('rest-line').getBoundingClientRect(), a = art.getBoundingClientRect(); return Math.round(p.width / L.k / L.q) === 280 && l.left > a.right && l.right <= p.right && faceAt.style.opacity === '0'"), 'from the cover to the end');
    await shot('next-line');
    // paused the line goes and the shape is small again; on again it comes back by itself, nobody pointing at it
    { const wide = await js('wrap.getBoundingClientRect().width'); w.play({ ...SONG, title: 'Paper Sky', state: 'paused', position: 50 }); await until(() => js("!music.playing && !body.classList.contains('lined')"), 'no line while paused'); await settled(); assert.ok(await js('wrap.getBoundingClientRect().width') < wide - 40, 'small again');
      await tick(300); w.play({ ...SONG, title: 'Paper Sky', position: 50 }); await until(() => js("music.playing && body.classList.contains('lined') && $('rest-line').textContent === 'and send them through the sky'"), 'the line again'); await settled(); assert.strictEqual(await js('inside'), false); assert.ok(Math.abs(await js('wrap.getBoundingClientRect().width') - wide) < 2, 'as wide as before'); }
    // louder only on the shape itself: not beside it, where its window still is, nor on a pop-up that came in the way
    { const level = () => js('sound.level'), roll = (x, y) => js(`dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: ${x}, clientY: ${y} })); 0`); await js("sound = { ...(sound || {}), level: 0.4, muted: false }; 0"); const r = await js('(() => { const r = wrap.getBoundingClientRect(); return [r.left, r.right, r.top + r.height / 2, r.bottom]; })()');
      await roll(r[0] - 8, r[2]); await roll(r[1] + 8, r[2]); await roll((r[0] + r[1]) / 2, r[3] + 8); assert.strictEqual(await level(), 0.4, 'beside it nothing');
      await js("HEAR.pop({ pop: { kind: 'charge', level: 76 } })"); await mode('pop'); await settled(); await roll((r[0] + r[1]) / 2, r[2]); assert.strictEqual(await level(), 0.4, 'nor on other news'); await js('popNext(0)'); await mode('rest'); await settled();
      await roll((r[0] + r[1]) / 2, r[2]); assert.ok(Math.abs(await level() - 0.44) < 0.001, 'on it, louder'); await mode('pop'); await js("clearTimeout(popTimer); pop = null; waiting = []; go('rest')"); await settled(); }
    await js('music.position = 171; music.heard = performance.now(); sing(); 0'); await until(() => js("$('rest-line').classList.contains('over')"), 'a long one goes past');
    await js("music.position = 50; music.heard = performance.now(); open('music')"); await mode('tray'); await settled();
    await until(() => js("body.classList.contains('beside') && document.querySelector('#lines .on').textContent === 'and send them through the sky'"), 'beside the song');
    assert.ok(await T("const p = wrap.getBoundingClientRect(), l = $('lines').getBoundingClientRect(), on = document.querySelector('#lines .on').getBoundingClientRect(), k = $('m-volume').getBoundingClientRect(); return l.right < p.right && l.bottom <= p.bottom && Math.abs((on.top + on.bottom) / 2 - (l.top + l.bottom) / 2) < 3 && k.right < l.left && p.right <= innerWidth"), 'the one that is sung in the middle, all of it in the window');
    await shot('next-lyrics');
    await until(() => js("body.classList.contains('glow')"), 'the light of the cover'); await settled(); await shot('next-glow'); await js("inside = false; go('rest')"); assert.ok(!await js("body.classList.contains('glow')"), 'never on the closed shape'); await opt('glow', false); await js("open('music')"); await mode('tray'); await settled(); assert.ok(!await js("body.classList.contains('glow')"), 'off'); await opt('glow', true);
    w.did.length = 0;
    const was = await js("$('m-volume').value"); await wheel('#m-volume', 100); assert.ok(Number(await js("$('m-volume').value")) < Number(was) && await js("tab === 'music'"), 'over a slider it is the slider'); await wheel('#m-seek', -100);
    await until(() => w.did.some((x) => x[0] === 'media' && x[1] === 'seek'), 'and in the song');
    await opt('lyricsLook', 'under'); await until(() => js("$('t-music').classList.contains('sings') && !body.classList.contains('beside')"), 'or under it'); await settled(); await shot('next-under'); await opt('lyricsLook', 'beside');

    // the month
    await js("show('today')"); await settled(); const month = await js("$('which').textContent"); await wheel('#grid', 120); assert.notStrictEqual(await js("$('which').textContent"), month, 'another month'); assert.strictEqual(await js('tab'), 'today'); await wheel('#grid', -120); assert.strictEqual(await js("$('which').textContent"), month);

    // no device: Sound and Bluetooth are still there
    await js("show('devices'); 0"); await settled();
    assert.ok(await T("devs = []; drawDevices(); return $('t-devices').classList.contains('empty') && $('parts').getBoundingClientRect().height > 20 && [...$('parts').children].length === 3"), 'the parts stay'); await shot('next-no-device');
    await js("toPart('bluetooth')"); await until(() => js("$('blues').querySelectorAll('.dev').length === 2"), 'Bluetooth'); w.did.length = 0; await js("[...$('blues').querySelectorAll('.btn')][0].click()"); await until(() => js("joining === 'b1' && /Connecting/.test($('blues').textContent)"), 'on its way'); await shot('next-joining'); w.buds = true; await until(() => js("!joining && /Disconnect/.test($('blues').textContent)"), 'there');
    assert.deepStrictEqual(w.did.filter((x) => x[0] === 'bt'), [['bt', 'b1', true]]);

    // notifications: their page, and an answer in the pop-up
    const now = Date.now();
    w.notice({ id: 'm1', app: 'chat', appName: 'Chat', title: 'Ada North', body: 'Are you coming on Saturday? We leave at nine, by the old bridge.', reply: true, at: now - 60000, actions: [{ i: 0, label: 'Mark as read' }] });
    w.notice({ id: 'm2', app: 'mail', appName: 'Mail', title: 'Print shop', body: 'Your order is ready to collect.', reply: false, at: now - 900000, actions: [] });
    w.notice({ id: 'm3', app: 'chat', appName: 'Chat', title: 'Sam', body: 'Running five minutes late', reply: true, at: now - 30000, actions: [] });
    await js("waiting = []; show('notifs')"); await until(() => js("$('alerts').children.length === 3"), 'three'); await settled(); await shot('next-notifs');
    // a picture it came with: small at the side, whole once its card is opened, and one card open at a time
    { const was = w.notifs.history, pic = `data:image/png;base64,${require('electron').nativeImage.createFromBitmap(Buffer.alloc(320 * 180 * 4, 0x7f), { width: 320, height: 180 }).toPNG().toString('base64')}`;
      w.notifs.history = was.map((x, i) => (i < 2 ? { ...x, pic } : x)); await js("photos.clear(); show('home'); show('notifs')");
      await until(() => js("document.querySelectorAll('.photo img').length === 2 && [...document.querySelectorAll('.photo img')].every((i) => i.naturalWidth === 320)"), 'two small pictures'); await settled();
      assert.ok(await T("return [...document.querySelectorAll('.photo')].every((b) => { const r = b.getBoundingClientRect(), a = b.closest('.alert').getBoundingClientRect(); return r.right <= a.right && r.bottom <= a.bottom && !b.classList.contains('whole'); })"), 'in their cards');
      await shot('next-photos'); await js("document.querySelector('.photo').click()"); await until(() => js("document.querySelectorAll('.photo.whole').length === 1 && document.querySelector('.photo.whole').offsetHeight > 100"), 'opened'); await settled(); await shot('next-photo-open');
      await js("[...document.querySelectorAll('.alert')][2].querySelector('.head').click()"); assert.ok(await T("const o = document.querySelectorAll('.alert.open'); return o.length === 1 && o[0] === document.querySelectorAll('.alert')[2]"), 'only one open');
      await js("document.querySelector('.photo.whole').click()"); assert.strictEqual(await js("document.querySelectorAll('.alert.open').length"), 0, 'and small again'); w.notifs.history = was; await js("photos.clear(); show('home'); show('notifs')"); await until(() => js("!document.querySelector('.photo')"), 'none without one'); }
    assert.deepStrictEqual(await js("[...$('n-head').querySelectorAll('.chip')].map((b) => b.textContent.trim())"), ['All', 'Chat', 'Mail']);
    await js("$('n-head').querySelectorAll('.chip')[1].click()"); assert.strictEqual(await js("$('alerts').children.length"), 2); await js("$('n-head').querySelectorAll('.chip')[0].click(); $('alerts').querySelector('.quick').click()"); await until(() => js("!!$('reply')"), 'a box'); await settled(); await shot('next-notifs-open');
    await js("type(false); document.activeElement.blur(); inside = false; waiting = []; pop = null; go('rest')"); await settled(); w.did.length = 0;
    w.notice({ id: 'm4', app: 'chat', appName: 'Chat', title: 'Ada North', body: 'And bring the map', reply: true, at: Date.now(), actions: [{ i: 0, label: 'Mark as read' }] });
    await mode('pop'); await until(() => js("!!$('pop-box')"), 'its box'); await settled(); await shot('next-reply');
    assert.ok(await T("const p = wrap.getBoundingClientRect(), b = $('pop-box').getBoundingClientRect(); return b.bottom < p.bottom && b.left > p.left && b.width > 150 && !!document.querySelector('#pop-icon .app-sign, #pop-icon img')"), 'in the pop-up, with the app');
    await js("$('pop-box').focus(); $('pop-box').value = 'Will do'; $('pop-reply').querySelector('.send').click()"); await until(() => w.did.some((x) => x[0] === 'nreply'), 'sent'); assert.ok(JSON.stringify(w.did).includes('Will do'));
    await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go('rest')");

    // not looked at: its icon stays on the closed shape, and what opens is that notification; a right click puts away only what is there
    const right = async (sel, hold = 0) => { const b = await box(sel); mouse('mouseMove', b.x, b.y); mouse('mouseDown', b.x, b.y, { button: 'right', clickCount: 1 }); await tick(hold || 40); if (!hold) mouse('mouseUp', b.x, b.y, { button: 'right', clickCount: 1 }); await tick(60); };
    await js("saw(); clearTimeout(popTimer); pop = null; waiting = []; inside = false; go('rest')"); await settled();
    w.notice({ id: 'm5', app: 'com.mail', appName: 'Mail', title: 'Tickets', text: '', body: 'Two seats, row nine', reply: false, at: Date.now(), actions: [] }); await mode('pop'); await settled(); await shot('next-mail'); assert.ok(await js("!!document.querySelector('#pop-icon .app-sign svg')"), 'a drawn sign, no letter');
    await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go(home())"); await settled(); assert.ok(await js("!$('rest-news').hidden && $('rest-news').getBoundingClientRect().width > 10 && $('right').hidden"), 'its icon'); await shot('next-pending');
    await opt('show', 'live'); w.play({ ...SONG, title: 'Paper Sky', state: 'paused' }); await tick(200); assert.strictEqual(await js('home()'), 'rest', 'also where only live things show'); await opt('show', 'always'); assert.strictEqual(await T("const was = L.style; L.style = 'hidden'; inside = false; const h = home(); L.style = was; return h"), 'away', 'not where Notchie is hidden'); w.play({ ...SONG, title: 'Paper Sky' }); await until(() => js('music.playing'), 'plays');
    await js("inside = false; go('rest')"); await settled(); w.did.length = 0; await right('#rest-news'); await until(() => js("!!music && $('rest-news').hidden"), 'read, and only that'); assert.ok(!w.did.some((x) => x[0] === 'ndismiss'), 'still on the phone');
    w.notice({ id: 'm6', app: 'chat', appName: 'Chat', title: 'Sam', body: 'Here now', reply: true, at: Date.now(), actions: [] }); await mode('pop'); await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go(home())"); await settled(); await js("open()"); await mode('tray'); assert.deepStrictEqual(await js("[tab, told, unseen.size]"), ['notifs', 'm6', 0], 'opened at it');
    await js("inside = false; go('rest')"); await settled(); await right('#pill'); await until(() => js('!music'), 'only the song goes'); assert.ok(!await js('tucked')); await js("inside = false; go('rest')"); await settled();

    // the small card: its pages, scrolled through, only those with something in them
    const card = () => js("[gp, gpages().join(), $('g-dots').getBoundingClientRect().height > 0 ? $('g-dots').children.length : 0]"), fits = (sel) => T(`const p = wrap.getBoundingClientRect(), f = document.querySelector('#face [data-p=skin]').getBoundingClientRect(); return [...document.querySelectorAll('${sel}')].every((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= p.left && r.right <= p.right + 0.5 && r.bottom <= p.bottom && (r.right <= f.left + 1 || r.top >= f.bottom - 1 || r.left >= f.right); })`);
    const point = async () => { await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go('rest')"); await settled(); await js("inside = true; look(); go('peek')"); await tick(150); await settled(); };
    const hush = async (what) => { await mode('pop'); await js("clearTimeout(popTimer); pop = null; waiting = []; inside = false; go(home())"); return what; };
    // all read, nothing on: a greeting, then Notchie
    for (const [h, t] of [[8, 'Good morning'], [14, 'Good afternoon'], [19, 'Good evening'], [23, 'Sweet dreams'], [3, 'Sweet dreams']]) assert.strictEqual(await T(`const D = Date; try { Date = class extends D { getHours() { return ${h}; } }; return greet(); } finally { Date = D; }`), t);
    await point(); assert.deepStrictEqual(await card(), ['home', 'home', 0], 'no dots'); assert.ok(await js("body.classList.contains('hello') && faceAt.style.opacity === '0' && $('g-hello').textContent === greet()"), 'the greeting'); assert.deepStrictEqual(await js("(() => { const was = L.hours, e = $('g-time'), at = new Date(2026, 0, 5, 15, 11).getTime(), out = []; for (const h of ['12', '24']) { L.hours = h; timeIn(e, at); const a = e.querySelector('.ap'); out.push(e.textContent === hm(at), a ? parseFloat(getComputedStyle(a).fontSize) < 15 : null); } L.hours = was; timeIn(e, Date.now()); return out; })()"), [true, true, true, null], 'AM and PM small, none with 24 hours'); await tick(250); assert.ok(await T("const p = wrap.getBoundingClientRect(), t = document.createRange(); t.selectNodeContents($('g-time')); const h = $('g-hello').getBoundingClientRect(); return t.getBoundingClientRect().right < h.left && h.right < p.right"), 'beside the time'); await shot('next-hello');
    await until(() => js("!body.classList.contains('hello')"), 'it goes'); await settled(); assert.deepStrictEqual(await js("[faceAt.style.opacity, move.to.fs, move.to.w, move.to.h]"), ['1', 1.5, 206, 72], 'Notchie comes, as large as ever'); await shot('next-idle');
    // only the song: the wheel is the volume
    w.play({ ...SONG, title: 'Night Boat', position: 50 }); await until(() => js("!!music && !!music.art"), 'a song'); await point(); assert.deepStrictEqual(await card(), ['music', 'music', 0]); assert.deepStrictEqual(await js('[move.to.w, move.to.h]'), [270, 118], 'the size it was'); await until(() => js('!!sound && sound.level !== null'), 'the sound').catch(() => js("send('sound')")); w.did.length = 0; await wheel('#pill', 100); await until(() => w.did.some((x) => x[0] === 'volume'), 'the volume');
    // unread: it opens at them, two at most
    w.notice({ id: 'm7', app: 'mail', appName: 'Mail', title: 'Print shop', body: 'Your order is ready to collect', reply: false, at: Date.now() - 9000, actions: [] }); await hush(); w.notice({ id: 'm8', app: 'chat', appName: 'Chat', title: 'Ada North', body: 'On the platform, where are you?', reply: true, at: Date.now(), actions: [] }); await hush();
    await js("HEAR.rezume({ offer: { kind: 'web', title: 'Trail maps', app: 'Web' }, on: true }); HEAR.going({ going: [{ id: 't1', out: false, name: 'Holiday.zip', to: 'Pixel', files: 1, part: 0.62, left: 50 }] }); HEAR.shelf({ count: 3, items: [{ id: 'a', name: 'Plan.pdf', ext: 'PDF' }, { id: 'b', name: 'Beach.png', ext: 'PNG' }, { id: 'c', name: 'Notes.txt', ext: 'TXT' }] })");
    await point(); assert.deepStrictEqual(await card(), ['home', 'home,music,live,shelf', 4]); assert.deepStrictEqual(await js("[...$('g-rows').querySelectorAll('b')].map((b) => b.textContent)"), ['Ada North', 'Print shop'], 'the newest first'); assert.ok(await fits('#g-rows .brief, #g-time'), 'all in it'); await shot('next-card-news');
    await wheel('#pill', 100); await until(() => js("gp === 'music'"), 'the song'); await settled(); assert.ok(await js("mode === 'peek' && art.style.opacity === '1'")); await shot('next-card-music'); await tick(280);
    await wheel('#pill', 100); await until(() => js("gp === 'live'"), 'what goes on'); await settled(); assert.deepStrictEqual(await js("[...$('g-live').querySelectorAll('b')].map((b) => b.textContent)"), ['Holiday.zip, 62%', 'Trail maps']); assert.ok(await fits('#g-live .brief')); await shot('next-card-live');
    { await js("window.keptRow = $('g-live').firstChild; HEAR.going({ going: [{ ...going[0], part: 0.8 }] })"); assert.ok(await js("keptRow.isConnected && /80%/.test(keptRow.textContent)"), 'the same line counts on'); } await tick(280);
    await wheel('#pill', 100); await until(() => js("gp === 'shelf'"), 'the shelf'); await settled(); assert.ok(await fits('.gfile')); await shot('next-card-shelf'); await tick(280); await wheel('#pill', 100); await tick(120); assert.strictEqual(await js('gp'), 'shelf', 'the last one'); await tick(200);
    await click('.gfile'); await mode('tray'); assert.strictEqual(await js('tab'), 'shelf', 'a click opens it there');
    // a timer comes first
    await js("send('focus', { a: 'start', minutes: 25 })"); await until(() => js('!!focus && focus.running'), 'a timer'); await js("HEAR.shelf({ count: 3, items: [{ id: 'a', name: 'Plan.pdf', ext: 'PDF' }] })"); await point(); assert.deepStrictEqual(await card(), ['focus', 'home,music,focus,live,shelf', 5]); assert.ok(await fits('#gp-focus svg, #gp-focus .text')); await shot('next-card-timer'); await js("send('focus', { a: 'stop' })"); await until(() => js('!focus'), 'over'); await until(() => js("gp === 'home'"), 'on to what is next');
    // a right click there: read, one after the other; a click opens it
    w.did.length = 0; await right('#g-rows .brief'); await until(() => js('unseen.size === 1'), 'read'); assert.strictEqual(await js("$('g-rows').textContent.includes('Ada')"), false); assert.strictEqual(await js('mode'), 'peek'); assert.ok(!w.did.some((x) => x[0] === 'ndismiss')); await click('#g-rows .brief'); await mode('tray'); assert.deepStrictEqual(await js('[tab, told, unseen.size]'), ['notifs', 'm7', 0], 'opened at it');
    await js("HEAR.going({ going: [] }); HEAR.shelf({ count: 0, items: [] })"); for (const k of ['cardNews', 'cardLive', 'cardShelf']) await opt(k, false); await point(); assert.deepStrictEqual(await card(), ['music', 'music', 0], 'or without them'); for (const k of ['cardNews', 'cardLive', 'cardShelf']) await opt(k, true);
    await point(); await right('#pill'); await until(() => js('!music'), 'the song goes'); assert.ok(!await js('tucked'));
    // the stopwatch, and a time of one's own
    await js("inside = true; open('focus')"); await mode('tray'); await settled(); await shot('next-timer');
    assert.deepStrictEqual(await js("['40', '1h 20m', '90s', '1:30', '2.5', '1 hour', 'soon', ''].map(minutesIn).map((x) => Number.isNaN(x) ? 'no' : x)"), [40, 80, 1.5, 90, 2.5, 60, 'no', 'no']);
    await js("$('f-min').value = 'soon'; ownTime()"); assert.ok(await js("!focus && $('f-min').classList.contains('bad')")); await js("$('f-min').value = '1h 20m'; $('f-go').click()"); await until(() => js('!!focus && focus.whole === 4800000'), 'its own time'); await js("send('focus', { a: 'stop' })"); await until(() => js('!focus'), 'over');
    await js("[...$('f-kind').children][1].click()"); await settled(); assert.strictEqual(await js("$('f-time').textContent"), '0:00'); await shot('next-watch-idle'); await js("$('f-foot').firstChild.click()"); await until(() => js("!!focus && focus.kind === 'watch' && $('f-time').textContent === '0:02'"), 'it counts up'); await shot('next-watch');
    await js("$('f-foot').firstChild.click()"); await until(() => js('focus && !focus.running'), 'paused'); { const t = await js("$('f-time').textContent"); await tick(1200); assert.strictEqual(await js("drawFocus(); $('f-time').textContent"), t, 'and stands'); } await js("$('f-foot').firstChild.click()"); await until(() => js('focus.running'), 'on again'); assert.ok(await js('leftNow() < 6000'), 'from where it was'); await js("$('f-foot').lastChild.click()"); await until(() => js('!focus'), 'and back to nothing'); await js("[...$('f-kind').children][0].click()");
    assert.ok(!await js("L.tabs.includes('home')")); await opt('tabHome', true); await js("inside = false; go('rest')"); await settled(); w.notice({ id: 'm9', app: 'chat', appName: 'Chat', title: 'Ada North', body: 'On the platform', reply: true, at: Date.now(), actions: [] }); await hush(); await js("open('home')"); await mode('tray'); await until(() => js("$('home').children.length >= 4"), 'and as a page'); await settled(); await shot('next-home');
    await opt('tabHome', false); await js("saw(); HEAR.rezume({ offer: null }); inside = false; go('rest')"); await settled(); await right('#pill', 700); await until(() => js("tucked && mode === 'away'"), 'held, all of it goes'); mouse('mouseUp', 5, 290, { button: 'right', clickCount: 1 }); await js('untuck(); go(home())'); await settled();
    w.play({ ...SONG, title: 'Paper Sky', position: 50 }); await until(() => js("!!music && music.title === 'Paper Sky'"), 'a song again');
    // round a real notch the line is in a strip under it
    await js("music.position = 50; music.heard = performance.now(); saw(); clearTimeout(popTimer); pop = null; waiting = []; inside = false; HEAR.look({ look: { ...L, notch: { width: 190, height: 38 }, style: 'notch', k: 1, q: 1, flat: { top: true } } }); go('rest')"); await until(() => js("body.classList.contains('lined')"), 'there too'); await settled(); await shot('next-notch-line');
    assert.ok(await T("const l = $('rest-line').getBoundingClientRect(), p = wrap.getBoundingClientRect(); return l.top >= 38 && l.bottom <= p.bottom && art.getBoundingClientRect().bottom <= 38"), 'below the notch, the cover beside it');
    await js("open('music')"); await mode('tray'); await settled(); await shot('next-notch-lyrics');
    assert.deepStrictEqual(await T("const r = (q) => document.querySelector(q).getBoundingClientRect(), p = wrap.getBoundingClientRect(), b = r('#m-devs'), t = r('#time'), f = r('#face [data-p=\"skin\"]'); return [body.classList.contains('beside'), b.left >= p.left + p.width / 2 + 95, b.right <= t.left, t.right <= f.left]"), [true, true, true, true], 'right of the notch: its button, the time, Notchie');
    await js("inside = false; go('rest')"); await settled();
    await js("HEAR.look({ look: { ...L, notchLine: false } }); go('rest')"); assert.ok(!await js("body.classList.contains('lined')"), 'or not'); await opt('popReply', true); await opt('popReply', false); await opt('popReply', true); await settled();

    // a page of one's own, the order of the pages, their names and parts
    const id = 'p-widgets'; assert.deepStrictEqual(await js("[nameOf(L.tabs.at(-1)), L.layout.pages.length]"), ['Widgets', 1], 'there from the start');
    await w.call('layout', { a: 'put', id, value: { k: 'action', action: 'volume.set', args: { level: 30 }, label: 'Quiet', icon: 'dnd' } });
    const more2 = await w.call('layout', { a: 'add' }); assert.ok(/^p-/.test(more2)); await w.call('layout', { a: 'remove', id: more2 });
    await w.call('layout', { a: 'move', id: 'today', by: -1 }); await w.call('layout', { a: 'name', id: 'shelf', value: 'Files' });
    await tick(80); assert.deepStrictEqual(await js("[nameOf('shelf'), L.tabs.indexOf('today') < L.tabs.indexOf('notifs'), nameOf(L.tabs.at(-1))]"), ['Files', true, 'Widgets']);
    await js(`open('${id}')`); await mode('tray'); await until(() => js("$('board').children.length === 7 && /%|\\d/.test(document.querySelector('.b-memory b').textContent)"), 'its widgets'); await settled(); await until(() => js("/Web/.test($('board').textContent)"), 'the mixer'); await settled(); await shot('next-board');
    await js("document.querySelector('.b-action').click()"); await tick(150);
    await w.call('layout', { a: 'part', id: 'music', part: 'loud', value: false }); await w.call('layout', { a: 'partmove', id: 'music', part: 'keys', by: -1 }); await w.call('layout', { a: 'partmove', id: 'music', part: 'keys', by: -1 });
    await js("show('music')"); await settled(); assert.ok(await T("return document.querySelector('.loud').getBoundingClientRect().height === 0 && document.querySelector('.keys').getBoundingClientRect().top < document.querySelector('.time').getBoundingClientRect().top"), 'as the person has it'); await shot('next-parts');

    // what came stands clear of Notchie on the closed shape, however narrow that is
    await js("window.keptM = music; HEAR.music({ music: null, places: [], on: 'here' }); window.keptL = L; saw(); unseen.set('n9', { id: 'n9', title: 'Ada North', app: 'Chat' }); 0");
    for (const [name, l] of Object.entries({ narrow: "{ narrow: true, clock: 'off' }", wide: "{ narrow: false, clock: 'off' }", clock: "{ narrow: false, clock: 'time' }" })) for (const style of ['notch', 'island']) {
      await js(`inside = false; HEAR.look({ look: { ...keptL, notch: null, style: '${style}', pending: true, ...${l} } }); newsLeft(); go('rest')`); await settled(); await shot(`next-news-${style}-${name}`);
      const g = await js("(() => { const p = wrap.getBoundingClientRect(), f = document.querySelector('#face [data-p=\"skin\"]').getBoundingClientRect(), n = document.querySelector('#rest-news .app-sign').getBoundingClientRect(), t = $('left-time').textContent && $('left-time').getBoundingClientRect(); return [n.left - f.right, f.left - (t ? t.right : p.left), p.right - n.right].map((x) => Math.round(x * 10) / 10); })()");
      assert.ok(g.every((x) => x >= 4), `${style} ${name}: room between them, ${g}`);
    }
    await js("unseen.clear(); HEAR.look({ look: keptL }); newsLeft(); HEAR.music({ music: { ...keptM, ago: 0 } }); 0"); await settled();

    // the same height everywhere, no animation at all, and there only while something is live
    await opt('high', 'lock'); await opt('trayHigh', 300); const high = []; for (const t of ['music', 'today', 'shelf', 'notifs', id]) { await js(`show('${t}')`); await settled(); high.push(Math.round((await js('wrap.getBoundingClientRect().height / L.k')))); } assert.strictEqual(new Set(high).size, 1, `one height: ${high}`); await opt('high', 'page');
    await opt('still', true); assert.deepStrictEqual(await js("[motion()[0], L.calm, L.waves, body.classList.contains('still')]"), [0, true, false, true]); await opt('still', false);
    await js("inside = false; go('rest')"); await opt('show', 'live'); assert.strictEqual(await js('home()'), 'rest'); await opt('motion', 'smooth'); w.play({ ...SONG, title: 'Paper Sky', state: 'paused' }); await until(() => js('!music.playing'), 'paused'); await tick(600); assert.deepStrictEqual(await js("[mode, wrap.classList.contains('gone')]"), ['rest', false], 'it stays a moment'); await until(() => js("wrap.classList.contains('gone')"), 'then it hops off'); await until(() => js("mode === 'away'"), 'gone while nothing goes on'); await opt('motion', 'none'); w.play({ ...SONG, title: 'Paper Sky' }); await until(() => js("mode === 'rest'"), 'and back'); await opt('show', 'always');
    await js("HEAR.music({ music: null, places: [], on: 'here' }); glance = []; inside = true; go('peek')"); await until(() => js("!body.classList.contains('hello')"), 'the greeting goes'); await settled(); assert.ok(await js("wrap.getBoundingClientRect().width / L.k") <= 210, 'no wider than the time'); assert.ok(await js("$('g-time').getBoundingClientRect().top > 0"), 'and nothing of it scrolled away'); await shot('next-card');
    const s2 = await w.call('settings', {}); assert.ok(s2.find((p) => p.id === 'pages').cards[0].rows.some((r) => r.own && r.own.items.length === 7 && r.adding.actions.some((a) => a.value === 'volume.set') && r.adding.actions.length > 30) && s2.find((p) => p.id === 'keys').cards.length === 5);
  }

  // ---- its page, and off ----
  async function end() {
  const v = w.host.surface('notchie', 'page', 'main');
  assert.ok(v.running && !v.error, v.error);
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(w.logs.filter((l) => / on$/.test(l) === false), []);
  w.done();
  await until(() => !BrowserWindow.getAllWindows().length, 'closed');
  }
}
let report = null;
app.whenReady().then(run).then(() => { clearTimeout(watchdog); console.log('window: ok'); app.exit(0); }, async (e) => { console.error(e); if (report) await report().catch(() => {}); app.exit(1); });
