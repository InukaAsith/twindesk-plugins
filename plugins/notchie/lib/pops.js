// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The pop-ups without a page: what each says, its size, what is where on it and what its buttons do. The same as the page has them
// (ui/notch.js: NEWS, sizeOf, spots…), for lib/island.js; test/closed.js holds the two together. Only an answer that is typed needs the
// page: its box is drawn here, and a click on it brings the page with the box.
// x: {L, music, sound, going, wide(text, size, weight, even), …}
'use strict';

const C = require('./closed.js');
const { sign, hsl } = require('./signs.js');

const files = (n) => (n === 1 ? '1 file' : `${n} files`);
const ACT = { blue: 'here', hello: 'hello', charge: 'charge', unplugged: 'unplugged', low: 'low', here: 'here', gone: 'gone', call: 'call', files: 'here', kept: 'eat', sent: 'here', going: 'happy', arrived: 'here', failed: 'gone', rezume: 'note', notify: 'note', meeting: 'call', break: 'break', back: 'naughty' };
const btn = (label, cls, t, o) => ({ label, cls, t, o });
const goingTitle = (g) => `${g.out ? 'Sending' : 'Getting'} ${g.files > 1 ? files(g.files) : g.name}, ${Math.round(g.part * 100)}%`;
const SAYS = {
  song: (p, { L, music }) => (!music ? null : L.private ? { title: 'Music', tab: 'music' } : { title: music.title, text: music.artist || music.app, tab: 'music' }),
  meeting: (p, { L }) => ({ icon: 'today', title: L.private ? 'Next event' : p.title, text: `In ${p.minutes} ${p.minutes === 1 ? 'minute' : 'minutes'}`, ms: 20000, tab: 'today', buttons: p.join ? [btn('Join', 'go', 'join', { url: p.join })] : undefined }),
  answer: () => ({ icon: 'ask', title: 'Gemini answered', text: '', tab: 'ask' }),
  hello: (p, { L }) => ({ title: 'Hi, I’m Notchie', text: L.style === 'hidden' ? 'Point at the edge and I’m there' : 'Click me, or drop a file on me' }),
  volume: (p, { sound }) => (!sound ? null : { icon: sound.muted || !sound.level ? 'mute' : 'loud', title: `Volume ${Math.round(sound.level * 100)}%`, level: true, ms: 1300 }),
  kept: (p) => ({ icon: 'shelf', title: `${files(p.n)} on the shelf`, text: 'Drag them out when you need them', tab: 'shelf' }),
  going: (p, { going }) => { const g = going.find((x) => x.id === p.id); return g ? { icon: g.out ? 'share' : 'keep', title: goingTitle(g), level: true, tab: 'shelf', buttons: g.stop ? [btn('Cancel', '', 'transfer', { op: 'cancel', id: g.id })] : undefined } : null; },
  arrived: (p) => ({ icon: 'check', title: p.title, text: p.out ? `Sent to ${p.name || 'the device'}` : `From ${p.name || 'the device'}`, buttons: p.can && p.can.length ? p.can.map((op) => btn(op === 'open' ? 'Open' : 'Show in folder', op === 'open' ? 'go' : '', 'transfer', { op, id: p.id })) : undefined }),
  failed: (p) => ({ icon: 'off', title: p.title, text: 'It didn’t get there' }),
  sent: (p) => ({ icon: 'check', title: `On the way to ${p.name || 'the device'}`, text: files(p.n) }),
  note: (p) => ({ icon: 'bell', title: p.title }),
  here: (p) => ({ icon: p.phone ? 'phone' : 'computer', title: p.title, text: p.level > 0 ? `Connected, ${p.level}%` : 'Connected', tab: 'devices', ...(p.level > 0 ? { meter: p.level, tone: p.level <= 20 ? 'red' : 'green' } : {}) }),
  blue: (p) => ({ icon: p.audio ? 'phones' : 'bluetooth', title: p.title, text: p.on ? 'Connected' : 'Disconnected', tab: 'devices', tone: p.on ? 'near' : '' }),
  gone: (p) => ({ icon: 'off', title: p.title, text: 'Disconnected' }),
  charge: (p) => ({ icon: 'bolt', title: 'Charging', text: `${p.level}%`, meter: p.level, tone: 'green' }),
  unplugged: (p) => ({ icon: 'low', title: 'On battery', text: `${p.level}%`, meter: p.level }),
  low: (p) => ({ icon: 'low', title: 'Battery low', text: `${p.level}% left`, meter: p.level, tone: 'red' }),
  files: (p) => ({ icon: 'file', title: p.title || files(p.n), text: p.name ? `From ${p.name}` : 'Received', buttons: [p.one && btn('Open', 'go', 'received', { open: true }), btn(p.one ? 'Folder' : 'Show', p.one ? '' : 'go', 'received', {})].filter(Boolean) }),
  notify: (p, { L }) => (L.private ? { icon: 'bell', title: 'New notification', text: p.app, tab: 'notifs' } : { icon: 'bell', title: p.title, text: p.text || p.app, tab: 'notifs', picture: p.icon2, sign: p.app }),
  rezume: (p) => ({ icon: 'rezume', title: p.title, text: p.app ? `Go on here, from ${p.app}` : 'Go on here', buttons: [btn('Open', 'go', 'rezume', { a: 'take' })] }),
  call: (p) => ({ icon: 'call', title: p.title, text: p.text, ms: 45000, buttons: [btn('Answer', 'yes', 'call', { a: 'answer', id: p.id }), btn('Decline', 'no', 'call', { a: 'hangup', id: p.id })] }),
  break: (p) => ({ icon: 'cup', title: 'Time for a break', text: `${p.minutes} minutes`, tab: 'focus' }),
  back: () => ({ icon: 'focus', title: 'The break is over', text: 'Ready for another round?', tab: 'focus' }),
};
const knows = (p) => Object.hasOwn(SAYS, p.kind);
const says = (x, p) => SAYS[p.kind](p, x);
const answers = (x, p) => !!(p && p.kind === 'notify' && x.L.popReply && !x.L.private && (p.reply || (p.actions || []).length));
const long = (p) => String(p.text || '').length > 42 || /\n/.test(p.text || '');

