// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// A shortcut that works in every app opens a small window over them: type to find, Enter to run (lib/sources.js says
// what it finds, ui/search.js how, lib/steps.js how one is run). With the palette closed there is the shortcut and
// nothing else: no timer, no listener, no message. Its window is made the first time, hidden after, and let go once it
// hasn't been used for a while. What it shows is read when it opens and dropped, here and in its window, when it closes.
'use strict';

const path = require('path');
const { SOURCES, fileEntry, errText } = require('./lib/sources.js');
const { Files } = require('./lib/files.js');
const { Steps } = require('./lib/steps.js');
const { Used } = require('./lib/used.js');

const FREE_MS = 3 * 60000; // unused this long, its window goes
const HIDE_MS = 40; // the window empties itself first, so the next opening never shows what was there
const AFTER_MS = 160; // until the app before it is in front again
const SIZES = { small: [560, 390], normal: [680, 470], large: [840, 610] };
// Free in Windows, macOS and the common desktops and apps; no letter, as Ctrl+Alt with one types a character on many keyboards.
const SHORTCUT = { win: 'Control+Alt+Enter', linux: 'Control+Alt+Enter', mac: 'Control+Shift+Space' };

exports.activate = (ctx) => {
  const used = new Used(path.join(ctx.dataDir(), 'palette.json'));
  let win = null;
  let size = ''; // the one win was made with
  let ready = false; // its page is there
  let cur = null; // while it's open: {n, entries: Map, seq, failed, sent, picks, steps, later}
  let opened = 0;
  let picking = false;
  let free = null; // stops the timer that lets the window go
  let taken = ''; // why the shortcut doesn't work

  // ---- the window ----

  const send = (m) => { if (win && ready) win.send(m); };

  function make(s) {
    const [width, height] = SIZES[s] || SIZES.normal;
    ready = false;
    size = s;
    const w = win = ctx.window.open({ html: 'ui/palette.html', width, height, frame: false, onTop: true, center: true });
    w.on('blur', () => { if (win === w && cur && !picking) close(); });
    w.on('closed', () => { if (win === w) { win = null; ready = false; if (cur && cur.files) cur.files.stop(); cur = null; } });
  }

  function look() {
    const get = (p, d) => { try { return ctx.control.get(p) || d; } catch (_) { return d; } };
    return { style: get('ui.style', 'glass'), accent: get('ui.accent', ''), os: ctx.system.os };
  }

  function open() {
    if (cur) return;
    if (free) { free(); free = null; }
    const x = cur = { n: ++opened, entries: new Map(), seq: 0, failed: [], sent: 0, picks: [], later: [] };
    x.steps = new Steps({ ctx, files: (i) => x.picks[i] });
    const s = ctx.settings();
    if (win && size !== s.size) { const old = win; win = null; old.close(); }
    try { if (win) win.show(); else make(s.size); } catch (e) { cur = null; throw e; }
    const wanted = SOURCES.filter((o) => s[o.setting]);
    for (const o of wanted.filter((y) => !y.later)) load(x, o);
    if (ready) say(x, true);
    // The contacts are asked of the phone, and the apps of the system, once something is typed, or at once when one of
    // them is to be shown before.
    const early = (y) => y.kinds.some((k) => used.has(k));
    x.later = wanted.filter((y) => y.later && !early(y));
    for (const o of wanted.filter((y) => y.later && early(y))) load(x, o);
  }
  function rest(x) { for (const o of x.later.splice(0)) load(x, o); }

  function close() {
    if (!cur) return;
    if (cur.files) cur.files.stop();
    cur = null; // and with it every name, message and copy it had
    send({ do: 'clear' });
    const w = win;
    ctx.after(HIDE_MS, () => { if (!cur && w && w === win) w.hide(); });
    if (free) free();
    free = ctx.after(FREE_MS, () => { free = null; if (!cur && win) { const old = win; win = null; ready = false; old.close(); } });
  }

  const toggle = () => (cur ? close() : open());

  // ---- what it finds ----

  function load(x, source) {
    const take = (r) => {
      if (cur !== x) return;
      for (const e of Array.isArray(r) ? r : r.entries) x.entries.set(++x.seq, { ...e, key: used.key(e) });
      if (r.why) fail(r.why);
    };
    const fail = (why) => { if (cur === x) x.failed.push({ label: source.label, kinds: source.kinds, why }); };
    try {
      const r = source.load({ ctx, used });
      if (r && typeof r.then === 'function') r.then(take).catch((e) => fail(errText(e))).then(() => { if (cur === x && ready) say(x); });
      else take(r);
    } catch (e) { fail(errText(e)); }
  }

  // An entry as its window gets it: text, and the names of what can be done with it.
  const shown = ([i, e]) => ({ i, kind: e.kind, t: e.t, s: e.s, g: e.g, k: e.k, v: e.v || '', ic: e.ic, off: e.off ? 1 : 0, level: e.off ? undefined : e.level, what: e.what, when: e.when, keep: e.key ? 1 : 0, ops: e.ops.map((o) => ({ label: o.label, danger: !!o.danger })), ...used.of(e.key) });
  function news(x) {
    const list = [...x.entries].filter(([i]) => i > x.sent).map(shown);
    x.sent = x.seq;
    return { n: x.n, entries: list, failed: x.failed };
  }
  const say = (x, first) => send({ do: first ? 'open' : 'more', ...news(x), ...(first ? { look: look() } : {}) });

  // ---- what its window asks ----

  const mine = (a) => { if (!cur || a.n !== cur.n) throw new Error('The palette was closed'); return cur; };
  const entry = (x, a) => x.entries.get(a.i) || (() => { throw new Error('That is gone'); })();

  ctx.handle('ready', () => {
    ready = true;
    if (!cur) return null;
    cur.sent = 0;
    return { do: 'open', ...news(cur), look: look() };
  });
  ctx.handle('hide', () => close());
  ctx.handle('typed', (a) => rest(mine(a)));

  // Files by name (lib/files.js). What is found joins the entries; the last search is answered again when the folder was
  // gone through to its end.
  ctx.handle('files', async (a) => {
    const x = mine(a);
    if (!ctx.settings().files || typeof a.q !== 'string' || a.q.length > 200) return;
    x.files ||= new Files();
    x.paths ||= new Set();
    x.asked = a.q;
    // "screenshots …", "downloads …": the newest there.
    const what = ['screenshots', 'downloads'].includes(a.what) ? a.what : '';
    const look = async () => {
      const list = what ? await x.files.recent(what, a.q) : await x.files.find(a.q);
      if (cur !== x || x.asked !== a.q) return;
      const fresh = list.filter((f) => !x.paths.has(what + f.path));
      for (const f of fresh) { x.paths.add(what + f.path); x.entries.set(++x.seq, { ...fileEntry(ctx, f, what), key: '' }); }
      if (fresh.length) say(x);
    };
    await look();
    if (!what && cur === x && x.asked === a.q) x.files.settled.then(look).catch(() => {});
  });

  ctx.handle('next', async (a) => {
    const x = mine(a);
    const e = entry(x, a);
    const op = e.ops[a.op];
    if (!op) throw new Error('That is gone');
    if (e.off && e.kind === 'action') throw new Error(e.off);
    const r = await x.steps.next(op, a.i, a.vals && typeof a.vals === 'object' ? a.vals : {}, a.token);
    if (!r.go) return r;
    if (op.after) {
      used.add(e.key);
      close();
      ctx.after(AFTER_MS, async () => { try { await op.run(r.go); } catch (err) { tell(e, err); } });
      return { done: true };
    }
    let out;
    try { out = await op.run(r.go); } catch (err) { if (cur === x) throw err; tell(e, err); return { done: true }; }
    used.add(e.key);
    if (cur !== x) return { done: true };
    if (out && out.stay) { e.v = out.v; return { stay: true, note: out.note, entry: shown([a.i, e]) }; }
    close();
    return { done: true };
  });
  const tell = (e, err) => { ctx.log(`${e.kind}: ${errText(err)}`); if (ctx.notify) ctx.notify(e.kind === 'person' || e.kind === 'notif' ? 'Command palette' : e.t, errText(err)); };

  // The system's own window to choose files; the palette steps aside meanwhile.
  ctx.handle('pick', async (a) => {
    const x = mine(a);
    if (!ctx.pickFiles || picking) throw new Error('Not here');
    picking = true;
    win.hide();
    let list = [];
    try { list = await ctx.pickFiles(); } finally { picking = false; if (cur === x && win) win.show(); }
    if (cur !== x || !list.length) return null;
    x.picks.push(list.slice(0, 1000));
    return { pick: x.picks.length - 1, count: list.length };
  });

  ctx.handle('pin', (a) => { const e = entry(mine(a), a); used.pin(e.key, a.on === true); return shown([a.i, e]); });
  ctx.handle('forget', (a) => { const e = entry(mine(a), a); used.forget(e.key); return shown([a.i, e]); });
  ctx.handle('copy', (a) => { mine(a); if (typeof a.text !== 'string' || a.text.length > 100) throw new Error('Nothing to copy'); ctx.control.clipboard.set(a.text); close(); });

  // ---- the shortcut and its settings ----

  const safeToggle = () => { try { toggle(); } catch (e) { ctx.log(errText(e)); } };
  const shortcut = () => (used.shortcut === null ? SHORTCUT[ctx.system.os] : used.shortcut);
  function bind() {
    const r = ctx.shortcuts.set('open', shortcut(), safeToggle);
    taken = r.ok ? '' : r.why;
    ctx.ui.refresh();
  }
  const command = ctx.shortcuts.command ? ctx.shortcuts.command('open', safeToggle) : '';
  bind();

  ctx.handle('shortcut', ({ value }) => { used.shortcut = typeof value === 'string' ? value.slice(0, 80) : ''; used.save(); bind(); });
  ctx.handle('default', () => { used.shortcut = null; used.save(); bind(); });
  ctx.handle('open', () => { ctx.after(50, safeToggle); });
  ctx.handle('clear', () => { used.clear(); });
  ctx.handle('command', () => { ctx.control.clipboard.set(command); });

  // Its page in the sidebar.
  const draw = () => {
    const wayland = !!taken && /Wayland/.test(taken);
    const out = [];
    if (!wayland) out.push({ label: 'Shortcut', hint: `Opens the palette over any app. At first ${SHORTCUT[ctx.system.os]}.`, keys: { op: 'shortcut', value: shortcut() }, buttons: used.shortcut === null ? [] : [{ label: 'As at first', op: 'default' }] });
    else if (command) out.push({ label: 'Command for a shortcut of your system', hint: `In your system’s settings, under Keyboard, add a shortcut of your own that runs: ${command}`, button: { label: 'Copy it', op: 'command' } });
    out.push({ label: 'Open the palette', button: { label: 'Open', op: 'open' } });
    const learned = { label: 'History', hint: 'What you ran, to show it first. What you pinned stays.', button: { label: 'Clear history', op: 'clear', confirm: 'Clear what the palette learned from use?' } };
    const text = !taken ? '' : wayland ? (command ? 'Wayland lets no app have a shortcut that works everywhere. Your system can have one that opens the palette.' : 'Wayland lets no app have a shortcut that works everywhere, so the palette opens only from here.') : `${shortcut()} doesn’t work: ${taken}. Record another one.`;
    return [
      { title: 'Shortcut', note: text ? { kind: 'warn', text } : null, rows: out },
      { title: 'What it finds', rows: ['actions', 'programs', 'files', 'devices', 'settings', 'people', 'apps', 'notifs', 'clips'].map((key) => ({ setting: key })) },
      { title: 'Look and history', rows: [{ setting: 'size' }, learned] },
    ];
  };
  ctx.ui.page('main', draw);
  ctx.page(draw);
};
