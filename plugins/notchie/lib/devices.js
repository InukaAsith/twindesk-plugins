// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The Devices tab: the connected phones and computers, with what plays there and their volume. A phone tells TwinDesk; a
// computer is asked by its own Notchie (peer), and only while the tab is open. This computer answers the others the same way.
'use strict';

const ASK_MS = 2500;
const ACTS = ['toggle', 'next', 'prev'];
const QUICK = ['wifi', 'bluetooth', 'data', 'hotspot', 'torch', 'dnd', 'rotate', 'saver'];
const SHARING = ['kvm.linked', 'kvm.driveOther', 'clipboard.enabled', 'audio.send', 'audio.receive', 'notifs.send', 'notifs.receive', 'phone.sound', 'app.lockTogether', 'app.keepAwake', 'rezume.on'];
const seeks = (a) => a.a === 'seek' && Number.isFinite(a.pos) && a.pos >= 0;

class Devices {
  constructor(ctx, changed) {
    this.ctx = ctx;
    this.changed = changed;
    this.told = new Map(); // id → {media, level, muted}
    this.open = false;
    ctx.peer.on('now', async () => this.mine());
    ctx.peer.on('act', async (a) => { if (a && (ACTS.includes(a.a) || seeks(a))) await ctx.computer.media.act(a.a, seeks(a) ? { pos: a.pos } : undefined); return true; });
    ctx.peer.on('volume', async (a) => { if (a && Number.isFinite(a.level)) await ctx.computer.sound.set({ level: Math.min(1, Math.max(0, a.level)), muted: false }); return true; });
  }

  async mine() {
    const quiet = (p) => p.catch(() => null);
    const [m, s] = await Promise.all([quiet(this.ctx.computer.media.now({ art: true })), quiet(this.ctx.computer.sound.get())]);
    return { media: m && { title: m.title, artist: m.artist, playing: m.playing, app: m.app, duration: m.duration, position: m.position, art: (m.art || '').length < 200000 ? m.art || '' : '' }, level: s ? s.level : null, muted: !!(s && s.muted) };
  }

  list() {
    const peers = new Map(this.ctx.peer.devices().map((p) => [p.id, p]));
    return this.ctx.control.devices.list().filter((d) => d.connected || d.connect).map((d) => {
      const t = this.told.get(d.id) || {}, st = (d.connected && this.ctx.control.devices.state(d.id)) || null, heard = Number.isFinite(t.level) ? t.level : st && !d.phone ? st.volume : null;
      return {
        id: d.id, name: d.name, os: d.os, phone: !!d.phone, connected: !!d.connected, battery: d.battery, charging: !!d.charging, ring: !!d.phone || !!(st && st.can.includes('ring')),
        notchie: d.phone || !!(peers.get(d.id) || {}).has, media: t.media || null, level: heard, muted: !!t.muted,
      };
    });
  }

  // One device, all that can be done with it: {…its row, does, quick, ringer, sharing, share}
  detail(id) {
    const d = this.list().find((x) => x.id === id);
    if (!d || !d.connected) return null;
    const { ctx } = this, or = (fn, none) => { try { return fn(); } catch (_) { return none; } };
    const st = or(() => ctx.control.devices.state(id), null) || { can: [] };
    const t = d.phone ? or(() => ctx.phone.toggles.get(id), {}) : {};
    const quick = d.phone ? QUICK.filter((k) => typeof t[k] === 'boolean').map((k) => ({ id: k, on: t[k] })) : ['bluetooth', 'dnd'].filter((k) => st.can.includes(k)).map((k) => ({ id: k, on: st[k] === true }));
    const share = or(() => ctx.control.share.get(), null), to = share && share.targets.find((x) => x.device === id);
    const all = or(() => ctx.control.list(), []);
    return {
      ...d, does: [d.phone || st.can.includes('ring') ? 'ring' : '', st.can.includes('lock') ? 'lock' : '', !d.phone && st.can.includes('sleep') ? 'sleep' : ''].filter(Boolean), ringing: st.ringing === true, quick, ringer: d.phone ? { ring: 'normal' }[t.ringer] || t.ringer || '' : '',
      share: !share ? null : to ? to.mode : share.on ? share.mode : 'off',
      sharing: SHARING.map((p) => all.find((x) => x.path === p && x.type === 'switch')).filter(Boolean).map((x) => ({ path: x.path, label: x.label, on: x.value === true, fixed: x.offOnly === true && x.value !== true })),
    };
  }

