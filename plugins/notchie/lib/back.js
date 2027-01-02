// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What is behind Notchie. Windows 11 draws its Mica and Acrylic only on a whole window: so an empty one stands behind Notchie's,
// just as big as its shape, and the system does the rest. For Liquid glass, one small look at the screen where it is, when asked.
'use strict';

const os = require('os');
const { execFile } = require('child_process');

const AGAIN_MS = [3000, 10000, 30000, 60000]; // a taskbar that is only just starting may not take it yet
const FAR = -20000; // not hidden: Windows would play its opening each time it came back
// TwinDesk 4 does all of it itself (win.material, win.taskbar); there is no BaseWindow there (a test has no Electron at all).
const four = (ctx) => typeof ((ctx && ctx.window) || {}).materials === 'function';
const windows = () => { try { return typeof require('electron').BaseWindow === 'function'; } catch (_) { return true; } };
const real = (ctx) => (four(ctx) ? ctx.window.materials().length > 0 : process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621 && windows()); // Windows 11 22H2

// While Start is open Windows lifts the taskbar over every app's window, those that are always on top too; only a window that belongs
// to the taskbar goes up with it. No part of Electron can say that of another program's window, so Windows is asked once, by a
// PowerShell that ends right after. root, w: window handles; the taskbar is the one on w's display. on false: it belongs to none again.
// It answers 'ok' and the number of the message Windows sends every window when there is a new taskbar (Explorer started again).
const BELONG = (root, w, on) => `$ErrorActionPreference='Stop'
Add-Type -Namespace TD -Name W -MemberDefinition '
[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p,IntPtr a,string c,string t);
[DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h,uint f);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h,uint c);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern uint RegisterWindowMessage(string s);
[DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtr(IntPtr h,int i,IntPtr v);'
$z=[IntPtr]::Zero; $root=[IntPtr]${root}; $w=[IntPtr]${w}; $bar=$z
if(${on ? '$true' : '$false'}){ for($i=0;$i -lt 60 -and $bar -eq $z;$i++){ if($i){Start-Sleep -Milliseconds 500}
$bar=[TD.W]::FindWindowEx($z,$z,'Shell_TrayWnd',[NullString]::Value); $m=[TD.W]::MonitorFromWindow($w,2); $x=$z
while(($x=[TD.W]::FindWindowEx($z,$x,'Shell_SecondaryTrayWnd',[NullString]::Value)) -ne $z){ if([TD.W]::MonitorFromWindow($x,2) -eq $m){$bar=$x} } } }
if([TD.W]::IsWindow($root)){ [void][TD.W]::SetWindowLongPtr($root,-8,$bar) }
if([TD.W]::GetWindow($root,4) -eq $bar){"ok $([TD.W]::RegisterWindowMessage('TaskbarCreated'))"}else{'no'}`;
const handle = (w) => { const b = w.getNativeWindowHandle(); return b.length === 8 ? b.readBigInt64LE() : b.readInt32LE(); };

class Back {
  constructor(log = () => {}) { this.log = log; this.kind = ''; this.root = this.pane = this.w = null; this.at = null; this.bar = this.barNow = ''; this.tries = 0; this.later = null; this.belongs = Promise.resolve(''); }

