// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// One window at an edge of the screen (ui/notch.html), and what it shows: music (lib/music.js), the shelf (lib/shelf.js), the
// other devices (lib/devices.js), ReZume and a focus timer. Everything comes from TwinDesk's events: at rest nothing here
// runs, no timer and no look at anything.
'use strict';

const fs = require('fs');
const path = require('path');
const G = require('./lib/geo.js');
const { Music } = require('./lib/music.js');
const { Shelf } = require('./lib/shelf.js');
const { Devices } = require('./lib/devices.js');
const { Lyrics } = require('./lib/lyrics.js');
const { Calendar } = require('./lib/calendar.js');
const { Clips } = require('./lib/clips.js');
const { Tasks } = require('./lib/tasks.js');
const { Ask } = require('./lib/ask.js');
const { System } = require('./lib/system.js');
const { Blue, join } = require('./lib/blue.js');
const { Wayland } = require('./lib/wayland.js');
const Bar = require('./lib/bar.js');
const Widget = require('./lib/widget.js');
const Back = require('./lib/back.js');
const { AppleGlass } = require('./lib/apple-glass.js');
const Theme = require('./lib/theme.js');
const { Capsules } = require('./lib/capsules.js');
const { Layout } = require('./lib/layout.js');
const { Board } = require('./lib/board.js');
const { Notes } = require('./lib/notes.js');
const { Island } = require('./lib/island.js');

