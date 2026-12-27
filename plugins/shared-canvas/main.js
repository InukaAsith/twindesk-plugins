// Shared canvas. GPL-3.0, see LICENSE.
// A whiteboard shared by the computers that have this plugin on, and by the phones connected to them (their page is ui/ too,
// shown by TwinDesk's app). The page reaches this file only through the ops below. boards.js keeps the boards and settles two
// changes of the same thing; ui/engine.js draws them by hand, from Excalidraw's own sources.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Boards, newer, newerMeta, kind, cleanTitle, ID, FILE, PART, MAX_FILE, MAX_BOARDS } = require('./boards.js');
const Theme = require('./theme.js');

const CHUNK = 150 * 1024; // of an image, in one message
const COMPUTERS = ['mac', 'win', 'linux'];
const obj = (a) => (a && typeof a === 'object' && !Array.isArray(a) ? a : {});
const fileName = (t, ext) => { const n = String(t).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 80) || 'board'; return (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? `_${n}` : n) + ext; };

exports.activate = (ctx) => {
  const dir = ctx.dataDir();
  const store = new Boards(dir, { log: ctx.log, later: (fn) => ctx.after(700, fn) || 1 });
  let stopped = false, telling = null, pics = 0;
  ctx.onStop(() => { stopped = true; store.flush(); });

  // The pages look again: at most every 40 ms, however fast somebody draws.
  const tell = () => { if (!telling && !stopped) telling = ctx.after(40, () => { telling = null; ctx.refresh(); if (ctx.phonePage) ctx.phonePage.refresh(); }) || true; };

  // ---- the other computers ----
  const mayHave = (id) => !ctx.peer.allowed || ctx.peer.allowed(id);
  const sharing = () => ctx.peer.devices().filter((d) => d.has && mayHave(d.id));
  const say = (op, d, but) => { for (const x of sharing()) if (x.id !== but) { try { ctx.peer.send(x.id, op, d); } catch (e) { ctx.log(`Couldn't send: ${e.message}`); } } };
  // Elements in as many messages as they need.
  function sendEls(send, id, els) {
    let part = [], size = 0;
    for (const e of els) {
      const n = Buffer.byteLength(JSON.stringify(e));
      if (part.length && size + n > PART) { send({ id, els: part }); part = []; size = 0; }
      part.push(e); size += n;
    }
    if (part.length) send({ id, els: part });
  }
  const got = (id, els, from) => { const took = store.put(id, els); if (took.length) { tell(); if (took.some((e) => e.fileId && !store.hasFile(e.fileId))) fetchFiles(from); } return took; };

  ctx.peer.on('index', () => ({ boards: store.index() }));
  ctx.peer.on('vers', (a) => ({ v: store.versions(obj(a).id) }));
  ctx.peer.on('get', (a) => {
    const b = store.live(obj(a).id), out = [], ids = Array.isArray(obj(a).ids) ? a.ids : [];
    let size = 0;
    for (const x of b ? ids : []) { const y = b.els.get(x); if (!y) continue; const n = Buffer.byteLength(JSON.stringify(y.e)); if (out.length && size + n > PART) break; size += n; out.push(y.e); }
    return { els: out };
  });
  ctx.peer.on('meta', (a, from) => { if (store.setMeta(a)) { tell(); synced.delete(from); syncAll(); } });
  ctx.peer.on('put', (a, from) => { a = obj(a); if (store.live(a.id)) got(a.id, a.els, from); else { synced.delete(from); syncAll(); } });
  ctx.peer.on('file', (a) => filePart(obj(a)));

  function filePart({ id, at }) {
    const b = store.file(String(id));
    if (!b) return null;
    const from = Math.max(0, Math.floor(Number(at) || 0));
    return { size: b.length, mime: kind(b), data: b.subarray(from, from + CHUNK).toString('base64') };
  }
  const fetching = new Set();
  async function fetchFiles(dev) {
    if (!dev || fetching.has(dev)) return;
    fetching.add(dev);
    try {
      for (const id of store.missing()) {
        const parts = [];
        let size = 0, all = 1;
        while (size < all) {
          const r = await ctx.peer.ask(dev, 'file', { id, at: size }, 20000);
          if (stopped) return;
          if (!r || typeof r.data !== 'string' || !(r.size > 0) || r.size > MAX_FILE) break;
          const x = Buffer.from(r.data, 'base64');
          if (!x.length) break;
          all = r.size; size += x.length; parts.push(x);
        }
        if (!parts.length || size !== all) continue; // it hasn't got it either: another one may
        const b = Buffer.concat(parts);
        if (crypto.createHash('sha1').update(b).digest('hex') !== id) continue;
        store.addFile(b); pics++; tell();
      }
    } catch (e) { ctx.log(`An image didn't come: ${e.message}`); } finally { fetching.delete(dev); }
  }

  const synced = new Set(), syncing = new Set();
  let retry = null;
  async function syncWith(dev) {
    if (syncing.has(dev.id)) return;
    syncing.add(dev.id);
    try {
      const r = await ctx.peer.ask(dev.id, 'index', {}, 15000);
      const theirs = new Map((Array.isArray(obj(r).boards) ? r.boards : []).slice(0, MAX_BOARDS * 2).filter((b) => b && ID.test(b.id)).map((b) => [b.id, b]));
      for (const m of theirs.values()) if (store.setMeta(m)) tell();
      for (const m of store.index()) {
        if (stopped || !mayHave(dev.id)) return;
        const { sum, ...mine } = m, t = theirs.get(m.id);
        if (newerMeta(mine, t)) ctx.peer.send(dev.id, 'meta', mine);
        if (mine.deleted || (t && t.sum === sum)) continue;
        // What differs, each way.
        const v = t && !t.deleted ? await ctx.peer.ask(dev.id, 'vers', { id: m.id }, 15000) : { v: [] };
        const have = new Map((Array.isArray(obj(v).v) ? v.v : []).filter(Array.isArray).map(([id, version, versionNonce]) => [id, { version, versionNonce }]));
        const b = store.live(m.id);
        if (!b) continue;
        sendEls((x) => ctx.peer.send(dev.id, 'put', x), m.id, [...b.els.values()].map((x) => x.e).filter((e) => newer(e, have.get(e.id))));
        let want = [...have].filter(([id, x]) => newer(x, (b.els.get(id) || {}).e)).map(([id]) => id);
        while (want.length && !stopped) {
          const a = await ctx.peer.ask(dev.id, 'get', { id: m.id, ids: want.slice(0, 2000) }, 15000);
          const els = Array.isArray(obj(a).els) ? a.els : [];
          if (!els.length) break;
          store.put(m.id, els); tell();
          const came = new Set(els.map((e) => e && e.id));
          want = want.filter((id) => !came.has(id));
        }
      }
      synced.add(dev.id);
      await fetchFiles(dev.id);
    } catch (e) {
      if (!/not allowed/.test(e.message) && !retry && !stopped) retry = ctx.after(30000, () => { retry = null; syncAll(); }); // the person there said no: not asked again and again
      ctx.log(`Couldn't sync with ${dev.name || dev.id}: ${e.message}`);
    } finally { syncing.delete(dev.id); tell(); }
  }
  function syncAll() {
    if (stopped) return;
    const devs = sharing(), ids = new Set(devs.map((d) => d.id));
    for (const id of [...synced]) if (!ids.has(id)) synced.delete(id);
    for (const d of devs) if (!synced.has(d.id)) syncWith(d);
    tell();
  }
  ctx.peer.onChange(syncAll);
  ctx.after(1000, syncAll);

  // ---- what a page may do, here and on a phone ----
  const me = () => String(ctx.system.id() || '');
  const change = (m) => { const b = store.setMeta(m); if (!b) throw new Error('That couldn’t be saved.'); say('meta', b.meta); tell(); return b.meta; };
  const uploads = new Map(); // an image on its way from a page: id → {parts, size, at}
  const ops = {
    // What is on a board, or only what changed since rev.
    since: (a) => store.since(a.id, a.rev),
    put: (a) => {
      const b = store.need(a.id), was = b.rev, took = store.put(a.id, a.els);
      if (took.length) { sendEls((x) => say('put', x), a.id, took); tell(); }
      return { was, rev: b.rev, full: b.els.size >= 4000 };
    },
    new: (a) => {
      const l = store.list();
      if (l.length >= MAX_BOARDS) throw new Error(`There are ${MAX_BOARDS} boards, the most there can be. Delete one first.`);
      const at = Date.now();
      return change({ id: crypto.randomBytes(8).toString('hex'), title: a.title ? cleanTitle(a.title) : `Board ${l.length + 1}`, at, by: me(), createdAt: at, deleted: false });
    },
    rename: (a) => { const m = store.need(a.id).meta; return change({ ...m, title: cleanTitle(a.title), at: Math.max(Date.now(), m.at + 1), by: me() }); },
    delete: (a) => { const m = store.need(a.id).meta; return change({ ...m, title: '', deleted: true, at: Math.max(Date.now(), m.at + 1), by: me() }); },
    file: (a) => filePart(a),
    // An image from a page, in parts; its name is the SHA-1 of all of it.
    addFile: (a) => {
      const key = String(a.key || '').slice(0, 60), size = Number(a.size);
      if (!key || !(size > 0) || size > MAX_FILE || typeof a.data !== 'string') throw new Error('This image is too large.');
      for (const [k, u] of uploads) if (Date.now() - u.at > 60000 || (uploads.size > 8 && k !== key)) uploads.delete(k);
      const u = Number(a.from) === 0 ? { parts: [], got: 0 } : uploads.get(key);
      if (!u || u.got !== Number(a.from)) throw new Error('The image didn’t arrive whole. Add it again.');
      const x = Buffer.from(a.data, 'base64');
      u.parts.push(x); u.got += x.length; u.at = Date.now(); uploads.set(key, u);
      if (u.got > size) { uploads.delete(key); throw new Error('The image didn’t arrive whole. Add it again.'); }
      if (u.got < size) return { more: true };
      uploads.delete(key);
      return { id: store.addFile(Buffer.concat(u.parts)) };
    },
  };
  const state = (phone) => {
    const devs = ctx.peer.devices();
    return {
      boards: store.list(), pics, me: String(ctx.system.name() || ''), mac: ctx.system.os === 'mac', phone,
      shared: devs.filter((d) => d.has && mayHave(d.id)).map((d) => d.name).filter(Boolean), off: devs.filter((d) => !d.has && COMPUTERS.includes(d.os)).map((d) => d.name).filter(Boolean),
      syncing: syncing.size > 0, can: { copy: !phone && !!ctx.clipboard, screen: !phone && !!ctx.screen, save: !phone },
    };
  };
  for (const [op, fn] of Object.entries(ops)) ctx.handle(op, (a) => fn(obj(a)));
  ctx.state(() => state(false));

  // ---- only for the page on this computer ----
  ctx.handle('theme', () => Theme.of(ctx.log));
  // A finished picture or file of the board, in parts: copied, or saved in this plugin's folder and shown there.
  const outs = new Map();
  ctx.handle('out', async (a) => {
    a = obj(a);
    const had = Number(a.from) === 0 ? [] : outs.get('x');
    if (!had || typeof a.data !== 'string') throw new Error('That didn’t work. Try again.');
    had.push(Buffer.from(a.data, 'base64')); outs.set('x', had);
    if (a.more) return { more: true };
    outs.delete('x');
    const b = Buffer.concat(had);
    if (a.to === 'copy') {
      if (!ctx.clipboard) throw new Error('Copying needs TwinDesk’s clipboard, which isn’t available here. Save it instead.');
      const { clipboard, nativeImage } = require('electron'), img = nativeImage.createFromBuffer(b);
      if (img.isEmpty()) throw new Error('That picture couldn’t be made.');
      clipboard.writeImage(img);
      return { copied: true };
    }
    const ext = { png: '.png', svg: '.svg', excalidraw: '.excalidraw' }[a.kind];
    if (!ext) throw new Error('That kind of file can’t be saved.');
    const folder = path.join(dir, 'exports');
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, fileName(a.title, ext));
    fs.writeFileSync(file, b);
    if (ctx.open) try { await ctx.open(folder); } catch (e) { ctx.log(`Couldn't open the folder: ${e.message}`); }
    return { file };
  });
  // A picture of this computer's screen, once the person allowed it: TwinDesk asks, not this plugin.
  ctx.handle('screen', async () => {
    if (!ctx.screen) throw new Error('This needs TwinDesk 3.5 or later.');
    const p = await ctx.screen.capture({ why: 'To put a picture of your screen on the board', format: 'jpeg', quality: 88, maxSide: 2400, maxBytes: 4 * 1024 * 1024 });
    return { id: store.addFile(p.data), width: p.width, height: p.height };
  });

  // ---- the page on a phone (TwinDesk 3.5.2): the same ops, and nothing else ----
  if (ctx.phonePage) {
    for (const [op, fn] of Object.entries(ops)) ctx.phonePage.handle(op, (a) => fn(obj(a)));
    ctx.phonePage.state(() => state(true));
  }
};
module.exports.FILE = FILE;
