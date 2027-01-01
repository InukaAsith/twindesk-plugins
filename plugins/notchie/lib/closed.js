// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// How big the closed shape is and what is where on it: put away, its bar at the edge, and at rest. The same as the page has it
// (ui/notch.js: size, spots, reach…), for the window that has no page (lib/island.js). test/closed.js holds the two together.
// x: {L (main.js look()), music, sings (its words are known), stale, focus, going, pend (an icon waits there), titled, turn, w, h (the window, in the page's px)}
'use strict';

const gone = (x) => x.going.length > 0;
const timed = (x) => ['time', 'date'].includes(x.L.clock);
const song = (x) => (x.stale || (x.music && !x.music.playing && timed(x)) ? null : x.music);
const free = (x) => !song(x) && !x.focus && !gone(x);
const rounded = (x) => x.L.clock === 'round' && x.L.style !== 'spot' && x.L.face !== 'none' && free(x);
const clocked = (x) => timed(x) && x.L.style !== 'spot' && free(x);
const dated = (x) => !x.L.aside && clocked(x) && x.L.clock === 'date';
const bare = (x) => !!(song(x) && !x.music.art);
// The line that is sung, beside the cover from one end to the other.
const lined = (x) => !!(x.L.restLyrics && x.L.lyrics && !x.L.private && !x.L.aside && x.L.style !== 'spot' && x.music && x.music.playing && !gone(x) && x.sings);
const shares = (x) => !!(x.L.narrow && x.L.face !== 'none' && song(x) && x.L.right === 'bars' && !gone(x));
const faced = (x) => !shares(x) || !x.music.playing || x.turn;
function sides(x) {
  const face = x.L.face !== 'none', s = !!song(x), mark = gone(x) || (s && (x.L.right === 'pause' || !face)), left = s || !!x.focus || gone(x) || clocked(x);
  const by = !face ? '' : !mark ? 'right' : s ? 'cover' : 'left';
  return { by, wing: by === 'cover' ? 62 : bare(x) && timed(x) ? 56 : by === 'left' && left ? 72 : left && !s ? (clocked(x) ? 56 : 50) : left || face ? 38 : 0 };
}

const RIM = (L) => (L.style === 'notch' ? 12 : 6); // what it keeps from the window's top and bottom, at a side
const asideTop = (x, h) => Math.min(x.h - h - RIM(x.L), Math.max(RIM(x.L), x.L.mid - h / 2));
const gap = (L) => (L.style === 'notch' ? 0 : 6 + L.under);
const besides = (L) => (L.aside ? gap(L) : L.place.endsWith('left') ? (L.flat.left || L.style !== 'notch' ? gap(L) : 12) : L.place.endsWith('right') ? (L.flat.right || L.style !== 'notch' ? gap(L) : 12) : 0);
const calls = (L) => (L.style === 'spot' ? 60 : 110);

