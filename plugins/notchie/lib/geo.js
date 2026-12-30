// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Where Notchie's window is, and how big: one window with room for the open tray, at an edge of the display. What shows of
// it is cut out of it (win.shape), so nothing is moved or sized while it animates. A Mac has no cut: there it is sized.
'use strict';

// [all of it, the resting shape once more]: the small ones shrink most where they always show, and stay readable open.
const SIZES = { micro: [0.68, 0.66], mini: [0.76, 0.82], small: [0.86, 1], normal: [1, 1], large: [1.18, 1] };
const FULL = { width: 588, height: 436 }; // the tray (560 × 410 for one device), the gap to the edge and a little for a bounce
// Wider for a song's words beside it, higher for a menu that is locked to be: only while that is wanted, so the window is no larger than it has to be.
const room4 = (s, notch) => ({ width: Math.max(s.lyrics && s.lyricsLook === 'beside' ? 668 : FULL.width, stretched(s, notch)), height: s.high === 'lock' ? Math.max(FULL.height, s.trayHigh + 76) : FULL.height });
// The closed shape set very wide ("Width") is wider than that. Its widest at 100 %, as in ui/notch.js (size2): the date with an
// unread icon, else a song's title. 40: a notch's shoulders and a little for a bounce. A spot, the
// Widget and a Mac's own notch aren't stretched.
const stretched = (s, notch) => (s.style === 'spot' || widget(s) || (notch && styleOf(s, notch) === 'notch') ? 0 : Math.ceil((s.clock === 'date' ? 250 : 196) * rest(s) * (s.wider || 100) / 100) + 40);
const PANE = { width: 452, height: 592 }; // at the middle of a side: a pane, less wide and higher
const PLACES = ['top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'];

const scale = (s) => (SIZES[s.size] || SIZES.small)[0];
const rest = (s) => (SIZES[s.size] || SIZES.small)[1];
// A Mac's notch is as big as it is, whatever the size: the window has room for both sides of it (the date, the time and Notchie), and for the tray below.
const full = (s, notch) => { const k = scale(s); if (aside(s)) return { width: Math.round(PANE.width * k), height: Math.round(PANE.height * k) }; const n = notch || { width: 0, height: 0 }, r = room4(s, notch); return { width: Math.round(Math.max(r.width * k, n.width + 288 * k)), height: Math.round(Math.max(r.height * k, n.height + 390 * k)) }; };
// In the taskbar or beside the Dock, as one of its own. Where that is, bar() says, and main.js keeps it as s.bar.
const widget = (s) => s.style === 'widget';
const BESIDE = 12; // what its panel keeps from the bar and the display's edge
function bar(d, s, os) {
  const w = d.work || d, under = d.y + d.height - w.y - w.height, over = w.y - d.y, facts = s.facts || {};
  const edge = under < 20 && os === 'linux' && over >= 20 ? 'top' : 'bottom', size = Math.min(120, edge === 'top' ? over : under >= 20 ? under : os === 'mac' ? 72 : 48);
  const W = Math.min(d.width, Math.round(room4(s).width * scale(s))), half = d.width / 2;
  // from: the side of it that stays where it is, `at` from the display's left
  let from, at;
  if (s.widgetAt === 'manual') { at = d.width * s.widgetX / 100; from = at > half ? 'right' : 'left'; } else {
    const right = s.widgetAt === 'right' || (os === 'win' && facts.left);
    if (facts.dock) [from, at] = right ? ['left', half + facts.dock / 2 + 10] : ['right', half - facts.dock / 2 - 10];
    else [from, at] = right ? ['right', d.width - (os === 'win' ? 250 : BESIDE)] : ['left', facts.widgets ? 180 : 8];
  }
  at = Math.min(d.width - 4, Math.max(4, Math.round(at)));
  const x = Math.min(d.width - W, Math.max(0, from === 'left' ? at - BESIDE : at + BESIDE - W));
  return { edge, size, place: `${edge}-${from}`, x, width: W, side: from === 'left' ? at - x : x + W - at };
}
// At the left or right edge, not in a corner of it.
const aside = (s) => !widget(s) && ['left', 'right'].includes(place(s));
// The corner or side its shapes grow from. Put somewhere by hand, that is the one nearest.
const place = (s) => {
  if (widget(s)) return s.bar ? s.bar.place : 'bottom-left';
  if (s.place !== 'manual') return PLACES.includes(s.place) ? s.place : 'top';
  if (s.atY > 12 && s.atY < 88 && (s.atX <= 0.5 || s.atX >= 99.5)) return s.atX < 50 ? 'left' : 'right';
  const side = s.atX < 100 / 3 ? '-left' : s.atX > 200 / 3 ? '-right' : '';
  return `${s.atY < 50 ? 'top' : 'bottom'}${side}`;
};
const off = (s) => (aside(s) ? s.place !== 'manual' && !!s.moveX : s.place === 'manual' ? s.atY > 0 && s.atY < 100 : s.moveY > 0); // away from the edge

