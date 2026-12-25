// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Where Notchie's window is, and how big: one window with room for the open tray, at an edge of the display. What shows of
// it is cut out of it (win.shape), so nothing is moved or sized while it animates. A Mac has no cut: there it is sized.
'use strict';

// [all of it, the resting shape once more]: the small ones shrink most where they always show, and stay readable open.
const SIZES = { micro: [0.68, 0.66], mini: [0.76, 0.82], small: [0.86, 1], normal: [1, 1], large: [1.18, 1] };
const FULL = { width: 588, height: 436 }; // the tray (560 × 410 for one device), the gap to the edge and a little for a bounce
const PLACES = ['top-left', 'top', 'top-right', 'bottom-left', 'bottom', 'bottom-right'];

const scale = (s) => (SIZES[s.size] || SIZES.small)[0];
const rest = (s) => (SIZES[s.size] || SIZES.small)[1];
// A Mac's notch is as big as it is, whatever the size: the window has room for both sides of it (the date, the time and Notchie), and for the tray below.
const full = (s, notch) => { const k = scale(s), n = notch || { width: 0, height: 0 }; return { width: Math.round(Math.max(FULL.width * k, n.width + 288 * k)), height: Math.round(Math.max(FULL.height * k, n.height + 390 * k)) }; };
// The corner or side its shapes grow from. Put somewhere by hand, that is the one nearest.
const place = (s) => {
  if (s.place !== 'manual') return PLACES.includes(s.place) ? s.place : 'top';
  const side = s.atX < 100 / 3 ? '-left' : s.atX > 200 / 3 ? '-right' : '';
  return `${s.atY < 50 ? 'top' : 'bottom'}${side}`;
};
const off = (s) => (s.place === 'manual' ? s.atY > 0 && s.atY < 100 : s.moveY > 0); // away from the edge

// The part of the display it may be in: beside the taskbar and docks, or over them. Over a menu bar or a panel at the top it always is.
function area(d, s, os) {
  const w = (s.taskbar !== 'over' && d.work) || d, y = os === 'win' ? w.y : d.y;
  return { x: w.x, y, width: w.width, height: w.y + w.height - y };
}
// Its whole window on that display → {x, y, width, height, place, plain}. All of the open tray stays on the display. plain: right at
// the display's own edge, where TwinDesk keeps it by itself as displays change.
function spot(d, s, notch, os) {
  const f = full(s, notch), a = area(d, s, os), at = place(s), left = at.endsWith('left'), right = at.endsWith('right'), top = at.startsWith('top');
  const free = Math.max(0, a.width - f.width), deep = Math.max(0, a.height - f.height);
  let x, y;
  if (s.place === 'manual') {
    const px = a.x + a.width * s.atX / 100, py = a.y + a.height * s.atY / 100;
    x = left ? px : right ? px - f.width : px - f.width / 2; y = top ? py : py - f.height;
  } else {
    x = (left ? a.x : right ? a.x + free : d.x + (d.width - f.width) / 2) + (s.moveX || 0);
    y = top ? a.y + (s.moveY || 0) : a.y + a.height - f.height - (s.moveY || 0);
  }
  x = Math.round(Math.min(a.x + free, Math.max(a.x, x))); y = Math.round(Math.min(a.y + deep, Math.max(a.y, y)));
  const plain = x === Math.round(left ? d.x : right ? d.x + d.width - f.width : d.x + (d.width - f.width) / 2) && y === Math.round(top ? d.y : d.y + d.height - f.height);
  return { x, y, width: f.width, height: f.height, place: at, plain };
}
// How far it can be moved from where it is put: {x: [least, most], y: [0, most]}.
function room(d, s, notch, os) {
  const f = full(s, notch), a = area(d, s, os), free = Math.max(0, a.width - f.width), at = place(s);
  const mid = d.x + (d.width - f.width) / 2;
  return { x: at.endsWith('left') ? [0, free] : at.endsWith('right') ? [-free, 0] : [Math.ceil(a.x - mid), Math.floor(a.x + free - mid)], y: [0, Math.max(0, a.height - f.height)] };
}
const SNAP = 14; // this near an edge or the middle, it is there
// Let go of at r, its closed shape on the display ({x, y, width, height}; gap: what it keeps from its window's edge) → {atX, atY}.
function dropped(d, s, r, gap, os) {
  const a = area(d, s, os), cx = (r.x + r.width / 2 - a.x) / a.width, cy = (r.y + r.height / 2 - a.y) / a.height;
  let x = cx < 1 / 3 ? r.x - gap - a.x : cx > 2 / 3 ? r.x + r.width + gap - a.x : cx * a.width, y = cy < 0.5 ? r.y - gap - a.y : r.y + r.height + gap - a.y;
  for (const at of [0, a.width / 2, a.width]) if (Math.abs(x - at) < SNAP) x = at;
  for (const at of [0, a.height]) if (Math.abs(y - at) < SNAP) y = at;
  const part = (v, all) => Math.round(Math.min(1, Math.max(0, v / all)) * 1000) / 10;
  return { atX: part(x, a.width), atY: part(y, a.height) };
}
// Where it is now, for the hand to go on from there.
function here(d, s, notch, os) {
  const p = spot(d, s, notch, os), a = area(d, s, os);
  const x = p.place.endsWith('left') ? p.x : p.place.endsWith('right') ? p.x + p.width : p.x + p.width / 2, y = p.place.startsWith('top') ? p.y : p.y + p.height;
  return { atX: Math.round((x - a.x) / a.width * 1000) / 10, atY: Math.round((y - a.y) / a.height * 1000) / 10 };
}

// A Mac's own notch, when Notchie is at the top middle of that display: the notch shape sits round it, any other under it.
const notchOf = (display, s) => (place(s) === 'top' && s.place !== 'manual' && !s.moveX && !off(s) && display && display.notch && display.notch.width > 0 ? { width: display.notch.width, height: display.notch.height } : null);

// Away from the edge a notch has nothing to hang from: an island.
const styleOf = (s, notch) => (s.style === 'auto' ? (notch ? 'notch' : 'island') : s.style === 'notch' && off(s) ? 'island' : s.style);

// The display it is on: the one picked, else the main one.
const displayOf = (list, s) => list.find((d) => d.id === s.display) || list.find((d) => d.primary) || list[0] || null;

// {w, h}, what is there from its edge, in the page's px → {x, y, width, height} of the whole window.
function cut(s, r, notch) {
  const k = scale(s), f = full(s, notch), at = place(s);
  const width = Math.max(1, Math.min(f.width, Math.ceil(r.w * k))), height = Math.max(1, Math.min(f.height, Math.ceil(r.h * k)));
  const x = at.endsWith('left') ? 0 : at.endsWith('right') ? f.width - width : Math.round((f.width - width) / 2);
  return { x, y: at.startsWith('bottom') ? f.height - height : 0, width, height };
}

module.exports = { FULL, PLACES, SIZES, scale, rest, full, place, notchOf, styleOf, displayOf, cut, area, spot, room, dropped, here };
