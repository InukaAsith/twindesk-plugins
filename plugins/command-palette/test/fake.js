// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// For the tests: the real plugin host and services of a TwinDesk checkout (TWINDESK_APP), with a made-up phone,
// computer and settings.
'use strict';

const cp = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const near = [process.env.TWINDESK_APP, path.join(__dirname, '../../../../app-palette'), path.join(__dirname, '../../../../TwinDesk')].filter(Boolean);
const APP = near.find((d) => fs.existsSync(path.join(d, 'shared/plugin-services.js')));
if (!APP) throw new Error('Set TWINDESK_APP to a TwinDesk checkout');
const shared = (f) => require(path.join(APP, 'shared', f));
const T = shared('protocol.js').T;

// No test ever turns this computer off: what would is written down instead.
const ran = [];
const { execFile } = cp;
cp.execFile = (file, args, o, done) => (/shutdown|osascript|systemctl/i.test(file) ? (ran.push([file, args]), setImmediate(done, null, '', '')) : execFile(file, args, o, done));

const PEOPLE = [
  { name: 'Zoë Müller', numbers: [{ n: '+49 151 2345', label: 'Mobile' }, { n: '030 1234', label: 'Work' }] },
  { name: 'Łukasz Nowak', numbers: [{ n: '+48 600 100 200', label: 'Mobile' }] },
  { name: 'Ann Lee', numbers: [{ n: '555 0100', label: 'Home' }] },
];