  // w: Notchie's own window. It belongs to one that never shows, or Windows may give it a button on the taskbar.
  own(w) {
    this.drop();
    this.w = w;
    if (process.platform !== 'win32') return;
    try { this.root = this._make({ width: 1, height: 1 }); w.setParentWindow(this.root); } catch (e) { this.log(`owner: ${e.message}`); }
    if (this.kind) { const k = this.kind; this.kind = ''; this.use(k); }
    this._belong();
  }
  // bar: the display whose taskbar it is on, '' for none.
  onBar(bar) { if (bar !== this.bar) { this.bar = bar; this._afresh(); } }
  _afresh() { clearTimeout(this.later); this.tries = 0; this._belong(); }
  _belong() {
    const { root, w, bar } = this;
    if (process.platform !== 'win32' || !root || root.isDestroyed() || !w || w.isDestroyed() || bar === this.barNow) return;
    this.barNow = bar;
    this.belongs = this.belongs.then(() => new Promise((done) => {
      if (this.root !== root || root.isDestroyed() || w.isDestroyed()) { done(''); return; }
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', BELONG(handle(root), handle(w), !!bar)], { timeout: 45000, windowsHide: true }, (e, out) => {
        const [said, msg] = e ? [''] : String(out).trim().split(' ');
        if (said !== 'ok' && this.root === root && !root.isDestroyed()) this.log(`taskbar: ${e ? e.message.split('\n').pop() : said || 'nothing said'}`);
        if (this.w === w) {
          if (Number(msg) && !root.isWindowMessageHooked(Number(msg))) root.hookWindowMessage(Number(msg), () => { this.barNow = ''; this.held = false; this._afresh(); });
          this.held = said === 'ok' && !!bar;
          if (said !== 'ok' && bar && bar === this.bar && this.tries < AGAIN_MS.length) { clearTimeout(this.later); this.later = setTimeout(() => { this.barNow = ''; this._belong(); }, AGAIN_MS[this.tries++]); }
          this.up();
        }
        done(said);
      });
    }));
  }
  _make(o) { const { BaseWindow } = require('electron'); return new BaseWindow({ show: false, frame: false, skipTaskbar: true, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, ...o }); }

  // kind: 'acrylic', 'mica' or ''
  use(kind) {
    if (!real()) kind = '';
    if (kind === this.kind) return;
    this.kind = kind;
    if (!this.w || this.w.isDestroyed() || !this.root) return;
    try {
      if (!kind) { this.w.setParentWindow(this.root); if (this.pane) this.pane.destroy(); this.pane = null; return; }
      if (this.pane) { this.pane.setBackgroundMaterial(kind); return; }
      this.pane = this._make({ x: FAR, y: 0, width: 40, height: 40, hasShadow: false, backgroundColor: '#00000000', backgroundMaterial: kind });
      this.pane.setParentWindow(this.root);
      this.pane.setAlwaysOnTop(true, 'screen-saver');
      this.pane.setIgnoreMouseEvents(true);
      this.pane.showInactive();
      this.w.setParentWindow(this.pane); // so it is always right in front of it
      this.w.moveTop();
      this.again();
    } catch (e) { this.log(`material: ${e.message}`); }
  }
  // Where the shape is in Notchie's window, {x, y, w, h}, or null: nothing to be behind.
  // Raised while it shows, Windows gives it back the border it keeps round such a window, 7 px of bare material: so it is raised
  // before it comes, and not again until it has gone.
  put(r) {
    const came = r && !this.at;
    this.at = r;
    const p = this.pane;
    if (!p || p.isDestroyed() || !this.w || this.w.isDestroyed()) return;
    if (!r || !this.w.isVisible()) { clearInterval(this.fading); p.setBounds({ x: FAR, y: 0, width: 40, height: 40 }); return; }
    if (came) { this.w.moveTop(); this._fade(p); }
    const [x, y] = this.w.getPosition(), l = Math.round(r.x), t = Math.round(r.y);
    p.setBounds({ x: x + l, y: y + t, width: Math.max(1, Math.round(r.x + r.w) - l), height: Math.max(1, Math.round(r.y + r.h) - t) });
  }
  // It comes softly, its shadow too.
  _fade(p) {
    clearInterval(this.fading);
    let n = 0;
    p.setOpacity(0);
    this.fading = setInterval(() => { if (p.isDestroyed() || ++n >= 10) clearInterval(this.fading); if (!p.isDestroyed()) p.setOpacity(Math.min(1, n / 10)); }, 24);
  }
  // The same place again, after something else moved or raised it: only another size makes Windows look at its border again.
  again() {
    const r = this.at;
    if (!r || !this.pane || this.pane.isDestroyed()) return;
    this.put({ ...r, h: r.h - 1 }); this.put(r);
  }
  // On top again, what is behind it comes along. Not once it belongs to the taskbar: it is always over that, and would take it along.
  up() { if (!this.held && this.w && !this.w.isDestroyed() && !(this.pane && this.at)) this.w.moveTop(); }
  drop() { clearInterval(this.fading); clearTimeout(this.later); this.tries = 0; for (const x of [this.pane, this.root]) if (x && !x.isDestroyed()) x.destroy(); this.pane = this.root = this.w = null; this.barNow = ''; this.held = false; }
}

