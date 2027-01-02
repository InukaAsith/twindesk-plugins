// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// For the tests: the real plugin host and services of a TwinDesk checkout (TWINDESK_APP), with everything else made up: a
// phone, another computer, a player, the sound and the files.
'use strict';

const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const near = [process.env.TWINDESK_APP, path.join(__dirname, '../../../../app-notchie'), path.join(__dirname, '../../../../TwinDesk')].filter(Boolean);
const APP = near.find((d) => fs.existsSync(path.join(d, 'shared/plugin-computer.js')));
if (!APP) throw new Error('Set TWINDESK_APP to a TwinDesk checkout, 3.4.2 or later');
const shared = (f) => require(path.join(APP, 'shared', f));
const T = shared('protocol.js').T;
const svg = (body) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 84 84">${body}</svg>`).toString('base64')}`;
const COVER = svg('<defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#ffb199"/><stop offset="1" stop-color="#7b5cff"/></linearGradient></defs><path fill="url(#g)" d="M0 0h84v84H0z"/><circle cx="42" cy="46" r="18" fill="#fff" opacity=".85"/><path d="M0 62q21-14 42 0t42 0v22H0z" fill="#241a4f" opacity=".7"/>');
const COVER2 = svg('<path fill="#0f766e" d="M0 0h84v84H0z"/><circle cx="60" cy="24" r="12" fill="#fde68a"/><path d="M0 84l28-40 18 22 12-14 26 32z" fill="#134e4a"/>');
const app = (c, body) => svg(`<rect x="4" y="4" width="76" height="76" rx="18" fill="${c}"/><g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${body}</g>`);
const ICONS = { 'C:\\web.exe': app('#2f7cf6', '<circle cx="42" cy="42" r="20"/><path d="M22 42h40M42 22q16 20 0 40q-16-20 0-40"/>'), 'C:\\code.exe': app('#23262f', '<path d="M32 30L20 42l12 12M52 30l12 12-12 12"/>'), 'C:\\mail.exe': app('#19a974', '<path d="M20 28h44v30H20zM20 30l22 16 22-16"/>'), 'C:\\draw.exe': app('#f2733c', '<path d="M24 60l6-16 22-22 10 10-22 22z"/>') };
const WINS = () => ({ front: 11, windows: [
  { wid: 11, exe: 'C:\\web.exe', app: 'Web', title: 'Trail maps', x: 0, y: 0, w: 960, h: 1040 }, { wid: 21, exe: 'C:\\code.exe', app: 'Code', title: 'main.js', x: 960, y: 0, w: 960, h: 1040 },
  { wid: 12, exe: 'C:\\web.exe', app: 'Web', title: 'Train times', x: 2100, y: 100, w: 1100, h: 700 }, { wid: 31, exe: 'C:\\mail.exe', app: 'Mail', title: 'Inbox', x: 2600, y: 300, w: 900, h: 600 }],
minimized: [{ wid: 41, exe: 'C:\\draw.exe', app: 'Draw', title: 'Poster' }] });
// What TwinDesk 4's own windows have beside that.
const FOUR = () => ({ materials: () => [], pill: (fn) => (fn ? () => {} : false), pid: () => 0, lens: false });
const tick = (ms = 20) => new Promise((r) => { setTimeout(r, ms); });

