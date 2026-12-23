#!/usr/bin/env node
// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents over stdio: for an agent that starts its MCP servers as programs. It passes each message on to TwinDesk's
// own server on this computer (lib/mcp.js) and the answers back, and decides nothing itself.
//
//   bridge.js [--name "Claude Desktop"] [--data <folder>]
//   TWINDESK_TOKEN  the agent's key. Without it the bridge makes one and keeps it in <data>/keys, and TwinDesk asks the
//                   person whether to add this agent, if they let agents ask.
//
// Needs only Node (14 or later): TwinDesk's own program is one, with ELECTRON_RUN_AS_NODE=1.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] || '' : ''; };
const DATA = arg('--data') || path.join(__dirname, '..', '..', 'plugin-data', 'ai-agents');
const NAME = (arg('--name') || 'An agent').slice(0, 40);
const LINE_MAX = 1024 * 1024;
const START_MS = 20000; // agents often start before TwinDesk does
const PV = 'io.modelcontextprotocol/protocolVersion';
const FAILED = 1500; // outside the codes JSON-RPC and MCP keep for themselves

const say = (m) => { process.stdout.write(`${JSON.stringify(m)}\n`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (v) => (/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/.test(v) && !/^=\?base64\?.*\?=$/.test(v) ? v : `=?base64?${Buffer.from(v).toString('base64')}?=`);

function key() {
  if (process.env.TWINDESK_TOKEN) return process.env.TWINDESK_TOKEN.trim();
  const dir = path.join(DATA, 'keys'), file = path.join(dir, `${crypto.createHash('sha256').update(NAME).digest('hex').slice(0, 16)}.key`);
  try { return fs.readFileSync(file, 'utf8').trim(); } catch (_) { /* the first time */ }
  const k = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.writeFileSync(file, k, { mode: 0o600, flag: 'wx' }); return k; } catch (_) { return fs.readFileSync(file, 'utf8').trim(); } // another window was first
}

// ---- where TwinDesk is ----

let at = null; // {port, key}, once it has proved to be TwinDesk
const where = () => { try { const v = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); return Number.isInteger(v.port) && typeof v.key === 'string' ? v : null; } catch (_) { return null; } };
// The key goes to nobody who can't show that they know what TwinDesk wrote in its own folder.
const proved = (v) => new Promise((resolve) => {
  const nonce = crypto.randomBytes(16).toString('hex');
  const req = http.get({ host: '127.0.0.1', port: v.port, path: `/hello?n=${nonce}`, timeout: 3000 }, (res) => {
    let s = '';
    res.on('data', (d) => { s += d; if (s.length > 1000) req.destroy(); });
    res.on('end', () => { let p = ''; try { p = JSON.parse(s).proof; } catch (_) { /* not it */ } resolve(p === crypto.createHmac('sha256', v.key).update(`twindesk-agents ${nonce}`).digest('hex')); });
    res.on('error', () => resolve(false));
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => resolve(false));
});
async function find(ms) {
  for (const until = Date.now() + ms; ;) {
    const v = where();
    if (v && at && v.port === at.port && v.key === at.key) return at;
    if (v && await proved(v)) { at = v; return at; }
    if (Date.now() >= until) return null;
    await sleep(500);
  }
}

// ---- one message there, its answers back ----

let session = '', version = ''; // of an agent that begins with initialize
const open = new Map(); // request id → its connection

function headers(msg) {
  const h = { Authorization: `Bearer ${KEY}`, Accept: 'application/json, text/event-stream', 'X-TwinDesk-Agent': encodeURIComponent(NAME) };
  const meta = (msg && msg.params && msg.params._meta) || {};
  if (typeof meta[PV] === 'string') {
    h['MCP-Protocol-Version'] = meta[PV];
    h['Mcp-Method'] = String(msg.method);
    const name = msg.method === 'resources/read' ? msg.params.uri : msg.params.name;
    if (typeof name === 'string' && name) h['Mcp-Name'] = b64(name);
  } else {
    if (session) h['Mcp-Session-Id'] = session;
    if (version) h['MCP-Protocol-Version'] = version;
  }
  return h;
}

// The messages of a stream, one by one.
function events(res, fn) {
  let buf = '';
  res.setEncoding('utf8');
  res.on('data', (d) => {
    buf += d;
    for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
      const data = buf.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      buf = buf.slice(i + 2);
      if (data) { try { fn(JSON.parse(data)); } catch (_) { /* not ours */ } }
    }
  });
}

