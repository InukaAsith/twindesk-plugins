// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What the menu's pages are drawn with where there is no page (lib/menu.js): texts, icons, buttons, sliders and lists that scroll, and
// what a click, a pull or the wheel does where they are. In the page's points, from the menu's left top corner.
//   const k = new Kit(menu, of); k.text('Hi', x, y, w, h, 13, k.fg); k.button('key', x, y, w, h, () => {}, (over) => …)   k.items, k.hits
'use strict';

const { sign, hsl } = require('../signs.js');

const FILLED = new Set(['play', 'pause', 'next', 'prev']);
const BODY = 13, LINE = 17.55, SUB = 16.2; // the page's text, its line, and the line of a small one
const picture = (url) => /^data:image\/(png|jpe?g|webp)/.test(url || '');
const channels = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const hex = (l) => `#${l.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('')}`;
const mixed = (a, b, k) => { const [x, y] = [channels(a), channels(b)]; return hex(x.map((n, i) => n * k + y[i] * (1 - k))); };
const lit = (c) => (/^#.{6}$/.test(c) ? hex(channels(c).map((n) => n * 1.18)) : c); // pointed at

// Broken between words into as many lines, or anywhere where one is too long or there are none; the last is cut with … as it is drawn.
function wrap(x, s, wide, size, weight, most) {
  const out = [], wordy = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|[^\s\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]+|\s/g;
  for (const part of s) {
    const all = part.replace(/[^\S\n]+/g, ' ');
    if (out.length >= most) break;
    if (all.length < 200 && x.wide(all, size, weight) <= wide) { out.push(all.trim()); continue; }
    const words = all.match(wordy) || [], gap = x.wide('n n', size, weight) - x.wide('nn', size, weight);
    let line = '', at = 0, used = 0;
    const next = () => { out.push(line.trim()); line = ''; at = 0; };
    for (const word of words) {
      if (out.length === most - 1 && at > wide) break; // (the last line takes what is left)
      let w = word === ' ' ? gap : x.wide(word, size, weight), rest = word;
      if (word !== ' ' && at + w > wide + 0.01) {
        if (out.length === most - 1) { line += all.slice(used).trim(); used = all.length; break; }
        if (line.trim()) next();
        while (w > wide && out.length < most - 1) { // longer than a line is
          let n = Math.max(1, Math.floor(rest.length * wide / w));
          while (n > 1 && x.wide(rest.slice(0, n), size, weight) > wide) n--;
          line = rest.slice(0, n); next(); rest = rest.slice(n); w = x.wide(rest, size, weight);
        }
      }
      if (word === ' ' && !line) { used += word.length; continue; }
      line += rest; at += w; used += word.length;
    }
    if (line.trim() || !words.length) next();
  }
  return out.slice(0, most);
}

class Kit {
  // menu: {isle, hover, down, slid, scrolls, accent}; of: what the Island draws with (its of()).
  constructor(menu, of) {
    const { isle } = menu;
    const { place } = isle.L;
    this.loose = { align: /left$|right$/.test(place) ? 'left' : 'middle' }; // as the page has the words that nothing else places
    Object.assign(this, { menu, of, x: isle, L: isle.L, items: [], hits: [], wheels: [], clip: null, fg: of.fg, soft: of.soft, key: of.key, line: of.line, accent: menu.accent, pale: of.pale });
  }
  wide(s, size = BODY, weight = 400, even) { return this.x.wide(s, size, weight, even); }
  add(...l) { this.items.push(...l); return this; }
  box(x, y, w, h, round, fill, more) { return this.add({ box: [x, y, w, h], round, fill, ...more }); }
  // A line around it, inside its edge.
  rim(x, y, w, h, round, stroke, width = 1.5) { return this.add({ box: [x + width / 2, y + width / 2, w - width, h - width], round: Math.max(0, round - width / 2), stroke, width }); }
  text(s, x, y, w, h, size, fill, more = {}) {
    if (!s || w <= 0) return this;
    // What fits has a little room over: drawn smaller than it was measured, its letters can be a hair wider, and it would end in an ….
    const tw = this.wide(String(s), size, more.weight || 400, more.even), room = tw <= w + 0.6 ? tw * 0.08 + 2 : 0;
    return this.add({ text: String(s), box: [x - (more.align === 'middle' ? room / 2 : more.align === 'right' ? room : 0), y, w + room, h], size, weight: 400, fill, ...more });
  }
  icon(name, x, y, size, colour) { return this.add(this.of.icon(name, x, y, size, colour, FILLED.has(name))); }
  // In the middle of a box.
  mid(name, x, y, w, h, size, colour) { return this.icon(name, x + (w - size) / 2, y + (h - size) / 2, size, colour); }
  lines(s, wide, size, weight = 400, most = 1000) { return wrap(this.x, String(s || '').split('\n'), wide, size, weight, most); }
  flat(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  para(l, x, y, w, high, size, fill, more) { l.forEach((s, i) => this.text(s, x, y + i * high, w, high, size, fill, more)); return l.length * high; }
  // Drawn apart: [items]
  apart(draw) { const had = this.items; this.items = []; draw(); const got = this.items; this.items = had; return got; }

  over(key) { return this.menu.hover === key; }
  // Something of it is there for the pointer. go: a click; more: {drag, slide, right, opens}
  hit(key, x, y, w, h, go, more) {
    let [l, t, r, d] = [x, y, x + w, y + h];
    if (this.clip) { const [cl, ct, cr, cd] = this.clip; l = Math.max(l, cl); t = Math.max(t, ct); r = Math.min(r, cr); d = Math.min(d, cd); }
    if (r - l > 0.5 && d - t > 0.5) this.hits.push({ key, box: [l, t, r - l, d - t], go, ...more });
  }
  // A button gives a little while it is held. draw(is the pointer on it)
  button(key, x, y, w, h, go, draw, more) {
    const s = this.menu.down === key ? 0.93 : 1, l = this.apart(() => draw(this.over(key)));
    if (s < 1) this.add({ in: l, at: [s, 0, 0, s, (x + w / 2) * (1 - s), (y + h / 2) * (1 - s)] }); else this.add(...l);
    this.hit(key, x, y, w, h, go, more);
  }
  // A round one with an icon.
  round(key, name, x, y, d, size, colour, go, { back = '', hover = '', on = colour, more } = {}) {
    this.button(key, x, y, d, d, go, (over) => { const fill = over && hover ? hover : back; if (fill) this.add({ circle: [x + d / 2, y + d / 2, d / 2], fill }); this.mid(name, x, y, d, d, size, over ? on : colour); }, more);
  }
  // A pill with words, as the page's .btn. → how wide
  pillWide(label, icon, even) { return 24 + (label ? this.wide(label, 12, 600, even) : 0) + (icon ? 15 : 0) + (icon && label ? 6 : 0); }
  pill(key, label, cls, x, y, go, { icon = '', high = 28, even = false, w = this.pillWide(label, icon, even), dead = false, fill, ink, tail, pad = 12 } = {}) {
    const [back, fore] = { go: [this.accent, '#0b0b0d'], no: ['#ff5a52', '#ffffff'], yes: ['#37c871', '#06250f'] }[cls] || [this.key, this.fg];
    const draw = (over) => {
      this.box(x, y, w, high, high / 2, over && !dead ? lit(fill || back) : fill || back);
      let at = x + pad;
      if (icon) { this.icon(icon, at, y + (high - 15) / 2, 15, ink || fore); at += 21; }
      this.text(label, at, y, Math.max(1, w - (at - x) - pad + 1), high, 12, ink || fore, { weight: 600, even });
      if (tail) tail(at + this.wide(label, 12, 600) + 6);
    };
    if (dead) draw(false); else this.button(key, x, y, w, high, go, draw);
    return w;
  }
  // Several from the left, 6 apart; those that are false are left out: [key, label, cls, go, more]. → where the next one would be
  pills(l, x, y) { for (const p of l) if (p) x += this.pill(p[0], p[1], p[2], x, y, p[3], p[4]) + 6; return x; }

  // A slider, its line in the middle of h. set(0–1, is it let go)
  slider(key, x, y, w, h, value, set, { on = this.fg } = {}) {
    const { slid } = this.menu, v = Math.min(1, Math.max(0, slid && slid.key === key ? slid.v : value || 0)), over = this.over(key) || this.menu.down === key, at = x + 6.5 + v * (w - 13), mid = y + h / 2;
    this.box(x, mid - 2.5, w, 5, 2.5, this.key);
    if (v > 0) this.add({ in: [{ box: [x, mid - 2.5, w * v, 5], fill: on }], clip: { box: [x, mid - 2.5, w, 5], round: 2.5 } });
    if (over) this.add({ circle: [at, mid, 6.5], fill: this.fg });
    this.hit(key, x, mid - 8, w, 16, null, { slide: (px) => Math.min(1, Math.max(0, (px - x - 6.5) / (w - 13))), set, value: v });
  }
  cut(x, y, w, h, draw) { const had = this.clip; this.clip = had ? [Math.max(had[0], x), Math.max(had[1], y), Math.min(had[2], x + w), Math.min(had[3], y + h)] : [x, y, x + w, y + h]; const l = this.apart(draw); this.clip = had; this.add({ in: l, clip: { box: [x, y, w, h] } }); }
  // What the wheel does there instead of scrolling: for its slider.
  steps(x, y, w, h, key, by = 0) { this.wheels.push({ box: [x, y, w, h], slider: key, by }); }

  // A list that scrolls: draw(where its start is) → how long it is. across: to the side
  scroll(id, x, y, w, h, draw, { across = false, round = 0 } = {}) {
    if (w <= 0 || h <= 0) return;
    const S = this.menu.scrolls, s = S[id] || (S[id] = { at: 0, to: 0, most: 0 }), had = this.clip, hits = this.hits.length, wheels = this.wheels.length, way = across ? w : h;
    this.clip = had ? [Math.max(had[0], x), Math.max(had[1], y), Math.min(had[2], x + w), Math.min(had[3], y + h)] : [x, y, x + w, y + h];
    let long = 0;
    const go = () => this.apart(() => { long = draw((across ? x : y) - s.at); });
    let l = go();
    s.most = Math.max(0, long - way); s.across = across; s.way = way; s.long = long;
    if (s.at > s.most || s.to > s.most) { s.to = Math.min(s.to, s.most); if (s.at > s.most) { s.at = s.most; this.hits.length = hits; this.wheels.length = wheels; l = go(); } }
    this.clip = had;
    if (l.length) this.add({ in: l, clip: { box: [x, y, w, h], round } });
    this.wheels.push({ box: [x, y, w, h], scroll: id });
  }
  // Is a part of a list that high there to be seen at all?
  seen(y, h) { return !this.clip || (y + h > this.clip[1] && y < this.clip[3]); }
  seenX(x, w) { return !this.clip || (x + w > this.clip[0] && x < this.clip[2]); }

  // Cut into narrow pieces at its ends, each a little paler than the one before: as a mask would fade it.
  fade(l, x, y, w, h, from, to, upright) {
    const cut = (a, b, seen) => { if (b > a) this.add({ in: l, clip: { box: upright ? [x, a, w, b - a] : [a, y, b - a, h] }, ...(seen < 1 && { seen }) }); }, [s, e] = upright ? [y, y + h] : [x, x + w], n = Math.max(6, Math.round(Math.max(from, to) / 5));
    for (let i = 0; i < n && from; i++) cut(s + from * i / n, s + from * (i + 1) / n, (i + 0.5) / n);
    cut(s + from, e - to, 1);
    for (let i = 0; i < n && to; i++) cut(e - to + to * i / n, e - to + to * (i + 1) / n, 1 - (i + 0.5) / n);
  }

  // ---- what several pages have ----
  picture(name, url, x, y, n, round) { this.add({ ...this.of.picture(name, url, n, round), at: [1, 0, 0, 1, x, y] }); }
  // An app's own picture, or its sign.
  app(name, app, url, pkg, x, y, n, round, size = n * 0.5647) {
    if (picture(url)) { this.picture(name, url, x, y, n, round); return; }
    const [is, hue] = sign(app, pkg);
    this.signed(is, hue, x, y, n, round, size);
  }
  signed(name, hue, x, y, n, round, size) { this.box(x, y, n, n, round, this.pale ? hsl(hue, 52, 87) : hsl(hue, 34, 31)); this.mid(name, x, y, n, n, size, this.pale ? hsl(hue, 45, 34) : hsl(hue, 78, 86)); }
  // How full a battery is, its right end at r and in the middle of h. → how wide
  cell(level, charging, r, y, h, { size = 11.5, w = 24, high = 11, round = 4, colour = this.soft, weight = 500, left = false } = {}) {
    const s = `${Math.round(level * 100)}%`, words = this.wide(s, size, weight, true), all = w + 5 + (charging ? 9 + 5 : 0) + words, x = left ? r : r - all, mid = y + h / 2;
    this.box(x, mid - high / 2, w, high, round, this.key);
    const part = w * Math.round(level * 100) / 100;
    if (part > 0) this.add({ in: [{ box: [x, mid - high / 2, part, high], round: Math.min(round, part / 2), fill: !charging && level <= 0.2 ? '#ff5a52' : '#37c871' }], clip: { box: [x, mid - high / 2, w, high], round } });
    if (charging) this.icon('bolt', x + w + 3, mid - 5.5, 11, '#ffd84a');
    this.text(s, x + all - words, y, words + 2, h, size, colour, { weight, even: true });
    return all;
  }
  // Nothing there: what it says instead, in the middle.
  none(s, x, y, w, h, colour = this.soft) { const l = this.lines(s, w, BODY); this.para(l, x, y + (h - l.length * LINE) / 2, w, LINE, BODY, colour, { align: 'middle' }); return y + (h + l.length * LINE) / 2; }
  // On and off.
  toggle(x, y, on) { this.box(x, y, 30, 17, 8.5, on ? this.accent : this.key); this.add({ circle: [x + (on ? 21.5 : 8.5), y + 8.5, 6.5], fill: on ? '#0b0b0d' : this.fg }); }
}

module.exports = { Kit, BODY, LINE, SUB, mixed, lit, picture, wrap };
