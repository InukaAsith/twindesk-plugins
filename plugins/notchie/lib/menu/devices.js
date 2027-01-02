// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's Devices page, for lib/menu.js: the list, this computer's sound, its Bluetooth, and one device with all that can be done with
// it. As ui/notch.js draws it (toPart, drawDevices, drawOne, drawSoundPart, drawBlue).
'use strict';

const { LINE, SUB, picture } = require('./kit.js');
const { slide } = require('./board.js');

const PARTS = { list: 'Devices', sound: 'Sound', bluetooth: 'Bluetooth' };
const QUICK = { wifi: 'Wi-Fi', bluetooth: 'Bluetooth', data: 'Mobile data', hotspot: 'Hotspot', torch: 'Torch', dnd: 'Do Not Disturb', rotate: 'Auto-rotate', saver: 'Battery saver' };
const partsNow = (m) => m.part('devices').order.filter((p) => !m.off('devices', p));
function toPart(m, p, id = '') {
  if (PARTS[p] && !partsNow(m).includes(p)) p = partsNow(m)[0] || 'list';
  Object.assign(m, { sect: p, oneId: id, one: null, said: '' }); delete m.scrolls.page;
  m.send('detail', { id: p === 'one' ? id : '' });
  if (p !== 'one' && p !== 'list') m.send('part', { id: p });
  m.again();
}
const pair = (k, a, b, x, y, w, h) => k.text(a, x, y + (h - LINE - SUB) / 2, w, LINE, 13, k.fg, { weight: 600 }).text(b, x, y + (h - LINE - SUB) / 2 + LINE, w, SUB, 12, k.soft);
// On or off, with what it is called.
function flip(k, key, label, on, x, y, w, h, go, dead) {
  const l = k.lines(label, w - 62, 12), draw = () => { k.box(x, y, w, h, 12, k.line); k.para(l, x + 11, y + (h - l.length * 15) / 2, w - 61, 15, 12, k.fg); k.toggle(x + w - 41, y + (h - 17) / 2, on); };
  if (dead) k.add({ in: k.apart(draw), seen: 0.5 }); else k.button(key, x, y, w, h, go, draw);
}
const flipHigh = (k, label, w) => Math.max(36, k.lines(label, w - 62, 12).length * 15 + 10);

function list(k, m, x, y, w, h) {
  const { devs } = m.isle, { L } = m;
  if (!devs.length) { k.none('No other device is connected', x, y, w, h); return; }
  k.scroll('page', x, y, w, h, (top) => {
    devs.forEach((d, i) => {
      const dy = top + i * 50, id = `d${i}`, over = m.hover.split(' ')[0] === id, into = () => m.keep(() => toPart(m, 'one', d.id));
      if (!k.seen(dy, 46)) return;
      k.box(x, dy, w, 46, 13, over && d.connected ? k.key : k.line); if (d.connected) k.hit(`${id} row`, x, dy, w, 46, into);
      if (d.media && picture(d.media.art) && !L.private) k.picture(`dev ${d.id}`, d.media.art, x + 6, dy + 7, 32, 9); else k.box(x + 6, dy + 7, 32, 32, 9, k.key).mid(d.phone ? 'phone' : 'computer', x + 6, dy + 7, 32, 32, 17, k.fg);
      let end = x + w - 6; const does = (what) => () => m.send('device', { id: d.id, what });
      if (!d.connected) { const pw = k.pillWide('Connect'); k.pill(`${id} connect`, 'Connect', 'go', end - pw, dy + 9, does('connect')); end -= pw + 8; } else for (const [what, icon, go] of [['into', 'on', into], ['screen', 'screen'], d.media && ['next', 'next'], d.media && ['toggle', d.media.playing ? 'pause' : 'play']].filter(Boolean)) { k.round(`${id} ${what}`, icon, end - 27, dy + 9.5, 27, 15, k.soft, go || does(what)); end -= 35; }
      const tx = x + 46, tw = end - tx, cell = d.battery !== null ? 24 + 5 + (d.charging ? 14 : 0) + k.wide(`${d.battery}%`, 11.5, 500, true) + 8 : 0, nw = Math.min(k.wide(d.name, 13, 600), tw - cell);
      pair(k, d.name, !d.connected ? 'Nearby' : d.media ? (L.private ? 'Media' : [d.media.title, d.media.artist].filter(Boolean).join(', ')) : 'Connected', tx, dy, tw - cell, 46);
      if (cell) k.cell(d.battery / 100, d.charging, tx + nw + 8, dy + 6.1, LINE, { left: true });
    });
    return devs.length * 50 - 4;
  });
}

