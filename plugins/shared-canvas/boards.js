// Shared canvas. GPL-3.0, see LICENSE.
// The boards on this computer: what is drawn on each, checked whatever it came from, kept on disk, and merged with what another
// computer or a phone changed. An element is Excalidraw's own (the same names in its file), and so is the rule that settles two
// changes of the same one (excalidraw/data/reconcile.ts): the higher version, then the lower nonce, the same way everywhere.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ID = /^[\w-]{1,40}$/;
const FILE = /^[0-9a-f]{40}$/; // an image is named by its SHA-1, as in Excalidraw
const COLOR = /^(#[0-9a-f]{3,8}|transparent)$/i;
const TYPES = ['rectangle', 'diamond', 'ellipse', 'line', 'arrow', 'freedraw', 'text', 'image'];
const HEADS = ['arrow', 'bar', 'triangle', 'triangle_outline', 'circle', 'circle_outline'];
const MAX_ELEMENTS = 4000; // on a board
const MAX_POINTS = 6000; // in a line
const MAX_BOARDS = 200;
const MAX_FILE = 8 * 1024 * 1024;
const PART = 180 * 1024; // of elements in one message
const FORGET = 60 * 24 * 3600 * 1000; // a deleted element's marker
const TITLE = 80;

const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const one = (v, list, d) => (list.includes(v) ? v : d);
const r2 = (v) => Math.round(v * 100) / 100;
const FAR = 1e6;
const cleanTitle = (t) => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, TITLE) || 'Untitled';

// An element as it may be kept, or null. Only the fields that are drawn, each within bounds.
function element(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID.test(e.id)) return null;
  const base = { id: e.id, version: int(e.version, 1, 2 ** 40, 1), versionNonce: int(e.versionNonce, 0, 2 ** 31, 0), updated: int(e.updated, 0, 1e14, 0) };
  if (e.isDeleted === true) return { ...base, isDeleted: true };
  if (!TYPES.includes(e.type)) return null;
  const o = {
    ...base, type: e.type, isDeleted: false,
    x: r2(num(e.x, -FAR, FAR, 0)), y: r2(num(e.y, -FAR, FAR, 0)), width: r2(num(e.width, -FAR, FAR, 0)), height: r2(num(e.height, -FAR, FAR, 0)), angle: num(e.angle, -100, 100, 0),
    strokeColor: COLOR.test(e.strokeColor) ? e.strokeColor : '#1e1e1e', backgroundColor: COLOR.test(e.backgroundColor) ? e.backgroundColor : 'transparent',
    fillStyle: one(e.fillStyle, ['solid', 'hachure', 'cross-hatch'], 'solid'), strokeWidth: num(e.strokeWidth, 0.5, 40, 2), strokeStyle: one(e.strokeStyle, ['solid', 'dashed', 'dotted'], 'solid'),
    roughness: num(e.roughness, 0, 3, 1), opacity: int(e.opacity, 0, 100, 100), seed: int(e.seed, 1, 2 ** 31, 1), z: num(e.z, -1e12, 1e12, 0),
    roundness: e.roundness && [1, 2, 3].includes(e.roundness.type) ? { type: e.roundness.type } : null,
  };
  if (['line', 'arrow', 'freedraw'].includes(e.type)) {
    if (!Array.isArray(e.points) || e.points.length > MAX_POINTS) return null;
    o.points = [];
    for (const p of e.points) { if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null; o.points.push([r2(num(p[0], -FAR, FAR, 0)), r2(num(p[1], -FAR, FAR, 0))]); }
    if (!o.points.length) return null;
    if (e.type === 'arrow') { o.startArrowhead = one(e.startArrowhead, HEADS, null); o.endArrowhead = one(e.endArrowhead, HEADS, null); }
    if (e.type === 'freedraw') {
      o.simulatePressure = e.simulatePressure !== false;
      o.pressures = o.simulatePressure || !Array.isArray(e.pressures) || e.pressures.length !== o.points.length ? [] : e.pressures.map((p) => r2(num(p, 0, 1, 0.5)));
      if (!o.pressures.length) o.simulatePressure = true;
      if (e.strokeOptions && e.strokeOptions.variability === 'constant') o.strokeOptions = { variability: 'constant' };
    }
  }
  if (e.type === 'text') {
    if (typeof e.text !== 'string') return null;
    o.text = e.text.slice(0, 20000);
    o.fontSize = num(e.fontSize, 4, 400, 20);
    o.fontFamily = int(e.fontFamily, 1, 10, 5);
    o.textAlign = one(e.textAlign, ['left', 'center', 'right'], 'left');
    o.lineHeight = num(e.lineHeight, 0.8, 3, 1.25);
  }
  if (e.type === 'image') {
    if (typeof e.fileId !== 'string' || !FILE.test(e.fileId)) return null;
    o.fileId = e.fileId;
    o.status = 'saved';
    o.scale = Array.isArray(e.scale) ? [e.scale[0] === -1 ? -1 : 1, e.scale[1] === -1 ? -1 : 1] : [1, 1];
  }
  return o;
}

