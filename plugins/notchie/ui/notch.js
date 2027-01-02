// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What the window shows and how it moves. One pill changes its size (#wrap), a cover and a face fly in it, and the rest fades.
// The window always has room for the open tray: main.js cuts it to what shows ({t: 'shape'}), wider before a move, closer after.
// On Wayland (L.sized) it is sized instead: as seldom as can be, and nothing moves until the room is there.
'use strict';

/* global TwinDesk, Face, Icons */
const $ = (id) => document.getElementById(id);
const send = (t, o) => TwinDesk.send({ t, ...o });
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
const I = Icons; // icons.js
const icon = (n) => { const t = document.createElement('template'); t.innerHTML = `<svg class="i${['play', 'pause', 'next', 'prev'].includes(n) ? ' f' : ''}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`; return t.content.firstChild; };
const put = (e, n) => { if (e.dataset.i !== n) { e.dataset.i = n; e.replaceChildren(icon(n)); } };
const btn = (label, cls, fn, i) => { const b = el('button', `btn ${cls || ''}`, i && icon(i), label); b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
const clock = (sec) => { const s = Math.max(0, Math.round(sec)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const files = (n) => (n === 1 ? '1 file' : `${n} files`);

let L = null; // the look: main.js look()
let music = null, focus = null, offer = null, going = [], rezumeOn = true, sound = null, count = 0, items = [], devs = [];
let mode = ''; // away | bar | rest | peek | pop | drop | tray
let tab = '', dressing = false;
let inside = false; // the pointer is on it
let pop = null, waiting = [];
let full = false; // an app fills the screen, and Notchie is hidden: notifications wait till it is back
const BUSY = ['tray', 'drop', 'carry']; // in use: news doesn't show over it
const keepNotices = () => { waiting = waiting.filter((x) => x.kind === 'notify'); };
const face = new Face($('face'));
// The pages as the person has them (lib/layout.js).
const ownPage = (id) => (L ? L.layout.pages.find((p) => p.id === id) : null);
const nameOf = (id) => (L && L.layout.names[id]) || TABS[id] || (ownPage(id) || {}).name || '';
const signOf = (id) => (ownPage(id) || {}).icon || L.layout.icons[id] || id;
const partOf = (id) => L.layout.parts[id] || { order: [], off: [] };
const offs = (id, part) => partOf(id).off.includes(part);
const body = document.body;

// ---- how it moves: springs (face.js), so a move that is interrupted goes on from where and how fast it was ----
const MOTION = { bouncy: [300, 22], smooth: [230, 29], quick: [720, 50], none: [0, 0] };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const motion = () => MOTION[still.matches ? 'none' : L.motion] || MOTION.smooth;
const wrap = $('wrap'), art = $('art'), faceAt = $('face'), earR = document.querySelector('#ears .r'), earB = document.querySelector('#ears .b'); // (their places, by springs)
const move = new Springs({ w: 96, h: 32, r: 16, ax: 0, ay: 0, as: 0.3, fx: 0, fy: 16, fs: 0.6, sx: 0, sy: 0 }, (v) => {
  wrap.style.width = `${v.w}px`; wrap.style.height = `${v.h}px`; wrap.style.setProperty('--r', `${Math.max(0, v.r)}px`);
  art.style.transform = `translate(${v.ax}px, ${v.ay}px) scale(${v.as})`;
  faceAt.style.transform = `translate(${v.fx}px, ${v.fy}px) scale(${v.fs})`;
  earR.style.transform = `translateX(${v.w}px)`; earB.style.transform = `translateY(${v.h}px)`;
  if (!L) return;
  if (widget()) wrap.style.translate = `${v.sx}px ${v.sy}px`; // from its bar to where its panel opens
  if (L.aside) wrap.style.top = `${asideTop(v.h)}px`;
  if (seen2) follow(v, true);
}, (k) => { const [s, d] = motion(); return !s ? [0, 0] : k === 'h' || k === 'fy' ? [s * 0.86, d * 0.9] : [s, d]; }); // its height a little after its width
move.fine = { w: 0.15, h: 0.15, r: 0.15, ax: 0.1, ay: 0.1, fx: 0.1, fy: 0.1, sx: 0.15, sy: 0.15 };
move.still = () => { if (!mode || move.held) return; if (L.real) stand(boxOf(move.to), true); else if (seen2) follow(move.v); if (mode === 'rest') wantShot(4000); const r = reach(mode); if (L.sized && inside && mode !== 'rest' && mode !== 'away') return; if (!go.cut || go.cut.w !== r.w || go.cut.h !== r.h) { go.cut = r; send('shape', { r }); } };

// ---- sizes ----
const widget = () => !!L.bar;
// In the taskbar or by the Dock (Widget): one of its own things there, as high as those are; what opens is a panel beside the bar.
const KIND = { windows: { less: 8, r: 4, panel: 8, icon: 26, pad: 8 }, mac: { less: 12, r: 0.3, panel: 30, icon: 0.62, pad: 10 }, gnome: { less: 6, r: 0.5, panel: 22, icon: 22, pad: 10 }, kde: { less: 6, r: 5, panel: 8, icon: 26, pad: 8 } };
const W = () => L.bar.w;
const low = () => W().wLines === 'one' || L.bar.px - KIND[L.kind].less < 2 * W().wFont + 10; // one line, or a panel with room for one
const holds = () => (W().wSong ? song() : null);
const iconOf = () => { const m = holds(), how = W().wIcon; return how === 'none' && W().wLines !== 'icon' ? 'none' : m && m.art && how !== 'notchie' ? 'art' : how !== 'notchie' && (how === 'symbol' || L.face === 'none' || (says2 && says2.symbol)) ? 'symbol' : 'face'; };
const ROUND = { square: 0, soft: 0.24, round: 0.5 };
const shapeOf = () => { // in the screen's px, whatever the scale of the rest
  const K = KIND[L.kind], h = Math.max(20, Math.min(76, L.bar.px - K.less)), icon2 = low() ? 16 : Math.min(h - 8, K.icon < 1 ? h * K.icon : K.icon), keys = !!holds() && W().wLines !== 'icon' && (W().wKeys === 'on' || (W().wKeys === 'auto' && L.kind === 'mac')), only = W().wLines === 'icon', space = iconOf() === 'none' ? 0 : icon2 + 8;
  return { h, icon: icon2, pad: only ? (h - icon2) / 2 : K.pad, at: K.pad + space, r: W().wRound !== 'auto' ? h * ROUND[W().wRound] : K.r < 1 ? h * K.r : K.r, keys, w: only ? h : (K.pad + space + words2 + K.pad + 2 + (keys ? 84 : 0)) };
};
let words2 = 60;
const ruler = document.createElement('canvas').getContext('2d');
const wide2 = (t, weight) => { ruler.font = `${weight} ${W().wFont}px "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif`; return ruler.measureText(t).width; };
// What it says: the song, what goes on, and else what the person picked. symbol: it has a picture of its own; tab: its page.
let info = {}, says2 = null, turnAt2 = 0;
const longDay = () => ({ title: new Date().toLocaleDateString([], { weekday: 'long' }), text: new Date().toLocaleDateString([], { day: 'numeric', month: 'long' }), tab: 'today', icon: 'today' });
// Each line on its own: [what it says, its icon and page]
const OF = (i, tab2) => ({ icon: i, tab: tab2, symbol: true }), dev = () => info.device || {}, ev = () => glance && glance[0], day2 = OF('today', 'today');
const LINE = {
  deviceName: [() => dev().title, OF('phone', 'devices')], deviceBattery: [() => dev().battery, OF('phone', 'devices')], deviceState: [() => dev().state, OF('phone', 'devices')],
  event: [() => (ev() ? (L.private ? 'An event' : ev().title) : 'Nothing planned'), day2], eventTime: [() => (ev() ? nextIn(ev()) : ''), day2],
  weekday: [() => longDay().title, day2], date: [() => longDay().text, day2], time: [() => hm(Date.now()), OF('focus', 'today')],
  battery: [() => (info.battery ? (info.battery.on ? `${info.battery.title}, ${info.battery.text.toLowerCase()}` : info.battery.text) : ''), OF('bolt', 'power')], cpu: [() => info.system && info.system.cpu, OF('chip')], memory: [() => info.system && info.system.memory, OF('chip')],
  notifTitle: [() => info.notif && info.notif.title, OF('bell', 'notifs')], notifText: [() => info.notif && info.notif.text, OF('bell', 'notifs')], files: [() => info.shelf && info.shelf.title, OF('shelf', 'shelf')],
  text1: [() => W().wTitle, null], text2: [() => W().wText, null], none: [() => '', null],
};
const SAYS = {
  next: () => { const n = glance && glance[0]; return n && (!n.at || n.at - Date.now() < 43200000) ? { on: true, title: L.private ? 'An event' : n.title, text: nextIn(n), tab: 'today', icon: 'today', symbol: true, timed: true } : null; },
  date: longDay,
  time: () => ({ title: hm(Date.now()), text: dateOf(Date.now()), tab: 'today', icon: 'focus', timed: true }),
  lines: () => { const [a, b] = [W().wLine1, W().wLine2], src = [a, b].map((k) => LINE[k][1]).find((x) => x), [t, u] = [a, b].map((k) => LINE[k][0]() || ''); return { title: t || u, text: t ? u : '', timed: [a, b].some((k) => ['time', 'eventTime'].includes(k)), ...(src || { icon: 'notchie' }) }; },
  text: () => ({ title: W().wTitle || W().wText || 'TwinDesk', text: W().wTitle ? W().wText : '', icon: 'notchie' }),
};
const TABOF = { device: 'devices', battery: 'power', notif: 'notifs', shelf: 'shelf' };
const told2 = (k) => (SAYS[k] ? SAYS[k]() : info[k] ? { ...info[k], tab: TABOF[k], symbol: true } : null);
function content() {
  const m = holds(), g = going[0], show2 = W().wShow;
  if (m) return { title: L.private ? (m.playing ? 'Playing' : 'Paused') : m.title, text: L.private ? '' : m.artist || m.app || '', icon: 'music', tab: 'music', symbol: true };
  if (g) return { title: `${Math.round(g.part * 100)}%`, text: g.out ? 'Sending' : 'Receiving', icon: g.out ? 'share' : 'keep', tab: 'shelf', symbol: true };
  if (focus) return { title: `${minutesOf(leftNow())} min`, text: { focus: 'Focus', watch: 'Stopwatch' }[focus.kind] || 'Break', icon: 'focus', tab: 'focus', symbol: true, timed: true };
  if (show2 === 'auto') { const n = told2('next'), d = told2('device'); return n || (d && d.on ? d : longDay()); }
  if (show2 === 'turns') { const all = ['next', 'device', 'notif', 'shelf'].map(told2).filter((x) => x && x.on).concat(longDay()); return all[turnAt2 % all.length]; }
  return told2(show2) || (show2 === 'next' ? { title: 'Nothing planned', text: dateOf(Date.now()), icon: 'today', tab: 'today', symbol: true } : longDay());
}
// On the left at rest, he stays there in what opens.
const lefty = () => widget() && iconOf() === 'face' && !(tab === 'music' && music);
function fillWidget() {
  if (!L || !widget()) return;
  const m = holds();
  says2 = content();
  body.classList.toggle('lefty', lefty());
  const a = says2.title || '', b = says2.text || '';
  $('w-title').textContent = a; $('w-text').textContent = b;
  words2 = Math.ceil(Math.min(low() ? W().wMost * 1.3 : W().wMost, Math.max(24, low() ? wide2(a, 600) + (b ? wide2(b, 400) + 7 : 0) : Math.max(wide2(a, 600), wide2(b, 400))))) + 2;
  const s = shapeOf(), box = $('widget');
  box.style.setProperty('--w-font', `${W().wFont}px`); box.style.setProperty('--w-at', `${s.pad}px`); box.style.setProperty('--w-i', `${s.icon}px`);
  const sym = $('w-icon'), i2 = iconOf() === 'symbol' ? says2.icon || 'notchie' : ''; if (sym.dataset.i !== i2) { sym.dataset.i = i2; sym.replaceChildren(...(i2 ? [icon(i2)] : [])); }
  box.style.setProperty('--at', `${s.at}px`); body.classList.toggle('w-only', W().wLines === 'icon'); box.style.setProperty('--words', `${words2}px`);
  body.classList.toggle('w-keys', s.keys); body.classList.toggle('w-low', low());
  if (m) put($('w-play'), m.playing ? 'pause' : 'play');
}
// Something else to say there: as wide as that is.
function drawWidget() { if (!L || !widget()) return; const was = JSON.stringify(shapeOf()); fillWidget(); if (mode === 'rest' && was !== JSON.stringify(shapeOf())) go('rest'); }
const nextIn = (n) => { const now = Date.now(), mins = Math.round((n.at - now) / 60000); return !n.at ? 'To do' : mins > 0 ? (mins < 60 ? `In ${mins} min` : `At ${hm(n.at)}`) : n.end > now ? `Now, until ${hm(n.end)}` : `Since ${hm(n.at)}`; };
// Where the shape is from its corner: in the bar, or beyond it.
function shift(m) {
  if (!widget()) return [0, 0];
  const at = m === 'rest' || m === 'away' || W().wGrow === 'here', w = size(m)[0], x = m === 'rest' || m === 'away' ? L.bar.side : Math.max(6 / L.k, Math.min(L.bar.side, innerWidth / L.k - w - L.bar.gap)), y = at ? (L.bar.px - shapeOf().h) / 2 / L.k : L.bar.size + L.bar.gap;
  return [L.place.endsWith('left') ? x : -x, L.place.startsWith('top') ? y : -y];
}
// ---- at the middle of a side: upright, and a pane when it opens ----
const RIM = () => (L.style === 'notch' ? 12 : 6); // what it keeps from the window's top and bottom
const asideTop = (h) => Math.min(innerHeight / L.k - h - RIM(), Math.max(RIM(), L.mid - h / 2));
const real = () => L.notch; // a Mac's own: its middle can't be drawn on
// So round it all is beside it: the cover or the time on its left, Notchie on its right. A mark that is wanted there (pause,
// a file on its way) sends Notchie to the left, next to the cover if there is one. The sound wave and Notchie take turns on the
// right, so it stays short: the wave while a song plays, Notchie for a moment now and then, and when it is paused or danced to.
let turn = false, turnBy = 0;
// Paused for a while, the song leaves the closed shape; pointed at, it is still there.
let stale = false, staleBy = 0;
// With the time wanted there, a paused song makes way at once, and one without a cover leaves its place to the time.
const timed = () => ['time', 'date'].includes(L.clock);
const song = () => (stale || (music && !music.playing && timed()) ? null : music);
function aging() {
  if (!music || music.playing) { clearTimeout(staleBy); staleBy = 0; stale = false; return; }
  if (!stale && !staleBy) staleBy = setTimeout(() => { staleBy = 0; stale = true; if (mode === 'rest') go('rest'); }, 10000);
}
const tight = () => !!(L.notch || L.narrow); // no room in the middle
const shares = () => !!(tight() && L.face !== 'none' && song() && L.right === 'bars' && !going.length);
const faced = () => !shares() || !music.playing || turn;
function turns() {
  clearTimeout(turnBy);
  if (!shares() || !music.playing || mode !== 'rest' || saving() || L.calm || !motion()[0] || document.hidden) { turn = false; return; }
  turnBy = setTimeout(() => {
    turn = !turn; go('rest');
    if (turn || !L.narrow || !L.titles || L.private || inside || mode !== 'rest' || L.style === 'spot') return;
    $('rest-title').textContent = music.title; widen(true);
    titling = setTimeout(() => widen(false), 5000);
  }, turn ? 6000 : 40000);
}
const bare = () => !!(song() && !music.art); // no cover: the time, or a note
function sides() {
  const face = L.face !== 'none', mark = !!(going.length || (song() && (L.right === 'pause' || !face))), left = !!(song() || focus || going.length || clocked());
  const says = !song() && !focus && !going.length && clocked();
  const by = !face ? '' : !mark ? 'right' : song() ? 'cover' : 'left';
  return { by, wing: by === 'cover' ? 62 : bare() && timed() ? 56 : by === 'left' && left ? 72 : left && !song() ? (says ? 56 : 50) : left || face ? 38 : 0 };
}
// The open tray: the date on the left, the time and Notchie on the right, beside a real notch as on any other screen, then the page, then the icons.
const headroom = () => (real() ? real().height + 8 : L.topClock || L.face !== 'none' ? 46 : 14);
const trayWide = () => (L.aside ? 436 : 0) || Math.max(tab === 'music' && beside() ? 640 : tab === 'notifs' || (tab === 'devices' && sect === 'one') ? WIDE : 464, real() ? real().width + (L.topClock ? 260 : 156) : 0);
const WIDE = 560; // for notifications
// As it rests, as wide and as high as the person has it: a real notch and a spot keep their own.
function size(m) { return widget() && m === 'rest' ? size2(m) : eight(size2(m)); }
function size2(m) {
  if (widget()) { const s = shapeOf(); if (m === 'rest') return [s.w / L.k, s.h / L.k, s.r / L.k]; if (m === 'away') return [s.w / L.k, 6, 3]; const p = sizeOf(m); return [p[0], p[1], Math.min(p[1] / 2, KIND[L.kind].panel)]; }
  if (m === 'rest' && lined() && L.notch) { const at = sizeOf(m); return [at[0], at[1] + STRIP, 13]; }
  if (m === 'rest' && lined()) return [L.lineWide * L.q, (L.style === 'notch' ? 32 : 34) * L.q * Math.max(1, (L.taller || 100) / 100), (L.style === 'notch' ? 13 : 17) * L.q];
  const at = sizeOf(m);
  if (L.aside) return m === 'rest' ? upright(at) : m === 'away' ? [24, 120, 12] : [Math.min(436, at[0]), m === 'tray' ? innerHeight / L.k - 2 * RIM() : Math.min(at[1], innerHeight / L.k - 2 * RIM()), at[2]];
  if (m !== 'rest' || real() || L.style === 'spot') return at;
  const least = rounded() ? 28 : (clocked() ? (dated() ? 200 : 118) : song() || focus || going.length ? 60 : 44) * L.q;
  const w = Math.max(least, at[0] * (L.wider || 100) / 100), h = Math.max(24 * L.q, at[1] * (L.taller || 100) / 100);
  return [w, h, Math.min(w / 2, h / 2, at[2] * h / at[1])];
}
const big = () => Math.round(Math.max(84, Math.min(220, innerHeight / L.k - 2 * RIM() - 344))); // the cover in the pane: what the rest of it leaves
function upright([w, h, r]) {
  if (L.style === 'spot' || rounded()) return [h, w, r];
  const long2 = Math.max(44 * L.q, w * (L.wider || 100) / 100), across = Math.max(24 * L.q, h * (L.taller || 100) / 100);
  return [across, long2, Math.min(across / 2, long2 / 2, r * across / h)];
}
const eight = (at) => (L.real ? [at[0], at[1], Math.min(8, at[1] / 2)] : at); // as Windows rounds its own
function sizeOf(m) {
  const n = real();
  const pad = n && m !== 'rest' ? n.height : 0;
  const spot = L.style === 'spot';
  if (m === 'away') return [120, 24, 12];
  if (m === 'bar' && n && L.face === 'none') return [n.width + 14, n.height + 8, 14];
  if (m === 'bar' && n) return [Math.max(140, n.width + 4), pad + 114, 34];
  if (m === 'bar') return [Math.max(L.face === 'none' ? 84 : 92, n ? n.width + 16 : 0), (L.face === 'none' ? 22 : 48) + pad, L.face === 'none' ? 11 : 21];
  if (m === 'carry') return [Math.min(464, Math.max(220, carriedWide + 28, carried.length * (43 * aspect() + 9) + 28)), 14 + CARRY + (carried.length ? 53 : 0) + 32 + pad, 28];
  if (m === 'rest') {
    const busy = song() || focus || going.length || clocked();
    if (rounded()) return [L.style === 'notch' ? 44 : 34, L.style === 'notch' ? 32 : 34, L.style === 'notch' ? 13 : 17].map((x) => x * L.q);
    const news = pend() && !L.aside && !song(); // its icon beside Notchie, clear of it
    if (clocked() && !n) return [L.aside ? 78 : (dated() ? 240 : 142) + (news ? 10 : 0), L.style === 'notch' ? 32 : 34, L.style === 'notch' ? 13 : 17].map((x) => x * L.q);
    if (n) return [n.width + 2 * sides().wing, n.height, 10];
    if (spot) return [36 * L.q, 36 * L.q, 18 * L.q];
    if (L.narrow) return [song() && body.classList.contains('titled') ? 196 : busy ? 14 + 2 * sides().wing : news ? 80 : 60, L.style === 'notch' ? 32 : 34, L.style === 'notch' ? 13 : 17].map((x) => x * L.q);
    return [song() ? (body.classList.contains('titled') ? 196 : L.face === 'none' ? 84 : 126) : busy ? 128 : L.face === 'none' ? 64 : news ? 84 : 78, L.style === 'notch' ? 32 : 34, L.style === 'notch' ? 13 : 17].map((x) => x * L.q);
  }
  if (m === 'peek') return cardSize();
  if (m === 'pop' && pop && pop.kind === 'notify') return [Math.max(400, n ? n.width + 40 : 0), (long(pop) ? 82 : 64) + (answers(pop) ? 42 : 0) + pad, pad ? 26 : 30];
  if (m === 'pop') return body.classList.contains('hush') ? [n ? n.width + 76 : 104, (n ? n.height : 0) + 40, 20] : [pop && pop.buttons ? 372 : n ? Math.max(312, n.width + 40) : 312, 64 + pad, pad ? 26 : 30];
  if (m === 'drop') return [464, 156 + pad, 30];
  if (L.high && !L.aside) return [trayWide(), headroom() + Math.max(L.high, tab === 'music' ? tall() : 0), 30];
  if (tab === 'music') return [trayWide(), headroom() + tall(), 30];
  if (tab === 'home') return [trayWide(), headroom() + 46 + Math.min(4, Math.max(2, homeRows())) * 58 + 4, 30];
  if (ownPage(tab)) return [trayWide(), headroom() + 46 + Math.min(4, Math.max(2, boardRows())) * 58 + 4, 30];
  return [trayWide(), headroom() + 214 + (tab === 'music' && picks() ? 34 : 0) + (tab === 'music' && sings() ? 44 : tab === 'notifs' ? 44 : tab === 'devices' ? (sect === 'one' ? 150 : 44) : tab === 'today' || tab === 'notchie' ? 44 : tab === 'ask' && (talk.talk.length || talk.busy) ? 54 : 0), 30];
}
const answers = (p) => !!(p && p.kind === 'notify' && L.popReply && !L.private && (p.reply || (p.actions || []).length));
const long = (p) => String(p.text || '').length > 42 || /\n/.test(p.text || '');
// Where the cover and the face are in each: x, y, scale, seen.
function spots(m, w, h) {
  const n = real(), pad = n && m !== 'rest' ? n.height : 0, spot = L.style === 'spot';
  if (n && m === 'rest' && lined()) h -= STRIP; // beside the notch as ever
  let a = [w / 2 - 20, 4, 0.2, 0], f = [0, h / 2 - 1.5, 0.9, L.face === 'none' ? 0 : 1];
  if (m === 'rest') {
    const q = n ? 1 : L.q;
    f = [0, h / 2 - 1.5 * q, 0.9 * q, f[3]];
    if (song()) { a = spot ? [5 * q, 5 * q, 26 * q / 84, 1] : [8 * q, (h - 22 * q) / 2, 22 * q / 84, 1]; if (spot) f[3] = 0; }
    if (n || (L.narrow && !spot && (song() || focus || going.length || clocked()))) { const { by, wing } = sides(); f = [by === 'right' ? w / 2 - wing * q / 2 : -w / 2 + (by === 'cover' ? 46 : wing - 19) * q, h / 2 - 1.5 * q, 0.85 * q, f[3]]; if (!faced()) { f[2] = 0.4; f[3] = 0; } }
  }
  if (m === 'rest' && lined() && !n) { f[3] = 0; a = [8 * L.q, (h - 22 * L.q) / 2, 22 * L.q / 84, 1]; }
  if (m === 'rest' && clocked() && !real()) f[0] = w / 2 - 21 * L.q;
  if (m === 'rest' && pend() && (!lined() || n) && !widget() && !L.aside) {
    if (spot || (L.notch && !song())) { f[3] = 0; a[3] = 0; } else if (!song()) { if (clocked()) f[0] -= 30 * L.q; else if (!(focus || going.length)) f[0] = -w / 2 + 25 * L.q; else if (!L.narrow) f[0] -= 12 * L.q; } else if (tight()) f[3] = 0;
  }
  if (m === 'rest' && L.aside && !spot) { // one under the other
    f = [0, (clocked() ? h - 23 * L.q : pend() && !song() ? h / 2 - 12 * L.q : h / 2) - 1.5 * L.q, 0.9 * L.q, pend() && (clocked() || song()) ? 0 : f[3]];
    if (song()) a = [(w - 22 * L.q) / 2, 8 * L.q, 22 * L.q / 84, 1];
  }
  if (m === 'rest' && widget()) {
    const s = shapeOf(), kind2 = iconOf(), art2 = kind2 === 'art';
    a = [s.pad / L.k, (s.h - s.icon) / 2 / L.k, s.icon / 84 / L.k, art2 ? 1 : 0]; f = [(-s.w / 2 + s.pad + s.icon / 2) / L.k, (s.h / 2 - 1) / L.k, s.icon / 25 / L.k, kind2 === 'face' && L.face !== 'none' ? 1 : 0];
  }
  if (m === 'bar') f = n ? [0, pad + 55, 2, f[3]] : [0, 18 + pad, 0.95, f[3]];
  if (m === 'carry') f = [0, 30 + pad, 0.6, 0];
  if (m === 'peek') { // the cover goes out with its page, and Notchie to where that page has it
    const big2 = gp === 'home' && !unread().length;
    a = gp === 'music' ? [12, 12 + pad, 52 / 84, 1] : [gp === 'home' ? w + 12 : -64, 12 + pad, 52 / 84, 0];
    f = gp === 'music' ? [0, 38 + pad, 1.5, f[3]] : big2 ? [(w / 2 - 44) * (lefty() ? -1 : 1), 36 + pad, greeting && !lefty() ? 0.8 : 1.5, greeting && !lefty() ? 0 : f[3]] : [w / 2 - 31, 25 + pad, 1.1, f[3]];
  }
  if (m === 'pop') {
    if (pop && pop.kind === 'song') a = [12, 10 + pad, 44 / 84, body.classList.contains('hush') ? 0 : 1];
    if (body.classList.contains('hush')) f = [0, pad + 19, 1.1, f[3]];
    else if (pop && pop.kind === 'hello') f = [-w / 2 + 38, pad + 29, 1.35, f[3]];
    else if (pop && !pop.buttons) f = [w / 2 - 42, pad + 29, 1.35, f[3]];
    else f[3] = 0;
  }
  if (m === 'drop') f = [w / 2 - 38, pad + 22, 1, f[3]];
  if (m === 'tray') {
    if (tab === 'music' && music) a = L.aside ? [(w - big()) / 2, 4 + headroom(), big() / 84, 1] : [22, 2 + headroom(), 64 / 84, 1];
    f = tab === 'notchie' ? [dressing ? -w / 2 + 114 : 0, (L.aside ? 150 : 90) + headroom(), 3.6, f[3]] : tab === 'music' && !music ? (picks() ? [0, 28 + headroom(), 1.9, f[3]] : [0, 48 + headroom(), 2.7, f[3]]) : tab === 'music' && !beside() ? [w / 2 - 54, 28 + headroom(), 1.9, f[3]] : n ? [w / 2 - 42, n.height / 2 - 1.5, 0.85, f[3]] : [(w / 2 - 46) * (lefty() ? -1 : 1), 21.2, 1.1, f[3]];
  }
  if (m === 'away') f[3] = 0;
  if (music && !music.art) a[3] = 0;
  return [a, f];
}
// A click on a tab may bring a page that is smaller than the one before, with the pointer now beside it: all of the old size counts
// as Notchie until the pointer has been on the new one.
let roomy = null;
function keep(fn) { const was = mode === 'tray' && reach('tray'); fn(); if (!was || mode !== 'tray') return; const now = reach('tray', true); roomy = was.w > now.w || was.h > now.h ? { w: Math.max(was.w, now.w), h: Math.max(was.h, now.h) } : null; }
// Beside the screen's edge a notch is flat; away from it, it has its shoulder there too.
const besides = () => (L.aside ? gap() : L.place.endsWith('left') ? (L.flat.left ? gap() : L.style === 'notch' ? 12 : gap()) : L.place.endsWith('right') ? (L.flat.right ? gap() : L.style === 'notch' ? 12 : gap()) : 0);
const gap = () => (widget() ? 0 : L.style === 'notch' || real() ? 0 : 6 + L.under); // under: a Mac's notch it isn't round
// Put away or hidden, only the middle of the edge brings it back, or the notch itself: no wider than what comes out there.
const calls = () => (real() ? real().width : L.style === 'spot' ? 60 : 110);
// What the pointer finds of it, from the edge: the gap too, so the very edge of the screen counts.
function reach(m, bare2) {
  if (roomy && m === 'tray' && !bare2) return roomy;
  const [w, h] = size(m);
  if (widget()) { const [x, y] = shift(m).map(Math.abs); return m === 'away' ? { w: w + x, h: 3 } : { w: w + x, h: h + y }; }
  if (m === 'away' && (L.aside || L.back)) return { w: 3, h: calls() }; // the edge it went into
  if (m === 'away') return { w: calls(), h: real() ? real().height : 3 };
  if (L.aside) return { w: w + gap(), h: h + 2 * RIM() };
  const ear = L.style === 'notch' ? 12 : 0, middle = !/left$|right$/.test(L.place);
  return { w: middle ? w + 2 * ear : w + besides() + ear, h: Math.max(h + gap(), m === 'bar' && L.back ? calls() : 0) };
}

// What fits in what is there already needs no more room: the window is left alone.
let roomBy = 0;
function roomTo(r) {
  if (!go.cut || (r.w <= go.cut.w && r.h <= go.cut.h)) return;
  send('shape', { r: null, to: r }); go.cut = null;
  if (!L.sized) return;
  roomFor = r;
  if (hasRoom()) return;
  move.hold(true); clearTimeout(roomBy); roomBy = setTimeout(goOn, 250);
}
let roomFor = null;
const hasRoom = () => innerWidth + 1 >= roomFor.w * L.k && innerHeight + 1 >= roomFor.h * L.k;
function goOn() { clearTimeout(roomBy); if (move.held) move.hold(false); }
addEventListener('resize', () => { if (move.held && hasRoom()) goOn(); });
function go(m) {
  const from = mode;
  if (m !== 'tray') roomy = null;
  mode = m;
  if (m === 'peek') { if (from !== 'peek') { gp = firstPage(); drawGlance(); sayHello(); } drawGlance(); go.card = cardKey(); } else hush2();
  fillWidget();
  turns();
  const [w, h, r] = size(m), [a, f] = spots(m, w, h);
  roomTo(reach(m)); // room first; cut closer once it is still (move.still)
  body.dataset.mode = m; dress();
  if (m === 'peek' || m === 'tray') wasAt[m] = { w, h, r, ax: a[0], ay: a[1], as: a[2], fx: f[0], fy: f[1], fs: f[2], art: a[3], face: f[3], music: !!song() };
  body.classList.toggle('pend', pend());
  body.classList.toggle('lined', m === 'rest' && lined()); body.classList.toggle('beside', tab === 'music' && beside());
  body.classList.toggle('away', m === 'away');
  body.classList.toggle('loading', m === 'bar' && !tucking);
  body.style.setProperty('--top', `${headroom()}px`); body.style.setProperty('--high', `${real() ? real().height : 46}px`); body.style.setProperty('--date', `${(trayWide() - (real() ? real().width : 0)) / 2 - 26}px`);
  body.style.setProperty('--pad', `${real() && m !== 'rest' ? real().height : 0}px`);
  art.style.opacity = a[3]; faceAt.style.opacity = f[3];
  const n = real(), edge = n ? { w: n.width, h: n.height, r: 10, fy: n.height * 0.4, fs: 0.3 } : widget() ? { w, h: 6, r: 3, fy: -6 } : L.aside ? { w: 6, h: 40, r: 3, fx: 0, fy: 20 } : { w: 40, h: 6, r: 3, fy: -6 }; // out of the edge, or of the notch
  if (from === 'away' && m === 'bar') move.set({ fs: 0.4, ...edge, fx: 0 }, true);
  const small = m === 'away' ? edge : {};
  if (n && m === 'bar' && L.face === 'none') { const x = w - 3.5, y = h - 3.5, c = 11; for (const p of $('rim').children) p.setAttribute('d', `M3.5 1V${y - c}Q3.5 ${y} ${3.5 + c} ${y}H${x - c}Q${x} ${y} ${x} ${y - c}V1`); }
  if (L.aside) body.style.setProperty('--big', `${big()}px`);
  const [sx, sy] = shift(m);
  if (widget()) Object.assign($('edge').style, { [L.place.endsWith('left') ? 'left' : 'right']: `${L.bar.side}px`, width: `${size('rest')[0]}px`, height: `${L.bar.size + (m === 'rest' ? 0 : L.bar.gap + 2)}px` });
  behind(m, w, h, sx, sy);
  // The light of the cover: round it where it is going to be, in the menu and on the small card. The closed shape has none.
  const lit = L.glow && !!music && !!music.art && ((m === 'tray' && tab === 'music') || (m === 'peek' && gp === 'music'));
  body.classList.toggle('glow', lit);
  if (lit) for (const [k, v] of [['--gx', a[0] + 42 * a[2]], ['--gy', a[1] + 42 * a[2]]]) $('glow').style.setProperty(k, `${v}px`);
  move.set({ sx, sy, w, h, r, ax: a[0], ay: a[1], as: a[2], fx: f[0], fy: f[1], fs: f[2], ...small }, !from);
  spare();
  drawRight();
  titles();
  if (BUSY.includes(from) && !BUSY.includes(m) && waiting.length) setTimeout(popShow, 600); // what came meanwhile
  if (m !== 'tray') { drawWave(); $('t-music').classList.remove('outs'); }
  face.show(m !== 'away' && !document.hidden && f[3] > 0);
  if (m !== 'tray' && typing) { saveNote(); type(false); if (document.activeElement) document.activeElement.blur(); }
  if (m !== 'tray' && tab) { wardrobe(false); tab = ''; send('tab', { id: '' }); }
  if (m !== 'peek') slideEnd(); else { slide(); if (from !== 'peek') { if (music) send('look'); } }
  arrange();
  if (L.lyrics) { askWords(); sing(); }
  tick();
  slipping();
  doneSoon();
}
// On battery nothing moves by itself: only what you do, and news. (The page is told when the plug goes in or out.)
let plugged = true, asGiven = null, battery = null, hasBattery = false; // battery: the browser's, which makes one up where there is none
const saving = () => !plugged && L.saver;
const spare = () => face.where(['rest', 'away'].includes(mode), saving() || (L.calm && ['rest', 'away'].includes(mode)), mode === 'tray' && tab === 'notchie', mode === 'tray' && tab === 'music');
function power(on) { if (plugged === on) return; plugged = on; if (!L || !mode) return; if (L.away) HEAR.look({ look: asGiven }); spare(); drawTime(); waving(); }
if (navigator.getBattery) navigator.getBattery().then((b) => { battery = b; power(b.charging); b.onchargingchange = () => { power(b.charging); if (mode === 'tray') drawNow(); }; b.onlevelchange = () => { if (mode === 'tray' && L.ring === 'battery') drawNow(); }; }).catch(() => {});
let stepped = false; // TwinDesk's own pill is where it is: away till that has gone
// Live: something goes on that is worth a look. A pop-up brings it out by itself.
const lively = () => !!((music && music.playing) || focus || going.length);
const idle = () => !!(L.live && !lively() && !pend());
const home = () => ((tucked || stepped || L.style === 'hidden' || (idle() && ['', 'away', 'bar'].includes(mode || ''))) && !inside ? 'away' : 'rest');
const rehome = () => { if (L && L.live && ['rest', 'away'].includes(mode) && !tucking && mode !== home()) { seenAgain(); go(home()); } slipping(); };
const settle = () => { if (pop || (waiting.length && !BUSY.includes(mode)) || mode === 'carry') return; if (mode !== home()) go(home()); else slipping(); };
// Nothing goes on any more: it stays a second, then hops into the edge as when it is put away. Back into a real notch it just shrinks.
const SLIP_MS = 1000;
let slipBy = 0;
const slips = () => !!(L && mode === 'rest' && idle() && !inside && !tucking && !pop);
function slipping() {
  if (!slips()) { clearTimeout(slipBy); slipBy = 0; return; }
  slipBy ||= setTimeout(() => {
    slipBy = 0;
    if (!slips()) return;
    if (real() || !motion()[0]) { go('away'); return; }
    gone(() => { if (idle() && !inside) go('away'); else { seenAgain(); body.classList.remove('going'); go('rest'); } });
  }, SLIP_MS);
}
// TwinDesk 4 draws the closed shape without a page (lib/island.js): closed for a while, this one isn't needed any more.
const DONE_MS = 30000;
let doneBy = 0;
const wasAt = {}; // how the small card and the menu were last: that one begins to grow before its page is here
const isDone = () => !!(L && L.isle && ['rest', 'away'].includes(mode) && !inside && !pop && !waiting.length && !tucking && !typing && !(moving && moving.on) && !full);
function doneSoon() {
  if (!isDone()) { clearTimeout(doneBy); doneBy = 0; return; }
  doneBy ||= setTimeout(() => { doneBy = 0; if (isDone()) send('done', { at: wasAt }); }, DONE_MS);
}
// The hop into the edge, then what comes after it.
function gone(then) {
  $('wrap').classList.add('gone'); if (L.apple) ownGlass(move.v); if (L.real) { body.classList.add('going'); setTimeout(() => mat(null), 60); }
  tucking = setTimeout(() => { tucking = 0; then(); }, motion()[0] ? 420 : 20);
}

$('lock').onclick = () => send('lock', { on: !L.locked });

// ---- what it is made of. All of it stands still: a colour, or a tiny picture of the desktop under a tint (Mica), or light on its
// edges (Liquid glass). Nothing is blurred and nothing behind it is looked at ----
const COLOURS = { black: '#000000', graphite: '#26262b', white: '#ffffff', plum: '#2b1738', ocean: '#0b2a3f', glass: '#1a1c24', dynamic: '#000000' };
const PANEL = { windows: ['#232323', '#f3f3f3'], mac: ['#1d1e26', '#e9eaf0'], gnome: ['#303034', '#fafafb'], kde: ['#2a2e32', '#eff0f1'] };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
let desk = ''; // the picture that is set
// With a glass background it is black while it is closed, or as was picked: glass too, or a colour. Its words go with that.
let pale = false;
const closed = () => !mode || ['rest', 'away', 'bar'].includes(mode);
function dress() {
  const shut = !!L && !widget() && body.classList.contains('glass') && L.shut !== 'glass', hex = L && L.shut === 'colour' ? L.shutColour : '#000000', [r, g, b] = rgb(hex);
  body.classList.toggle('shuts', shut); body.classList.toggle('shut', shut && closed()); if (shut) body.style.setProperty('--shut', hex);
  body.classList.toggle('t-white', shut && closed() ? (r * 299 + g * 587 + b * 114) / 1000 > 150 : pale);
}
function material() {
  const p = L.paint, win11 = !!L.real, mica = !win11 && (widget() ? L.kind === 'windows' && ['acrylic', 'mica'].includes(W().wPanel) : ['mica', 'acrylic'].includes(L.theme)), dynamic = !widget() && L.theme === 'dynamic', glass = widget() ? L.kind === 'mac' : dynamic || L.theme === 'glass';
  if (dynamic) L.light = false; // black where it begins, so its words are white whatever is behind it
  if (glass && !dynamic && L.tone === 'auto' && bright !== null) L.light = bright; // as Apple's own: it goes with what is behind it
  const same = widget() && L.kind === 'windows' && L.match; // the taskbar's own colour, or one that was picked
  const hex = same || (win11 || (glass && !widget()) ? (L.light ? '#f3f3f3' : glass ? '#1d1e26' : '#1c1c1c') : widget() ? PANEL[L.kind][L.light ? 1 : 0] : mica ? (L.light ? '#f3f3f3' : '#1c1b1b') : L.theme === 'custom' ? p.colour : COLOURS[L.theme] || '#000000'), [r, g, b] = rgb(hex);
  body.classList.toggle('real', win11); if (!glass) clearGlass();
  const veil2 = L.light !== L.sysLight ? Math.max(72, L.veil) : L.veil; // the system's own is dark, or light: the other one takes more
  body.style.setProperty('--over', `rgba(${r}, ${g}, ${b}, ${Math.max(2, veil2) / 100})`);
  const gt = rgb(L.glassTint), clear2 = L.glassTint === '#24283a'; body.classList.toggle('own', !clear2); body.style.setProperty('--gt', clear2 && L.light ? '250, 250, 253' : gt.join(', '));
  const see = widget() || mica || glass || win11 ? 0 : p.clear;
  pale = (r * 299 + g * 587 + b * 114) / 1000 > 150;
  body.classList.toggle('mica', mica && !!p.desktop); body.classList.toggle('glass', glass); body.classList.toggle('dynamic', dynamic); body.classList.toggle('apple', glass && !!L.apple);
  body.classList.toggle('shot', glass && !!shotAt); body.classList.toggle('lens', glass && !!shotAt && lens.has); // (a new look starts the page's classes over; what is behind it is still known)
  // Dynamic glass: black at the edge of the screen it hangs from, clear glass at the other end.
  body.style.setProperty('--from', L.aside ? (L.place.endsWith('left') ? 'to right' : 'to left') : L.place.startsWith('bottom') ? 'to top' : 'to bottom');
  body.style.setProperty('--solid', hex); body.style.setProperty('--bg', see ? `rgba(${r}, ${g}, ${b}, ${1 - see / 100})` : hex);
  dress(); body.style.setProperty('--glass', String(Math.round(L.glass * 0.9) / 100));
  if (dynamic) { const f = L.level * 1.06; for (const [n, at] of [['--d0', 0], ['--d1', 0.25], ['--d2', 0.5], ['--d3', 0.75], ['--d4', 1]]) body.style.setProperty(n, `${Math.round(f + 48 * at)}%`); } // where it melts
  body.style.setProperty('--tint', `rgba(${r}, ${g}, ${b}, 0.91)`);
  if (desk !== p.desktop) { desk = p.desktop; body.style.setProperty('--desk', desk ? `url("${desk}")` : 'none'); }
}
// ---- what follows the shape as it moves: the system's own material behind the window, and the picture in the glass ----
let seen2 = false, bright = null, kept = null, lastMat = '', glassAt = 0, shotAt = null;
const boxOf = (v) => {
  const w = innerWidth / L.k, h = innerHeight / L.k, b = widget() ? Math.abs(v.sx) : besides(), g = widget() ? Math.abs(v.sy) : gap();
  return { x: L.place.endsWith('left') ? b : L.place.endsWith('right') ? w - b - v.w : (w - v.w) / 2, y: L.aside ? asideTop(v.h) : L.place.startsWith('bottom') ? h - g - v.h : g, w: v.w, h: v.h };
};
function follow(v, on) { // on: as it moves
  const b = boxOf(v);
  if (L.real) { // there, to the eye: the last half pixel takes the springs a while
    const there = ['w', 'h', 'sx', 'sy'].every((k) => Math.abs(move.to[k] - move.v[k]) < 0.6 && Math.abs(move.speed[k]) < 14);
    return there ? stand(boxOf(move.to), true) : stand(b, !on && !move.frame);
  }
  if (L.apple) { ownGlass(v, on); return undefined; }
  if (!shotAt) return undefined;
  if (lens.has) { drawLens(v, b, on); return undefined; }
  $('glass').style.transform = `translate(${shotAt.x - b.x}px, ${shotAt.y - b.y}px)`;
  const Z = 0.86; // the rim shows what is beside it, drawn together, as thick glass does
  $('bent').style.transform = `translate(${b.w / 2 + (shotAt.x - b.x - b.w / 2) * Z}px, ${b.h / 2 + (shotAt.y - b.y - b.h / 2) * Z}px) scale(${Z})`;
  return undefined;
}
const lens = new Lens($('lens'));
// A Mac's own glass stands behind the window (lib/apple-glass.js). It hears of a move a frame or two late, so it is told where that will be by then.
let lastOwn = '';
function seenAgain() { $('wrap').classList.remove('gone'); if (L && L.apple) follow(move.v); }
function ownGlass(v, on) {
  const at = on ? { ...v } : v, k = L.k, cls = body.classList, notch = !widget() && L.style === 'notch', up = L.place.startsWith('bottom'), n = (x) => Math.round(x * k * 4) / 4;
  if (on) for (const x of ['w', 'h', 'r', 'sx', 'sy']) at[x] = v[x] + Math.max(-60, Math.min(60, (move.speed[x] || 0) * 0.022));
  const b = boxOf(at), gone2 = mode === 'away' || (cls.contains('shut') && !on) || $('wrap').classList.contains('gone') || at.w < 2 || at.h < 2;
  if (cls.contains('shut') && b.w > 8 && b.h > 8) { b.x += 1; b.y += 1; b.w -= 2; b.h -= 2; } // all covered: not even its rim shows
  const flat = !notch ? [0, 0, 0, 0] : L.aside ? [cls.contains('left'), 0, cls.contains('right'), 0] : [cls.contains('fl'), !up, cls.contains('fr'), up];
  const m = { r: gone2 ? null : { x: n(b.x), y: n(b.y), w: n(b.w), h: n(b.h) }, round: Math.max(0, Math.min(n(at.r), n(b.w) / 2, n(b.h) / 2)), flat: flat.map(Number), light: !!L.light }, key = JSON.stringify(m);
  if (key !== lastOwn) { lastOwn = key; send('apple', m); }
}
lens.again = () => { if (L && shotAt && seen2 && wantsGlass()) drawLens(move.v, boxOf(move.v), !!move.frame); };
lens.gone = () => { shotAt = null; wantShot(0); };
// How clear or tinted, and from where to where Dynamic glass comes out of black: closed it is black as the notch itself, open it is glass.
function drawLens(v, b, moving) {
  if (body.classList.contains('shut') && !moving && lens.x) return; // nothing of it shows
  const open = mode !== 'rest' && mode !== 'away', notch = !widget() && L.style === 'notch', cls = body.classList, up = L.place.startsWith('bottom'), g = L.glass / 100;
  const flat = notch ? L.aside ? [cls.contains('left'), 0, cls.contains('right'), 0] : [cls.contains('fl'), !up, cls.contains('fr'), up] : [0, 0, 0, 0];
  // As clear and as tinted as Apple's own two kinds of glass, dark and light, measured: the slider goes from the one to the other.
  const dyn = cls.contains('dynamic'), own = L.glassTint === '#24283a', mix2 = (a, z) => a + (z - a) * g, a = L.light ? mix2(0.3, 0.72) : dyn ? mix2(bright ? 0.5 : 0.04, bright ? 0.72 : 0.6) : mix2(0.2, 0.76); // (its white words need it darker over a bright window)
  const tint = own ? Array(3).fill((L.light ? mix2(222, 246) : dyn ? mix2(20, 38) : mix2(70, 44)) / 255) : rgb(L.glassTint).map((x) => x / 255), from = L.level * 0.0104;
  lens.draw({ w: b.w, h: b.h, r: Math.max(0, v.r) }, { x: shotAt.x - b.x, y: shotAt.y - b.y, w: shotAt.w, h: shotAt.h }, flat.map(Number), L.aside ? (L.place.endsWith('left') ? 2 : 3) : up ? 1 : 0, { w: innerWidth / L.k, h: innerHeight / L.k, k: L.k },
    dyn ? { tint: [...tint, a], frost: mix2(0.05, 0.8), light: 0.8, from: open ? from : -1, to: open ? from + 0.48 : -0.5, dyn: 1 } : { tint: [...tint, a], frost: mix2(open ? 0.3 : 0.1, 1), light: L.light ? 1.2 : 0.9, from: -1, to: -0.5, dyn: 0 }, moving);
}
// Windows shows a see-through window some 80 ms later than the one behind it, so that one can't move along: it would stick out. While
// the shape changes it is one solid colour, all its own; once it is still, the material stands right behind it and shows through.
let standAt = '', leaveBy = 0, showBy = 0;
function stand(b, still2) {
  const key = mode === 'away' ? '' : [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 2)).join();
  if (!still2) {
    if (key === standAt || body.classList.contains('going')) return;
    clearTimeout(showBy); standAt = ''; body.classList.add('going');
    leaveBy ||= setTimeout(() => { leaveBy = 0; if (body.classList.contains('going')) mat(null); }, 90); // (once the solid colour is seen)
    return;
  }
  clearTimeout(leaveBy); leaveBy = 0;
  if (key === standAt && !body.classList.contains('going')) { mat(mode === 'away' ? null : b); return; }
  standAt = key;
  mat(mode === 'away' ? null : b);
  clearTimeout(showBy); showBy = setTimeout(() => body.classList.remove('going'), 50);
}
// Told to main.js only as it changes. At rest the Widget has none: there the bar itself is behind it.
function mat(b) {
  if (b && widget() && mode === 'rest') b = null;
  const k = L.k, up2 = b && !widget() && !L.aside && L.place.startsWith('top') && L.flat.top && gap() === 0 ? 8 : 0; // its upper corners are over the edge
  const r = b && { x: b.x * k, y: b.y * k - up2, w: b.w * k, h: b.h * k + up2 }, key = JSON.stringify(r);
  if (key !== lastMat) { lastMat = key; send('mat', { r }); }
}
const wantsGlass = () => !L.real && (widget() ? L.kind === 'mac' : ['glass', 'dynamic'].includes(L.theme));
function wantShot(old = 1500) { if (L && wantsGlass() && !document.hidden && performance.now() - glassAt > old) { glassAt = performance.now(); send('grab'); } }
function clearGlass() { shotAt = kept = null; bright = null; body.classList.remove('shot', 'lens'); }
// Blurred where the web view has no blur for a canvas (Safari's, and Linux's): laid over itself many times, a little further each time, as a bell's curve would.
function softly(y, c, w, h, by) {
  const once = (from, dx, dy) => { const o = document.createElement('canvas'), z = o.getContext('2d'), n = Math.ceil(by * 2.2), step = Math.max(1, by / 4); o.width = w; o.height = h; let all = 0; for (let d = -n; d <= n; d += step) { const k = Math.exp(-d * d / (2 * by * by)); all += k; z.globalAlpha = k / all; z.drawImage(from, d * dx, d * dy); } return o; };
  y.drawImage(c, 0, 0); y.drawImage(once(once(c, 1, 0), 0, 1), 0, 0);
}
// The picture of what is behind: blurred once, here. Where Notchie itself was in it, what is beside it is drawn over.
async function drawGlass(m) {
  const i = new Image(); i.src = m.url;
  try { await i.decode(); } catch (_) { return; }
  if (!L || !wantsGlass()) return;
  const K = Math.min(1, i.width / m.w), w = Math.round(m.w * K), h = Math.round(m.h * K), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  c.width = w; c.height = h; x.drawImage(i, 0, 0, w, h);
  const b = boxOf(move.v), l = (b.x - m.x) * K - 3, t = (b.y - m.y) * K - 3, bw = b.w * K + 6, bh = b.h * K + 6, side = L.aside || bw < bh;
  const same = kept && ['x', 'y', 'w', 'h'].every((k) => kept[k] === m[k]);
  if (same && !m.whole && mode !== 'rest' && mode !== 'away') x.drawImage(kept.c, l, t, bw, bh, l, t, bw, bh); // open: as it was there before it opened
  else if (mode !== 'away' && !m.whole) { // from both ends to the middle
    const n2 = 24, a = side ? Math.max(0, t - 5) : Math.max(0, l - 5), z = side ? Math.min(h - 5, t + bh) : Math.min(w - 5, l + bw), part = (q) => (side ? x.drawImage(c, l, q, bw, 4, l, t, bw, bh) : x.drawImage(c, q, t, 4, bh, l, t, bw, bh)), rows = document.createElement('canvas');
    rows.width = w; rows.height = h; rows.getContext('2d').drawImage(c, 0, 0); // (what is drawn from may not change meanwhile)
    part(a); x.save(); // one end, and the other over it bit by bit
    for (let k = 0; k < n2; k++) { x.globalAlpha = (k + 0.5) / n2; if (side) x.drawImage(rows, l, z, bw, 4, l, t + bh * k / n2, bw, bh / n2 + 0.5); else x.drawImage(rows, z, t, 4, bh, l + bw * k / n2, t, bw / n2 + 0.5, bh); }
    x.restore();
  }
  const at = x.getImageData(Math.max(0, l), Math.max(0, t), Math.max(1, Math.min(w, bw)), Math.max(1, Math.min(h, bh))).data; let n = 0;
  for (let k = 0; k < at.length; k += 16) n += at[k] * 0.3 + at[k + 1] * 0.59 + at[k + 2] * 0.11;
  n /= at.length / 16;
  kept = { c, x: m.x, y: m.y, w: m.w, h: m.h };
  const blurred = (n2) => { const o = document.createElement('canvas'), y = o.getContext('2d'); o.width = w; o.height = h; if (y.filter !== undefined) { y.filter = `blur(${n2}px)`; y.drawImage(c, 0, 0); } else if (n2 < 1) y.drawImage(c, 0, 0); else softly(y, c, w, h, n2); return o; };
  body.classList.toggle('lens', lens.picture(blurred(0.3), blurred(9 * K), L.plain));
  if (!lens.has) for (const [id, blur] of [['glass', 7], ['bent', 1.6]]) { const o = $(id), y = o.getContext('2d'); o.width = w; o.height = h; o.style.width = `${m.w}px`; o.style.height = `${m.h}px`; y.filter = `blur(${blur}px) saturate(1.5)`; y.drawImage(c, 0, 0); }
  if (L.apple) { shotAt = null; body.classList.remove('shot', 'lens'); } else { shotAt = { x: m.x, y: m.y, w: m.w, h: m.h }; body.classList.add('shot'); }
  const was = bright; bright = n > (was ? 150 : 175);
  if (was !== bright && L.tone === 'auto') material();
  follow(move.v, move.frame);
}

// Mica shows the part of the desktop it is over, as the system's own does: set for where it is going to be.
function behind(m, w, h, sx, sy) {
  const s = L.paint.screen;
  if (!s || !body.classList.contains('mica')) return;
  const W = innerWidth / L.k, H = innerHeight / L.k, b = widget() ? Math.abs(sx) : besides(), g = widget() ? Math.abs(sy) : gap();
  const x = L.place.endsWith('left') ? b : L.place.endsWith('right') ? W - b - w : (W - w) / 2, y = L.aside ? asideTop(h) : L.place.startsWith('bottom') ? H - g - h : g;
  body.style.setProperty('--desk-size', `${s.w}px ${s.h}px`); body.style.setProperty('--desk-at', `${-Math.round(s.x + x)}px ${-Math.round(s.y + y)}px`);
}

// ---- the pointer ----
// On the Widget's own buttons nothing opens in their place.
$('w-keys').addEventListener('mouseenter', () => { clearTimeout(hovering); }); $('w-keys').addEventListener('mousemove', () => { clearTimeout(hovering); }); $('w-keys').addEventListener('mouseleave', () => { if (inside && mode === 'rest') point(300); });
let hovering = 0, leaving = 0, holding = 0;
const clear = () => { clearTimeout(hovering); clearTimeout(leaving); clearTimeout(holding); };
// Put away with a right click: its eyes, a small hop, into the edge. The pointer held there brings it back.
let tucked = false, tucking = 0, near = false; // near: the pointer was at the very edge as it went, so it has to leave first
const HOLD = () => Math.max(60, L.edge);
let barFrom = 0;
// The bar at the edge, till it is full: then what a hidden one opens, the small card or all of it.
function filling() {
  hovering = setTimeout(() => { if (!inside || mode !== 'bar') return; untuck(); face.feel('happy', 900); if (L.peek) { look(); go('peek'); } else open(); }, Math.max(0, HOLD() + 30 - (performance.now() - barFrom)));
}
function tuck(at, asked2) {
  if (!L || (!L.tuck && !asked2) || (moving && moving.on) || tucking || grab || ['away', 'drop', 'carry'].includes(mode) || (pop && pop.kind === 'call')) return;
  clear(); clearTimeout(popTimer);
  pop = null; waiting = []; inside = false; tucked = true; near = at < 6;
  body.classList.remove('hush', 'titled');
  send('tuck', { on: true });
  face.watch(false);
  const into = !!real(); // back into the notch, as it came
  tucking = setTimeout(() => {
    if (into) { tucking = 0; go('away'); return; }
    gone(() => go('away'));
  }, motion()[0] ? (into ? 820 : 480) : 0);
  go('bar');
  if (L.face !== 'none') face.wink();
}
function untuck() {
  clearTimeout(tucking); tucking = 0;
  seenAgain();
  if (tucked) { tucked = false; send('tuck', { on: false }); }
}
function enter() {
  if (inside || !L || tucking || near) return;
  inside = true;
  if (mode === 'pop' && pop && pop.kind === 'notify') saw(pop.id);
  wantShot(2500);
  face.watch(true);
  clear();
  face.wake(true);
  if (mode === 'away') {
    // Passing by isn't asking for it: it comes once the pointer rests there.
    hovering = setTimeout(() => {
      if (!inside || mode !== 'away') return;
      seenAgain();
      body.style.setProperty('--bar', `${HOLD()}ms`);
      barFrom = performance.now();
      go('bar');
      face.arrive(HOLD());
      filling();
    }, 60);
    return;
  }
  if (mode === 'bar') { filling(); return; } // it slipped off for a moment
  if (mode === 'rest') { if (face.mood === face.base) { if (music) face.dance(2600); else face.feel('happy', 800); } point(); }
}
// What a click, the pointer on it or a hold does: at rest the small card where that opens it, else the tray; on the card the
// tray. L.peek is what opens the card, '' without it.
function by(how) {
  if (mode === 'rest' && L.peek === how) { inside = true; look(); go('peek'); } else if ((mode === 'rest' || mode === 'peek') && L.open === how) { inside = true; open(); }
}
function point(ms = 90) {
  if (mode === 'rest' && (L.peek || L.open) === 'hover') hovering = setTimeout(() => { if (inside) by('hover'); }, L.peek ? ms : L.wait);
}
function leave() {
  if (!inside || grab || (moving && moving.on)) return;
  inside = false;
  if (typing) { if (!move.frame) move.still(); return; } // it stays while something is typed
  face.watch(false);
  clear();
  $('wrap').classList.remove('press');
  cancelAnimationFrame(looked); looked = 0;
  face.look(0, 0);
  if (mode === 'bar') { leaving = setTimeout(() => { if (!inside && mode === 'bar') go('away'); }, 280); return undefined; }
  leaving = setTimeout(() => { if (!inside && mode !== 'drop' && mode !== 'carry') { if (pop) popNext(1500); else { settle(); doneSoon(); } } }, mode === 'tray' ? 260 : 180);
  return undefined;
}
// On it: on the shape it has, or is on its way to. While it closes its window is still as large as it was open; a pointer
// there isn't on it any more, and only the pill opens it again.
function onIt(e) {
  if (!L || !mode) return false;
  if (roomy && isOn(e, reach('tray', true))) { roomy = null; if (!move.frame) move.still(); }
  return isOn(e, reach(mode));
}
function isOn(e, r) {
  const beside = L.aside || L.back, wait = mode === 'bar' && !widget() ? calls() + 16 : 0;
  const w = Math.max(r.w, beside ? 0 : wait) * L.k + 2, h = Math.max(r.h, beside ? wait : 0) * L.k + 2, x = e.clientX, W = innerWidth;
  if (widget() && (mode === 'rest' || mode === 'away') && (L.place.endsWith('left') ? x : W - x) < L.bar.side * L.k - 3) return false;
  if (L.aside) { const top = Math.min(innerHeight - h, Math.max(0, L.mid * L.k - h / 2)); return (L.place === 'left' ? x <= w : x >= W - w) && e.clientY >= top && e.clientY <= top + h; }
  return (L.place.endsWith('left') ? x <= w : L.place.endsWith('right') ? x >= W - w : Math.abs(x - W / 2) <= w / 2) && (L.place.startsWith('bottom') ? innerHeight - e.clientY : e.clientY) <= h;
}
// A Mac: whether the window takes the pointer goes by where that is (main.js, touch).
let touching = false;
const touch = (on) => { if (touching === on) return; touching = on; if (L && L.mac) send('touch'); };
document.documentElement.addEventListener('mouseenter', (e) => { if (onIt(e)) { touch(true); enter(); } });
document.documentElement.addEventListener('mouseleave', () => { near = false; touch(false); leave(); });
let looked = 0, lookAt = 0, heard = 0; // heard: how often the pointer was
for (const e of ['mouseenter', 'mousemove', 'mouseleave', 'dragover']) document.documentElement.addEventListener(e, () => { heard++; }, true);
document.addEventListener('mousemove', (e) => {
  dragOut = false;
  const on = onIt(e);
  touch(on);
  if (!on) { near = false; if (inside) leave(); return; }
  if (!inside) enter();
  if (!L || !L.looks || L.face === 'none' || looked) return;
  looked = requestAnimationFrame(() => {
    looked = 0;
    const r = faceAt.getBoundingClientRect();
    if (mode !== 'rest' && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) face.stroke();
    if (performance.now() - lookAt < (saving() || L.frames === 'saver' ? 110 : L.frames === 'full' ? 14 : 30)) return;
    lookAt = performance.now();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), d = Math.max(60, Math.hypot(dx, dy));
    face.look(dx / d, dy / d, true);
  });
});
// Position › Custom: held and dragged, the closed shape and the small card go along with the pointer.
let moving = null;
$('pill').addEventListener('pointerdown', (e) => {
  if (e.button || !L.moves || !['rest', 'peek'].includes(mode) || e.target.closest('button, input, .gfile')) return;
  moving = { x: e.screenX, y: e.screenY, wx: e.screenX - e.clientX, wy: e.screenY - e.clientY, on: false, id: e.pointerId, frame: 0 };
  clearTimeout(hovering);
});
document.addEventListener('pointermove', (e) => {
  if (!moving || e.pointerId !== moving.id) return;
  const dx = e.screenX - moving.x, dy = e.screenY - moving.y;
  if (!moving.on) { if (Math.hypot(dx, dy) < 6) return; moving.on = true; clear(); $('pill').setPointerCapture(e.pointerId); body.classList.add('moving'); }
  moving.at = { x: moving.wx + dx, y: moving.wy + dy, dx, dy };
  moving.frame ||= requestAnimationFrame(() => { if (moving) { moving.frame = 0; send('move', moving.at); } });
});
function dropIt() {
  const m = moving;
  moving = null;
  if (!m || !m.on) return;
  held = true; setTimeout(() => { held = false; }); // no click
  body.classList.remove('moving');
  const [w, h] = size('rest'), g = gap() * L.k, b = (widget() ? L.bar.side : besides()) * L.k, W = w * L.k, H = h * L.k, left = L.place.endsWith('left'), right = L.place.endsWith('right');
  send('move', { ...m.at, end: true, px: left ? b : right ? innerWidth - b - W : (innerWidth - W) / 2, py: L.aside ? asideTop(h) * L.k : L.place.startsWith('bottom') ? innerHeight - g - H : g, w: W, h: H, gap: g });
  inside = false; go(home());
}
document.addEventListener('pointerup', dropIt); document.addEventListener('pointercancel', dropIt);
let held = false; // the click that ends a hold is none
$('pill').addEventListener('pointerdown', (e) => {
  if (e.button || e.target.closest('button, input') || (mode !== 'rest' && mode !== 'peek' && mode !== 'pop')) return;
  $('wrap').classList.add('press');
  held = false;
  if (L.open === 'hold' || (mode === 'rest' && L.peek === 'hold')) holding = setTimeout(() => { held = true; $('wrap').classList.remove('press'); if (mode === 'pop') open(); else by('hold'); }, L.wait);
});
document.addEventListener('pointerup', () => { clearTimeout(holding); $('wrap').classList.remove('press'); });
$('pill').addEventListener('click', (e) => {
  if (held) { held = false; return; }
  if (e.target.closest('button, input')) return;
  const r = faceAt.getBoundingClientRect();
  if (mode === 'pop' && e.target.closest('#pop-reply')) return undefined;
  if (mode === 'pop' && pop && pop.tab) return openPop();
  if (mode === 'tray' && e.target.closest('#now.press')) return show(tab === 'power' ? (L.tabs.includes(last) ? last : L.tabs[0]) : 'power');
  // Notchie itself: to its own tab, and there it is poked.
  if (['tray', 'pop'].includes(mode) && faceAt.style.opacity !== '0' && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) return face.home || !L.tabs.includes('notchie') ? face.poke() : open('notchie');
  if (mode === 'rest' && widget()) { // its page, or what the person picked
    const to = W().wTap === 'auto' ? (holds() ? '' : says2 && says2.tab) : W().wTap;
    if (to === 'menu') return open();
    if (to === 'card') { inside = true; look(); return go('peek'); }
    if (to && (L.tabs.includes(to) || to === 'power')) return open(to);
  }
  by('click'); // (clicked as it was still closing: the pointer is on it again)
  return undefined;
});
// The right button puts away what is there: a notification, or only the song. Held, a bar fills fast and all of Notchie goes; with
// nothing to put away on the closed shape or the small card a click does that at once.
const RIGHT_MS = 420;
let righting = 0, rightAt = null;
const edgeOf = (e) => { const out = L.aside ? L.place : L.back; return out === 'left' ? e.clientX : out === 'right' ? innerWidth - e.clientX : body.classList.contains('bottom') ? innerHeight - e.clientY : e.clientY; };
function unright() { clearTimeout(righting); righting = 0; body.classList.remove('holding'); }
function putAway(e) {
  const on = (q) => e.target.closest && e.target.closest(q), one2 = on('.alert'), line2 = on('.brief[data-news]');
  if (one2) { one2.dismiss(); return; } // on its page: for good
  // Elsewhere it only counts as read: it stays on its page, and on the phone.
  if (mode === 'pop' && pop && pop.kind !== 'call') { if (pop.kind === 'notify') saw(pop.id); clearTimeout(popTimer); pop = null; body.classList.remove('hush'); if (waiting.length) popShow(); else { inside = false; go(home()); } return; }
  if (line2) { saw(line2.dataset.news); return; }
  const card = mode === 'peek', rest = mode === 'rest', p = card ? gp === 'home' && unread()[0] : rest && pend() && (!song() || on('#rest-news')) && newest();
  if (p) { saw(p.id); return; }
  if (music && (rest ? song() : card ? gp === 'music' : mode === 'tray' && tab === 'music')) { send('unplay'); return; }
  if (rest || card) tuck(edgeOf(e));
}
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 2 || !L || (e.target.closest && e.target.closest('input, textarea'))) return;
  unright(); rightAt = e;
  if (!L.tuck || ['away', 'bar', 'drop', 'carry'].includes(mode)) return;
  body.style.setProperty('--bar', `${RIGHT_MS}ms`);
  void $('bar').offsetWidth; // (the bar from its start)
  righting = setTimeout(() => { righting = 0; rightAt = null; body.classList.remove('holding'); tuck(edgeOf(e)); }, RIGHT_MS + 110);
  requestAnimationFrame(() => { if (righting) body.classList.add('holding'); });
});
document.addEventListener('pointerup', (e) => { if (e.button !== 2) return; const at2 = rightAt; rightAt = null; unright(); if (at2 && Math.hypot(e.clientX - at2.clientX, e.clientY - at2.clientY) < 12) putAway(at2); });
document.addEventListener('pointercancel', () => { rightAt = null; unright(); });
document.addEventListener('contextmenu', (e) => { e.preventDefault(); });

