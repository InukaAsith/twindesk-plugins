// TwinDesk plugins. GPL-3.0, see LICENSE.
// The app's end of the pipe: listens while the plugin is on and the command is set up, answers what CALLS lists and
// nothing else. No timers of its own while nobody is connected.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const W = require('./wire.js');

const MAX_CLIENTS = 16;
const HELLO_MS = 5000;
const LINK = 'link.json';

// name → [the capability it needs, the function]
const at = (obj, dotted) => { let on = obj; const parts = dotted.split('.'); for (const p of parts.slice(0, -1)) on = on[p]; return (...a) => on[parts[parts.length - 1]](...a); };
const CONTROL = ['list', 'get', 'set', 'layout.get', 'layout.set', 'layout.map', 'layout.move', 'audio.get', 'kvm.get', 'kvm.home', 'kvm.to', 'kvm.locked', 'kvm.lock',
  'devices', 'connect', 'disconnect', 'monitors', 'share.get', 'share.start', 'share.stop', 'plugins.list', 'plugins.set', 'send', 'clipboard.get', 'clipboard.set', 'clipboard.send'];

function calls(ctx) {
  const out = new Map();
  for (const n of CONTROL) out.set(n, ['control', (...a) => at(ctx.control, n)(...a)]);
  for (const n of ['catalog', 'run']) out.set(`actions.${n}`, ['actions', (...a) => ctx.actions[n](...a)]);
  for (const n of ['ring', 'lock']) out.set(`phone.${n}`, ['phone', (...a) => ctx.phone[n](...a)]);
  out.set('events.names', ['events', () => (typeof ctx.events.names === 'function' ? ctx.events.names() : ctx.events.names)]);
  out.set('notify', ['notify', (title, body) => { ctx.notify(String(title).slice(0, 200), String(body || '').slice(0, 1000)); return true; }]);
  out.set('info', ['control', () => ({ running: true, version: ctx.system.version, os: ctx.system.os, multi: !!ctx.system.mesh, name: ctx.system.name(), id: ctx.system.id(), cli: ctx.version, pid: process.pid })]);
  return out;
}

// Where it listens. A Unix socket's path is short (104 letters on a Mac): a long data folder gets one of its own in the
// temp folder, which only this user can open.
function place(dir, id) {
  if (process.platform === 'win32') return { address: `\\\\.\\pipe\\twindesk-cli-${id}`, made: '' };
  const here = path.join(dir, 'cli.sock');
  if (Buffer.byteLength(here) < 100) return { address: here, made: '' };
  const made = fs.mkdtempSync(path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'td-cli-'));
  fs.chmodSync(made, 0o700);
  return { address: path.join(made, 'cli.sock'), made };
}

function serve(ctx, dir) {
  const key = crypto.randomBytes(32).toString('hex');
  const { address, made } = place(dir, crypto.randomBytes(12).toString('hex'));
  const link = path.join(dir, LINK);
  const table = calls(ctx);
  const clients = new Set();
  let closed = false;

  const server = net.createServer((s) => {
    if (closed || clients.size >= MAX_CLIENTS) return s.destroy();
    clients.add(s);
    const mine = W.nonce();
    const offs = [];
    let theirs = '', known = false;
    const end = () => s.destroy();
    const timer = setTimeout(end, HELLO_MS); // says hello, or goes
    s.on('error', () => {});
    s.on('close', () => { clearTimeout(timer); clients.delete(s); for (const off of offs.splice(0)) { try { off(); } catch (_) { /* gone */ } } });
    W.lines(s, {
      limit: () => (known ? W.MAX_LINE : W.MAX_HELLO), bad: end,
      on: (m) => {
        if (!theirs) {
          if (m.hello !== 1 || !W.isNonce(m.n)) return end();
          theirs = m.n;
          return W.say(s, { n: mine, proof: W.proof(key, 'app', theirs, mine) });
        }
        if (!known) {
          if (!W.same(m.proof, W.proof(key, 'command', theirs, mine))) return end();
          known = true;
          return clearTimeout(timer);
        }
        if (!Number.isInteger(m.q)) return end();
        answer(m, s, offs).then((value) => W.say(s, { q: m.q, value: value === undefined ? null : value }), (e) => W.say(s, { q: m.q, error: String((e && e.message) || e).slice(0, 500) }));
      },
    });
  });

  async function answer(m, s, offs) {
    if (Array.isArray(m.watch)) {
      if (!ctx.can('events')) throw new Error('TwinDesk CLI wasn’t allowed Events');
      if (offs.length) throw new Error('Already watching');
      for (const name of m.watch.slice(0, 40)) {
        // A terminal that stopped reading isn't kept fed.
        const off = ctx.events.on(String(name), (d) => { if (s.writableLength > W.MAX_LINE) s.destroy(); else if (!s.destroyed) W.say(s, { event: String(name), d }); });
        if (typeof off === 'function') offs.push(off);
      }
      return true;
    }
    const c = table.get(m.call);
    if (!c) throw new Error('Not something it does');
    if (!ctx.can(c[0])) throw new Error(`TwinDesk CLI wasn’t allowed ${c[0]}`);
    return c[1](...(Array.isArray(m.args) ? m.args.slice(0, 8) : []));
  }

  const tidy = () => {
    try { if (JSON.parse(fs.readFileSync(link, 'utf8')).address === address) fs.rmSync(link, { force: true }); } catch (_) { /* not there */ }
    if (process.platform !== 'win32') { try { fs.rmSync(address, { force: true }); if (made) fs.rmdirSync(made); } catch (_) { /* gone */ } }
  };

  const ready = new Promise((resolve, reject) => {
    server.on('error', (e) => { tidy(); reject(e); });
    if (process.platform !== 'win32') fs.rmSync(address, { force: true }); // left by a crash; the folder is ours alone
    server.listen(address, () => {
      if (closed) return resolve(false);
      if (process.platform !== 'win32') fs.chmodSync(address, 0o600);
      const tmp = `${link}.${process.pid}.tmp`;
      fs.rmSync(tmp, { force: true });
      fs.writeFileSync(tmp, JSON.stringify({ address, key, pid: process.pid }), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, link);
      resolve(true);
    });
  });
  ready.catch(() => {});

  // The last answers go out first: `plugins off twindesk-cli` is one that stops it.
  const stop = () => {
    if (closed) return;
    closed = true;
    tidy();
    server.close();
    for (const s of clients) { s.end(); const t = setTimeout(() => s.destroy(), 500); t.unref(); }
  };
  return { ready, stop, address, clients };
}

module.exports = { serve, LINK, CONTROL };
