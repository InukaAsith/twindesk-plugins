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

const TABS = ['music', 'shelf', 'windows', 'devices', 'notifs', 'today', 'ask', 'clips', 'note', 'rezume', 'focus', 'power', 'notchie'];
const PAGES = { music: 'Music', shelf: 'File shelf', windows: 'Windows', devices: 'Devices', notifs: 'Notifications', today: 'Today', ask: 'Ask', clips: 'Clipboard', note: 'Note', rezume: 'ReZume', focus: 'Focus timer', power: 'Batteries', notchie: 'Notchie' };
const KEYS = { open: 'Open and close the tray', private: 'Privacy mode', ...PAGES };
const LOW = 15; // percent
const CATCH_MS = 160; // a window is held this long at Notchie before it opens for it
const PHONES = /head|ear|buds|pods|airpod|kopfh|casque|auricular|cuffie|fones|słuchawk|наушник|навушник|kulakl|אוזניות|耳/i; // the sound goes to something worn
const cap = (s) => s[0].toUpperCase() + s.slice(1);

exports.activate = (ctx) => {
  let s = ctx.settings();
  let tucked = false; // put away with a right click, till the pointer is held at the edge
  let win = null, notch = null, displays = [], covered = false, shown = '', sound = null, stopTimer = null;
  let focus = null; // {kind: 'focus' | 'rest', ends, left (paused), whole}
  let quiet = Date.now() + 4000; // what TwinDesk says as it starts isn't news
  const shelf = new Shelf(path.join(ctx.dataDir(), 'shelf.json'));
  const say = (m) => { if (win) win.send(m); };
  const tell = (e) => { ctx.log(e.message); say({ t: 'pop', pop: { kind: 'note', title: e.message } }); };

  // ---- what its page draws ----
  const music = new Music(ctx, (started) => { sayMusic(); if (started) readSound().catch(() => {}); if (started && s.popSong && Date.now() > quiet) say({ t: 'song' }); });
  const sayMusic = () => say({ t: 'music', music: music.view(), places: music.places(), on: music.on(), level: music.level() });
  const devices = new Devices(ctx, () => say({ t: 'devices', devices: devices.list() }));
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
    const { theme, accent, motion, wait, bar, wheel, face, look: looks, blink, sleep, acts, shift, dance, frames, battery, right, lyrics, titles, stay, tuck, desks, clock, ring, hours, week, topClock, tabColors, wider, taller, alive } = s;
    const k = G.scale(s), own = style() === 'notch';
    // The page is drawn k times as big, a Mac's notch is not.
    return { t: 'look', look: { style: style(), narrow: s.width === 'narrow' && !(notch && own), place: G.place(s), k, q: G.rest(s), notch: notch && own ? { width: notch.width / k, height: notch.height / k } : null, under: notch && !own ? notch.height / k : 0, theme, accent, motion, open: opening(), wait, bar, wheel, face, looks, blink, sleep, acts, shift, dance, frames, saver: battery !== 'same', away: battery === 'hide', right, lyrics, titles, stay, private: s.private, windows: canWindows(), mac: ctx.system.os === 'mac', tabs: tabs(), minutes: { focus: s.focus, rest: s.rest }, tuck, desks, clock, ring, hours, week, topClock, tabColors, wider, taller, peek: s.peek !== 'tray' && s.peekOpen, last: lastTab, calm: alive === 'off', tucked, wear } };
  };
  // Has this computer a battery? Asked once, the first time its ring is wanted; how full it is the page knows itself.
  let cell = null;
  // The batteries of the connected devices, as TwinDesk has them: said while the tray is open.
  const cells = () => ctx.control.devices.list().filter((d) => d.connected && d.battery !== null).map((d) => ({ id: d.id, name: d.name, phone: !!d.phone, level: d.battery / 100, charging: !!d.charging })).sort((a, b) => b.phone - a.phone);
  const sayCells = () => { if (shown) say({ t: 'cells', cells: cells() }); };
  const sayCell = () => {
    if (s.ring !== 'battery') return;
    if (cell !== null) { say({ t: 'battery', has: cell }); return; }
    ctx.events.now('computer.battery').then((x) => { cell = !!x; say({ t: 'battery', has: cell }); }).catch(() => {});
  };
  const all = () => { say(look()); state(); };
  const state = () => { sayCell(); sayMusic(); say({ t: 'shelf', count: shelf.size }); say({ t: 'rezume', offer: rezume() }); say({ t: 'focus', focus: focusView() }); };

  // ---- the window ----
  async function open() {
    displays = await ctx.window.displays();
    const d = G.displayOf(displays, s);
    notch = G.notchOf(d, s);
    if (win) win.close();
    const mine = win = ctx.window.open({ html: 'ui/notch.html', at: G.place(s), display: d ? d.id : undefined, ...G.full(s, notch), over: true, transparent: true, focusable: false, focus: false });
    mine.on('message', (m) => { if (win === mine) Promise.resolve(got(m)).catch(tell); });
    mine.on('drop', dropped);
    mine.on('closed', () => { if (win === mine) win = null; });
    if (!mine.shape({ x: 0, y: 0, width: 1, height: 1 })) mine.place({ width: 1, height: 1 }); // nothing of it until its page says what shows
    if (covered) mine.hide();
  }
  const reopen = () => open().catch((e) => ctx.log(`window: ${e.message}`));
  const shape = (r) => {
    if (!win) return;
    const c = r && G.cut(s, r, notch);
    if (!win.shape(c)) win.place(c ? { width: c.width, height: c.height } : G.full(s, notch)); // a Mac: sized, kept at its edge
  };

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
    const d = G.displayOf(displays, s), f = G.full(s, notch), at = G.place(s);
    if (!d) return;
    const x = e.x - (at.endsWith('left') ? d.x : at.endsWith('right') ? d.x + d.width - f.width : d.x + (d.width - f.width) / 2), y = e.y - (at.startsWith('bottom') ? d.y + d.height - f.height : d.y);
    const edge = at.startsWith('bottom') ? f.height - y : y, in2 = (px, py) => x > px && x < f.width - px && edge >= -4 && edge < py;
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

  // ---- the phones' notifications: TwinDesk keeps them, and they are read while their tab shows ----
  function alerts() {
    if (shown !== 'notifs') return;
    let off = 0;
    const list = [], phones = ctx.phone.devices();
    if (!s.private) for (const p of phones) { try { for (const x of ctx.phone.notifications.list(p.id)) list.push({ ...x, device: p.id, from: phones.length > 1 ? p.name : '', text: String(x.text || '').slice(0, 1000), actions: (x.actions || []).filter((a) => a.label).slice(0, 3) }); } catch (_) { off++; } }
    say({ t: 'notifs', list: list.sort((a, b) => b.at - a.at).slice(0, 40), phones: phones.length, off: off > 0 && off === phones.length });
  }
  async function alert(m) {
    const N = ctx.phone.notifications, id = String(m.id), dev = String(m.device);
    if (m.a === 'on') return void ctx.control.pages.open('notifications');
    if (m.a === 'clear') { for (const p of ctx.phone.devices()) { try { for (const x of N.list(p.id)) await N.dismiss(x.id, p.id); } catch (_) { /* off for that one */ } } }
    else if (m.a === 'reply') await N.reply(id, String(m.text || '').slice(0, 2000), dev);
    else if (m.a === 'act') await N.act(id, Number(m.i), dev);
    else if (m.a === 'dismiss') await N.dismiss(id, dev);
    ctx.after(250, alerts);
  }

  // ---- what was copied, the note, the shortcuts ----
  const clips = new Clips(() => { sayClips(); });
  const sayClips = () => { if (shown === 'clips') say({ t: 'clips', on: s.clips, clips: clips.view() }); };
  const noteFile = path.join(ctx.dataDir(), 'notes.json');
  const sayNote = () => { let notes = []; try { notes = JSON.parse(fs.readFileSync(noteFile, 'utf8')); } catch (_) { /* none yet */ } say({ t: 'note', notes: Array.isArray(notes) ? notes.filter((x) => typeof x === 'string') : [] }); };
  const keepNotes = (notes) => { try { fs.writeFileSync(`${noteFile}.new`, JSON.stringify(notes.map((x) => String(x).slice(0, 200000)))); fs.renameSync(`${noteFile}.new`, noteFile); } catch (e) { tell(e); } };
  // The tabs there is something for: Ask with a key, the clipboard once it is kept.
  const has = { notchie: () => s.face !== 'none', ask: () => !!ask.key, clips: () => s.clips, windows: () => canWindows() };
  const tabs = () => TABS.filter((x) => (s[`tab${cap(x)}`] ?? true) && (!has[x] || has[x]()));
  const tabsAll = () => TABS.filter((x) => x !== 'windows' || canWindows());
  // The tab that was open last: the tray opens there again, after a restart too.
  const tabFile = path.join(ctx.dataDir(), 'tab.txt'), PAGES_KEPT = new Set(TABS.filter((x) => !['rezume', 'notchie', 'power'].includes(x)));
  let lastTab = '';
  try { const x = fs.readFileSync(tabFile, 'utf8'); if (PAGES_KEPT.has(x)) lastTab = x; } catch (_) { /* never open yet */ }
  const keysFile = path.join(ctx.dataDir(), 'keys.json');
  let keys = {};
  try { keys = JSON.parse(fs.readFileSync(keysFile, 'utf8')) || {}; } catch (_) { /* none picked */ }
  const DO = { open: () => say({ t: 'toggle' }), private: () => ctx.save({ private: !s.private }) };
  for (const id of Object.keys(PAGES)) DO[id] = () => { if (tabs().includes(id)) say({ t: 'toggle', tab: id }); };
  let adding = ''; // a page picked in the settings that has no keys yet
  const whyKeys = {};
  const setKey = (id) => { const r = ctx.shortcuts.set(id, typeof keys[id] === 'string' ? keys[id] : '', DO[id]); whyKeys[id] = r && r.ok === false && keys[id] ? r.why || 'Something else has it' : ''; };
  ctx.handle('key', ({ id, value }) => { if (!Object.hasOwn(KEYS, id)) return; if (value) keys[id] = String(value); else delete keys[id]; if (adding === id) adding = ''; fs.writeFileSync(keysFile, JSON.stringify(keys)); setKey(id); ctx.ui.refresh(); });

  ctx.handle('addkey', ({ value }) => { adding = Object.hasOwn(PAGES, value) ? value : ''; ctx.ui.refresh(); });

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
  ctx.handle('gemini', ({ value }) => { ask.clear(); ask.key = String(value || '').trim(); ctx.secret.set('gemini', ask.key); say(look()); ctx.ui.refresh(); });

  // ---- Today: the to-do list, and a calendar's link, read when looked at, and each hour if it is to tell before a meeting ----
  const calendar = new Calendar();
  let stopRead = null, stopRemind = null, calendarSays = '';
  const tasks = new Tasks(path.join(ctx.dataDir(), 'tasks.json'));
  let seen = null; // the days its page shows: [from, to]
  const today = () => { if (seen) say({ t: 'today', linked: !!calendar.link, why: calendarSays, events: calendar.range(...seen), tasks: tasks.view() }); };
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
    if (value && !link) { ctx.ui.refresh(); return; }
    ctx.secret.set('calendar', link);
    useCalendar(link);
    say(look());
    readCalendar(0).then(() => ctx.ui.refresh());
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
    shown = id;
    if (PAGES_KEPT.has(id) && id !== lastTab) { lastTab = id; fs.writeFile(tabFile, id, () => {}); }
    devices.setOpen(id === 'devices');
    music.setOpen(id === 'music');
    if (id === 'devices') say({ t: 'devices', devices: devices.list() });
    if (id === 'music') { music.look(); readSound().catch(() => {}); }
    if (id === 'shelf') say({ t: 'shelf', count: shelf.size, items: shelf.view() });
    if (id === 'rezume') say({ t: 'rezume', offer: rezume(), on: rezumeOn() });
    if (id === 'windows') listWindows().catch(tell);
    if (id === 'clips') sayClips();
    if (id === 'notifs') alerts();
    if (id) sayCells();
    if (id === 'note') sayNote();
    if (id === 'today') readCalendar(600000); // (its page asks for its days)
    if (id === 'ask') sayAsk();
    if (id === 'devices' && ctx.computer.can().bluetooth) readBluetooth().catch(() => {});
  }
  const readBluetooth = async () => { const b = await ctx.computer.bluetooth.get(); say({ t: 'bluetooth', devices: b.on ? b.devices.filter((d) => d.audio).slice(0, 4) : [] }); };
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
      case 'ready': return all();
      case 'shape': return shape(m.r);
      case 'tuck': return away(m.on === true);
      case 'desks': return ctx.save({ desks: m.on === true });
      case 'tab': return tab(TABS.includes(m.id) ? m.id : '');
      case 'look': return music.look();
      case 'unplay': return music.dismiss();
      case 'place': return music.choose(String(m.id));
      case 'glance': glance(); if (s.tabToday && calendar.link) { await readCalendar(1800000); glance(); } return undefined;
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
      case 'received': return ctx.open(ctx.receivedFolder());
      case 'device': return devices.act(String(m.id), String(m.what), m.level);
      case 'rezume': return m.a === 'take' ? ctx.control.rezume.take() : m.a === 'on' ? ctx.control.pages.open('rezume') : ctx.control.rezume.dismiss();
      case 'call': return m.a === 'answer' ? ctx.phone.calls.answer(m.id) : ctx.phone.calls.hangup(m.id);
      case 'focus': return timer(m.a, Number(m.minutes));
      case 'output': await ctx.computer.sound.output(String(m.id)); return readSound();
      case 'bluetooth': try { await ctx.computer.bluetooth.connect(String(m.id), m.on === true); } finally { ctx.after(1500, () => readBluetooth().catch(() => {})); } return undefined;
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

  // ---- the focus timer: one timer, for its end; the page counts while someone looks ----
  const focusView = () => (focus ? { ...focus, left: focus.ends ? Math.max(0, focus.ends - Date.now()) : focus.left, running: !!focus.ends } : null);
  function begin(kind, minutes) { const whole = (minutes >= 1 && minutes <= 600 ? minutes : s[kind]) * 60000; focus = { kind, whole, ends: Date.now() + whole, left: whole }; }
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
    if (a === 'more' && focus) { const by = 300000; focus.whole += by; if (focus.ends) focus.ends += by; else focus.left += by; }
    if (a === 'pause' && focus && focus.ends) { focus.left = focus.ends - Date.now(); focus.ends = 0; }
    if (a === 'go' && focus && !focus.ends) focus.ends = Date.now() + focus.left;
    if (a === 'stop') focus = null;
    arm();
  }

  // ---- files on their way: TwinDesk says when one starts and ends; how far it is is asked only in between ----
  let going = [], stopAsking = null;
  function transfers() {
    const all = ctx.control.transfers(), was = going;
    going = all.filter((x) => x.state === 'active').map((x) => ({ id: x.id, out: x.dir === 'out', name: x.name, to: x.peerName, files: x.files, part: x.bytes > 0 ? Math.min(1, x.moved / x.bytes) : 0, speed: x.speed, left: x.left }));
    if (going.length && !stopAsking) stopAsking = ctx.every(500, transfers);
    if (!going.length && stopAsking) { stopAsking(); stopAsking = null; }
    if (going.length || was.length) say({ t: 'going', going });
    for (const x of going) if (!was.some((y) => y.id === x.id)) say({ t: 'pop', pop: { kind: 'going', id: x.id } });
    for (const y of was) {
      if (going.some((x) => x.id === y.id)) continue;
      const end = all.find((x) => ['done', 'failed'].includes(x.state) && x.name === y.name && (x.dir === 'out') === y.out);
      if (end && (y.out || end.state === 'failed' || !s.popFile)) say({ t: 'pop', pop: { kind: end.state === 'done' ? 'arrived' : 'failed', out: y.out, title: y.name, name: y.to, n: y.files } }); // one that came in: file.received says it, with Show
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
    if (s.full && !ctx.events.why('computer.fullscreen')) ends.push(ctx.events.on('computer.fullscreen', ({ on }) => { covered = on; if (win) { if (on) win.hide(); else win.show(); } }));
    else if (covered) { covered = false; if (win) win.show(); }
    if (tucked) return; // put away it hears of nothing but calls, and an app in full screen
    if (s.popSend) ends.push(ctx.events.on('transfers', () => ctx.after(0, transfers)));
    if (s.popFile) ends.push(pop('popFile', 'file.received', (x) => ({ kind: 'files', n: x.count, name: ctx.deviceName(x.device), title: x.paths.length === 1 ? path.basename(x.paths[0]) : '' })));
    if (s.popDevice) for (const n of ['device.connected', 'device.disconnected']) ends.push(pop('popDevice', n, (x) => ({ kind: n === 'device.connected' ? 'here' : 'gone', title: named(x), phone: x.phone })));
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
    if (s.popNotify) ends.push(pop('popNotify', 'notification', (x) => ({ kind: 'notify', title: x.title || x.appName, text: x.text, app: x.appName, id: x.id })));
    if (s.tabNotifs) ends.push(ctx.events.on('notification', () => ctx.after(0, alerts))); // (it only reads while its tab shows)
    ends.push(ctx.events.on('battery', () => ctx.after(0, sayCells)));
    if (s.popRezume || s.tabRezume) ends.push(ctx.events.on('rezume', () => { const offer = rezume(); say({ t: 'rezume', offer }); if (offer && s.popRezume && Date.now() > quiet) say({ t: 'pop', pop: { kind: 'rezume', title: offer.title, app: offer.app } }); }));
    if (s.carry && canCarry()) ends.push(ctx.events.on('computer.windowDrag', carry));
  }

  // ---- its page in TwinDesk ----
  const P = () => require('./lib/pictures.js');
  const def = (key) => require('./twindesk-plugin.json').settings.find((x) => x.key === key);
  const pick = (key, label) => ({ label: label || def(key).label, pick: { op: 'set', args: { key }, value: key === 'style' ? style() : s[key], options: def(key).options.filter((o) => o.value !== 'auto').map((o) => ({ ...o, image: P().of(key, o.value) })) } });
  const fullWith = () => { const r = pick('open'); r.pick.value = opening(); r.pick.options = r.pick.options.filter((o) => o.value !== 'hover'); return r; };
  const plain = (...keys) => keys.map((k) => ({ setting: k }));
  ctx.handle('set', ({ key, value }) => { if (def(key)) ctx.save({ [key]: value }); });
  ctx.handle('try', () => { say({ t: 'pop', pop: { kind: 'hello' } }); });
  ctx.ui.page('main', () => {
    const real = !!notch;
    return [
      { title: 'Shape and place', note: ctx.system.os === 'linux' && process.env.WAYLAND_DISPLAY ? { kind: 'warn', text: 'On Wayland the system places windows itself, so Notchie may not stay at the edge. It works on X11.' } : undefined, rows: [
        pick('style'), ...(real && style() === 'notch' || style() === 'spot' ? [] : [pick('width')]), pick('place'), pick('size'), ...(style() === 'spot' ? [] : [pick('clock')]), pick('alive'), ...((real && style() === 'notch') || style() === 'spot' ? [] : plain('wider', 'taller')),
        ...(displays.length > 1 ? [{ label: 'Display', select: { op: 'set', args: { key: 'display' }, value: s.display, options: [{ value: '', label: 'The main one' }, ...displays.map((d, i) => ({ value: d.id, label: d.name || `Display ${i + 1}` }))] } }] : []),
        ...(real ? [{ label: 'This Mac’s notch', hint: 'The notch shape sits round it, the others just under it.', value: style() === 'notch' ? 'Used' : 'Not used', kind: style() === 'notch' ? 'good' : undefined }] : []),
        ...plain('motion'), ...(style() === 'hidden' ? plain('bar') : []),
        { label: 'Say hello', hint: 'Shows it once, as it is now', button: { label: 'Show', op: 'try' } },
      ] },
      { title: 'Face', rows: [pick('face'), ...(s.face === 'none' ? [] : plain('look', 'blink', 'sleep', 'acts', 'shift', 'dance', 'frames', 'battery'))] },
      { title: 'Look', rows: [pick('theme'), ...plain('accent', 'tabColors'), pick('right'), ...plain('lyrics', 'titles')] },
      { title: 'Date and time', rows: plain('topClock', ...(s.topClock ? ['ring'] : []), 'hours', ...(s.tabToday ? ['week'] : [])) },
      { title: 'Opening', rows: [pick('peek'), ...(s.peek === 'tray' ? [pick('open')] : [pick('peekOpen'), fullWith()]), ...(opening() === 'click' && (s.peek === 'tray' || s.peekOpen !== 'hold') ? [] : plain('wait')), ...plain('wheel', 'tuck', 'full'), ...(s.full && ctx.events.why('computer.fullscreen') ? [{ label: 'Full screen', hint: ctx.events.why('computer.fullscreen') }] : [])] },
      { title: 'In the tray', rows: plain('tabMusic', 'tabShelf', ...(canWindows() ? ['tabWindows', 'desks', ...(canCarry() ? ['carry'] : [])] : []), 'tabDevices', 'tabNotifs', 'tabToday', 'tabAsk', 'tabNote', 'clips', 'tabRezume', 'tabFocus', 'focus', 'rest') },
      { title: 'Calendar', rows: [{ label: 'Calendar link', hint: calendarSays || (calendar.link ? 'Linked. Its events are in Today' : 'The secret iCal address of Google Calendar, Outlook or iCloud. It is kept encrypted'), kind: calendarSays ? 'bad' : undefined, input: { op: 'calendar', value: calendar.link, placeholder: 'https://…/basic.ics', max: 2000, password: true } }, ...plain('remind')] },
      ...(s.tabAsk ? [{ title: 'Ask', rows: [
        { label: 'Gemini API key', hint: ask.key ? 'Set. What you ask goes to Google with it' : 'Make one at aistudio.google.com. It is kept encrypted, and what you ask goes to Google with it', input: { op: 'gemini', value: ask.key, placeholder: 'Your key', max: 200, password: true } },
        ...(ask.key ? plain('askModel', 'askLanguage') : []),
      ] }] : []),
      { title: 'Shortcuts', rows: [
        ...Object.keys(KEYS).filter((id) => !PAGES[id] || keys[id] || adding === id).map((id) => ({ label: PAGES[id] ? `Open ${PAGES[id]}` : KEYS[id], hint: whyKeys[id] || undefined, keys: { op: 'key', args: { id }, value: keys[id] || '' } })),
        ...(Object.keys(PAGES).some((id) => !keys[id] && adding !== id) ? [{ label: 'Add a shortcut', hint: 'For a page of the tray', select: { op: 'addkey', value: '', options: [{ value: '', label: 'Pick a page' }, ...tabsAll().filter((id) => !keys[id] && adding !== id).map((id) => ({ value: id, label: PAGES[id] }))] } }] : []),
      ] },
      { title: 'What it tells you', rows: plain('popSong', 'popCall', 'popFile', 'popSend', 'popRezume', 'popDevice', 'popCharge', 'popNotify', 'stay') },
      { title: 'Privacy', rows: plain('private') },
    ];
  });

  const WINDOW = ['place', 'display', 'size', 'style'];
  const HEARD = ['popCall', 'popFile', 'popSend', 'popDevice', 'popCharge', 'popNotify', 'popRezume', 'tabRezume', 'tabNotifs', 'full', 'clips', 'carry'];
  ctx.onSettings((v) => {
    const was = s;
    s = v;
    const changed = (keys) => keys.some((k) => was[k] !== s[k]);
    if (changed(HEARD)) listen();
    if (changed(['remind'])) useCalendar(calendar.link);
    if (changed(WINDOW)) reopen(); else say(look());
    if (changed(['ring'])) sayCell();
    if (changed(['private'])) alerts();
    if (changed(['clips', 'private'])) sayClips();
    ctx.ui.refresh();
  });
  ctx.onStop(() => { ask.clear(); music.stop(); });
  for (const id of Object.keys(KEYS)) setKey(id);
  ask.key = String(ctx.secret.get('gemini') || '');
  useCalendar(String(ctx.secret.get('calendar') || ''));
  music.start();
  listen();
  reopen().then(() => ctx.ui.refresh());
  exports.inside = { music, devices, shelf, clips, calendar, tasks, ask, focus: () => focusView(), tab: () => shown }; // for the tests
};