// Is a newer than b? As shouldDiscardRemoteElement() in Excalidraw, the other way round.
const newer = (a, b) => !b || a.version > b.version || (a.version === b.version && a.versionNonce < b.versionNonce);

// A board's name, or that it is gone: the last change wins.
function meta(m) {
  if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !ID.test(m.id)) return null;
  const at = Number(m.at);
  if (!Number.isFinite(at) || at <= 0) return null;
  return { id: m.id, title: cleanTitle(m.title), at, by: String(m.by || '').slice(0, 80), createdAt: num(Number(m.createdAt), 1, 1e14, at), deleted: m.deleted === true };
}
const newerMeta = (a, b) => !b || a.at > b.at || (a.at === b.at && a.by > b.by);

// The kind of image these bytes are, or ''.
function kind(b) {
  if (b.length < 16) return '';
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return '';
}

class Boards {
  constructor(dir, { log = () => {}, later = (fn) => setTimeout(fn, 700) } = {}) {
    this.dir = path.join(dir, 'boards');
    this.pics = path.join(dir, 'images');
    this.log = log;
    this.later = later;
    this.all = new Map(); // id → {meta, els: Map id → {e, rev}, rev, changed}
    this.dirty = new Set();
    this.writing = null;
    for (const d of [this.dir, this.pics]) fs.mkdirSync(d, { recursive: true });
    this.load();
  }

  load() {
    const old = Date.now() - FORGET;
    for (const f of fs.readdirSync(this.dir)) {
      if (!/^[\w-]{1,40}\.json$/.test(f)) continue;
      const file = path.join(this.dir, f);
      try {
        const j = JSON.parse(fs.readFileSync(file, 'utf8')), m = meta(j.meta);
        if (!m || `${m.id}.json` !== f) throw new Error('not a board');
        const b = this.blank(m);
        for (const x of Array.isArray(j.els) ? j.els : []) { const e = element(x); if (e && !(e.isDeleted && e.updated < old)) b.els.set(e.id, { e, rev: ++b.rev }); }
        b.changed = num(j.changed, 0, 1e14, m.at);
        this.all.set(m.id, b);
      } catch (e) { // kept beside it: never written over
        try { fs.renameSync(file, `${file}.unreadable-${Date.now()}`); } catch (_) { /* in use */ }
        this.log(`A board couldn't be read (${e.message}); its file was kept`);
      }
    }
    // Images nothing shows any more: a day after they were last touched.
    const used = this.used();
    for (const f of fs.readdirSync(this.pics)) {
      const p = path.join(this.pics, f);
      try { if (!used.has(f) && fs.statSync(p).mtimeMs < Date.now() - 24 * 3600 * 1000) fs.unlinkSync(p); } catch (_) { /* next time */ }
    }
  }

  blank(m) { return { meta: m, els: new Map(), rev: 0, changed: m.at }; }
  live(id) { const b = typeof id === 'string' ? this.all.get(id) : null; return b && !b.meta.deleted ? b : null; }
  need(id) { const b = this.live(id); if (!b) throw new Error('That board isn’t there any more: it was deleted, maybe on another device.'); return b; }
  used() { const s = new Set(); for (const b of this.all.values()) if (!b.meta.deleted) for (const { e } of b.els.values()) if (e.fileId) s.add(e.fileId); return s; }