function sounds(k, m, x, y, w, h) {
  const { sound } = m.isle, { mixer } = m;
  k.scroll('page', x, y, w, h, (top) => {
    let at = top;
    const line = (key, name, level, muted, set, mute) => {
      const my = at;
      k.box(x, my, w, 34, 12, k.line).round(`mute ${key}`, muted ? 'mute' : 'loud', x + 6, my + 4, 26, 15, muted ? '#ff8a80' : k.fg, mute);
      const nw = (w - 18) * 0.38, sx = x + 6 + 26 + 9 + nw + 9;
      k.text(name, x + 41, my, nw, 34, 12.5, k.fg).slider(`level ${key}`, sx, my + 9, x + w - 12 - sx, 16, level, set, { on: k.accent }); k.steps(x, my, w, 34, `level ${key}`);
      at += 38;
    };
    const head = (s) => { k.text(s, x + 2, at, w - 2, 17, 12, k.soft); at += 21; };
    if (sound && sound.level !== null) line('', 'System volume', sound.level, sound.muted, (v) => m.isle.setSound(v), () => m.isle.setSound(sound.level, !sound.muted));
    if (sound && sound.outputs.length) {
      head('Output device');
      for (const o of sound.outputs) { const oy = at; k.button(`out ${o.id}`, x, oy, w, 32, () => { if (!o.on) m.send('output', { id: o.id }); }, (over) => { if (o.on || over) k.box(x, oy, w, 32, 12, o.on ? k.key : k.line); k.icon(o.on ? 'check' : 'loud', x + 12, oy + 8.5, 15, o.on ? k.accent : k.soft).text(o.name, x + 36, oy, w - 48, 32, 12.5, k.fg); }); at += 36; }
    }
    if (mixer && mixer.can) {
      head(mixer.apps.length ? 'Apps' : 'No app is playing sound');
      for (const a of mixer.apps) line(`of ${a.name}`, a.name, a.level, a.muted, (level) => { a.level = level; m.send('mix', { name: a.name, level }); }, () => { a.muted = !a.muted; m.send('mix', { name: a.name, muted: a.muted }); m.redraw(); });
    }
    return at - 4 - top;
  });
}

function blues(k, m, x, y, w, h) {
  const { blue, joining } = m;
  if (!blue) return;
  if (!blue.can) { k.text('Bluetooth isn’t available on this computer', x, y + 52, w, SUB, 12, k.soft, { align: 'middle' }); return; }
  k.scroll('page', x, y, w, h, (top) => {
    flip(k, 'radio', 'Bluetooth', blue.on, x, top, w, 36, () => { m.send('radio', { on: !blue.on }); blue.on = !blue.on; m.redraw(); });
    const l = blue.on ? blue.devices : [];
    l.forEach((d, i) => {
      const dy = top + 40 + i * 50, here = joining === d.id, label = here ? (d.connected ? 'Disconnecting…' : 'Connecting…') : d.connected ? 'Disconnect' : 'Connect', pw = d.audio ? k.pillWide(label) : 0;
      if (!k.seen(dy, 46)) return;
      k.box(x, dy, w, 46, 13, k.line).box(x + 6, dy + 7, 32, 32, 9, k.key).mid(d.audio ? 'loud' : 'bluetooth', x + 6, dy + 7, 32, 32, 17, k.fg);
      pair(k, d.name, d.connected ? 'Connected' : 'Paired', x + 46, dy, w - 52 - (pw ? pw + 8 : 0), 46);
      if (pw) k.pill(`join ${d.id}`, label, d.connected || here ? '' : 'go', x + w - 6 - pw, dy + 9, () => m.send('bluetooth', { id: d.id, name: d.name, on: !d.connected }), { dead: !!joining });
    });
    return 36 + l.length * 50;
  });
}

