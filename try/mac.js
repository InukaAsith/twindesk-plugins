// Only on this branch: Notchie on a real Mac. Its window may never be sized or moved, opens once under the pointer, and lets clicks through beside it.
const { app, BrowserWindow, screen } = require('electron');
const path = require('path'), fs = require('fs'), { execFile, spawn } = require('child_process');
const NAME = process.env.WHICH, P = path.join(__dirname, NAME === 'old' ? 'old' : '../plugins/notchie'), { setup, APP, SONG, tick } = require(path.join(P, 'test/fake.js'));
app.on('window-all-closed', () => {});
const bad = []; const ok = (v, what) => { console.log(v ? 'ok  ' : 'BAD ', what); if (!v) bad.push(what); };
const mouse = (...a) => new Promise((r) => execFile(path.join(__dirname, 'mouse'), a.map(String), (e, o, er) => { if (e) console.log('mouse', er); r(); }));
app.whenReady().then(async () => {
  const under = new BrowserWindow({ ...screen.getPrimaryDisplay().bounds, title: 'under', frame: false, hasShadow: false, enableLargerThanScreen: true, roundedCorners: false }); under.setAlwaysOnTop(true, 'pop-up-menu'); under.setBounds(screen.getPrimaryDisplay().bounds);
  await under.loadURL('data:text/html,<body style="background:%23369">'); await under.webContents.executeJavaScript("window.c=[];addEventListener('mousedown',e=>c.push([e.screenX,e.screenY]));0");
  let windows = null; const { PluginWindows } = require(path.join(APP, 'shared/plugin-windows.js'));
  const w = setup({ system: 'mac', settings: { style: 'island', theme: 'white', open: 'click', peek: 'hover' }, windows: (h) => (windows ||= new PluginWindows({ host: h, mainWin: () => null, language: () => 'en', accent: () => '', log() {} })) });
  const seen = []; let ignored = null;
  const im = BrowserWindow.prototype.setIgnoreMouseEvents; BrowserWindow.prototype.setIgnoreMouseEvents = function (v, o) { if (this !== under) ignored = v; return im.call(this, v, o); };
  w.host.run('notchie'); await tick(4000);
  const win = BrowserWindow.getAllWindows().find((x) => x !== under), js = (c) => win.webContents.executeJavaScript(c);
  win.webContents.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
  const b0 = JSON.stringify(win.getBounds()); for (const e of ['resize', 'move']) win.on(e, () => seen.push(e));
  await js("window.modes=[]; new MutationObserver(()=>modes.push(document.body.dataset.mode)).observe(document.body,{attributes:true,attributeFilter:['data-mode']});0");
  const d = screen.getPrimaryDisplay().bounds, cx = d.x + d.width / 2, b = win.getBounds(); console.log('display', d, 'window', b0, 'mode', await js('mode'), w.logs.slice(-2));
  const modes = async () => { const m = await js('modes.splice(0)'); return m.filter((x, i) => x !== m[i - 1]); };
  await mouse('move', 300, 500); await tick(400); await modes();
  ok(ignored === true, 'at rest, pointer elsewhere: clicks go through');
  w.play(SONG); await tick(1500); await js("go('rest');0"); await tick(800); await modes();
  console.log('cursor', screen.getCursorScreenPoint());
  const film = (name, s) => { const R = [cx - 320, d.y, 640, 460].map(Math.round), c = spawn('screencapture', ['-x', '-v', `-V${s}`, `-R${R.join()}`, `out/${NAME}-${name}.mov`], { stdio: 'inherit' }); return new Promise((r) => { c.on('exit', r); setTimeout(r, s * 1000 + 6000); }); };
  let f = film('hover', 5); await tick(1800);
  await mouse('glide', 300, 500, cx, b.y + 20); await tick(1600); console.log('cursor', screen.getCursorScreenPoint());
  const m1 = await modes(); console.log('sized or moved so far', seen.length); await f; f = film('menu', 7); await tick(1800); console.log('hover', m1, 'mode', await js('mode')); ok(m1.join() === 'peek', 'hover opens it once');
  ok(ignored === false, 'on it: it takes the pointer');
  await mouse('click', cx, b.y + 30); await tick(1500); console.log('click', await modes(), await js('mode')); ok(await js('mode') === 'tray', 'a click opens the menu');
  await mouse('glide', cx, b.y + 60, cx, b.y + 640); await tick(1600); const m2 = await modes(); console.log('left', m2); ok(m2.join() === 'rest', 'left, it closes once'); ok(ignored === true, 'and lets clicks through again');
  await f; console.log('sized or moved in all', seen.length);
  const px = b.x + 30, py = b.y + 250; await under.webContents.executeJavaScript('c.length=0'); await mouse('click', px, py); await tick(500); const c = await under.webContents.executeJavaScript('c'); console.log('beside', [px, py], c, under.getBounds()); ok(c.length === 1, 'a click in its empty room reaches the window under it');
  ok(!seen.length && JSON.stringify(win.getBounds()) === b0, `never sized or moved (${seen.length})`);
  if (NAME === 'new') { // how it looks there
    const grid = (extra) => 'data:text/html,' + encodeURIComponent(`<body style="margin:0;${extra}">`);
    const { systemPreferences: sp } = require('electron'), { execFileSync } = require('child_process'); let may = 'denied';
    try { sp.getMediaAccessStatus = () => may; } catch (e) { console.log(e.message); } console.log('may', sp.getMediaAccessStatus('screen'));
    const pic = (n) => { execFileSync('screencapture', ['-x', `-R${[cx - 300, d.y, 600, 330].join()}`, 'out/l.png']); execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', '600', 'out/l.png', '--out', 'out/l.jpg']); console.log(`PIC jxa-${n} ${fs.readFileSync('out/l.jpg').toString('base64')}`); };
    const v = () => BrowserWindow.getAllWindows().find((x) => x !== under), q = (c) => v().webContents.executeJavaScript(c);
    const silk = fs.readFileSync(path.join(__dirname, 'silk.jpg')).toString('base64'); fs.writeFileSync('out/silk.html', `<body style="margin:0;height:100vh;background:url(data:image/jpeg;base64,${silk}) top/900px">`); await under.loadFile(path.join(__dirname, '../out/silk.html'));
    for (const [theme, glass, m] of [['glass', 0, 'denied'], ['glass', 1, 'denied'], ['glass', 100, 'denied'], ['glass', 60, 'denied'], ['dynamic', 60, 'denied']]) {
      may = m; await w.host.setSettings('notchie', { theme, style: glass === 60 ? 'notch' : 'island' }); await w.call('set', { key: 'tone', value: glass === 0 ? 'light' : 'dark' }); await w.call('set', { key: 'glass', value: glass }); await w.call('set', { key: 'shut', value: glass === 100 ? 'glass' : 'black' }); await mouse('move', 300, 700); await tick(1800); const n = `${theme}-${glass}-${m}`;
      console.log('look', n, await q('[mode, document.body.className, lastOwn].join()')); if (glass !== 100) pic(`${n}-rest`);
      await mouse('glide', 300, 700, cx, b.y + 20); await tick(900); if (glass === 40) pic(`${n}-peek`); const f2 = null; if (f2) await tick(1200);
      await mouse('click', cx, b.y + 30); if (glass === 1) for (let i = 0; i < 5; i++) { const o = `out/m${i}.png`; spawn('screencapture', ['-x', `-R${[cx - 300, d.y, 600, 330].join()}`, o]); await tick(45); } await tick(1300); if (glass === 1) for (let i = 0; i < 5; i++) { execFileSync('sips', ['-s', 'format', 'jpeg', `out/m${i}.png`, '--out', `out/m${i}.jpg`]); console.log(`PIC jxa-move${i} ${fs.readFileSync(`out/m${i}.jpg`).toString('base64')}`); } pic(`${n}-open`); if (f2) await f2; await mouse('glide', cx, b.y + 60, 300, 700); await tick(900);
    }
    await w.host.setSettings('notchie', { theme: 'black' }); await tick(700); pic('black'); console.log('left over', execFileSync('sh', ['-c', 'pgrep -fl "osascript -l JavaScript" | cut -c1-60 || true']).toString().trim() || 'none');
  }
  console.log(bad.length ? `FAILED: ${bad.join('; ')}` : 'ALL OK'); w.done(); app.exit(bad.length ? 1 : 0);
});
setTimeout(() => { console.log('timed out'); app.exit(1); }, 85000);