// The part of the display it may be in: beside the taskbar and docks, or over them. Over a menu bar or a panel at the top it always is.
function area(d, s, os) {
  const w = (s.taskbar !== 'over' && d.work) || d, y = os === 'win' ? w.y : d.y;
  return { x: w.x, y, width: w.width, height: w.y + w.height - y };
}
// Its whole window on that display → {x, y, width, height, place, plain}. All of the open tray stays on the display. plain: right at
// the display's own edge, where TwinDesk keeps it by itself as displays change.
function spot(d, s, notch, os) {
  if (widget(s)) {
    const b = s.bar || bar(d, s, os), height = Math.min(d.height, b.size + BESIDE + Math.round(room4(s).height * scale(s)));
    return { x: d.x + b.x, y: b.edge === 'top' ? d.y : d.y + d.height - height, width: b.width, height, place: b.place, plain: false, mid: null, flat: {}, back: '' };
  }
  const f = full(s, notch), a = area(d, s, os), at = place(s), left = at.endsWith('left'), right = at.endsWith('right'), top = at.startsWith('top');
  f.width = Math.min(f.width, a.width); // set very wide, on a narrow display
  const free = Math.max(0, a.width - f.width), deep = Math.max(0, a.height - f.height);
  let x, y, mid = null;
  if (aside(s)) { // round its own middle, as far as the display lets it
    f.height = Math.min(f.height, a.height);
    const c = s.place === 'manual' ? a.y + a.height * s.atY / 100 : a.y + a.height / 2 + (s.moveY || 0);
    x = (left ? a.x : a.x + free) + (s.place === 'manual' ? 0 : s.moveX || 0); y = c - f.height / 2;
    mid = c - Math.min(a.y + a.height - f.height, Math.max(a.y, y));
  } else if (s.place === 'manual') {
    const px = a.x + a.width * s.atX / 100, py = a.y + a.height * s.atY / 100;
    x = left ? px : right ? px - f.width : px - f.width / 2; y = top ? py : py - f.height;
  } else {
    x = (left ? a.x : right ? a.x + free : d.x + (d.width - f.width) / 2) + (s.moveX || 0);
    y = top ? a.y + (s.moveY || 0) : a.y + a.height - f.height - (s.moveY || 0);
  }
  x = Math.round(Math.min(a.x + free, Math.max(a.x, x))); y = Math.round(Math.min(a.y + deep, Math.max(a.y, y)));
  const plain = x === Math.round(left ? d.x : right ? d.x + d.width - f.width : d.x + (d.width - f.width) / 2) && y === Math.round(top ? d.y : d.y + d.height - f.height);
  // What it touches: there it is flat; and the display's own edge among them, where the pointer can wait for it when it is put away.
  const flat = { left: x <= a.x + 1 && left, right: x + f.width >= a.x + a.width - 1 && right, top: y <= a.y + 1 && top && !aside(s), bottom: y + f.height >= a.y + a.height - 1 && at.startsWith('bottom') };
  const own = { left: flat.left && x <= d.x + 1, right: flat.right && x + f.width >= d.x + d.width - 1, top: flat.top && y <= d.y + 1, bottom: flat.bottom && y + f.height >= d.y + d.height - 1 };
  const back = aside(s) ? at : !own.top && !own.bottom ? (own.left ? 'left' : own.right ? 'right' : '') : '';
  return { x, y, width: f.width, height: f.height, place: at, plain, mid, flat, back };
}
// How far it can be moved from where it is put: {x: [least, most], y: [0, most]}.
function room(d, s, notch, os) {
  const f = full(s, notch), a = area(d, s, os), free = Math.max(0, a.width - f.width), at = place(s);
  const mid = d.x + (d.width - f.width) / 2;
  if (aside(s)) return { x: at === 'left' ? [0, free] : [-free, 0], y: [-Math.floor(a.height / 2) + 20, Math.floor(a.height / 2) - 20] };
  return { x: at.endsWith('left') ? [0, free] : at.endsWith('right') ? [-free, 0] : [Math.ceil(a.x - mid), Math.floor(a.x + free - mid)], y: [0, Math.max(0, a.height - f.height)] };
}
const SNAP = 14; // this near an edge or the middle, it is there
// Let go of at r, its closed shape on the display ({x, y, width, height}; gap: what it keeps from its window's edge) → {atX, atY}.
function dropped(d, s, r, gap, os) {
  const a = area(d, s, os), cx = (r.x + r.width / 2 - a.x) / a.width, cy = (r.y + r.height / 2 - a.y) / a.height;
  let x = cx < 1 / 3 ? r.x - gap - a.x : cx > 2 / 3 ? r.x + r.width + gap - a.x : cx * a.width, y = cy < 0.5 ? r.y - gap - a.y : r.y + r.height + gap - a.y;
  // At a side, but not in its corner: there its middle counts.
  if ((x < SNAP || x > a.width - SNAP) && cy > 0.12 && cy < 0.88) { x = x < SNAP ? 0 : a.width; y = cy * a.height; return { atX: x ? 100 : 0, atY: Math.round(cy * 1000) / 10 }; }
  for (const at of [0, a.width / 2, a.width]) if (Math.abs(x - at) < SNAP) x = at;
  for (const at of [0, a.height]) if (Math.abs(y - at) < SNAP) y = at;
  const part = (v, all) => Math.round(Math.min(1, Math.max(0, v / all)) * 1000) / 10;
  return { atX: part(x, a.width), atY: part(y, a.height) };
}
// Where it is now, for the hand to go on from there.
function here(d, s, notch, os) {
  const p = spot(d, s, notch, os), a = area(d, s, os);
  if (p.mid !== null) return { atX: p.place === 'left' ? 0 : 100, atY: Math.round(Math.min(87, Math.max(13, (p.y + p.mid - a.y) / a.height * 100)) * 10) / 10 };
  const x = p.place.endsWith('left') ? p.x : p.place.endsWith('right') ? p.x + p.width : p.x + p.width / 2, y = p.place.startsWith('top') ? p.y : p.y + p.height;
  return { atX: Math.round((x - a.x) / a.width * 1000) / 10, atY: Math.round((y - a.y) / a.height * 1000) / 10 };
}