function one(k, m, x, y, w, h) {
  const d = m.one, { L } = m;
  k.round('back', 'back', x, y + 1, 28, 17, k.fg, () => m.keep(() => toPart(m, 'list')), { back: k.key });
  if (!d) return;
  const said = m.said ? k.wide(m.said, 12) : 0, cell = d.battery !== null ? 9 + 24 + 5 + (d.charging ? 14 : 0) + k.wide(`${d.battery}%`, 11.5, 500, true) : 0, room = w - 36 - (said ? Math.min(said, w / 2) + 8 : 0), nw = Math.min(k.wide(d.name, 14, 600), room - cell);
  k.text(d.name, x + 36, y, nw + 1, 30, 14, k.fg, { weight: 600 });
  if (cell) k.cell(d.battery / 100, d.charging, x + 36 + nw + 9, y, 30, { left: true });
  if (said) k.text(m.said, x + w / 2, y, w / 2, 30, 12, '#ff8a80', { align: 'right' });
  const use = (a, v) => m.send('use', { id: d.id, a, v }), dev = (what, more) => m.send('device', { id: d.id, what, ...more }), cw = (w - 18) / 4, sw = (w - 6) / 2;
  const ringers = ['normal', 'vibrate', 'silent'], next = ringers[(ringers.indexOf(d.ringer) + 1) % 3];
  k.scroll('page', x, y + 36, w, h - 36, (top) => {
    let at = top;
    const group = (title, draw) => { if (title) { k.text(title, x + 2, at, w - 2, 17, 12, k.soft); at += 22; } at += draw(at) + 10; };
    // [icon, its name, is it on (null: it has no such thing), what a click does]
    const tiles = (l) => (ty) => {
      l.forEach(([icon, label, on, go], i) => {
        const bx = x + (i % 4) * (cw + 6), by = ty + Math.floor(i / 4) * 58, tw = Math.min(cw - 12, k.wide(label, 11.5)), in2 = by + (52 - 17 - 4 - 15.525) / 2;
        k.button(`tile ${ty - top} ${i}`, bx, by, cw, 52, () => { go(); m.redraw(); }, (over) => { const ink = on ? '#0b0b0d' : k.fg; k.box(bx, by, cw, 52, 13, on ? k.accent : over ? k.key : k.line).icon(icon, bx + (cw - 17) / 2, in2, 17, ink).text(label, bx + (cw - tw) / 2, in2 + 21, tw + 1, 15.525, 11.5, ink); });
      });
      return Math.ceil(l.length / 4) * 58 - 6;
    };
    group('', tiles([
      ['screen', 'Mirror screen', null, () => dev('screen')], ['pointer', 'Control', null, () => use('control')], ['clip', 'Send clipboard', null, () => dev('clip')],
      d.does.includes('ring') && ['ring', d.ringing ? 'Stop ringing' : 'Ring', d.ringing, () => { use('ring', !d.ringing); d.ringing = !d.ringing; }], d.does.includes('lock') && ['lock', 'Lock', null, () => use('lock')], d.does.includes('sleep') && ['sleep', 'Sleep', null, () => use('sleep')],
      ['unlink', 'Disconnect', null, () => use('disconnect')],
    ].filter(Boolean)));
    if (d.media) group('Media', (by) => {
      k.box(x, by, w, 36, 12, k.line).text(L.private ? 'Media' : [d.media.title, d.media.artist].filter(Boolean).join(', '), x + 12, by, w - 24 - 68, 36, 12.5, k.fg);
      ['toggle', 'next'].forEach((a, i) => k.round(`media ${a}`, a === 'next' ? 'next' : d.media.playing ? 'pause' : 'play', x + w - 12 - 24 - (1 - i) * 34, by + 6, 24, 16, k.fg, () => dev(a)));
      return 36;
    });
    if (d.level !== null) group('Volume', (by) => { k.box(x, by, w, 36, 12, k.line); slide(k, 'far loud', '', 'loud', d.level, (level) => { d.level = level; clearTimeout(m.devSent); m.devSent = setTimeout(() => dev('volume', { level }), 80); }, x, by, w, 36); return 36; });
    const own = [...d.quick.map((q) => [q.id, QUICK[q.id], q.on, () => { use('quick', { id: q.id, on: !q.on }); q.on = !q.on; }]), d.ringer && [{ normal: 'bell', vibrate: 'vibrate', silent: 'mute' }[d.ringer] || 'bell', { normal: 'Ringer on', vibrate: 'Vibrate', silent: 'Silent' }[d.ringer] || 'Ringer', null, () => use('ringer', next)]].filter(Boolean);
    if (own.length) group('Device', tiles(own));
    if (d.share !== null) group('This screen on it', tiles([['screen', 'Mirror', 'mirror'], ['extend', 'Extend', 'extend']].map(([icon, label, a]) => [icon, label, d.share === a, () => { const to = d.share === a ? 'off' : a; use('share', to); d.share = to; }])));
    if (d.sharing.length) group('TwinDesk', (by) => {
      let sy = by;
      for (let i = 0; i < d.sharing.length; i += 2) {
        const two = d.sharing.slice(i, i + 2), high = Math.max(...two.map((s) => flipHigh(k, s.label, sw)));
        two.forEach((s, n) => flip(k, `share ${s.path}`, s.label, s.on, x + n * (sw + 6), sy, sw, high, () => { use('sharing', { path: s.path, on: !s.on }); s.on = !s.on; m.redraw(); }, s.fixed));
        sy += high + 6;
      }
      return sy - 6 - by;
    });
    return at - 10 - top;
  });
}