// Scrolled on it: louder or quieter; swiped to the side with two fingers: the next song, or the one before.
// Only on the shape that is seen, up to the edge of the screen: its window is larger while it moves and beside a notch, and there the
// pointer is on the app behind it. Of the pop-ups only the volume's own takes it: another one just came in the pointer's way.
const onShape = (e) => { const r = wrap.getBoundingClientRect(), { clientX: x, clientY: y } = e; return L.aside ? y >= r.top && y <= r.bottom && (L.place === 'left' ? x <= r.right : x >= r.left) : x >= r.left && x <= r.right && (body.classList.contains('bottom') ? y >= r.top : y <= r.bottom); };
// Which way a scroll goes is settled as it starts, and holds until the fingers rest: a swipe that drifts doesn't do both. → is it to the side?
let wayAt = -1e9, wayX = 0, wayY = 0, waySide = false, wayOf = null;
function sideways(e) {
  if (wayOf === e) return waySide; // several listen to the same one
  wayOf = e;
  if (e.timeStamp - wayAt > 180) wayX = wayY = 0;
  wayAt = e.timeStamp;
  // Settled by the first 12 px of it.
  if (Math.max(wayX, wayY) < 12) { wayX += Math.abs(e.deltaX); wayY += Math.abs(e.deltaY); waySide = wayX > wayY; }
  return waySide;
}
let loudAt = 0, louder = 0, loudWay = 0, swiped = 0, swipeAt = 0;
addEventListener('wheel', (e) => {
  if (!L || !L.wheel || !music || !sideways(e) || !['rest', 'peek'].includes(mode) || (mode === 'peek' && gp !== 'music') || !onShape(e)) return;
  if (e.timeStamp - swipeAt > 250) swiped = 0;
  swipeAt = e.timeStamp;
  if (swiped === null) return; // this swipe has done its part
  swiped += e.deltaX;
  if (Math.abs(swiped) > 90) { send('media', { a: swiped > 0 ? 'next' : 'prev' }); swiped = null; }
}, { passive: true });
// On the small card it goes from page to page, as the menu does. With only one there it is the volume.
let cardAt = 0, cardBy = 0, carded = 0;
addEventListener('wheel', (e) => {
  const side = sideways(e);
  if (!L || !onShape(e)) return;
  if (mode === 'peek' && gpages().length > 1 && !(side && gp === 'music')) {
    const pause = e.timeStamp - cardAt;
    cardAt = e.timeStamp;
    if (pause > 200) cardBy = 0; else if (e.timeStamp - carded < 260) return;
    cardBy += side ? e.deltaX : e.deltaY;
    if (Math.abs(cardBy) < 50) return;
    const by2 = Math.sign(cardBy); cardBy = 0; carded = e.timeStamp;
    turnCard(by2);
    return;
  }
  if (side) return;
  if (!L.wheel || !(['rest', 'peek'].includes(mode) || (mode === 'pop' && pop && pop.kind === 'volume'))) return;
  if (!sound || sound.level === null) { if (Date.now() - loudAt > 1000) { loudAt = Date.now(); send('sound'); } return; }
  // A notch of a wheel is 4 %. A touchpad's small steps add up to it, a whole percent at a time.
  if (e.timeStamp - loudWay > 250 || louder * e.deltaY > 0) louder = 0;
  loudWay = e.timeStamp;
  louder -= e.deltaMode ? Math.sign(e.deltaY) * 0.04 : Math.max(-0.04, Math.min(0.04, e.deltaY / 2500));
  const by3 = Math.trunc(louder * 100 + Math.sign(louder) * 1e-6) / 100;
  if (!by3) return;
  louder -= by3;
  setSound(Math.min(1, Math.max(0, sound.level + by3)));
  popNow({ kind: 'volume' });
}, { passive: true });
function setSound(level, muted) {
  const was = sound;
  sound = { ...sound, level, muted: muted === undefined ? false : muted };
  if (level >= 0.98 && was && was.level < 0.98) face.act('loud'); else if ((sound.muted || !level) && was && !was.muted && was.level) face.act('hush');
  send('sound', sound);
  drawSound();
}