// x.hush: a song's: first only the face, which winks.
function size(x) {
  const { pop: p } = x;
  if (p.kind === 'notify') return [400, (long(p) ? 82 : 64) + (answers(x, p) ? 42 : 0), 30];
  return x.hush ? [104, 40, 20] : [p.buttons ? 372 : 312, 64, 30];
}
function spots(x, w) {
  const { pop: p } = x, face = x.L.face === 'none' ? 0 : 1, a = p.kind === 'song' ? [12, 10, 44 / 84, x.hush || !x.music || !x.music.art ? 0 : 1] : [w / 2 - 20, 4, 0.2, 0];
  return [a, x.hush ? [0, 19, 1.1, face] : p.kind === 'hello' ? [-w / 2 + 38, 29, 1.35, face] : p.buttons ? [0, size(x)[1] / 2 - 1.5, 0.9, 0] : [w / 2 - 42, 29, 1.35, face]];
}
function reach(x) { return C.reach(x, 'pop', size(x)); }

// A text on two lines at most, broken between words, or anywhere where one is too long or there are none. The second is cut with … as it is drawn.
function broken(x, s, wide, fontSize, weight = 400) {
  const all = String(s || '').replace(/\s+/g, ' ').trim();
  if (x.wide(all.slice(0, 400), fontSize, weight) <= wide) return [all];
  const words = all.slice(0, 200).match(/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|[^\s\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]+|\s/g) || [];
  const gap = x.wide('n n', fontSize, weight) - x.wide('nn', fontSize, weight);
  let line = '', at = 0;
  for (const word of words.slice(0, 120)) {
    const w = word === ' ' ? gap : x.wide(word, fontSize, weight);
    if (word !== ' ' && at + w > wide) break;
    line += word; at += w;
  }
  if (!line.trim()) { let n = Math.max(1, Math.floor(all.length * wide / (x.wide(all.slice(0, 400), fontSize, weight) || 1))); while (n > 1 && x.wide(all.slice(0, n), fontSize, weight) > wide) n--; line = all.slice(0, n); }
  return [line.trimEnd(), all.slice(line.length).trim()];
}
const mixed = (hex, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k + 255 * (1 - k)).toString(16).padStart(2, '0')).join('')}`;
const TONES = { near: ['#0a84ff', '#ffffff'], green: ['', '#37c871'], red: ['', '#ff5a52'] };
const BTN = { go: (of) => [of.accent, '#0b0b0d'], yes: () => ['#37c871', '#06250f'], no: () => ['#ff5a52', '#ffffff'], '': (of) => [of.key, of.fg] };
const text = (s, box, fontSize, fill, more) => ({ text: s, box, size: fontSize, weight: 400, fill, ...more });
// A round button as wide as its words. → its width
function button(x, b, at, y, of, out, hits, key, go, left) {
  const w = x.wide(b.label, 12, 600) + 24, l = left ? at : at - w, [fill, ink] = BTN[b.cls || ''](of);
  out.push({ box: [l, y, w, 28], round: 14, fill }, text(b.label, [l, y, w, 28], 12, ink, { weight: 600, align: 'middle' }));
  if (of.hover === key) out.push({ box: [l, y, w, 28], round: 14, fill: '#ffffff1f' });
  hits.push({ key, box: [l, y, w, 28], go });
  return w;
}
// of: as lib/card.js's, with accent and meter (0–1: how far its ring has grown)
function page(x, w, h, of) {
  const p = x.pop, out = [], hits = [], faced = x.L.face !== 'none', reply = answers(x, p), wide44 = ['song', 'hello'].includes(p.kind), [back, ink] = TONES[p.tone] || [];
  if (x.hush) return { items: [], hits };
  let right = 14;
  if (p.buttons) { let at = w - 14; for (const [i, b] of [...p.buttons.entries()].reverse()) at -= button(x, b, at, h / 2 - 14, of, out, hits, `b${i}`, { b }) + 6; right = w - at - 6; } else if (reply) right = faced ? 76 : 14; else if (faced && p.kind !== 'hello') right = 74;
  const left = 14 + (wide44 ? 44 : 34) + 11, room = Math.max(0, w - left - right - 11), said = p.kind === 'notify' ? broken(x, p.text, room, 12) : [p.text || ''], lineH = p.kind === 'notify' ? 15.6 : 16.2;
  const high = 17.55 + (p.level === true ? 10 : said[0] ? said.length * lineH : 0), row = reply ? Math.max(34, high) : 34, foot = p.reply ? 32 : 28, top = reply ? (h - row - 8 - foot) / 2 : h / 2 - 17, mid = top + row / 2;
  if (!wide44) {
    const pic = /^data:image\/(png|jpe?g|webp)/.test(p.picture || '') ? p.picture : '', y = mid - 17;
    if (pic) out.push({ ...of.picture('pop', pic, 34, 9), at: [1, 0, 0, 1, 14, y] }); else if (p.sign) {
      const [name, hue] = sign(p.sign, p.pkg);
      out.push({ box: [14, y, 34, 34], round: 9.5, fill: of.pale ? hsl(hue, 52, 87) : hsl(hue, 34, 31) }, of.icon(name, 31 - 9.6, mid - 9.6, 19.2, of.pale ? hsl(hue, 45, 34) : hsl(hue, 78, 86)));
    } else {
      const c = ink || of.accent;
      out.push({ circle: [31, mid, 17], fill: back || of.key }, of.icon(p.icon, 31 - 8.5, mid - 8.5, 17, c));
      if (p.meter) { const whole = 2 * Math.PI * 16; out.push({ circle: [31, mid, 16], stroke: of.key, width: 3 }, { path: `M31 ${mid - 16}A16 16 0 0 1 31 ${mid + 16}A16 16 0 0 1 31 ${mid - 16}`, stroke: c, width: 3, dash: [Math.max(0.01, whole * Math.min(1, p.meter / 100) * of.meter), whole * 2] }); }
    }
  }
  let y = mid - high / 2;
  out.push(text(p.title || '', [left, y, room, 17.55], 13, of.fg, { weight: 600 })); y += 17.55;
  if (p.level === true) {
    const g = p.kind === 'going' && x.going.find((z) => z.id === p.id), part = p.kind === 'volume' ? (x.sound.muted ? 0 : x.sound.level) : g ? g.part : 0;
    out.push({ box: [left, y + 5, room, 5], round: 2.5, fill: of.key }); if (part > 0.002) out.push({ in: [{ box: [left - room * (1 - part), y + 5, room, 5], round: 2.5, fill: of.accent }], clip: { box: [left, y + 5, room, 5], round: 2.5 } });
  } else for (const s of said) { out.push(text(s, [left, y, room, lineH], 12, ink && p.tone !== 'near' ? ink : of.soft)); y += lineH; }
  if (reply) {
    const t = top + row + 8;
    if (x.replied) out.push(text('Sent', [14, t, w - 28, foot], 12, of.soft, { align: 'middle' })); else if (p.reply) {
      out.push({ box: [14, t, w - 28 - 38, 32], round: 16, fill: of.key }, text(`Reply to ${p.title || p.appName || p.app}`, [27, t, w - 28 - 38 - 26, 32], 13, of.soft), { circle: [w - 30, t + 16, 16], fill: mixed(of.accent, of.pale ? 0.62 : 0.46) }, of.icon('send', w - 38, t + 8, 16, '#1a1a20'));
      hits.push({ key: 'reply', box: [14, t, w - 28, 32], go: 'reply' });
    } else { let at = w - 14; for (const [i, a] of [...(p.actions || []).slice(0, 2).entries()].reverse()) at -= button(x, { label: a.label }, at, t, of, out, hits, `a${i}`, { b: { t: 'alert', o: { a: 'act', id: p.id, device: p.device, i: a.i }, ms: 300 } }) + 6; }
  }
  return { items: out.filter((i) => i.text !== ''), hits };
}

module.exports = { ACT, knows, says, answers, long, size, spots, reach, page, broken };
