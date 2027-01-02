// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu is drawn by the page (ui/notch.js) or, in TwinDesk 4, without one (lib/menu.js): every word and every button must be at the
// same place in both. The real page in Chromium, and what the other one says, for many looks. Needs Playwright.
//   node test/menu.js [page…]    SHOTS=<folder>: pictures of the page; ALL=1: every difference, not the first
'use strict';

const assert = require('assert');
const path = require('path');
const { Island } = require('../lib/island.js');

let chromium;
try { ({ chromium } = require('playwright')); } catch (_) { console.log('menu: needs Playwright'); return; }

const cases = require('./menu-cases.js'), only = process.argv.slice(2), [W, H] = [720, 640];
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

// What is drawn, flat: each text with where its words are, and how much of it is seen.
function flat(items, out = [], m = [1, 0, 0, 1, 0, 0], clip = [-1e4, -1e4, 1e4, 1e4], seen = 1) {
  for (const i of items) {
    if (!i) continue;
    const t = i.at || [1, 0, 0, 1, 0, 0], n = [m[0] * t[0], 0, 0, m[3] * t[3], m[0] * t[4] + m[4], m[3] * t[5] + m[5]], s = seen * (i.seen === undefined ? 1 : i.seen);
    const box = (b) => [b[0] * n[0] + n[4], b[1] * n[3] + n[5], (b[0] + b[2]) * n[0] + n[4], (b[1] + b[3]) * n[3] + n[5]];
    if (i.in) { const c = i.clip && i.clip.box ? box(i.clip.box) : null; flat(i.in, out, n, c ? [Math.max(c[0], clip[0]), Math.max(c[1], clip[1]), Math.min(c[2], clip[2]), Math.min(c[3], clip[3])] : clip, s); } else if (i.text) out.push({ text: i.text, box: box(i.box), align: i.align || 'left', size: i.size * n[3], weight: i.weight || 400, even: !!i.even, fill: i.fill, clip, seen: s });
  }
  return out;
}

