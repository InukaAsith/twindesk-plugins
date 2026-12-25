// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Where Notchie's window is, and how big: one window with room for the open tray, at an edge of the display. What shows of
// it is cut out of it (win.shape), so nothing is moved or sized while it animates. A Mac has no cut: there it is sized.
'use strict';

// [all of it, the resting shape once more]: the small ones shrink most where they always show, and stay readable open.
const SIZES = { micro: [0.68, 0.66], mini: [0.76, 0.82], small: [0.86, 1], normal: [1, 1], large: [1.18, 1] };
const FULL = { width: 588, height: 350 }; // the tray (560 for notifications), the gap to the edge and a little for a bounce
const PLACES = ['top-left', 'top', 'top-right', 'bottom-left', 'bottom', 'bottom-right'];

const scale = (s) => (SIZES[s.size] || SIZES.small)[0];
const rest = (s) => (SIZES[s.size] || SIZES.small)[1];
// A Mac's notch is as big as it is, whatever the size: the window has room for both sides of it (the date, the time and Notchie), and for the tray below.
const full = (s, notch) => { const k = scale(s), n = notch || { width: 0, height: 0 }; return { width: Math.round(Math.max(FULL.width * k, n.width + 288 * k)), height: Math.round(Math.max(FULL.height * k, n.height + 300 * k)) }; };
const place = (s) => (PLACES.includes(s.place) ? s.place : 'top');

// A Mac's own notch, when Notchie is at the top middle of that display: the notch shape sits round it, any other under it.
const notchOf = (display, s) => (place(s) === 'top' && display && display.notch && display.notch.width > 0 ? { width: display.notch.width, height: display.notch.height } : null);

const styleOf = (s, notch) => (s.style === 'auto' ? (notch ? 'notch' : 'island') : s.style);

// The display it is on: the one picked, else the main one.
const displayOf = (list, s) => list.find((d) => d.id === s.display) || list.find((d) => d.primary) || list[0] || null;

// {w, h}, what is there from its edge, in the page's px → {x, y, width, height} of the whole window.
function cut(s, r, notch) {
  const k = scale(s), f = full(s, notch), at = place(s);
  const width = Math.max(1, Math.min(f.width, Math.ceil(r.w * k))), height = Math.max(1, Math.min(f.height, Math.ceil(r.h * k)));
  const x = at.endsWith('left') ? 0 : at.endsWith('right') ? f.width - width : Math.round((f.width - width) / 2);
  return { x, y: at.startsWith('bottom') ? f.height - height : 0, width, height };
}

module.exports = { FULL, PLACES, SIZES, scale, rest, full, place, notchOf, styleOf, displayOf, cut };
