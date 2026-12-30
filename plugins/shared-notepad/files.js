// Shared notepad's pictures and files. GPL-3.0, see LICENSE.
// A note lists its files as {sha, name, size}. The bytes are kept once in <data>/files/<SHA-256>, whichever notes list
// them. A computer that has a note but not its file asks the others for it, one file at a time (ctx.peer.sendFile, in a
// TwinDesk that has it). A file no note lists any more is deleted a while later, so that Undo can bring it back.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_FILE = 100 * 1024 * 1024;
const MAX_FILES = 20; // in a note
const PIECE = 1024 * 1024; // to and from the page
const SHA = /^[0-9a-f]{64}$/;
const KEEP_MS = 60 * 60000; // unlisted this long: deleted
const UPLOAD_MS = 2 * 60000; // a page that stopped sending
const QUIET_MS = 40000; // asked for, and nothing comes

function cleanName(n) {
  let s = Array.from(String(n == null ? '' : n).split(/[\\/]/).pop()).filter((c) => c >= ' ' && c !== '\x7f').join('')
    .replace(/[:*?"<>|]/g, '_').replace(/^\.+/, '').replace(/[\s.]+$/, '');
  if (s.length > 100) { const ext = path.extname(s).slice(0, 12); s = Array.from(s).slice(0, 100 - ext.length).join('') + ext; }
  if (!s) s = 'file';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? '_' + s : s;
}

// Where a picture is in a note's text: ![name](td-file:<the first 16 of its SHA-256>). The page draws it there.
const MARK = /!\[([^\]\n]*)\]\(td-file:([0-9a-f]{16})\)/g;
const readable = (text) => text.replace(MARK, (_, name) => `[${name}]`);
// readable()'s way back, for a text changed since by something that saw only the names: `was` is the note's text with its
// markers. The same words in brackets that a person typed stay theirs, as long as none was added or taken out.
const EITHER = /!\[[^\]\n]*\]\(td-file:[0-9a-f]{16}\)|\[([^\]\n]*)\]/g;
function restore(text, was) {
  const seen = new Map(), count = new Map(); // name -> its markers, and null for brackets that are only text
  for (const [all, plain] of was.matchAll(EITHER)) {
    const name = plain == null ? all.slice(2, all.indexOf(']')) : plain;
    seen.set(name, [...(seen.get(name) || []), plain == null ? all : null]);
  }
  for (const [, name] of text.matchAll(EITHER)) if (name != null) count.set(name, (count.get(name) || 0) + 1);
  for (const [name, l] of seen) if (count.get(name) !== l.length) seen.set(name, l.filter(Boolean));
  return text.replace(EITHER, (all, name) => (name != null && seen.has(name) && seen.get(name).shift()) || all);
}

// A note's list, checked whatever it came from; undefined: it doesn't say (a version before files wrote it).
function cleanList(a) {
  if (!Array.isArray(a)) return undefined;
  const out = [];
  for (const f of a) {
    if (!f || typeof f !== 'object' || typeof f.sha !== 'string' || !SHA.test(f.sha) || out.some((x) => x.sha === f.sha)) continue;
    if (!Number.isSafeInteger(f.size) || f.size < 0 || f.size > MAX_FILE) continue;
    out.push({ sha: f.sha, name: cleanName(f.name), size: f.size });
    if (out.length === MAX_FILES) break;
  }
  return out;
}

const shaOf = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (b) => h.update(b)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

