// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// Neko: a pixel cat that chases the pointer, and follows it from one computer's screen to the next.
//
// In TwinDesk 4 the cat is drawn in a window of TwinDesk's own (window.js).
// Before it, and on a Wayland desktop, each computer runs a small helper window (helper/) that draws the cat and reports the pointer: PowerShell on
// Windows, osascript on the Mac, python3 with GTK on Linux (on KDE Plasma's Wayland a small KWin script tells it
// where the pointer is). The plugin works out which computer has the pointer now (the one where it moves), learns
// where the pointer leaves one computer's desktop and comes in on the next (the edges), and walks the cat there:
// to the edge the pointer left by, a scratch at the wall, then it comes in at the edge the pointer came in on, on
// the next computer.
// Its looks: the classic nekos (public domain) in sheets/ (skins.js), the built-in cat, or the person's own,
// picked on its page in TwinDesk's sidebar. The look picked is kept in its data folder (look.json), not in a
// setting, so every computer gets the same one.
// Only on the desktop (the behind setting): the cat's window sits just above the wallpaper, under every window.
// The same on every computer, as the look.
// Zoomies: the cat runs laps around the screen it's on, at the windows' top speed, for ZOOM_MS; then it chases
// the pointer again at the speed set.
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const geo = require('./geo.js');
const sprites = require('./sprites.js');
const skins = require('./skins.js');
const drawn = require('./window.js');

const SIDE_WORDS = { left: 'left', right: 'right', top: 'top', bottom: 'bottom' };
// The pointer went straight from one computer to the next only if the next one had it this soon after it left.
const STRAIGHT_MS = 1500;
const BUILTIN = 'builtin';
const DEFAULT_SKIN = 'neko';
const SYSTEMS = ['win', 'mac', 'linux'];
// The cat's window that stops is started again: soon the first times, then once a minute (a display that went
// away, e.g. Xwayland restarting, comes back later).
const RETRY_SOON = [5000, 10000, 15000];
const RETRY_LATER = 60000;
// Zoomies: the fastest the cat's windows run (they keep speed to 40 at most), and for how long.
const ZOOM_SPEED = 40;
const ZOOM_MS = 10000;
let zoomMs = ZOOM_MS;
exports._setZoomMs = (ms) => { zoomMs = ms || ZOOM_MS; };

function defaultSpawn(ctx) {
  if (drawn.can(ctx)) return new drawn.Cat(ctx);
  const opts = { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true };
  if (ctx.system.os === 'win') {
    const src = path.join(ctx.dir, 'helper', 'neko-win.cs').replace(/'/g, "''");
    const cmd = "$ErrorActionPreference='Stop'; Add-Type -TypeDefinition ([IO.File]::ReadAllText('" + src + "')) "
      + '-ReferencedAssemblies System.Windows.Forms,System.Drawing; [TwinDeskNeko.CatForm]::Run()';
    return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], opts);
  }
  if (ctx.system.os === 'mac') {
    return spawn('/usr/bin/osascript', ['-l', 'JavaScript', path.join(ctx.dir, 'helper', 'neko-mac.js')], opts);
  }
  if (ctx.system.os === 'linux') {
    // Drawn through X11 (Xwayland on a Wayland desktop): the only way a window can be put anywhere on the screen.
    const env = Object.assign({}, process.env, { GDK_BACKEND: 'x11', PYTHONUNBUFFERED: '1' });
    if (!env.DISPLAY) env.DISPLAY = ':0';
    return spawn('python3', ['-I', path.join(ctx.dir, 'helper', 'neko-linux.py')], Object.assign(opts, { env }));
  }
  return null;
}

let spawnHelper = defaultSpawn;
exports._setSpawn = (fn) => { spawnHelper = fn || defaultSpawn; };

// The helper windows read plain ASCII lines.
function ascii(s) {
  let out = '';
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code < 127) { out += ch; continue; }
    for (let i = 0; i < ch.length; i++) out += '\\u' + ch.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return out;
}

// What a window that stopped said last, without the warnings (a deprecation warning and the line it points at).
function lastWords(errBuf) {
  const lines = errBuf.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    if (/\b\w*Warning:/.test(lines[i])) { i += 1; continue; }
    kept.push(lines[i]);
  }
  return kept.slice(-4).join(' ');
}
exports._lastWords = lastWords;

