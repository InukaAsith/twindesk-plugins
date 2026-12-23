// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: the MCP server (Model Context Protocol, https://modelcontextprotocol.io/specification/2026-07-28), Streamable
// HTTP on this computer's own address only. It speaks the current version, where every request stands alone and carries its
// version in _meta, and the ones before it that begin with initialize, which many agents still use. It knows nothing of
// devices or permissions: that's lib/tools.js, given as `app`.
//
//   new Server({version, name, app, after(ms, fn), every(ms, fn), log})
//     app.who(hash, name) → a caller {key, id} | null      whose key this is (lib/agents.js, or one asking to be added)
//     app.info(caller), tools(caller), call(caller, name, args, o), resources(caller), read(caller, uri, o)
//   start(port) → the port it got;  stop();  changed(key, what: 'tools' | 'resources');  cut(id, reason) ends an agent's calls
//   proof(key, nonce): how the stdio bridge knows this is TwinDesk and not another program on its port
'use strict';

const crypto = require('crypto');
const http = require('http');
const { TOKEN, sha } = require('./agents.js');

const NOW = '2026-07-28';
const BEFORE = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']; // with initialize
const VERSIONS = [NOW, ...BEFORE];
const PV = 'io.modelcontextprotocol/protocolVersion', CAPS = 'io.modelcontextprotocol/clientCapabilities', INFO = 'io.modelcontextprotocol/serverInfo', SUB = 'io.modelcontextprotocol/subscriptionId';
const BODY_MAX = 1024 * 1024;
const RUNNING_MAX = 8, STREAMS_MAX = 6; // per agent
const RATE = 120, RATE_MS = 60000; // requests a minute, per agent
const BAD_MAX = 20; // wrong keys a minute, all together, before they are told to wait
const STREAM_AFTER = 1500; // a call that takes longer answers as a stream, so that nobody gives up on it
const ALIVE_MS = 15000, QUIET_MS = 120000;
const E = { PARSE: -32700, REQUEST: -32600, METHOD: -32601, PARAMS: -32602, INTERNAL: -32603, HEADERS: -32020, VERSION: -32022 };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => (typeof v === 'string' && v.length <= 200) || Number.isSafeInteger(v);
class Rpc extends Error { constructor(code, text, status = 400, data) { super(text); Object.assign(this, { code, status, data }); } }
const proof = (key, nonce) => crypto.createHmac('sha256', key).update(`twindesk-agents ${nonce}`).digest('hex');
const plainHeader = (v) => { const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(v); return m ? Buffer.from(m[1], 'base64').toString('utf8') : v; };

class Server {
  constructor(o) {
    Object.assign(this, o);
    this.key = crypto.randomBytes(32).toString('hex');
    this.running = new Map(); // a call → {id, session, rpc, stop}
    this.streams = new Set(); // what's open for news: {key, res, id?, want}
    this.rate = new Map();
    this.bad = { at: 0, n: 0 };
  }