  list() {
    return [...this.all.values()].filter((b) => !b.meta.deleted).sort((a, b) => b.changed - a.changed || (a.meta.id < b.meta.id ? -1 : 1))
      .map((b) => ({ id: b.meta.id, title: b.meta.title, createdAt: b.meta.createdAt, updatedAt: b.changed, rev: b.rev }));
  }

  // Changes made here or there. → the board if anything changed
  setMeta(x) {
    const m = meta(x);
    if (!m) return null;
    const b = this.all.get(m.id);
    if (!newerMeta(m, b && b.meta)) return null;
    if (!b && this.all.size >= MAX_BOARDS * 2) return null;
    if (!b) { const n = this.blank(m); this.all.set(m.id, n); this.save(m.id); return n; }
    b.meta = m;
    if (m.deleted) { b.els.clear(); b.rev++; }
    this.save(m.id);
    return b;
  }

  // → the elements that were taken: newer than what is here
  put(id, list) {
    const b = this.live(id), took = [];
    if (!b || !Array.isArray(list)) return took;
    for (const x of list) {
      const e = element(x);
      if (!e) continue;
      const had = b.els.get(e.id);
      if (!newer(e, had && had.e) || (!had && b.els.size >= MAX_ELEMENTS)) continue;
      b.els.set(e.id, { e, rev: ++b.rev });
      took.push(e);
    }
    if (took.length) { b.changed = Date.now(); this.save(id); }
    return took;
  }

  // What changed after rev, the oldest change first, in parts that fit a message.
  since(id, rev) {
    const b = this.need(id), els = [];
    let size = 0, at = b.rev, more = false;
    for (const x of [...b.els.values()].filter((y) => y.rev > (Number(rev) || 0)).sort((p, q) => p.rev - q.rev)) {
      const n = Buffer.byteLength(JSON.stringify(x.e));
      if (els.length && size + n > PART) { more = true; break; }
      size += n; els.push(x.e); at = x.rev;
    }
    return { id, title: b.meta.title, els, rev: more ? at : b.rev, more, full: b.els.size >= MAX_ELEMENTS };
  }

  // The same on two computers when both have the same.
  sum(b) {
    if (b.summed === b.rev) return b.sum;
    const h = crypto.createHash('sha1');
    for (const id of [...b.els.keys()].sort()) { const { e } = b.els.get(id); h.update(`${id}:${e.version}:${e.versionNonce};`); }
    b.summed = b.rev;
    return (b.sum = h.digest('hex'));
  }
  index() { return [...this.all.values()].map((b) => ({ ...b.meta, sum: b.meta.deleted ? '' : this.sum(b) })); }
  versions(id) { const b = this.live(id); return b ? [...b.els.values()].map(({ e }) => [e.id, e.version, e.versionNonce]) : []; }

  // ---- images ----
  hasFile(id) { return FILE.test(id) && fs.existsSync(path.join(this.pics, id)); }
  file(id) { if (!FILE.test(id)) return null; try { return fs.readFileSync(path.join(this.pics, id)); } catch (_) { return null; } }
  addFile(buf) {
    if (!buf.length || buf.length > MAX_FILE) throw new Error('This image is too large.');
    if (!kind(buf)) throw new Error('This isn’t an image that can be added.');
    const id = crypto.createHash('sha1').update(buf).digest('hex'), to = path.join(this.pics, id);
    if (!fs.existsSync(to)) { const tmp = `${to}.tmp`; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, to); }
    return id;
  }
  missing() { return [...this.used()].filter((id) => !this.hasFile(id)); }

  // ---- on disk ----
  save(id) { this.dirty.add(id); this.writing ||= this.later(() => { this.writing = null; this.flush(); }); }
  flush() {
    for (const id of [...this.dirty]) {
      const b = this.all.get(id), file = path.join(this.dir, `${id}.json`), tmp = `${file}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify({ v: 1, meta: b.meta, changed: b.changed, els: [...b.els.values()].map((x) => x.e) }));
        fs.renameSync(tmp, file);
        this.dirty.delete(id);
      } catch (e) { this.log(`Couldn't save a board: ${e.message}`); }
    }
  }
}

module.exports = { Boards, element, meta, newer, newerMeta, kind, cleanTitle, ID, FILE, PART, MAX_FILE, MAX_BOARDS };