// A Mac's own notch, when Notchie is at the top middle of that display: the notch shape sits round it, any other under it.
const notchOf = (display, s) => (!widget(s) && place(s) === 'top' && s.place !== 'manual' && !s.moveX && !off(s) && display && display.notch && display.notch.width > 0 ? { width: display.notch.width, height: display.notch.height } : null);

// Away from the edge a notch has nothing to hang from: an island.
const styleOf = (s, notch) => (widget(s) ? 'widget' : s.style === 'auto' ? (notch ? 'notch' : 'island') : s.style === 'notch' && off(s) ? 'island' : s.style);

// The display it is on: the one picked, else the main one.
const displayOf = (list, s) => list.find((d) => d.id === s.display) || list.find((d) => d.primary) || list[0] || null;

// {w, h}, what is there from its edge, in the page's px → {x, y, width, height} of the whole window.
// win: what spot() said of the window, for the sides.
function cut(s, r, notch, win) {
  const k = scale(s), f = win || full(s, notch), at = place(s);
  const width = Math.max(1, Math.min(f.width, Math.ceil(r.w * k))), height = Math.max(1, Math.min(f.height, Math.ceil(r.h * k)));
  const x = at.endsWith('left') ? 0 : at.endsWith('right') ? f.width - width : Math.round((f.width - width) / 2);
  const y = win && win.mid !== null ? Math.round(Math.min(f.height - height, Math.max(0, win.mid - height / 2))) : at.startsWith('bottom') ? f.height - height : 0;
  return { x, y, width, height };
}

// The same place, f times as large: larger text in the system's settings makes a Wayland window that much larger than it was asked to
// be (f: what it is drawn at, over the display's own scale). It grows from the edge or corner it is at, and stays on the display.
function grown(r, at, f, d) {
  return sized(r, at, r.width * f, r.height * f, d);
}
// The same place, this wide and high.
function sized(r, at, w, h, d) {
  const width = Math.round(w), height = Math.round(h), mid = ['left', 'right'].includes(at);
  let x = at.endsWith('left') ? r.x : at.endsWith('right') ? r.x + r.width - width : r.x + (r.width - width) / 2, y = mid ? r.y + (r.height - height) / 2 : at.startsWith('bottom') ? r.y + r.height - height : r.y;
  if (d) { x = Math.max(d.x, Math.min(d.x + d.width - width, x)); y = Math.max(d.y, Math.min(d.y + d.height - height, y)); }
  return { x: Math.round(x), y: Math.round(y), width, height };
}

module.exports = { grown, sized, FULL, PANE, BESIDE, aside, widget, bar, PLACES, SIZES, scale, rest, full, place, notchOf, styleOf, displayOf, cut, area, spot, room, dropped, here };
