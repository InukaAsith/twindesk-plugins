// Shared notepad. GPL-3.0, see LICENSE.
// Notes shared by every computer that has this plugin on. The page (ui/) reaches this file only through TwinDesk.call (the
// ops below) and TwinDesk.onState (ctx.state).
// Each computer keeps every note, and the newest edit wins. A deleted note stays as a small marker, so a computer that was
// away can't bring it back. The messages are the same since 1.0.0, so every version syncs with every other. Pictures and
// files (files.js) are listed in a note's `files` since 2.3.0; a note an earlier version wrote doesn't have the list. A picture's place
// in the text is a marker (files.js, 2.4.0).
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Files = require('./files.js');
const Theme = require('./theme.js');

const MAX_JSON = 240 * 1024; // one note must fit in one peer message (256 KB)
const TITLE_MAX = 80;
const SNIPPET = 110;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PREFS = { font: 'mono', size: 14, wrap: true, sort: 'edited' };
const PHONE_PREFS = { ...PREFS, font: 'sans', size: 16 };
const PHONE_PIECE = 150000; // of a picture, in one message to a phone
const PHONE_NOTES = 500; // the newest: more wouldn't fit in one message to it
const COMPUTERS = ['mac', 'win', 'linux']; // phones don't run plugins: never "off" there

function cleanTitle(t) {
  return String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, TITLE_MAX) || 'Untitled';
}

// This computer's view choices (font, size, wrap, sort), checked whatever they came from.
function cleanPrefs(p, base) {
  const o = { ...base };
  if (!p || typeof p !== 'object') return o;
  if (p.font === 'mono' || p.font === 'sans') o.font = p.font;
  const s = Number(p.size);
  if (p.size != null && Number.isFinite(s)) o.size = Math.min(22, Math.max(11, Math.round(s)));
  if (typeof p.wrap === 'boolean') o.wrap = p.wrap;
  if (['edited', 'created', 'title'].includes(p.sort)) o.sort = p.sort;
  return o;
}

// A note as it may be kept: checked whether it came from the page, the disk or another computer.
function valid(d) {
  if (!d || typeof d !== 'object') return null;
  if (typeof d.id !== 'string' || !ID_RE.test(d.id)) return null;
  const at = Number(d.updatedAt);
  if (!Number.isFinite(at) || at <= 0) return null;
  const deleted = d.deleted === true;
  if (!deleted && typeof d.text !== 'string') return null;
  const created = Number(d.createdAt);
  const v = {
    id: d.id,
    title: cleanTitle(d.title),
    text: deleted ? '' : d.text,
    createdAt: Number.isFinite(created) && created > 0 ? created : at,
    updatedAt: at,
    by: String(d.by || '').slice(0, 80),
    byName: String(d.byName || '').slice(0, 64),
    deleted,
  };
  const files = deleted ? [] : Files.cleanList(d.files);
  if (files) v.files = files;
  if (Buffer.byteLength(JSON.stringify(v)) > MAX_JSON) return null;
  return v;
}

// Is a newer than b? (b missing: yes). Same time: the device id breaks the tie, the same way everywhere; the same edit,
// passed on by an earlier version without its files: the one with them.
function newer(a, b) {
  if (!b) return true;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  if (String(a.by) !== String(b.by)) return String(a.by) > String(b.by);
  return !!a.files && !b.files;
}

function safeName(title) {
  let n = String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 80);
  if (!n) n = 'note';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = '_' + n;
  return n;
}