// refresh(): the pages are told; list() → every file the notes list; sharing() → the computers that may have them; mayHave(device id)
exports.open = (ctx, { refresh, list, sharing, mayHave }) => {
  const dir = path.join(ctx.dataDir(), 'files');
  const can = typeof ctx.peer.sendFile === 'function' && typeof ctx.peer.onFile === 'function';
  const have = new Map(); // sha -> size
  const since = new Map(); // sha -> when no note listed it any more
  const ups = new Map(); // what the page is sending: token -> {fd, file, …}
  const moving = new Map(); // sha -> per cent
  let stopped = false, busy = false, waiting = null, retry = null;
  const at = (sha) => path.join(dir, sha);

  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isFile() && SHA.test(f.name)) have.set(f.name, fs.statSync(at(f.name)).size);
    else fs.rmSync(path.join(dir, f.name), { recursive: true, force: true }); // half of one
  }

  // ---- from the page ----
  function drop(t) {
    const u = ups.get(t);
    if (!u) return;
    ups.delete(t);
    if (u.timer) u.timer();
    fs.closeSync(u.fd);
    fs.rmSync(u.file, { force: true });
  }
  const alive = (t, u) => { if (u.timer) u.timer(); u.timer = ctx.after(UPLOAD_MS, () => drop(t)); };

  function up(a) {
    if (!can) throw new Error('Pictures and files need a newer TwinDesk.');
    if (!Number.isSafeInteger(a.size) || a.size < 0) throw new Error('That can’t be added.');
    if (a.size > MAX_FILE) throw new Error('That file is too big: 100 MB at most.');
    if (ups.size >= 4) throw new Error('Wait for the files being added.');
    const t = crypto.randomBytes(8).toString('hex');
    const file = path.join(dir, `up-${t}`);
    const u = { fd: fs.openSync(file, 'wx', 0o600), file, name: cleanName(a.name), size: a.size, got: 0, hash: crypto.createHash('sha256'), timer: null };
    ups.set(t, u);
    alive(t, u);
    return { t, piece: PIECE };
  }
  function part(a) {
    const u = ups.get(a.t);
    if (!u) throw new Error('That file isn’t being added any more.');
    const b = a.b instanceof Uint8Array ? Buffer.from(a.b.buffer, a.b.byteOffset, a.b.byteLength) : null;
    if (!b || !b.length || b.length > PIECE || a.at !== u.got || u.got + b.length > u.size) { drop(a.t); throw new Error('That file couldn’t be read.'); }
    try { fs.writeSync(u.fd, b); } catch (e) { drop(a.t); throw e; }
    u.hash.update(b);
    u.got += b.length;
    alive(a.t, u);
    return { got: u.got };
  }
  // → its entry for a note. The file is there already: kept once.
  function done(a) {
    const u = ups.get(a.t);
    if (!u) throw new Error('That file isn’t being added any more.');
    if (u.got !== u.size) { drop(a.t); throw new Error('That file couldn’t be read.'); }
    const sha = u.hash.digest('hex');
    if (!have.has(sha)) {
      ups.delete(a.t);
      if (u.timer) u.timer();
      fs.closeSync(u.fd);
      fs.renameSync(u.file, at(sha));
      have.set(sha, u.size);
    } else drop(a.t);
    since.set(sha, Date.now());
    return { sha, name: u.name, size: u.size };
  }

  function read(a, piece = PIECE) {
    if (typeof a.sha !== 'string' || !have.has(a.sha)) throw new Error('That file isn’t on this computer yet.');
    const from = Number.isSafeInteger(a.at) && a.at >= 0 ? a.at : 0;
    const fd = fs.openSync(at(a.sha), 'r');
    try {
      const b = Buffer.alloc(piece);
      const n = fs.readSync(fd, b, 0, piece, from);
      return { b: new Uint8Array(b.subarray(0, n)), more: from + n < have.get(a.sha) };
    } finally { fs.closeSync(fd); }
  }

  // ---- to and from the other computers ----
  if (can) {
    // One of them hasn't a file: it's sent, if a note here still lists it.
    ctx.peer.on('want', (d, from) => {
      const sha = d && d.sha;
      const f = typeof sha === 'string' && have.has(sha) && list().find((x) => x.sha === sha);
      if (stopped || !f || !mayHave(from)) return { has: false };
      ctx.peer.sendFile(from, 'file', at(sha), { data: { sha }, name: sha }).catch((e) => {
        ctx.log(`Couldn't send a note's file to ${ctx.deviceName(from) || from}: ${e.message}`);
        ctx.peer.send(from, 'nofile', { sha });
      });
      return { has: true };
    });
    ctx.peer.on('nofile', (d, from) => { if (waiting && d && d.sha === waiting.sha && from === waiting.from) waiting.end(false); });
    const mine = (d, from) => !!waiting && !!d && d.sha === waiting.sha && from === waiting.from;
    ctx.peer.onFile('file', {
      max: MAX_FILE,
      accept: (f, from) => mine(f.data, from) && f.size === waiting.size,
      onProgress: (p, from) => { // one at a time comes, so it's this one
        if (!waiting || from !== waiting.from) return;
        waiting.alive();
        const pc = p.size ? Math.floor(p.got / p.size * 100) : 100;
        if (pc >= (moving.get(waiting.sha) || 0) + 5) { moving.set(waiting.sha, pc); refresh(); }
      },
    }, async (f, from) => {
      const w = waiting;
      if (stopped || !mine(f.data, from)) throw new Error('not asked for');
      const sha = await shaOf(f.path);
      if (sha !== w.sha) { w.end(false); throw new Error('another file'); }
      await fs.promises.rename(f.path, at(sha));
      have.set(sha, f.size);
      w.end(true);
      return { ok: true };
    });
  }

  function ask(f, dev) {
    return new Promise((resolve) => {
      let quiet = null;
      const w = {
        sha: f.sha, size: f.size, from: dev.id,
        end: (ok) => { if (waiting !== w) return; waiting = null; if (quiet) quiet(); resolve(ok); },
        alive: () => { if (quiet) quiet(); quiet = stopped ? null : ctx.after(QUIET_MS, () => w.end(false)); },
      };
      waiting = w;
      w.alive();
      ctx.peer.ask(dev.id, 'want', { sha: f.sha }, 10000).then((r) => { if (!r || !r.has) w.end(false); }, () => w.end(false));
    });
  }

  const missing = () => { const seen = new Set(); return list().filter((f) => !have.has(f.sha) && !seen.has(f.sha) && seen.add(f.sha)); };

  // The missing ones, one after another; what nobody has now is asked for again later.
  async function fetch() {
    if (!can || busy || stopped) return;
    busy = true;
    try {
      const tried = new Set();
      for (;;) {
        const f = missing().find((x) => !tried.has(x.sha));
        if (!f || stopped) break;
        tried.add(f.sha);
        for (const dev of sharing().filter((d) => d.files)) {
          moving.set(f.sha, 0);
          refresh();
          const ok = await ask(f, dev);
          moving.delete(f.sha);
          if (stopped) return;
          refresh();
          if (ok) break;
        }
      }
    } finally {
      busy = false;
      if (!stopped && !retry && missing().length && sharing().some((d) => d.files)) retry = ctx.after(60000, () => { retry = null; fetch(); });
    }
  }

  // ---- the ones no note lists ----
  function sweep() {
    if (stopped) return;
    const now = Date.now();
    const used = new Set(list().map((f) => f.sha));
    for (const sha of [...have.keys()]) {
      if (used.has(sha)) { since.delete(sha); continue; }
      if (!since.has(sha)) since.set(sha, now);
      else if (now - since.get(sha) >= KEEP_MS) {
        try { fs.rmSync(at(sha), { force: true }); have.delete(sha); since.delete(sha); } catch (e) { ctx.log(`Couldn't delete a file no note has: ${e.message}`); }
      }
    }
  }
  sweep();
  ctx.every(60000, sweep);

  ctx.onStop(() => {
    stopped = true;
    for (const t of [...ups.keys()]) drop(t);
    if (waiting) waiting.end(false);
  });

  return {
    can, up, part, done, read, sweep,
    cancel: (a) => { drop(a.t); return { ok: true }; },
    fetch: () => { fetch().catch((e) => ctx.log(`Files: ${e.message}`)); },
    has: (sha) => have.has(sha),
    path: at,
    // For the page: whether it's here, and how much of it has come.
    view: (f) => ({ ...f, here: have.has(f.sha), ...(moving.has(f.sha) ? { pc: moving.get(f.sha) } : {}) }),
  };
};
Object.assign(exports, { readable, restore, cleanList, cleanName, MAX_FILES, MAX_FILE });