const validSkin = (id) => typeof id === 'string' && (id === BUILTIN || !!skins.find(id));

// The sitting cat of a look (the windows' idle frame), as the picture beside its name on the page.
const thumbs = new Map();
function thumbOf(id) {
  if (thumbs.has(id)) return thumbs.get(id);
  let t = '';
  try {
    const img = id === BUILTIN ? skins.decodePng(sprites.sheetPng()) : skins.toCatLayout(skins.decodePng(skins.archivePng(id)));
    const w = img.w / 8;
    const h = img.h / 4;
    const px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) img.px.copy(px, y * w * 4, ((3 * h + y) * img.w + 3 * w) * 4, ((3 * h + y) * img.w + 4 * w) * 4);
    t = 'data:image/png;base64,' + skins.encodePng({ w, h, px }).toString('base64');
  } catch (e) { /* the name alone */ }
  thumbs.set(id, t);
  return t;
}

exports.activate = (ctx) => {
  const me = ctx.system.id();
  const supported = SYSTEMS.includes(ctx.system.os);
  const name = (id) => (id === me ? ctx.system.name() : ctx.deviceName(id)) || 'another computer';

  let child = null;
  let state = supported ? 'starting' : 'unsupported';
  let error = '';
  let note = ''; // what the cat's window says it can't do well here (it still runs)
  let sheetNote = '';
  let ready = false;
  let restarts = 0;
  let stopped = false;
  let size = 48;
  let screens = [];
  let mode = '';
  let active = { id: me, seq: 0 }; // the computer the pointer is on
  let hasCat = false;
  let catOn = '';
  let pending = null; // the cat walking to an edge: {id, to, link}
  let gotoN = 0;
  let handing = false;
  const trail = []; // the pointer's last positions here
  let lostAt = 0; // when the pointer last went to another computer
  const remote = new Map(); // other computers' Neko: {state, error}
  let behind = !!ctx.settings().behind; // only on the desktop, as last told to the other computers
  // Zoomies: running laps until then (0: not), the screen, the corner it runs to, that goto's id.
  let zoomUntil = 0;
  let zoomRect = null;
  let zoomCorner = 0;
  let zoomGoal = '';
  let zoomN = 0;

  // ---- the look picked (look.json in the data folder) ----
  const lookFile = () => path.join(ctx.dataDir(), 'look.json');
  let skin = DEFAULT_SKIN;
  try {
    const saved = JSON.parse(fs.readFileSync(lookFile(), 'utf8'));
    if (saved && validSkin(saved.skin)) skin = saved.skin;
  } catch (e) {
    // None yet: the one picked in an older version, if it's a look of the list.
    const old = ctx.settings().skin;
    if (validSkin(old)) skin = old;
  }

  function setSkin(id, from) {
    if (!validSkin(id)) throw new Error('There’s no look called ' + String(id));
    if (id === skin) return false;
    skin = id;
    try { fs.writeFileSync(lookFile(), JSON.stringify({ skin })); } catch (e) { ctx.log('could not save the look:', e.message); }
    ctx.log('the look is', lookLabel(), from ? 'now, picked on ' + name(from) : 'now');
    if (ready) cfg();
    ctx.refresh();
    return true;
  }

  function lookLabel() {
    const info = skins.find(skin);
    return info ? info.label : 'the built-in cat';
  }

  // Only on the desktop, set on another computer: the same here (its onSettings then sends it on, unchanged).
  function setBehind(v, from) {
    v = !!v;
    if (v === !!ctx.settings().behind) return;
    ctx.log(v ? 'the cat stays on the desktop now' : 'the cat walks over the windows now', from ? '(set on ' + name(from) + ')' : '');
    behind = v;
    ctx.save({ behind: v });
  }

  // ---- learned paths between computers ----
  let links = {};
  const linksFile = () => path.join(ctx.dataDir(), 'paths-2.json');
  try {
    const saved = JSON.parse(fs.readFileSync(linksFile(), 'utf8'));
    if (saved && typeof saved === 'object') links = saved;
  } catch (e) { /* none yet */ }

  function validLink(l) {
    return l && typeof l.from === 'string' && typeof l.to === 'string' && l.from !== l.to
      && geo.validEdge(l.exit) && geo.validEdge(l.entry) && Number.isFinite(l.at);
  }

  function saveLinks() {
    try { fs.writeFileSync(linksFile(), JSON.stringify(links)); } catch (e) { ctx.log('could not save paths:', e.message); }
  }

  function learn(hop) {
    const at = Date.now();
    links[hop.from + '>' + hop.to] = { from: hop.from, to: hop.to, exit: hop.exit, entry: hop.entry, at };
    const back = hop.to + '>' + hop.from;
    if (!links[back] || links[back].guess) {
      links[back] = { from: hop.to, to: hop.from, exit: hop.entry, entry: hop.exit, at, guess: true };
    }
    saveLinks();
  }

  function mergeLinks(other) {
    if (!other || typeof other !== 'object') return;
    let changed = false;
    for (const k of Object.keys(other)) {
      const l = other[k];
      if (!validLink(l) || k !== l.from + '>' + l.to) continue;
      const mine = links[k];
      if (!mine || (l.at > mine.at && !(l.guess && !mine.guess)) || (mine.guess && !l.guess)) {
        links[k] = { from: l.from, to: l.to, exit: l.exit, entry: l.entry, at: l.at, guess: !!l.guess };
        changed = true;
      }
    }
    if (changed) saveLinks();
  }

  // ---- other computers ----
  const others = () => ctx.peer.devices().filter((d) => d.has);
  const reachable = () => new Set([me].concat(others().map((d) => d.id)));
  const connected = (id) => id === me || others().some((d) => d.id === id);

  function statusText(s, err, nt) {
    if (s === 'running') return nt ? 'Running, but ' + nt : 'Running';
    if (s === 'starting') return 'Starting…';
    if (s === 'unsupported') return 'Not on this system (Windows, macOS and Linux only)';
    return 'Not running' + (err ? ': ' + err : '');
  }

  function announce() {
    ctx.peer.send('*', 'status', { state, error, note });
    ctx.refresh();
  }

  // ---- the helper window ----
  function cmd(o) {
    if (!child || !child.stdin || !child.stdin.writable) return;
    if (o.cmd === 'chase' || o.cmd === 'stay') {
      if (mode === o.cmd) return;
      mode = o.cmd;
    } else if (o.cmd === 'goto') mode = 'goto';
    else if (o.cmd === 'hide') mode = 'stay';
    else if (o.cmd === 'show') mode = '';
    try { child.stdin.write(ascii(JSON.stringify(o)) + '\n'); } catch (e) { /* it's gone; exit says why */ }
  }

  function builtinSheet() {
    const file = path.join(ctx.dataDir(), 'neko-sheet-' + sprites.VERSION + '.png');
    if (!fs.existsSync(file)) fs.writeFileSync(file, sprites.sheetPng());
    return file;
  }

  // The picture file the cat's window loads: the person's own file, else the look picked.
  function sheetPath() {
    sheetNote = '';
    const s = ctx.settings();
    const own = String(s.sheet || '').trim();
    if (own) {
      if (path.isAbsolute(own) && /\.(png|gif)$/i.test(own) && fs.existsSync(own)) {
        try { return skins.ownSheet(ctx.dataDir(), own); } catch (e) { sheetNote = 'Your sprite sheet can’t be used (' + e.message + '): the cat picked above is shown.'; }
      } else sheetNote = 'Your sprite sheet wasn’t found (give the full path of a PNG or GIF): the cat picked above is shown.';
    }
    if (skin !== BUILTIN && skins.find(skin)) {
      try { return skins.catSheet(ctx.dataDir(), skin); } catch (e) { sheetNote = 'That look can’t be read (' + e.message + '): the built-in cat is shown.'; }
    }
    return builtinSheet();
  }

  function cfg() {
    const s = ctx.settings();
    let sheet;
    try { sheet = sheetPath(); } catch (e) { error = 'Could not write the cat’s pictures: ' + e.message; return; }
    const speed = zoomUntil ? ZOOM_SPEED : Number(s.speed) || 10;
    cmd({ cmd: 'cfg', sheet, scale: Number(s.scale) || 1.5, speed, level: s.behind ? 'desktop' : 'top' });
  }

  function retryLater() {
    const wait = restarts < RETRY_SOON.length ? RETRY_SOON[restarts] : RETRY_LATER;
    restarts += 1;
    ctx.log('starting the cat’s window again in', Math.round(wait / 1000), 's');
    ctx.after(wait, () => { if (!stopped && !child) { error = ''; startHelper(); } });
  }

  function startHelper() {
    if (stopped || !supported) return;
    let c = null;
    try { c = spawnHelper(ctx); } catch (e) { error = e.message; }
    if (!c) {
      state = 'error';
      error = error || 'Could not start the cat’s window';
      announce();
      return;
    }
    child = c;
    state = 'starting';
    ready = false;
    mode = '';
    let buf = '';
    let errBuf = '';
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line || line[0] !== '{') continue;
        let m;
        try { m = JSON.parse(line); } catch (e) { continue; }
        if (child === c) onHelper(m);
      }
      if (buf.length > 65536) buf = '';
    });
    c.stderr.setEncoding('utf8');
    c.stderr.on('data', (d) => { errBuf = (errBuf + d).slice(-4000); });
    c.stdin.on('error', () => {});
    c.on('error', (e) => {
      error = e.code === 'ENOENT' ? 'The program that draws the cat isn’t on this computer (' + e.path + ')' : e.message;
    });
    c.on('exit', (code) => {
      if (child !== c) return;
      child = null;
      ready = false;
      if (stopped) return;
      state = 'error';
      error = (error || lastWords(errBuf) || 'The cat’s window closed (code ' + code + ')').slice(0, 400);
      ctx.log('helper stopped:', error);
      announce();
      retryLater();
    });
    ctx.log('starting the cat’s window');
  }

  function onHelper(m) {
    if (m.ev === 'ready') {
      if (Array.isArray(m.screens)) screens = m.screens.filter(geo.validRect);
      cfg();
    } else if (m.ev === 'cfgd') {
      if (Number.isFinite(m.size)) size = m.size;
      const first = !ready;
      ready = true;
      restarts = 0;
      state = 'running';
      error = '';
      if (first) {
        ctx.log('the cat’s window is running', ctx.settings().behind ? '(only on the desktop)' : '', JSON.stringify(screens));
        announce();
        if (hasCat) { showNearPointer(); decide(); } else join();
      } else ctx.refresh();
    } else if (m.ev === 'screens') {
      if (Array.isArray(m.screens)) screens = m.screens.filter(geo.validRect);
      decide();
    } else if (m.ev === 'cur') {
      onPointer(m);
    } else if (m.ev === 'arrived') {
      if (zoomUntil && String(m.id) === zoomGoal) zoomNext(zoomCorners()[zoomCorner]);
      else if (pending && String(m.id) === String(pending.id)) handOff(pending);
    } else if (m.ev === 'note') {
      note = String(m.msg || '').slice(0, 300);
      ctx.log('the cat’s window says:', note);
      announce();
    } else if (m.ev === 'error') {
      error = String(m.msg || '').slice(0, 300);
      ctx.log('the cat’s window says:', error);
      ctx.refresh();
    }
  }

  function pointerHere() {
    const last = trail[trail.length - 1];
    const first = screens[0];
    return last ? { x: last.x, y: last.y } : first ? { x: first.x + first.w / 2, y: first.y + first.h / 2 } : { x: 300, y: 300 };
  }

  function showNearPointer() {
    const p = pointerHere();
    const r = geo.nearestScreen(screens, p);
    if (r) {
      p.x = Math.min(Math.max(p.x - size * 3, r.x + size), r.x + r.w - size);
      p.y = Math.min(Math.max(p.y, r.y + size), r.y + r.h - size);
    }
    cmd({ cmd: 'show', x: Math.round(p.x), y: Math.round(p.y) });
  }

  // ---- zoomies ----
  // The screen's corners, clockwise, the cat's middle just inside them; each with the wall it scratches there.
  function zoomCorners() {
    const r = zoomRect;
    const m = Math.ceil(size / 2) + 1;
    return [
      { x: r.x + m, y: r.y + m, side: 'top' },
      { x: r.x + r.w - m, y: r.y + m, side: 'right' },
      { x: r.x + r.w - m, y: r.y + r.h - m, side: 'bottom' },
      { x: r.x + m, y: r.y + r.h - m, side: 'left' },
    ];
  }

  // On to the next corner. From a corner it's known to be at, the leg after starts as it gets there (its windows
  // all run speed × size / 32 × 10 points a second), without stopping to scratch; else when it says it arrived.
  function zoomNext(from) {
    if (!zoomUntil || stopped || !hasCat) return;
    zoomCorner = (zoomCorner + 1) % 4;
    const to = zoomCorners()[zoomCorner];
    const id = 'z' + (++zoomN);
    zoomGoal = id;
    cmd({ cmd: 'goto', x: Math.round(to.x), y: Math.round(to.y), side: to.side, id });
    if (from) {
      const pps = ZOOM_SPEED * size / 32 * 10;
      ctx.after(Math.hypot(to.x - from.x, to.y - from.y) / pps * 1000 + 30, () => { if (zoomGoal === id) zoomNext(to); });
    }
  }

  function endZoom() {
    if (!zoomUntil) return;
    zoomUntil = 0;
    zoomGoal = '';
    mode = ''; // chase (or wherever it's going) is told again
    if (ready) cfg();
    decide();
    ctx.refresh();
  }

  // ---- where the pointer is ----
  function onPointer(m) {
    const x = Number(m.x);
    const y = Number(m.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const t = Date.now();
    trail.push({ x, y, t });
    while (trail.length > 200 || (trail.length && t - trail[0].t > 3000)) trail.shift();
    if (active.id === me || m.vis === false) return;
    // A person moving the pointer here (not a single jump): several moves, spread out, going somewhere.
    // Only moves since the pointer left, and since the last pause: where it came in is where they start.
    const recent = trail.filter((p) => t - p.t <= 700 && p.t > lostAt);
    let start = 0;
    for (let i = 1; i < recent.length; i++) if (recent[i].t - recent[i - 1].t > 250) start = i;
    const burst = recent.slice(start);
    if (burst.length < 4) return;
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (const p of burst) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const a = burst[0];
    const b = burst[burst.length - 1];
    if (Math.max(maxX - minX, maxY - minY) < 40 || Math.hypot(b.x - a.x, b.y - a.y) < 24) return;
    claim(a);
  }

  function claim(p) {
    const seq = Math.max(active.seq + 1, Date.now());
    active = { id: me, seq };
    const entry = geo.snap(screens, p);
    ctx.peer.send('*', 'active', { seq, entry: entry && { x: entry.x, y: entry.y, side: entry.side } });
    decide();
    ctx.refresh();
  }

  // Where the pointer left this desktop: the last place it was near an outside edge.
  function exitPoint() {
    const near = Math.max(60, size * 2);
    for (let i = trail.length - 1; i >= 0; i--) {
      const s = geo.snap(screens, trail[i]);
      if (s && s.dist <= near) return s;
    }
    return trail.length ? geo.snap(screens, trail[trail.length - 1]) : null;
  }

  // ---- the cat ----
  // (During zoomies the cat keeps running its laps: where it goes is decided again when they end.)
  function decide() {
    if (!hasCat || !ready || handing || zoomUntil) return;
    if (active.id === me) {
      pending = null;
      cmd({ cmd: 'chase' });
      return;
    }
    const next = geo.route(links, me, active.id, reachable());
    if (!next) {
      pending = null;
      cmd({ cmd: 'stay' });
      return;
    }
    const link = links[me + '>' + next];
    if (pending && pending.to === next && pending.link === link) return;
    const at = geo.inset(screens, link.exit, size);
    pending = { id: ++gotoN, to: next, link };
    cmd({ cmd: 'goto', x: at.x, y: at.y, side: link.exit.side, id: pending.id });
  }

  function handOff(p) {
    handing = true;
    ctx.peer.ask(p.to, 'cat', { entry: p.link.entry }, 5000).then(() => {
      handing = false;
      if (!hasCat) return;
      hasCat = false;
      catOn = p.to;
      pending = null;
      cmd({ cmd: 'hide' });
      ctx.peer.send('*', 'catOn', { who: p.to });
      ctx.log('the cat went to', name(p.to));
      ctx.refresh();
    }, (e) => {
      handing = false;
      ctx.log('the cat couldn’t go to', name(p.to) + ':', e.message);
      pending = null;
      cmd({ cmd: 'stay' });
      ctx.after(4000, decide);
    });
  }

  function takeCat() {
    hasCat = true;
    catOn = me;
    pending = null;
    showNearPointer();
    decide();
    ctx.peer.send('*', 'catOn', { who: me });
    ctx.refresh();
  }

  // Whether this computer should take a cat nobody has: the one with the pointer, else the first by id.
  function leadIs(without) {
    const ids = [...reachable()].filter((id) => id !== without);
    const lead = ids.includes(active.id) ? active.id : ids.sort()[0];
    return lead === me;
  }

  // On start: where the pointer is and whether the cat is on another computer already. If nobody has it, it's here.
  async function join() {
    const answers = await Promise.all(others().map((d) => ctx.peer.ask(d.id, 'who', {}, 4000).then((a) => [d.id, a], () => [d.id, null])));
    if (stopped) return;
    let owner = '';
    let ownerSkin = '';
    let ownerBehind;
    let best = null;
    for (const [id, a] of answers) {
      if (!a || typeof a !== 'object') continue;
      mergeLinks(a.links);
      if (a.active && typeof a.active.id === 'string' && Number.isFinite(a.active.seq) && (!best || a.active.seq > best.seq)) best = a.active;
      if (a.hasCat) { owner = id; ownerSkin = a.skin; ownerBehind = a.behind; }
      if (a.state) remote.set(id, { state: String(a.state), error: String(a.error || '').slice(0, 300), note: String(a.note || '').slice(0, 300) });
    }
    // Those already running know better where the pointer is than this computer that just started.
    if (best && best.seq >= active.seq) active = { id: best.id, seq: best.seq };
    if (owner) {
      catOn = owner;
      // The same cat as where it is now, walking where it walks there (an older version says nothing of it).
      if (validSkin(ownerSkin)) setSkin(ownerSkin, owner);
      if (typeof ownerBehind === 'boolean') setBehind(ownerBehind, owner);
      ctx.refresh();
      return;
    }
    if (!hasCat) takeCat();
  }

  // ---- messages from the same plugin on other computers ----
  ctx.peer.on('who', () => ({ hasCat, active, links, state, error, note, skin, behind: !!ctx.settings().behind }));

  ctx.peer.on('status', (d, from) => {
    if (!d || typeof d !== 'object') return;
    const before = remote.get(from);
    const now = { state: String(d.state || ''), error: String(d.error || '').slice(0, 300), note: String(d.note || '').slice(0, 300) };
    remote.set(from, now);
    if (!before || before.state !== now.state || before.error !== now.error || before.note !== now.note) {
      ctx.log('on', name(from) + ':', statusText(now.state, now.error, now.note));
      ctx.refresh();
    }
  });

  // A look picked on another computer: the same cat everywhere. One that isn't in this list is ignored.
  ctx.peer.on('skin', (d, from) => { if (d && validSkin(d.skin)) setSkin(d.skin, from); });

  // Only on the desktop, switched on another computer: the same everywhere.
  ctx.peer.on('behind', (d, from) => { if (d && typeof d.behind === 'boolean') setBehind(d.behind, from); });

  ctx.peer.on('active', (d, from) => {
    if (!d || !Number.isFinite(d.seq) || from === me) return;
    if (d.seq < active.seq || (d.seq === active.seq && from < active.id)) return;
    const prev = active.id;
    active = { id: from, seq: d.seq };
    if (prev === me) {
      const last = trail.length ? trail[trail.length - 1].t : 0;
      if (ready && geo.validEdge(d.entry) && Date.now() - last <= STRAIGHT_MS) {
        const exit = exitPoint();
        if (exit) {
          const hop = { from: me, to: from, exit: { x: exit.x, y: exit.y, side: exit.side }, entry: { x: d.entry.x, y: d.entry.y, side: d.entry.side } };
          learn(hop);
          ctx.peer.send('*', 'hop', hop);
          ctx.log('the pointer went to', name(from), 'by the', exit.side, 'edge; it came in on the', d.entry.side, 'edge');
        }
      } else if (ready) {
        // It went through a computer without Neko (or one that wasn't ready): not a path between these two.
        ctx.log('the pointer is on', name(from), 'now, but it didn’t go straight there from here: no path learned');
      }
      lostAt = Date.now();
    }
    decide();
    ctx.refresh();
  });

  ctx.peer.on('hop', (d, from) => {
    if (!d || d.from !== from || typeof d.to !== 'string' || !geo.validEdge(d.exit) || !geo.validEdge(d.entry)) return;
    learn(d);
    decide();
    ctx.refresh();
  });

  ctx.peer.on('forget', () => {
    links = {};
    saveLinks();
    decide();
    ctx.refresh();
  });

  ctx.peer.on('cat', (d) => {
    if (!ready) throw new Error('Neko isn’t running on ' + name(me));
    if (!d || !geo.validEdge(d.entry)) throw new Error('No edge to come in by');
    hasCat = true;
    catOn = me;
    pending = null;
    const e = geo.snap(screens, d.entry) || d.entry;
    const at = geo.inset(screens, { x: e.x, y: e.y, side: e.side }, size);
    cmd({ cmd: 'show', x: at.x, y: at.y });
    decide();
    ctx.refresh();
    return { ok: true };
  });

  ctx.peer.on('release', () => {
    if (hasCat) {
      hasCat = false;
      pending = null;
      cmd({ cmd: 'hide' });
      ctx.refresh();
    }
    return { ok: true };
  });

  ctx.peer.on('catOn', (d, from) => {
    if (!d || typeof d.who !== 'string') return;
    if (d.who) {
      if (d.who !== me) catOn = d.who;
    } else if (!catOn || catOn === from) {
      // Neko was switched off where the cat was: it comes here if this is where the pointer is.
      catOn = '';
      if (ready && !hasCat && leadIs(from)) takeCat();
    }
    ctx.refresh();
  });

  // The computer with the cat says so now and then; if two have one, the one with the larger id lets it go.
  ctx.peer.on('beat', (d, from) => {
    if (from === me) return;
    if (hasCat && !handing) {
      if (me > from) {
        hasCat = false;
        pending = null;
        cmd({ cmd: 'hide' });
      } else {
        ctx.peer.send(from, 'beat', {});
        return;
      }
    }
    catOn = from;
    ctx.refresh();
  });

  ctx.every(5000, () => { if (hasCat) ctx.peer.send('*', 'beat', {}); });

  ctx.peer.onChange(() => {
    if (stopped) return;
    ctx.peer.send('*', 'status', { state, error, note });
    // The computer with the cat went away: the one with the pointer takes it in.
    if (ready && !hasCat && catOn && !connected(catOn) && leadIs(catOn)) takeCat();
    decide();
    ctx.refresh();
  });

  // Size, speed, only on the desktop or your own sheet changed. Only on the desktop goes to every computer.
  ctx.onSettings(() => {
    const b = !!ctx.settings().behind;
    if (b !== behind) {
      behind = b;
      ctx.peer.send('*', 'behind', { behind: b });
    }
    if (ready) cfg();
    ctx.refresh();
  });

  // ---- buttons ----
  // The cat comes here: from the computer it's on, if it's on another one.
  async function bringCat() {
    if (!supported) throw new Error('Neko runs on Windows, macOS and Linux only.');
    if (!ready) throw new Error('The cat’s window isn’t running on ' + name(me) + (error ? ': ' + error : '.'));
    if (hasCat) return false;
    if (catOn && catOn !== me && connected(catOn)) await ctx.peer.ask(catOn, 'release', {}, 4000).catch(() => null);
    takeCat();
    return true;
  }

  ctx.handle('summon', async () => {
    if (!(await bringCat())) {
      showNearPointer();
      return 'The cat is already here.';
    }
    return 'The cat is here.';
  });

  ctx.handle('zoomies', async () => {
    await bringCat();
    if (zoomUntil) return 'The cat is already running laps.';
    const p = pointerHere();
    zoomRect = geo.nearestScreen(screens, p);
    if (!zoomRect) throw new Error('The cat doesn’t know the screens of ' + name(me) + ' yet: try again in a moment.');
    zoomUntil = Date.now() + zoomMs;
    pending = null;
    cfg();
    // It starts at the corner nearest the pointer, and goes round clockwise.
    const corners = zoomCorners();
    let near = 0;
    corners.forEach((c, i) => { if (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(corners[near].x - p.x, corners[near].y - p.y)) near = i; });
    zoomCorner = (near + 3) % 4;
    zoomNext(null);
    ctx.after(zoomMs, endZoom);
    ctx.log('zoomies: laps around the screen for', Math.round(zoomMs / 1000), 's');
    ctx.refresh();
    return 'Zoomies! Laps around this screen for ' + Math.round(zoomMs / 1000) + ' seconds.';
  });

  ctx.handle('forget', () => {
    links = {};
    saveLinks();
    ctx.peer.send('*', 'forget', {});
    ctx.refresh();
    return 'Forgotten on every computer.';
  });

  // ---- the look picked on the page ----
  ctx.handle('pick', (a) => {
    const id = a && a.skin;
    setSkin(id);
    // Every computer gets the same cat.
    ctx.peer.send('*', 'skin', { skin: id });
    return lookLabel() + ', on every computer.';
  });

  if (typeof ctx.state === 'function') ctx.state(() => ({ skin, behind: !!ctx.settings().behind }));

  // ---- page ----
  ctx.ui.page('main', () => {
    const devs = ctx.peer.devices().filter((d) => SYSTEMS.includes(d.os));
    const kindOf = (s, nt) => (s === 'running' ? (nt ? 'warn' : 'good') : s === 'error' ? 'bad' : s === 'unsupported' ? 'warn' : undefined);
    const cards = [
      {
        title: 'Neko',
        rows: [
          { label: 'The cat is on', value: catOn ? name(catOn) : 'Nowhere yet' },
          { label: 'Your pointer is on', value: name(active.id) },
          { label: 'Here on ' + name(me), value: statusText(state, error, note), kind: kindOf(state, note) },
          { label: 'Bring the cat to this computer', button: { label: 'Call the cat', op: 'summon', primary: true } },
          { label: 'Laps around this screen at top speed, for 10 seconds', value: zoomUntil ? 'Running laps…' : undefined, button: { label: 'Zoomies', op: 'zoomies' } },
        ],
      },
    ];
    const info = skins.find(skin);
    const own = String(ctx.settings().sheet || '').trim();
    cards.push({
      title: 'Look',
      note: sheetNote ? { kind: 'warn', text: sheetNote } : undefined,
      rows: [
        {
          label: 'Shown now',
          value: own && !sheetNote ? 'Your own sprite sheet'
            : info ? info.label + ' (' + info.group + ', public domain)'
              : 'The built-in pixel cat',
        },
        ...[...skins.list().map((s) => ({ id: s.id, label: s.label, hint: 'Public domain, from The Neko Archive' })), { id: BUILTIN, label: 'Built-in pixel cat', hint: 'Drawn for this plugin' }].map((l) => ({
          label: l.label, hint: l.hint, icon: thumbOf(l.id),
          ...(l.id === skin ? { value: 'Picked', kind: 'good' } : { button: { label: 'Pick', op: 'pick', args: { skin: l.id } } }),
        })),
        { setting: 'scale' },
        { setting: 'speed' },
        { setting: 'behind' },
        { setting: 'sheet' },
      ],
    });
    cards.push({
      title: 'Your computers',
      note: devs.length ? undefined : { kind: 'info', text: 'No other computer is connected: the cat stays on this one.' },
      rows: devs.map((d) => {
        const r = remote.get(d.id);
        if (!d.has) return { label: d.name, hint: d.os, value: 'Neko isn’t on there: the cat can’t go there', kind: 'warn' };
        return { label: d.name, hint: d.os, value: r ? statusText(r.state, r.error, r.note) : 'Neko is on', kind: r ? kindOf(r.state, r.note) : 'good' };
      }),
    });
    const learned = Object.values(links).filter(validLink).sort((a, b) => b.at - a.at);
    cards.push({
      title: 'Paths between screens',
      note: { kind: 'info', text: 'Learned as your pointer moves straight from one computer to another: the cat walks to the edge the pointer left by, scratches, and comes in on the next computer where the pointer came in.' },
      rows: learned.map((l) => ({
        label: name(l.from) + ' → ' + name(l.to),
        value: 'Leaves by the ' + SIDE_WORDS[l.exit.side] + ' edge, comes in on the ' + SIDE_WORDS[l.entry.side] + ' edge' + (l.guess ? ' (guessed from the way back)' : ''),
      })).concat(learned.length ? [{ label: 'Learn them again', button: { label: 'Forget paths', op: 'forget', confirm: 'Forget every path between your screens, on every computer? The cat learns them again as you move the pointer.' } }] : []),
    });
    return cards;
  });

  // ---- start and stop ----
  ctx.onStop(() => {
    stopped = true;
    zoomUntil = 0;
    if (hasCat) ctx.peer.send('*', 'catOn', { who: '' });
    hasCat = false;
    const c = child;
    child = null;
    if (c) {
      try { c.stdin.write('{"cmd":"quit"}\n'); c.stdin.end(); } catch (e) { /* already gone */ }
      try { c.kill(); } catch (e) { /* already gone */ }
    }
  });

  if (supported) startHelper();
  else ctx.log('Neko runs on Windows, macOS and Linux only');
};