function setup({ system = 'win', windows, version = '4.0.0', settings: mine = {}, fresh = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-notchie-'));
  fs.mkdirSync(path.join(dir, 'plugins'));
  fs.cpSync(path.join(__dirname, '..'), path.join(dir, 'plugins/notchie'), { recursive: true });
  if (!fresh) { fs.mkdirSync(path.join(dir, 'data/notchie'), { recursive: true }); fs.writeFileSync(path.join(dir, 'data/notchie/widget.json'), '{"tabHome":false,"cardNews":false,"cardLive":false,"cardShelf":false,"hello":false}'); fs.writeFileSync(path.join(dir, 'data/notchie/layout.json'), '{"pages":[]}'); }
  const w = { did: [], sent: [], windows: [], settings: { ...mine }, logs: [], opened: [], dir, playing: null, phonePlays: null, outputs: [{ id: 'spk', name: 'Speakers', on: true }, { id: 'mon', name: 'Monitor', on: false }], wins: WINS(), desks: ['d1', 'd2', 'd3'].map((id) => ({ id, name: '', on: id === 'd1' })), screens: [{ id: '1', name: 'Left', main: true, x: 0, y: 0, w: 1920, h: 1040 }, { id: '2', name: 'Right', x: 1920, y: 0, w: 1920, h: 1040 }], sound: { volume: 0.5, muted: false }, offer: null };
  const peers = { phone1: { name: 'Pixel', os: 'android' }, pc2: { name: 'Studio', os: 'mac' } };
  const bus = new EventEmitter();
  const back = (id, m) => setImmediate(() => bus.emit(m.t, m, id));
  Object.assign(bus, { connectedIds: () => Object.keys(peers), onPeer() {}, send: (id, m) => {
    w.sent.push({ to: id, ...m });
    if (m.t === T.PHONE_MEDIA_WANT && m.on) back(id, w.phonePlays ? { t: T.PHONE_MEDIA, ...w.phonePlays } : { t: T.PHONE_MEDIA, none: true });
    if (m.t === 'plugin' && m.k === undefined && w.peer) w.peer(m, (x) => back(id, x));
    return true;
  } });
  const helper = w.helper = Object.assign(new EventEmitter(), { asked: [], send: (cmd, a) => w.did.push([cmd, a.paths]), request: async (cmd, a) => {
    helper.asked.push([cmd, a]);
    if (cmd === 'deckMedia') return { playing: w.playing && { ...w.playing, ...(a && a.art ? {} : { art: undefined }) } };
    if (cmd === 'icons') return { icons: a.paths.map((p) => ICONS[p] || '') };
    if (cmd === 'deckMediaCtl') { w.did.push(['media', a.a, a.pos]); return {}; }
    return {};
  } });
  shared('web/pcmedia.js').PcMedia.useHelper((cmd, a) => helper.request(cmd, a)); // as TwinDesk does on Windows
  const settings = { kvm: {}, clipboard: {}, notifs: { receive: true }, audio: {}, files: {}, ui: {}, modules: { off: [] }, rezume: { on: true }, hub: { calls: true, messages: true, media: true, files: true } };
  const act = (n) => (...a) => { w.did.push([n, ...a]); return true; };
  const actions = { getState: () => ({}), notifReply: act('nreply'), rezumeDo: act('rezume'), openMonitor: act('openMonitor'), remoteScreen: act('remoteScreen'), selectPeer: act('selectPeer'), setActivePeer: act('setActivePeer'), sendFiles: act('sendFiles'), sendClipboard: act('sendClipboard') };
  const { Transfers, TransferQueue } = shared('transfers.js');
  const tx = w.tx = new Transfers({ shown: () => false }), queue = new TransferQueue({ tx, drop: { outbox: { all: [] } }, recv: () => [], partials: null });
  const phone = { info: { battery: 80 }, apps: [] };
  const views = { openScreen: act('screen'), openApp: act('app') };
  const deps = { settings, t: (s) => s, actions, helper, goTab: act('page'), discovery: { list: () => [] }, state: () => ({ rezume: { on: true, incoming: w.offer }, files: { transfers: queue.view } }),
    devctl: { byId: new Map([['phone1', { do: act('ctl'), remote: { can: { ring: true, lock: true }, qs: { volume: 0.4, wifi: true, bluetooth: true, data: true, hotspot: false, torch: false, dnd: false, rotate: true, saver: false, ringer: 'normal' } } }], ['pc2', { do: act('ctl2'), remote: { can: { ring: true, volume: true }, volume: 0.6, battery: 55, charging: true } }]]) },
    notifs: w.notifs = { history: [], act: act('nact'), dismiss: (id) => { w.did.push(['ndismiss', id]); w.notifs.history = w.notifs.history.filter((x) => x.id !== id); return true; } }, hub: () => ({}), files: { tx, send: (p) => { w.did.push(['files', p]); if (process.env.NOTCHIE_LOG) console.error(new Error('files').stack); return true; } }, phones: { all: [{ phone, views }], unit: () => ({ phone, views }) }, api: { control: {} } };
  const { PluginServices } = shared('plugin-services.js');
  const services = w.services = new PluginServices({
    system, net: () => host.net, log() {}, windows: () => windows(() => host), electron: { powerMonitor: new EventEmitter(), nativeImage: {}, globalShortcut: { isRegistered: () => false, register: () => true, unregister() {} } }, deps: () => deps,
    deckSys: { mix: async () => [{ name: 'Web', level: 0.8, muted: false }, { name: 'Music', level: 0.5, muted: false }], mixSet: async (o) => w.did.push(['mix', o]), caps: () => ({ mixer: true, audio: true, windows: true, bt: true }), audio: async () => ({ ...w.sound, micVolume: 1, outputs: w.outputs, inputs: [] }), setDefault: async (id) => { w.did.push(['output', id]); for (const o of w.outputs) o.on = o.id === id; },
      wins: async () => w.wins, displays: () => w.screens, frame: async (id, at) => w.did.push(['frame', id, [at.x, at.y, at.w, at.h]]), winOp: async (id, op) => w.did.push(['win', id, op]),
      desks: async () => ({ desks: w.desks.map((d) => ({ ...d })), windows: [{ wid: 51, exe: 'C:\\mail.exe', app: 'Mail', title: 'Drafts', x: 200, y: 100, w: 1100, h: 800, desk: 'd2' }], can: { add: true, move: true } }),
      deskGo: async (id) => { w.did.push(['desk', id]); for (const d of w.desks) d.on = d.id === id; }, deskMove: async (id, to) => w.did.push(['deskmove', id, to]),
      bt: async () => ({ radio: true, devices: [{ id: 'b1', name: 'Studio Buds', connected: !!w.buds, audio: true }, { id: 'b2', name: 'Mouse', connected: true, audio: false }] }), btConnect: async (id, on) => w.did.push(['bt', id, on]), volume: async (v) => { w.did.push(['volume', v.level, v.mute]); if (v.level !== undefined) w.sound.volume = v.level; if (v.mute !== undefined) w.sound.muted = v.mute; } },
  });
  const { PluginHost } = shared('plugin-host.js');
  const host = w.host = new PluginHost({
    system, version, dir: path.join(dir, 'plugins'), dataDir: path.join(dir, 'data'), log: (...s) => w.logs.push(s.join(" ")),
    services: { v2: (c, h) => { const x = services.v2(c, h); return c === 'window' && x ? { ...FOUR(), ...x } : x; }, stopped: (id) => { const x = windows(() => host); if (x.stop) x.stop(id); }, notify() {}, pick: async () => [], open: async (x) => { w.opened.push(x); return true; } },
    store: { settings: () => w.settings, saveSettings: (_id, v) => { w.settings = v; }, secret: () => '', saveSecret() {} },
  });
  host.attach({ hub: { bus, peers: () => Object.entries(peers).map(([id, p]) => ({ id, ...p })) } });
  // Somebody presses play here: Windows' helper says something changed, and TwinDesk reads it.
  w.play = (x) => { w.playing = x; helper.emit('event', 'sys', { who: 'media' }); };
  w.phonePlay = (x) => { w.phonePlays = x; bus.emit(T.PHONE_MEDIA, { t: T.PHONE_MEDIA, ...x }, 'phone1'); };
  w.notice = (x) => { w.notifs.history = [{ from: 'phone1', at: Date.now(), ...x }, ...w.notifs.history]; bus.emit(T.NOTIF, { t: T.NOTIF, ...x }, 'phone1'); };
  w.rezume = (o) => { w.offer = o; shared('rezume.js').heard.emit('offer', o); };
  w.full = (on) => helper.emit('event', 'sys', { who: 'fullscreen', on });
  w.inside = () => require(path.join(dir, 'plugins/notchie/main.js')).inside;
  w.call = async (op, a) => { const r = await host.call('notchie', op, a); if (!r.ok) throw new Error(r.error); return r.value; };
  w.done = () => { host.stopAll(); services.stop(); fs.rmSync(dir, { recursive: true, force: true }); };
  return w;
}

const SONG = { app: 'Music', title: 'Paper Lanterns', artist: 'The Night Ferry', album: 'Harbour', state: 'playing', position: 42, duration: 214, art: COVER };
const SONG2 = { app: 'Music', title: 'A very long title about the road to the mountains in the rain', artist: 'Ada North', album: 'Trails', state: 'playing', position: 3, duration: 188, art: COVER2 };
module.exports = { setup, APP, T, SONG, SONG2, COVER, COVER2, tick };
