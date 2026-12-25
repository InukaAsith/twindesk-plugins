// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// Finding and ranking. An entry's text is folded once, when it comes in; a key press then only looks through strings.
// In the window it's window.PaletteSearch, in the tests a module.
//   prep(entry)            entry with what is searched beside it
//   split(text)            {kinds, q}: a prefix such as "@" narrows to its kinds
//   find(entries, text, {now, max}) → the best entries, best first
//   home(entries, now)     what is shown before anything is typed: [{title, items}]
'use strict';

(function (root) {
  // The prefixes and the kinds of entry each one keeps.
  const PREFIX = {
    '>': ['action', 'device', 'layout'],
    '@': ['person'],
    '#': ['setting', 'page'],
    '/': ['program', 'app'],
    '?': ['file'],
    ';': ['clip'],
    '!': ['notif'],
  };
  // At the same match, what is more often meant comes first.
  const KIND = { action: 3, device: 3, person: 2, app: 2, page: 2, program: 3, layout: 1, setting: 1, notif: 0, clip: -2, file: -4 };
  const LETTERS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };
  const DAY = 86400000;

  // Lower case, accents gone, everything that isn't a letter or a digit a space.
  const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[ßæœøłđðþı]/g, (c) => LETTERS[c]).replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  function prep(e) {
    e.a = ` ${fold(e.t)}`;
    e.b = ` ${fold([e.s, e.g, e.k].filter(Boolean).join(' '))}`;
    e.ini = e.a.split(' ').map((w) => w.charAt(0)).join('');
    return e;
  }

  // The letters of tok in this order, close together, from the start of a word → 0 to 8.
  function loose(a, tok) {
    let best = 0;
    for (let from = a.indexOf(` ${tok.charAt(0)}`); from >= 0; from = a.indexOf(` ${tok.charAt(0)}`, from + 1)) {
      let at = from + 1;
      let ok = true;
      for (let i = 1; i < tok.length; i++) { at = a.indexOf(tok.charAt(i), at + 1); if (at < 0) { ok = false; break; } }
      if (!ok) break; // nothing further on can have them either
      const extra = at - from - tok.length;
      if (extra <= tok.length * 2) best = Math.max(best, 8 - (3 * extra) / tok.length);
    }
    return best;
  }

  // One word of the search in one entry → 0 (not there) to 33.
  function word(e, tok) {
    const w = e.a.indexOf(` ${tok}`);
    if (w >= 0) {
      const end = e.a.charAt(w + 1 + tok.length);
      return (end === '' || end === ' ' ? 30 : 24) + (w === 0 ? 3 : 0);
    }
    if (tok.length >= 2 || tok > '~') { if (e.a.includes(tok)) return 12; }
    if (tok.length >= 2 && e.ini.startsWith(tok)) return 16;
    if (e.b.includes(` ${tok}`)) return 10;
    if (tok.length < 3) return 0;
    return e.b.includes(tok) ? 5 : loose(e.a, tok);
  }

  // One letter wrong, missing, too many, or two swapped.
  function near(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a.charAt(i) === b.charAt(i)) i++;
    if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
    if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
    return a.slice(i + 1) === b.slice(i + 1) || (a.charAt(i) === b.charAt(i + 1) && a.charAt(i + 1) === b.charAt(i) && a.slice(i + 2) === b.slice(i + 2));
  }
  const mistyped = (e, tok) => (tok.length >= 4 && e.a.split(' ').some((w) => near(w, tok) || (w.length > tok.length && near(w.slice(0, tok.length), tok))) ? 6 : 0);

  // What was used often and lately: up to 14, half of it gone in two weeks.
  const usage = (e, now) => (e.n ? Math.min(14, 5 * Math.log2(1 + e.n)) * 0.5 ** (Math.max(0, now - e.at) / (14 * DAY)) : 0) + (e.fav ? 8 : 0);

  // "screenshots", "downloads invoice" → {what, rest, many}: the newest files there. many: files are surely meant, where
  // "screenshot" may as well be the action.
  function recent(text) {
    const m = /^\??\s*(screen ?shot|download)(s?)(?:\s+(.*))?$/i.exec(String(text || '').trim());
    return m ? { what: /^d/i.test(m[1]) ? 'downloads' : 'screenshots', rest: fold(m[3]), many: !!(m[2] || m[3]) } : null;
  }

  function split(text) {
    const s = String(text || '').trimStart();
    const kinds = Object.hasOwn(PREFIX, s.charAt(0)) ? PREFIX[s.charAt(0)] : null;
    return { kinds, q: fold(kinds ? s.slice(1) : s) };
  }

  function find(entries, text, { now = Date.now(), max = 60 } = {}) {
    const { kinds, q } = split(text);
    const pool = kinds ? entries.filter((e) => kinds.includes(e.kind)) : entries;
    if (!q) return kinds ? pool.map((e, i) => ({ e, i, s: usage(e, now) })).sort((x, y) => y.s - x.s || x.i - y.i).slice(0, max).map((x) => x.e) : [];
    const toks = [...new Set(q.split(' '))].slice(0, 8);
    const pass = (score) => {
      const out = [];
      for (let i = 0; i < pool.length; i++) {
        const e = pool[i];
        let s = 0;
        for (const tok of toks) { const x = score(e, tok); if (!x) { s = -1; break; } s += x; }
        if (s < 0) continue;
        s /= toks.length;
        if (e.a.startsWith(` ${q}`)) s += e.a.length === q.length + 1 ? 24 : 14; else if (toks.length > 1 && e.a.includes(q)) s += 6;
        out.push({ e, i, s: s + (KIND[e.kind] || 0) + usage(e, now) - Math.min(4, e.a.length / 20) - (e.off ? 12 : 0) });
      }
      return out;
    };
    let hits = pass(word);
    if (!hits.length) hits = pass((e, tok) => word(e, tok) || mistyped(e, tok));
    return hits.sort((x, y) => y.s - x.s || x.i - y.i).slice(0, max).map((x) => x.e);
  }

  function home(entries, now = Date.now()) {
    const pinned = entries.filter((e) => e.fav).sort((x, y) => x.fav - y.fav);
    const recent = entries.filter((e) => e.n && !e.fav).sort((x, y) => y.at - x.at).slice(0, 8);
    const notifs = entries.filter((e) => e.kind === 'notif').slice(0, 3);
    const first = recent.length + pinned.length < 4 ? entries.filter((e) => e.kind === 'device' && !e.n && !e.fav).slice(0, 6) : [];
    return [{ title: 'Pinned', items: pinned }, { title: 'Recent', items: recent }, { title: 'Notifications', items: notifs }, { title: 'Devices', items: first }].filter((x) => x.items.length);
  }

  const api = { PREFIX, fold, prep, split, recent, find, home, usage };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PaletteSearch = api;
})(typeof window === 'undefined' ? globalThis : window);