(async () => {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: W, height: H } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.TwinDesk = { send() {}, onMessage: (f) => { window.hear = f; }, call: async (what) => (what === 'photo' ? window.photoIs || '' : '') }; navigator.getBattery = async () => ({ level: 0.62, charging: false }); });
  await page.goto(`file://${path.join(__dirname, '../ui/notch.html')}`);
  const photoIs = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 120; c.height = 300; const x = c.getContext('2d'); x.fillRect(0, 0, 120, 300); return (window.photoIs = c.toDataURL('image/png')); });
  const widths = new Map();
  const measure = async (l) => {
    const miss = l.filter((t) => !widths.has(JSON.stringify(t)));
    if (miss.length) { const w = await page.evaluate((z) => z.map((t) => { const e = document.createElement('span'); e.style.cssText = `position:absolute;white-space:pre;font-size:${t.size}px;font-weight:${t.weight};${t.even ? 'font-variant-numeric:tabular-nums' : ''}`; e.textContent = t.text; document.body.append(e); const n = e.getBoundingClientRect().width; e.remove(); return n; }), miss); miss.forEach((t, i) => widths.set(JSON.stringify(t), w[i])); }
    return l.map((t) => widths.get(JSON.stringify(t)));
  };
  let n = 0, bad = 0, warm = false;
  const wrong = (what, lines) => { bad++; console.log(`\n${what}\n  ${lines.join('\n  ')}`); if (!process.env.ALL) throw new Error('not the same'); };
  for (const { name, tab, look, told = [], then, both, late } of cases(W, H)) {
    if (only.length && !only.includes(tab)) continue;
    const msgs = [{ t: 'look', look }, ...told];
    await page.evaluate(({ all, tab: t, then: f }) => {
      clearTimeout(popTimer); pop = null; waiting = []; unseen.clear(); tab = ''; words = null; mode = 'rest'; inside = true; sect = ''; told = ''; onlyApp = ''; chosen = 0; grab = null; wardrobe(false); document.body.classList.remove('snapping');
      for (const m of all.filter((x) => x.t === 'look')) window.hear(m);
      for (const m of all.filter((x) => x.t !== 'look')) window.hear(m);
      want = ''; open(t);
      for (const m of all.filter((x) => x.t !== 'look')) window.hear(m);
      window.tolds = all.filter((x) => x.t !== 'look');
      if (f) (0, eval)(f); // eslint-disable-line no-eval
      for (const a of document.getAnimations()) a.finish();
      const s = size('tray'); move.set({ w: s[0], h: s[1] }, true);
    }, { all: msgs, tab, then });
    await page.waitForTimeout(warm ? 60 : 400); warm = true; await page.evaluate(() => inView(true));
    await page.evaluate(() => { for (const a of document.getAnimations()) try { a.finish(); } catch (_) { /* one without an end */ } });
    await page.waitForTimeout(30);
    const theirs = await page.evaluate(() => {
      const pill = document.getElementById('pill').getBoundingClientRect(), s = size('tray'), texts = [], buttons = [], all = [pill.left, pill.top, pill.right, pill.bottom];
      const walk = (e, clip) => {
        if (e.nodeType === 3) {
          if (!e.data.trim()) return;
          const r = document.createRange(), p = e.parentElement, c = getComputedStyle(p); let line = null;
          for (const m of e.data.matchAll(/\S+/g)) { // word by word: those on one height are a line
            r.setStart(e, m.index); r.setEnd(e, m.index + m[0].length);
            const q = [...r.getClientRects()].filter((z) => z.width > 0);
            q.forEach((z, k) => { if (k && Math.abs(q[k - 1].top - z.top) < 3) return; const mid = (z.top + z.bottom) / 2; if (line && Math.abs(line.mid - mid) < 3) { line.words += ` ${m[0]}`; line.right = z.right; } else { line = { words: q.length > 1 ? '' : m[0], part: k, left: z.left, right: z.right, mid, size: parseFloat(c.fontSize), weight: Number(c.fontWeight), clip }; texts.push(line); } });
          }
          return;
        }
        if (e.nodeType !== 1) return;
        const c = getComputedStyle(e);
        if (c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) < 0.05 || e.tagName === 'svg') return;
        const b2 = e.getBoundingClientRect();
        if (e.matches('button, [role="button"], input[type="range"]') && !e.disabled && c.pointerEvents !== 'none') buttons.push({ what: (e.title || e.getAttribute('aria-label') || e.textContent || e.id).slice(0, 30), box: [b2.left, b2.top, b2.right, b2.bottom], clip, range: e.tagName === 'INPUT' });
        if (e.tagName === 'INPUT' && e.type !== 'range' && (e.value || e.placeholder)) texts.push({ field: true, words: e.value || e.placeholder, left: b2.left, right: b2.right, mid: (b2.top + b2.bottom) / 2, size: parseFloat(c.fontSize), weight: Number(c.fontWeight), clip });
        const cut = c.overflowX !== 'visible' || c.overflowY !== 'visible' ? [Math.max(clip[0], b2.left), Math.max(clip[1], b2.top), Math.min(clip[2], b2.right), Math.min(clip[3], b2.bottom)] : clip;
        for (const k of e.childNodes) walk(k, cut);
      };
      walk(document.getElementById('tray'), all);
      const off = (q) => [q[0] - pill.left, q[1] - pill.top, q[2] - pill.left, q[3] - pill.top];
      return { size: s, spots: spots('tray', s[0], s[1]), texts: texts.map((t) => ({ ...t, left: t.left - pill.left, right: t.right - pill.left, mid: t.mid - pill.top, clip: off(t.clip) })), buttons: buttons.map((t) => ({ ...t, box: off(t.box), clip: off(t.clip) })) };
    });
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name.replace(/\W+/g, '-')}.png`) });
    const i = new Island({ size: () => ({ w: W, h: H }), cursor: () => null, pixels: () => null, photo: async () => photoIs, shelved: () => '', ...Object.fromEntries(['shape', 'away', 'told', 'fetch', 'give', 'unplay', 'move', 'play', 'glance', 'look', 'send', 'skip'].map((k) => [k, () => {}])) });
    i.hear(msgs[0]); for (const m of told) i.hear(m);
    i.open({ draw() {}, image() {}, measure }, { w: W, h: H }); i.inside = true;
    assert.ok(i.tray(tab), name);
    for (const m of told) i.hear(m);
    if (both) both(i.menu, i);
    if (late) for (const m of told) i.hear(m);
    const settled = async () => { for (let k = 0; k < 8; k++) { i.list(); await wait(2); while (i.asked) await wait(3); } const [w, h] = i.size('tray'); i.move.calm(); i.move.set({ w, h, tray: 1 }, true); i.menu.from = null; i.came2 = 1; };
    await settled(); await wait(5); await settled();
    const s = i.size('tray'), [under, over] = i.menu.draw(s[0], s[1], { ...i.v, tray: 1 }, i.of(i.v)), texts = flat([...under, ...over]).filter((t) => t.seen > 0.05), hits = i.menu.hits, off = [];
    const near = (x, y, by = 1.1) => Math.abs(x - y) <= by, tidy = (o) => JSON.stringify(o, (_k, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v));
    const cut = (o) => { const [x, f] = JSON.parse(JSON.stringify(o)); if (!x[3]) x.length = 0; if (!f[3]) f.length = 0; return [x, f]; };
    if (tidy(s) !== tidy(theirs.size)) off.push(`size: drawn ${tidy(s)}, page ${tidy(theirs.size)}`);
    if (tidy(cut(i.spots('tray', s[0], s[1]))) !== tidy(cut(theirs.spots))) off.push(`spots: drawn ${tidy(i.spots('tray', s[0], s[1]))}, page ${tidy(theirs.spots)}`);
    const shows = (t, by) => t.right > t.clip[0] + 1 && t.left < t.clip[2] - 1 && t.mid + t.size / 2 > t.clip[1] + by && t.mid - t.size / 2 < t.clip[3] - by;
    const mine = texts.map((t) => ({ ...t, words: t.text.replace(/\s+/g, ' ').trim(), mid: (t.box[1] + t.box[3]) / 2 }));
    for (const t of mine) { const [w] = await measure([{ text: t.text, size: t.size, weight: t.weight, even: t.even }]), wide = t.box[2] - t.box[0], w2 = Math.min(w, wide); t.cut = w > wide + 0.5; const lead = t.text.match(/^ */)[0].length * t.size * 0.28; t.left = lead + (t.align === 'middle' ? (t.box[0] + t.box[2] - w2) / 2 : t.align === 'right' ? t.box[2] - w2 : t.box[0]); t.right = t.left - lead + w2; }
    const left = mine.filter((t) => shows(t, 0.5)).filter((t, k, l) => l.findIndex((z) => z.words === t.words && near(z.left, t.left) && near(z.mid, t.mid)) === k); // (one that fades is drawn in pieces)
    // (A line that is cut with … ends where it ends in both; each is a word or more of the other's.)
    for (const t of theirs.texts.filter((z) => shows(z, 3.5))) {
      const at = left.findIndex((z) => near(z.mid, t.mid, 1.3) && near(z.size, t.size, 0.6) && (z.words === t.words || z.words.includes(t.words) || t.words.includes(z.words) || (!t.words && z.words)) && (t.field || near(z.left, t.left, 1.6) || (z.words !== t.words && z.words.includes(t.words) && t.left > z.left && t.left < z.right + 2)));
      if (at < 0) { off.push(`page only: "${t.words}" at ${tidy([t.left, t.mid, t.right])}, ${t.size}/${t.weight}`); continue; }
      const z = left[at]; if (Math.min(z.weight, 700) !== Math.min(t.weight, 700)) off.push(`weight of "${t.words}": drawn ${z.weight}, page ${t.weight}`);
      z.found = true;
    }
    for (const t of left) if (!t.found && shows(t, 4)) off.push(`drawn only: "${t.words}" at ${tidy([t.left, t.mid, t.right])}, ${t.size}/${t.weight}`);
    for (const q of theirs.buttons) {
      const c = [Math.max(q.box[0], q.clip[0]), Math.max(q.box[1], q.clip[1]), Math.min(q.box[2], q.clip[2]), Math.min(q.box[3], q.clip[3])];
      if (c[2] - c[0] < 1 || c[3] - c[1] < 1) continue;
      if (!hits.some((z) => near(z.box[0], c[0], 1.6) && near(z.box[0] + z.box[2], c[2], 1.6) && (q.range || (near(z.box[1], c[1], 1.6) && near(z.box[1] + z.box[3], c[3], 1.6))) && (!q.range || (z.slide && near(z.box[1] + z.box[3] / 2, (c[1] + c[3]) / 2, 2))))) off.push(`button "${q.what}" at ${tidy(c)}: drawn have none there`);
    }
    i.close(); n++;
    if (off.length) wrong(name, off);
  }
  assert.deepStrictEqual(errors, []);
  await b.close();
  if (bad) { console.log(`\nmenu: ${bad} of ${n} are not the same`); process.exit(1); }
  console.log(`menu: ${n} looks the same with the page and without`);
  process.exit(0);
})().catch((e) => { console.error(e.stack.slice(0, 1500)); process.exit(1); });
