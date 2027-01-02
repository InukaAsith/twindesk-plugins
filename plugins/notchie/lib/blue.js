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
    if (this.told) { if (!this.off) this.off = this.told(() => this.heard()); return; } // TwinDesk 4 says so itself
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
    if (this.off) this.off();
    this.off = null;
    if (this.proc) this.proc.kill();
    this.proc = null;
  }
}

// Connect or disconnect one, and see that it happened. Windows takes "connect" for a device whose sound it has switched on already
// and does nothing: then it is switched off and on again, which does bring it.
//   → '' or a sentence. wait(ms) → a promise.
async function join(api, id, on, wait) {
  const is = async () => { const d = (await api.get()).devices.find((x) => x.id === id); return !!d && d.connected === on; };
  const seen = async (times) => { for (let i = 0; i < times; i++) { await wait(900); try { if (await is()) return true; } catch (_) { /* not told now */ } } return false; };
  const ask = async (v) => { try { await api.connect(id, v); return ''; } catch (e) { return e.message || 'It didn’t work'; } };
  let why = await ask(on);
  if (await seen(why ? 2 : 6)) return '';
  if (on) { await ask(false); await wait(1200); why = await ask(true); if (await seen(why ? 3 : 9)) return ''; }
  return why || (on ? 'It didn’t connect. Is it on and nearby?' : 'It didn’t disconnect');
}

module.exports = { Blue, WM_DEVICECHANGE, join };
