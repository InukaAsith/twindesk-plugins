// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's small pages, for lib/menu.js: the batteries, ReZume and the focus timer, as ui/notch.js draws them (drawNow, drawRezume, drawFocus).
'use strict';

const Card = require('../card.js');
const { LINE, SUB } = require('./kit.js');

const power = {
  size: () => 214,
  draw(k, m, x, y, w, h) {
    const l = [...(m.off('power', 'computer') ? [] : m.battery()), ...(m.off('power', 'devices') ? [] : m.cells)];
    if (!l.length) { k.none('No battery to show', x, y, w, h); return; }
    k.scroll('page', x, y, w, h, (top) => {
      l.forEach((c, i) => {
        const dy = top + i * 50;
        k.box(x, dy, w, 46, 13, k.line).box(x + 6, dy + 7, 32, 32, 9, k.key).mid(c.phone ? 'phone' : 'computer', x + 6, dy + 7, 32, 32, 17, k.fg);
        const wide = k.cell(c.level, c.charging, x + w - 12, dy, 46, { size: 13, w: 92, high: 14, round: 5, colour: k.fg }), high = LINE + (c.charging ? SUB : 0), tw = w - 46 - wide - 20, ty = dy + (46 - high) / 2;
        k.text(c.name, x + 46, ty, tw, LINE, 13, k.fg, { weight: 600, ...k.loose }); if (c.charging) k.text('Charging', x + 46, ty + LINE, tw, SUB, 12, k.soft, k.loose);
      });
      return l.length * 50 - 4;
    });
  },
};

const rezume = {
  size: () => 214,
  draw(k, m, x, y, w, h) {
    const { offer } = m.isle;
    if (!offer) {
      k.none(m.rezumeOn ? 'What you have open on the other device shows here' : 'ReZume is off in TwinDesk', x, y, w, h);
      if (!m.rezumeOn) { const pw = k.pillWide('Turn it on'); k.pill('on', 'Turn it on', 'go', x + (w - pw) / 2, y + h - 50, () => m.send('rezume', { a: 'on' })); }
      return;
    }
    const pic = /^data:image\//.test(offer.icon || ''), tx = x + 14 + (pic ? 52 : 0), of = [offer.app, { web: 'a tab', doc: 'a document', app: 'an app', window: 'a window' }[offer.kind]].filter(Boolean).join(', '), tw = Math.min(w - 28 - (pic ? 52 : 0), Math.max(k.wide(offer.title, 14, 600), k.wide(of, 12)) + 1), top = y + (84 - 18.9 - SUB) / 2;
    k.box(x, y, w, 84, 16, k.line);
    if (pic) k.picture('offer', offer.icon, x + 14, y + 22, 40, 10);
    k.text(offer.title, tx, top, tw, 18.9, 14, k.fg, { weight: 600, ...k.loose }).text(of, tx, top + 18.9, tw, SUB, 12, k.soft, k.loose);
    k.pills([['take', 'Go on here', 'go', () => { m.send('rezume', { a: 'take' }); m.isle.go(m.isle.home()); }], ['not', 'Not now', '', () => m.send('rezume', { a: 'dismiss' })]], x, y + 96);
  },
};

const focus = {
  size: () => 214,
  tick: (m) => (m.isle.focus && m.isle.focus.running ? 1000 : 0),
  draw(k, m, x, y0, w) {
    const { L, isle } = m, f = isle.focus, left = f ? isle.left : 0, watch = f ? f.kind === 'watch' : !!m.counts, y = y0 + (L.aside ? 150 - m.headroom() : 0), s = 132 / 120, whole = 2 * Math.PI * 52, sx = x + 172, sw = w - 172;
    const part = !f ? 0 : watch ? (left % 60000) / 60000 : left / f.whole;
    k.add({ at: [s, 0, 0, s, x + 12, y + 12], in: [{ circle: [60, 60, 52], stroke: k.key, width: 8 }, part > 0.0005 && { path: 'M60 8A52 52 0 0 1 60 112A52 52 0 0 1 60 8', stroke: k.accent, width: 8, dash: [whole * Math.min(1, part), whole * 2] }].filter(Boolean) });
    k.text(Card.clock(f ? left / 1000 : watch ? 0 : L.minutes.focus * 60), x + 12, y + 62, 132, 32, 25, k.fg, { weight: 600, even: true, align: 'middle' });
    const sub = !f ? (watch ? 'Counts up until you stop it' : `${L.minutes.focus} minutes, then a ${L.minutes.rest} minute break`) : !f.running ? 'Paused' : watch ? `Since ${Card.hm(isle, Date.now() - left)}` : 'Notchie tells you when it’s over', act = (a) => () => m.send('focus', { a });
    if (f) {
      k.text(watch ? 'Stopwatch' : f.kind === 'focus' ? 'Focusing' : 'Break', sx, y + 34, sw, 21.6, 16, k.fg, { weight: 600 }).text(sub, sx, y + 57.6, sw, SUB, 12, k.soft);
      k.pills([['run', f.running ? 'Pause' : 'Go on', 'go', act(f.running ? 'pause' : 'go')], !watch && ['more', '+5', '', act('more')], ['stop', watch ? 'Reset' : 'Stop', '', act('stop')]], sx, y + 87.8);
      return;
    }
    let at = sx;
    for (const [name, v] of [['Timer', false], ['Stopwatch', true]]) at += 6 + k.pill(`kind ${v}`, name, '', at, y + 4, () => { m.counts = v; m.again(); }, { high: 26, fill: v === watch ? k.key : k.line, ink: v === watch ? k.fg : k.soft });
    k.text(sub, sx, y + 39, sw, SUB, 12, k.soft);
    const n = L.minutes.focus;
    k.cut(sx, y + 66.2, 260, 28, () => k.pills(watch ? [['start', 'Start', 'go', act('watch')]] : [15, 25, 50].concat([15, 25, 50].includes(n) ? [] : [n]).map((t) => [`min ${t}`, `${t} min`, t === n ? 'go' : '', () => m.send('focus', { a: 'start', minutes: t })]), sx, y + 66.2));
    if (!watch) { // a time of one's own is typed
      const go = () => m.away('focus', { box: 'f-min' }), fy = y + 105.2, pw = k.pillWide('Start'), fw = 202;
      k.box(sx, fy, fw, 30, 15, k.line).text('Custom: 40, 1h 20m, 90s', sx + 12, fy, fw - 24, 30, 12, k.soft, { weight: 500 }).hit('own', sx, fy, fw, 30, go, { types: true });
      k.pill('own go', 'Start', 'go', sx + fw + 6, fy + 1, go);
    }
  },
};

module.exports = { power, rezume, focus };
