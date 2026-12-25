// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What it costs: its own process, seen on the screen (percent of one processor core, some 40 s). electron test/cost.js
'use strict';

if (!process.versions.electron) { console.log('cost: run with Electron'); return; }
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { setup, APP, SONG, tick } = require('./fake.js');

app.setPath('userData', path.join(require('os').tmpdir(), 'td-notchie-cost'));
app.on('window-all-closed', () => {});
app.on('browser-window-created', (_e, w) => w.setIgnoreMouseEvents(true)); // whoever is at the computer doesn't wake it
app.whenReady().then(async () => {
  let windows = null;
  const { PluginWindows } = require(path.join(APP, 'shared/plugin-windows.js'));
  const before = app.getAppMetrics().reduce((n, p) => n + p.memory.privateBytes, 0);
  const w = setup({ windows: (host) => (windows ||= new PluginWindows({ host, mainWin: () => null, language: () => 'en', accent: () => '', log() {} })) });
  w.host.run('notchie');
  await tick(1500);
  const page = BrowserWindow.getAllWindows()[0].webContents, js = (c) => page.executeJavaScript(c);
  const look = async (name, ms) => {
    app.getAppMetrics();
    const cpu = () => Object.fromEntries(app.getAppMetrics().map((p) => [p.type === 'Tab' ? 'window' : p.type === 'GPU' ? 'gpu' : p.type === 'Browser' ? 'app' : p.type, p.cpu.cumulativeCPUUsage || 0]));
    const a = cpu();
    await tick(ms);
    const b = cpu(), tab = app.getAppMetrics().find((p) => p.type === 'Tab');
    console.log(name.padEnd(22), ['window', 'gpu', 'app'].map((k) => `${k} ${(((b[k] - a[k]) * 1000) / ms * 100).toFixed(2)}%`).join('  '), ` window ${Math.round(tab.memory.privateBytes / 1024)} MB private, ${Math.round(tab.memory.workingSetSize / 1024)} MB in all`);
  };
  await js('power(true); 0'); // as on the charger
  await look('at rest, awake', 8000);
  await js("face._stop(); face.awake = false; face._be('asleep'); 0");
  await tick(1500);
  await look('asleep', 4000);
  w.play(SONG);
  await tick(6500);
  await js("inside = false; go('rest')");
  await js('const chance = Math.random; Math.random = () => 0.5 + chance() / 3; 0'); // no dance of its own in between
  await look('music, at rest', 6000);
  await js('face.dance(60000); 0'); await tick(1200);
  await look('dancing, at rest', 6000);
  await js('power(false); 0'); await tick(1200);
  await look('the same, on battery', 5000);
  await js("open('music')"); await tick(900);
  await look('open, on battery', 4000);
  await js('power(true); 0'); await tick(900);
  await look('music tab open', 4000);
  await js("show('today'); 0"); await tick(900);
  await look('another tab open', 5000);
  await js("show('notchie'); 0"); await tick(900);
  await look('its own tab, dancing', 5000);
  console.log(`before it, everything: ${Math.round(before / 1024)} MB; with it: ${Math.round(app.getAppMetrics().reduce((n, p) => n + p.memory.privateBytes, 0) / 1024)} MB`);
  w.done();
  app.exit(0);
});
