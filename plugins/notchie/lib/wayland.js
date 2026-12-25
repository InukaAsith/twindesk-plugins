// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Wayland lets no app say where its window goes, so the desktop is asked to put it there: Sway, Hyprland and KDE Plasma can.
// GNOME offers nothing for it. One short process at each move, none in between.
//   const w = new Wayland({ log }); w.kind → '' (not Wayland) | 'sway' | 'hyprland' | 'kde' | 'other'; w.said → for the settings
//   w.put({x, y, width, height}) → soon, the last one asked for; w.stop()
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TITLE = 'Notchie';
const run = (file, args) => new Promise((ok, no) => { execFile(file, args, { timeout: 4000, maxBuffer: 4 << 20 }, (e, out) => (e ? no(e) : ok(String(out)))); });

function kindOf(platform, env, x11) {
  if (platform !== 'linux' || x11 || !(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland')) return '';
  if (env.SWAYSOCK) return 'sway';
  if (env.HYPRLAND_INSTANCE_SIGNATURE) return 'hyprland';
  return /KDE/i.test(env.XDG_CURRENT_DESKTOP || '') ? 'kde' : 'other';
}
const swayArgs = (pid, r) => [`[pid=${pid} title="^${TITLE}$"] floating enable, border none, sticky enable, resize set ${r.width} px ${r.height} px, move absolute position ${r.x} px ${r.y} px`];
const hyprArgs = (address, r, first) => ['--batch', [...(first ? [`dispatch setfloating address:${address}`, `dispatch pin address:${address}`] : []), `dispatch resizewindowpixel exact ${r.width} ${r.height},address:${address}`, `dispatch movewindowpixel exact ${r.x} ${r.y},address:${address}`].join(' ; ')];
// Plasma 5 and 6
const kwinScript = (pid, r) => `var l = workspace.windowList ? workspace.windowList() : workspace.clientList();
for (var i = 0; i < l.length; i++) { var w = l[i];
  if (w.pid !== ${pid} || w.caption !== '${TITLE}') continue;
  w.noBorder = true; w.keepAbove = true; w.skipTaskbar = true; w.skipPager = true; w.skipSwitcher = true; w.onAllDesktops = true;
  w.frameGeometry = { x: ${r.x}, y: ${r.y}, width: ${r.width}, height: ${r.height} };
}
`;

class Wayland {
  constructor({ log = () => {}, platform = process.platform, env = process.env, x11 = false, pid = process.pid } = {}) {
    Object.assign(this, { log, pid, kind: kindOf(platform, env, x11), busy: false, next: null, pinned: '', timers: [], failed: '' });
  }

  get moves() { return this.kind && this.kind !== 'other'; }
  get said() {
    if (this.kind === 'other') return 'This Wayland desktop does not let apps position their windows. Use an X11 session, or start TwinDesk with --ozone-platform=x11.';
    return this.failed ? `The desktop did not position the window: ${this.failed}` : '';
  }

  put(r) {
    if (!this.moves) return;
    this.next = Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.round(r[k])]));
    if (!this.busy) this._go();
  }

  // A window that has only just shown isn't known to the desktop at once.
  settle(r) { this.stop(); this.put(r); this.timers = [150, 600, 2000].map((ms) => setTimeout(() => this.put(r), ms)); }
  stop() { for (const t of this.timers) clearTimeout(t); this.timers = []; this.next = null; }

  async _go() {
    this.busy = true;
    try { while (this.next) { const r = this.next; this.next = null; await this[`_${this.kind}`](r); this.failed = ''; } } catch (e) {
      const why = e.code === 'ENOENT' ? `${e.path} is missing` : String(e.message).split('\n')[0];
      if (why !== this.failed) this.log(`wayland: ${why}`);
      this.failed = why;
    }
    this.busy = false;
  }

  async _sway(r) { await run('swaymsg', swayArgs(this.pid, r)).catch((e) => { if (e.code !== 2) throw e; }); } // 2: no such window yet

  async _hyprland(r) {
    const w = JSON.parse(await run('hyprctl', ['clients', '-j'])).find((x) => x.pid === this.pid && x.title === TITLE);
    if (!w) return;
    await run('hyprctl', hyprArgs(w.address, r, this.pinned !== w.address));
    this.pinned = w.address;
  }

  async _kde(r) {
    const dir = fs.mkdtempSync(path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'notchie-')), file = path.join(dir, 'place.js'), name = path.basename(dir);
    const call = (at, method, ...args) => run('gdbus', ['call', '--session', '--dest', 'org.kde.KWin', '--object-path', at, '--method', method, ...args]);
    try {
      fs.writeFileSync(file, kwinScript(this.pid, r));
      const id = /-?\d+/.exec((await call('/Scripting', 'org.kde.kwin.Scripting.loadScript', file, name)).replace('int32', ''));
      if (!id || Number(id[0]) < 0) throw new Error('KWin did not take the script');
      try { await call(`/Scripting/Script${id[0]}`, 'org.kde.kwin.Script.run'); } catch (_) { await call(`/${id[0]}`, 'org.kde.kwin.Script.run'); } // Plasma 5
      await new Promise((ok) => { setTimeout(ok, 60); });
    } finally {
      call('/Scripting', 'org.kde.kwin.Scripting.unloadScript', name).catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

module.exports = { Wayland, kindOf, swayArgs, hyprArgs, kwinScript };