const TABS = ['home', 'music', 'shelf', 'windows', 'devices', 'notifs', 'today', 'ask', 'clips', 'note', 'rezume', 'focus', 'power', 'notchie'];
const PAGES = { home: 'Home', music: 'Music', shelf: 'File shelf', windows: 'Windows', devices: 'Devices', notifs: 'Notifications', today: 'Today', ask: 'Ask', clips: 'Clipboard', note: 'Note', rezume: 'ReZume', focus: 'Focus timer', power: 'Batteries', notchie: 'Notchie' };
// What a shortcut can do, by group.
const nth = (n, id, label) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${id}${i + 1}`, `${label} ${i + 1}`]));
const ACTIONS = {
  Notchie: { open: 'Open or close the menu', card: 'Open or close the small card', tuck: 'Show or hide Notchie', private: 'Toggle privacy mode' },
  Media: { play: 'Play or pause', next: 'Next', prev: 'Previous', louder: 'Volume up', quieter: 'Volume down', mute: 'Mute or unmute', lyrics: 'Lyrics on or off' },
  Devices: { list: 'Open Devices', sound: 'Open Sound', bluetooth: 'Open Bluetooth', ...nth(4, 'device', 'Open connected device'), ...nth(3, 'mirror', 'Mirror connected device'), ...nth(3, 'buds', 'Connect or disconnect Bluetooth device') },
  Tools: { newnote: 'New note', newtask: 'New task', timer: 'Start, pause or continue the focus timer', stoptimer: 'Stop the focus timer', clearalerts: 'Clear all notifications' },
};
const LOW = 15; // percent
const CATCH_MS = 160; // a window is held this long at Notchie before it opens for it
const PHONES = /head|ear|buds|pods|airpod|kopfh|casque|auricular|cuffie|fones|słuchawk|наушник|навушник|kulakl|אוזניות|耳/i; // the sound goes to something worn
const cap = (s) => s[0].toUpperCase() + s.slice(1);

exports.activate = (ctx) => {
  const os = ctx.system.os;
  const extra = new Widget.Options(path.join(ctx.dataDir(), 'widget.json'));
  let s = { ...ctx.settings(), ...extra.now }; // and, for the Widget, where the taskbar or the Dock has room for it: s.bar, s.facts
  const layout = new Layout(path.join(ctx.dataDir(), 'layout.json'), TABS, true); // the pages' order and names, and pages of the person's own
  let careful = false; // a graphics driver too old to be trusted with effects
  let tucked = false; // put away with a right click, till the pointer is held at the edge
  let win = null, notch = null, at = null, displays = [], covered = false, shown = '', sound = null, stopTimer = null;
  let focus = null; // {kind: 'focus' | 'rest', ends, left (paused), whole}, or the stopwatch: {kind: 'watch', since, left (so far, paused)}
  let quiet = Date.now() + 4000; // what TwinDesk says as it starts isn't news
  const shelf = new Shelf(path.join(ctx.dataDir(), 'shelf.json'));
  let up = false; // its page is there: as it starts it is told everything, so nothing before that but news
  const say = (m) => {
    if (isle && (m.t !== 'card' || (drawn && isle.cards() && !covered))) isle.hear(m);
    if (drawn) { if (m.t === 'card' && isle.cards() && !covered) return; if (NEEDS.has(m.t)) call(m); else if (page && page.up) page.win.send(m); } else if (win && (up || m.t === 'pop')) win.send(m);
    if (m.t === 'shelf') sayInfo();
  };
  const tell = (e) => { ctx.log(e.message); say({ t: 'pop', pop: { kind: 'note', title: e.message } }); };

  // ---- what its page draws ----
  const music = new Music(ctx, (started) => { sayMusic(); if (started) readSound().catch(() => {}); if (started && s.popSong && Date.now() > quiet) say({ t: 'song' }); }, () => s.devicesMedia);
  const sayMusic = () => say({ t: 'music', music: music.view(), places: music.places(), on: music.on(), level: music.level() });
  const devices = new Devices(ctx, () => { say({ t: 'devices', devices: devices.list() }); sayDetail(); });
  let detail = ''; // the device whose page is open
  const sayDetail = () => { if (detail) say({ t: 'detail', id: detail, device: devices.detail(detail) }); };
  const rezume = () => { const o = ctx.control.rezume.offer(); return o && { kind: o.kind, title: o.title || o.name || o.app, app: o.app, icon: o.icon }; };
  const rezumeOn = () => { try { return ctx.control.get('rezume.on') === true; } catch (_) { return true; } }; // TwinDesk without that switch
  const style = () => G.styleOf(s, notch);
  // What Notchie has on, put on in its own tab.
  const wearFile = path.join(ctx.dataDir(), 'wear.json'), wearable = (v) => (Array.isArray(v) ? [...new Set(v)].filter((x) => typeof x === 'string' && /^[a-z]{1,12}$/.test(x)).slice(0, 4) : []);
  let wear = [];
  try { wear = wearable(JSON.parse(fs.readFileSync(wearFile, 'utf8'))); } catch (_) { /* nothing yet */ }
  function dress(m) {
    if (['notchie', 'cat', 'bunny', 'eyes'].includes(m.face)) return ctx.save({ face: m.face });
    wear = wearable(m.wear);
    fs.writeFileSync(wearFile, JSON.stringify(wear));
    return say(look());
  }
  // What opens the tray. With the small card first, the pointer on it only brings that.
  const opening = () => (s.peek !== 'tray' && s.open === 'hover' ? 'click' : s.open);
  const look = () => {
    const { theme, accent, motion, wait, edge, waves, devicesMedia, wheel, face, look: looks, blink, sleep, acts, shift, dance, frames, battery, right, lyrics, titles, stay, tuck, desks, clock, ring, hours, week, topClock, tabColors, wider, taller, alive, show, high, trayHigh, lyricsLook, restLyrics, lineWide, glow, popReply, pending, notchLine, cardNews, cardLive, cardShelf, hello } = calmed();
    const k = G.scale(s), own = style() === 'notch', d = G.displayOf(displays, s), widget = G.widget(s) && s.bar, px = (v) => v / k;
    // The page is drawn k times as big, a Mac's notch is not.
    return { t: 'look', look: { plain: careful, apple: useApple(), style: style(), narrow: s.width === 'narrow' && !(notch && own) && !widget && !G.aside(s), place: G.place(s), custom: custom(), moves: custom() && !s.lock, k,
     aside: G.aside(s), mid: at && at.mid !== null ? px(at.mid) : 0, flat: (at && at.flat) || {}, back: (at && at.back) || '', bar: widget ? { size: px(widget.size), side: px(widget.side), gap: px(G.BESIDE), px: widget.size, w: Object.fromEntries(Widget.OPTIONS.map((x) => [x.key, s[x.key]])) } : null, match: s.wPanel === 'taskbar' ? dim.bar || (dim.light ? '#f3f3f3' : '#222122') : s.wPanel === 'solid' ? s.wBack : '', glass: s.glass, level: s.level, shut: s.shut, shutColour: s.shutColour, veil: s.veil, glassTint: s.glassTint, tone: s.tone, real: material(), sysLight: dim.app, kind: kind(), light: s.tone === 'auto' ? (G.widget(s) ? dim.light : dim.app) : s.tone === 'light', locked: s.lock, paint: { colour: s.back, clear: s.clear, desktop: wantsDesktop() ? dim.desktop : '', screen: d && at ? { w: px(d.width), h: px(d.height), x: px(at.x - d.x), y: px(at.y - d.y) } : null },
      q: G.rest(s), notch: notch && own ? { width: notch.width / k, height: notch.height / k } : null, under: notch && !own ? notch.height / k : 0, theme, accent, motion, open: opening(), wait, edge, waves, devicesMedia, wheel, face, looks, blink, sleep, acts, shift, dance, frames, saver: battery !== 'same', away: battery === 'hide', right, lyrics, titles, stay, private: s.private, windows: canWindows(), mac: ctx.system.os === 'mac', sized: wayland.moves && !!frame, tabs: tabs(), minutes: { focus: s.focus, rest: s.rest }, tuck, desks, clock, ring, hours, week, topClock, tabColors, wider, taller, peek: s.peek !== 'tray' && s.peekOpen, last: lastTab, calm: alive === 'off', tucked, wear, live: show === 'live', high: high === 'lock' ? trayHigh : 0, beside: lyricsLook === 'beside', restLyrics, lineWide, glow: glow && !s.private, popReply, pending, notchLine, cardNews, cardLive, cardShelf, hello, layout: layout.look(), isle: suits() } };
  };
  // Without animations each of them is off, whatever is picked; with an old graphics driver only what is drawn again and again.
  const calmed = () => ({ ...s, ...(careful ? { waves: false, frames: 'saver' } : {}), ...(s.still ? { motion: 'none', alive: 'off', waves: false, blink: false, acts: false, shift: false, dance: 'off', look: false, titles: false, frames: 'saver' } : {}) });
  const custom = () => (G.widget(s) ? s.widgetAt : s.place) === 'manual';
  // The Widget looks as what the computer has itself, or as another one.
  const kind = () => (s.widget !== 'auto' ? s.widget : os === 'win' ? 'windows' : os === 'mac' ? 'mac' : /KDE/i.test(process.env.XDG_CURRENT_DESKTOP || '') ? 'kde' : 'gnome');
  // Behind it: is the system dark, and for Mica the desktop's picture. Read when wanted; the system says when its colours change.
  const dim = { light: false, app: false, desktop: '', at: 0, bar: '' };
  const wantsDesktop = () => !material() && (G.widget(s) ? kind() === 'windows' && ['acrylic', 'mica'].includes(s.wPanel) : ['mica', 'acrylic'].includes(s.theme));
  async function readDesktop(ms = 0) {
    if (!wantsDesktop() || Date.now() - dim.at < ms) return;
    dim.at = Date.now();
    const url = await Bar.desktop(os);
    if (url !== dim.desktop) { dim.desktop = url; say(look()); }
  }
  // ---- what the Widget can say while nothing plays: only the one that is wanted is asked for ----
  const wants = (k) => G.widget(s) && (s.wShow === k || (s.wShow === 'lines' && [s.wLine1, s.wLine2].some((x) => Widget.NEEDS[x] === k)) || (['auto', 'turns'].includes(s.wShow) && ['device', 'notif', 'shelf'].includes(k)));
  let power = null;
  function sayInfo() {
    if (!G.widget(s) || !win || !up) return;
    const info = {}, quiet2 = (fn) => { try { return fn(); } catch (_) { return null; } };
    if (wants('device')) {
      const all = ctx.control.devices.list().filter((d) => d.connected), d = all.find((x) => x.id === s.wDevice) || (!s.wDevice && all.sort((a, b) => b.phone - a.phone)[0]) || null, known = s.wDevice && ctx.control.devices.list().find((x) => x.id === s.wDevice);
      info.device = d ? { on: true, id: d.id, battery: d.battery !== null ? `${d.battery}%${d.charging ? ', charging' : ''}` : 'Battery unknown', state: 'Connected', title: d.name, text: [d.battery !== null && `${d.battery}%`, d.charging ? 'charging' : 'connected'].filter(Boolean).join(', ').replace(/^c/, 'C'), icon: d.phone ? 'phone' : 'computer' } : { on: false, battery: 'Not connected', state: 'Not connected', title: known ? known.name : 'TwinDesk', text: known ? 'Not connected' : 'No device connected', icon: known && !known.phone ? 'computer' : 'phone' };
    }
    if (wants('battery')) info.battery = power ? { on: true, title: `${power.level}%`, text: power.charging ? 'Charging' : 'On battery', icon: power.charging ? 'bolt' : 'low' } : { on: false, title: 'No battery', text: 'On mains power', icon: 'bolt' };
    if (wants('system')) { const l = Widget.load(); info.system = { on: true, cpu: `CPU ${l.cpu === null ? '–' : `${l.cpu}%`}`, memory: `Memory ${l.memory}%`, title: `CPU ${l.cpu === null ? '–' : `${l.cpu}%`}`, text: `Memory ${l.memory}%`, icon: 'chip' }; }
    if (wants('shelf')) info.shelf = { on: shelf.size > 0, title: shelf.size === 1 ? '1 file' : `${shelf.size} files`, text: 'On the shelf', icon: 'shelf' };
    if (wants('notif')) {
      const all = s.private ? [] : ctx.phone.devices().flatMap((p) => quiet2(() => ctx.phone.notifications.list(p.id)) || []).concat(s.sysNotify ? system.list() : []), n = all.sort((a, b) => b.at - a.at)[0];
      info.notif = n ? { on: true, title: String(n.title || n.appName || '').slice(0, 80), text: String(n.text || n.appName || '').slice(0, 120).replace(/\s+/g, ' '), icon: 'bell' } : { on: false, title: 'Notifications', text: s.private ? 'Hidden' : 'Nothing new', icon: 'bell' };
    }
    say({ t: 'info', info });
  }
  let stopLoad = null;
  function followInfo() { // CPU and memory: each five seconds, while that is what it shows
    const on = wants('system');
    if (on && !stopLoad) { Widget.load(); ctx.after(1200, sayInfo); stopLoad = ctx.every(5000, () => { if (!covered) sayInfo(); }); } else if (!on && stopLoad) { stopLoad(); stopLoad = null; }
    if (wants('battery')) ctx.events.now('computer.battery').then((x) => { power = x; sayInfo(); }).catch(() => {});
  }
  const readLight = () => { try { const v = Bar.light(), a = !require('electron').nativeTheme.shouldUseDarkColors; if (v !== dim.light || a !== dim.app) { dim.light = v; dim.app = a; say(look()); ctx.after(1500, () => readColour().catch(() => {})); } } catch (_) { /* a test without a window */ } };
  try { const { nativeTheme } = require('electron'); nativeTheme.on('updated', readLight); ctx.onStop(() => nativeTheme.off('updated', readLight)); } catch (_) { /* as above */ }
  // The taskbar's own colour, looked at once as the Widget starts and when the system's colours change.
  async function readColour() {
    const d = G.displayOf(displays, s), w = d && d.work;
    if (!G.widget(s) || os !== 'win' || s.wPanel !== 'taskbar' || !w || covered) return;
    const h = d.y + d.height - w.y - w.height;
    if (h < 20) return;
    const c = await Bar.colour(d, [{ x: 0, y: w.y - d.y + w.height, width: d.width, height: h }]);
    if (c && c !== dim.bar) { dim.bar = c; say(look()); }
  }
  async function readBar() { if (!G.widget(s)) return; bars = await Bar.facts(os); if (G.widget(s) && win) settle(); }
  let bars = null;
  // Has this computer a battery? Asked once, the first time its ring is wanted; how full it is the page knows itself.
  let cell = null;
  // The batteries of the connected devices, as TwinDesk has them: said while the tray is open.
  const cells = () => ctx.control.devices.list().filter((d) => d.connected && d.battery !== null).map((d) => ({ id: d.id, name: d.name, phone: !!d.phone, level: d.battery / 100, charging: !!d.charging })).sort((a, b) => b.phone - a.phone);
  const sayCells = () => { if (shown) say({ t: 'cells', cells: cells() }); };
  const sayCell = () => {
    if (s.ring !== 'battery') return;
    if (cell !== null) { say({ t: 'battery', has: cell }); return; }
    ctx.events.now('computer.battery').then((x) => { cell = !!x; say({ t: 'battery', has: cell, now: x || null }); }).catch(() => {});
  };
  const all = () => { say(look()); sayInfo(); state(); };
  const state = () => { sayCell(); sayMusic(); say({ t: 'shelf', count: shelf.size }); say({ t: 'rezume', offer: rezume() }); say({ t: 'focus', focus: focusView() }); };

  // ---- closed without a page (lib/island.js), where TwinDesk draws it: the page is fetched as it is needed and goes again after ----
  const NEEDS = new Set(['toggle', 'card', 'carry']);
  let drawn = false; // what shows has no page
  let page = null; // one on its way, or that waits unseen: {win, up, r, to}
  let calls = []; // what it is told first
  let stepped = false;
  let under = null; // the drawn one, a moment longer
  const suits = () => !!isle && !G.widget(s) && (ctx.window.lens || !['glass', 'dynamic'].includes(s.theme)) && !(notch && style() === 'notch') && !wayland.kind;
  const isle = !ctx.window.draws ? null : new Island({
    shape: (r, to) => { if (drawn) shape(r, to); }, size: () => ({ w: at.width, h: at.height }), away: (on) => away(on), told: (l) => watch(l), unplay: () => music.dismiss(), photo: (id, device) => photo(id, device), shelved: (id) => small(id), play: () => music.act('toggle', { pos: 0 }), skip: (a) => music.act(a, { pos: 0 }), look: () => music.look(), send: (t, o) => { Promise.resolve(got({ ...o, t })).catch(tell); }, glance: () => { Promise.resolve(got({ t: 'glance' })).catch(tell); },
    fetch: () => fetch(), give: () => { fetch(); give(); },
    cursor: () => { try { return require('electron').screen.getCursorScreenPoint(); } catch (_) { return null; } },
    pixels: (url) => require('electron').nativeImage.createFromBuffer(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')).resize({ width: 20, height: 20 }).toBitmap(),
    // How light a picture is at these parts of it, 0 to 255.
    light: (url, parts) => {
      const i = require('electron').nativeImage.createFromBuffer(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')), { width: w, height: h } = i.getSize(); let n = 0, all = 0;
      for (const [x, y, pw, ph] of parts) {
        const l = Math.min(w - 2, Math.max(0, Math.round(x * w))), t = Math.min(h - 2, Math.max(0, Math.round(y * h))), b = i.crop({ x: l, y: t, width: Math.max(1, Math.min(w - l, Math.round(pw * w))), height: Math.max(1, Math.min(h - t, Math.round(ph * h))) }).resize({ width: 12, height: 12 }).toBitmap();
        for (let k = 0; k + 3 < b.length; k += 4) { n += b[k] * 0.11 + b[k + 1] * 0.59 + b[k + 2] * 0.3; all++; }
      }
      return all ? n / all : null;
    },
    move: (m) => moveTo({ ...m, x: at.x + m.dx, y: at.y + m.dy }),
  });
  // Something the closed one doesn't show.
  function call(m) {
    if (m.t === 'toggle' && !covered && isle.toggle(m)) return;
    if (m.t === 'carry' && m.at !== 'start' && !calls.length) return;
    calls.push(m); if (calls.length > 8) calls.shift();
    if (covered) return;
    fetch(); give();
  }
  function fetch() {
    if (!drawn || page || !at) return;
    const mine = ctx.window.open({ html: 'ui/notch.html', at: spot(), display: (G.displayOf(displays, s) || {}).id, width: at.width, height: at.height, over: true, transparent: true, focusable: false, focus: false }), p = page = { win: mine, up: false, r: null, to: null };
    mine.shape({ x: 0, y: 0, width: 1, height: 1 }); if (os === 'mac') mine.clickThrough(true);
    mine.on('message', (m) => { if (page !== p) { if (win === mine) Promise.resolve(got(m)).catch(tell); return; } if (m && m.t === 'ready') { p.up = true; mine.send({ t: 'wait' }); all(); if (lastGlass) mine.send(lastGlass); mine.send({ t: 'step', on: stepped }); mine.send({ t: 'left', list: [...isle.unseen.values()] }); give(); } else if (m && m.t === 'shape') { p.r = m.r; p.to = m.to; } });
    mine.on('closed', () => { if (page === p) page = null; });
    idlePage();
  }
  // Not wanted after all.
  let dropPage = null;
  function idlePage() { if (dropPage) dropPage(); dropPage = ctx.after(30000, () => { dropPage = null; if (page) { if (isle.inside) { idlePage(); return; } noPage(); } }); }
  function noPage() { const p = page; page = null; if (p) p.win.close(); }
  function give() {
    if (!drawn || !page || !page.up || !(isle.want || calls.length)) return;
    const p = page, old = win;
    const card = isle.onCard, waiting = isle.leftNews(isle.want === 'click' || calls.some((m) => m.t === 'toggle'));
    p.win.send({ t: 'take', how: isle.want, inside: isle.inside || isle.want === 'click', bar: isle.mode === 'bar', tucked: isle.tucked, card, waiting, ...isle.going2 });
    if (material() || glassy()) p.win.send({ t: 'mat' });
    for (const m of calls) p.win.send(m);
    calls = []; page = null; drawn = false; up = true;
    win = p.win; frame = null; over = null; hadShape = null; cutTo = null;
    watchPage(p.win, true); own(null, p.win); isle.close();
    shape(p.r, p.to);
    under = old; ctx.after(2000, () => old.close()); // there till the page has painted ('here')
  }
  // Closed for a while: the page goes, and what it showed is drawn again without one.
  function toIsle() {
    if (!suits() || drawn || !win || covered || shown) return;
    const old = win;
    openWindow(true);
    ctx.after(250, () => old.close());
  }

  // ---- the window ----
  const where = () => { const d = G.displayOf(displays, s); s.facts = bars; s.bar = d && G.widget(s) ? G.bar(d, s, os) : null; notch = G.notchOf(d, s); at = d ? G.spot(d, s, notch, os) : { ...G.full(s, notch), place: G.place(s), plain: true, x: 0, y: 0 }; return d; };
  // Right at the display's edge TwinDesk keeps it there; anywhere else it has a point of its own.
  const spot = () => (at.plain ? at.place : { x: at.x, y: at.y });
  async function open() {
    displays = await ctx.window.displays();
    const d = where();
    const old = win;
    win = null; noPage();
    if (old) { old.close(); if (drawn) isle.close(); }
    openWindow(suits());
  }
  function openWindow(bare) {
    const d = G.displayOf(displays, s);
    up = false; drawn = bare;
    const had = windows(), mine = win = ctx.window.open({ ...(bare ? { draw: true } : { html: 'ui/notch.html' }), at: spot(), display: d ? d.id : undefined, width: at.width, height: at.height, over: true, transparent: true, focusable: false, focus: false });
    frame = windows().find((w) => !had.includes(w)) || null;
    own(frame, mine); free(); over = null;
    cutTo = { x: 0, y: 0, width: 1, height: 1 }; // nothing of it until its page says what shows
    if (!mine.shape(cutTo)) touch();
    if (covered) mine.hide();
    if (!bare) { watchPage(mine); return; }
    mine.on('pointer', (e) => { if (win === mine && drawn) isle.on(e); });
    mine.on('drop', (paths) => { if (win === mine) dropped(paths); });
    mine.on('shown', () => { if (win === mine) blue.hook(); });
    mine.on('closed', () => { if (win !== mine) return; win = null; isle.close(); noPage(); ctx.after(2000, () => { if (!win) reopen(); }); });
    isle.hear(look());
    isle.open(mine, { w: at.width, h: at.height });
    state(); step();
  }
  function watchPage(mine, heard) {
    if (!heard) mine.on('message', (m) => { if (win === mine) Promise.resolve(got(m)).catch(tell); });
    mine.on('drop', dropped);
    mine.on('shown', () => { if (win !== mine) return; wayland.settle(placed); blue.hook(); });
    // Not closed by us: it comes back.
    mine.on('closed', () => { if (win !== mine) return; win = null; ctx.after(2000, () => { if (!win) reopen(); }); });
  }
  // Windows gives an app's window a button on the taskbar whenever it thinks it should; one that belongs to another, which never
  // shows, gets none.
  const windows = () => { try { return require('electron').BrowserWindow.getAllWindows(); } catch (_) { return []; } };
  const four = Back.four(ctx), back = four ? new Back.Back4(ctx) : new Back.Back(ctx.log);
  function own(w, mine) {
    if (!w && !four) return;
    const its = four ? mine : w;
    back.own(its);
    if (apple.can && w) w.on('move', () => { if (frame === w) putApple(); }); mine.on('hidden', () => { back.put(null); apple.put(null); }); mine.on('shown', () => { putApple(); if (w) w.moveTop(); back.again(); say({ t: 'mat' }); }); mine.on('closed', () => { if (back.w === its) back.drop(); });
  }
  // Windows' own material, where it is wanted and there is one.
  const material = () => { if (careful) return ''; const k = G.widget(s) ? (kind() === 'windows' && ['acrylic', 'mica'].includes(s.wPanel) ? s.wPanel : '') : ['acrylic', 'mica'].includes(s.theme) ? s.theme : ''; return Back.real(ctx) && !(notch && style() === 'notch') ? k : ''; };
  // Liquid glass: what is behind it, looked at as it rests, as the pointer comes and as another app comes to the front.
  const glassy = () => (G.widget(s) ? kind() === 'mac' : ['glass', 'dynamic'].includes(s.theme));
  // TwinDesk 4 doesn't say which graphics there are: Windows' own list of them does.
  const graphics = async () => Back.cards((await Promise.all(['MatchingDeviceId', 'DriverVersion'].map((v) => new Promise((ok) => {
    require('child_process').execFile('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}', '/s', '/v', v], { windowsHide: true, timeout: 5000, maxBuffer: 4 << 20 }, (e, out) => ok(String(out || '')));
  })))).join('\n'));
  // Intel's drivers from before 2022 (27.x and older) take Windows down with them now and then (video errors 0x113, 0x116). With one of
  // those nothing stands behind Notchie, the screen isn't looked at, and nothing is drawn again and again.
  async function driver() {
    if (os !== 'win') return;
    try {
      const l = four ? await graphics() : (await require('electron').app.getGPUInfo('basic')).gpuDevice || [], d = l.find((x) => x.vendorId === 0x8086), others = l.some((x) => [0x10de, 0x1002].includes(x.vendorId)), [major] = String((d && d.driverVersion) || '99').split('.').map(Number);
      careful = !!d && !others && major < 30;
      if (careful) { ctx.log(`graphics driver ${d.driverVersion}: from before 2022, so without effects`); back.use(material()); say(look()); ctx.refresh(); }
    } catch (_) { /* not told */ }
  }
  // On a Mac it is Apple's own. Dynamic glass has a picture of the screen where that may be taken; else Apple's is behind it too.
  const apple = new AppleGlass({ log: ctx.log, platform: os === 'mac' ? process.platform : '', changed: () => { say(look()); putApple(); } });
  const wantsApple = () => apple.can && glassy() && (G.widget(s) || s.theme === 'glass' || !Back.may(''));
  const useApple = () => { if (wantsApple()) apple.start(); else apple.stop(); return apple.ready; };
  let appleAt = null, held = null; // held: where it is while it is dragged
  function putApple(m = appleAt) {
    appleAt = m;
    const its = four ? held || at : frame && !frame.isDestroyed() && frame.getBounds(), w = its && win && !covered && m && m.r && its, r = m && m.r;
    apple.put(w && [r.x, r.y, r.w, r.h, m.round].every(Number.isFinite) && r.w > 0 && r.h > 0 ? { x: w.x + r.x, y: w.y + r.y, w: r.w, h: r.h, r: m.round, f: [0, 1, 2, 3].map((i) => (m.flat && m.flat[i] ? 1 : 0)), dark: !m.light } : null);
  }
  let grabbing = false, lastGlass = null; // lastGlass: for a page on its way
  async function grab() {
    const d = G.displayOf(displays, s), M = 40;
    if (!glassy() || grabbing || covered || !d || !at) return;
    const may = !careful && Back.may(wayland.kind); // an old driver isn't asked for the screen: there it is the wallpaper
    if (!may && os === 'mac') return;
    grabbing = true;
    try {
      const k = G.scale(s), r = { x: at.x - d.x - M, y: at.y - d.y - M, width: at.width + 2 * M, height: at.height + 2 * M };
      let g = may ? await Back.look(d, r).catch((e) => { ctx.log(`glass: ${e.message}`); return null; }) : null;
      if (!g && os !== 'mac') g = await Bar.wall(d, r, os);
      if (g && glassy()) say(lastGlass = { t: 'glass', whole: !!g.wall, url: g.url, x: (g.x - M) / k, y: (g.y - M) / k, w: g.width / k, h: g.height / k });
    } catch (e) { ctx.log(`glass: ${e.message}`); } finally { grabbing = false; }
  }
  // Clicked, the taskbar comes in front of what is on it and stays there: while Notchie is on it, it is put on top again once a
  // second (16 millionths of one). Nothing is drawn for that.
  let raising = null;
  function keepUp() {
    const want = os === 'win' && (G.widget(s) || s.taskbar === 'over');
    back.onBar(want ? (G.displayOf(displays, s) || {}).id || 'main' : '');
    if (want === !!raising) return;
    if (want) raising = ctx.every(1000, () => { back.up(); }); else { raising(); raising = null; }
  }
  // Wayland: the desktop is asked to put the window where it belongs, as it shows and as its place changes.
  const wayland = new Wayland({ log: ctx.log, pid: (four && ctx.window.pid()) || process.pid, platform: os === 'linux' ? 'linux' : os, x11: process.argv.some((a) => /^--ozone-platform(-hint)?=x11$/.test(a)) });
  const reopen = () => open().catch((e) => ctx.log(`window: ${e.message}`));
  let cutTo = null, dpr = 0, frame = null, over = null, dragged = false;
  // Wayland cuts no window: there it is as big as what shows of it, and what is under the rest can be clicked. The desktop sizes and
  // moves it in one go; sized by us and then moved by the desktop, it would show beside its place in between. A window of a fixed size
  // refuses that, so it may have any (and still can't be sized by hand).
  const free = () => { if (wayland.moves && frame && !frame.isDestroyed()) { frame.setMinimumSize(1, 1); frame.setMaximumSize(4000, 3000); } };
  // A Mac cuts none either: there it is never sized, and takes the pointer only where Notchie is. Its page says when the pointer comes
  // or goes; looked at now and then too, as nobody hears of a pointer that brings files.
  function touch() {
    if (os !== 'mac' || !win || covered || dragged || !at) return;
    let p;
    try { p = require('electron').screen.getCursorScreenPoint(); } catch (_) { return; } // a test without a window
    const c = cutTo || { x: 0, y: 0, width: at.width, height: at.height }, x = p.x - at.x - c.x, y = p.y - at.y - c.y, on = x >= -2 && y >= -2 && x <= c.width + 2 && y <= c.height + 2;
    if (on !== over) { over = on; win.clickThrough(!on); }
  }
  if (os === 'mac') ctx.every(100, touch);
  const placed = () => { const c = cutTo || { x: 0, y: 0, width: at.width, height: at.height }; return { x: at.x + c.x, y: at.y + c.y, width: c.width, height: c.height, place: at.place, dpr, display: G.displayOf(displays, s) }; };
  const shape = (r, to) => { // r: null, room for all of it as it moves; to: what it is going to be
    if (!win) return;
    hadShape = r;
    const c = cutTo = r && G.cut(s, r, notch, at);
    if (os === 'mac') { if (!r && to) cutTo = G.cut(s, to, notch, at); touch(); return; }
    if (wayland.moves) { const r2 = placed(); if (!frame) win.place({ width: r2.width, height: r2.height }); wayland.put(r2); return; }
    win.shape(c);
  };
  // To its place, without closing it.
  const settle = () => { where(); if (!win) return; noPage(); if (wayland.moves) { shape(hadShape); keepUp(); say(look()); return; } win.place({ at: spot(), display: (G.displayOf(displays, s) || {}).id, width: at.width, height: at.height }); keepUp(); if (cutTo) shape(hadShape); back.again(); if (four) putApple(); say(look()); };
  let hadShape = null, grabSoon = null;
  // The displays, looked at as the menu opens: another resolution, or a taskbar somewhere else.
  async function check() {
    readDesktop(60000).catch(() => {});
    const was = JSON.stringify(displays), now = await ctx.window.displays();
    if (JSON.stringify(now) === was || !win) return;
    displays = now;
    const n = JSON.stringify(notch); where();
    if (JSON.stringify(notch) === n) settle(); else reopen();
  }
  // As the displays change TwinDesk gives its windows the size they opened with: on Wayland to the one it has once more.
  if (wayland.moves) try {
    const { screen } = require('electron'), again = () => ctx.after(400, () => { if (win) { free(); check().then(() => shape(hadShape)).catch(() => {}); } }), all2 = ['display-added', 'display-removed', 'display-metrics-changed'];
    for (const e of all2) screen.on(e, again);
    ctx.onStop(() => { for (const e of all2) screen.off(e, again); });
  } catch (_) { /* a test without a window */ }
  // Dragged (Position › Custom): the window follows the pointer, and where it is let go is its place.
  function moveTo(m) {
    if (!win || !custom() || s.lock || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
    if (wayland.kind) { if (!m.end || !wayland.moves || !Number.isFinite(m.dx) || !Number.isFinite(m.dy)) return; m = { ...m, x: at.x + m.dx * wayland.factor, y: at.y + m.dy * wayland.factor }; } // it knows only how far it was dragged
    const widget = G.widget(s); // it goes along its bar
    dragged = !m.end;
    held = m.end ? null : { x: Math.round(m.x), y: widget ? at.y : Math.round(m.y) };
    if (held) { win.place({ at: held }); back.again(); if (four) putApple(); return; }
    const r = { x: m.x + m.px, y: m.y + m.py, width: m.w, height: m.h }, cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const d = displays.find((x) => cx >= x.x && cx < x.x + x.width && cy >= x.y && cy < x.y + x.height) || G.displayOf(displays, s);
    if (!d) return;
    const to = { ...(widget ? { widgetX: Math.round(Math.min(100, Math.max(0, (cx - d.x > d.width / 2 ? r.x + r.width - d.x : r.x - d.x) / d.width * 100)) * 100) / 100 } : G.dropped(d, s, r, m.gap, os)), display: d.primary && !s.display ? '' : d.id };
    if (['atX', 'atY', 'widgetX', 'display'].some((k) => k in to && to[k] !== s[k])) ctx.save(to); else settle();
  }

  // ---- what is done in it ----
  let dropTo = '';
  function dropped(paths) {
    const to = dropTo;
    dropTo = '';
    if (!paths.length) return;
    if (to === 'share') { ctx.computer.share(paths).catch(tell); return; }
    if (!to) { shelf.add(paths); say({ t: 'shelf', count: shelf.size, items: shelf.view() }); say({ t: 'pop', pop: { kind: 'kept', n: paths.length } }); return; }
    send(paths, to);
  }
  async function send(paths, to) {
    try { await ctx.control.send(paths, to); if (!s.popSend) say({ t: 'pop', pop: { kind: 'sent', n: paths.length, name: ctx.deviceName(to) } }); } catch (e) { tell(e); }
  }
  // ---- this computer's windows: asked when the tab opens and after something was done ----
  const canWindows = () => !!ctx.computer.can().windows;
  async function listWindows() { say({ t: 'windows', board: await ctx.computer.windows.board() }); }
  async function window(m) {
    const id = Number(m.id), W = ctx.computer.windows, p = m.part;
    if (m.a === 'desk') { await W.desktop(String(m.desk), m.id === undefined ? undefined : id); ctx.after(m.id === undefined ? 700 : 300, () => { if (shown === 'windows') listWindows().catch(tell); }); return; }
    if (m.a === 'snap') await W.snap(id, p ? { x: Number(p[0]), y: Number(p[1]), width: Number(p[2]), height: Number(p[3]) } : null, { next: m.next === true, display: m.display });
    else await W.act(id, String(m.a));
    if (m.a === 'snap') await W.act(id, 'front');
    ctx.after(400, () => { if (shown === 'windows') listWindows().catch(tell); });
  }

  // ---- a window held by its title bar and brought here: the desktops or the part of a screen to let it go on. Heard of only while that's on ----
  const canCarry = () => canWindows() && !ctx.events.why('computer.windowDrag');
  let carrying = 0, resting = null; // 1: asked for the screens and desktops, 2: they show; resting: held there a moment, not only passing
  const passed = () => { if (resting) { resting(); resting = null; } };
  function carry(e) {
    if (!win || covered) return;
    const f = at, x = e.x - at.x, y = e.y - at.y;
    const edge = (at.mid !== null ? (at.place === 'left' ? x : f.width - x) : at.place.startsWith('bottom') ? f.height - y : y) - (G.widget(s) ? s.bar.size : 0), in2 = (px, py) => (at.mid !== null ? Math.abs(y - at.mid) < 130 : x > px && x < f.width - px) && edge >= -4 && edge < py;
    const at2 = { x, y, w: f.width, h: f.height };
    if (e.at === 'end') { passed(); if (carrying === 2) say({ t: 'carry', at: 'end', id: e.id, ...at2 }); carrying = 0; return; }
    if (!carrying && in2(f.width * 0.22, 46)) {
      if (resting) return;
      resting = ctx.after(CATCH_MS, () => {
        resting = null;
        carrying = 1;
        ctx.computer.windows.board().then((board) => { if (carrying !== 1) return; carrying = 2; say({ t: 'carry', at: 'start', board, id: e.id, ...at2 }); }).catch(() => { carrying = 0; });
      });
    } else if (!carrying) passed();
    else if (carrying === 2) {
      if (in2(-30, 215 * G.scale(s) + (notch ? notch.height : 0))) say({ t: 'carry', at: 'move', ...at2 }); else { carrying = 0; say({ t: 'carry', at: 'off' }); }
    }
  }

  // ---- Bluetooth devices that connect or leave. One that TwinDesk is connected to as well says so itself ----
  const windowOf = () => { try { return require('electron').BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /notchie\/ui\/notch\.html/.test(w.webContents.getURL())) || null; } catch (_) { return null; } };
  const blue = new Blue({ os, log: ctx.log, window: windowOf, told: ctx.computer.onDevices, read: async () => (await ctx.computer.bluetooth.get()).devices, said: (d) => {
    if (d.audio) readSound().catch(() => {});
    if (shown === 'devices') readBluetooth().catch(() => {});
    if (devices.list().some((x) => x.connected && x.name === d.name) || Date.now() < quiet) return;
    say({ t: 'pop', pop: { kind: 'blue', on: d.connected, title: d.name, audio: d.audio } });
  } });

  // ---- this computer's own notifications, once they are turned on ----
  const system = new System({ os, log: ctx.log, changed: () => alerts(), heard: (x) => { if (s.popNotify && !tucked && Date.now() > quiet) say({ t: 'pop', pop: { kind: 'notify', title: x.title || x.appName, text: x.text, app: x.appName, id: x.id, icon2: s.private ? '' : x.icon } }); } });
  const useSystem = () => { if (s.sysNotify && System.on(os)) system.start(); else system.stop(); };

  // ---- TwinDesk's own pill at the top (Notifications › Pop-ups): what it shows isn't shown twice, and Notchie makes way for it ----
  const capsules = new Capsules(() => step(), ctx);
  function step() {
    const d = displays.find((x) => x.primary), here = at && d && (G.displayOf(displays, s) || {}).id === d.id;
    stepped = !!here && capsules.on && at.place === 'top';
    say({ t: 'step', on: stepped });
  }
  const NOTICE_MS = 150; // its window is there by then

  // The picture of the app it is from, as the phone gave it.
  const iconOf = (x) => { try { return (ctx.phone.apps.list(x.device).find((a) => a.id === x.app) || {}).icon || ''; } catch (_) { return ''; } };

  // ---- the phones' notifications: TwinDesk keeps them, and they are read while their tab shows ----
  function alerts() {
    if (shown !== 'notifs' && shown !== 'home') return;
    let off = 0;
    const list = [], phones = ctx.phone.devices();
    if (!s.private) for (const p of phones) { try { for (const x of ctx.phone.notifications.list(p.id)) list.push({ ...x, device: p.id, from: phones.length > 1 ? p.name : '', text: String(x.text || '').slice(0, 1000), actions: (x.actions || []).filter((a) => a.label).slice(0, 3) }); } catch (_) { off++; } }
    if (!s.private && s.sysNotify) for (const x of system.list()) list.push({ id: x.id, device: '', from: 'This computer', app: x.app, appName: x.appName, title: x.title, text: x.text, at: x.at, reply: false, picture: !!x.picture, actions: [] });
    const news = list.sort((a, b) => b.at - a.at).slice(0, 40), icons = {};
    for (const x of news) if (x.app && x.device && !(x.app in icons)) icons[x.app] = iconOf(x);
    if (!s.private && s.sysNotify) for (const x of system.list()) if (x.icon) icons[x.id] = x.icon;
    say({ t: 'notifs', icons, list: news, phones: phones.length, off: off > 0 && off === phones.length, system: s.sysNotify, why: s.sysNotify ? system.why : '' });
  }
  async function alert(m) {
    const N = ctx.phone.notifications, id = String(m.id), dev = String(m.device);
    if (m.a === 'on') return void ctx.control.pages.open('notifications');
    if (id.startsWith('sys:')) { system.dismiss(id); return void alerts(); }
    if (m.a === 'clear') { system.clear(); for (const p of ctx.phone.devices()) { try { for (const x of N.list(p.id)) await N.dismiss(x.id, p.id); } catch (_) { /* off for that one */ } } }
    else if (m.a === 'reply') await N.reply(id, String(m.text || '').slice(0, 2000), dev);
    else if (m.a === 'act') await N.act(id, Number(m.i), dev);
    else if (m.a === 'dismiss') await N.dismiss(id, dev);
    ctx.after(250, alerts);
  }

  // Those nobody has looked at: is each still on its phone? Asked only while there are any.
  let waits = [], stopWait = null;
  function watch(l) {
    waits = l.map((x) => ({ id: String(x.id), device: String(x.device || '') }));
    if (!waits.length) { if (stopWait) { stopWait(); stopWait = null; } return; }
    stopWait ||= ctx.every(15000, () => {
      const gone = waits.filter((x) => { if (!x.device) return !system.list().some((y) => y.id === x.id); try { return !ctx.phone.notifications.list(x.device).some((y) => y.id === x.id); } catch (_) { return true; } }).map((x) => x.id); // (a phone that has gone took them along)
      if (gone.length) say({ t: 'unseen', gone });
    });
  }

  // ---- what was copied, the note, the shortcuts ----
  const clips = new Clips(() => { sayClips(); });
  const sayClips = () => { if (shown === 'clips') say({ t: 'clips', on: s.clips, clips: clips.view() }); };
  const notes = new Notes(path.join(ctx.dataDir(), 'notes.json'), { log: ctx.log, want: () => s.sharedNotes, changed: () => { if (shown === 'note') sayNote(); } });
  const sayNote = () => { notes.hear(); say({ t: 'note', shared: !!notes.shared(), notes: notes.list() }); };
  // The new ones' ids first, then the notes as they are now: the other way round the page would have a new note twice.
  const noted = (made) => { if (made && Object.keys(made).length) say({ t: 'noted', made }); };
  const keepNotes = (l) => { try { const made = notes.keep(l); noted(made); if (made && shown === 'note') sayNote(); } catch (e) { noted(e.made); tell(e); } };
  // The pages of one's own.
  const board = new Board({ ctx, say, page: () => layout.find(shown) || null, note: () => { try { return s.private ? '' : notes.last(); } catch (_) { return ''; } } });
  // The tabs there is something for: Ask with a key, the clipboard once it is kept.
  const has = { notchie: () => s.face !== 'none', ask: () => !!ask.key, clips: () => s.clips, windows: () => canWindows() };
  const tabs = () => layout.sort([...TABS.filter((x) => (s[`tab${cap(x)}`] ?? true) && (!has[x] || has[x]())), ...layout.pages.filter((p) => p.on).map((p) => p.id)]);
  const titleOf = (id) => layout.names[id] || PAGES[id] || (layout.find(id) || {}).name || '';
  // The tab that was open last: the tray opens there again, after a restart too.
  const tabFile = path.join(ctx.dataDir(), 'tab.txt'), PAGES_KEPT = new Set(TABS.filter((x) => !['rezume', 'notchie', 'power'].includes(x)));
  let lastTab = '';
  const kept = (x) => PAGES_KEPT.has(x) || !!layout.find(x);
  try { const x = fs.readFileSync(tabFile, 'utf8'); if (kept(x)) lastTab = x; } catch (_) { /* never open yet */ }
  const keysFile = path.join(ctx.dataDir(), 'keys.json');
  let keys = {};
  try { keys = JSON.parse(fs.readFileSync(keysFile, 'utf8')) || {}; } catch (_) { /* none picked */ }
  const turnUp = async (n) => { const a = await ctx.computer.sound.get(); await volume({ level: Math.min(1, Math.max(0, a.level + n)), muted: false }); await readSound(); say({ t: 'loud' }); };
  const linked = () => ctx.control.devices.list().filter((d) => d.connected), budsOf = async (n) => (await ctx.computer.bluetooth.get()).devices.filter((d) => d.audio && d.name).sort((x, y) => x.name.localeCompare(y.name))[n];
  const DO = {
    open: () => say({ t: 'toggle' }), card: () => say({ t: 'card' }), tuck: () => say({ t: 'tuckit' }), private: () => ctx.save({ private: !s.private }),
    play: () => music.act('toggle', { pos: 0 }), next: () => music.act('next', { pos: 0 }), prev: () => music.act('prev', { pos: 0 }), louder: () => turnUp(0.05), quieter: () => turnUp(-0.05), mute: async () => { const a = await ctx.computer.sound.get(); await ctx.computer.sound.set({ muted: !a.muted }); await readSound(); say({ t: 'loud' }); }, lyrics: () => ctx.save({ lyrics: !s.lyrics }),
    list: () => say({ t: 'toggle', tab: 'devices', part: 'list' }), sound: () => say({ t: 'toggle', tab: 'devices', part: 'sound' }), bluetooth: () => say({ t: 'toggle', tab: 'devices', part: 'bluetooth' }),
    newnote: () => say({ t: 'toggle', tab: 'note', part: 'new' }), newtask: () => say({ t: 'toggle', tab: 'today', part: 'new' }), timer: () => timer(!focus ? 'start' : focusView().running ? 'pause' : 'go'), stoptimer: () => timer('stop'), clearalerts: () => alert({ a: 'clear', id: '', device: '' }),
  };
  for (let i = 0; i < 4; i++) DO[`device${i + 1}`] = () => { const d = linked()[i]; if (d) say({ t: 'toggle', tab: 'devices', part: 'one', id: d.id }); else throw new Error(`Connected device ${i + 1}: there is none`); };
  for (let i = 0; i < 3; i++) DO[`mirror${i + 1}`] = async () => { const d = linked()[i]; if (!d) throw new Error(`Connected device ${i + 1}: there is none`); await devices.act(d.id, 'screen'); };
  for (let i = 0; i < 3; i++) DO[`buds${i + 1}`] = async () => { const d = await budsOf(i); if (!d) throw new Error(`Bluetooth device ${i + 1}: there is none`); await connectBlue(d.id, !d.connected, d.name); };
  const openTab = (id) => () => { if (tabs().includes(id)) say({ t: 'toggle', tab: id }); };
  // Every key there is now, by group: the pages of one's own come and go.
  const KEYS = () => ({ ...ACTIONS, Pages: Object.fromEntries([...Object.keys(PAGES).filter((x) => x !== 'windows' || canWindows()), ...layout.pages.map((p) => p.id)].map((x) => [x, titleOf(x)])) });
  const doOf = (id) => { const fn = DO[id] || openTab(id); return () => { Promise.resolve().then(fn).catch(tell); }; };
  const whyKeys = {};
  const setKey = (id) => { const r = ctx.shortcuts.set(id, typeof keys[id] === 'string' ? keys[id] : '', doOf(id)); whyKeys[id] = r && r.ok === false && keys[id] ? r.why || 'Something else has it' : ''; };
  ctx.handle('key', ({ id, value }) => { if (!Object.values(KEYS()).some((g) => Object.hasOwn(g, id))) return; if (value) keys[id] = String(value); else delete keys[id]; fs.writeFileSync(keysFile, JSON.stringify(keys)); setKey(id); ctx.refresh(); });

  ctx.handle('layout', (m) => {
    const was = layout.pages.map((p) => p.id);
    layout.made = '';
    if (!layout.act(m || {})) return '';
    for (const id of was) if (!layout.find(id) && keys[id]) { delete keys[id]; fs.writeFileSync(keysFile, JSON.stringify(keys)); setKey(id); }
    say(look());
    if (layout.find(shown)) board.open();
    ctx.refresh();
    return layout.made;
  });

  // ---- Ask: Gemini, with the person's own key ----
  const ask = new Ask(() => { if (shown === 'ask') sayAsk(); else if (!ask.busy && ask.talk.length) say({ t: 'pop', pop: { kind: 'answer' } }); });
  const sayAsk = () => { say({ t: 'ask', ...ask.view(), back: ask.back || '' }); ask.back = ''; };
  const tongue = () => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(Intl.DateTimeFormat().resolvedOptions().locale); } catch (_) { return 'English'; } };
  function asking(m) {
    if (m.a === 'new') { ask.clear(); sayAsk(); return undefined; }
    if (m.a === 'stop') return ask.stop();
    if (m.a === 'copy') { const x = [...ask.talk].reverse().find((y) => y.who === 'it'); return x && ctx.clipboard.write(x.text); }
    if (m.a === 'link') { const u = ask.talk.flatMap((x) => x.links || []).find((x) => x.url === m.url); return u && ctx.open(u.url); }
    return ask.ask(m.text, { model: s.askModel.trim(), search: m.search === true, translate: m.translate === true ? s.askLanguage.trim() || tongue() : '' });
  }
  ctx.handle('gemini', ({ value }) => { ask.clear(); ask.key = String(value || '').trim(); ctx.secret.set('gemini', ask.key); say(look()); ctx.refresh(); });

  // ---- Today: the to-do list, and a calendar's link, read when looked at, and each hour if it is to tell before a meeting ----
  const calendar = new Calendar();
  let stopRead = null, stopRemind = null, calendarSays = '';
  const tasks = new Tasks(path.join(ctx.dataDir(), 'tasks.json'));
  let seen = null; // the days its page shows: [from, to]
  const today = () => { if (seen) say({ t: 'today', linked: !!calendar.link, why: calendarSays, events: calendar.range(...seen), tasks: tasks.view() }); };
  const came = new Map(); // the devices that connected, and when
  ctx.events.on('device.connected', (x) => { if (Date.now() >= quiet) came.set(x.device, Date.now()); });
  // What is left of this day, the next first: for the small card while nothing plays.
  function glance() {
    if (!s.tabToday) return say({ t: 'glance', list: [] });
    const now = Date.now(), d = new Date(), at0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const events = calendar.range(now, +new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)).filter((e) => !e.day && e.end > now).map((e) => ({ title: e.title, at: e.start, end: e.end }));
    const todo = tasks.view().filter((x) => !x.done && x.day <= day).map((x) => ({ title: x.text, task: true, at: x.time && x.day === day ? new Date(at0).setHours(+x.time.slice(0, 2), +x.time.slice(3)) : 0 }));
    return say({ t: 'glance', list: [...events, ...todo].sort((a, b) => (a.at || Infinity) - (b.at || Infinity) || 0).slice(0, 50) });
  }
  async function readCalendar(older) {
    try { await calendar.read(older); calendarSays = ''; } catch (e) { calendarSays = e.message; ctx.log(`calendar: ${e.message}`); }
    remind();
    if (shown === 'today') today();
  }
  function remind() {
    if (stopRemind) { stopRemind(); stopRemind = null; }
    const now = Date.now(), ahead = s.remind * 60000, e = s.remind && calendar.next(now).find((x) => !x.day && x.start - ahead > now);
    if (e) stopRemind = ctx.after(Math.min(e.start - ahead - now, 2 ** 31 - 1), () => { say({ t: 'pop', pop: { kind: 'meeting', title: e.title, minutes: s.remind, join: e.join } }); ctx.after(1000, remind); });
  }
  function useCalendar(link) {
    calendar.set(link);
    if (stopRead) { stopRead(); stopRead = null; }
    if (!link || !s.remind) { remind(); return; }
    stopRead = ctx.every(3600000, () => { if (!tucked) readCalendar(0); });
    readCalendar(0);
  }
  ctx.handle('calendar', ({ value }) => {
    const link = value ? Calendar.link(value) : '';
    calendarSays = value && !link ? 'That isn’t a link' : '';
    if (value && !link) { ctx.refresh(); return; }
    ctx.secret.set('calendar', link);
    useCalendar(link);
    say(look());
    readCalendar(0).then(() => ctx.refresh());
  });

  const readSound = async () => { const a = await ctx.computer.sound.get(); sound = { level: a.level, muted: a.muted, phones: a.outputs.some((o) => o.on && PHONES.test(o.name)), outputs: a.outputs.slice(0, 8) }; say({ t: 'sound', sound }); };
  let setting = null, next = null; // one change of the volume at a time, the newest last
  async function volume(v) {
    next = v;
    if (setting) return;
    setting = true;
    try { while (next) { const v2 = next; next = null; await ctx.computer.sound.set(v2); } } finally { setting = null; }
  }
  const lyrics = new Lyrics();
  async function words(m) {
    if (m.on !== undefined) { ctx.save({ lyrics: m.on === true }); if (!m.on) return; }
    const x = music.view();
    if (!x) return;
    const song = `${x.title}/${x.artist}`;
    let lines = null;
    try { lines = await lyrics.of(x); } catch (e) { ctx.log(`lyrics: ${e.message}`); }
    say({ t: 'lyrics', song, lines });
  }
  // The tab that shows, '' while the tray is closed: only then is anything asked.
  function tab(id) {
    if (!shown && id) check().catch((e) => ctx.log(`displays: ${e.message}`));
    shown = id;
    detail = '';
    if (kept(id) && id !== lastTab) { lastTab = id; fs.writeFile(tabFile, id, () => {}); }
    devices.setOpen(id === 'devices');
    music.setOpen(id === 'music');
    if (id === 'devices') say({ t: 'devices', devices: devices.list() });
    if (id === 'music') { music.look(); readSound().catch(() => {}); }
    if (id === 'shelf') say({ t: 'shelf', count: shelf.size, items: shelf.view() });
    if (id === 'rezume') say({ t: 'rezume', offer: rezume(), on: rezumeOn() });
    if (id === 'windows') listWindows().catch(tell);
    if (id === 'clips') sayClips();
    if (id === 'notifs' || id === 'home') alerts();
    if (id === 'home') { glance(); say({ t: 'devices', devices: devices.list() }); say({ t: 'rezume', offer: rezume(), on: rezumeOn() }); }
    if (id) sayCells();
    if (id && isle) sayCell();
    if (id === 'note') sayNote();
    if (layout.find(id)) { board.open(); if (board.has('media', 'volume')) readSound().catch(() => {}); if (board.has('event')) glance(); if (board.has('devices')) say({ t: 'devices', devices: devices.list() }); } else board.close();
    if (id === 'today') readCalendar(600000); // (its page asks for its days)
    if (id === 'ask') sayAsk();
  }
  const readBluetooth = async () => { const b = await ctx.computer.bluetooth.get(); say({ t: 'bluetooth', on: b.on, can: true, devices: b.devices.filter((d) => d.name).sort((x, y) => y.connected - x.connected || y.audio - x.audio).slice(0, 30) }); };
  // One at a time; the page shows that it is on its way until it is there.
  let joining = '';
  async function connectBlue(id, on, name = '') {
    if (joining) return;
    joining = id;
    say({ t: 'joining', id });
    let why = '';
    try { why = await join(ctx.computer.bluetooth, id, on, (ms) => new Promise((ok) => { ctx.after(ms, ok); })); } catch (e) { why = e.message; }
    joining = '';
    say({ t: 'joining', id: '', why });
    await readBluetooth().catch(() => {});
    if (why) throw new Error(name ? `${name}: ${why}` : why);
    readSound().catch(() => {});
  }
  const readMixer = async () => say({ t: 'mixer', can: !!ctx.computer.can().mixer, apps: ctx.computer.can().mixer ? (await ctx.computer.mixer.list()).slice(0, 30) : [] });
  // The parts of Devices: each is read as it opens.
  function part(id) {
    if (id === 'sound') { readSound().catch(tell); readMixer().catch(tell); }
    if (id === 'bluetooth') { if (ctx.computer.can().bluetooth) readBluetooth().catch(tell); else say({ t: 'bluetooth', on: false, can: false, devices: [] }); }
  }
  // Put away it costs nothing: no song, file or battery is heard of till it is back.
  function away(on) {
    if (tucked === on) return;
    tucked = on;
    music.stop();
    listen();
    if (!on) { music.start(); state(); }
  }
  async function got(m) {
    switch (m && m.t) {
      case 'dpr': if (m.v > 0 && m.v !== dpr) { dpr = m.v; if (wayland.moves && win) shape(hadShape); } return undefined;
      case 'ready': {
        up = true; all(); say({ t: 'full', on: covered });
        const w = frame, mine = win; // some Linux graphics never say a hidden window is ready to show: then it is shown all the same
        if (os === 'linux') ctx.after(1200, () => { if (win === mine && w && !w.isDestroyed() && !w.isVisible() && !covered) mine.show(); });
        return step();
      }
      case 'shape': return shape(m.r, m.to);
      case 'here': if (under) { const w = under; under = null; ctx.after(60, () => w.close()); } return undefined;
      case 'done': if (isle && m.at) isle.sizes = m.at; return toIsle();
      case 'touch': return touch();
      case 'tuck': return away(m.on === true);
      case 'mat': back.put(m.r && [m.r.x, m.r.y, m.r.w, m.r.h].every(Number.isFinite) ? m.r : null); return undefined;
      case 'apple': return putApple(m);
      case 'grab': return grab();
      case 'lock': return ctx.save({ lock: m.on === true });
      case 'desks': return ctx.save({ desks: m.on === true });
      case 'tab': return tab(TABS.includes(m.id) || layout.find(m.id) ? m.id : '');
      case 'look': return music.look();
      case 'unplay': return music.dismiss();
      case 'place': return music.choose(String(m.id));
      case 'glance': for (const [id, at2] of came) if (Date.now() - at2 > 300000) came.delete(id); say({ t: 'devices', devices: devices.list(), came: [...came.keys()] }); if (shelf.size) say({ t: 'shelf', count: shelf.size, items: shelf.view() }); glance(); if (s.tabToday && calendar.link) { await readCalendar(1800000); glance(); } return undefined;
      case 'lyrics': return words(m);
      case 'media': return music.act(m.a, { pos: Number(m.pos) || 0 });
      case 'sound': return m.level === undefined ? readSound() : volume({ level: Math.min(1, Math.max(0, Number(m.level) || 0)), ...(m.muted === undefined ? {} : { muted: m.muted === true }) });
      case 'to': dropTo = typeof m.id === 'string' ? m.id : ''; return undefined;
      case 'targets': return say({ t: 'targets', share: !ctx.computer.can().share ? '' : ctx.system.os === 'mac' ? 'AirDrop' : 'Share', devices: ctx.control.devices.list().filter((d) => d.connected).map((d) => ({ id: d.id, name: d.name, phone: !!d.phone, os: d.os })) });
      case 'drag': return win.drag(shelf.paths(m.ids));
      case 'send': return m.to === 'share' ? ctx.computer.share(shelf.paths(m.ids)) : send(shelf.paths(m.ids), String(m.to));
      case 'open': { const [p] = shelf.paths([m.id]); return p ? ctx.open(p) : undefined; }
      case 'remove': shelf.remove(m.id); return say({ t: 'shelf', count: shelf.size, items: shelf.view() });
      case 'clear': shelf.clear(); return say({ t: 'shelf', count: 0, items: [] });
      case 'received': return ctx.open(m.open === true && lastGot ? lastGot : ctx.receivedFolder());
      case 'devicesMedia': return ctx.save({ devicesMedia: m.on === true });
      case 'sounds': return blue.heard();
      case 'part': return part(String(m.id));
      case 'move': return moveTo(m);
      case 'detail': detail = typeof m.id === 'string' ? m.id : ''; return sayDetail();
      case 'use': { const why = await devices.use(String(m.id), String(m.a), m.v); if (why) say({ t: 'said', text: why }); ctx.after(300, sayDetail); ctx.after(1500, sayDetail); return undefined; }
      case 'mix': return ctx.computer.mixer.set(String(m.name), { ...(m.level === undefined ? {} : { level: Math.min(1, Math.max(0, Number(m.level) || 0)) }), ...(m.muted === undefined ? {} : { muted: m.muted === true }) });
      case 'radio': await ctx.computer.bluetooth.set(m.on === true); ctx.after(1200, () => readBluetooth().catch(() => {})); return undefined;
      case 'transfer': return ctx.control.run('transfer', { op: ['cancel', 'open', 'show'].includes(m.op) ? m.op : '', id: String(m.id) });
      case 'device': return devices.act(String(m.id), String(m.what), m.level);
      case 'rezume': return m.a === 'take' ? ctx.control.rezume.take() : m.a === 'on' ? ctx.control.pages.open('rezume') : ctx.control.rezume.dismiss();
      case 'call': return m.a === 'answer' ? ctx.phone.calls.answer(m.id) : ctx.phone.calls.hangup(m.id);
      case 'focus': return timer(m.a, Number(m.minutes));
      case 'output': await ctx.computer.sound.output(String(m.id)); return readSound();
      case 'bluetooth': return connectBlue(String(m.id), m.on === true, String(m.name || ''));
      case 'pending': if (isle && Array.isArray(m.list)) isle.keep(m.list.map((x) => String(x.id))); return watch(Array.isArray(m.list) ? m.list.slice(0, 40) : []);
      case 'press': { const why = await board.run(String(m.page), String(m.item)); if (why) tell(new Error(why)); return undefined; }
      case 'bright': return board.bright(m.level, m.id);
      case 'window': return window(m);
      case 'keyboard': return win.keyboard(m.on === true);
      case 'note': if (Array.isArray(m.notes)) keepNotes(m.notes); return undefined;
      case 'days': seen = [Number(m.from) || 0, Math.min(Number(m.to) || 0, (Number(m.from) || 0) + 50 * 86400000)]; return today();
      case 'task': try { tasks.act(m); } finally { today(); } return undefined;
      case 'ask': return asking(m);
      case 'alert': return alert(m);
      case 'copy': return clips.copy(m.id, ctx.clipboard);
      case 'clips': clips.clear(); return undefined;
      case 'join': return /^https:\/\//.test(m.url) ? ctx.open(m.url) : undefined;
      case 'dress': return dress(m);
      case 'settings': return ctx.control.pages.open('plugin:notchie:main');
      default: return undefined;
    }
  }
  ctx.handle('picture', ({ id }) => shelf.picture(id));
  // The same, 80 points small, where there is no page to make it so.
  const small = async (id) => {
    const url = await shelf.picture(id), img = url && require('electron').nativeImage.createFromBuffer(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')), { width, height } = img ? img.getSize() : {};
    return width ? img.resize(width < height ? { width: 80 } : { height: 80 }).toDataURL() : '';
  };
  // The picture a notification came with, when its card is drawn.
  const photo = (id, device) => { if (s.private) return ''; if (!device) return system.photo(String(id)); const N = ctx.phone.notifications; return N.picture ? N.picture(String(id), String(device)) : ''; };
  ctx.handle('photo', ({ id, device }) => photo(id, device)); // (none before 3.5.2)

  // ---- the focus timer: one timer, for its end; the page counts while someone looks ----
  const focusView = () => (focus && focus.kind === 'watch' ? { ...focus, left: focus.since ? Date.now() - focus.since : focus.left, running: !!focus.since } : focus ? { ...focus, left: focus.ends ? Math.max(0, focus.ends - Date.now()) : focus.left, running: !!focus.ends } : null);
  function begin(kind, minutes) { const whole = (minutes >= 1 / 60 && minutes <= 1440 ? minutes : s[kind]) * 60000; focus = { kind, whole, ends: Date.now() + whole, left: whole }; }
  function arm() {
    if (stopTimer) stopTimer();
    stopTimer = null;
    if (focus && focus.ends) {
      stopTimer = ctx.after(Math.max(0, focus.ends - Date.now()), () => {
        const over = focus.kind;
        if (over === 'focus') begin('rest'); else focus = null;
        arm();
        say({ t: 'pop', pop: { kind: over === 'focus' ? 'break' : 'back', minutes: s.rest } });
      });
    }
    say({ t: 'focus', focus: focusView() });
  }
  function timer(a, minutes) {
    if (a === 'start') begin('focus', minutes);
    if (a === 'watch') focus = { kind: 'watch', since: Date.now(), left: 0, whole: 60000 };
    if (focus && focus.kind === 'watch') {
      if (a === 'pause' && focus.since) { focus.left = Date.now() - focus.since; focus.since = 0; } else if (a === 'go' && !focus.since) focus.since = Date.now() - focus.left; else if (a === 'stop') focus = null;
      return arm();
    }
    if (a === 'more' && focus) { const by = 300000; focus.whole += by; if (focus.ends) focus.ends += by; else focus.left += by; }
    if (a === 'pause' && focus && focus.ends) { focus.left = focus.ends - Date.now(); focus.ends = 0; }
    if (a === 'go' && focus && !focus.ends) focus.ends = Date.now() + focus.left;
    if (a === 'stop') focus = null;
    return arm();
  }

  // ---- files on their way: TwinDesk says when one starts and ends; how far it is is asked only in between ----
  let going = [], stopAsking = null, ended = null, lastGot = ''; // ended: the transfers that were over before
  function transfers() {
    const all = ctx.control.transfers(), was = going, over = all.filter((x) => ['done', 'failed', 'cancelled'].includes(x.state)), before = ended || new Set(over.map((x) => x.id));
    ended = new Set(over.map((x) => x.id));
    going = all.filter((x) => x.state === 'active').map((x) => ({ id: x.id, out: x.dir === 'out', name: x.name, to: x.peerName, files: x.files, part: x.bytes > 0 ? Math.min(1, x.moved / x.bytes) : 0, speed: x.speed, left: x.left, stop: (x.can || []).includes('cancel') }));
    if (going.length && !stopAsking) stopAsking = ctx.every(500, transfers);
    if (!going.length && stopAsking) { stopAsking(); stopAsking = null; }
    if (going.length || was.length) say({ t: 'going', going });
    for (const x of going) if (!was.some((y) => y.id === x.id)) say({ t: 'pop', pop: { kind: 'going', id: x.id } });
    for (const y of was) {
      if (going.some((x) => x.id === y.id)) continue;
      const end = over.find((x) => !before.has(x.id) && x.state !== 'cancelled' && x.name === y.name && (x.dir === 'out') === y.out);
      if (end && (y.out || end.state === 'failed' || !s.popFile)) say({ t: 'pop', pop: { kind: end.state === 'done' ? 'arrived' : 'failed', out: y.out, title: y.name, name: y.to, n: y.files, id: end.id, can: (end.can || []).filter((c) => ['open', 'show'].includes(c)) } }); // one that came in: file.received says it, with Show
    }
  }

  // ---- news ----
  const pop = (key, name, make) => ctx.events.on(name, (x) => { if (!s[key] || Date.now() < quiet) return; const p = make(x); if (p) say({ t: 'pop', pop: p }); });
  let ends = [];
  function listen() {
    for (const f of ends) f();
    ends = [];
    if (s.clips && !tucked) ends.push(ctx.events.on('clipboard', (x) => { if (!x.device) clips.add(x.text); })); else if (!s.clips) clips.clear();
    const named = (x) => x.name || ctx.deviceName(x.device);
    if (s.popCall) {
      ends.push(pop('popCall', 'call.ringing', (x) => (x.dir === 'in' ? { kind: 'call', id: x.device, title: x.name || x.number || 'Unknown number', text: ctx.deviceName(x.device) } : null)));
      for (const n of ['call.started', 'call.ended']) ends.push(ctx.events.on(n, () => say({ t: 'unpop', kind: 'call' })));
    }
    if (stopAsking) { stopAsking(); stopAsking = null; }
    if (going.length) { going = []; say({ t: 'going', going }); }
    if (s.full && !ctx.events.why('computer.fullscreen')) ends.push(ctx.events.on('computer.fullscreen', ({ on }) => { covered = on; if (win) { if (on) win.hide(); else win.show(); } if (drawn) { if (on) noPage(); isle.hide(on); } say({ t: 'full', on }); if (!on && drawn && calls.length) { fetch(); give(); } }));
    else if (covered) { covered = false; if (win) win.show(); if (drawn) isle.hide(false); say({ t: 'full', on: false }); }
    if (glassy() && !ctx.events.why('app.front')) ends.push(ctx.events.on('app.front', (x) => { if (!x.device) ctx.after(500, () => say({ t: 'front' })); }));
    if (G.widget(s)) {
      if (wants('device')) for (const n of ['device.connected', 'device.disconnected', 'battery']) ends.push(ctx.events.on(n, () => ctx.after(0, sayInfo)));
      if (wants('battery')) ends.push(ctx.events.on('computer.battery', (x) => { power = x; sayInfo(); }));
      if (wants('notif') && !s.private) ends.push(ctx.events.on('notification', () => ctx.after(0, sayInfo)));
    }
    if (s.popBlue && !tucked && ctx.computer.can().bluetooth) blue.start(); else blue.stop();
    if (isle) ends.push(ctx.events.on('computer.battery', (x) => { if (shown) say({ t: 'battery', has: !!x, now: x || null }); }));
    if (isle && s.battery !== 'same') { const plug = (x) => isle.plug(!x || !!x.charging || x.level >= 100); ends.push(ctx.events.on('computer.battery', plug)); ctx.events.now('computer.battery').then(plug).catch(() => {}); }
    if (tucked) return; // put away it hears of nothing but calls, and an app in full screen
    if (s.popSend) ends.push(ctx.events.on('transfers', () => ctx.after(0, transfers)));
    if (s.popFile) ends.push(pop('popFile', 'file.received', (x) => { lastGot = x.paths.length === 1 ? x.paths[0] : ''; return { kind: 'files', one: !!lastGot, n: x.count, name: ctx.deviceName(x.device), title: lastGot ? path.basename(lastGot) : '' }; }));
    if (s.popDevice) for (const n of ['device.connected', 'device.disconnected']) ends.push(pop('popDevice', n, (x) => ({ kind: n === 'device.connected' ? 'here' : 'gone', title: named(x), phone: x.phone, level: (devices.list().find((d) => d.id === x.device) || {}).battery })));
    if (s.popCharge) {
      let was = null;
      ends.push(ctx.events.on('computer.battery', (x) => {
        const before = was;
        was = x;
        if (!before || Date.now() < quiet) return;
        if (before.charging !== x.charging) say({ t: 'pop', pop: { kind: x.charging ? 'charge' : 'unplugged', level: x.level } });
        else if (!x.charging && before.level > LOW && x.level <= LOW) say({ t: 'pop', pop: { kind: 'low', level: x.level } });
      }));
    }
    if (s.popNotify) ends.push(ctx.events.on('notification', (x) => {
      if (Date.now() < quiet) return;
      ctx.after(NOTICE_MS, () => { if (s.popNotify && !tucked && !capsules.on) {
        let full = null;
        try { full = ctx.phone.notifications.list(x.device).find((y) => y.id === x.id) || null; } catch (_) { /* off there */ }
        say({ t: 'pop', pop: { kind: 'notify', title: x.title || x.appName, text: x.text, app: x.appName, pkg: x.app, id: x.id, device: x.device, reply: !!(full ? full.reply : x.reply), actions: ((full && full.actions) || []).filter((a) => a.label && !/^reply$/i.test(a.label)).slice(0, 2), icon2: iconOf(x) } });
      } });
    }));
    if (s.tabNotifs) ends.push(ctx.events.on('notification', () => ctx.after(0, alerts))); // (it only reads while its tab shows)
    ends.push(ctx.events.on('battery', () => ctx.after(0, sayCells)));
    if (s.popRezume || s.tabRezume) ends.push(ctx.events.on('rezume', () => { const offer = rezume(); say({ t: 'rezume', offer }); if (offer && s.popRezume && Date.now() > quiet) say({ t: 'pop', pop: { kind: 'rezume', title: offer.title, app: offer.app } }); }));
    if (s.carry && canCarry()) ends.push(ctx.events.on('computer.windowDrag', carry));
  }

  // ---- its page in TwinDesk: ui/settings.html, from lib/pages.js ----
  const pages = () => require('./lib/pages.js').pages({
    s, os, real11: Back.real(ctx), kind: kind(), devices: ctx.control.devices.list().map((d) => ({ value: d.id, label: d.name })), picks: ctx.system.os !== 'linux' || !wayland.kind, real: !!notch, style: style(), displays, opening: opening(), windows: canWindows(), carry: canCarry(), system: System.on(os), systemWhy: system.why, wayland: wayland.said,
    full: ctx.events.why('computer.fullscreen'), room: (() => { const d = G.displayOf(displays, s); return d && !G.widget(s) ? G.room(d, s, notch, os) : null; })(),
    calendar: { link: calendar.link, says: calendarSays }, key: ask.key, keys, whyKeys, KEYS: KEYS(), careful, layout, tabs: TABS, titleOf, PAGES, shared: !!notes.there(), catalog: () => board.catalog(),
  });
  const def = (key) => require('./twindesk-plugin.json').settings.find((x) => x.key === key);
  ctx.handle('settings', () => pages());
  // Its page stands on TwinDesk's own background, in the colours TwinDesk has now (its style, a theme): only read, from its window.
  ctx.handle('theme', () => Theme.of(windows(), ctx));
  ctx.handle('set', ({ key, value }) => {
    if (Widget.DEF.has(key)) {
      if (!extra.set(key, value)) return;
      s[key] = extra.now[key];
      back.use(material()); if (key === 'wPanel') readColour().catch(() => {}); if (!material() && !dim.desktop) readDesktop().catch(() => {});
      if (key === 'sharedNotes') { notes.close(); if (shown === 'note') sayNote(); }
      if (['high', 'trayHigh', 'lyricsLook'].includes(key)) settle();
      listen(); followInfo(); say(look()); sayInfo(); ctx.refresh(); if (glassy()) grab();
      return;
    }
    if (!def(key)) return;
    // Taken off the preset it is dragged from where it is.
    if (key === 'widgetAt' && value === 'manual' && s.bar) { const d = G.displayOf(displays, s), b = s.bar; ctx.save({ widgetAt: value, widgetX: Math.round((b.place.endsWith('left') ? b.x + b.side : b.x + b.width - b.side) / d.width * 10000) / 100 }); return; }
    if (key !== 'place') { ctx.save({ [key]: value }); return; }
    // Another corner starts at that corner; Custom starts where it is now.
    const d = G.displayOf(displays, s);
    ctx.save({ place: value, moveX: 0, moveY: 0, ...(value === 'manual' && s.place !== 'manual' && d ? G.here(d, s, notch, os) : {}) });
  });
  // The colour of the taskbar, or of what is beside Notchie, as the screen shows it now: looked at once, as the button is clicked.
  ctx.handle('match', async ({ what }) => {
    const d = G.displayOf(displays, s);
    if (!d || !at) return;
    const w = d.work || d, all = [{ x: 0, y: w.y - d.y + w.height, width: d.width, height: d.y + d.height - w.y - w.height }, { x: 0, y: 0, width: d.width, height: w.y - d.y }, { x: 0, y: 0, width: w.x - d.x, height: d.height }, { x: w.x - d.x + w.width, y: 0, width: d.x + d.width - w.x - w.width, height: d.height }];
    const c = G.cut(s, hadShape || { w: 126, h: 34 }, notch, at), x = at.x - d.x + c.x, y = at.y - d.y + c.y;
    const near = at.mid !== null ? [{ x, y: y - 60, width: c.width, height: 48 }, { x, y: y + c.height + 12, width: c.width, height: 48 }] : [{ x: x - 90, y, width: 74, height: c.height }, { x: x + c.width + 16, y, width: 74, height: c.height }];
    ctx.save({ theme: 'custom', clear: 0, back: await Bar.colour(d, what === 'here' ? near : all.filter((a) => a.width >= 8 && a.height >= 8)) });
  });
  ctx.handle('try', () => { say({ t: 'pop', pop: { kind: 'hello' } }); });

  const WINDOW = ['size', 'style'], SPOT = ['place', 'display', 'taskbar', 'moveX', 'moveY', 'atX', 'atY', 'widgetAt', 'widgetX', 'lyrics'];
  const HEARD = ['popCall', 'popBlue', 'popFile', 'popSend', 'popDevice', 'popCharge', 'popNotify', 'popRezume', 'tabRezume', 'tabNotifs', 'full', 'clips', 'carry'];
  ctx.onSettings((v) => {
    const was = s;
    s = { ...v, ...extra.now, bar: s.bar, facts: s.facts };
    const changed = (keys) => keys.some((k) => was[k] !== s[k]);
    if (changed(HEARD)) listen();
    if (changed(['remind'])) useCalendar(calendar.link);
    const resized = G.full(was, notch).width !== G.full(s, notch).width;
    if (changed(WINDOW)) reopen();
    else if (changed(SPOT) || resized) { const n = JSON.stringify(notch); where(); if (JSON.stringify(notch) === n) settle(); else reopen(); } else say(look());
    if (changed(['style'])) { readBar().catch(() => {}); readColour().catch(() => {}); }
    if (changed(['style', 'theme', 'widget'])) readDesktop().catch(() => {});
    keepUp();
    back.use(material());
    if (drawn && !suits()) reopen();
    // One look, after the last change: grab() drops a call while it looks, and a slider makes many.
    if (glassy() && (resized || changed(['style', 'theme', 'widget', 'place', 'display']))) { if (grabSoon) grabSoon(); grabSoon = ctx.after(300, grab); }
    if (changed(['style', 'private', 'sysNotify', 'theme', 'widget'])) { listen(); followInfo(); sayInfo(); }
    if (changed(['devicesMedia'])) music.reset();
    if (changed(['sysNotify'])) { useSystem(); alerts(); }
    if (changed(['ring'])) sayCell();
    if (changed(['private'])) alerts();
    if (changed(['clips', 'private'])) sayClips();
    ctx.refresh();
  });
  ctx.onStop(() => { watch([]); notes.close(); board.close(); capsules.stop(); ask.clear(); music.stop(); apple.stop(); system.stop(); wayland.stop(); blue.stop(); back.drop(); Theme.leave(windows()); });
  for (const g of Object.values(KEYS())) for (const id of Object.keys(g)) if (keys[id]) setKey(id);
  ask.key = String(ctx.secret.get('gemini') || '');
  useCalendar(String(ctx.secret.get('calendar') || ''));
  music.start();
  listen();
  useSystem();
  back.use(material());
  readLight();
  driver();
  reopen().then(() => { keepUp(); followInfo(); readBar().catch(() => {}); readColour().catch(() => {}); readDesktop().catch(() => {}); ctx.refresh(); });
  exports.inside = { layout, board, notes, music, devices, shelf, clips, calendar, tasks, ask, system, focus: () => focusView(), tab: () => shown }; // for the tests
};