exports.activate = (ctx) => {
  const dir = ctx.dataDir();
  const file = path.join(dir, 'notes.json');
  const prefsFile = path.join(dir, 'prefs.json');
  let stopped = false;
  const docs = Object.create(null);

  // ---- the notes on disk ----
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const d of Object.values((j && j.docs) || {})) {
      const v = valid(d);
      if (v) docs[v.id] = v;
    }
  } catch (e) {
    if (e.code !== 'ENOENT') {
      const bad = path.join(dir, `notes.unreadable-${Date.now()}.json`);
      fs.renameSync(file, bad); // if that fails too, the plugin stops here instead of writing over them
      ctx.log(`Couldn't read the notes (${e.message}); the file was kept as ${bad}`);
    }
  }

  let prefs = { ...PREFS };
  try { prefs = cleanPrefs(JSON.parse(fs.readFileSync(prefsFile, 'utf8')), PREFS); } catch (_) { /* defaults */ }

  // The view choices of the phones, one set for all of them.
  const phoneFile = path.join(dir, 'prefs-phone.json');
  let phonePrefs = { ...PHONE_PREFS };
  try { phonePrefs = cleanPrefs(JSON.parse(fs.readFileSync(phoneFile, 'utf8')), PHONE_PREFS); } catch (_) { /* defaults */ }

  let cancelWrite = null;
  function flush() {
    try {
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ v: 2, docs }));
      fs.renameSync(tmp, file);
    } catch (e) {
      ctx.log(`Couldn't save the notes: ${e.message}`);
    }
  }
  function persist() {
    if (stopped || cancelWrite) return;
    cancelWrite = ctx.after(300, () => { cancelWrite = null; flush(); });
  }
  ctx.onStop(() => {
    stopped = true;
    if (cancelWrite) { cancelWrite(); cancelWrite = null; }
    flush();
  });

  const refresh = () => { ctx.refresh(); if (ctx.phonePage) ctx.phonePage.refresh(); };
  // who: a phone's name, when it was written there. It is this computer that keeps and sends it.
  const me = (who) => (who ? { by: String(ctx.system.id() || ''), byName: who } : self());
  const self = () => ({ by: String(ctx.system.id() || ''), byName: String(ctx.system.name() || '') });
  const live = () => Object.values(docs).filter((d) => !d.deleted)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const snippet = (t) => Files.readable(t.slice(0, 1200)).slice(0, 600).replace(/\s+/g, ' ').trim().slice(0, SNIPPET);
  const meta = (d) => ({ id: d.id, title: d.title, createdAt: d.createdAt, updatedAt: d.updatedAt, byName: d.byName, len: d.text.length, snippet: snippet(d.text), files: (d.files || []).map(files.view) });
  // One that isn't allowed to use the plugin here gets nothing from here either.
  const mayHave = (id) => !ctx.peer.allowed || ctx.peer.allowed(id);
  const sharing = () => ctx.peer.devices().filter((d) => d.has && mayHave(d.id));

  const files = Files.open(ctx, { refresh, list: () => Object.values(docs).flatMap((d) => (d.deleted ? [] : d.files || [])), sharing, mayHave });

  function liveDoc(id) {
    const d = typeof id === 'string' ? docs[id] : null;
    if (!d || d.deleted) throw new Error('That note isn’t there any more: it was deleted, maybe on another computer.');
    return d;
  }

  function broadcast(d) {
    try { for (const dev of sharing()) ctx.peer.send(dev.id, 'put', d); } catch (e) { ctx.log(`Couldn't send a note: ${e.message}`); }
  }

  // A change made here: stamped, kept, sent to every computer that has it on.
  function commit(next) {
    const v = valid(next);
    if (!v) throw new Error('This note is too long to share (about 240 KB at most). Move part of it to another note.');
    docs[v.id] = v;
    persist();
    broadcast(v);
    refresh();
    tellPlugins();
    return v;
  }
  function stamp(cur, who) { return { updatedAt: Math.max(Date.now(), cur ? cur.updatedAt + 1 : 0), ...me(who) }; }

  function create(title, text, list, who) {
    if (text != null && typeof text !== 'string') throw new Error('A note’s text must be text.');
    const n = live().length + 1;
    let id;
    do { id = crypto.randomBytes(6).toString('hex'); } while (docs[id]);
    return commit({ id, title: title == null || title === '' ? `Note ${n}` : title, text: text || '', createdAt: Date.now(), deleted: false, files: Files.cleanList(list || []), ...stamp(null, who) });
  }
  function change(id, patch, who) {
    const cur = liveDoc(id);
    if (patch.text != null && typeof patch.text !== 'string') throw new Error('A note’s text must be text.');
    const next = { ...cur };
    if (typeof patch.text === 'string') next.text = patch.text;
    if (patch.title != null) next.title = cleanTitle(patch.title);
    // Pictures taken out of the text since the page read it, and ones put back (undo, cut and paste). One it doesn't know
    // of yet, just added on another computer, stays.
    const back = Files.cleanList(patch.back) || [], gone = Array.isArray(patch.gone) ? patch.gone : [];
    const had = cur.files || [];
    const list = had.filter((f) => !gone.includes(f.sha));
    for (const f of back) if (!list.some((x) => x.sha === f.sha)) list.push(f);
    if (list.length > Files.MAX_FILES) throw new Error(`A note holds ${Files.MAX_FILES} files at most.`);
    const moved = list.length !== had.length || list.some((f, i) => f.sha !== had[i].sha);
    if (moved) next.files = list;
    if (next.text === cur.text && next.title === cur.title && !moved) return cur;
    return commit({ ...next, ...stamp(cur, who) });
  }
  // Its files after change(list): the newest edit wins, as with the text.
  function setFiles(id, fn, who) {
    const cur = liveDoc(id);
    return commit({ ...cur, files: Files.cleanList(fn(cur.files || [])), ...stamp(cur, who) });
  }
  function remove(id, who) {
    const cur = liveDoc(id);
    return commit({ ...cur, text: '', files: [], deleted: true, ...stamp(cur, who) });
  }

  // Another computer's note: kept only if it's newer than ours.
  function merge(data) {
    if (stopped) return false;
    const v = valid(data);
    const cur = v && docs[v.id];
    if (!v || !newer(v, cur)) return false;
    if (!v.files && cur && cur.files) v.files = cur.files; // an earlier version's edit says nothing of them
    docs[v.id] = v;
    persist();
    refresh();
    files.fetch();
    tellPlugins();
    return true;
  }

  // ---- other computers ----
  ctx.peer.on('index', () => ({ docs: Object.values(docs).map((d) => ({ id: d.id, updatedAt: d.updatedAt, by: d.by, files: !!d.files })) }));
  ctx.peer.on('get', (data) => {
    const d = data && typeof data.id === 'string' ? docs[data.id] : null;
    return d || null;
  });
  ctx.peer.on('put', (data) => ({ ok: merge(data) }));

  const synced = new Set();
  const syncing = new Set();
  let retry = null;
  function again() { if (!retry && !stopped) retry = ctx.after(30000, () => { retry = null; syncAll(); }); }
  async function syncWith(dev) {
    if (syncing.has(dev.id)) return;
    syncing.add(dev.id);
    refresh();
    try {
      const r = await ctx.peer.ask(dev.id, 'index', {}, 10000);
      const theirs = new Map();
      for (const x of (r && Array.isArray(r.docs) ? r.docs : [])) {
        if (x && typeof x.id === 'string' && ID_RE.test(x.id)) theirs.set(x.id, { updatedAt: Number(x.updatedAt) || 0, by: String(x.by || ''), files: x.files === true });
      }
      for (const [id, t] of theirs) {
        if (stopped) return;
        if (newer(t, docs[id])) merge(await ctx.peer.ask(dev.id, 'get', { id }, 10000));
      }
      for (const d of Object.values(docs)) {
        if (stopped || !mayHave(dev.id)) return;
        const t = theirs.get(d.id);
        if (!t || newer(d, t)) ctx.peer.send(dev.id, 'put', d);
      }
      synced.add(dev.id);
      files.fetch();
    } catch (e) {
      if (!/not allowed/.test(e.message)) again(); // the person there said no: not asked again and again
      ctx.log(`Couldn't sync with ${dev.name || ctx.deviceName(dev.id) || dev.id}: ${e.message}`);
    } finally {
      syncing.delete(dev.id);
      if (!stopped) refresh();
    }
  }
  function syncAll() {
    if (stopped) return;
    const devs = sharing();
    const ids = new Set(devs.map((d) => d.id));
    for (const id of [...synced]) if (!ids.has(id)) synced.delete(id);
    for (const d of devs) if (!synced.has(d.id)) syncWith(d).catch(() => {});
    refresh();
  }
  ctx.peer.onChange(syncAll);
  ctx.peer.onChange(files.fetch);
  ctx.after(1000, syncAll);
  ctx.every(600000, () => { if (sharing().length) { synced.clear(); syncAll(); } }); // whatever a lost message missed

  // ---- other plugins on this computer: Notchie's Note page shows these notes and writes in them ----
  const NAME = Symbol.for('twindesk.shared-notepad'), heard = new Set();
  // (a copy: one that stops listening and starts again while it is told would be told for ever)
  const tellPlugins = () => { for (const fn of [...heard]) { try { fn(); } catch (e) { ctx.log(`A plugin that uses the notes: ${e.message}`); } } };
  // They get a picture as its name in brackets, and it's a picture again in what they write. One whose name they took out stays with the note.
  // A note named by its first line goes on being named by it.
  const lineOf = (t) => t.trim().split('\n')[0].slice(0, 60);
  const write = (id, text) => {
    const cur = liveDoc(id), was = lineOf(Files.readable(cur.text)), now = lineOf(String(text));
    text = Files.restore(String(text), cur.text);
    change(id, was && now && cur.title === cleanTitle(was) ? { text, title: now } : { text });
  };
  const bridge = {
    v: 1,
    list: () => live().map((d) => ({ id: d.id, title: d.title, text: Files.readable(d.text), updatedAt: d.updatedAt })),
    create: (title, text) => create(title, text).id,
    change: write,
    remove: (id) => { remove(id); },
    on: (fn) => { heard.add(fn); return () => heard.delete(fn); },
  };
  globalThis[NAME] = bridge;
  ctx.onStop(() => { if (globalThis[NAME] === bridge) delete globalThis[NAME]; tellPlugins(); heard.clear(); });

  // ---- the page: its state and its ops ----
  ctx.state(() => {
    const devs = ctx.peer.devices();
    return {
      me: String(ctx.system.name() || ''),
      shared: devs.filter((d) => d.has && mayHave(d.id)).map((d) => d.name).filter(Boolean),
      off: devs.filter((d) => !d.has && COMPUTERS.includes(d.os)).map((d) => d.name).filter(Boolean),
      syncing: syncing.size > 0,
      clipboard: !!ctx.clipboard,
      files: files.can,
      mac: ctx.system.os === 'mac',
      prefs,
      notes: live().map(meta),
    };
  });
  const arg = (a) => (a && typeof a === 'object' ? a : {});

  ctx.handle('theme', () => Theme.of(ctx.log));
  // What the page here may ask for, and what a phone's may (TwinDesk 3.6): who is the phone's name.
  const both = (op, fn) => {
    ctx.handle(op, (a) => fn(arg(a), ''));
    if (ctx.phonePage) ctx.phonePage.handle(op, (a, dev) => fn(arg(a), String(ctx.deviceName(dev) || 'Phone').slice(0, 64)));
  };
  ctx.handle('list', () => live().map(meta));
  both('get', (a) => { const d = liveDoc(a.id); return { id: d.id, title: d.title, text: d.text, createdAt: d.createdAt, updatedAt: d.updatedAt, byName: d.byName }; });
  both('new', (a, who) => meta(create(a.title, a.text, a.files, who)));
  both('duplicate', (a, who) => { const d = liveDoc(a.id); return meta(create(cleanTitle(d.title.slice(0, TITLE_MAX - 7) + ' (copy)'), d.text, d.files, who)); });
  both('save', (a, who) => { const m = meta(change(a.id, { text: a.text, title: a.title, gone: a.gone, back: a.back }, who)); files.fetch(); return m; });
  both('delete', (a, who) => { remove(a.id, who); return { ok: true }; });
  both('search', (a) => {
    const q = String(a.q == null ? '' : a.q).trim().toLowerCase().slice(0, 200);
    const all = live();
    if (!q) return all.map((d) => d.id);
    return all.filter((d) => d.title.toLowerCase().includes(q) || Files.readable(d.text).toLowerCase().includes(q)
      || (d.files || []).some((f) => f.name.toLowerCase().includes(q))).map((d) => d.id);
  });
  ctx.handle('prefs', (a) => {
    prefs = cleanPrefs(arg(a), prefs);
    try { fs.writeFileSync(prefsFile, JSON.stringify(prefs)); } catch (e) { ctx.log(`Couldn't save the view settings: ${e.message}`); }
    ctx.refresh();
    return prefs;
  });
  if (ctx.phonePage) {
    ctx.phonePage.handle('prefs', (a) => {
      phonePrefs = cleanPrefs(arg(a), phonePrefs);
      try { fs.writeFileSync(phoneFile, JSON.stringify(phonePrefs)); } catch (e) { ctx.log(`Couldn't save the view settings: ${e.message}`); }
      ctx.phonePage.refresh();
      return phonePrefs;
    });
    ctx.phonePage.state((dev) => {
      const all = live(), notes = all.length > PHONE_NOTES ? all.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, PHONE_NOTES) : all;
      return { me: String(ctx.deviceName(dev) || 'Phone'), shared: [String(ctx.system.name() || ''), ...sharing().map((d) => d.name)].filter(Boolean), off: [], syncing: syncing.size > 0, clipboard: false, files: files.can, prefs: phonePrefs, notes: notes.map(meta) };
    });
  }
  ctx.handle('copy', async (a) => {
    const d = liveDoc(arg(a).id);
    if (!ctx.clipboard) throw new Error('Copying needs TwinDesk’s clipboard, which isn’t available here. Select the text and copy it.');
    const text = Files.readable(d.text);
    await ctx.clipboard.write(text);
    return { copied: text.length };
  });
  // A copy in the exports folder: the note's text, with a folder of its own when it has files; or one of its files.
  async function show(folder) {
    if (ctx.open) try { await ctx.open(folder); } catch (e) { ctx.log(`Couldn't open the exports folder: ${e.message}`); }
  }
  function copyInto(folder, f) {
    const ext = path.extname(f.name);
    let out;
    for (let n = 1; !out || fs.existsSync(out); n++) out = path.join(folder, n === 1 ? f.name : `${path.basename(f.name, ext)} (${n})${ext}`);
    fs.copyFileSync(files.path(f.sha), out);
    return out;
  }
  ctx.handle('export', async (a) => {
    const d = liveDoc(arg(a).id);
    const here = (d.files || []).filter((f) => files.has(f.sha));
    const base = path.join(dir, 'exports');
    let folder = here.length ? path.join(base, safeName(d.title)) : base;
    for (let n = 2; here.length && fs.existsSync(folder); n++) folder = path.join(base, `${safeName(d.title)} (${n})`);
    fs.mkdirSync(folder, { recursive: true });
    const out = path.join(folder, safeName(d.title) + '.txt');
    fs.writeFileSync(out, Files.readable(d.text), 'utf8');
    for (const f of here) copyInto(folder, f);
    await show(folder);
    return { file: out, files: here.length, missing: (d.files || []).length - here.length };
  });

  // ---- pictures and files ----
  // The page's bytes as they are; a phone's in base64, in pieces that fit a message to it.
  both('up', (a, who) => ({ ...files.up(a), ...(who ? { piece: PHONE_PIECE } : {}) }));
  both('part', (a, who) => files.part(who ? { ...a, b: Buffer.from(String(a.b || ''), 'base64') } : a));
  both('cancel', (a) => files.cancel(a));
  both('read', (a, who) => { const r = files.read(a, who ? PHONE_PIECE : undefined); return who ? { b: Buffer.from(r.b).toString('base64'), more: r.more } : r; });
  both('attach', (a, who) => {
    const cur = liveDoc(a.id);
    const f = a.t ? files.done(a) : (Files.cleanList([a.file]) || [])[0]; // a file: one just taken off, back again
    if (!f) throw new Error('That can’t be added.');
    if ((cur.files || []).some((x) => x.sha === f.sha)) return { ...meta(cur), added: f.sha, already: true };
    if ((cur.files || []).length >= Files.MAX_FILES) throw new Error(`A note holds ${Files.MAX_FILES} files at most.`);
    const m = meta(setFiles(a.id, (l) => [...l, f], who));
    files.fetch();
    return { ...m, added: f.sha };
  });
  both('detach', (a, who) => meta(setFiles(a.id, (l) => l.filter((f) => f.sha !== a.sha), who)));
  ctx.handle('saveFile', async (a) => {
    const f = (liveDoc(arg(a).id).files || []).find((x) => x.sha === arg(a).sha);
    if (!f || !files.has(f.sha)) throw new Error('That file isn’t on this computer yet.');
    const folder = path.join(dir, 'exports');
    fs.mkdirSync(folder, { recursive: true });
    const out = copyInto(folder, f);
    await show(folder);
    return { file: out };
  });
};
