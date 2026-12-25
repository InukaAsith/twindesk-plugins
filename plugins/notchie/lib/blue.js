// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Bluetooth devices that connect to this computer or leave it. Nothing is asked again and again: the system says that some device
// came or went (Windows tells every window, Linux' BlueZ its bus, on a Mac the page hears of another sound device), and then the
// list is read and compared.
//   const b = new Blue({ os, log, window(), read() → [{id, name, connected, audio}], said(device) }); b.start(); b.heard(); b.stop()
'use strict';

const WM_DEVICECHANGE = 0x0219;
const SOON = [700, 3000]; // it is told of before it is connected, and once more for a slow one

class Blue {
  constructor(o) { Object.assign(this, { spawn: null, soon: SOON }, o); this.known = null; this.timers = []; this.on = false; }

  start() {
    if (this.on) return;
    this.on = true;
    this.hook();
    if (this.os === 'linux') {
      this.proc = (this.spawn || require('child_process').spawn)('gdbus', ['monitor', '--system', '--dest', 'org.bluez'], { stdio: ['ignore', 'pipe', 'ignore'] });
      this.proc.on('error', () => {});
      this.proc.stdout.setEncoding('utf8');
      this.proc.stdout.on('data', (d) => { if (/'Connected': <(true|false)>/.test(d)) this.heard(); });
    }
    this.look();
  }

  // Its window, a new one each time Notchie opens.
  hook() {
    if (!this.on || this.os !== 'win') return;
    const w = this.window();
    if (!w || w === this.hooked) return;
    this.hooked = w;
    try { w.hookWindowMessage(WM_DEVICECHANGE, () => this.heard()); } catch (e) { this.log(`bluetooth: ${e.message}`); }
  }

  heard() { if (!this.on) return; this._clear(); this.timers = this.soon.map((ms) => setTimeout(() => this.look(), ms)); }

  async look() {
    let l;
    try { l = await this.read(); } catch (_) { return; } // off, or none here
    if (!this.on) return;
    const was = this.known;
    this.known = new Map(l.map((d) => [d.id, d]));
    if (!was) return;
    for (const d of l) if (d.name && d.connected !== !!(was.get(d.id) && was.get(d.id).connected)) this.said(d);
  }

  _clear() { for (const t of this.timers) clearTimeout(t); this.timers = []; }
  stop() {
    this.on = false; this.known = null; this._clear();
    if (this.hooked && !this.hooked.isDestroyed()) this.hooked.unhookWindowMessage(WM_DEVICECHANGE);
    this.hooked = null;
    if (this.proc) this.proc.kill();
    this.proc = null;
  }
}

module.exports = { Blue, WM_DEVICECHANGE };
