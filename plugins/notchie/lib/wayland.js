// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Wayland lets no app say where its window goes, so the desktop is asked to put it there: Sway, Hyprland and KDE Plasma can.
// GNOME offers nothing for it. One short process at each move, none in between.
//   const w = new Wayland({ log }); w.kind → '' (not Wayland) | 'sway' | 'hyprland' | 'kde' | 'other'; w.said → for the settings
//   w.put({x, y, width, height, place, dpr, display}) → soon, the last one asked for; w.stop()
//   place, dpr, display: the edge it is at, what its page is drawn at and the display, for a system with larger text (geo.js, grown).
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { grown, sized } = require('./geo.js');

const TITLE = 'Notchie';
const SWAY_LEAST = [75, 50]; // Sway makes no floating window smaller, and would leave Notchie beside its middle
const run = (file, args) => new Promise((ok, no) => { execFile(file, args, { timeout: 4000, maxBuffer: 4 << 20 }, (e, out) => (e ? no(e) : ok(String(out)))); });

function kindOf(platform, env, x11) {
  if (platform !== 'linux' || x11 || !(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland')) return '';
  if (env.SWAYSOCK) return 'sway';
  if (env.HYPRLAND_INSTANCE_SIGNATURE) return 'hyprland';
  return /KDE/i.test(env.XDG_CURRENT_DESKTOP || '') ? 'kde' : 'other';
}
const swayArgs = (pid, r) => [`[pid=${pid} title="^${TITLE}$"] floating enable, border none, sticky enable, resize set ${r.width} px ${r.height} px, move absolute position ${r.x} px ${r.y} px`];
// Hyprland since 0.55, its settings in Lua: one piece of Lua. No border, blur, shadow or title bar (hyprbars) round it.
const PROPS = [['border_size', 'bordersize', 0], ['no_blur', 'noblur', 1], ['no_shadow', 'noshadow', 1], ['no_dim', 'nodim', 1], ['no_anim', 'noanim', 1], ['rounding', 'rounding', 0], ['decorate', 'decorate', 0], ['hyprbars:no_bar', 'plugin:hyprbars:nobar', 1]];
const hyprLua = (address, r, first) => {
  const w = `window = "address:${address}"`, go = (x) => `hl.dispatch(hl.dsp.window.${x})`, maybe = (x) => `pcall(function() ${go(x)} end)`; // what this version doesn't know is left out
  return [...(first ? [maybe(`float({ ${w}, action = "on" })`), maybe(`pin({ ${w}, action = "on" })`), ...PROPS.map(([k, , v]) => maybe(`set_prop({ ${w}, prop = "${k}", value = "${v}" })`))] : []), go(`resize({ ${w}, x = ${r.width}, y = ${r.height} })`), go(`move({ ${w}, x = ${r.x}, y = ${r.y} })`)].join(' ');
};
// …and with its settings in the older form.
const hyprArgs = (address, r, first) => ['--batch', [...(first ? [`dispatch setfloating address:${address}`, `dispatch pin address:${address}`] : []), `dispatch resizewindowpixel exact ${r.width} ${r.height},address:${address}`, `dispatch movewindowpixel exact ${r.x} ${r.y},address:${address}`].join(' ; ')];
const hyprProps = (address) => ['--batch', PROPS.flatMap(([k, old, v]) => [`dispatch setprop address:${address} ${k} ${v}`, `setprop address:${address} ${old} ${v}`]).join(' ; ')];
// Plasma 5 and 6
const kwinScript = (pid, r) => `var l = workspace.windowList ? workspace.windowList() : workspace.clientList();
for (var i = 0; i < l.length; i++) { var w = l[i];
  if (w.pid !== ${pid} || w.caption !== '${TITLE}') continue;
  w.noBorder = true; w.keepAbove = true; w.skipTaskbar = true; w.skipPager = true; w.skipSwitcher = true; w.onAllDesktops = true;
  w.frameGeometry = { x: ${r.x}, y: ${r.y}, width: ${r.width}, height: ${r.height} };
}
`;

class Wayland {
  constructor({ log = () => {}, platform = process.platform, env = process.env, x11 = false, pid = process.pid, exec = run } = {}) {
    Object.assign(this, { log, pid, exec, address: '', lua: null, scales: null, factor: 1, kind: kindOf(platform, env, x11), busy: false, next: null, pinned: '', timers: [], failed: '' });
  }

  get moves() { return this.kind && this.kind !== 'other'; }
  get said() {
    if (this.kind === 'other') return 'This Wayland desktop does not let apps position their windows. Use an X11 session, or start TwinDesk with --ozone-platform=x11.';
    return this.failed ? `The desktop did not position the window: ${this.failed}` : '';
  }

  put(r) {
    if (!this.moves) return;
    this.next = { ...r, ...Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.round(r[k])])) };
    if (!this.busy) this._go();
  }

  // A window that has only just shown isn't known to the desktop at once.
  settle(now) { this.stop(); this.address = ''; this.put(now()); this.timers = [150, 600, 2000].map((ms) => setTimeout(() => this.put(now()), ms)); } // now(): where it belongs by then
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

  // The display's own scale, to tell larger text from a scaled display: asked again after a while.
  async _sized(r, list) {
    if (!r.dpr) return r;
    if (!this.scales || Date.now() - this.scales.at > 15000) this.scales = { at: Date.now(), l: await list().catch(() => []) };
    const on = this.scales.l.find((m) => r.x + r.width / 2 >= m.x && r.x + r.width / 2 < m.x + m.width && r.y + r.height / 2 >= m.y && r.y + r.height / 2 < m.y + m.height), f = on && on.scale > 0 ? r.dpr / on.scale : 1;
    this.factor = f > 0.4 && f < 4 && Math.abs(f - 1) > 0.02 ? f : 1;
    return this.factor === 1 ? r : grown(r, r.place || 'top', this.factor, r.display);
  }

  async _sway(r) {
    const own = await this._sized(r, async () => JSON.parse(await this.exec('swaymsg', ['-t', 'get_outputs', '-r'])).filter((o) => o.active).map((o) => ({ ...o.rect, scale: o.scale })));
    const to = sized(own, r.place || 'top', Math.max(SWAY_LEAST[0], own.width), Math.max(SWAY_LEAST[1], own.height), r.display);
    await this.exec('swaymsg', swayArgs(this.pid, to)).catch((e) => { if (e.code !== 2) throw e; }); // 2: no such window yet
  }

  async _hyprland(r) {
    if (!this.address) {
      const w = JSON.parse(await this.exec('hyprctl', ['clients', '-j'])).find((x) => x.pid === this.pid && x.title === TITLE);
      if (!w) return;
      this.address = w.address;
    }
    const to = await this._sized(r, async () => JSON.parse(await this.exec('hyprctl', ['monitors', '-j'])).map((m) => { const turned = m.transform % 2 === 1; return { x: m.x, y: m.y, width: (turned ? m.height : m.width) / m.scale, height: (turned ? m.width : m.height) / m.scale, scale: m.scale }; }));
    const a = this.address, first = this.pinned !== a;
    // It says ok, or what was wrong, and ends well either way: so what it says is what counts.
    let said = '';
    if (this.lua !== false) {
      said = (await this.exec('hyprctl', ['eval', hyprLua(a, to, first)])).trim();
      if (said === 'ok') { this.lua = true; this.pinned = a; return; }
    }
    if (this.lua !== true) {
      const old = (await this.exec('hyprctl', hyprArgs(a, to, first))).split('\n').map((x) => x.trim()).filter(Boolean);
      if (old.length && old.every((x) => x === 'ok')) { this.lua = false; if (first) await this.exec('hyprctl', hyprProps(a)).catch(() => {}); this.pinned = a; return; }
      said = said || old[0] || 'no answer';
    }
    this.address = ''; // gone, or another by now: looked for again
    throw new Error(`Hyprland: ${said}`);
  }

  async _kde(r) {
    const dir = fs.mkdtempSync(path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'notchie-')), file = path.join(dir, 'place.js'), name = path.basename(dir);
    const call = (at, method, ...args) => this.exec('gdbus', ['call', '--session', '--dest', 'org.kde.KWin', '--object-path', at, '--method', method, ...args]);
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

module.exports = { Wayland, kindOf, swayArgs, hyprArgs, hyprLua, kwinScript };
