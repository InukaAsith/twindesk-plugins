// TwinDesk plugins. GPL-3.0, see LICENSE.
// For the tests: TwinDesk's real plugin host (TWINDESK_APP: a checkout of the app), made-up phones and a pretend
// OpenSkydive. The real OpenSkydive is never called: the pretend one listens on a port of its own.
'use strict';

const { EventEmitter } = require('events');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const APP = [process.env.TWINDESK_APP, path.join(__dirname, '../../../../TwinDesk')].filter(Boolean).find((d) => fs.existsSync(path.join(d, 'shared/plugin-phone.js')));
if (!APP) { console.log('Set TWINDESK_APP to a checkout of TwinDesk'); process.exit(1); }
const { PluginHost } = require(path.join(APP, 'shared/plugin-host.js'));
const { PluginServices } = require(path.join(APP, 'shared/plugin-services.js'));
const { T } = require(path.join(APP, 'shared/plugin-model.js'));

const SRC = process.env.PLUGIN_DIR || path.join(__dirname, '..');
const KEY = 'test-key-0123456789abcdef';
const APPS = [{ id: 'com.apple.calculator', name: 'Calculator' }, { id: 'com.apple.TextEdit', name: 'TextEdit' }];
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what = 'condition', ms = 3000) {
  for (const end = Date.now() + ms; ;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`waited too long for ${what}`);
    await tick(5);
  }
}

// ---- the pretend OpenSkydive ----
async function pretend() {
  const e = { key: KEY, run: null, busy: false, noModel: false, seen: [], approvals: [], stops: [], nextRun: 1, n: 0 };
  e.server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const b = body ? JSON.parse(body) : {};
      e.seen.push({ method: req.method, path: url.pathname, auth: req.headers.authorization || '', body: b });
      const send = (status, j) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (url.pathname === '/health') return send(200, { name: 'openskydive', model: 'reader-1', provider: 'local', models: { agent: { model: 'attached-agent', provider: 'mcp' } }, agent: { provider: 'test' }, decider: { providers: [{ name: 'test', model: 'pretend-1' }] } });
      if (req.headers.authorization !== `Bearer ${e.key}`) return send(401, { ok: false });
      if (url.pathname === '/agent/task' && req.method === 'POST') {
        if (e.busy) return send(409, { error: 'busy', run_id: 'other' });
        if (e.noModel) return send(503, { error: 'no planner', reason: 'no_planner' });
        e.run = { id: `run-${e.nextRun++}`, state: 'running', text: null, apps: b.apps, pending: [], steps: [] };
        return send(200, { run_id: e.run.id });
      }
      const r = e.run;
      if (url.pathname === '/agent/task') {
        if (!r || r.id !== url.searchParams.get('run_id')) return send(404, {});
        return send(200, { run_id: r.id, state: r.state, text: r.text, apps: r.apps, pending: r.pending, steps: r.steps });
      }
      if (url.pathname === '/agent/task/approve') {
        const i = r ? r.pending.findIndex((p) => p.approval_id === b.approval_id) : -1;
        if (i < 0) return send(404, {});
        const [p] = r.pending.splice(i, 1);
        e.approvals.push({ id: b.approval_id, allow: b.allow });
        r.steps.push({ name: p.name, state: b.allow ? 'done' : 'failed' });
        return send(200, b);
      }
      if (url.pathname === '/agent/stop') {
        e.stops.push(b.run_id);
        if (r) { r.state = 'stopped'; r.pending = []; }
        return send(200, { ok: true });
      }
      return send(404, {});
    });
  });
  await new Promise((r) => e.server.listen(0, '127.0.0.1', r));
  e.port = e.server.address().port;
  e.ask = (name, args = {}, extra = {}) => {
    const p = { approval_id: `a${++e.n}`, name, args: { app: 'com.apple.calculator', ...args }, app: args.app || 'com.apple.calculator', target: null, secure_field: false, ...extra };
    e.run.pending.push(p);
    return p.approval_id;
  };
  e.close = () => new Promise((r) => { e.server.closeAllConnections(); e.server.close(r); });
  return e;
}

