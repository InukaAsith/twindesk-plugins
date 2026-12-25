// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// To look at and click: Notchie on this screen with a made-up song and devices. electron test/try.js (it closes after 10 minutes)
'use strict';

if (!process.versions.electron) { console.log('try: run with Electron'); return; }
const { app } = require('electron');
const path = require('path');
const { setup, APP, SONG, tick } = require('./fake.js');

app.setPath('userData', path.join(require('os').tmpdir(), 'td-notchie-try'));
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let windows = null;
  const { PluginWindows } = require(path.join(APP, 'shared/plugin-windows.js'));
  const w = setup({ windows: (host) => (windows ||= new PluginWindows({ host, mainWin: () => null, language: () => 'en', accent: () => '', log() {} })) });
  w.host.run('notchie');
  await tick(1500);
  w.play(SONG);
  await tick(600000);
  w.done();
  app.exit(0);
});
