// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What is behind Notchie. Windows 11 draws its Mica and Acrylic only on a whole window: so an empty one stands behind Notchie's,
// just as big as its shape, and the system does the rest. For Liquid glass, one small look at the screen where it is, when asked.
'use strict';

const os = require('os');

const FAR = -20000; // not hidden: Windows would play its opening each time it came back
const real = () => process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621; // Windows 11 22H2

class Back {
  constructor(log = () => {}) { this.log = log; this.kind = ''; this.root = this.pane = this.w = null; this.at = null; }

  // w: Notchie's own window. It belongs to one that never shows, or Windows may give it a button on the taskbar.
  own(w) {
    this.drop();
    this.w = w;
    if (process.platform !== 'win32') return;
    try { this.root = this._make({ width: 1, height: 1 }); w.setParentWindow(this.root); } catch (e) { this.log(`owner: ${e.message}`); }
    if (this.kind) { const k = this.kind; this.kind = ''; this.use(k); }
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
  // On top again, what is behind it comes along.
  up() { if (this.w && !this.w.isDestroyed() && !(this.pane && this.at)) this.w.moveTop(); }
  drop() { clearInterval(this.fading); for (const x of [this.pane, this.root]) if (x && !x.isDestroyed()) x.destroy(); this.pane = this.root = this.w = null; }
}

// May the screen be looked at without asking the person anything?
const may = (wayland) => (process.platform === 'darwin' ? require('electron').systemPreferences.getMediaAccessStatus('screen') === 'granted' : process.platform !== 'linux' || !wayland);
// What the screen shows at r ({x, y, width, height} on display d), at half its size: a data: URL. Kept nowhere.
async function look(d, r) {
  const { desktopCapturer } = require('electron');
  const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.width / 2), height: Math.round(d.height / 2) } });
  const s = all.find((x) => String(x.display_id) === String(d.id)) || all[0], i = s && s.thumbnail;
  if (!i || i.isEmpty()) return null;
  const at = i.getSize(), k = at.width / d.width, x = Math.max(0, Math.round(r.x * k)), y = Math.max(0, Math.round(r.y * k));
  const c = { x, y, width: Math.min(at.width, Math.round((r.x + r.width) * k)) - x, height: Math.min(at.height, Math.round((r.y + r.height) * k)) - y };
  if (c.width < 2 || c.height < 2) return null;
  return { url: `data:image/jpeg;base64,${i.crop(c).toJPEG(82).toString('base64')}`, x: c.x / k - r.x, y: c.y / k - r.y, width: c.width / k, height: c.height / k };
}

module.exports = { Back, real, may, look };