// ---- TwinDesk with its phones ----
async function world(o = {}) {
  const engine = await pretend();
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'td-phone-')));
  const w = { engine, tmp, sent: [], logs: [], clip: '', locked: 'active', identity: { pids: '100', parent: '50', signed: true }, q: 0 };
  const dir = path.join(tmp, 'plugins'), here = path.join(dir, 'openskydive-control');
  fs.cpSync(SRC, here, { recursive: true, filter: (s) => path.basename(s) !== 'test' });
  // The host calls activate(ctx) only, so the test's stand-ins are put in by a file in front.
  fs.renameSync(path.join(here, 'main.js'), path.join(here, 'main.real.js'));
  fs.writeFileSync(path.join(here, 'main.js'), "exports.activate = (ctx) => require('./main.real.js').activate(ctx, global.__deps);\n");

  // What the real lsof, ps and codesign would say of the listener.
  w.launchKey = '';
  w.exec = async (file, args) => {
    const id = w.identity;
    if (file.endsWith('launchctl')) return args.join(' ') === 'getenv OPENSKYDIVE_TOKEN' ? `${w.launchKey}\n` : '';
    if (file.endsWith('lsof')) { if (w.onCheck) w.onCheck(); if (!id.pids) throw new Error('nothing listens'); return `${id.pids}\n`; }
    if (file.endsWith('ps')) return ` ${id.parent}\n`;
    const who = args[args.length - 1];
    if (!id.signed || (id.signed === 'child' && who !== id.pids) || (id.signed === 'parent' && who !== id.parent)) throw new Error('not signed');
    return '';
  };
  global.__deps = { exec: o.realExec ? undefined : w.exec, listApps: async () => { if (w.hold) { const h = w.hold; w.hold = null; await h; } return APPS; }, voicePort: 1, poll: o.poll || 10, wait: o.wait || 4000, grace: o.grace || 250 };

  w.phones = [{ id: 'ph1', name: 'S26', os: 'android' }, { id: 'ph2', name: 'Tablet', os: 'android' }];
  const types = new Map();
  w.say = (from, m) => { for (const fn of types.get(m.t) || []) fn(m, from); };
  const bus = {
    connectedIds: () => w.phones.map((p) => p.id),
    send: (id, m) => { w.sent.push({ to: id, m: JSON.parse(JSON.stringify(m)) }); return w.phones.some((p) => p.id === id); },
    on: (type, fn) => { if (!types.has(type)) types.set(type, []); types.get(type).push(fn); },
    onPeer() {},
  };
  const power = w.power = Object.assign(new EventEmitter(), { getSystemIdleState: () => w.locked });
  const services = new PluginServices({
    system: 'mac', net: () => host.net, log: () => {}, windows: () => ({}), deps: () => ({ t: (s) => s, settings: {} }),
    electron: { clipboard: { readText: async () => w.clip, writeText: (t) => { w.clip = t; } }, powerMonitor: power, globalShortcut: {} },
  });
  const kept = {}, secrets = w.secrets = o.noKey ? {} : { key: KEY };
  const host = w.host = new PluginHost({
    system: o.system || 'mac', version: '3.6.3', dir, dataDir: path.join(tmp, 'data'), log: (...s) => w.logs.push(s.join(' ')),
    services: {
      v2: (c, h) => services.v2(c, h), stopped() {}, name: () => 'My Mac', id: () => 'me', language: () => 'en',
      clipboard: { read: async () => w.clip, write: (t) => { w.clip = t; } },
    },
    store: { settings: (id) => kept[id], saveSettings: (id, v) => { kept[id] = v; }, secret: (_id, k) => secrets[k] || '', saveSecret: (_id, k, t) => { secrets[k] = t; } },
  });
  host.attach({ hub: { bus, peers: () => w.phones } });
  const r = host.run('openskydive-control');
  if (!r.ok) throw new Error(r.error);
  await tick();
  w.set = async (x) => { host.setSettings('openskydive-control', x); await tick(); };
  w.macOp = (op) => host.call('openskydive-control', op, {});
  w.macPage = () => host.view('openskydive-control').cards; // as TwinDesk draws it

  // A phone's page calls an op → its value, or throws.
  w.call = async (dev, op, a) => {
    const q = ++w.q;
    w.say(dev, { t: T.PHONE, k: 'call', p: 'openskydive-control', q, op, a });
    const got = await until(() => w.sent.find((s) => s.to === dev && s.m.k === 'a' && s.m.q === q), `answer to ${op}`);
    if (got.m.e) throw new Error(got.m.e);
    return got.m.d;
  };
  w.open = async (dev) => { w.say(dev, { t: T.PHONE, k: 'open', p: 'openskydive-control' }); await tick(); };
  w.close = (dev) => w.say(dev, { t: T.PHONE, k: 'close', p: 'openskydive-control' });
  w.state = (dev) => { const m = w.sent.filter((s) => s.to === dev && s.m.k === 'state').pop(); return m && m.m.s; };
  w.asks = (dev = 'ph1') => w.sent.filter((s) => s.to === dev && s.m.k === 'ask').map((s) => s.m);
  w.press = (dev, i, ok) => w.say(dev, { t: T.PHONE, k: 'asked', p: 'openskydive-control', i, ok });
  w.start = async (dev = 'ph1', apps = ['com.apple.calculator'], instruction = 'add two numbers') => w.call(dev, 'start', { instruction, apps });
  // Starts a job with the page closed and gives the notification for one step.
  w.step = async (name, args, extra) => {
    const before = w.asks().length;
    const id = engine.ask(name, args, extra);
    const m = await until(() => w.asks()[before], `a question for ${name}`);
    return { id, m };
  };
  w.history = () => { try { return fs.readFileSync(path.join(tmp, 'data/openskydive-control/history.json'), 'utf8'); } catch { return ''; } };
  w.end = async () => { host.stopAll(); services.stop(); await tick(30); await engine.close(); fs.rmSync(tmp, { recursive: true, force: true }); };
  await w.set(o.settings || { on: true, port: engine.port });
  return w;
}

module.exports = { world, until, tick, KEY, APPS, SRC, T };