function setup({ system = 'win', people = PEOPLE, windows, electron = {}, mesh = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-palette-'));
  fs.mkdirSync(path.join(dir, 'plugins'));
  fs.cpSync(path.join(__dirname, '..'), path.join(dir, 'plugins/command-palette'), { recursive: true });
  const w = { did: [], sent: [], keys: new Map(), windows: [], picks: [], settings: {}, notes: [], logs: [], dir, silent: new Set() };
  const peers = { phone1: { name: 'Pixel', os: 'android' }, ...(mesh ? { pc2: { name: 'Studio', os: 'mac' } } : {}) };
  const send = (id, m) => {
    w.sent.push({ to: id, ...m });
    const back = (a) => setImmediate(() => (mesh ? bus.emit(a.t, a, id) : link.emit(a.t, a)));
    if (w.silent.has(m.t)) return true;
    if (m.t === T.CONTACTS) back({ t: T.CONTACTS, q: m.q, items: people });
    if (m.t === T.SMS_SEND) back({ t: T.SMS_SENT, ref: m.ref, ok: w.smsFails !== true, error: 'No signal' });
    if (m.t === T.CALL_DO) back({ t: T.CALL_DONE, a: m.a, ok: true });
    return true;
  };
  const link = Object.assign(new EventEmitter(), { current: { deviceId: 'phone1', ...peers.phone1 }, send: (m) => send('phone1', m) });
  const bus = Object.assign(new EventEmitter(), { connectedIds: () => Object.keys(peers), send, onPeer() {} });
  const settings = w.app = {
    kvm: { linked: true, mouse: true, speed: 1, pcSide: 'left' }, clipboard: { enabled: true, send: true, receive: false }, notifs: { receive: true, send: true, batteryAlerts: false },
    audio: { phoneMedia: true, volume: 1 }, hub: { calls: true, messages: true, media: true, files: true }, ui: { theme: 'system', style: 'glass', accent: '' }, files: { outboxHours: 24 }, modules: { off: ['terminal'] },
  };
  const set = (g) => (v) => { Object.assign(settings[g], v); w.did.push(['set', g, v]); };
  const state = { paired: { macId: 'pc9', macName: 'Old Mac', os: 'mac' }, found: [{ id: 'pc9' }], phone: { nearby: [{ id: 'phone1', name: 'Pixel', connected: true }] }, clipboard: { history: [{ at: 7, dir: 'in', text: 'copied words' }, { at: 6, dir: 'out', image: true }] } };
  const actions = {
    getState: () => state, setKvm: set('kvm'), setClipboard: set('clipboard'), setNotifs: set('notifs'), setAudio: set('audio'), setLook: set('ui'), setFiles: set('files'),
    connectAgain: () => w.did.push(['connect']), copyHistory: (i) => w.did.push(['copyHistory', i]), notifReply: (r) => { w.did.push(['reply', r.id, r.text]); return true; },
    hub: (a) => { settings.hub[a.what] = a.on; },
  };
  const phone = { info: { battery: 80 }, apps: [{ id: 'com.maps', name: 'Maps' }, { id: 'com.chat', name: 'Chat' }] };
  const views = { openScreen: () => w.did.push(['screen']), openApp: (id) => w.did.push(['app', id]) };
  const notifs = { history: [
    { id: 'n1', app: 'com.chat', appName: 'Chat', title: 'Ann Lee', body: 'Lunch at one?', at: 3, reply: true, actions: ['Archive'] },
    { id: 'n2', app: 'com.bank', appName: 'Bank', title: 'Bank', body: 'Your code is 482913', at: 2 },
  ], act: (id, i) => { w.did.push(['act', id, i]); return true; }, dismiss: (id) => { w.did.push(['dismiss', id]); return true; } };
  const { PluginServices } = shared('plugin-services.js');
  const cells = [{ id: 'self', x: 0, y: 0 }, { id: 'pc2', x: 1, y: 0 }];
  let clipboard = 'what is copied';
  const deps = {
    settings, t: (s) => s, actions, notifs, goTab: (id) => w.did.push(['page', id]), discovery: { list: () => [] }, helper: { request: async () => ({}), send() {} },
    devctl: { do: (c) => { w.did.push(['ctl', c.do]); return true; }, remote: { qs: {} } }, hub: () => ({ phone: { deviceId: 'phone1' } }), files: { send: (p) => { w.did.push(['files', p]); return true; } },
    ...(mesh ? { phones: { all: [{ phone, views }], unit: () => ({ phone, views }) }, kvm: { jumpTo: (id) => { w.did.push(['jump', id]); return true; }, home() {} },
      api: { control: { kvm: { get: () => ({ mode: 'home' }) } }, layout: { get: () => ({ rev: 1, cells }), post: async (v) => { w.did.push(['layout', v]); return { ok: true }; } } } } : { phone, views }),
  };
  const fakeWindows = () => ({ open: (id, o) => {
    const on = {};
    const x = { o, got: [], visible: true, on: (k, fn) => { (on[k] ||= []).push(fn); }, emit: (k) => (on[k] || []).forEach((fn) => fn()), send: (m) => x.got.push(m), show: () => { x.visible = true; }, hide: () => { x.visible = false; }, close: () => { x.gone = true; x.emit('closed'); } };
    w.windows.push(x);
    return x;
  } });
  const services = w.services = new PluginServices({
    system, net: () => host.net, log() {}, windows: windows ? () => windows(() => host) : fakeWindows,
    electron: { clipboard: { readText: async () => clipboard, writeText: (t) => { clipboard = t; w.did.push(['copied', t]); } }, app: { isPackaged: true }, ...electron,
      globalShortcut: { isRegistered: () => false, register: (a, fn) => { if (w.taken === a) return false; w.keys.set(a, fn); return true; }, unregister: (a) => w.keys.delete(a) } },
    deckSys: { caps: () => ({}), audio: async () => ({ volume: 0.5 }), apps: async () => [{ id: 'editor', name: 'Editor' }, { id: 'browser', name: 'Browser' }], volume: async (v) => w.did.push(['volume', v]), open: async (x) => w.did.push(['open', x]), openApp: async (x) => w.did.push(['launch', x]), wins: async () => ({ windows: [] }), sys: async (x) => w.did.push(['sys', x]), run: async (...x) => w.did.push(['run', ...x]) }, deps: () => deps,
  });
  const { PluginHost } = shared('plugin-host.js');
  const host = w.host = new PluginHost({
    system, version: '3.4.0', dir: path.join(dir, 'plugins'), dataDir: path.join(dir, 'data'), log: (s) => w.logs.push(s),
    services: { v2: (c, h) => services.v2(c, h), stopped() {}, notify: (t, b) => w.notes.push([t, b]), pick: async () => w.picks },
    store: { settings: () => w.settings, saveSettings: (_id, v) => { w.settings = v; }, secret: () => '', saveSecret() {} },
  });
  host.attach(mesh ? { hub: { bus, peers: () => Object.entries(peers).map(([id, p]) => ({ id, ...p })) } } : { link });
  w.call = async (op, a) => { const r = await host.call('command-palette', op, a); if (!r.ok) throw new Error(r.error); return r.value; };
  w.file = path.join(dir, 'data/command-palette/palette.json');
  w.done = () => { host.stopAll(); services.stop(); fs.rmSync(dir, { recursive: true, force: true }); };
  return w;
}

module.exports = { ran, setup, APP, T, PEOPLE, tick: (ms = 20) => new Promise((r) => { setTimeout(r, ms); }) };