  // What its page does → a sentence when it couldn't, else ''.
  async use(id, a, v) {
    const { ctx } = this, d = this.list().find((x) => x.id === id && x.connected);
    if (!d) return 'It isn’t connected';
    if (a === 'quick') { if (d.phone) await ctx.phone.toggles.set(String(v.id), v.on === true, id); else await ctx.control.devices.do(id, String(v.id), v.on === true); }
    else if (a === 'ringer') await ctx.phone.toggles.set('ringer', String(v), id);
    else if (a === 'ring') { if (d.phone) await ctx.phone.ring(v !== false, id); else await ctx.control.devices.do(id, v === false ? 'ringStop' : 'ring'); }
    else if (a === 'lock') { if (d.phone) await ctx.phone.lock(id); else await ctx.control.devices.do(id, 'lock'); }
    else if (a === 'sleep') await ctx.control.devices.do(id, 'sleep');
    else if (a === 'share') { if (v === 'off') await ctx.control.share.stop(id); else await ctx.control.share.start({ mode: v === 'extend' ? 'extend' : 'mirror', device: id }); }
    else if (a === 'control') { if (await ctx.control.kvm.to(id) === false) return 'The keyboard and mouse can’t go there now'; }
    else if (a === 'sharing') { const x = SHARING.includes(v.path) && await ctx.control.set(v.path, v.on === true); if (x && x.ok === false) return x.why || 'TwinDesk didn’t take it'; }
    else if (a === 'disconnect') await ctx.control.disconnect(id);
    return '';
  }

  // One look at each, on opening the tab and after something was done there.
  async look(only) {
    await Promise.all(this.list().filter((d) => d.connected && d.notchie && (!only || d.id === only)).map(async (d) => {
      try {
        if (d.phone) {
          const quiet = (p) => p.catch(() => null);
          const [m, t] = await Promise.all([quiet(this.ctx.phone.media.state(d.id)), quiet(Promise.resolve().then(() => this.ctx.phone.toggles.get(d.id)))]);
          this.told.set(d.id, { media: m && m.title ? { title: m.title, artist: m.artist, playing: m.playing, art: m.art || '' } : null, level: t && Number.isFinite(t.volume) ? t.volume : null });
        } else this.told.set(d.id, await this.ctx.peer.ask(d.id, 'now', null, ASK_MS));
      } catch (_) { this.told.delete(d.id); }
    }));
    if (this.open) this.changed();
  }

  setOpen(on) {
    if (this.open === on) return;
    this.open = on;
    if (this.stop) { this.stop(); this.stop = null; }
    if (!on) return;
    this.look();
    this.stop = this.ctx.every(6000, () => this.look()); // while it's looked at
  }

  async act(id, what, arg) {
    const d = this.list().find((x) => x.id === id);
    if (!d) return;
    const { ctx } = this;
    if (what === 'connect') { await ctx.control.devices.connect(id); return; }
    if (what === 'screen') { if (d.phone) await ctx.phone.screen(id); else ctx.control.screen(id); return; }
    if (what === 'clip') { await ctx.control.clipboard.send(id); return; }
    if (what === 'ring') { if (d.phone) await ctx.phone.ring(true, id); else await ctx.control.devices.do(id, 'ring'); return; }
    if (what === 'volume') { const t = this.told.get(id); if (t) t.level = arg; if (d.phone) await ctx.phone.toggles.set('volume', arg, id); else if (d.notchie) await ctx.peer.ask(id, 'volume', { level: arg }, ASK_MS); else await ctx.control.devices.do(id, 'volume', arg); return; }
    if (ACTS.includes(what)) {
      if (d.phone) await ctx.phone.media.act(what, {}, id); else await ctx.peer.ask(id, 'act', { a: what }, ASK_MS);
      ctx.after(700, () => this.look(id));
    }
  }
}

module.exports = { Devices };