// ---- the tray ----
const TABS = { home: 'Home', music: 'Music', shelf: 'File shelf', windows: 'Windows', devices: 'Devices', notifs: 'Notifications', today: 'Today', ask: 'Ask', clips: 'Clipboard', note: 'Note', rezume: 'ReZume', focus: 'Focus timer', power: 'Batteries', notchie: 'Notchie' };
let last = '';
function openPop() { const { tab: to, id } = pop; if (to === 'notifs') told = id || ''; open(to); if (to === 'notifs') saw(); }
function open(id) {
  if (tucked) untuck();
  if (!id && mode === 'peek') id = cardTab();
  if (!id && newest() && L.tabs.includes('notifs')) { told = newest().id; id = 'notifs'; }
  clear();
  pop = null; keepNotices(); clearTimeout(popTimer);
  body.classList.remove('hush');
  const to = [id, last, going.length ? 'shelf' : '', music ? 'music' : '', offer ? 'rezume' : '', count ? 'shelf' : '', L.tabs[0]].find((x) => x && L.tabs.includes(x));
  if (!to) return;
  show(to);
  go('tray');
  face.wake();
}
function show(id) {
  if (id === 'notifs') { waiting = waiting.filter((x) => x.kind !== 'notify'); unseen.clear(); newsLeft(); } // they are all in there
  if (tab === id) return;
  if (typing) { saveNote(); type(false); document.activeElement.blur(); }
  if (!['rezume', 'notchie', 'power'].includes(id)) last = id;
  tab = id;
  if (tabsNow().join() !== [...$('tabs').children].map((b) => b.dataset.tab).join()) drawTabs();
  if (ownPage(id)) { boardNow = {}; drawBoard(); }
  if (id === 'home') drawHome();
  for (const b of $('tabs').children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === (ownPage(id) ? 't-board' : `t-${id}`));
  body.dataset.tab = id;
  inView();
  send('tab', { id });
  if (id !== 'today' && L.topClock && L.ring === 'tasks' && !day) days();
  wardrobe(false);
  if (id === 'shelf' || id === 'devices') send('targets');
  if (id === 'devices') { if (want === 'one' && wantId) toPart('one', wantId); else toPart(PARTS[want] ? want : partsNow()[0] || 'list'); } want = '';
  if (id === 'today') { dayOn = dayKey(Date.now()); monthAt = 0; days(); }
  if (mode === 'tray') go('tray');
}
// ReZume only while there is something to go on with.
// The batteries come with their ring, and Notchie's own with a click on it.
const tabsNow = () => L.tabs.filter((id) => tab === id || (id === 'rezume' ? !!offer : !['power', 'notchie'].includes(id)));
// The strip of icons is short, and scrolls: the one that is open stands in its middle.
function inView(now) { const b = $('tabs').querySelector('[aria-selected="true"]'); if (b) $('tabs').scrollTo({ left: b.offsetLeft - ($('tabs').clientWidth - b.offsetWidth) / 2, behavior: !now && mode === 'tray' && motion()[0] ? 'smooth' : 'instant' }); }
function drawTabs() {
  $('tabs').replaceChildren(...tabsNow().map((id) => { const name = nameOf(id), b = el('button', id === 'rezume' && offer ? 'new' : '', icon(signOf(id)), el('span', '', name)); b.dataset.tab = id; b.title = name; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', name); b.setAttribute('aria-selected', String(id === tab)); b.onclick = () => keep(() => show(id)); return b; }));
  inView(true);
}
// Scrolled over the open tray: up and down is the page's own, and stops at its ends. Over the strip of icons it goes to the next tab
// or the one before; so does a swipe to the side, anywhere. What can still scroll that way does so first.
// Over a slider it is that slider, over the month the months: before the pages get to it.
let monthBy = 0, monthAt2 = 0;
document.addEventListener('wheel', (e) => {
  if (mode !== 'tray' || grab || sideways(e)) return;
  const row = e.target.closest('.wave, .loud, .mix, .line2, .bright, input[type="range"]'), i = row && (row.matches('input') ? row : row.querySelector('input[type="range"]'));
  if (i && !i.disabled) {
    e.preventDefault(); e.stopPropagation();
    const whole = i.max - i.min, by = i.id === 'm-seek' ? (music && music.duration ? 5 / music.duration : 0) * whole : whole * Math.min(0.05, Math.max(0.01, Math.abs(e.deltaY) / 2000)), was = Number(i.value);
    i.value = was - Math.sign(e.deltaY) * by;
    if (Number(i.value) === was) return;
    i.dispatchEvent(new Event('input', { bubbles: true }));
    clearTimeout(i.rolled); i.rolled = setTimeout(() => i.dispatchEvent(new Event('change', { bubbles: true })), 180);
    return;
  }
  if (!e.target.closest('#month')) return;
  e.preventDefault(); e.stopPropagation();
  if (e.timeStamp - monthAt2 > 250) monthBy = 0;
  monthAt2 = e.timeStamp; monthBy += e.deltaY;
  if (Math.abs(monthBy) < 50) return;
  monthAt += Math.sign(monthBy); monthBy = 0; drawToday(); days();
}, { capture: true, passive: false });
let turned = 0, turning = 0, turnAt = 0;
$('tray').addEventListener('wheel', (e) => {
  if (mode !== 'tray' || grab || e.target.closest('#one')) return; // a device's page is only read
  const side = sideways(e), by = side ? e.deltaX : e.deltaY;
  for (let x = e.target; x && x !== $('tray'); x = x.parentElement) {
    const across = x.scrollWidth > x.clientWidth + 1 && (['apps', 'desks', 'files'].includes(x.id) || x.parentElement.id === 'notes'), down = !side && x.scrollHeight > x.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(x).overflowY);
    if (across && (by > 0 ? x.scrollLeft + x.clientWidth < x.scrollWidth - 1 : x.scrollLeft > 0)) { if (!side) x.scrollLeft += by; turnAt = e.timeStamp; return; }
    if (down && (by > 0 ? x.scrollTop + x.clientHeight < x.scrollHeight - 1 : x.scrollTop > 0)) { turnAt = e.timeStamp; return; }
  }
  if (!side && !e.target.closest('#tabs, #parts')) return;
  const pause = e.timeStamp - turnAt;
  turnAt = e.timeStamp;
  if (pause > 200) turning = 0; else if (e.timeStamp - turned < 260) return; // one flick of a touchpad is one tab
  turning += by;
  if (Math.abs(turning) < 50) return;
  const parts = e.target.closest('#parts'), l = parts ? partsNow() : tabsNow(), to = l[l.indexOf(parts ? sect : tab) + Math.sign(turning)]; // over Devices, Sound and Bluetooth: those
  turning = 0; turned = e.timeStamp;
  if (to) keep(() => (parts ? toPart(to) : show(to)));
}, { passive: true });

// ---- the keyboard, only while something is typed here: a click elsewhere, or Escape, gives it back ----
let typing = false, fieldBy = 0;
function type(on) { if (typing === on) return; typing = on; send('keyboard', { on }); }
for (const id of ['note', 'find', 'add', 'ask', 'f-min']) {
  $(id).addEventListener('pointerdown', () => type(true));
  $(id).addEventListener('focus', () => type(true));
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Escape') { $(id).blur(); inside = false; go(home()); } e.stopPropagation(); });
}
addEventListener('blur', () => { if (!typing) return; if (mode === 'pop') { type(false); popNext(2500); return; } saveNote(); type(false); if (document.activeElement) document.activeElement.blur(); if (!document.documentElement.matches(':hover')) { inside = false; if (mode === 'tray') go(home()); } });
let noteLater = 0;
// The notes, each named by its first line. null until they are read: nothing is written over what isn't here yet.
let shared = false, notes = null, noteAt = 0, noteDrawn = '', binned = null;
const noteName = (x) => (x.title && !/^Note \d+$|^Untitled$/.test(x.title) ? x.title : x.text.trim().split('\n')[0]).slice(0, 40) || 'New note';
function saveNote() { if (!noteLater) return; clearTimeout(noteLater); noteLater = 0; send('note', { notes: notes.filter((x) => x.text.trim()) }); }
const newNote = (text = '') => ({ id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text });
function noteSoon() { clearTimeout(noteLater); noteLater = setTimeout(saveNote, 600); }
function pickNote(i, write) { if (i !== noteAt) saveNote(); noteAt = Math.max(0, Math.min(i, notes.length - 1)); drawNotes(); if (write || typing) { type(true); $('note').focus(); } }
function freshNote() { if (!notes) return; const i = notes.findIndex((x) => !x.text.trim()); if (i < 0) notes.push(newNote()); binned = null; pickNote(i < 0 ? notes.length - 1 : i, true); }
function drawNotes() {
  $('t-note').classList.toggle('empty', L.private);
  if (!notes) return;
  $('t-note').classList.toggle('bare', offs('note', 'names'));
  if (!notes.length) notes.push(newNote());
  noteAt = Math.min(noteAt, notes.length - 1);
  const box = $('note'), text = notes[noteAt].text;
  if (box.value !== text) { const same = noteDrawn === notes[noteAt].id, a = box.selectionStart, b = box.selectionEnd; box.value = text; if (same) box.setSelectionRange(Math.min(a, text.length), Math.min(b, text.length)); }
  noteDrawn = notes[noteAt].id;
  const one = (text, label, fn) => { const b = el('button', '', text); b.title = label; b.setAttribute('aria-label', label); b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
  const list = el('div', '', ...notes.map((x, i) => { const b = one(noteName(x), noteName(x), () => pickNote(i)); b.setAttribute('aria-pressed', String(i === noteAt)); return b; }));
  const bin = binned ? one('Undo', 'Bring the note back', () => { const x = binned; binned = null; if (notes.length === 1 && !notes[0].text.trim()) notes = []; notes.splice(x.i, 0, shared ? newNote(x.note.text) : x.note); noteSoon(); pickNote(x.i); saveNote(); })
    : one(icon('bin'), 'Delete this note', () => { const note = notes[noteAt]; if (note.text.trim()) binned = { i: noteAt, note }; notes.splice(noteAt, 1); if (!notes.length) notes.push(newNote()); noteSoon(); pickNote(noteAt); saveNote(); });
  bin.classList.add('bin'); bin.classList.toggle('back', !!binned);
  $('notes').replaceChildren(list, one('+', 'New note', freshNote), bin);
  const on = list.children[noteAt];
  list.scrollLeft = on.offsetLeft - list.offsetLeft - 40;
}
$('note').oninput = () => {
  if (!notes) return;
  notes[noteAt].text = $('note').value;
  if (binned) { binned = null; drawNotes(); } else { const b = $('notes').firstChild.children[noteAt]; b.textContent = b.title = noteName(notes[noteAt]); b.setAttribute('aria-label', b.title); }
  noteSoon();
};
$('find').oninput = () => drawClips();
$('find').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = $('clips').querySelector('.row'); if (b) b.click(); } });

