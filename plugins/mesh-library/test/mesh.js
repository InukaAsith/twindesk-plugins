// Media Library. GPL-3.0, see LICENSE.
// A made-up mesh for the tests: computers that run main.js with its real threads and files, and talk as TwinDesk's do.
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-lib-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 15000) => { const end = Date.now() + ms; let e; for (;;) { try { const v = await fn(); if (v) return v; } catch (x) { e = x; } if (Date.now() > end) throw new Error(`timed out: ${what} ${e ? e.stack : ''}`); await wait(25); } };
const put = (f, ...b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.concat(b)); };

const all = new Map();
const links = new Set(); // 'a|b', both ways
const linked = (a, b) => links.has(`${a}|${b}`);
function computer(id, more = {}) {
  const c = { id, ops: new Map(), on: new Map(), files: new Map(), changes: [], stops: [], wins: [], logs: [], timers: new Set(), refreshed: 0 };
  const to = (d) => all.get(d);
  const json = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
  const ctx = c.ctx = {
    test: { settle: 0, look: 0, watch: { quiet: 100000, most: 100000 } }, id: 'mesh-library', dataDir: () => { const d = path.join(tmp, `data-${id}`); fs.mkdirSync(d, { recursive: true }); return d; },
    system: { id: () => id, name: () => id.toUpperCase(), os: 'linux' }, deviceName: (d) => d.toUpperCase(), log: (...a) => c.logs.push(a.join(' ')),
    handle: (op, fn) => c.ops.set(op, fn), state: (fn) => { c.state = fn; }, refresh: () => { c.refreshed++; }, stream: (fn) => { c.stream = fn; }, onStop: (fn) => c.stops.push(fn),
    after: (ms, fn) => { const t = setTimeout(() => { c.timers.delete(t); fn(); }, ms); c.timers.add(t); return () => clearTimeout(t); }, every: (ms, fn) => { const t = setInterval(fn, ms); c.timers.add(t); return () => clearInterval(t); },
    pickFiles: async () => [c.pick], window: { open: (o) => { const w = { o, sent: [], fns: {}, send: (m) => { w.sent.push(m); return true; }, on: (n, fn) => { w.fns[n] = fn; }, hide() {}, close() { w.closed = true; if (w.fns.closed) w.fns.closed(); } }; c.wins.push(w); return w; } },
    peer: {
      devices: () => [...all.values()].filter((d) => d.id !== id && linked(id, d.id)).map((d) => ({ id: d.id, name: d.id.toUpperCase(), os: d.os || 'linux', has: true, files: true })),
      on: (op, fn) => c.on.set(op, fn), onChange: (fn) => c.changes.push(fn), allowed: () => true,
      send: (d, op, x) => { for (const t of d === '*' ? all.values() : [to(d)]) if (t && t.id !== id && linked(id, t.id)) { const y = json(x); setImmediate(() => { if (t.on.has(op) && !t.off) Promise.resolve(t.on.get(op)(y, id)).catch(() => {}); }); } return 1; },
      ask: async (d, op, x) => { const t = to(d); await wait(1); if (!t || t.off || !linked(id, d)) throw new Error('not on there'); const y = json(x); assert.ok(JSON.stringify(y).length < 250000); c.asked = (c.asked || 0) + 1; const r = json(await t.on.get(op)(y, id)); assert.ok(JSON.stringify(r).length <= 256 * 1024, `${op}: too big an answer`); if (!linked(id, d)) throw new Error('disconnected'); return r; },
      onFile: (op, o, fn) => c.files.set(op, { o, fn }),
      sendFile: async (d, op, file, { data }) => { const t = to(d), h = t.files.get(op), size = fs.statSync(file).size; if (c.hold) await c.hold; if (!linked(id, d)) throw new Error('not connected'); if (!h.o.accept({ name: 'x', size, data: json(data) }, id)) throw new Error('refused'); const at = path.join(tmp, `in-${crypto.randomUUID()}`); fs.copyFileSync(file, at); h.o.onProgress({ got: size, size }, id); await h.fn({ path: at, name: 'x', size, data: json(data) }, id); fs.rmSync(at, { force: true }); },
    },
    ...more,
  };
  c.start = () => { c.off = false; all.set(id, c); require('../main.js').activate(ctx); return c; };
  c.stop = async () => { c.off = true; for (const f of c.stops.splice(0).reverse()) f(); for (const t of c.timers) { clearTimeout(t); clearInterval(t); } c.changes = []; await wait(80); };
  c.call = (op, a) => Promise.resolve().then(() => c.ops.get(op)(a));
  c.lib = (call, ...args) => c.call('lib', { call, args });
  c.list = async (o = {}) => (await c.lib('list', o)).rows;
  c.titles = async (o) => (await c.list(o)).map((x) => x.t);
  c.sum = () => c.state().summary;
  c.songs = (n) => until(`${id} has ${n} songs (${c.sum() && c.sum().songs})`, () => c.sum() && c.sum().songs === n && !c.sum().scan);
  return c;
}
const change = () => { for (const c of all.values()) for (const fn of c.changes) fn(); };
const link = (a, b, on = true) => { for (const k of [`${a}|${b}`, `${b}|${a}`]) if (on) links.add(k); else links.delete(k); change(); };
const body = async (s) => { const o = []; for (let at = 0; at < s.size;) { const b = await s.read(at, 256 * 1024); assert.ok(b.length); o.push(b); at += b.length; } return Buffer.concat(o); };

module.exports = { tmp, wait, until, put, all, links, linked, computer, link, body };