// The same in TwinDesk 4, where the window is TwinDesk's (ctx.window.open) and what stands behind it too.
class Back4 {
  constructor(ctx) { this.ctx = ctx; this.kind = ''; this.w = null; this.at = null; this.bar = ''; }
  own(w) { this.w = w; this.at = null; this.held = false; if (this.bar) this._belong(); if (this.kind) this._say(); }
  onBar(bar) { if (bar !== this.bar) { this.bar = bar; this._belong(); } }
  _belong() { if (this.w && !!this.bar !== !!this.held) { this.held = !!this.bar; this.w.taskbar(this.held); } }
  _say() { if (this.w) this.w.material(this.kind, this.at && { x: this.at.x, y: this.at.y, width: this.at.w, height: this.at.h }); }
  use(kind) { if (!real(this.ctx)) kind = ''; if (kind !== this.kind) { this.kind = kind; this._say(); } }
  put(r) { this.at = r; if (this.kind) this._say(); }
  again() { /* it goes along with the window */ }
  up() { /* and it belongs to the taskbar */ }
  drop() { this.w = null; this.at = null; this.held = false; }
}

// reg.exe's list of the graphics cards → [{vendorId, driverVersion}]
function cards(text) {
  const all = new Map();
  let key = '';
  for (const l of text.split(/\r?\n/)) {
    if (/^HKEY/i.test(l)) { key = l.trim(); continue; }
    const m = /^\s+(MatchingDeviceId|DriverVersion)\s+REG_SZ\s+(.+?)\s*$/i.exec(l);
    if (!m || !/\\\d{4}$/.test(key)) continue;
    const c = all.get(key) || {};
    if (/^d/i.test(m[1])) c.driverVersion = m[2]; else c.vendorId = parseInt((/ven_([0-9a-f]{4})/i.exec(m[2]) || [])[1], 16);
    all.set(key, c);
  }
  return [...all.values()].filter((c) => c.vendorId);
}

// May the screen be looked at without asking the person anything?
const may = (wayland) => (process.platform === 'darwin' ? require('electron').systemPreferences.getMediaAccessStatus('screen') === 'granted' : process.platform !== 'linux' || !wayland);
// What the screen shows at r ({x, y, width, height} on display d), in its points: a data: URL. Kept nowhere.
async function look(d, r) {
  const { desktopCapturer } = require('electron');
  const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: d.width, height: d.height } });
  const s = all.find((x) => String(x.display_id) === String(d.id)) || all[0], i = s && s.thumbnail;
  if (!i || i.isEmpty()) return null;
  const at = i.getSize(), k = at.width / d.width, x = Math.max(0, Math.round(r.x * k)), y = Math.max(0, Math.round(r.y * k));
  const c = { x, y, width: Math.min(at.width, Math.round((r.x + r.width) * k)) - x, height: Math.min(at.height, Math.round((r.y + r.height) * k)) - y };
  if (c.width < 2 || c.height < 2) return null;
  return { url: `data:image/jpeg;base64,${i.crop(c).toJPEG(82).toString('base64')}`, x: c.x / k - r.x, y: c.y / k - r.y, width: c.width / k, height: c.height / k };
}

module.exports = { Back, Back4, cards, four, real, may, look };