module.exports = {
  size: (m) => (m.sect === 'one' ? [560, 364] : 258),
  open(m, { part, one: id } = {}) { if (part === 'one' && id) toPart(m, 'one', id); else toPart(m, PARTS[part] ? part : partsNow(m)[0] || 'list'); },
  turn(m, part, id) { if (part === 'one' && (m.sect !== 'one' || m.oneId !== id)) { toPart(m, 'one', id); return true; } if (part && part !== 'one' && m.sect !== part) { toPart(m, part); return true; } return false; },
  reads: (m) => m.sect === 'one',
  hear(m, msg) {
    if (msg.t === 'look' && PARTS[m.sect] && partsNow(m).length && !partsNow(m).includes(m.sect)) toPart(m, m.sect);
    if (msg.t === 'detail' && msg.id === m.oneId) { if (msg.device) m.one = msg.device; else if (m.sect === 'one') toPart(m, 'list'); }
    if (msg.t === 'said') { m.said = msg.text; m.isle.after('said', 5000, () => { m.said = ''; m.redraw(); }); }
  },
  draw(k, m, x, y, w, h) {
    if (m.sect === 'one') { one(k, m, x, y, w, h); return; }
    const l = partsNow(m); let at = x;
    for (const p of l) { const bx = at, on = p === m.sect, bw = k.wide(PARTS[p], 12, 600) + 24; k.button(`part ${p}`, bx, y, bw, 28, () => { if (m.sect !== p) m.keep(() => toPart(m, p)); }, (over) => { if (on) k.box(bx, y, bw, 28, 14, k.key); k.text(PARTS[p], bx + 12, y, bw - 23, 28, 12, on || over ? k.fg : k.soft, { weight: 600 }); }); at += bw + 4; }
    k.wheels.push({ box: [x, y, w, 28], next: (way) => { const to = l[l.indexOf(m.sect) + way]; if (to) toPart(m, to); } });
    ({ sound: sounds, bluetooth: blues }[m.sect] || list)(k, m, x, y + 34, w, h - 34);
  },
};
