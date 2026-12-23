// TwinDesk plugins. GPL-3.0, see LICENSE.
// Without TwinDesk running: its settings files read and changed through TwinDesk's own code (its settings.js, layout-sync.js
// and plugin-services.js, all plain Node), so a value is checked and a layout edited just as in the app.
//   A change: our own lock → nothing of TwinDesk runs → read → change → still nothing runs and the files are as they were read →
//   backup → written whole beside and renamed over. TwinDesk takes its lock first thing at start and reads the files well after.
'use strict';

const fs = require('fs');
const path = require('path');

const ID = 'twindesk-cli';
const LOCK_MS = 4000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (exit, why) => { throw Object.assign(new Error(why), { exit }); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Does TwinDesk run on this profile? Chromium's single-instance lock says: on Windows a file held open (and gone when the
// app ends, however it ends), else a link named after the process.
function running(userData) {
  if (process.platform === 'win32') {
    const f = path.join(userData, 'lockfile');
    if (!fs.existsSync(f)) return false;
    try { fs.closeSync(fs.openSync(f, 'r+')); return false; } catch (e) { return e.code !== 'ENOENT'; }
  }
  try {
    const pid = Number(/-(\d+)$/.exec(fs.readlinkSync(path.join(userData, 'SingletonLock')))?.[1]);
    return pid > 0 && alive(pid);
  } catch (_) { return false; }
}

// One change at a time, however many commands run.
async function locked(dir, fn) {
  const f = path.join(dir, 'files.lock');
  const until = Date.now() + LOCK_MS;
  for (;;) {
    try { fs.writeFileSync(f, String(process.pid), { flag: 'wx', mode: 0o600 }); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      let stale = false;
      try {
        const pid = Number(fs.readFileSync(f, 'utf8'));
        stale = pid > 0 ? !alive(pid) : Date.now() - fs.statSync(f).mtimeMs > 10000;
      } catch (_) { /* just gone */ }
      if (stale) {
        // Renamed first: of two that see it stale, one gets it.
        const mine = `${f}.${process.pid}`;
        try { fs.renameSync(f, mine); fs.rmSync(mine, { force: true }); } catch (_) { /* the other one did */ }
        continue;
      }
      if (Date.now() > until) fail(4, 'Another twindesk command is changing the settings. Try again');
      await pause(15 + Math.random() * 25);
    }
  }
  try { return await fn(); } finally { fs.rmSync(f, { force: true }); }
}

function readText(f) { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; return fail(4, `${path.basename(f)} can’t be read: ${e.code}`); } }
function rename(tmp, f) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(tmp, f); } catch (e) { // an antivirus or the indexer has it open for a moment
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i > 5) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 << i);
    }
  }
}
function writeWhole(f, text, mode = 0o600) {
  const tmp = `${f}.cli-${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', mode);
    try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    rename(tmp, f);
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

class Files {
  // o: {userData, dir (plugin-data), app (TwinDesk's own code), system, info (cli.json)}
  constructor(o) { Object.assign(this, o); this.mode = 'files'; this.notes = new Set(); this.held = false; this.load(); }

  file(name) { return path.join(this.userData, name); }
  code(name) { return require(path.join(this.app, name)); }

  // A JSON file as it is on disk; its text is kept, so a change made meanwhile by another is seen.
  json(name, fallback) {
    if (!this.texts.has(name)) this.texts.set(name, readText(this.file(name)));
    const t = this.texts.get(name);
    if (t === null) return fallback;
    let v;
    try { v = JSON.parse(t); } catch (_) { fail(4, `${name} is damaged. Nothing was changed. Start TwinDesk, or put back a copy from ${path.join(this.dir, 'backup')}`); }
    return v === null || typeof v !== 'object' ? fallback : v;
  }

  load() {
    this.texts = new Map();
    this.sync = null;
    const multi = this.json('multi.json', {});
    this.multi = multi.on === true;
    this.json('settings.json', {}); // damaged: said here, before a default takes its place
    if (this.system === 'mac') {
      const store = this.code('mac/store.js');
      store.init(this.userData);
      this.settings = store.loadSettings();
      if (this.multi) { this.settings.layout = multi.layout; this.settings.layoutDisplays = multi.layoutDisplays || null; }
    } else {
      this.own = this.code(`${this.system === 'win' ? 'windows' : 'linux'}/${this.multi ? 'mesh/' : ''}settings.js`);
      this.settings = this.multi ? this.own.load({ read: (n, d) => this.json(n, d) }) : this.own.normalize(this.json('settings.json', {}));
    }
    this.me = this.system === 'mac' ? this.settings.macId || '' : this.json('device.json', {}).id || '';
    this.paired = this.readPaired();
    const { PluginServices } = this.code('shared/plugin-services.js');
    const state = () => this.state();
    const api = {};
    if (this.multi) api.layout = this.code('shared/mesh-layout-api.js').createMeshLayoutApi({ layoutSync: () => this.layoutSync(), consent: () => null, hub: null, selfId: this.me, knownIds: () => this.known() });
    const net = { mesh: this.multi, ids: () => [], info: () => ({ name: '', os: '' }), on() {}, onUp() {}, onDown() {}, send: () => false };
    const services = new PluginServices({ system: this.system, net: () => net, log() {}, deps: () => ({ settings: this.settings, state, actions: this.actions(), api }) });
    this.control = services.v2('control', {});
  }

  // Who is paired: names only. These files hold the pairing keys too; nothing else of them is kept.
  readPaired() {
    const mac = this.system === 'mac', out = new Map();
    const names = mac ? ['hosts.json', 'paired.json', ...(this.multi ? ['hosts-mesh.json', 'paired-mesh.json'] : [])] : ['pairing.json', 'paired.json', ...(this.multi ? ['pairings.json', 'paired-mesh.json'] : [])];
    for (const n of names) {
      let list = [];
      try { list = this.json(n, []); } catch (_) { /* damaged: the app's to mend */ }
      this.texts.delete(n);
      for (const e of Array.isArray(list) ? list : [list]) {
        const id = e && (e.macId || e.id);
        if (typeof id === 'string' && id && id !== this.me && !out.has(id)) out.set(id, { id, name: String(e.macName || e.name || '').slice(0, 200), os: String(e.os || ''), host: /^(hosts|pairing)/.test(n) });
      }
    }
    return [...out.values()];
  }
  known() { return [...new Set([this.me, ...this.paired.map((p) => p.id), ...Object.keys((this.settings.layout && this.settings.layout.cells) || {})])].filter(Boolean); }

  layoutSync() {
    if (this.sync) return this.sync;
    const LayoutSync = this.code(`${{ win: 'windows', mac: 'mac', linux: 'linux' }[this.system]}/mesh/layout-sync.js`);
    const phone = this.code('shared/protocol.js').isPhoneOs;
    const mine = (this.info.monitors || []).map((m) => ({ id: m.id, name: m.name, x: m.x, y: m.y, w: m.width, h: m.height, scale: m.scale, primary: m.primary }));
    this.sync = new LayoutSync({
      bus: { on() {}, onPeer() {}, send() {} }, mesh: { peers: () => [], get: () => null }, selfId: this.me,
      storage: { get: () => this.settings.layout, set: (l) => { this.settings.layout = l; } }, displaysStorage: { get: () => this.settings.layoutDisplays, set() {} },
      knownIds: () => this.known(), endsChain: (id) => phone((this.paired.find((p) => p.id === id) || {}).os), myDisplays: () => mine, legacyEdges: () => this.settings.kvm.edges,
    });
    return this.sync;
  }

  state() {
    const mac = this.system === 'mac';
    if (this.multi) {
      const inLayout = this.known().filter((id) => id !== this.me && !this.paired.some((p) => p.id === id)).map((id) => ({ id, name: '', os: '', state: 'via' }));
      return { layout: this.layoutSync().state(), peers: [...this.paired.map((p) => ({ ...p, state: 'waiting', connected: false })), ...inLayout] };
    }
    const hosts = this.paired.filter((p) => p.host), guests = this.paired.filter((p) => !p.host);
    return mac ? { guest: { hosts }, paired: guests } : { paired: hosts[0] ? { macId: hosts[0].id, macName: hosts[0].name, os: hosts[0].os } : null, guests: [...hosts.slice(1), ...guests] };
  }

  // The window's calls that change settings, on the settings alone.
  actions() {
    const P = this.code('shared/protocol.js');
    const put = (group, partial) => {
      if (!this.settings[group]) return;
      const was = { ...this.settings[group] };
      if (this.own) this.own.apply(this.settings, group, partial); else Object.assign(this.settings[group], partial);
      for (const k of Object.keys(partial)) if (this.settings[group][k] !== was[k]) this.perPair(group, k, this.settings[group][k]);
    };
    const mac = this.system === 'mac';
    const out = {
      getState: () => this.state(),
      setLayout: (side) => { const pcSide = mac ? side : P.opposite(side); put('kvm', { pcSide, ...(this.settings.kvm.pcSide === pcSide ? {} : { along: null }) }); },
      moveKvm: ({ side, along }) => put('kvm', { pcSide: mac ? side : P.opposite(side), along: Math.round(along) }),
      hub: ({ what, on }) => put('hub', { [what]: on }),
    };
    if (this.multi) {
      const s = this.layoutSync();
      const spread = (fn) => (a, ...b) => (mac && a && typeof a === 'object' ? fn(a.id, a.x, a.y, a.snap) : fn(a, ...b));
      Object.assign(out, { setLayoutCell: spread((id, x, y) => s.place(id, x, y)), moveOnMap: spread((id, x, y, snap) => s.move(id, x, y, snap)), resetMap: () => s.resetWorld(), setMapSkip: (on) => s.setSkip(on) });
    }
    const groups = { setKvm: 'kvm', setKeys: 'keys', setApp: 'app', setUpdates: 'updates', setClipboard: 'clipboard', setAudio: 'audio', setNotifs: 'notifs', setFiles: 'files', setReZume: 'rezume', setPhone: 'phone', setNet: 'net', setLook: 'ui', ...(mac ? { setSharingOpts: 'sharing' } : { setMonitor: 'monitor' }) };
    for (const [call, group] of Object.entries(groups)) out[call] = (partial) => put(group, partial);
    return out;
  }

  // One-to-one, some switches are remembered for each paired computer and put back when it connects. Off goes for all
  // of them. On goes to the only one there is; with more, those that had it off keep it off, and it is said.
  perPair(group, key, value) {
    const { FEATURES, VALUES } = this.code(`${{ win: 'windows', mac: 'mac', linux: 'linux' }[this.system]}/pairsync.js`);
    const is = (p) => p && p[0] === group && p[1] === key;
    if (this.multi) {
      if (Object.values(FEATURES).some((f) => is(f.out) || is(f.in))) this.notes.add('Each device also has its own switch for this in Multi-device; those stay as they are.');
      return;
    }
    const sync = this.settings.pairSync || {}, spots = [];
    if (group === 'kvm' && key === 'linked') for (const id of Object.keys(this.settings.kvm.linkedBy || {})) spots.push([id, this.settings.kvm.linkedBy, id]);
    for (const [id, s] of Object.entries(sync)) {
      for (const [f, d] of Object.entries(FEATURES || {})) for (const way of ['out', 'in']) if (is(d[way]) && s[f] && way in s[f]) spots.push([id, s[f], way]);
      for (const [v, d] of Object.entries(VALUES || {})) if (is(d.path) && s.values && v in s.values) spots.push([id, s.values, v]);
    }
    const other = spots.filter(([, o, k]) => o[k] !== value);
    if (value === true && spots.length > 1 && other.length) {
      const name = (id) => (this.paired.find((p) => p.id === id) || {}).name || id;
      this.notes.add(`Still off with ${other.map(([id]) => name(id)).join(', ')}: switch it on there while connected.`);
      return;
    }
    for (const [, o, k] of other) o[k] = value;
  }

  save() {
    const next = new Map();
    const write = (n, v) => { next.set(n, JSON.stringify(v, null, 2)); return true; };
    if (this.system !== 'mac' && this.multi) this.own.save({ read: (n, d) => this.json(n, d), write }, this.settings);
    else {
      const { layout, layoutDisplays, ...rest } = this.settings;
      write('settings.json', rest);
      if (this.multi) write('multi.json', { ...this.json('multi.json', {}), layout, layoutDisplays });
    }
    const todo = [...next].filter(([n, t]) => { const had = this.texts.get(n); return had === undefined || had === null || JSON.stringify(JSON.parse(had)) !== JSON.stringify(JSON.parse(t)); });
    if (!todo.length) return;
    const same = () => todo.every(([n]) => readText(this.file(n)) === (this.texts.has(n) ? this.texts.get(n) : null));
    const backup = path.join(this.dir, 'backup');
    fs.mkdirSync(backup, { recursive: true, mode: 0o700 });
    for (const [n] of todo) if (this.texts.get(n)) writeWhole(path.join(backup, n), this.texts.get(n));
    if (running(this.userData) || !same()) fail(4, 'TwinDesk started just now. Nothing was changed; try again');
    for (const [n, t] of todo) {
      let mode = 0o600;
      try { mode = fs.statSync(this.file(n)).mode & 0o777; } catch (_) { /* new */ }
      try { writeWhole(this.file(n), t, mode); } catch (e) { fail(4, `${n} couldn’t be written (${e.code || e.message})`); }
      this.texts.set(n, t);
    }
    if (running(this.userData)) fail(4, 'TwinDesk started at the same moment and may not have seen the change. Run it again');
  }

  // Several changes written as one, or none.
  async batch(fn) {
    if (this.held) return fn();
    return locked(this.dir, async () => {
      if (running(this.userData)) fail(4, 'TwinDesk started just now. Try again');
      this.held = true;
      try { this.load(); const r = await fn(); this.save(); return r; } catch (e) { this.load(); throw e; } finally { this.held = false; }
    });
  }

  async call(name, ...a) {
    const c = this.control;
    switch (name) {
      case 'info': return { running: false, version: this.info.version || '', os: this.system, multi: this.multi, name: this.info.name || '', id: this.me };
      case 'list': return c.list();
      case 'get': return c.get(...a);
      case 'devices': return c.devices();
      case 'monitors': return this.info.monitors || [];
      case 'layout.get': return c.layout.get();
      case 'layout.map': return c.layout.map();
      case 'set': return this.batch(() => this.control.set(...a));
      case 'layout.set': return this.batch(() => this.control.layout.set(...a));
      case 'layout.move': return this.batch(() => this.control.layout.move(...a));
      default: return fail(3, 'This needs TwinDesk running. Start it with: twindesk start --hidden');
    }
  }
  close() {}
}

module.exports = { Files, ID, running, locked, writeWhole, readText, pause, fail };