function send(msg) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(msg));
    let answered = false;
    const got = (m) => {
      if (msg.id !== undefined && m && m.id === msg.id && ('result' in m || 'error' in m)) {
        answered = true;
        if (msg.method === 'initialize' && m.result) version = m.result.protocolVersion;
      }
      say(m);
    };
    const req = http.request({ host: '127.0.0.1', port: at.port, path: '/mcp', method: 'POST', headers: { ...headers(msg), 'Content-Type': 'application/json', 'Content-Length': body.length } }, (res) => {
      if (msg.method === 'initialize' && res.headers['mcp-session-id']) session = res.headers['mcp-session-id'];
      const ended = () => { open.delete(msg.id); if (msg.id === undefined || answered || req.cancelled) resolve(); else reject(new Error('TwinDesk closed the connection')); };
      res.on('close', ended);
      res.on('error', () => {});
      if (/event-stream/.test(res.headers['content-type'] || '')) return events(res, got);
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; });
      res.on('end', () => {
        if (!s || msg.id === undefined) return;
        let m = null;
        try { m = JSON.parse(s); } catch (_) { return; }
        got(m.id === undefined ? { ...m, id: msg.id } : m); // refused at the door: the answer to this one all the same
      });
      return undefined;
    });
    if (msg.id !== undefined) open.set(msg.id, req);
    req.on('error', (e) => { open.delete(msg.id); if (req.cancelled) resolve(); else reject(e); });
    req.end(body);
  });
}

async function pass(msg) {
  for (let i = 0; ; i++) {
    const v = await find(msg.method === 'initialize' || msg.method === 'server/discover' ? START_MS : 3000);
    try {
      if (!v) throw new Error('TwinDesk isn’t running on this computer, or AI agents is off in it. Ask the person to open TwinDesk and switch it on.');
      return await send(msg);
    } catch (e) {
      if (e.code === 'ECONNREFUSED' && i < 2) { at = null; continue; } // it started again, on another port maybe
      if (msg.id !== undefined) say({ jsonrpc: '2.0', id: msg.id, error: { code: FAILED, message: e.message } });
      return undefined;
    }
  }
}

// ---- news from TwinDesk, for an agent that begins with initialize (others ask for it themselves) ----

let listening = false, tries = 0;
async function listen() {
  if (listening) return;
  listening = true;
  const v = await find(0);
  const again = () => { listening = false; if (where() && tries < 5) { tries += 1; setTimeout(listen, 2000 * tries).unref(); } }; // else the folder says when it's back
  if (!v) return again();
  const req = http.get({ host: '127.0.0.1', port: v.port, path: '/mcp', headers: { ...headers(null), Accept: 'text/event-stream' } }, (res) => {
    if (res.statusCode !== 200) { res.resume(); listening = false; return; }
    if (tries) for (const what of ['tools', 'resources']) say({ jsonrpc: '2.0', method: `notifications/${what}/list_changed` }); // it was away: things may have changed
    tries = 0;
    events(res, say);
    res.on('error', () => {});
    res.on('close', () => { tries = 1; again(); });
  });
  req.on('error', again);
  return undefined;
}
function watch() {
  try { const w = fs.watch(DATA, (_e, f) => { if (f === 'server.json' && where()) { tries = Math.max(1, Math.min(tries, 1)); setTimeout(listen, 300).unref(); } }); w.on('error', () => {}); w.unref(); } catch (_) { /* no folder yet: only its answers */ }
}

// ---- the agent ----

function take(text) {
  if (!text.trim()) return;
  let msg;
  try { msg = JSON.parse(text); } catch (_) { say({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }); return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.method === 'notifications/cancelled') { // closing its connection says it, in every version
    const id = msg.params && msg.params.requestId, req = open.get(id);
    if (req) { req.cancelled = true; open.delete(id); req.destroy(); }
    return;
  }
  if (msg.method === 'notifications/initialized') { listen(); watch(); }
  pass(msg);
}

const KEY = key();
let left = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  left += d;
  const lines = left.split('\n');
  left = lines.pop();
  for (const l of lines) take(l);
  if (left.length > LINE_MAX) { left = ''; say({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Too large' } }); }
});
process.stdin.on('end', () => process.exit(0));
process.stdout.on('error', () => process.exit(0));