  start(port) {
    return new Promise((resolve, reject) => {
      const s = http.createServer({ maxHeaderSize: 16384, headersTimeout: 10000, requestTimeout: 30000, keepAliveTimeout: 30000 }, (req, res) => {
        this.request(req, res).catch((e) => { this.log(`request: ${e && e.message}`); if (!res.headersSent) this.error(res, null, new Rpc(E.INTERNAL, 'Something went wrong in TwinDesk', 500)); else res.end(); });
      });
      s.maxConnections = 100;
      s.on('clientError', (_e, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); });
      s.once('error', reject);
      s.listen({ port, host: '127.0.0.1', exclusive: true }, () => { s.removeListener('error', reject); s.on('error', (e) => this.log(e.message)); this.http = s; this.port = s.address().port; resolve(this.port); });
    });
  }

  stop() {
    for (const c of [...this.running.values()]) c.stop.abort('off');
    for (const s of [...this.streams]) this.close(s);
    if (this.http) { this.http.close(); this.http.closeAllConnections(); this.http = null; }
    this.rate.clear();
  }

  // ---- the door ----

  // A page in a browser can reach 127.0.0.1, also under a name of its own (DNS rebinding): it's known by its Host or Origin.
  local(req) {
    const own = [`127.0.0.1:${this.port}`, `localhost:${this.port}`];
    if (!own.includes(String(req.headers.host || '').toLowerCase())) return false;
    const { origin } = req.headers;
    return origin === undefined || own.some((h) => origin.toLowerCase() === `http://${h}`);
  }

  // Counts, and says when it's too many.
  over(id) {
    const t = Date.now();
    let r = this.rate.get(id);
    if (!r || t - r.at >= RATE_MS) this.rate.set(id, r = { at: t, n: 0 });
    r.n += 1;
    return r.n > RATE;
  }

  async request(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!this.local(req)) return this.error(res, null, new Rpc(E.REQUEST, 'Only programs on this computer may use this', 403));
    const [url, query] = String(req.url).split('?');
    if (url === '/hello' && req.method === 'GET') {
      const nonce = /^n=([0-9a-f]{32,64})$/.exec(query || '');
      return nonce ? this.json(res, 200, { proof: proof(this.key, nonce[1]) }) : this.json(res, 400, {});
    }
    if (url !== '/mcp') return this.json(res, 404, { error: 'The address is /mcp' });

    const auth = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
    const caller = auth && TOKEN.test(auth[1]) ? this.app.who(sha(auth[1]), String(req.headers['x-twindesk-agent'] || '').slice(0, 300)) : null;
    if (!caller) {
      const t = Date.now();
      if (t - this.bad.at > 60000) this.bad = { at: t, n: 0 };
      this.bad.n += 1;
      if (this.bad.n > BAD_MAX) { res.setHeader('Retry-After', '60'); return this.error(res, null, new Rpc(E.REQUEST, 'Too many tries with a wrong key', 429)); }
      res.setHeader('WWW-Authenticate', 'Bearer realm="TwinDesk"');
      return this.error(res, null, new Rpc(E.REQUEST, 'This agent isn’t known to TwinDesk. In TwinDesk open AI agents and add it, or make a new key for it', 401));
    }

    if (req.method === 'GET') return this.oldStream(req, res, caller);
    if (req.method === 'DELETE') { res.writeHead(204).end(); return undefined; } // nothing is kept for a session
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST, GET, DELETE'); return this.error(res, null, new Rpc(E.REQUEST, 'POST only', 405)); }
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) return this.error(res, null, new Rpc(E.REQUEST, 'Content-Type: application/json', 415));
    const body = await this.body(req, res);
    if (body === null) return undefined;
    let msg;
    try { msg = JSON.parse(body); } catch (_) { return this.error(res, null, new Rpc(E.PARSE, 'Not JSON')); }
    return Array.isArray(msg) ? this.batch(req, res, caller, msg) : this.message(req, res, caller, msg);
  }

  body(req, res) {
    return new Promise((resolve) => {
      let parts = [], n = 0;
      const no = () => {
        parts = null; // what still comes is thrown away, up to a point, so that the answer gets through
        res.setHeader('Connection', 'close');
        this.error(res, null, new Rpc(E.REQUEST, `Too large: up to ${BODY_MAX} bytes`, 413));
        resolve(null);
      };
      req.on('data', (d) => { n += d.length; if (parts && n > BODY_MAX) no(); else if (parts) parts.push(d); else if (n > 8 * BODY_MAX) req.destroy(); });
      req.on('end', () => { if (parts) resolve(Buffer.concat(parts).toString('utf8')); });
      req.on('error', () => resolve(null));
      req.on('close', () => resolve(null));
      if (Number(req.headers['content-length']) > BODY_MAX) no();
    });
  }

  // ---- one message ----

  // The version a request is in; throws what the specification says for one that doesn't fit.
  era(req, msg) {
    const h = req.headers['mcp-protocol-version'], meta = isObj(msg.params) && isObj(msg.params._meta) ? msg.params._meta : {};
    const v = meta[PV];
    if (v === undefined && (h === undefined || BEFORE.includes(h) || msg.method === 'initialize')) return h || '2025-03-26';
    if (v === undefined && !VERSIONS.includes(h)) throw new Rpc(E.VERSION, 'Unsupported protocol version', 400, { supported: VERSIONS, requested: String(h).slice(0, 40) });
    if (typeof v !== 'string') throw new Rpc(E.PARAMS, `_meta needs ${PV}`);
    if (h !== v) throw new Rpc(E.HEADERS, `Header mismatch: MCP-Protocol-Version is ${h === undefined ? 'missing' : `“${String(h).slice(0, 40)}”`}, the body says “${v.slice(0, 40)}”`);
    if (v !== NOW) throw new Rpc(E.VERSION, 'Unsupported protocol version', 400, { supported: VERSIONS, requested: v.slice(0, 40) });
    if (!isObj(meta[CAPS])) throw new Rpc(E.PARAMS, `_meta needs ${CAPS}`);
    if (req.headers['mcp-method'] !== msg.method) throw new Rpc(E.HEADERS, 'Header mismatch: Mcp-Method doesn’t match the body');
    const name = { 'tools/call': msg.params.name, 'resources/read': msg.params.uri, 'prompts/get': msg.params.name }[msg.method];
    if (name !== undefined && (typeof req.headers['mcp-name'] !== 'string' || plainHeader(req.headers['mcp-name']) !== name)) throw new Rpc(E.HEADERS, 'Header mismatch: Mcp-Name doesn’t match the body');
    return v;
  }

  async message(req, res, caller, msg) {
    if (!isObj(msg) || msg.jsonrpc !== '2.0') return this.error(res, null, new Rpc(E.REQUEST, 'Not a JSON-RPC 2.0 message'));
    if (typeof msg.method !== 'string') { // an answer: this server never asks anything
      if ('result' in msg || 'error' in msg) { res.writeHead(202).end(); return undefined; }
      return this.error(res, isId(msg.id) ? msg.id : null, new Rpc(E.REQUEST, 'method is needed'));
    }
    if (msg.id === undefined) { this.notification(req, caller, msg); res.writeHead(202).end(); return undefined; }
    if (!isId(msg.id)) return this.error(res, null, new Rpc(E.REQUEST, 'id: text or a whole number'));
    if (msg.params !== undefined && !isObj(msg.params)) return this.error(res, msg.id, new Rpc(E.PARAMS, 'params: an object'));
    const out = new Answer(this, res, msg.id);
    try {
      const version = this.era(req, msg);
      if (msg.method === 'subscriptions/listen' && version === NOW) return this.listen(res, caller, msg);
      out.modern = version === NOW;
      const r = await this.handle(req, caller, msg, out);
      return out.end({ result: r });
    } catch (e) {
      if (!(e instanceof Rpc)) this.log(`${msg.method}: ${(e && e.stack) || e}`);
      return out.end({ error: e instanceof Rpc ? e : new Rpc(E.INTERNAL, 'Something went wrong in TwinDesk', 500) });
    }
  }

  // Several at once, which only 2025-03-26 has.
  async batch(req, res, caller, list) {
    const v = req.headers['mcp-protocol-version'];
    if ((v !== undefined && v !== '2025-03-26') || !list.length || list.length > 20) return this.error(res, null, new Rpc(E.REQUEST, 'One message at a time'));
    const gone = new AbortController();
    res.on('close', () => gone.abort('gone'));
    const answers = await Promise.all(list.map(async (msg) => {
      if (!isObj(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return isObj(msg) && ('result' in msg || 'error' in msg) ? null : { jsonrpc: '2.0', id: null, error: { code: E.REQUEST, message: 'Not a JSON-RPC 2.0 message' } };
      if (msg.id === undefined) { this.notification(req, caller, msg); return null; }
      const id = isId(msg.id) ? msg.id : null;
      try {
        if (id === null || msg.method === 'initialize' || (msg.params !== undefined && !isObj(msg.params))) throw new Rpc(E.REQUEST, 'Not in a batch');
        return { jsonrpc: '2.0', id, result: await this.handle(req, caller, msg, { modern: false, res: null, progress() {}, onGone: (fn) => gone.signal.addEventListener('abort', fn) }) };
      } catch (e) { return { jsonrpc: '2.0', id, error: { code: e instanceof Rpc ? e.code : E.INTERNAL, message: e instanceof Rpc ? e.message : 'Something went wrong in TwinDesk' } }; }
    }));
    const real = answers.filter(Boolean);
    if (real.length) return this.json(res, 200, real);
    res.writeHead(202).end();
    return undefined;
  }

  // A session is only a name two windows of one agent are told apart by: any is taken, so a restart of TwinDesk ends none.
  session(req) { const s = req.headers['mcp-session-id']; return typeof s === 'string' && /^[\x21-\x7e]{1,128}$/.test(s) ? s : ''; }

  notification(req, caller, msg) {
    if (msg.method !== 'notifications/cancelled' || !isObj(msg.params)) return;
    const session = this.session(req);
    if (!session) return; // whose number it is can't be told: closing the connection does it
    for (const c of this.running.values()) if (c.id === caller.id && c.session === session && c.rpc === msg.params.requestId) { c.quiet = true; c.stop.abort('cancelled'); }
  }

  async handle(req, caller, msg, out) {
    const p = msg.params || {};
    const about = { name: 'twindesk', title: 'TwinDesk', version: this.version };
    const caps = { tools: { listChanged: true }, resources: { listChanged: true } };
    const listed = (r) => (out.modern ? { ...r, ttlMs: 60000, cacheScope: 'private' } : r);
    const over = this.over(caller.id);
    if (over && msg.method !== 'tools/call') throw new Rpc(E.REQUEST, 'Too many requests. Wait a minute', 429);
    switch (msg.method) {
      case 'initialize': {
        if (out.modern) break;
        const v = BEFORE.includes(p.protocolVersion) ? p.protocolVersion : BEFORE[0];
        out.res.setHeader('Mcp-Session-Id', crypto.randomUUID());
        return { protocolVersion: v, capabilities: caps, serverInfo: about, instructions: this.app.info(caller) };
      }
      case 'ping': if (out.modern) break; return {};
      case 'server/discover': if (!out.modern) break; return { supportedVersions: VERSIONS, capabilities: caps, instructions: this.app.info(caller), ttlMs: 60000, cacheScope: 'private' };
      case 'tools/list': return listed({ tools: this.app.tools(caller) });
      case 'resources/list': return listed({ resources: this.app.resources(caller) });
      case 'resources/templates/list': return listed({ resourceTemplates: [] });
      case 'resources/read': {
        if (typeof p.uri !== 'string') throw new Rpc(E.PARAMS, 'uri is needed');
        const r = await this.run(req, caller, msg, out, (o) => this.app.read(caller, p.uri, o)).catch((e) => { throw e.rpc ? new Rpc(E.INTERNAL, e.message, 200) : e; });
        if (!r) throw new Rpc(out.modern ? E.PARAMS : -32002, 'No such resource', 200, { uri: p.uri.slice(0, 200) });
        return out.modern ? { ...r, ttlMs: 0, cacheScope: 'private' } : r;
      }
      case 'tools/call': {
        if (typeof p.name !== 'string') throw new Rpc(E.PARAMS, 'name is needed');
        const no = (text) => ({ content: [{ type: 'text', text }], isError: true });
        if (over) return no('Too many requests. Wait a minute before the next one.');
        if ([...this.running.values()].filter((c) => c.id === caller.id).length >= RUNNING_MAX) return no('Too many calls at once. Wait for the others first.');
        const r = await this.run(req, caller, msg, out, (o) => this.app.call(caller, p.name, p.arguments === undefined ? {} : p.arguments, o));
        if (!r) throw new Rpc(E.PARAMS, `Unknown tool: ${p.name.slice(0, 60)}`, 200);
        return r;
      }
      default:
    }
    throw new Rpc(E.METHOD, `Method not found: ${msg.method.slice(0, 60)}`, out.modern ? 404 : 200);
  }

  // Something that can take a while: it can be cancelled, and says how far it is to those who asked for that.
  async run(req, caller, msg, out, fn) {
    const stop = new AbortController();
    const c = { id: caller.id, session: this.session(req), rpc: msg.id, stop };
    const token = isObj(msg.params._meta) ? msg.params._meta.progressToken : undefined;
    let last = 0;
    const progress = (message, n, total) => {
      if (!isId(token) || stop.signal.aborted) return;
      last = Number.isFinite(n) && n > last ? n : last + 0.001; // it may only grow
      out.progress({ progressToken: token, progress: last, ...(Number.isFinite(total) ? { total } : {}), message: String(message).slice(0, 200) });
    };
    // Closed before the answer: nobody would hear of it, so it isn't done. The same for older versions, as this
    // server has no way to pick a lost stream up again.
    out.onGone(() => stop.abort('gone'));
    const k = Symbol('call');
    this.running.set(k, c);
    try { return await fn({ signal: stop.signal, progress }); } finally { this.running.delete(k); if (c.quiet) out.quiet = true; }
  }

  cut(id, reason) { for (const c of [...this.running.values()]) if (c.id === id) c.stop.abort(reason); }

  // ---- news: tools and resources that changed ----

  open(res, caller, more) {
    if ([...this.streams].filter((s) => s.key === caller.key).length >= STREAMS_MAX) { this.error(res, more.id === undefined ? null : more.id, new Rpc(E.REQUEST, 'Too many streams open', 429)); return null; }
    res.writeHead(200, SSE);
    res.flushHeaders();
    const s = { key: caller.key, res, ...more };
    this.streams.add(s);
    // Clients give up on a connection with nothing on it for some minutes.
    this.alive ||= this.every(QUIET_MS, () => { for (const x of this.streams) x.res.write(':\n\n'); });
    res.on('close', () => { this.streams.delete(s); if (!this.streams.size && this.alive) { this.alive(); this.alive = null; } });
    return s;
  }
  oldStream(req, res, caller) {
    if (!/text\/event-stream/i.test(req.headers.accept || '')) return this.error(res, null, new Rpc(E.REQUEST, 'Accept: text/event-stream', 406));
    this.open(res, caller, { want: { tools: true, resources: true } });
    return undefined;
  }
  listen(res, caller, msg) {
    const f = isObj(msg.params.notifications) ? msg.params.notifications : {};
    const want = { tools: f.toolsListChanged === true, resources: f.resourcesListChanged === true };
    const s = this.open(res, caller, { id: msg.id, want });
    if (s) this.event(res, { method: 'notifications/subscriptions/acknowledged', params: { _meta: { [SUB]: msg.id }, notifications: { ...(want.tools ? { toolsListChanged: true } : {}), ...(want.resources ? { resourcesListChanged: true } : {}) } } });
    return undefined;
  }
  close(s) {
    if (s.id !== undefined) this.event(s.res, { id: s.id, result: { resultType: 'complete', _meta: { [SUB]: s.id } } });
    s.res.end();
  }
  changed(key, what) {
    for (const s of this.streams) if (s.key === key && s.want[what]) this.event(s.res, { method: `notifications/${what}/list_changed`, ...(s.id !== undefined ? { params: { _meta: { [SUB]: s.id } } } : {}) });
  }
  // Its key is no good any more.
  drop(key) { for (const s of [...this.streams]) if (s.key === key) this.close(s); }

  // ---- writing ----

  event(res, m) { if (!res.writableEnded && !res.destroyed) res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', ...m })}\n\n`); }
  json(res, status, body) { const b = Buffer.from(JSON.stringify(body)); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': b.length }).end(b); }
  error(res, id, e) { this.json(res, e.status, { jsonrpc: '2.0', ...(id === null ? {} : { id }), error: { code: e.code, message: e.message, ...(e.data ? { data: e.data } : {}) } }); }
}

const SSE = { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' };

// The answer to one request: JSON, or a stream once there's something to say before it, or it takes a while.
class Answer {
  constructor(server, res, id) {
    Object.assign(this, { server, res, id, modern: true, quiet: false, streaming: false });
    this.slow = server.after(STREAM_AFTER, () => this.stream());
    this.gone = [];
    res.on('close', () => { this.free(); if (!res.writableEnded) for (const fn of this.gone) fn(); });
  }
  onGone(fn) { this.gone.push(fn); }
  free() { if (this.slow) this.slow(); if (this.alive) this.alive(); this.slow = this.alive = null; }
  stream() {
    if (this.streaming || this.res.headersSent || this.res.destroyed) return;
    this.streaming = true;
    this.res.writeHead(200, SSE);
    this.res.flushHeaders();
    this.alive = this.server.every(ALIVE_MS, () => this.res.write(':\n\n'));
  }
  progress(params) { this.stream(); this.server.event(this.res, { method: 'notifications/progress', params }); }
  end({ result, error }) {
    this.free();
    if (this.res.destroyed) return;
    if (this.quiet) { this.stream(); this.free(); this.res.end(); return; } // cancelled: no answer is due
    if (result && this.modern) result = { resultType: 'complete', ...result, _meta: { [INFO]: { name: 'twindesk', title: 'TwinDesk', version: this.server.version } } };
    if (!this.streaming) { if (error) this.server.error(this.res, this.id, error); else this.server.json(this.res, 200, { jsonrpc: '2.0', id: this.id, result }); return; }
    this.server.event(this.res, { id: this.id, ...(error ? { error: { code: error.code, message: error.message, ...(error.data ? { data: error.data } : {}) } } : { result }) });
    this.res.end();
  }
}

module.exports = { Server, proof, VERSIONS, NOW, BODY_MAX, RATE };
