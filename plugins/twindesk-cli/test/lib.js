// TwinDesk plugins. GPL-3.0, see LICENSE.
// For the tests: a made-up profile in a temp folder with the plugin in it, TwinDesk's real plugin host and services over
// made-up devices, and the command as a program of its own. TWINDESK_APP: a checkout of TwinDesk (3.5 or later).
// TWINDESK_TEST_TMP: where the temp folders go. TWINDESK_TEST_EXE: an Electron to run the command with, else this Node.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PLUGIN = path.dirname(__dirname);
const APP = process.env.TWINDESK_APP || path.resolve(PLUGIN, '..', '..', '..', 'app-cli');
const EXE = process.env.TWINDESK_TEST_EXE || process.execPath;
const TMP = process.env.TWINDESK_TEST_TMP || os.tmpdir();
const HERE = { win32: 'win', darwin: 'mac' }[process.platform] || 'linux';
const made = [];
process.on('exit', () => { for (const d of made) { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch (_) { /* later */ } } });

function profile(name = 'p') {
  const user = fs.mkdtempSync(path.join(TMP, `td-cli-${name}-`));
  made.push(user);
  fs.cpSync(PLUGIN, path.join(user, 'plugins', 'twindesk-cli'), { recursive: true, filter: (f) => path.basename(f) !== 'test' });
  const dir = path.join(user, 'plugin-data', 'twindesk-cli');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const put = (n, v) => fs.writeFileSync(path.join(user, n), typeof v === 'string' ? v : JSON.stringify(v, null, 2));
  const get = (n) => JSON.parse(fs.readFileSync(path.join(user, n), 'utf8'));
  put('plugins.json', { installed: { 'twindesk-cli': { version: '1.0.0', name: 'TwinDesk CLI', source: 'store', on: true } } });
  return { user, dir, put, get, plugin: path.join(user, 'plugins', 'twindesk-cli') };
}

// Runs the command → {code, out, err, ms}
function run(p, args, { input = '', env = {}, kill = 0, exe = EXE } = {}) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const c = spawn(exe, [path.join(p.plugin, 'cli', 'twindesk.js'), ...args], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...env }, windowsHide: true });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.stdin.on('error', () => {});
    c.stdin.end(input);
    if (kill) setTimeout(() => c.kill(), kill);
    c.on('close', (code) => resolve({ code, out, err, ms: performance.now() - t0 }));
  });
}

// TwinDesk's plugin host over made-up devices, with the plugin running. o: {system, mesh, up, state, settings, actions, api}
function app(p, o = {}) {
  const { PluginHost } = require(path.join(APP, 'shared', 'plugin-host.js'));
  const { PluginServices } = require(path.join(APP, 'shared', 'plugin-services.js'));
  const { EventEmitter } = require('events');
  const system = o.system || HERE, up = o.up || [], sent = [], calls = [], shown = [];
  let copied = 'copied text';
  const bus = Object.assign(new EventEmitter(), { connectedIds: () => up.map((x) => x.id), send: (id, m) => { sent.push([id, m]); return up.some((x) => x.id === id); }, onPeer: (e, fn) => bus.on(`peer:${e}`, fn) });
  const hub = { bus, peers: () => up.map((x) => ({ ...x, connected: true, state: 'connected' })), sessions: new Map(), links: new Map() };
  const link = Object.assign(new EventEmitter(), { current: up[0] ? { deviceId: up[0].id, name: up[0].name, os: up[0].os } : null, send: (m) => { sent.push([link.current && link.current.deviceId, m]); return true; } });
  const settings = o.settings || { kvm: { linked: true, speed: 1, mouse: true, pcSide: 'left' }, keys: { hotkey: 'AltRight' }, clipboard: { enabled: true, receive: false }, audio: { volume: 1, send: false }, hub: {}, ui: { theme: 'system' } };
  const acts = {};
  for (const [n, g] of Object.entries({ setKvm: 'kvm', setKeys: 'keys', setClipboard: 'clipboard', setAudio: 'audio', setLook: 'ui' })) acts[n] = (v) => { calls.push([n, v]); Object.assign(settings[g], v); };
  const state = o.state || {};
  Object.assign(acts, { getState: () => state, disconnect: () => { calls.push(['disconnect']); up.splice(0); link.current = null; } }, o.actions ? o.actions({ state, up, calls, link, settings }) : {});
  const kvm = Object.assign(new EventEmitter(), { mode: 'home', home: () => calls.push(['home']), jumpTo: (id) => { calls.push(['jumpTo', id]); return true; } });
  const services = new PluginServices({
    system, log() {}, net: () => host.net, plugins: o.plugins, electron: { clipboard: { readText: () => copied, writeText: (v) => { copied = v; } }, screen: { getAllDisplays: () => [{ id: 11, label: 'Main', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }], getPrimaryDisplay: () => ({ id: 11 }) }, powerMonitor: new EventEmitter() },
    deckSys: { wins: async () => ({ windows: [] }), apps: async () => [], audio: async () => ({ volume: 0.5 }), volume: async (v) => calls.push(['volume', v]), caps: () => ({}) },
    deps: () => ({ settings, ...(system === 'mac' ? { state: () => state } : {}), actions: acts, kvm, t: (s) => s, notifs: { history: [], act() {}, dismiss() {} }, helper: Object.assign(new EventEmitter(), { request: async () => ({}), send() {} }), files: { send: (l) => { calls.push(['send', l]); return true; }, unit: null },
      devctl: { do: (c) => calls.push(['devctl', c]), remote: {} }, api: { ...(o.api || {}), control: { kvm: { get: () => ({ mode: kvm.mode, partner: '' }) }, audio: { get: () => ({}) }, pair: { get: () => ({}) } } } }),
  });
  const logs = [];
  const host = new PluginHost({ system, version: '3.4.0', dir: path.join(p.user, 'plugins'), dataDir: path.join(p.user, 'plugin-data'), log: (...a) => logs.push(a.join(' ')),
    store: { settings: () => ({}), saveSettings() {}, secret: () => '', saveSecret() {} }, services: { name: () => 'My PC', id: () => 'me', language: () => 'en', notify: (...a) => shown.push(a), v2: (c, h) => services.v2(c, h), stopped() {} } });
  host.attach(o.mesh ? { hub } : { link });
  const r = host.run('twindesk-cli');
  if (!r.ok) throw new Error(r.why || JSON.stringify(r));
  return { host, services, settings, calls, sent, shown, state, up, bus, link, kvm, logs, clip: () => copied };
}

// As if the person had pressed Add: the command's file is there (never a real ~/.local/bin).
function added(p, exe = EXE) {
  const { Install } = require(path.join(p.plugin, 'install.js'));
  const i = new Install({ system: 'win', dir: p.dir, exe, script: path.join(p.plugin, 'cli', 'twindesk.js'), env: {} });
  i._write();
  return i;
}
const wait = async (fn, what, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => setTimeout(r, 20)); } };
const listening = (p) => wait(() => fs.existsSync(path.join(p.dir, 'link.json')), 'the pipe');

// cli.json as a start of the app leaves it.
const left = (p, x = {}) => fs.writeFileSync(path.join(p.dir, 'cli.json'), JSON.stringify({ v: 1, app: APP, system: 'win', version: '3.4.0', id: 'me', name: 'My PC', start: '', args: [], monitors: [{ device: '', id: '1', name: 'Main', x: 0, y: 0, width: 1920, height: 1080, scale: 1, primary: true }], ...x }));

module.exports = { PLUGIN, APP, EXE, TMP, HERE, profile, run, app, added, wait, listening, left };
