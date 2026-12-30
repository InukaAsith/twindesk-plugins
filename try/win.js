// Only on this branch: how the glass looks on real Windows.
const { app, BrowserWindow, screen, desktopCapturer } = require('electron'), path = require('path'), fs = require('fs');
const P = path.join(__dirname, '../plugins/notchie'), { setup, APP, tick } = require(P + '/test/fake.js'); app.on('window-all-closed', () => {});
if (process.env.OLD) app.getGPUInfo = async () => ({ gpuDevice: [{ vendorId: 0x8086, driverVersion: '27.20.100.9664' }] });
app.whenReady().then(async () => {
  const d = screen.getPrimaryDisplay(); console.log('display', JSON.stringify(d.bounds), d.scaleFactor, JSON.stringify((await app.getGPUInfo('basic')).gpuDevice)); console.log(JSON.stringify(app.getGPUFeatureStatus()));
  const under = new BrowserWindow({ ...d.bounds, frame: false }); const silk = fs.readFileSync(path.join(__dirname, 'silk.jpg')).toString('base64'); fs.writeFileSync(path.join(__dirname, 'silk.html'), `<body style="margin:0;height:100vh;background:url(data:image/jpeg;base64,${silk}) top/900px">`); under.setAlwaysOnTop(true, 'pop-up-menu'); if (process.env.OLD) require('child_process').execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type 'using System.Runtime.InteropServices; public class W { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'; [W]::SystemParametersInfo(20, 0, '${path.join(__dirname, 'silk.jpg')}', 3)`]); await under.loadFile(path.join(__dirname, 'silk.html'));
  let ws = null; const { PluginWindows } = require(path.join(APP, 'shared/plugin-windows.js'));
  const w = setup({ system: 'win', settings: { style: 'notch', theme: 'glass', open: 'click', peek: 'hover' }, windows: (h) => (ws ||= new PluginWindows({ host: h, mainWin: () => null, language: () => 'en', accent: () => '', log() {} })) });
  w.host.run('notchie'); await tick(4000);
  const v = () => BrowserWindow.getAllWindows().find((x) => x !== under), js = (c) => v().webContents.executeJavaScript(c);
  const pic = async (n) => { const own = await v().webContents.capturePage(); console.log(`PIC jxa-own-${n} ${own.toJPEG(75).toString('base64')}`); const t = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: d.size }), i = t[0].thumbnail; if (i.isEmpty()) return console.log('no picture of the screen'); const s = i.getSize(); console.log(`PIC jxa-${n} ${i.crop({ x: (s.width - 560) >> 1, y: 0, width: 560, height: 300 }).toJPEG(75).toString('base64')}`); };
  for (const [theme, glass] of [['glass', 0], ['glass', 100], ['dynamic', 0]]) {
    await w.host.setSettings('notchie', { theme }); await w.call('set', { key: 'glass', value: glass }); await tick(1500);
    await js('open();0'); await tick(1300); console.log('look', theme, glass, await js("[mode, document.body.className, lens.has, !!lens.g, !!lens.x, L.plain, JSON.stringify(shotAt), innerWidth, devicePixelRatio].join()"), JSON.stringify(w.logs.slice(-3))); await pic(`${theme}-${glass}-open`); await js("go('rest');0"); await tick(900);
  }
  await pic('rest'); w.done(); app.exit(0);
}).catch((e) => { console.log(e.stack); app.exit(1); });
setTimeout(() => { console.log('timed out'); app.exit(1); }, 60000);
