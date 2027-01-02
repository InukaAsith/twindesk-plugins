// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What is behind Notchie: Windows' own Mica and Acrylic, which TwinDesk puts behind its window and sizes as its shape (win.material),
// and the taskbar it belongs to (win.taskbar). For Liquid glass, one small look at the screen where it is, when asked.
'use strict';

const real = (ctx) => ctx.window.materials().length > 0; // Windows 11 22H2

class Back {
  constructor(ctx) { this.ctx = ctx; this.kind = ''; this.w = null; this.at = null; this.bar = ''; }
  own(w) { this.w = w; this.at = null; this.held = false; if (this.bar) this._belong(); if (this.kind) this._say(); }
  // bar: the display whose taskbar it is on, '' for none. It is always over that, also while Start is open.
  onBar(bar) { if (bar !== this.bar) { this.bar = bar; this._belong(); } }
  _belong() { if (this.w && !!this.bar !== !!this.held) { this.held = !!this.bar; this.w.taskbar(this.held); } }
  _say() { if (this.w) this.w.material(this.kind, this.at && { x: this.at.x, y: this.at.y, width: this.at.w, height: this.at.h }); }
  use(kind) { if (!real(this.ctx)) kind = ''; if (kind !== this.kind) { this.kind = kind; this._say(); } } // 'acrylic', 'mica' or ''
  // Where the shape is in Notchie's window, {x, y, w, h}, or null: nothing to be behind.
  put(r) { this.at = r; if (this.kind) this._say(); }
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

module.exports = { Back, cards, real, may, look };