// ---- music ----
// Whose, while there is music in more than one place: this computer's, a phone's or another computer's. The volume in the tab is that device's too, where it tells.
let places = [], placeOn = 'here', farLoud = null, farSent = 0;
const picks = () => places.length > 1;
function drawPlaces() {
  body.classList.toggle('picks', picks());
  $('places').replaceChildren(...(picks() ? places.map((p) => {
    const b = el('button', p.id === placeOn ? 'on' : '', p.name);
    b.title = p.name; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(p.id === placeOn));
    b.onclick = () => { if (placeOn === p.id) return; placeOn = p.id; farLoud = null; drawPlaces(); drawSound(); send('place', { id: p.id }); };
    return b;
  }) : []));
}
const farOff = () => picks() && placeOn !== 'here' && farLoud !== null;
function setFar(v) {
  farLoud = v; drawSound();
  clearTimeout(farSent); farSent = setTimeout(() => send('device', { id: placeOn, what: 'volume', level: v }), 80);
}
const at = () => (music && music.position !== null ? Math.min(music.duration || Infinity, music.position + (music.playing ? (performance.now() - music.heard) / 1000 : 0)) : null);
const media = (a, o) => (e) => { e.stopPropagation(); if (music && a === 'toggle') { music.position = at(); music.heard = performance.now(); music.playing = !music.playing; drawMusic(); } send('media', { a, ...o }); };
$('right').onclick = (e) => { if (L.right === 'dots' || !music || (tight() && L.right !== 'pause')) { // (short, the wave is half of it: only a pause button pauses)
   e.stopPropagation(); by('click'); } else media('toggle')(e); };
$('peek-play').onclick = media('toggle');
for (const id of ['peek-x', 'm-x']) { put($(id), 'x'); $(id).onclick = () => send('unplay'); }
for (const b of document.querySelectorAll('[data-media]')) { b.onclick = media(b.dataset.media); put(b, b.dataset.media === 'toggle' ? 'play' : b.dataset.media); }
let seeking = false;
$('m-seek').oninput = () => { seeking = true; drawTime(); };
$('m-seek').onchange = () => { seeking = false; if (!music || !music.duration) return; music.position = ($('m-seek').value / 1000) * music.duration; music.heard = performance.now(); send('media', { a: 'seek', pos: music.position }); drawTime(); sing(); };
$('m-volume').oninput = () => (farOff() ? setFar : setSound)($('m-volume').value / 100);
let farWas = 0.5;
$('m-mute').onclick = () => { if (farOff()) { if (farLoud) farWas = farLoud; setFar(farLoud ? 0 : farWas); } else if (sound) setSound(sound.level, !sound.muted); };
function drawSound() {
  const own = sound && sound.level !== null ? sound.level : 0, far = farOff(), v = far ? farLoud : own;
  if (document.activeElement !== $('m-volume') || !$('m-volume').matches(':active')) $('m-volume').value = v * 100;
  $('m-volume').style.setProperty('--at', `${v * 100}%`);
  const outs = (sound && sound.outputs) || [];
  $('m-out').hidden = outs.length < 2 || (picks() && placeOn !== 'here');
  if ($('m-out').hidden) $('t-music').classList.remove('outs');
  $('outs').replaceChildren(...outs.map((o) => { const b = el('button', o.on ? 'on' : '', o.name); b.onclick = () => { $('t-music').classList.remove('outs'); send('output', { id: o.id }); }; return b; }));
  put($('m-mute'), (far ? !v : sound && (sound.muted || !v)) ? 'mute' : 'loud');
  if (!pop || pop.kind === 'volume') $('pop-level').firstChild.style.transform = `scaleX(${sound && sound.muted ? 0 : own})`;
}
function drawTime() {
  const p = at(), long = music && music.duration;
  $('m-seek').parentNode.classList.toggle('no', !long || p === null);
  if (!long || p === null) return;
  if (!seeking) $('m-seek').value = (p / long) * 1000;
  $('m-at').textContent = clock(seeking ? ($('m-seek').value / 1000) * long : p);
  $('m-long').textContent = clock(long);
  drawWave();
}
function drawRight() {
  const now2 = mode === 'rest' ? song() : music, r = $('right'), kind = now2 ? L.right : 'none';
  const on = going[0] && L.style !== 'spot';
  $('circle').style.opacity = on ? 1 : 0;
  if (on) { $('circle').classList.toggle('in', !going[0].out); $('circle').querySelector('.on').style.strokeDashoffset = 1 - going[0].part; }
  r.hidden = !now2 || L.style === 'spot' || on || (mode === 'rest' && pend()) || !!(tight() && L.face !== 'none' && (kind === 'dots' || (shares() && faced()))); // there Notchie has that side
  r.classList.toggle('playing', !!(music && music.playing));
  if (kind === 'pause') put(r, music.playing ? 'pause' : 'play');
  else if (r.dataset.i !== kind) { r.dataset.i = kind; r.replaceChildren(...(kind === 'none' ? [] : [kind === 'bars' ? wavePictures() : el('span', kind, el('i'), el('i'), el('i'))])); }
  waving();
}
// The sound wave beside the cover: two still pictures that take turns while a song plays and it can be seen. Nothing is drawn or
// moved in between, and on battery it stands still.
const WAVES = [[5, 13, 7, 11], [11, 6, 14, 5]];
function wavePictures() {
  const s = el('span', 'bars');
  s.innerHTML = WAVES.map((w) => `<svg viewBox="0 0 17 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.500" stroke-linecap="round" d="${w.map((h, i) => `M${2 + i * 4.3} ${8 - (h - 2.5) / 2}v${h - 2.5}`).join('')}"/></svg>`).join('');
  return s;
}
let wavingBy = 0;
function waving() {
  const s = $('right').querySelector('.bars'), on = !!(s && music && music.playing && mode === 'rest' && !document.hidden && !$('right').hidden && motion()[0] && !saving() && !L.calm && L.waves);
  if (on === !!wavingBy) return;
  clearInterval(wavingBy); wavingBy = on ? setInterval(() => { const b = $('right').querySelector('.bars'); if (b) b.classList.toggle('two'); }, 1000) : 0;
}
function drawMusic() {
  const m = !music ? { title: '', artist: '' } : L.private ? { ...music, title: 'Music', artist: '', from: '', app: '' } : music;
  if (m.art && $('art').src !== m.art) $('art').src = m.art;
  body.classList.toggle('song', !!(m.art && !L.private));
  const by = [m.artist, m.from && `on ${m.from}`].filter(Boolean).join(', ') || m.app || '';
  for (const [id, text] of [['peek-title', m.title], ['m-title', m.title], ['peek-artist', by], ['m-artist', picks() ? m.artist || m.app || '' : by]]) if ($(id).textContent !== text) $(id).textContent = text;
  for (const b of [$('peek-play'), document.querySelector('[data-media="toggle"]')]) put(b, m.playing ? 'pause' : 'play');
  $('t-music').classList.toggle('empty', !music);
  { const b = $('m-devs'), on = L.devicesMedia; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.title = `Media from connected devices: ${on ? 'on' : 'off'}`; $('m-none').textContent = on ? 'Nothing is playing' : 'Nothing is playing on this computer'; }
  askWords();
  drawRight(); drawTime(); sing();
}
// The song's place: hills of its own for each song, in the colours of its cover, up to where it is. They sway, eight times a second, while it plays and they are seen; else, or on battery, they are drawn once a second with the time.
const HIGH = 26;
let songColour = '', colourOf = null;
function colours() { // the liveliest colour of the cover, light enough for the dark
  if (colourOf === $('art').src) return;
  colourOf = $('art').src;
  let best = null;
  try {
    const c = document.createElement('canvas'), n = c.width = c.height = 20, g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage($('art'), 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data, bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
    for (let i = 0; i < d.length; i += 4) {
      const [r, g2, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, g2, b), lo = Math.min(r, g2, b), by = hi - lo;
      if (by < 28 || hi < 50) continue;
      const hue = ((hi === r ? ((g2 - b) / by + 6) % 6 : hi === g2 ? (b - r) / by + 2 : (r - g2) / by + 4) * 60 + 15) % 360, weight = (by / 255) ** 1.5 * (hi / 255), x = bins[Math.floor(hue / 30)];
      x[0] += weight; x[1] += r * weight; x[2] += g2 * weight; x[3] += b * weight;
    }
    const top = bins.sort((a, b) => b[0] - a[0])[0];
    if (top[0] > 0.6) best = top.slice(1).map((x) => x / top[0]);
  } catch (_) { /* no cover: the accent */ }
  if (best) { const up = Math.max(1, 225 / Math.max(...best)); best = best.map((x) => Math.round(Math.min(255, x * up))); }
  songColour = best ? `rgb(${best.join()})` : '';
  if (songColour) body.style.setProperty('--song', songColour); else body.style.removeProperty('--song');
}
$('art').addEventListener('load', () => { colours(); drawWave(); });
let waveOf = '', hills = [], beat = 0, paint = {};
function drawWave() {
  const c = document.querySelector('.wave canvas'), w = $('m-seek').clientWidth;
  if (!(mode === 'tray' && tab === 'music' && music && music.duration && !document.hidden) || !w) { HillBeat.drop('wave'); if (waveOf) { waveOf = ''; c.width = c.height = 1; } return; } // gives its memory back
  const k = devicePixelRatio * L.k, name = music.title + music.artist, key = [name, w, k, L.theme, L.accent, L.tabColors].join('/');
  if (waveOf !== key) {
    waveOf = key;
    let n = 7;
    for (const x of name) n = (n * 31 + x.charCodeAt(0)) >>> 0;
    const next = () => { n = (n * 1103515245 + 12345) >>> 0; return (n >>> 16) / 65536; };
    hills = [0, 1, 2].map(() => Array.from({ length: 3 }, (_, i) => ({ long: [74, 41, 23][i] * (0.8 + next() * 0.5), at: next() * 6.3, high: [0.42, 0.34, 0.24][i] })));
    c.width = Math.round(w * k); c.height = Math.round(HIGH * k); c.style.width = `${w}px`;
    const css = getComputedStyle($('tray')); paint = { own: css.getPropertyValue('--accent').trim(), key: css.getPropertyValue('--key') };
  }
  const { own, key: grey } = paint, colour = (music.art && songColour) || own, base = HIGH - 7, x1 = 7 + (w - 14) * (seeking ? $('m-seek').value / 1000 : Math.min(1, (at() || 0) / music.duration)), g = c.getContext('2d');
  let first = true; // (Beat calls it at once)
  if (music.playing && motion()[0] && !saving() && L.waves) { if (!HillBeat.of.has('wave')) HillBeat.add('wave', () => { if (first) { first = false; return; } if (!seeking) { beat += 0.125; drawWave(); } }); } else HillBeat.drop('wave');
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, HIGH); g.lineCap = 'round'; g.lineWidth = 3;
  const line = (a, b, how) => { g.strokeStyle = how; g.beginPath(); g.moveTo(a, base); g.lineTo(b, base); g.stroke(); };
  line(2, w - 2, grey);
  hills.forEach((waves, l) => { // pale behind, its own colour in front; low at both ends
    g.beginPath(); g.moveTo(2, base);
    for (let x = 2; x <= x1; x += 3) {
      const ends = Math.min(1, (x - 2) / 26) * Math.min(1, (x1 - x) / 34), up = waves.reduce((s2, q, i) => s2 + q.high * (0.5 + 0.5 * Math.sin(x / q.long * 6.283 / 1.6 + q.at + beat * (i + 1) * 0.45)), 0);
      g.lineTo(x, base - up * ends * ends * (3 - 2 * ends) * (base - 1) * [1, 0.8, 0.55][l]);
    }
    g.lineTo(x1, base); g.closePath();
    g.fillStyle = `color-mix(in srgb, ${colour} ${[50, 74, 100][l]}%, white)`; g.globalAlpha = [0.7, 0.8, 0.95][l]; g.fill(); g.globalAlpha = 1;
  });
  line(2, x1, colour);
  g.beginPath(); g.arc(x1, base, 5, 0, 7); g.fillStyle = colour; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
}