// At rest, before the person's own width and height.
function resting(x) {
  const { L } = x, q = L.q, notch = L.style === 'notch', of = (w, h = notch ? 32 : 34, r = notch ? 13 : 17) => [w * q, h * q, r * q];
  if (rounded(x)) return of(notch ? 44 : 34);
  const news = x.pend && !L.aside && !song(x), busy = !free(x) || clocked(x);
  if (clocked(x)) return of(L.aside ? 78 : (dated(x) ? 240 : 142) + (news ? 10 : 0));
  if (L.style === 'spot') return of(36, 36, 18);
  if (L.narrow) return of(song(x) && x.titled ? 196 : busy ? 14 + 2 * sides(x).wing : news ? 80 : 60);
  return of(song(x) ? (x.titled ? 196 : L.face === 'none' ? 84 : 126) : busy ? 128 : L.face === 'none' ? 64 : news ? 84 : 78);
}
function size(x, m) {
  const { L } = x, face = L.face !== 'none';
  if (m === 'away') return L.aside ? [24, 120, 12] : [120, 24, 12];
  if (m === 'bar') return face ? [92, 48, 21] : [84, 22, 11];
  if (lined(x)) return [L.lineWide * L.q, (L.style === 'notch' ? 32 : 34) * L.q * Math.max(1, (L.taller || 100) / 100), (L.style === 'notch' ? 13 : 17) * L.q];
  const at = resting(x), W = (L.wider || 100) / 100, H = (L.taller || 100) / 100;
  if (L.aside) {
    const [w, h, r] = at;
    if (L.style === 'spot' || rounded(x)) return [h, w, r];
    const long = Math.max(44 * L.q, w * W), across = Math.max(24 * L.q, h * H);
    return [across, long, Math.min(across / 2, long / 2, r * across / h)];
  }
  if (L.style === 'spot') return at;
  const least = rounded(x) ? 28 : (clocked(x) ? (dated(x) ? 200 : 118) : free(x) ? 44 : 60) * L.q, w = Math.max(least, at[0] * W), h = Math.max(24 * L.q, at[1] * H);
  return [w, h, Math.min(w / 2, h / 2, at[2] * h / at[1])];
}
// Where the cover and the face are: x, y, scale, seen.
function spots(x, m, w, h) {
  const { L } = x, q = L.q, spot = L.style === 'spot', s = !!song(x), face = L.face === 'none' ? 0 : 1;
  let a = [w / 2 - 20, 4, 0.2, 0], f = [0, h / 2 - 1.5, 0.9, face];
  if (m === 'rest') {
    f = [0, h / 2 - 1.5 * q, 0.9 * q, face];
    if (s) { a = spot ? [5 * q, 5 * q, 26 * q / 84, 1] : [8 * q, (h - 22 * q) / 2, 22 * q / 84, 1]; if (spot) f[3] = 0; }
    if (L.narrow && !spot && (!free(x) || clocked(x))) { const { by, wing } = sides(x); f = [by === 'right' ? w / 2 - wing * q / 2 : -w / 2 + (by === 'cover' ? 46 : wing - 19) * q, h / 2 - 1.5 * q, 0.85 * q, face]; if (!faced(x)) { f[2] = 0.4; f[3] = 0; } }
    if (lined(x)) { f[3] = 0; a = [8 * q, (h - 22 * q) / 2, 22 * q / 84, 1]; }
    if (clocked(x)) f[0] = w / 2 - 21 * q;
    if (x.pend && !L.aside && !lined(x)) {
      if (spot) { f[3] = 0; a[3] = 0; } else if (!s) { if (clocked(x)) f[0] -= 30 * q; else if (free(x)) f[0] = -w / 2 + 25 * q; else if (!L.narrow) f[0] -= 12 * q; } else if (L.narrow) f[3] = 0;
    }
    if (L.aside && !spot) {
      f = [0, (clocked(x) ? h - 23 * q : x.pend && !s ? h / 2 - 12 * q : h / 2) - 1.5 * q, 0.9 * q, x.pend && (clocked(x) || s) ? 0 : f[3]];
      if (s) a = [(w - 22 * q) / 2, 8 * q, 22 * q / 84, 1];
    }
  }
  if (m === 'bar') f = [0, 18, 0.95, face];
  if (m === 'away') f[3] = 0;
  if (x.music && !x.music.art) a[3] = 0;
  return [a, f];
}
// What the pointer finds of it, from the edge: the gap too, so the very edge of the screen counts.
function reach(x, m, as = size(x, m)) {
  const { L } = x, [w, h] = as;
  if (m === 'away') return L.aside || L.back ? { w: 3, h: calls(L) } : { w: calls(L), h: 3 };
  if (L.aside) return { w: w + gap(L), h: h + 2 * RIM(L) };
  const ear = L.style === 'notch' ? 12 : 0, middle = !/left$|right$/.test(L.place);
  return { w: middle ? w + 2 * ear : w + besides(L) + ear, h: Math.max(h + gap(L), m === 'bar' && L.back ? calls(L) : 0) };
}

// The liveliest colour of a cover, light enough for the dark, as the page finds it (ui/notch.js colours()): of a small picture's pixels,
// blue, green, red and how solid. '' with none.
function lively(d) {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i + 3 < d.length; i += 4) {
    const r = d[i + 2], g = d[i + 1], b = d[i], hi = Math.max(r, g, b), lo = Math.min(r, g, b), by = hi - lo;
    if (by < 28 || hi < 50) continue;
    const hue = ((hi === r ? ((g - b) / by + 6) % 6 : hi === g ? (b - r) / by + 2 : (r - g) / by + 4) * 60 + 15) % 360, weight = (by / 255) ** 1.5 * (hi / 255), x = bins[Math.floor(hue / 30)];
    x[0] += weight; x[1] += r * weight; x[2] += g * weight; x[3] += b * weight;
  }
  const top = bins.sort((a, b) => b[0] - a[0])[0];
  if (top[0] <= 0.6) return '';
  const best = top.slice(1).map((x) => x / top[0]), up = Math.max(1, 225 / Math.max(...best));
  return `#${best.map((x) => Math.round(Math.min(255, x * up)).toString(16).padStart(2, '0')).join('')}`;
}

module.exports = { lined, lively, song, free, bare, shares, faced, timed, clocked, dated, rounded, size, spots, reach, gap, besides, calls, asideTop, RIM };
