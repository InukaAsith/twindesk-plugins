// TwinDesk plugins. GPL-3.0, see LICENSE.
// What the tests share: the plugin in TwinDesk's own plugin host, kept to this computer (127.0.0.1, random ports, no
// multicast), and a client that speaks the protocol by hand, from its specification, with none of the plugin's code.
// TwinDesk's source: TWINDESK_APP, or a checkout next to this one.
'use strict';

const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

const PLUGIN = path.join(__dirname, '..');
const APP = [process.env.TWINDESK_APP, path.resolve(PLUGIN, '../../../app-localsend'), path.resolve(PLUGIN, '../../../TwinDesk')].find((p) => p && fs.existsSync(path.join(p, 'shared/plugin-host.js')));
if (!APP) { console.log('no TwinDesk source (TWINDESK_APP): not run'); process.exit(0); }
const { PluginHost } = require(path.join(APP, 'shared/plugin-host.js'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-localsend-'));
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`never: ${what}`); await tick(); } }
const freeUdp = () => new Promise((r) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

let n = 0;
// One computer with the plugin on. net: over the loopback one below.
async function computer(name, { settings = {}, net = {}, udp = {} } = {}) {
  const root = path.join(tmp, `${++n}`);
  const dir = path.join(root, 'plugins/localsend');
  const inbox = path.join(root, 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(inbox);
  fs.copyFileSync(path.join(PLUGIN, 'twindesk-plugin.json'), path.join(dir, 'twindesk-plugin.json'));
  fs.writeFileSync(path.join(dir, 'main.js'), `exports.activate = (ctx) => require(${JSON.stringify(path.join(PLUGIN, 'lib/app.js'))}).start(ctx, globalThis.lsNet[${n}]);`);
  const pc = {
    name, inbox, root, windows: [], notes: [], opened: [], pick: [], clip: '', kept: { port: 53317, ...settings }, secrets: {}, logs: [], pushes: 0,
    udpPort: udp.port || await freeUdp(),
  };
  (globalThis.lsNet ||= {})[n] = {
    bind: '127.0.0.1', ports: () => [0], share: '127.0.0.1', guard: 0,
    udp: { bind: '127.0.0.1', port: pc.udpPort, group: '127.0.0.1', to: udp.to || pc.udpPort, nets: () => [{ address: '127.0.0.1', netmask: '255.255.255.255' }] }, ...net,
  };
  pc.host = new PluginHost({
    system: 'win', version: '3.4.0', dir: path.join(root, 'plugins'), dataDir: path.join(root, 'data'), push: () => { pc.pushes++; }, log: (s) => pc.logs.push(s),
    store: { settings: () => pc.kept, saveSettings: (_i, v) => { pc.kept = v; }, secret: (_i, k) => pc.secrets[k] || '', saveSecret: (_i, k, v) => { pc.secrets[k] = v; } },
    services: {
      name: () => name, notify: (t, b) => pc.notes.push(`${t}: ${b}`), open: (t) => pc.opened.push(t), pick: async () => pc.pick, received: () => inbox,
      clipboard: { read: async () => pc.clip, write: (t) => { pc.clip = t; } },
      v2: (cap) => (cap === 'window' ? { open: () => { const on = {}; const w = { open: true, on: (k, fn) => { on[k] = fn; }, close: () => { if (w.open) { w.open = false; if (on.closed) on.closed(); } } }; pc.windows.push(w); return w; } } : null),
    },
  });
  const r = pc.host.run('localsend');
  if (!r.ok) throw new Error(r.error);
  pc.call = async (op, args) => { const x = await pc.host.call('localsend', op, args); if (!x.ok) throw new Error(x.error); return x.value; };
  pc.page = () => { const x = pc.host.surface('localsend', 'page', 'main'); if (!x.cards.length) throw new Error(`empty page: ${pc.logs.slice(-3)}`); return x.cards; };
  pc.card = (t) => pc.page().find((c) => c.title.startsWith(t));
  pc.row = (t, label) => { const c = pc.card(t); return c && [...c.rows, ...(c.list || [])].find((x) => x.label.startsWith(label)); };
  pc.set = (k, v) => pc.host.setSettings('localsend', { [k]: v });
  pc.asked = () => until(() => pc.host.stateOf('localsend'), `${name} is asked`);
  pc.port = async () => Number(/port (\d+)/.exec((await until(() => pc.row('Receive', 'This computer'), `${name} listens`)).value.text)[1]);
  pc.files = () => fs.readdirSync(inbox, { recursive: true }).map((f) => f.replace(/\\/g, '/')).sort();
  pc.history = () => ((pc.card('History') || {}).list || []).map((h) => `${h.label.split(',')[0]} | ${h.hint} | ${h.value.text}`);
  pc.stop = () => pc.host.stopAll();
  return pc;
}

// ---- a LocalSend device by hand ----
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const info = (x = {}) => ({ alias: 'Hand', version: '2.1', deviceModel: null, deviceType: 'mobile', fingerprint: 'hand', port: 1, protocol: 'https', download: false, ...x });
const file = (id, name, body, x = {}) => ({ id, fileName: name, size: Buffer.byteLength(body), fileType: 'application/octet-stream', sha256: null, preview: null, ...x });
// → {status, json}; hold: send only this many bytes, then return the request
function raw(port, method, url, body, { headers = {}, hold } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.isBuffer(body) || typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
    const req = https.request({ host: '127.0.0.1', port, method, path: url, rejectUnauthorized: false, agent: false, headers: { ...(data ? { 'Content-Length': data.length } : {}), ...headers } }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('error', reject);
      res.on('end', () => { let json = null; const text = Buffer.concat(parts).toString(); try { json = JSON.parse(text); } catch (_) { /* none */ } resolve({ status: res.statusCode, json, text, cert: '' }); });
    });
    req.on('error', reject);
    if (hold !== undefined) { req.write(data.subarray(0, hold), () => setTimeout(() => resolve({ req }), 50)); req.on('error', () => {}); } else req.end(data || undefined);
  });
}
const prepare = (port, files, { q = '', who, v1 } = {}) => raw(port, 'POST', v1 ? `/api/localsend/v1/send-request${q}` : `/api/localsend/v2/prepare-upload${q}`, { info: who || info(), files: Object.fromEntries(files.map((f) => [f.id, f])) });
const upload = (port, s, id, body, o) => raw(port, 'POST', `/api/localsend/v2/upload?sessionId=${s.sessionId}&fileId=${encodeURIComponent(id)}&token=${s.files[id]}`, body, o);

const done = () => { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); };
module.exports = { APP, tmp, tick, until, freeUdp, computer, sha, info, file, raw, prepare, upload, done };