// Live lyrics: the line that is sung, and the next one. A timer for the next line only, and only while it is looked at.
let words = null, asked = '', sung = 0; // words: {song, lines}
const songOf = () => (music ? `${music.title}/${music.artist}` : '');
const sings = () => !!(L.lyrics && words && words.song === songOf() && words.lines && words.lines.length && music.position !== null);
const beside = () => !!(sings() && !L.aside && !offs('music', 'lyrics') && (L.beside || L.high));
const under = () => sings() && !beside() && !offs('music', 'lyrics');
const lookedAt = () => (mode === 'tray' && tab === 'music') || (mode === 'peek' && gp === 'music') || (mode === 'rest' && !!L.restLyrics && !!(music && music.playing));
function askWords() { if (L.lyrics && music && lookedAt() && asked !== songOf()) { asked = songOf(); send('lyrics'); } }
$('m-lyrics').onclick = () => { asked = songOf(); send('lyrics', { on: !L.lyrics }); };
put($('m-lyrics'), 'words');
put($('m-out'), 'out');
$('m-out').onclick = () => $('t-music').classList.toggle('outs');
// All its lines, the one that is sung in the middle and large. Made once for a song; only moved after that.
let linesOf = null, lineOn = -2;
function drawLines(i) {
  const box = $('lines').firstElementChild;
  if (linesOf !== words) {
    linesOf = words; lineOn = -2;
    box.replaceChildren(...words.lines.map((x) => { const p = el('p', '', x.text || '♪'); p.onclick = () => { music.position = x.at; music.heard = performance.now(); send('media', { a: 'seek', pos: x.at }); drawTime(); sing(); }; return p; }));
  }
  if (lineOn === i) return;
  const was = box.children[lineOn], now2 = box.children[Math.max(0, i)], first = lineOn === -2;
  lineOn = i;
  if (was) was.classList.remove('on');
  if (i >= 0) now2.classList.add('on');
  box.classList.toggle('at-once', first || !motion()[0]);
  box.style.transform = `translateY(${-(now2.offsetTop + now2.offsetHeight / 2)}px)`;
}
// The line on the closed shape; one that is too long for it goes past while it is sung.
let lineIs = '', linePast = null;
function drawLine(text, secs) {
  if (lineIs === text) return;
  lineIs = text;
  const b = $('rest-line').firstElementChild;
  if (linePast) { linePast.cancel(); linePast = null; }
  b.textContent = text || '♪';
  const over = b.offsetWidth - lineRoom(); // (its own width while it is still growing isn't it)
  $('rest-line').classList.toggle('over', over > 0);
  if (!motion()[0] || saving()) return;
  b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  if (over > 0) linePast = b.animate([{ transform: 'none' }, { transform: 'none', offset: 0.15 }, { transform: `translateX(${-over}px)`, offset: 0.9 }, { transform: `translateX(${-over}px)` }], { duration: Math.max(900, Math.min(12, secs) * 1000), fill: 'forwards' });
}
function sing() {
  clearTimeout(sung);
  const on = !!(L.lyrics && music && sings());
  $('t-music').classList.toggle('sings', on && under()); $('t-music').classList.toggle('beside', beside());
  $('m-lyrics').classList.toggle('on', L.lyrics);
  if (mode === 'rest' && body.classList.contains('lined') !== lined()) { go('rest'); return; } // (go sings again)
  if (!on || !lookedAt() || document.hidden) return;
  const now = at() + 0.15, all = words.lines, i = all.findLastIndex((x) => x.at <= now), next = all[i + 1];
  const line = i < 0 ? '' : all[i].text, [b, s] = $('sung').children;
  if (mode === 'rest') { if (lined()) drawLine(line, (next ? next.at : now + 4) - now); } else if (beside() && mode === 'tray') drawLines(i); else {
    if (b.textContent !== line) { b.textContent = line || '♪'; if (motion()[0]) b.animate([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .9, .3, 1)' }); }
    s.textContent = next ? next.text : '';
    if (mode === 'peek' && line) $('peek-artist').textContent = line;
  }
  if (music.playing && next) sung = setTimeout(sing, Math.max(60, (next.at - now) * 1000));
}

// ---- the parts of a page as the person has them: their order, and what is off (lib/layout.js) ----
const HIGHS = { time: 32, lyrics: 44, keys: 44, loud: 24 };
function musicParts() { return partOf('music').order.filter((k) => !offs('music', k) && (k !== 'lyrics' || under())); }
function tall() { return 70 + 46 + (picks() ? 34 : 0) + (musicParts().reduce((n, k) => n + HIGHS[k], 0) || 0) - (musicParts().includes('loud') ? 2 : 0); }
function arrange() {
  let y = 72;
  const t = $('t-music');
  for (const k of partOf('music').order) { t.style.setProperty(`--y-${k}`, `${y}px`); if (musicParts().includes(k)) y += HIGHS[k]; }
  for (const k of ['time', 'keys', 'loud']) t.classList.toggle(`no-${k}`, offs('music', k));
  const w = $('t-windows'), day2 = $('t-today');
  w.classList.toggle('swap', partOf('windows').order[0] === 'desks'); w.classList.toggle('no-desks', offs('windows', 'desks'));
  day2.classList.toggle('swap', partOf('today').order[0] === 'month'); day2.classList.toggle('no-month', offs('today', 'month'));
  $('t-clips').classList.toggle('bare', offs('clips', 'find')); $('t-shelf').classList.toggle('no-foot', offs('shelf', 'foot'));
  $('a-translate').hidden = offs('ask', 'translate'); $('a-search').hidden = offs('ask', 'search');
  if (tab === 'devices' && PARTS[sect] && [...$('parts').children].map((b) => b.textContent).join() !== partsNow().map((k) => PARTS[k]).join()) toPart(sect);
}

// A title too long for it goes past, twice, and stays.
let sliding = null;
function slideEnd() { if (sliding) { sliding.cancel(); sliding = null; } }
function slide() {
  slideEnd();
  if (!music) return;
  const t = $('peek-title'), over = t.scrollWidth - (270 - 28) + 24;
  if (over <= 24 || !motion()[0]) return;
  sliding = t.animate([{ transform: 'none' }, { transform: 'none', offset: 0.18 }, { transform: `translateX(${-over}px)`, offset: 0.82 }, { transform: `translateX(${-over}px)` }], { duration: 2200 + over * 26, iterations: 2, direction: 'alternate', easing: 'linear' });
}

// ---- the time: beside Notchie while nothing else is there, and in Today. Looked at once a minute, only while it is seen ----
const rounded = () => L.clock === 'round' && !widget() && L.style !== 'spot' && !L.notch && L.face !== 'none' && !song() && !focus && !going.length;
// The line that is sung beside the cover, from one end to the other. A real notch has no room in it: there it is in a strip right under it.
const lined = () => !!(L.restLyrics && L.lyrics && !L.private && !widget() && !L.aside && L.style !== 'spot' && (!L.notch || L.notchLine) && music && music.playing && !going.length && sings());
const STRIP = 21; // how high that strip is
const lineRoom = () => (L.notch ? size('rest')[0] - 30 : L.lineWide - 48);
const clocked = () => !!(timed() && !widget() && L.style !== 'spot' && !song() && !focus && !going.length);
const dated = () => !L.aside && clocked() && L.clock === 'date' && !real();
const HOURS = { 24: { hourCycle: 'h23' }, 12: { hour12: true } };
const hm = (t) => new Date(t).toLocaleTimeString([], { hour: L.hours === '12' ? 'numeric' : '2-digit', minute: '2-digit', ...HOURS[L.hours] });
// The time in e, its AM or PM small beside it.
const timeIn = (e, t) => { const s = hm(t); if (e.textContent !== s) { const p = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', ...HOURS[L.hours] }).formatToParts(t).find((x) => x.type === 'dayPeriod'), at = p ? s.indexOf(p.value) : -1; if (at < 0) e.replaceChildren(s); else { const a = s.slice(0, at), z = s.slice(at + p.value.length), l = a.trimEnd(), r = z.trimStart(); e.replaceChildren(l, el('small', 'ap', a.slice(l.length) + p.value + z.slice(0, z.length - r.length)), r); } } return e; };
const short = (t) => (L.aside ? t.replace(/[^\d:.]+/g, '') : t); // upright there is no room for AM and PM
const dateOf = (t, year) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const nextMinute = () => 60050 - (Date.now() % 60000);

// ---- nothing plays: the small card is the time, the date and what comes next. Asked for as the pointer comes ----
let glance = null;
function look() { send('glance'); }
// The small card has pages, as the menu has: what isn't read beside the time, the song, the timer, what goes on and the shelf. Only
// those with something in them are there. gp: the one that shows.
const GP = ['home', 'music', 'focus', 'live', 'shelf'];
let gp = 'home', came = [];
const row = (id, x) => ({ id, ...x });
const newsRow = (p) => row('notif', { news: p.id, part: 'notif', app: p, title: p.title, text: `${p.text || p.app || ''}`.replace(/\s+/g, ' '), go: () => openNews(p) });
const offerRow = () => row('rezume', { part: 'rezume', icon: 'rezume', title: L.private ? 'Go on here' : offer.title, text: offer.app ? `Go on here, from ${offer.app}` : 'Go on here', go: () => open('rezume') });
const deviceRow = (d) => row(`d-${d.id}`, { part: 'devices', icon: d.phone ? 'phone' : 'computer', title: d.name, text: [d.battery !== null && `${d.battery}%`, d.charging ? 'charging' : 'connected'].filter(Boolean).join(', ').replace(/^c/, 'C'), go: () => { want = 'one'; wantId = d.id; open('devices'); } });
function nextRow() { const n = glance && glance[0], more = glance ? glance.length - 1 : 0; return n && row('next', { part: 'clock', icon: 'today', title: L.private ? (n.task ? 'A task' : 'An event') : n.title, text: [nextIn(n), more > 0 && `${more} more today`].filter(Boolean).join(', '), go: () => open('today') }); }
const goingRow = (g) => row(`g-${g.id}`, { part: 'going', icon: g.out ? 'share' : 'keep', title: `${L.private ? (g.out ? 'Sending' : 'Receiving') : g.files > 1 ? files(g.files) : g.name}, ${Math.round(g.part * 100)}%`, text: [g.to && `${g.out ? 'To' : 'From'} ${g.to}`, g.left && (g.left < 60 ? `${g.left} s left` : `${Math.round(g.left / 60)} min left`)].filter(Boolean).join(', ') || (g.out ? 'Sending' : 'Receiving'), go: () => open('shelf') });
const unread = () => (L.cardNews && !L.private ? [...unseen.values()].reverse() : []);
const homeRows2 = () => { const l = unread().slice(0, 2).map(newsRow), n = nextRow(); return l.length ? l : n ? [n] : []; };
const liveRows = () => (L.cardLive ? [...going.map(goingRow), ...(offer ? [offerRow()] : []), ...devs.filter((d) => d.connected && came.includes(d.id)).map(deviceRow)].slice(0, 3) : []);
const gpages = () => GP.filter((k) => ({ home: !music || unread().length, music, focus: focus && L.cardLive, live: liveRows().length, shelf: L.cardShelf && count && L.tabs.includes('shelf') })[k]);
// What it opens at, the most pressing first.
function firstPage() { const l = gpages(); return focus && focus.running && l.includes('focus') ? 'focus' : l.includes('live') && going.some((g) => g.left > 0 && g.left <= 30) ? 'live' : unread().length ? 'home' : music ? 'music' : 'home'; }
const briefRow = (x) => { const b = el('button', 'brief', x.app ? appSign(x.app.app, x.app.icon2, x.app.pkg) : el('span', 'brief-sign', icon(x.icon)), el('span', 'text', el('b', '', x.title), el('span', 'sub', x.text))); b.title = x.title; if (!x.app) b.children[0].style.setProperty('--hue', { going: 44, rezume: 250, clock: 12, devices: 152 }[x.part]); b.dataset.id = x.id; if (x.news) b.dataset.news = x.news; b.onclick = (e) => { e.stopPropagation(); inside = true; keep(x.go); }; return b; };
// The same lines keep their place, so one that counts isn't taken from under a click.
function fill(box, l) {
  const key = JSON.stringify(l.map((x) => [x.id, x.news, x.icon]));
  if (box.dataset.k !== key) { box.dataset.k = key; box.replaceChildren(...l.map(briefRow)); return; }
  l.forEach((x, i) => { const b = box.children[i], [t, u] = b.querySelector('.text').children; if (t.textContent !== x.title) t.textContent = b.title = x.title; if (u.textContent !== x.text) u.textContent = x.text; });
}
// Everything read and nothing on: a greeting for a moment where Notchie comes after it.
let greeting = 0;
const greet = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 22 ? 'Good evening' : 'Sweet dreams'; };
function hush2() { clearTimeout(greeting); greeting = 0; body.classList.remove('hello'); }
function sayHello() {
  hush2();
  if (!L.hello || gp !== 'home' || homeRows2().length) return;
  $('g-hello').textContent = greet();
  body.classList.add('hello');
  greeting = setTimeout(() => { hush2(); if (mode !== 'peek') return; go('peek'); face.feel(greet() === 'Sweet dreams' ? 'sleepy' : 'happy', 1600); }, 1700);
}
const wide3 = (t, font) => { ruler.font = `${font} "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif`; return ruler.measureText(t).width; };
function cardSize() {
  const n = real(), least = n ? n.width + 36 : 0, d = gpages().length > 1 ? 11 : 0, l = homeRows2();
  const [w, h] = gp === 'music' ? [270, 118] : gp === 'focus' ? [286, 88] : gp === 'live' ? [316, 16 + liveRows().length * 42] : gp === 'shelf' ? [Math.max(206, 12 + Math.min(4, count) * 66 + (L.face === 'none' ? 6 : 46)), 90]
    : l.length && l[0].news ? [372, l.length > 1 ? 104 : 72] : l.length ? [270, 122] : greeting ? [Math.max(206, 16 + Math.max(wide3(hm(Date.now()), '600 27px'), wide3(dateOf(Date.now()), '400 12px')) + 20 + wide3(greet(), '600 16px') + 24), 72] : [L.face === 'none' ? 142 : 206, 72];
  return [Math.max(w, least), h + d + (n ? n.height : 0), 26];
}
const cardKey = () => JSON.stringify([gp, gpages(), cardSize()]);
function drawGlance() {
  const now = Date.now(), l = gpages();
  if (!l.includes(gp)) { gp = firstPage(); hush2(); }
  const rows2 = homeRows2(); if (greeting && rows2.length) hush2();
  timeIn($('g-time'), now); $('g-date').textContent = dateOf(now);
  $('peek').classList.toggle('news', !!(rows2.length && rows2[0].news)); $('peek').classList.toggle('dots', l.length > 1);
  for (const k of GP) $(`gp-${k}`).classList.toggle('on', k === gp);
  if ($('g-dots').children.length !== l.length) $('g-dots').replaceChildren(...l.map(() => el('i')));
  l.forEach((k, i) => $('g-dots').children[i].classList.toggle('on', k === gp));
  fill($('g-rows'), rows2);
  if (gp === 'live') fill($('g-live'), liveRows());
  if (gp === 'focus') {
    const left = leftNow(), w = focus.kind === 'watch';
    $('g-what').textContent = w ? 'Stopwatch' : focus.kind === 'focus' ? 'Focus timer' : 'Break'; $('g-left').textContent = clock(left / 1000);
    $('g-ends').textContent = !focus.running ? 'Paused' : w ? `Since ${hm(now - left)}` : `Ends at ${hm(now + left)}`;
    $('gp-focus').querySelector('.on').style.strokeDashoffset = 1 - focusPart(left);
  }
  if (gp === 'shelf') drawCardFiles();
}
function drawCardFiles() {
  const box = $('g-files'), key = JSON.stringify([items.map((f) => f.id), count]);
  if (box.dataset.k === key) return;
  box.dataset.k = key;
  const shown = items.slice(0, items.length > 4 ? 3 : 4), one = (pic, name) => { const d = el('div', 'gfile', pic, el('span', '', name)); d.title = name; d.onclick = (e) => { e.stopPropagation(); inside = true; open('shelf'); }; return d; };
  box.replaceChildren(...shown.map((f) => { const pic = el('div', 'pic', f.folder ? icon('folder') : f.ext || icon('file')), d = one(pic, f.name); if (f.picture) thumb(f, pic); d.draggable = true; d.ondragstart = (e) => { e.preventDefault(); dragOut = true; send('drag', { ids: [f.id] }); }; return d; }), ...(items.length > 4 ? [one(el('div', 'pic', `+${items.length - 3}`), 'More')] : []));
}
// Something in it changed: drawn again, and another size only when it needs one.
function reglance() { if (mode !== 'peek') return; drawGlance(); if (cardKey() !== go.card) go('peek'); else tick(); }
// The next page or the one before: one slides out, the other in, and the shape goes along.
function turnCard(by2) {
  const l = gpages(), to = l[l.indexOf(gp) + by2];
  if (!to) return;
  const was = $(`gp-${gp}`), now2 = $(`gp-${to}`);
  hush2(); gp = to; go('peek');
  for (const x of [was, now2]) for (const a of x.getAnimations()) a.cancel();
  if (!motion()[0]) return;
  was.classList.add('out');
  const how = { duration: 260, easing: 'cubic-bezier(.3, .8, .3, 1)' }, done = () => was.classList.remove('out');
  const a = was.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-by2 * 70}px)` }], how); a.onfinish = done; a.oncancel = done;
  now2.animate([{ opacity: 0, transform: `translateX(${by2 * 90}px)` }, { opacity: 1, transform: 'none' }], how);
}
// What a click on it opens.
const cardTab = () => ({ music: 'music', focus: 'focus', shelf: 'shelf', live: going.length ? 'shelf' : offer ? 'rezume' : 'devices' })[gp] || (!unread().length && L.tabs.includes('home') ? 'home' : '');
// The Home page: the same and more, each a part that can move or go.
function drawHome() {
  if (tab !== 'home' || inUse($('home'))) return;
  const p2 = newest(), l = [p2 && newsRow(p2), offer && offerRow()].filter(Boolean), bit = (e, w, name) => { e.classList.add('bit', `h-${name}`); e.style.gridColumn = `span ${w}`; return e; }, line3 = (x) => bit(briefRow(x), 4, x.part), top2 = $('home').scrollTop;
  const last2 = alerts && !L.private && alerts.list && alerts.list[0], notif = l.find((x) => x.part === 'notif') || (last2 && { part: 'notif', app: { app: last2.appName, icon2: alertIcon(last2), pkg: last2.app }, title: last2.title || last2.appName, text: `${last2.text || last2.appName}`.replace(/\s+/g, ' '), go: () => { told = last2.id; show('notifs'); } }), rez = l.find((x) => x.part === 'rezume');
  const has = {
    clock: () => { const e = bit(BOARD.event(), 2, 'event'); e.onclick = () => keep(() => show('today')); return [bit(BOARD.clock(), 2, 'clock'), e]; },
    rezume: () => (rez ? [line3(rez)] : []), notif: () => (notif ? [line3(notif)] : []), media: () => (music ? [bit(BOARD.media(), 4, 'media')] : []), focus: () => (focus ? [bit(BOARD.focus(), 4, 'focus')] : []),
    devices: () => (devs.some((d) => d.connected) ? [bit(BOARD.devices(), 4, 'devices')] : []),
  };
  $('home').replaceChildren(...partOf('home').order.filter((k) => !offs('home', k)).flatMap((k) => has[k]()));
  $('home').scrollTop = top2;
  const n = homeRows();
  if (drawHome.rows !== n && mode === 'tray') { drawHome.rows = n; go('tray'); } drawHome.rows = n;
}
const homeRows = () => { let n = 0, at2 = 4; for (const e of $('home').children) { const w = Number(e.style.gridColumn.replace(/\D/g, '')) || 4; if (at2 + w > 4) { n++; at2 = 0; } at2 += w; } return n; };

// ---- what counts seconds, and only while they are seen ----
let ticker = 0, asked3 = 0;
function tick() {
  clearTimeout(ticker);
  ticker = 0;
  if (document.hidden || !L) return;
  drawFocus();
  if (widget() && mode === 'rest') { drawWidget(); if (!holds()) ticker = setTimeout(() => { if (!focus && (['auto', 'next', 'turns'].includes(W().wShow) || (W().wShow === 'lines' && /event/.test(W().wLine1 + W().wLine2))) && Date.now() - asked3 > 290000) { asked3 = Date.now(); send('glance'); } turnAt2++; tick(); }, W().wShow === 'turns' && !focus && !going.length ? W().wTurn * 1000 : says2 && says2.timed ? nextMinute() : 300000); return; }
  if (mode === 'tray') drawNow();
  if (mode === 'tray' && tab === 'music' && music && music.playing && music.duration) { drawTime(); ticker = setTimeout(tick, 1000); return; }
  if (mode === 'peek') { drawGlance(); if (gp === 'focus' && focus.running) ticker = setTimeout(tick, 1000); else if (gp !== 'music') ticker = setTimeout(tick, nextMinute()); return; }
  drawHome();
  if ((mode === 'rest' && (clocked() || (bare() && timed())))) { ticker = setTimeout(tick, nextMinute()); return; }
  if (mode === 'tray' && !(tab === 'focus' && focus && focus.running)) { ticker = setTimeout(tick, nextMinute()); return; }
  if (!focus || !focus.running) return;
  const left = leftNow();
  if (mode === 'tray' && tab === 'focus') ticker = setTimeout(tick, 1000);
  else if (mode === 'rest' && (left > 0 || focus.kind === 'watch')) ticker = setTimeout(tick, (focus.kind === 'watch' ? 60000 - (left % 60000) : left % 60000) + 50); // its minutes
}
const leftNow = () => (focus ? Math.max(0, focus.running ? focus.left - (performance.now() - focus.heard) * (focus.kind === 'watch' ? -1 : 1) : focus.left) : 0); // (the stopwatch: how long so far)
const focusPart = (left) => (focus.kind === 'watch' ? (left % 60000) / 60000 : left / focus.whole);
const minutesOf = (left) => (focus.kind === 'watch' ? Math.floor(left / 60000) : Math.ceil(left / 60000));
function drawFocus() {
  const left = leftNow();
  $('left-note').hidden = !(L.style !== 'spot' && bare() && !timed());
  $('left-time').textContent = L.style === 'spot' ? '' : song() ? (bare() && timed() ? short(hm(Date.now())) : '') : going[0] ? `${Math.round(going[0].part * 100)}%` : focus ? `${minutesOf(left)}m` : clocked() ? [dated() && dateOf(Date.now()), short(hm(Date.now()))].filter(Boolean).join('  ') : '';
  if (tab !== 'focus') return;
  const watch = focus ? focus.kind === 'watch' : counts;
  $('t-focus').classList.toggle('idle', !focus); $('t-focus').classList.toggle('watch', watch);
  $('f-time').textContent = clock(focus ? left / 1000 : watch ? 0 : L.minutes.focus * 60);
  $('ring-on').style.strokeDashoffset = focus ? 1 - focusPart(left) : 1;
  $('f-what').textContent = watch ? 'Stopwatch' : !focus || focus.kind === 'focus' ? 'Focusing' : 'Break';
  $('f-sub').textContent = !focus ? (watch ? 'Counts up until you stop it' : `${L.minutes.focus} minutes, then a ${L.minutes.rest} minute break`) : !focus.running ? 'Paused' : watch ? `Since ${hm(Date.now() - left)}` : 'Notchie tells you when it’s over';
  const key = `${focus ? `on${focus.running}` : 'off'}${watch}`;
  if ($('f-foot').dataset.k === key) return;
  $('f-foot').dataset.k = key;
  const act = (a) => () => send('focus', { a });
  $('f-kind').replaceChildren(...[['Timer', false], ['Stopwatch', true]].map(([name, v]) => { const b = el('button', v === watch ? 'on' : '', name); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(v === watch)); b.onclick = () => { counts = v; drawFocus(); }; return b; }));
  $('f-foot').replaceChildren(...(focus ? [btn(focus.running ? 'Pause' : 'Go on', 'go', act(focus.running ? 'pause' : 'go')), !watch && btn('+5', '', act('more')), btn(watch ? 'Reset' : 'Stop', '', act('stop'))].filter(Boolean) : watch ? [btn('Start', 'go', act('watch'))] : [15, 25, 50].concat([15, 25, 50].includes(L.minutes.focus) ? [] : [L.minutes.focus]).map((n) => btn(`${n} min`, n === L.minutes.focus ? 'go' : '', () => send('focus', { a: 'start', minutes: n })))));
}
let counts = false; // the stopwatch is picked
// A time of one's own → minutes: 40, 1h 20m, 90s, 1:30 (hours and minutes); NaN when it is none.
function minutesIn(text) {
  const t = text.trim().toLowerCase().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^\d{1,2}:\d{2}$/.test(t)) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
  const m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h[a-z]*)?\s*(?:(\d+(?:\.\d+)?)\s*m[a-z]*)?\s*(?:(\d+)\s*s[a-z]*)?$/);
  return m && t ? Number(m[1] || 0) * 60 + Number(m[2] || 0) + Number(m[3] || 0) / 60 : NaN;
}
function ownTime() {
  const minutes = minutesIn($('f-min').value), ok = minutes >= 1 / 60 && minutes <= 1440;
  $('f-min').classList.toggle('bad', !ok);
  if (!ok) { type(true); $('f-min').focus(); return; }
  $('f-min').blur(); type(false); send('focus', { a: 'start', minutes });
}
$('f-min').oninput = () => $('f-min').classList.remove('bad');
$('f-min').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) ownTime(); });
$('f-go').onclick = (e) => { e.stopPropagation(); ownTime(); };

// ---- the shelf ----
const picked = new Set(), thumbs = new Map();
let dragOut = false; // files of its own on their way out: not to be dropped on itself
async function thumb(f, pic) {
  if (!thumbs.has(f.id)) {
    thumbs.set(f.id, '');
    try {
      const img = new Image();
      img.src = await TwinDesk.call('picture', { id: f.id });
      await img.decode();
      const c = document.createElement('canvas'), k = 80 / Math.min(img.width, img.height);
      c.width = c.height = 80;
      c.getContext('2d').drawImage(img, (80 - img.width * k) / 2, (80 - img.height * k) / 2, img.width * k, img.height * k);
      thumbs.set(f.id, c.toDataURL('image/webp', 0.8));
      if (thumbs.size > 80) thumbs.delete(thumbs.keys().next().value);
    } catch (_) { /* its letters stay */ }
  }
  if (thumbs.get(f.id)) { pic.style.backgroundImage = `url(${thumbs.get(f.id)})`; pic.replaceChildren(); }
}
function drawShelf() {
  $('t-shelf').classList.toggle('empty', !items.length && !going.length);
  for (const id of picked) if (!items.some((f) => f.id === id)) picked.delete(id);
  $('files').replaceChildren(...items.map((f) => {
    const pic = el('div', 'pic', f.folder ? icon('folder') : f.ext || icon('file'));
    if (f.picture) thumb(f, pic);
    const x = el('button', '', icon('x'));
    x.setAttribute('aria-label', `Take ${f.name} off the shelf`);
    x.onclick = (e) => { e.stopPropagation(); send('remove', { id: f.id }); };
    const d = el('div', `file${picked.has(f.id) ? ' on' : ''}`, pic, el('span', '', f.name), x);
    d.title = f.name;
    d.draggable = true;
    d.onclick = () => { if (!picked.delete(f.id)) picked.add(f.id); drawShelf(); };
    d.ondblclick = () => send('open', { id: f.id });
    d.ondragstart = (e) => { e.preventDefault(); dragOut = true; send('drag', { ids: picked.has(f.id) ? [...picked] : [f.id] }); };
    return d;
  }));
  drawFoot();
}
function drawFoot() {
  const ids = picked.size ? [...picked] : items.map((f) => f.id);
  const deviceIcon = (d) => (d.phone ? 'phone' : 'computer');
  $('shelf-foot').replaceChildren(el('span', 'sub', targets.length || share ? `Send ${picked.size || 'all'} to` : files(items.length)), ...targets.slice(0, share ? 2 : 3).map((d) => btn(d.name, 'go', () => send('send', { ids, to: d.id }), deviceIcon(d))), share && btn(share, '', () => send('send', { ids, to: 'share' }), share === 'AirDrop' ? 'airdrop' : 'share'), btn('Clear', 'end', () => send('clear')));
}

// Files on their way, both ways.
const goingRows = new Map();
function drawGoing() {
  const list = going.slice(0, 2);
  for (const [id, x] of goingRows) if (!list.some((g) => g.id === id)) { x.remove(); goingRows.delete(id); }
  for (const g of list) {
    let row = goingRows.get(g.id);
    if (!row) { const x = g.stop && el('button', '', icon('x')); if (x) { x.title = 'Cancel'; x.setAttribute('aria-label', `Cancel ${g.name}`); x.onclick = () => send('transfer', { op: 'cancel', id: g.id }); } row = el('div', 'go-row', icon(g.out ? 'share' : 'keep'), el('span'), el('b'), el('i'), x); goingRows.set(g.id, row); $('going').append(row); }
    row.children[1].textContent = `${g.name}${g.to ? ` ${g.out ? 'to' : 'from'} ${g.to}` : ''}`;
    row.children[2].textContent = `${Math.round(g.part * 100)}%${g.left ? `, ${g.left < 60 ? `${g.left} s` : `${Math.round(g.left / 60)} min`} left` : ''}`;
    row.children[3].style.transform = `scaleX(${g.part})`;
  }
  $('t-shelf').style.setProperty('--under', `${38 + list.length * 35}px`);
  $('t-shelf').classList.toggle('empty', !items.length && !list.length);
  if (pop && pop.kind === 'going') { const g = going.find((x) => x.id === pop.id); if (g) { $('pop-level').firstChild.style.transform = `scaleX(${g.part})`; $('pop-title').textContent = goingTitle(g); } }
}
const goingTitle = (g) => `${g.out ? 'Sending' : 'Getting'} ${g.files > 1 ? files(g.files) : g.name}, ${Math.round(g.part * 100)}%`;

// ---- files over it ----
let targets = [], share = '', overAt = 0;
function drawTargets() {
  const one = (id, name, i) => { const t = el('div', 'target', icon(i), el('span', '', name)); t.dataset.to = id; return t; };
  $('targets').replaceChildren(one('', 'Keep here', 'keep'), ...targets.slice(0, share ? 3 : 4).map((d) => one(d.id, d.name, d.phone ? 'phone' : 'computer')), ...(share ? [one('share', share, share === 'AirDrop' ? 'airdrop' : 'share')] : []));
}
const theirs = (e) => !dragOut && e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const over = (t) => { for (const x of $('targets').children) x.classList.toggle('over', x === t); };
document.addEventListener('dragenter', (e) => { if (!theirs(e)) return; e.preventDefault(); inside = true; clear(); if (mode !== 'drop') { pop = null; keepNotices(); send('targets'); drawTargets(); go('drop'); face.act('hungry'); } });
document.addEventListener('dragover', (e) => { if (!theirs(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; clearTimeout(overAt); over(e.target.closest('.target')); });
const dragEnd = () => { if (mode !== 'drop') return; inside = false; go(home()); popShow(); };
document.addEventListener('dragleave', (e) => { if (mode === 'drop' && !e.relatedTarget) { clearTimeout(overAt); overAt = setTimeout(() => { face.act('gone'); dragEnd(); }, 260); } });
document.addEventListener('drop', (e) => {
  e.preventDefault();
  if (!theirs(e)) return;
  clearTimeout(overAt);
  const t = e.target.closest('.target');
  send('to', { id: t ? t.dataset.to : '' });
  TwinDesk.drop([...e.dataTransfer.files]);
  face.act('eat');
  dragEnd();
});

// ---- devices: the list, this computer's sound, its Bluetooth, and one device with all that can be done with it ----
const PARTS = { list: 'Devices', sound: 'Sound', bluetooth: 'Bluetooth' };
const QUICK = { wifi: 'Wi-Fi', bluetooth: 'Bluetooth', data: 'Mobile data', hotspot: 'Hotspot', torch: 'Torch', dnd: 'Do Not Disturb', rotate: 'Auto-rotate', saver: 'Battery saver' };
let sect = 'list', want = '', wantId = '', joining = '', oneId = '', one = null, mixer = null, blue = null;
const partsNow = () => partOf('devices').order.filter((k) => !offs('devices', k));
function toPart(p, id = '') {
  if (PARTS[p] && !partsNow().includes(p)) p = partsNow()[0] || 'list';
  sect = p; oneId = id; one = null;
  $('t-devices').dataset.part = p;
  $('parts').replaceChildren(...partsNow().map((k) => [k, PARTS[k]]).map(([k, label]) => { const b = el('button', k === p ? 'on' : '', label); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(k === p)); b.onclick = () => { if (sect !== k) keep(() => toPart(k)); }; return b; }));
  if (p === 'one') $('one-body').replaceChildren(); else send('detail', { id: '' });
  if (p === 'one') send('detail', { id }); else if (p !== 'list') send('part', { id: p });
  drawDevices(); drawSoundPart(); drawBlue();
  if (mode === 'tray' && tab === 'devices') go('tray');
}
const range = (v, label, fn) => { const i = el('input'); i.type = 'range'; i.max = 100; i.value = Math.round(v * 100); i.style.setProperty('--at', `${i.value}%`); i.setAttribute('aria-label', label); i.oninput = () => { i.style.setProperty('--at', `${i.value}%`); clearTimeout(i.t); i.t = setTimeout(() => fn(i.value / 100), 80); }; return i; };
const inUse = (box) => !!box.querySelector('input:active');

const rows = new Map(); // kept, so a slider that is held isn't taken away
function drawDevices() {
  $('t-devices').classList.toggle('empty', sect === 'list' && !devs.length);
  const box = $('devices');
  for (const [id, r] of rows) if (!devs.some((d) => d.id === id)) { r.remove(); rows.delete(id); }
  for (const d of devs) {
    const key = JSON.stringify({ ...d, level: 0 });
    let r = rows.get(d.id);
    if (!r || r.dataset.k !== key) {
      const act = (what, i, label) => { const b = el('button', '', icon(i)); b.title = label; b.setAttribute('aria-label', `${label}: ${d.name}`); b.onclick = (e) => { e.stopPropagation(); send('device', { id: d.id, what }); }; return b; };
      const pic = el('div', 'pic', icon(d.phone ? 'phone' : 'computer'));
      if (d.media && d.media.art && !L.private) { pic.style.backgroundImage = `url(${d.media.art})`; pic.replaceChildren(); }
      const sub = !d.connected ? 'Nearby' : d.media ? (L.private ? 'Media' : [d.media.title, d.media.artist].filter(Boolean).join(', ')) : 'Connected';
      const kids = [pic, el('div', 'text', el('span', 'name', el('b', '', d.name), d.battery !== null && cellOf(d.battery / 100, d.charging)), el('span', 'sub', sub))];
      if (!d.connected) kids.push(btn('Connect', 'go', () => send('device', { id: d.id, what: 'connect' })));
      else {
        if (d.media) kids.push(act('toggle', d.media.playing ? 'pause' : 'play', 'Play or pause'), act('next', 'next', 'Next'));
        const into = el('button', 'into', icon('on')); into.title = 'Controls'; into.setAttribute('aria-label', `Controls: ${d.name}`); into.onclick = (e) => { e.stopPropagation(); keep(() => toPart('one', d.id)); };
        kids.push(act('screen', 'screen', 'Mirror its screen'), into);
      }
      const fresh = el('div', `dev${d.connected ? ' opens' : ''}`, ...kids);
      if (d.connected) fresh.onclick = () => keep(() => toPart('one', d.id));
      fresh.dataset.k = key;
      if (r) r.replaceWith(fresh); else box.append(fresh);
      rows.set(d.id, r = fresh);
    }
  }
}

// One device.
const use = (a, v) => send('use', { id: oneId, a, v });
const tile = (i, label, on, fn, off) => { const b = el('button', `tile${on ? ' on' : ''}`, icon(i), el('span', '', label)); b.title = label; if (typeof on === 'boolean') b.setAttribute('aria-pressed', String(on)); b.disabled = !!off; b.onclick = () => { if (typeof on === 'boolean') b.classList.toggle('on'); fn(); }; return b; };
let oneKey = '';
function drawOne() {
  const d = one, box = $('one-body');
  if (!d || sect !== 'one') return;
  $('one-name').replaceChildren(el('b', '', d.name), ...(d.battery !== null ? [cellOf(d.battery / 100, d.charging)] : []));
  const key = JSON.stringify({ ...d, media: d.media && [d.media.title, d.media.playing], private: L.private });
  if (inUse(box) || (key === oneKey && box.firstChild)) return;
  oneKey = key;
  const at = box.scrollTop, group = (title, cls, ...kids) => (kids.filter(Boolean).length ? el('div', 'group', title && el('span', 'sub', title), el('div', cls, ...kids)) : null);
  const ringers = ['normal', 'vibrate', 'silent'], next = ringers[(ringers.indexOf(d.ringer) + 1) % 3];
  box.replaceChildren(...[
    group('', 'tiles',
      tile('screen', 'Mirror screen', null, () => send('device', { id: d.id, what: 'screen' })),
      tile('pointer', 'Control', null, () => use('control')),
      tile('clip', 'Send clipboard', null, () => send('device', { id: d.id, what: 'clip' })),
      d.does.includes('ring') && tile('ring', d.ringing ? 'Stop ringing' : 'Ring', d.ringing, () => use('ring', !d.ringing)),
      d.does.includes('lock') && tile('lock', 'Lock', null, () => use('lock')),
      d.does.includes('sleep') && tile('sleep', 'Sleep', null, () => use('sleep')),
      tile('unlink', 'Disconnect', null, () => use('disconnect'))),
    d.media && group('Media', 'line2', el('span', 'what', L.private ? 'Media' : [d.media.title, d.media.artist].filter(Boolean).join(', ')), ...[['toggle', d.media.playing ? 'pause' : 'play', 'Play or pause'], ['next', 'next', 'Next']].map(([a, i, label]) => { const b = el('button', '', icon(i)); b.title = label; b.setAttribute('aria-label', label); b.onclick = () => send('device', { id: d.id, what: a }); return b; })),
    d.level !== null && group('Volume', 'line2', icon('loud'), range(d.level, `Volume: ${d.name}`, (level) => send('device', { id: d.id, what: 'volume', level }))),
    group('Device', 'tiles', ...d.quick.map((q) => tile(q.id, QUICK[q.id], q.on, () => use('quick', { id: q.id, on: !q.on }))), d.ringer && tile({ normal: 'bell', vibrate: 'vibrate', silent: 'mute' }[d.ringer] || 'bell', { normal: 'Ringer on', vibrate: 'Vibrate', silent: 'Silent' }[d.ringer] || 'Ringer', null, () => use('ringer', next))),
    d.share !== null && group('This screen on it', 'tiles', tile('screen', 'Mirror', d.share === 'mirror', () => use('share', d.share === 'mirror' ? 'off' : 'mirror')), tile('extend', 'Extend', d.share === 'extend', () => use('share', d.share === 'extend' ? 'off' : 'extend'))),
    group('TwinDesk', 'switches', ...d.sharing.map((x) => { const b = el('button', `sw${x.on ? ' on' : ''}`, el('span', '', x.label), el('i')); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(x.on)); b.disabled = x.fixed; if (x.fixed) b.title = 'Turn this on in TwinDesk'; b.onclick = () => { b.classList.toggle('on'); use('sharing', { path: x.path, on: !x.on }); }; return b; })),
  ].filter(Boolean));
  box.scrollTop = at;
}
if (/Mac/.test(navigator.platform) && navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => send('sounds')); // headphones came or went
$('one-back').append(icon('back'));
$('m-devs').append(icon('devices')); $('m-devs').onclick = () => send('devicesMedia', { on: !L.devicesMedia });
$('one-back').onclick = () => keep(() => toPart('list'));

// This computer's sound: its volume, where it goes, and each app's.
function drawSoundPart() {
  const box = $('sound');
  if (sect !== 'sound' || inUse(box)) return;
  const line = (i, name, level, muted, set, mute) => { const b = el('button', muted ? 'off' : '', icon(muted ? 'mute' : i)); b.title = muted ? 'Unmute' : 'Mute'; b.setAttribute('aria-label', `${b.title}: ${name}`); b.onclick = mute; return el('div', 'mix', b, el('span', '', name), range(level, `Volume: ${name}`, set)); };
  box.replaceChildren(...[
    sound && sound.level !== null && line('loud', 'System volume', sound.level, sound.muted, (v) => setSound(v), () => setSound(sound.level, !sound.muted)),
    sound && sound.outputs.length > 0 && el('span', 'sub', 'Output device'),
    ...(sound ? sound.outputs : []).map((o) => { const b = el('button', `out${o.on ? ' on' : ''}`, icon(o.on ? 'check' : 'loud'), el('span', '', o.name)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(o.on)); b.onclick = () => { if (!o.on) send('output', { id: o.id }); }; return b; }),
    mixer && mixer.can && el('span', 'sub', mixer.apps.length ? 'Apps' : 'No app is playing sound'),
    ...(mixer && mixer.can ? mixer.apps : []).map((a) => line('loud', a.name, a.level, a.muted, (level) => { a.level = level; send('mix', { name: a.name, level }); }, () => { a.muted = !a.muted; send('mix', { name: a.name, muted: a.muted }); drawSoundPart(); })),
  ].filter(Boolean));
}

function drawBlue() {
  if (sect !== 'bluetooth') return;
  $('blues').replaceChildren(...(!blue ? [] : !blue.can ? [el('p', 'sub mid', 'Bluetooth isn’t available on this computer')] : [
    (() => { const b = el('button', `sw${blue.on ? ' on' : ''}`, el('span', '', 'Bluetooth'), el('i')); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(blue.on)); b.onclick = () => { b.classList.toggle('on'); send('radio', { on: !blue.on }); }; return b; })(),
    ...(blue.on ? blue.devices : []).map((d) => { const b = btn(d.connected ? 'Disconnect' : 'Connect', d.connected ? '' : 'go', () => { send('bluetooth', { id: d.id, name: d.name, on: !d.connected }); }); if (joining === d.id) { b.textContent = d.connected ? 'Disconnecting…' : 'Connecting…'; b.classList.remove('go'); } b.disabled = !!joining; return el('div', 'dev blue', el('div', 'pic', icon(d.audio ? 'loud' : 'bluetooth')), el('div', 'text', el('b', '', d.name), el('span', 'sub', d.connected ? 'Connected' : 'Paired')), d.audio && b); }),
  ]));
}

// ---- windows: a click brings one to the front; grabbed, the tray is a small picture of the screens, and it snaps where it's let go ----
let board = null, chosen = 0, grab = null; // grab: {id, icon, x, y, on}
const pictureOf = (a) => { if (!a.icon) return el('span', 'letter', a.name.slice(0, 1).toUpperCase()); const i = el('img'); i.src = a.icon; i.alt = ''; return i; };
const ofWindow = (id) => { for (const a of (board && board.apps) || []) { const w = a.windows.find((x) => x.id === id); if (w) return [a, w]; } return [null, null]; };
function drawWindows() {
  if (grab) return;
  const apps = (board && board.apps) || [];
  $('t-windows').classList.toggle('empty', !apps.length);
  if (!ofWindow(chosen)[1]) chosen = 0;
  const one = (a, w, cls, ...kids) => {
    const b = el('button', `${cls}${w.minimized ? ' away' : ''}${w.id === chosen ? ' on' : ''}`, ...kids);
    b.title = L.private ? a.name : w.title || a.name;
    b.setAttribute('aria-label', `${a.name}: ${b.title}`);
    b.onpointerdown = (e) => { if (e.button) return; b.setPointerCapture(e.pointerId); grab = { id: w.id, app: a, x: e.clientX, y: e.clientY, on: false }; };
    b.onpointermove = (e) => { if (grab) dragWindow(e); };
    b.onpointerup = (e) => { const g = grab; if (!g) return; if (g.on) { dropWindow(e); return; } grab = null; send('window', { a: 'front', id: w.id }); go(home()); };
    b.onpointercancel = () => { grab = null; body.classList.remove('snapping'); };
    b.onmouseenter = () => { if (chosen !== w.id) { chosen = w.id; for (const x of $('apps').querySelectorAll('.on')) x.classList.remove('on'); b.classList.add('on'); drawWindowFoot(); } };
    return b;
  };
  $('apps').replaceChildren(...apps.map((a) => el('div', `app${a.windows.length > 1 ? ' many' : ''}`, one(a, a.windows[0], 'icon', pictureOf(a)), ...(a.windows.length > 1 ? a.windows.slice(0, 5).map((w) => one(a, w, 'win', el('span', '', L.private ? a.name : w.title || a.name))) : []))));
  drawWindowFoot();
  drawDesks();
}
// The desktops folded away, and back.
function foldKey() {
  const l = board ? ownDesks(board) : [];
  if (!l.length) return [];
  const b = btn(`${l.findIndex((d) => d.current) + 1}/${l.length}`, 'fold', () => send('desks', { on: !L.desks }), 'windows');
  b.title = L.desks ? 'Hide the desktops' : 'Show the desktops'; b.setAttribute('aria-label', b.title);
  return [b];
}
function drawWindowFoot() {
  const [a, w] = ofWindow(chosen), act = (label, i, m) => { const b = btn('', '', () => send('window', { id: w.id, ...m }), i); b.title = label; b.setAttribute('aria-label', label); return b; };
  $('w-foot').replaceChildren(el('span', 'sub', w ? (L.private ? a.name : [a.name, w.title].filter((x, i, l) => x && l.indexOf(x) === i).join(', ')) : 'Click one to go there, or drag it to place it'), ...(w ? [board.displays.length > 1 && !w.minimized && act('To the next screen', 'screen', { a: 'snap', next: true }), !w.minimized && act('Minimize', 'min', { a: 'minimize' }), act('Close', 'x', { a: 'close' })].filter(Boolean) : []), ...foldKey());
}
// Where a drop puts it, as in the Deck: a corner a quarter, a side a half, the middle all of it; low in the middle, a third.
function zone(x, y) {
  const e = 0.27, l = x < e, r2 = x > 1 - e, t = y < e, b = y > 1 - e;
  if (b && !l && !r2) return [Math.min(2, Math.floor(((x - e) / (1 - 2 * e)) * 3)) / 3, 0, 1 / 3, 1];
  return [r2 ? 0.5 : 0, b ? 0.5 : 0, l || r2 ? 0.5 : 1, (l || r2) && (t || b) ? 0.5 : t ? 0.5 : 1];
}
// Small pictures of the screens in that box, all but the window that is held. Their width together.
function screenCards(box, W, H, id) {
  const ds = board.displays.slice(0, 3), k = Math.min(H / Math.max(...ds.map((d) => d.height)), W / ds.reduce((n, d) => n + d.width, 0));
  box.replaceChildren(...ds.map((d) => {
    const s = el('div', 'screen', ...board.apps.flatMap((a) => a.windows.filter((w) => w.display === d.id && w.width && w.id !== id).map((w) => { const u = el('u', '', a.icon && w.width * d.width * k > 26 && pictureOf(a)); Object.assign(u.style, { left: `${w.x * 100}%`, top: `${w.y * 100}%`, width: `${w.width * 100}%`, height: `${w.height * 100}%` }); return u; })), el('s'));
    s.dataset.id = d.id; s.style.width = `${d.width * k}px`; s.style.height = `${d.height * k}px`;
    return s;
  }));
  return ds.reduce((n, d) => n + d.width * k + 10, -10);
}
// The screen under the pointer lit, with the part of it the window would take: {display, part}, or null.
function overScreen(box, px, py) {
  let to = null;
  for (const s of box.children) {
    const r = s.getBoundingClientRect(), x = (px - r.left) / r.width, y = (py - r.top) / r.height, over = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    s.classList.toggle('over', over);
    if (!over) continue;
    const p = zone(x, y), m = s.lastChild.style, key = p.join();
    to = { display: s.dataset.id, part: p };
    if (s.dataset.part !== key) { s.dataset.part = key; m.left = `calc(${p[0] * 100}% + 2px)`; m.top = `calc(${p[1] * 100}% + 2px)`; m.width = `calc(${p[2] * 100}% - 4px)`; m.height = `calc(${p[3] * 100}% - 4px)`; }
  }
  return to;
}
function dragWindow(e) {
  if (!grab.on) {
    if (Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 6) return;
    grab.on = true;
    const n = Math.min(3, board.displays.length), W = 464 - 28 - 10 * (n - 1), H = size('tray')[1] - (board.can && board.can.move && ownDesks(board).length > 1 ? 98 : 48) - (real() ? real().height : 0);
    screenCards($('screens'), W, H, grab.id);
    $('snap-desks').replaceChildren(...(board.can && board.can.move && ownDesks(board).length > 1 ? deskCards(board, 'div') : []));
    $('ghost').replaceChildren(pictureOf(grab.app));
    body.classList.add('snapping');
  }
  $('ghost').style.transform = `translate(${e.clientX / L.k}px, ${e.clientY / L.k}px)`;
  const to = overScreen($('screens'), e.clientX, e.clientY);
  const desk = overDesk($('snap-desks'), e.clientX, e.clientY);
  grab.to = desk ? { desk } : to;
}
function dropWindow(e) {
  dragWindow(e);
  const { id, to } = grab;
  grab = null;
  body.classList.remove('snapping');
  if (to) { send('window', { a: to.desk ? 'desk' : 'snap', id, ...to }); face.act('eat'); }
  const r = wrap.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { inside = true; leave(); }
}

// ---- the virtual desktops ----
let carried = []; // the desktops while a window from outside is held over Notchie
const mainOf = (b) => b.displays.find((d) => d.primary) || b.displays[0];
const aspect = () => { const d = board && mainOf(board); return d && d.height ? Math.min(2.2, Math.max(1, d.width / d.height)) : 1.6; };
const ownDesks = (b) => { const d = mainOf(b); return (b.desktops || []).filter((x) => !x.display || (d && x.display === d.id)); }; // a Mac's displays each have their own
function deskCards(b, tag, onClick) {
  const d = mainOf(b);
  return ownDesks(b).map((x, i) => {
    const wins = (x.current ? b.apps.flatMap((a) => a.windows.map((w) => ({ ...w, icon: a.icon, app: a.name }))) : x.windows).filter((w) => w.width && d && w.display === d.id && !(grab && w.id === grab.id)).slice(0, 10).reverse();
    const e = el(tag, `desk${x.current ? ' now' : ''}`, ...wins.map((w) => { const u = el('u', '', pictureOf({ icon: w.icon, name: w.app || ' ' })), at = (v) => Math.min(0.95, Math.max(0, v)); Object.assign(u.style, { left: `${at(w.x) * 100}%`, top: `${at(w.y) * 100}%`, width: `${Math.min(1 - at(w.x), w.width) * 100}%`, height: `${Math.min(1 - at(w.y), w.height) * 100}%` }); return u; }), el('em', '', `${i + 1}`));
    e.dataset.id = x.id; e.title = (!L.private && x.name) || `Desktop ${i + 1}`; e.setAttribute('aria-label', e.title);
    e.style.width = `calc(var(--dh, 43px) * ${aspect()})`;
    if (onClick) e.onclick = () => onClick(x);
    return e;
  });
}
function drawDesks() {
  const has = L.desks && !offs('windows', 'desks') && board && board.can && ownDesks(board).length > 0;
  $('t-windows').classList.toggle('desks', !!has);
  if (!has) { $('desks').replaceChildren(); return; }
  const left = $('desks').scrollLeft, add = board.can.add && el('button', 'desk add', '+');
  if (add) { add.title = 'New desktop'; add.setAttribute('aria-label', add.title); add.onclick = () => send('window', { a: 'desk', desk: 'new' }); }
  $('desks').replaceChildren(...deskCards(board, 'button', (x) => { if (!x.current) send('window', { a: 'desk', desk: x.id }); inside = false; go(home()); }), ...(add ? [add] : []));
  if (left) $('desks').scrollLeft = left; else { const now = $('desks').querySelector('.now'); if (now) now.scrollIntoView({ inline: 'center', block: 'nearest' }); }
}
// The card under the pointer lit; its desktop's id, unless it's the one shown.
function overDesk(box, x, y) {
  let to = '';
  for (const c of box.querySelectorAll('.desk')) { const r = c.getBoundingClientRect(), on = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && !c.classList.contains('now'); c.classList.toggle('over', on); if (on) to = c.dataset.id; }
  return to;
}
// A window of any app, held by its title bar and brought here: a part of a screen or, where windows can go there, a desktop.
const CARRY = 84; // how high the screens are
let carriedWide = 0;
function carry(m) {
  if (!L) return;
  // Said from the corner of the whole window; on a Mac it is only as big as what shows.
  const P = L.place || 'top', x = P.endsWith('left') ? m.x : P.endsWith('right') ? innerWidth - (m.w - m.x) : m.x + (innerWidth - m.w) / 2, y = P.startsWith('bottom') ? innerHeight - (m.h - m.y) : m.y;
  if (m.at === 'start') {
    if (tucking || mode === 'drop' || !m.board.displays.length) return;
    board = m.board;
    const own = ownDesks(board);
    carried = own.length > 1 && board.can && board.can.move ? own : [];
    clear();
    if (pop) { clearTimeout(popTimer); pop = null; }
    carriedWide = screenCards($('carry-screens'), 436, CARRY, m.id);
    $('carry-desks').replaceChildren(...(carried.length ? deskCards(board, 'div') : []));
    seenAgain();
    go('carry');
  }
  if (mode !== 'carry') return;
  const off = m.at === 'off', desk = off ? '' : overDesk($('carry-desks'), x, y), to = off ? null : overScreen($('carry-screens'), x, y);
  if (m.at === 'end' && (desk || to)) send('window', desk ? { a: 'desk', id: m.id, desk } : { a: 'snap', id: m.id, ...to });
  if (m.at === 'end' || off) { carried = []; inside = false; go(home()); popShow(); }
}

// ---- today ----
let day = null;
// The month it shows, the day picked in it, and what is on then: the calendar's events and the to-do list.
let dayOn = '', monthAt = 0, editing = '', newDay = '';
const pad2 = (n) => String(n).padStart(2, '0'), dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const dayAt = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const firstDay = () => { if (L.week !== 'auto') return { mon: 1, sun: 0, sat: 6 }[L.week]; try { const l = new Intl.Locale(navigator.language), w = l.getWeekInfo ? l.getWeekInfo() : l.weekInfo; return w.firstDay % 7; } catch (_) { return 1; } };
// The days in the grid, whole weeks: those of the month before and after too.
function gridDays() {
  const n = new Date(), first = new Date(n.getFullYear(), n.getMonth() + monthAt, 1), back = (first.getDay() - firstDay() + 7) % 7, many = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return { first, days: Array.from({ length: Math.ceil((back + many) / 7) * 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i + 1 - back)) };
}
function days() { const { days: l } = gridDays(), end = l[l.length - 1]; send('days', { from: +l[0], to: +new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1) }); }
const tasksOn = (key) => { const today = dayKey(Date.now()); return ((day && day.tasks) || []).filter((x) => x.day === key || (key === today && !x.done && x.day < today)); };
const eventsOn = (key) => { const a = dayAt(key), b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1); return ((day && day.events) || []).filter((e) => e.start < +b && (e.end > +a || e.start >= +a)); };
// ---- batteries: this computer's and those of the connected devices ----
let cells = [];
const cellOf = (level, charging) => { const c = el('span', `cell${!charging && level <= 0.2 ? ' low' : ''}`, el('i'), charging && icon('bolt'), `${Math.round(level * 100)}%`); c.style.setProperty('--at', `${Math.round(level * 100)}%`); c.title = `Battery ${Math.round(level * 100)}%${charging ? ', charging' : ''}`; return c; };
function drawCells() {
  if (tab !== 'power') return;
  const l = [...(hasBattery && battery && !offs('power', 'computer') ? [{ name: 'This computer', level: battery.level, charging: plugged }] : []), ...(offs('power', 'devices') ? [] : cells)];
  $('t-power').classList.toggle('empty', !l.length);
  $('cells').replaceChildren(...l.map((c) => el('div', 'dev', el('div', 'pic', icon(c.phone ? 'phone' : 'computer')), el('div', 'text', el('b', '', c.name), c.charging && el('span', 'sub', 'Charging')), cellOf(c.level, c.charging))));
}
function drawNow() {
  drawCells();
  const now = new Date(), today = dayKey(now), l = tasksOn(today), done = l.filter((x) => x.done).length;
  if (tab === 'today' && newDay && newDay !== today) { if (dayOn === newDay) dayOn = today; newDay = today; days(); }
  if (tab === 'today') newDay = today;
  const d = dateOf(now, false);
  if ($('date').textContent !== d) $('date').textContent = d;
  timeIn($('time'), now);
  const cell = L.ring === 'battery', full = battery ? battery.level : 0;
  const own = hasBattery && battery ? { level: full, charging: plugged } : null, any = own || cells[0]; // a computer without a battery: the phone's
  $('gone').style.display = L.ring === 'off' || (cell && !any) ? 'none' : '';
  $('now').classList.toggle('press', cell && !!any);
  $('gone').classList.toggle('charging', cell && !!any && any.charging); $('gone').classList.toggle('low', cell && !!any && !any.charging && any.level <= 0.2);
  $('gone').classList.toggle('far', cell && !own && !!any); // a dot under it: another device's
  $('now').title = cell && any ? `${own ? 'Battery' : any.name} ${Math.round(any.level * 100)}%${any.charging ? ', charging' : ''}` : '';
  $('gone').querySelector('.on').style.strokeDashoffset = 1 - (cell ? (any ? any.level : 0) : L.ring === 'tasks' ? (l.length ? done / l.length : 0) : (now.getHours() * 60 + now.getMinutes()) / 1440);
  $('tally').textContent = l.length ? `${done}/${l.length}` : '';
}
function drawToday() {
  if (tab !== 'today' || !dayOn) return;
  drawNow();
  const now = Date.now(), today = dayKey(now), here = dayOn === today, asked = (x) => { const b = el('button', '', icon(x)); return b; };
  const events = eventsOn(dayOn).filter((e) => !here || e.day || e.end > now || e.start > now).map((e) => {
    const on = e.start <= now && !e.day && e.end > now, mins = Math.round((e.start - now) / 60000);
    const sub = [e.day ? 'All day' : on ? `Now, until ${hm(e.end)}` : here && mins < 60 ? `In ${mins} min` : `Until ${hm(e.end)}`, L.private ? '' : e.place && !/^https?:/.test(e.place) ? e.place : ''].filter(Boolean).join(', ');
    return { at: e.day ? '' : hm24(e.start), row: el('div', `row${on ? ' now' : ''}`, el('time', '', e.day ? '' : hm(e.start)), el('div', 'text', el('b', '', L.private ? 'Busy' : e.title), el('span', 'sub', sub)), here && e.join && btn('Join', 'go', () => send('join', { url: e.join }))) };
  });
  const todo = tasksOn(dayOn).map((x) => {
    const tick2 = asked('check'), off = asked('x'), t = x.time && dayAt(x.day);
    tick2.className = 'tick'; tick2.setAttribute('role', 'checkbox'); tick2.setAttribute('aria-checked', String(x.done)); tick2.setAttribute('aria-label', L.private ? 'A task' : x.text);
    tick2.onclick = () => { if (!x.done) face.act('happy'); send('task', { a: 'done', id: x.id, on: !x.done }); };
    off.className = 'off'; off.title = 'Remove'; off.setAttribute('aria-label', 'Remove'); off.onclick = () => { if (editing === x.id) stopEdit(); send('task', { a: 'remove', id: x.id }); };
    const name = el('button', 'text', el('b', '', L.private ? 'A task' : x.text), (t || x.day < dayOn) && el('span', 'sub', [t && hm(+t + (Number(x.time.slice(0, 2)) * 60 + Number(x.time.slice(3))) * 60000), x.day < dayOn && `From ${dateOf(dayAt(x.day))}`].filter(Boolean).join(', ')));
    name.title = 'Change it'; name.onclick = () => { if (L.private) return; editing = x.id; $('add').value = [x.time, x.text].filter(Boolean).join(' '); drawToday(); type(true); $('add').focus(); };
    return { at: x.done ? '99' : x.time || '98', row: el('div', `row task${x.done ? ' done' : ''}${editing === x.id ? ' now' : ''}`, tick2, name, off) };
  });
  const rows = [...events, ...todo].sort((a, b) => a.at.localeCompare(b.at)).map((x) => x.row);
  const none = day && !rows.length && el('p', 'sub', day.why || (here ? 'Nothing planned today' : `Nothing on ${dateOf(dayAt(dayOn))}`), !day.linked && here && btn('Add your calendar', '', () => send('settings')));
  $('events').replaceChildren(...(none ? [none] : rows));
  $('add').placeholder = here ? 'Add a task, 14:00 if you like' : `Add a task for ${dateOf(dayAt(dayOn))}`;
  $('add').hidden = L.private;
  const { first, days: l } = gridDays();
  $('which').textContent = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
  $('grid').replaceChildren(...l.slice(0, 7).map((d) => el('i', '', d.toLocaleDateString([], { weekday: 'narrow' }))), ...l.map((d) => {
    const k = dayKey(d), n = tasksOn(k).filter((x) => !x.done).length, e = eventsOn(k).length;
    const b = el('button', [d.getMonth() !== first.getMonth() && 'other', k === today && 'today', k === dayOn && 'on', (n || e) && 'busy', n && 'todo'].filter(Boolean).join(' '), String(d.getDate()));
    b.setAttribute('aria-label', d.toLocaleDateString([], { day: 'numeric', month: 'long' })); b.setAttribute('aria-pressed', String(k === dayOn));
    b.onclick = () => { dayOn = k; stopEdit(); drawToday(); };
    return b;
  }));
}
const hm24 = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
function stopEdit() { if (editing) $('add').value = ''; editing = ''; }
for (const [id, by, i] of [['before', -1, 'back'], ['after', 1, 'on']]) { $(id).append(icon(i)); $(id).onclick = () => { monthAt += by; drawToday(); days(); }; }
$('which').onclick = () => { monthAt = 0; dayOn = dayKey(Date.now()); drawToday(); days(); };
$('add').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { stopEdit(); return; }
  if (e.key !== 'Enter' || e.isComposing) return;
  const text = $('add').value.trim();
  if (text) send('task', editing ? { a: 'edit', id: editing, text } : { a: 'add', text, day: dayOn });
  editing = ''; $('add').value = '';
});

// ---- Ask: Gemini ----
let talk = { talk: [], busy: false, error: '' }, translate = false, search = false;
for (const [id, i] of [['a-translate', 'translate'], ['a-search', 'web']]) $(id).append(icon(i));
$('a-translate').onclick = () => { translate = !translate; if (translate) search = false; drawTalk(talk); $('ask').focus(); };
$('a-search').onclick = () => { search = !search; if (search) translate = false; drawTalk(talk); $('ask').focus(); };
$('ask').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || talk.busy || !$('ask').value.trim()) return;
  send('ask', { text: $('ask').value, translate, search }); $('ask').value = '';
});
function drawTalk(was) {
  $('t-ask').classList.toggle('empty', L.private);
  $('ask').placeholder = translate ? 'Type what to translate' : search ? 'Look something up' : talk.talk.length ? 'Ask a follow-up' : 'Ask anything';
  for (const [id, on] of [['a-translate', translate], ['a-search', search]]) { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', String(on)); }
  if (talk.back && !$('ask').value) $('ask').value = talk.back;
  const links = (l) => !!(l && l.length) && el('div', 'links', ...l.map((x) => btn(x.title, '', () => send('ask', { a: 'link', url: x.url }), x.search ? 'find' : '')));
  $('talk').replaceChildren(...(L.private ? [] : [...talk.talk.map((x) => el('div', x.who, el('p', '', x.text), links(x.links))), talk.busy && el('div', 'it', el('p', 'sub', 'Thinking…')), talk.error && el('div', 'it', el('p', 'bad', talk.error)), !talk.talk.length && !talk.busy && !talk.error && el('p', 'sub hint', 'Press Enter to ask. What you type goes to Google’s Gemini')].filter(Boolean)));
  $('a-foot').replaceChildren(...[el('span', 'sub', 'Gemini'), el('span', 'end'), talk.busy && btn('Stop', '', () => send('ask', { a: 'stop' })), !talk.busy && talk.talk.length && btn('Copy', '', () => { send('ask', { a: 'copy' }); face.act('eat'); }), talk.talk.length && btn('New chat', '', () => send('ask', { a: 'new' }))].filter(Boolean));
  const news = was !== talk, grew = news && (talk.talk.length !== was.talk.length || talk.busy !== was.busy);
  if (news && was.busy && !talk.busy && !talk.error && talk.talk.length > was.talk.length) face.act('happy');
  if (news && mode === 'tray' && tab === 'ask' && !!(talk.talk.length || talk.busy) !== !!(was.talk.length || was.busy)) go('tray');
  // A new answer from its question on, so a long one is read from its start.
  if (grew) { const last2 = [...$('talk').querySelectorAll('.me')].pop(); if (last2) $('talk').scrollTop = last2.offsetTop - $('talk').offsetTop; }
}

// ---- the phone's notifications: click one for all of it, a reply and what else it offers ----
let alerts = null, told = '', draft = '';
const ago = (at) => { const m = Math.max(0, Math.round((Date.now() - at) / 60000)); return m < 1 ? 'Now' : m < 60 ? `${m} min` : m < 1440 ? hm(at) : dateOf(at); };
let onlyApp = '';
// What kind of app it is, by its name: [its sign, a light colour]. The app's own picture comes first, where there is one.
const APPS = [[/mail|outlook|proton|thunderbird/i, 'mail', 212], [/whats|telegram|signal|messag|chat|sms|discord|slack|teams|messenger|viber|line$|wechat|skype|imo\b/i, 'chat', 152], [/calend|agenda/i, 'today', 12], [/phone|dialer|call/i, 'call', 140], [/photo|insta|gallery|camera|snap|pinterest/i, 'photo', 330], [/music|spotify|youtube|deezer|podcast|radio/i, 'music', 350], [/bank|pay|wallet|card|money/i, 'card', 186], [/shop|store|amazon|ebay|post|parcel|deliver|market/i, 'bag', 30], [/weather/i, 'sun', 44], [/chrome|firefox|browser|edge|safari|news/i, 'web', 212], [/file|drive|cloud|download/i, 'folder', 44], [/system|settings|android|windows|update/i, 'chip', 240]];
const appSign = (name, url, pkg = '') => { const p = el('div', 'app-sign'); if (url) { const i = el('img'); i.src = url; i.alt = ''; p.append(i); return p; } const [, sign, hue] = APPS.find(([re]) => re.test(name || '') || re.test(pkg || '')) || [null, 'bell', 262]; p.style.setProperty('--hue', hue); p.append(icon(sign)); return p; };
// A box to answer in. sent(text): it went.
function replyBox(x, sent, id) {
  const box = el('input'), go2 = () => { if (!box.value.trim()) return; const text = box.value.trim(); box.value = ''; draft = ''; box.blur(); sent(text); face.act('happy'); }, b = el('button', 'send', icon('send'));
  box.id = id; box.placeholder = `Reply to ${x.title || x.appName || x.app}`; box.maxLength = 2000; box.spellcheck = false; box.setAttribute('aria-label', box.placeholder);
  box.oninput = () => { draft = box.value; }; box.onkeydown = (e) => { if (e.stopPropagation) e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) go2(); if (e.key === 'Escape') { box.blur(); type(false); if (mode === 'pop') popNext(300); } };
  box.addEventListener('pointerdown', () => type(true)); box.addEventListener('focus', () => type(true));
  b.title = 'Send'; b.setAttribute('aria-label', 'Send'); b.onclick = (e) => { e.stopPropagation(); go2(); };
  return el('div', 'answer', box, b);
}
const alertIcon = (x) => (alerts.icons || {})[x.device ? x.app : x.id] || '';
// The picture it came with: small at the side of a closed card, whole in an open one. Asked for once, as its card is first drawn.
const photos = new Map();
let unfold = ''; // the card just opened: its picture unfolds
function photo(x, open2) {
  const k = `${x.device}|${x.id}|${x.at}`, box = el('button', `photo${open2 ? ' whole' : ''}`), i = el('img');
  i.alt = ''; i.draggable = false; box.append(i);
  box.title = open2 ? 'Smaller' : 'Larger'; box.setAttribute('aria-label', `${box.title}: the picture in ${x.title || x.appName}`);
  const put = (src) => {
    if (!src) { box.remove(); return; }
    i.onload = () => { if (!open2 || unfold !== x.id) return; unfold = ''; const h = box.offsetHeight; if (motion()[0] && h) box.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' }).onfinish = () => box.closest('.alert') && box.closest('.alert').scrollIntoView({ block: 'nearest' }); };
    i.src = src;
  };
  if (!photos.has(k)) {
    photos.set(k, Promise.resolve(TwinDesk.call('photo', { id: x.id, device: x.device })).catch(() => ''));
    if (photos.size > 40) photos.delete(photos.keys().next().value);
  }
  const had = photos.get(k);
  if (typeof had === 'string') put(had); else had.then((src) => { if (photos.get(k) === had) photos.set(k, src); put(src); });
  return box;
}
function drawAlerts() {
  const every = (alerts && !L.private && alerts.list) || [], writing = document.activeElement && document.activeElement.id === 'reply', apps = [...new Map(every.map((x) => [x.appName, x])).values()];
  if (onlyApp && !apps.some((x) => x.appName === onlyApp)) onlyApp = '';
  const l = onlyApp ? every.filter((x) => x.appName === onlyApp) : every;
  $('t-notifs').classList.toggle('empty', !every.length);
  $('n-none').replaceChildren(L.private ? 'Hidden in Privacy mode' : !alerts ? '' : alerts.system ? alerts.why || 'No notifications' : !alerts.phones ? 'Connect a phone to see its notifications' : alerts.off ? 'Your phone’s notifications don’t show on this computer' : 'Nothing new on your phone', ...(alerts && alerts.off && !alerts.system && !L.private ? [btn('Open in TwinDesk', 'go', () => send('alert', { a: 'on' }))] : []));
  // At the top: which app, and all of them away at once.
  const chips = !offs('notifs', 'apps') && apps.length > 1 ? [['', 'All'], ...apps.map((x) => [x.appName, x.appName, x])].map(([k, name, x]) => { const b = el('button', `chip${onlyApp === k ? ' on' : ''}`, x && appSign(name, alertIcon(x), x.app), el('span', '', name)); b.setAttribute('aria-pressed', String(onlyApp === k)); b.onclick = () => { onlyApp = onlyApp === k ? '' : k; drawAlerts(); }; return b; }) : [];
  const wipe = every.length > 1 && !offs('notifs', 'clear') && btn('Clear all', '', () => send('alert', { a: 'clear' }));
  $('n-head').replaceChildren(el('div', 'chips', ...chips), ...(wipe ? [wipe] : []));
  $('t-notifs').classList.toggle('headed', !!(chips.length || wipe));
  $('alerts').replaceChildren(...l.map((x) => {
    const open2 = x.id === told, do2 = (a, m) => send('alert', { a, id: x.id, device: x.device, ...m }), more = [];
    const head = el('button', 'head', el('span', 'top', el('b', '', x.title || x.appName), el('span', 'sub', ago(x.at))), x.text && el('span', 'said', x.text), el('span', 'sub from', [x.title ? x.appName : '', x.from].filter(Boolean).join(' · ')));
    head.setAttribute('aria-expanded', String(open2)); head.onclick = () => { told = open2 ? '' : x.id; unfold = told; draft = ''; drawAlerts(); };
    const pic = x.picture && photo(x, open2); if (pic) pic.onclick = head.onclick;
    const quick = (i, label, fn) => { const b = el('button', 'quick', icon(i)); b.title = label; b.setAttribute('aria-label', `${label}: ${x.title || x.appName}`); b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
    const side = el('div', 'quicks', x.reply && !open2 && quick('reply', 'Reply', () => { told = x.id; draft = ''; drawAlerts(); type(true); if ($('reply')) $('reply').focus(); }), quick('x', 'Clear', () => { if (told === x.id) told = ''; do2('dismiss'); }));
    if (open2) {
      if (pic) more.push(pic);
      if (x.reply) { const box = replyBox(x, (text) => { do2('reply', { text }); told = ''; drawAlerts(); }, 'reply'); box.firstChild.value = draft; more.push(box); }
      const acts = x.actions.filter((a) => !(x.reply && /^reply$/i.test(a.label))).map((a) => btn(a.label, '', () => do2('act', { i: a.i })));
      if (acts.length) more.push(el('div', 'acts', ...acts));
    }
    const row = el('div', `alert${open2 ? ' open' : ''}`, appSign(x.appName, alertIcon(x), x.app), el('div', 'body', head, ...more), !open2 && pic, side);
    row.dismiss = () => { if (told === x.id) told = ''; do2('dismiss'); };
    return row;
  }));
  if (writing && $('reply')) { $('reply').focus(); $('reply').setSelectionRange(draft.length, draft.length); }
  const now2 = $('alerts').querySelector('.open'); if (now2) now2.scrollIntoView({ block: 'nearest' });
}

// ---- pages of one's own: the Deck's widgets and actions, on four columns ----
let boardNow = {};
const boardRows = () => { const p = ownPage(tab); if (!p) return 0; let rows2 = 0, at2 = 4; for (const x of p.items) { const w = Math.min(4, x.w); if (at2 + w > 4) { rows2++; at2 = 0; } at2 += w; if (x.what === 'mixer') { rows2 += Math.max(0, Math.ceil(((boardNow.mixer || []).length || 1) / 2) - 1); at2 = 4; } } return rows2; };
const gauge = (v, label) => { const c = el('div', 'gauge'); c.innerHTML = '<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle class="on" cx="18" cy="18" r="15" pathLength="1"/></svg>'; c.querySelector('.on').style.strokeDashoffset = 1 - Math.min(1, (v || 0) / 100); c.append(el('b', '', v === null || v === undefined ? '–' : `${v}`), el('span', 'sub', label)); return c; };
const slideRow = (i, name, level, fn, cls = '') => el('div', `line2 ${cls}`, icon(i), name && el('span', 'what', name), range(level, name || 'Level', fn));
const BOARD = {
  clock: () => el('div', 'plain', timeIn(el('b', 'large'), Date.now()), el('span', 'sub', dateOf(Date.now()))),
  media: () => { if (!music) return el('div', 'plain', el('span', 'sub', 'Nothing is playing')); const pic = el('div', 'pic'); if (music.art && !L.private) pic.style.backgroundImage = `url("${music.art}")`; else pic.append(icon('music')); const k = (a, i, label) => { const b = el('button', 'round', icon(i)); b.title = label; b.setAttribute('aria-label', label); b.onclick = media(a); return b; }; return el('div', 'plays', pic, el('div', 'text', el('b', '', L.private ? 'Music' : music.title), el('span', 'sub', L.private ? '' : music.artist || music.app || '')), k('prev', 'prev', 'Previous'), k('toggle', music.playing ? 'pause' : 'play', 'Play or pause'), k('next', 'next', 'Next')); },
  cpu: () => gauge(boardNow.load && boardNow.load.cpu, 'CPU'), memory: () => gauge(boardNow.load && boardNow.load.memory, 'Memory'),
  battery: () => { const l = [...(hasBattery && battery ? [{ name: 'This computer', level: battery.level, charging: plugged }] : []), ...cells].slice(0, 2); return el('div', 'plain', ...(l.length ? l.map((c) => el('div', 'two2', el('span', '', c.name), cellOf(c.level, c.charging))) : [el('span', 'sub', 'No battery to show')])); },
  volume: () => (sound && sound.level !== null ? slideRow('loud', '', sound.level, (v) => setSound(v)) : el('div', 'plain', el('span', 'sub', 'No volume here'))),
  brightness: () => { const l = boardNow.bright || []; return l.length ? slideRow('sun', '', l[0].level, (level) => { for (const d of l) { d.level = level; send('bright', { id: d.id, level }); } }) : el('div', 'plain', el('span', 'sub', boardNow.bright ? 'No screen to dim' : 'Brightness')); },
  mixer: () => { const l = boardNow.mixer || []; return el('div', 'apps2', ...(l.length ? l.map((a) => slideRow('loud', a.name, a.level, (level) => { a.level = level; send('mix', { name: a.name, level }); })) : [el('span', 'sub', 'No app is playing sound')])); },
  event: () => { const n = glance && glance[0]; return el('div', 'plain', el('b', '', n ? (L.private ? 'An event' : n.title) : 'Nothing planned'), el('span', 'sub', n ? nextIn(n) : dateOf(Date.now()))); },
  focus: () => { const b = el('button', 'plain press', el('b', '', focus ? clock(leftNow() / 1000) : 'Focus'), el('span', 'sub', !focus ? `${L.minutes.focus} minutes` : focus.running ? 'Pause' : 'Go on')); b.onclick = () => send('focus', { a: !focus ? 'start' : focus.running ? 'pause' : 'go' }); return b; },
  devices: () => { const l = devs.filter((d) => d.connected); return el('div', 'chips2', ...(l.length ? l.map((d) => { const b = btn(d.name, '', () => keep(() => { want = 'one'; wantId = d.id; show('devices'); }), d.phone ? 'phone' : 'computer'); if (d.battery !== null) b.append(el('span', 'sub', `${d.battery}%`)); return b; }) : [el('span', 'sub', 'No device is connected')])); },
  note: () => { const b = el('button', 'plain press', el('span', 'said', L.private ? 'Hidden in Privacy mode' : boardNow.note || 'No note yet')); b.onclick = () => keep(() => show('note')); return b; },
};
function drawBoard(only) {
  const p = ownPage(tab), box = $('board');
  if (!p || inUse(box)) return;
  const y = box.scrollTop, before = boardRows.last;
  $('t-board').classList.toggle('empty', !p.items.length);
  box.replaceChildren(...p.items.map((x) => {
    let e;
    if (x.k === 'widget') e = BOARD[x.what](); else { e = el('button', 'do', icon(x.icon || 'bolt'), el('span', '', x.label || x.action)); e.title = x.label || x.action; e.onclick = () => { send('press', { page: p.id, item: x.id }); if (motion()[0]) e.animate([{ scale: 1 }, { scale: 0.94 }, { scale: 1 }], { duration: 180 }); }; }
    e.classList.add('bit', `b-${x.k === 'widget' ? x.what : 'action'}`); e.style.gridColumn = `span ${Math.min(4, x.w)}`;
    if (x.what === 'mixer') e.style.gridRow = `span ${Math.max(1, Math.ceil(((boardNow.mixer || []).length || 1) / 2))}`;
    return e;
  }));
  box.scrollTop = y;
  boardRows.last = boardRows();
  if (only && before !== boardRows.last && mode === 'tray') go('tray');
}

// ---- the clipboard ----
let copies = null;
function drawClips() {
  const l = (copies && copies.clips) || [];
  $('t-clips').classList.toggle('empty', !l.length || L.private);
  $('clips-none').textContent = L.private ? 'Hidden in Privacy mode' : 'What you copy shows here';
  const words = $('find').value.toLowerCase().split(/\s+/).filter(Boolean), found = l.filter((c) => words.every((x) => c.text.toLowerCase().includes(x)));
  $('clips').replaceChildren(...(L.private ? [] : [...found.map((c) => { const b = el('button', 'row', el('span', 'line', c.text.trim().slice(0, 160))); b.onclick = () => { send('copy', { id: c.id }); face.act('eat'); $('find').value = ''; inside = false; go(home()); }; return b; }), found.length ? !words.length && el('div', 'bar', btn('Clear', '', () => send('clips', { a: 'clear' }))) : el('p', 'sub', 'Nothing like that')].filter(Boolean)));
}

// ---- now and then while music plays: Notchie, the song's title, Notchie ----
let titling = 0;
// Short as it rests, it grows for the title and goes back.
function widen(on) {
  if (body.classList.contains('titled') === on) return;
  body.classList.toggle('titled', on);
  if (mode !== 'rest') return;
  roomTo(reach('rest'));
  const [w, h] = size('rest'), f = spots('rest', w, h)[1];
  move.set({ w, fx: f[0] });
}
function titles() {
  clearTimeout(titling);
  widen(false);
  if (!L || !L.titles || L.private || !music || !music.playing || mode !== 'rest' || inside || L.style === 'spot' || widget() || L.aside || tight() || L.calm || saving() || document.hidden) return; // (narrow: after Notchie's turn)
  titling = setTimeout(() => {
    $('rest-title').textContent = music.title;
    widen(true);
    titling = setTimeout(titles, 5000);
  }, 40000);
}

// ---- ReZume ----
function drawRezume() {
  $('t-rezume').classList.toggle('empty', !offer);
  $('o-none').textContent = rezumeOn ? 'What you have open on the other device shows here' : 'ReZume is off in TwinDesk';
  if (offer) { $('o-title').textContent = offer.title; $('o-app').textContent = [offer.app, { web: 'a tab', doc: 'a document', app: 'an app', window: 'a window' }[offer.kind]].filter(Boolean).join(', '); if (offer.icon) $('o-icon').src = offer.icon; else $('o-icon').removeAttribute('src'); }
  $('o-foot').replaceChildren(...(offer ? [btn('Go on here', 'go', () => { send('rezume', { a: 'take' }); go(home()); }), btn('Not now', '', () => send('rezume', { a: 'dismiss' }))] : rezumeOn ? [] : [btn('Turn it on', 'go', () => send('rezume', { a: 'on' }))]));
  drawTabs();
}

// ---- news: one after the other, a call first ----
let popTimer = 0;
const ACT = { blue: 'here', hello: 'hello', charge: 'charge', unplugged: 'unplugged', low: 'low', here: 'here', gone: 'gone', call: 'call', files: 'here', kept: 'eat', sent: 'here', going: 'happy', arrived: 'here', failed: 'gone', rezume: 'note', notify: 'note', meeting: 'call', break: 'break', back: 'naughty' }; // what it makes of the news
const NEWS = {
  song: () => (L.private ? { title: 'Music', tab: 'music' } : { title: music.title, text: music.artist || music.app, tab: 'music' }),
  meeting: (p) => ({ icon: 'today', title: L.private ? 'Next event' : p.title, text: `In ${p.minutes} ${p.minutes === 1 ? 'minute' : 'minutes'}`, ms: 20000, tab: 'today', buttons: p.join ? [btn('Join', 'go', () => { send('join', { url: p.join }); popNext(); })] : undefined }),
  answer: () => ({ icon: 'ask', title: 'Gemini answered', text: '', tab: 'ask' }),
  hello: () => ({ title: 'Hi, I’m Notchie', text: L.style === 'hidden' ? 'Point at the edge and I’m there' : 'Click me, or drop a file on me' }),
  volume: () => ({ icon: sound.muted || !sound.level ? 'mute' : 'loud', title: `Volume ${Math.round(sound.level * 100)}%`, level: true, ms: 1300 }),
  kept: (p) => ({ icon: 'shelf', title: `${files(p.n)} on the shelf`, text: 'Drag them out when you need them', tab: 'shelf' }),
  going: (p) => { const g = going.find((x) => x.id === p.id); return g ? { icon: g.out ? 'share' : 'keep', title: goingTitle(g), level: true, tab: 'shelf', buttons: g.stop ? [btn('Cancel', '', () => { send('transfer', { op: 'cancel', id: g.id }); popNext(); })] : undefined } : null; },
  arrived: (p) => ({ icon: 'check', title: p.title, text: p.out ? `Sent to ${p.name || 'the device'}` : `From ${p.name || 'the device'}`, buttons: p.can && p.can.length ? p.can.map((op) => btn(op === 'open' ? 'Open' : 'Show in folder', op === 'open' ? 'go' : '', () => { send('transfer', { op, id: p.id }); popNext(); })) : undefined }),
  failed: (p) => ({ icon: 'off', title: p.title, text: 'It didn’t get there' }),
  sent: (p) => ({ icon: 'check', title: `On the way to ${p.name || 'the device'}`, text: files(p.n) }),
  note: (p) => ({ icon: 'bell', title: p.title }),
  here: (p) => ({ icon: p.phone ? 'phone' : 'computer', title: p.title, text: p.level > 0 ? `Connected, ${p.level}%` : 'Connected', tab: 'devices', ...(p.level > 0 ? { meter: p.level, tone: p.level <= 20 ? 'red' : 'green' } : {}) }),
  blue: (p) => ({ icon: p.audio ? 'phones' : 'bluetooth', title: p.title, text: p.on ? 'Connected' : 'Disconnected', tab: 'devices', tone: p.on ? 'near' : '' }),
  gone: (p) => ({ icon: 'off', title: p.title, text: 'Disconnected' }),
  charge: (p) => ({ icon: 'bolt', title: 'Charging', text: `${p.level}%`, meter: p.level, tone: 'green' }),
  unplugged: (p) => ({ icon: 'low', title: 'On battery', text: `${p.level}%`, meter: p.level }),
  low: (p) => ({ icon: 'low', title: 'Battery low', text: `${p.level}% left`, meter: p.level, tone: 'red' }),
  files: (p) => ({ icon: 'file', title: p.title || files(p.n), text: p.name ? `From ${p.name}` : 'Received', buttons: [p.one && btn('Open', 'go', () => { send('received', { open: true }); popNext(); }), btn(p.one ? 'Folder' : 'Show', p.one ? '' : 'go', () => { send('received'); popNext(); })].filter(Boolean) }),
  notify: (p) => (L.private ? { icon: 'bell', title: 'New notification', text: p.app, tab: 'notifs' } : { icon: 'bell', title: p.title, text: p.text || p.app, tab: 'notifs', picture: p.icon2, sign: p.app }),
  rezume: (p) => ({ icon: 'rezume', title: p.title, text: p.app ? `Go on here, from ${p.app}` : 'Go on here', buttons: [btn('Open', 'go', () => { send('rezume', { a: 'take' }); popNext(); })] }),
  call: (p) => ({ icon: 'call', title: p.title, text: p.text, ms: 45000, buttons: [btn('Answer', 'yes', () => { send('call', { a: 'answer', id: p.id }); popNext(); }), btn('Decline', 'no', () => { send('call', { a: 'hangup', id: p.id }); popNext(); })] }),
  break: (p) => ({ icon: 'cup', title: 'Time for a break', text: `${p.minutes} minutes`, tab: 'focus' }),
  back: () => ({ icon: 'focus', title: 'The break is over', text: 'Ready for another round?', tab: 'focus' }),
};
// Notifications nobody has looked at yet, the newest last. An icon stays for them on the closed shape, and opening
// Notchie opens the newest. Seen: pointed at, clicked, or its page opened. TwinDesk says when one is gone from the phone.
const unseen = new Map();
const newest = () => (L && (L.pending || L.cardNews) && !L.private && unseen.size ? [...unseen.values()].at(-1) : null);
const pend = () => L.pending && !!newest() && !widget();
let toldOf = '';
function newsLeft() {
  const now2 = JSON.stringify([...unseen.keys()]);
  if (now2 !== toldOf) { toldOf = now2; send('pending', { list: [...unseen.values()].map((p) => ({ id: p.id, device: p.device || '' })) }); }
  const p = newest();
  { const b = $('rest-news'); b.hidden = !p || !L.pending; if (p) { b.replaceChildren(appSign(p.app, p.icon2, p.pkg), ...(unseen.size > 1 ? [el('em', '', unseen.size > 9 ? '9+' : `${unseen.size}`)] : [])); b.title = `${p.title}${unseen.size > 1 ? `, and ${unseen.size - 1} more` : ''}`; b.setAttribute('aria-label', `Open: ${b.title}`); } }
  if (['rest', 'away'].includes(mode) && !tucking && !pop) go(home()); else reglance();
}
const saw = (id) => { if (id === undefined ? unseen.size : unseen.has(id)) { if (id === undefined) unseen.clear(); else unseen.delete(id); newsLeft(); } };
const openNews = (p) => { if (!p) return; told = p.id; open('notifs'); saw(); };
$('rest-news').onclick = (e) => { e.stopPropagation(); inside = true; openNews(newest()); };
const SOON = 2200; // a notification shows this long when more are waiting
// In line for its turn: the same one again takes its own place, and of many the newest stay.
function line(p) {
  waiting = waiting.filter((x) => x.kind !== 'notify' || x.id !== p.id);
  if (waiting.length > 5) { const old = waiting.findIndex((x) => x.kind === 'notify'); if (old < 0) return; waiting.splice(old, 1); }
  waiting.push(p);
}
function news(p) {
  if (p.kind === 'notify' && L && !(mode === 'tray' && tab === 'notifs')) { unseen.delete(p.id); unseen.set(p.id, p); if (unseen.size > 30) unseen.delete(unseen.keys().next().value); newsLeft(); }
  if (tucked && p.kind !== 'call') return; // put away: only a call brings it out
  if (L && p.kind === 'notify' && (full || (BUSY.includes(mode) && !(mode === 'tray' && tab === 'notifs')))) return void line(p);
  if (!L || !NEWS[p.kind] || BUSY.includes(mode)) { if (p.kind === 'call' && L && mode === 'tray') { go(home()); popNow(p); } return; }
  if (p.kind === 'call') return void popNow(p);
  // Each notification has its turn; only the same one, changed, takes the place of the one before.
  if (p.kind === 'notify') {
    if (pop && pop.kind === 'notify' && pop.id === p.id) { waiting.unshift(p); pop = null; return void popShow(); }
    line(p);
    if (pop && pop.kind === 'notify' && !inside) { clearTimeout(popTimer); popTimer = setTimeout(popNext, Math.max(0, SOON - (Date.now() - pop.since))); }
    return void popShow();
  }
  if (pop && pop.kind === p.kind && !pop.buttons) return void popNow(p);
  if (waiting.length < 4) waiting.push(p);
  popShow();
}
// At once, instead of what shows.
function popNow(p) {
  if (pop && pop.kind === 'call' && p.kind !== 'call') return;
  pop = null;
  waiting = waiting.filter((x) => x.kind !== p.kind);
  waiting.unshift(p);
  popShow();
}
function popShow() {
  if (pop || !waiting.length || tucking || BUSY.includes(mode) || ((stepped || full) && waiting[0].kind !== 'call')) return;
  seenAgain();
  const p = waiting.shift();
  if ((p.kind === 'song' && !music) || (p.kind === 'volume' && !sound)) return void popNext();
  const n = NEWS[p.kind](p);
  if (!n) return void popNext();
  pop = { ...p, ...n, since: Date.now() };
  const box = $('pop');
  box.className = `${p.kind}${n.level ? ' level' : ''}${n.buttons ? ' asks' : ''}${n.tone ? ` ${n.tone}` : ''}`;
  if (n.icon) put($('pop-icon'), n.icon);
  if (n.sign && !n.picture) $('pop-icon').replaceChildren(appSign(n.sign, '', p.pkg));
  if (n.picture) { const i = el('img'); i.src = n.picture; i.alt = ''; $('pop-icon').replaceChildren(i); }
  if (n.meter) { $('pop-icon').insertAdjacentHTML('beforeend', '<svg class="meter" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16"/><circle class="on" cx="18" cy="18" r="16" pathLength="1"/></svg>'); const c = $('pop-icon').querySelector('.on'); c.getBoundingClientRect(); requestAnimationFrame(() => { c.style.strokeDashoffset = 1 - Math.min(1, n.meter / 100); }); }
  $('pop-title').textContent = n.title || '';
  $('pop-text').textContent = n.text || '';
  $('pop-buttons').replaceChildren(...(n.buttons || []));
  // A message takes its answer right here.
  draft = '';
  const asks2 = answers(pop), mine2 = pop;
  box.classList.toggle('answers', asks2);
  $('pop-reply').replaceChildren(...(asks2 ? [p.reply && replyBox(p, (text) => { send('alert', { a: 'reply', id: p.id, device: p.device, text }); type(false); if (pop === mine2) { $('pop-reply').replaceChildren(el('span', 'sub', 'Sent')); popNext(900); } }, 'pop-box'), ...(p.reply ? [] : (p.actions || []).slice(0, 2)).map((a) => btn(a.label, '', () => { send('alert', { a: 'act', id: p.id, device: p.device, i: a.i }); popNext(300); }))].filter(Boolean) : []));
  clearTimeout(popTimer);
  const stay = () => { popTimer = setTimeout(popNext, n.ms || (p.kind === 'notify' && waiting.some((x) => x.kind === 'notify') ? SOON : L.stay * 1000)); };
  // A song: the face comes up first and winks, then what plays.
  if (p.kind === 'song' && L.blink && L.face !== 'none' && motion()[0]) {
    body.classList.add('hush');
    go('pop');
    const mine = pop;
    popTimer = setTimeout(() => face.act('song'), 420);
    setTimeout(() => { if (pop !== mine) return; body.classList.remove('hush'); go('pop'); face.dance(3400); stay(); }, 1080);
    return;
  }
  body.classList.remove('hush');
  if (p.kind === 'going') drawGoing(); else if (n.level) drawSound();
  go('pop');
  face.wake();
  if (ACT[p.kind]) face.act(ACT[p.kind]);
  stay();
}
function popNext(ms) {
  clearTimeout(popTimer);
  if (typing && pop && document.activeElement && document.activeElement.id === 'pop-box') { popTimer = setTimeout(popNext, 1500); return; } // an answer is being written
  if (inside && pop && !pop.level && !ms && mode === 'pop' && !pop.done) { pop.done = true; popTimer = setTimeout(popNext, 1200); return; } // read a little longer
  if (ms > 0) { popTimer = setTimeout(popNext, ms); return; }
  pop = null;
  body.classList.remove('hush');
  if (waiting.length) popShow(); else if (mode === 'pop') go(home());
}

// ---- its own tab: petted, watched as it dances, dressed ----
let dressed = false;
// What it can put on stays out of sight until it is asked for, and goes again with the tab.
function wardrobe(on) {
  if (dressing === on) return;
  dressing = on;
  $('t-notchie').classList.toggle('dressing', on); $('dress').setAttribute('aria-expanded', String(on));
  if (on) drawWardrobe();
  if (mode === 'tray' && tab === 'notchie') go('tray');
}
$('dress').append(icon('dress'));
$('dress').onclick = () => wardrobe(!dressing);
function drawWardrobe() {
  if (!dressing) return;
  const key = JSON.stringify([L.face, L.wear, L.accent]), one = (id, label, on, face, wear, to) => {
    const c = el('canvas'), img = new Image(), b = el('button', on ? 'on' : '', c);
    c.width = 168; c.height = 152;
    img.onload = () => c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, 168, 152); // (as small svg pictures their eyes were cut)
    img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="168" height="152" viewBox="11.500 0 37 36">${picture(face, 'calm', { id: `w${id}`, wear, accent: L.accent })}</svg>`)}`;
    b.dataset.id = id; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { dressed = true; send('dress', to); };
    return b;
  };
  if ($('ears-of').dataset.k === key) return;
  $('ears-of').dataset.k = key;
  $('ears-of').replaceChildren(...Object.entries({ notchie: 'Its own', cat: 'Cat', bunny: 'Bunny', eyes: 'Only eyes' }).map(([id, label]) => one(id, label, L.face === id, id, [], { face: id })));
  $('wear').replaceChildren(...Object.entries(WEAR).map(([id, x]) => {
    const on = L.wear.includes(id), same = (y) => (WEAR[y].at || 'top') === (x.at || 'top'); // one thing on its head, one round its eyes
    return one(id, x.label, on, L.face === 'eyes' ? 'notchie' : L.face, [id], { wear: on ? L.wear.filter((y) => y !== id) : [...L.wear.filter((y) => !same(y)), id] });
  }));
  $('t-notchie').classList.toggle('bare', L.face === 'eyes');
}
// A kiss: a heart from its lips, at you. A tap at the glass: all of it gives a little.
face.kissed = () => {
  if (!motion()[0]) return;
  const r = faceAt.getBoundingClientRect(), p = $('pill').getBoundingClientRect(), h = el('i', 'kiss', '♥');
  h.style.left = `${(r.left + r.width / 2 - p.left) / L.k}px`; h.style.top = `${(r.top + r.height * 0.6 - p.top) / L.k}px`;
  h.onanimationend = () => h.remove();
  $('pill').append(h);
};
face.knock = () => { if (motion()[0]) $('pill').animate([{ scale: 1 }, { scale: 1.022 }, { scale: 1 }], { duration: 170, easing: 'ease-out' }); };
face.petting = () => {
  if (!motion()[0]) return;
  const h = el('i', 'love', '♥');
  h.style.setProperty('--at', `${Math.random() * 74 - 46}px`); h.style.setProperty('--x', `${Math.random() * 30 - 15}px`);
  h.onanimationend = () => h.remove();
  $('t-notchie').append(h);
};

// ---- from main.js ----
const HEAR = {
  look: ({ look }) => {
    const first = !L;
    if (first) { tucked = look.tucked; last = look.last || ''; }
    asGiven = look;
    L = !plugged && look.away ? { ...look, face: 'none', tabs: look.tabs.filter((x) => x !== 'notchie') } : look;
    body.className = `s-${L.notch ? 'notch' : L.style} t-${L.theme} ${L.place.startsWith('bottom') ? 'bottom' : 'top'} ${L.place.endsWith('left') ? 'left' : L.place.endsWith('right') ? 'right' : 'mid'}${motion()[0] ? '' : ' still'}${L.face === 'none' ? '' : ' faced'}${L.tabColors ? ' many' : ''}${L.topClock ? ' timed' : ''}${picks() ? ' picks' : ''}${real() ? ' cut' : ''}${L.aside ? ' aside' : ''}${L.flat.left ? ' fl' : ''}${L.flat.right ? ' fr' : ''}${L.aside ? ` out-${L.place}` : L.back ? ` bk out-${L.back}` : ''}${widget() ? ` k-${L.kind} p-${W().wPlate}` : ''}${L.custom ? ' custom' : ''}`;
    for (const x of ['left', 'right', 'width', 'height']) $('edge').style[x] = '';
    wrap.style.translate = wrap.style.top = '';
    material(); seen2 = !!L.real || wantsGlass(); if (!L.real) lastMat = '';
    if (seen2 && !first) follow(move.v); if (!shotAt) wantShot(0);
    $('lock').replaceChildren(icon(L.locked ? 'lock' : 'unlock')); $('lock').title = L.locked ? 'Locked: click to move Notchie again' : 'Lock position'; $('lock').setAttribute('aria-pressed', String(L.locked));
    body.style.zoom = L.k;
    if (real()) $('now').after($('time')); else $('now').append($('time')); // the time beside the date, or across a real notch from it
    body.style.setProperty('--q', real() ? 1 : L.q);
    body.style.setProperty('--w-zoom', 1 / L.k);
    body.style.setProperty('--accent', L.accent);
    body.style.setProperty('--gap', `${gap()}px`);
    body.style.setProperty('--side', `${widget() ? 0 : besides()}px`);
    if (first && widget()) { asked3 = Date.now(); send('glance'); }
    drawTabs(); drawMusic(); drawSound(); drawRezume(); drawToday(); drawTalk(talk); drawClips(); drawAlerts(); drawNotes(); if (board) drawWindows(); drawBoard();
    arrange();
    faceAt.classList.toggle('bare', L.face === 'eyes');
    face.set({ ...L, still: !motion()[0] });
    if (tab === 'notchie') { if (L.tabs.includes(tab)) drawWardrobe(); else if (L.tabs.length) show(L.tabs[0]); }
    if (first || !['tray', 'carry'].includes(mode)) go(home()); else go(mode);
    if (dressed) { dressed = false; face.springs.kick({ sy: -4, sx: 3 }); face.feel('joy', 1000); }
  },
  music: ({ music: m, places: l, on, level }) => {
    const shows = `${!!song()}${bare()}`, was = music, had = picks(), key = JSON.stringify([places, placeOn]);
    if (l) { places = l; placeOn = on; if (!$('m-volume').matches(':active')) farLoud = Number.isFinite(level) ? level : null; if (key !== JSON.stringify([l, on])) drawPlaces(); if (L) drawSound(); }
    music = m && { ...m, heard: performance.now() - m.ago };
    if (!L) return;
    const old = stale; aging();
    if ((old !== stale || shows !== `${!!song()}${bare()}`) && mode === 'rest') go('rest');
    drawMusic();
    if (!was !== !music || (was && music && (was.art !== music.art || (shares() && was.playing !== music.playing))) || had !== picks()) { if (mode === 'peek' && !music) look(); if (mode) go(mode); } else tick();
    if (!was !== !music || (was && music && (was.title !== music.title || was.playing !== music.playing))) titles();
    rehome(); if (ownPage(tab)) drawBoard(true); drawHome();
    if (!!(music && music.playing) !== face.music) { face.setMusic(!!(music && music.playing)); if (face.music) face.wake(); }
  },
  notifs: (m) => { alerts = m; if (!m.list.some((x) => x.id === told)) told = ''; drawAlerts(); drawHome(); },
  cells: (m) => { cells = m.cells; if (mode === 'tray') drawNow(); },
  battery: ({ has }) => { hasBattery = has; if (mode === 'tray') drawNow(); },
  song: () => { if (music && !inside) news({ kind: 'song' }); },
  sound: (m) => { sound = m.sound; face.setPhones(!!sound.phones); drawSound(); drawSoundPart(); if (ownPage(tab)) drawBoard(true); drawHome(); },
  shelf: (m) => { count = m.count; if (m.items) { items = m.items; drawShelf(); } if (L) reglance(); },
  windows: (m) => { board = m.board; drawWindows(); },
  bluetooth: (m) => { blue = m; drawBlue(); },
  mixer: (m) => { mixer = m; drawSoundPart(); },
  detail: (m) => { if (m.id !== oneId) return; one = m.device; if (one) drawOne(); else if (sect === 'one') toPart('list'); },
  said: (m) => { const x = $('one-said'); x.textContent = m.text; clearTimeout(x.t); x.t = setTimeout(() => { x.textContent = ''; }, 5000); },
  card: () => { untuck(); if (mode === 'peek') { inside = false; go(home()); return; } if (mode === 'tray') return; look(); go('peek'); clearTimeout(leaving); leaving = setTimeout(() => { if (!inside && mode === 'peek') settle(); }, 6000); },
  tuckit: () => { if (tucked) { untuck(); go(home()); } else tuck(99, true); },
  today: (m) => { day = m; drawToday(); },
  glance: (m) => { glance = m.list; drawWidget(); reglance(); drawHome(); },
  ask: (m) => { const was = talk; talk = m; drawTalk(was); },
  clips: (m) => { copies = m; drawClips(); },
  carry,
  // Read again as the page opens and, of the shared ones, when another computer changed one: what is being typed here stays.
  // Only what isn't saved yet: a note that is merely open takes what the other computer wrote, or goes if it was deleted there.
  note: (m) => {
    const was = notes && notes[noteAt], mine = noteLater || (typing && !m.shared), other = shared !== !!m.shared;
    shared = !!m.shared;
    if (!notes || other) { notes = m.notes; noteAt = 0; } else if (!mine || shared) {
      const at2 = m.notes.findIndex((x) => was && x.id === was.id);
      notes = m.notes;
      if (at2 >= 0) { noteAt = at2; if (mine) notes[at2] = { ...notes[at2], text: was.text }; } else if (was && (mine || !was.text.trim())) { notes.push(was); noteAt = notes.length - 1; }
    }
    drawNotes();
  },
  noted: (m) => { for (const x of notes || []) if (m.made[x.id]) { if (noteDrawn === x.id) noteDrawn = m.made[x.id]; x.id = m.made[x.id]; } },
  joining: (m) => { joining = m.id; drawBlue(); },
  loud: () => { if (mode !== 'tray' && sound && sound.level !== null) popNow({ kind: 'volume' }); },
  board: (m) => { if (m.id !== tab) return; boardNow = m.now; drawBoard(true); },
  // From a shortcut; at a tab to type in, with the keyboard.
  toggle: ({ tab: id, part: p, id: which }) => {
    untuck();
    if (p === 'one') { wantId = which; if (mode === 'tray' && tab === id) { if (sect === 'one' && oneId === which) { inside = false; go(home()); } else toPart('one', which); return; } }
    if (p === 'new') { if (mode !== 'tray' || tab !== id) { want = ''; open(id); } if (tab !== id) return; if (id === 'note') setTimeout(freshNote, notes ? 0 : 160); else { type(true); $('add').focus(); } return; }
    if (p && mode === 'tray' && tab === id && sect !== p) { toPart(p); return; }
    want = p || '';
    if (mode === 'tray' && (!id || tab === id)) { inside = false; go(home()); return; }
    open(id);
    const box = { note: 'note', clips: 'find', today: 'add', ask: 'ask' }[id];
    if (box && !L.private) { type(true); $(box).focus(); }
  },
  glass: (m) => { drawGlass(m); },
  front: () => { if (mode === 'rest') wantShot(1000); },
  mat: () => { lastMat = ''; if (L && seen2 && mode) follow(move.v); },
  info: (m) => { info = m.info; drawWidget(); },
  going: (m) => { const was = going.length; going = m.going; if (!L) return; drawGoing(); drawRight(); drawFocus(); drawWidget(); reglance(); if (!was !== !going.length && mode === 'rest') go('rest'); rehome(); },
  lyrics: (m) => { words = m; if (m.lines === null) asked = ''; sing(); if (mode === 'tray' || mode === 'rest') go(mode); },
  targets: (m) => { targets = m.devices; share = m.share; drawTargets(); drawFoot(); },
  devices: (m) => { devs = m.devices; if (m.came) came = m.came; drawDevices(); reglance(); if (ownPage(tab)) drawBoard(true); drawHome(); },
  rezume: (m) => { offer = m.offer; if (m.on !== undefined) rezumeOn = m.on; if (L) drawRezume(); reglance(); drawHome(); },
  focus: ({ focus: f }) => { const was = !!focus; focus = f && { ...f, heard: performance.now() }; if (!L) return; face.settle(focus && focus.running && focus.kind === 'focus' ? 'focus' : 'calm'); delete $('f-foot').dataset.k; if (was !== !!focus && mode === 'rest') go('rest'); else if (mode === 'peek') reglance(); else tick(); rehome(); if (ownPage(tab)) drawBoard(true); drawHome(); },
  pop: (m) => news(m.pop),
  step: (m) => {
    if (stepped === m.on) return;
    stepped = m.on;
    if (!L || tucked || inside || (pop && pop.kind === 'call') || !['rest', 'peek', 'pop', 'away'].includes(mode)) return; // in use it stays
    if (stepped) { clearTimeout(popTimer); if (pop) waiting.unshift(pop); pop = null; body.classList.remove('hush', 'titled'); go('away'); } else if (waiting.length) popShow(); else go(home());
  },
  full: (m) => {
    if (full === m.on) return;
    full = m.on;
    if (!L) return;
    if (!full) { popShow(); return; }
    if (pop && pop.kind === 'notify') { clearTimeout(popTimer); waiting.unshift(pop); pop = null; body.classList.remove('hush'); if (mode === 'pop') go(home()); }
  },
  // Fetched for the one that has no page (lib/island.js): unseen till it is its turn, then on from what that one shows.
  wait: () => { $('wrap').style.visibility = 'hidden'; },
  left: (m) => { for (const p of m.list) unseen.set(p.id, p); newsLeft(); },
  take: (m) => {
    $('wrap').style.visibility = '';
    requestAnimationFrame(() => requestAnimationFrame(() => send('here')));
    for (const p of m.waiting || []) if (NEWS[p.kind] && waiting.length < 7) waiting.push(p);
    if (waiting.length) setTimeout(popShow);
    if (tucked !== m.tucked) { tucked = m.tucked; if (!m.inside) go(home()); } // put away or back since it was fetched
    if (!m.inside) return;
    inside = true; clear(); face.watch(true); face.wake();
    const o = m.card && m.card.opens;
    if (o) { if (mode !== 'rest') go('rest'); } else if (m.card) { // all of it opens from the small card
      go('peek'); if (gpages().includes(m.card.gp)) { gp = m.card.gp; go('peek'); }
    } else if (m.bar) { mode = ''; go('bar'); } else if (mode !== 'rest') go('rest');
    for (const k of Object.keys(m.v || {})) { move.v[k] = m.v[k]; move.speed[k] = m.speed[k]; } // on from there
    if (o && o.reply) { popNow(o.reply); const box = $('pop-box'); if (box) { type(true); box.focus(); } } else if (o) { // from a pop-up: what it is about, or an answer to it
      if (o.tab === 'notifs') told = o.id || ''; if (o.part) { want = o.part; wantId = o.one; } open(o.tab); if (o.tab === 'notifs') saw();
      if (o.was && mode === 'tray') { const now = reach('tray', true); if (o.was.w > now.w || o.was.h > now.h) { roomy = { w: Math.max(o.was.w, now.w), h: Math.max(o.was.h, now.h) }; roomTo(roomy); } }
      if (o.day) { dayOn = o.day; drawToday(); }
      // What is typed there goes on in its field, once that is there.
      const field = () => {
        const x = o.edit && ((day && day.tasks) || []).find((z) => z.id === o.edit), b = o.edit && !x ? null : $(o.box);
        if (!b || mode !== 'tray') return false;
        if (x) { editing = x.id; b.value = [x.time, x.text].filter(Boolean).join(' '); drawToday(); }
        type(true); b.focus(); return true;
      };
      clearInterval(fieldBy); if (o.box && !L.private && !field()) { let n = 0; fieldBy = setInterval(() => { if (field() || ++n > 30) clearInterval(fieldBy); }, 60); }
    } else if (m.how === 'bar') { face.feel('happy', 900); if (L.peek) { look(); go('peek'); } else open(); } else if (m.how === 'wheel') point(); else if (m.card && m.card.row && m.how) { // a line of it was clicked
      const { row: id, news: which } = m.card.row;
      if (which && unseen.has(which)) openNews(unseen.get(which)); else if (id.startsWith('d-')) { want = 'one'; wantId = id.slice(2); open('devices'); } else open(id === 'next' ? 'today' : id === 'rezume' ? 'rezume' : id.startsWith('g-') ? 'shelf' : '');
    } else if (m.how && m.how !== 'files') by(m.how);
    // The pointer may have left in between, and nobody said so.
    const at2 = heard; setTimeout(() => { if (heard === at2 && inside && mode !== 'rest') leave(); }, 4000);
  },
  unseen: (m) => { for (const id of m.gone) unseen.delete(id); newsLeft(); },
  unpop: (m) => { waiting = waiting.filter((x) => x.kind !== m.kind); if (pop && pop.kind === m.kind) popNext(); },
};
TwinDesk.onMessage((m) => { if (m && Object.hasOwn(HEAR, m.t)) HEAR[m.t](m); });
document.addEventListener('visibilitychange', () => { if (!L) return; turns(); face.show(!document.hidden && mode !== 'away' && faceAt.style.opacity !== '0'); waving(); tick(); });
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => { if (music || mode === 'tray') send('sound'); }); // headphones on or off
// What it is drawn at: the display's scale, and on Linux the system's larger text (lib/wayland.js).
(function drawnAt() { send('dpr', { v: devicePixelRatio }); matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', drawnAt, { once: true }); })();
send('ready');
