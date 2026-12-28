// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The pictures to pick from on Notchie's page: small drawings, made here.
'use strict';

const Face = require('../ui/face.js');
const svg = (body, w = 160, h = 100) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`).toString('base64')}`;
const COVER = '<linearGradient id="c" x2="1" y2="1"><stop stop-color="#ff9a8b"/><stop offset="1" stop-color="#8a6bf2"/></linearGradient><linearGradient id="v" x2="0" y2="1"><stop offset=".2" stop-color="#000"/><stop offset="1" stop-color="#24283a" stop-opacity=".3"/></linearGradient>';
const WALL = '<linearGradient id="w" x2="1" y2="1"><stop stop-color="#7fb7ff"/><stop offset="1" stop-color="#c7a5ff"/></linearGradient>';
const screen = (body) => svg(`<defs>${WALL}${COVER}</defs><rect width="160" height="100" fill="url(#w)"/><rect y="0" width="160" height="100" fill="#fff" opacity=".12"/>${body}`);
const eyes = (x, y, k = 1, c = '#fff') => `<g transform="translate(${x} ${y}) scale(${k})" fill="${c}"><rect x="-8" y="-6" width="5" height="12" rx="2.5"/><rect x="3" y="-6" width="5" height="12" rx="2.5"/></g>`;
const dots = (x, y) => [0, 5, 10].map((d) => `<circle cx="${x + d}" cy="${y}" r="1.6" fill="#fff" opacity=".85"/>`).join('');
const bars = (x, y) => [[0, 5], [4, 10], [8, 7], [12, 11]].map(([d, h]) => `<rect x="${x + d}" y="${y - h / 2}" width="2.500" height="${h}" rx="1.250" fill="#fff"/>`).join('');
const says = (x, y, t) => `<text x="${x}" y="${y}" font-family="Segoe UI, system-ui, sans-serif" font-size="10" font-weight="600" fill="#fff">${t}</text>`;
const bit = (x, k) => `<g transform="translate(${x - 30 * k} ${50 - 21.500 * k}) scale(${k})">${Face.picture('notchie', 'happy', { id: `b${Math.round(x)}` })}</g>`;
const pill = (w, body) => screen(`<rect x="${80 - w / 2}" y="37" width="${w}" height="26" rx="13" fill="#000"/>${body}`);
const cover = (x, y, s) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.24}" fill="url(#c)"/>`;

// Mica: the desktop, much blurred, under a tint. Liquid glass: see-through, with light on its edges.
const MICA = '<linearGradient id="m" x2="1" y2="1"><stop stop-color="#2c3038"/><stop offset="1" stop-color="#352f3b"/></linearGradient><linearGradient id="y" x2="1" y2="1"><stop stop-color="#3d5f8e"/><stop offset="1" stop-color="#755f9c"/></linearGradient>', GLASS = '<linearGradient id="g" x2="0" y2="1"><stop stop-color="#24283a" stop-opacity=".42"/><stop offset="1" stop-color="#24283a" stop-opacity=".42"/></linearGradient>';
const THEMES = { black: '#000000', graphite: '#26262b', white: '#ffffff', plum: '#2b1738', ocean: '#0b2a3f', acrylic: 'url(#y)', mica: 'url(#m)', dynamic: 'url(#v)', glass: 'url(#g)', custom: 'url(#r)' };

const STYLES = {
  hidden: screen(`<rect x="60" y="4" width="40" height="24" rx="11" fill="#000" opacity=".8"/>${eyes(80, 14, 0.8)}<rect x="68" y="22" width="24" height="2.500" rx="1.200" fill="#fff" opacity=".25"/><rect x="68" y="22" width="15" height="2.500" rx="1.200" fill="#fff"/>`),
  island: screen(`<rect x="40" y="7" width="80" height="19" rx="9.500" fill="#000"/>${cover(44, 10.500, 12)}${dots(103, 16.500)}${eyes(80, 16.500, 0.62)}`),
  notch: screen(`<path d="M32 0h96c-4 0-6 2-6 6v5c0 7-4 11-11 11H49c-7 0-11-4-11-11V6c0-4-2-6-6-6z" fill="#000"/>${cover(44, 5, 12)}${dots(103, 11)}${eyes(80, 11, 0.62)}`),
  spot: screen(`<circle cx="80" cy="18" r="11" fill="#000"/>${eyes(80, 18, 0.72)}`),
};
const WIDTHS = {
  wide: pill(92, `${cover(40, 43, 14)}${bit(80, 0.72)}${bars(104, 50)}`),
  narrow: screen(`<rect x="51" y="22" width="58" height="24" rx="12" fill="#000"/>${cover(56, 27, 14)}${bars(89, 34)}<rect x="51" y="56" width="58" height="24" rx="12" fill="#000"/>${cover(56, 61, 14)}<g transform="translate(0 18)">${bit(95, 0.66)}</g>`),
};
// What shows while nothing goes on.
const CLOCKS = {
  off: pill(60, bit(80, 0.72)),
  round: screen(`<circle cx="80" cy="50" r="15" fill="#000"/>${bit(80, 0.74)}`),
  time: pill(80, `${says(48, 53.500, '10:20')}${bit(104, 0.68)}`),
  date: pill(124, `${says(26, 53.500, 'Fri, Dec 25  10:20')}${bit(126, 0.68)}`),
};
const ALIVE = {
  on: pill(92, `${cover(40, 43, 14)}<g transform="rotate(-9 80 50)">${bit(80, 0.72)}</g>${bars(104, 50)}<path d="M64 31q-5 3-6 8M96 31q5 3 6 8M66 70q14 6 28 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`),
  off: pill(92, `${cover(40, 43, 14)}${bit(80, 0.72)}<g opacity=".45">${bars(104, 50)}</g>`),
};
// The Widget, as each system has its own things.
const two = (x, y, c = '#fff') => `<rect x="${x}" y="${y}" width="30" height="4" rx="2" fill="${c}"/><rect x="${x}" y="${y + 8}" width="21" height="3.500" rx="1.700" fill="${c}" opacity=".55"/>`;
const apps = (x, y, n, s, r) => Array.from({ length: n }, (_, i) => `<rect x="${x + i * (s + 4)}" y="${y}" width="${s}" height="${s}" rx="${r}" fill="${['#5ac8fa', '#ffd166', '#ff8fb1', '#8ce99a', '#c3a6ff'][i % 5]}"/>`).join('');
const WIDGETS = {
  windows: screen(`<path d="M0 74h160v26H0z" fill="#202024"/><rect x="5" y="77" width="58" height="20" rx="3" fill="#fff" opacity=".12"/>${cover(9, 80, 14)}${two(27, 81)}${apps(76, 82, 4, 10, 2)}`),
  mac: screen(`<defs>${GLASS}</defs><rect x="66" y="74" width="88" height="22" rx="7" fill="url(#g)" stroke="#fff" stroke-opacity=".4"/>${apps(71, 78, 4, 14, 4)}<rect x="6" y="74" width="55" height="22" rx="7" fill="url(#g)" stroke="#fff" stroke-opacity=".4"/>${cover(10, 78, 14)}${two(28, 79)}`),
  gnome: screen(`<path d="M0 0h160v16H0z" fill="#111"/><rect x="5" y="2" width="56" height="12" rx="6" fill="#fff" opacity=".18"/>${cover(9, 4, 8)}<rect x="21" y="6" width="33" height="4" rx="2" fill="#fff"/><rect x="68" y="6" width="24" height="4" rx="2" fill="#fff" opacity=".8"/><rect x="40" y="84" width="80" height="13" rx="6" fill="#111" opacity=".6"/>${apps(47, 86, 5, 9, 2.500)}`),
  kde: screen(`<rect x="4" y="76" width="152" height="21" rx="5" fill="#2a2e32"/><rect x="24" y="78.500" width="54" height="16" rx="2.500" fill="#3daee9" opacity=".28" stroke="#3daee9"/><circle cx="14" cy="86.500" r="5" fill="none" stroke="#3daee9" stroke-width="2"/>${cover(27, 80.500, 12)}${two(43, 81)}${apps(88, 81.500, 4, 10, 2)}`),
};
STYLES.widget = WIDGETS.windows;
const widgetAt = (at) => screen(`<path d="M0 76h160v24H0z" fill="#202024"/>${apps(55, 82, 4, 10, 2)}<rect x="${at === 'left' ? 5 : 113}" y="79" width="42" height="18" rx="3" fill="#7cc4ff" opacity="${at === 'manual' ? 0 : 0.9}"/>${at === 'manual' ? '<rect x="59" y="54" width="42" height="18" rx="3" fill="#7cc4ff"/><path d="M50 63H36m6-6l-6 6 6 6M110 63h14m-6-6l6 6-6 6" fill="none" stroke="#fff" stroke-width="2.500" stroke-linecap="round" stroke-linejoin="round"/>' : ''}`);
// One of the Widget's choices, large: its icon, its lines, its background.
const G2 = {
  phone: '<rect x="7" y="2.500" width="10" height="19" rx="2.500"/><path d="M11 18.500h2"/>', date: '<rect x="4" y="5" width="16" height="15" rx="2.500"/><path d="M4 10h16M8 3v4M16 3v4"/>', clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>', bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3.500V7M14 3.500V7M10 17v3.500M14 17v3.500M3.500 10H7M3.500 14H7M17 10h3.500M17 14h3.500"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4"/>', shelf: '<path d="M4 13h4l1.500 3h5L16 13h4M4 13l3-8h10l3 8v6H4z"/>', lines: '<path d="M5 8h14M5 16h9"/>', text: '<path d="M5 6V4.500h14V6M12 4.500v15M9 19.500h6"/>', turns: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>',
};
const sign = (id, x, y, s2, c = '#fff') => `<g transform="translate(${x} ${y}) scale(${s2 / 24})" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${G2[id]}</g>`;
const word = (x, y, t, size2, o2 = 1, w2 = 600) => `<text x="${x}" y="${y}" font-family="Segoe UI, system-ui, sans-serif" font-size="${size2}" font-weight="${w2}" fill="#fff" opacity="${o2}">${t}</text>`;
const KEYS3 = (x, y) => `<g transform="translate(${x} ${y})" fill="#fff"><path d="M0 0v10h2V0zM10 0L3 5l7 5zM18 0h3v10h-3zM23.500 0h3v10h-3zM34 0l7 5-7 5zM42 0v10h2V0z"/></g>`;
function chip({ i = 'cover', a = '', b = '', plate = 'hover', r = 6, keys = false, only = false, one = false }) {
  const w = only ? 46 : keys ? 142 : one ? 142 : 112, x = 80 - w / 2, tx = i ? x + 42 : x + 12;
  const mark = i === 'cover' ? cover(x + 9, 37, 26) : i === 'notchie' ? `<g transform="translate(${x + 22 - 30} ${50 - 21.500})">${Face.picture('notchie', 'happy', { id: 'w' })}</g>` : i ? sign(i, x + 10, 38, 24) : '';
  const back2 = { hover: '<rect @ fill="#fff" opacity=".1"/>', always: '<rect @ fill="#fff" opacity=".17" /><rect @ fill="none" stroke="#fff" stroke-opacity=".2"/>', solid: '<rect @ fill="#3a3a42" stroke="#fff" stroke-opacity=".14"/>', none: '' }[plate].replace(/@/g, `x="${x}" y="28" width="${w}" height="44" rx="${r}"`);
  const text = only ? '' : one ? `${word(tx, 54.500, a, 12.500)}${word(tx + 7 + a.length * 6.900, 54.500, b, 12.500, 0.6, 400)}` : `${word(tx, 47.500, a, 12.500)}${b ? word(tx, 63, b, 11.500, 0.6, 400) : ''}`;
  return svg(`<defs>${COVER}</defs><rect width="160" height="100" fill="#202024"/>${back2}${mark}${text}${keys ? KEYS3(x + 88, 45) : ''}`);
}
const SHOW = { auto: ['turns', 'Automatic', 'What fits'], device: ['phone', 'Pixel', '80%'], next: ['date', 'Lunch', 'In 12 min'], date: ['date', 'Friday', 'Dec 25'], time: ['clock', '10:20', 'Fri, Dec 25'], battery: ['bolt', '82%', 'Charging'], system: ['chip', 'CPU 18%', 'Memory 58%'], notif: ['bell', 'Ada', 'On my way'], shelf: ['shelf', '3 files', 'On the shelf'], lines: ['lines', 'Line 1', 'Line 2'], text: ['text', 'Your text', 'Second line'], turns: ['turns', 'In turn', 'One by one'] };
const says3 = (v) => { const [i, a, b] = SHOW[v]; return chip({ i, a, b }); };
const SONG3 = { a: 'Song', b: 'Artist' };
const CHIPS = {
  wLines: { two: chip(SONG3), one: chip({ ...SONG3, one: true }), icon: chip({ only: true }) },
  wIcon: { auto: chip(SONG3), notchie: chip({ ...SONG3, i: 'notchie' }), symbol: chip({ ...SONG3, i: 'phone' }), none: chip({ ...SONG3, i: '' }) },
  wPlate: { auto: chip(SONG3), always: chip({ ...SONG3, plate: 'always' }), solid: chip({ ...SONG3, plate: 'solid' }), none: chip({ ...SONG3, plate: 'none' }) },
  wRound: { auto: chip({ ...SONG3, plate: 'always', r: 5 }), square: chip({ ...SONG3, plate: 'always', r: 0 }), soft: chip({ ...SONG3, plate: 'always', r: 11 }), round: chip({ ...SONG3, plate: 'always', r: 22 }) },
  wKeys: { auto: chip({ ...SONG3, plate: 'always' }), on: chip({ ...SONG3, keys: true, plate: 'always' }), off: chip(SONG3) },
};
const bar3 = (body) => screen(`<path d="M0 80h160v20H0z" fill="#202024"/>${body}`);
const GROW = {
  here: bar3(`<rect x="6" y="38" width="84" height="58" rx="5" fill="#2c2c32" stroke="#fff" stroke-opacity=".25"/>${cover(13, 45, 18)}${two(37, 48)}<path d="M48 78l0 13 3.500-3 2.500 5.500 3-1.300-2.500-5.500 4.500-.4z" fill="#fff" stroke="#111"/>`),
  above: bar3(`<rect x="6" y="22" width="84" height="50" rx="5" fill="#2c2c32" stroke="#fff" stroke-opacity=".25"/>${cover(13, 29, 18)}${two(37, 32)}<rect x="6" y="82" width="46" height="15" rx="3" fill="#fff" opacity=".14"/>`),
};
const shade = (fill, more = '') => svg(`<defs>${WALL}${MICA}</defs><rect width="160" height="100" fill="url(#w)"/><circle cx="118" cy="30" r="26" fill="#ff8fb1"/><circle cx="36" cy="78" r="22" fill="#ffd166"/><rect x="26" y="22" width="108" height="58" rx="8" fill="${fill}" stroke="#fff" stroke-opacity=".3"/>${more}${cover(36, 32, 20)}${two(63, 36)}`);
const PANEL3 = { taskbar: svg(`<defs>${WALL}${COVER}</defs><rect width="160" height="100" fill="url(#w)"/><circle cx="118" cy="30" r="26" fill="#ff8fb1"/><rect y="76" width="160" height="24" fill="#232326"/><rect x="14" y="24" width="96" height="72" rx="7" fill="#27272a" stroke="#fff" stroke-opacity=".16"/>${cover(24, 34, 20)}${two(51, 38)}${apps(118, 82, 2, 12, 3)}`), acrylic: shade('url(#y)', '<defs><filter id="f"><feGaussianBlur stdDeviation="9"/></filter><clipPath id="q"><rect x="26" y="22" width="108" height="58" rx="8"/></clipPath></defs><g clip-path="url(#q)" filter="url(#f)" opacity=".75"><circle cx="118" cy="30" r="24" fill="#ff8fb1"/><circle cx="36" cy="78" r="20" fill="#ffd166"/></g>'), mica: shade('url(#m)'), solid: shade('#232323') };
const TONES = { auto: svg(`<defs>${WALL}</defs><rect width="160" height="100" fill="url(#w)"/><path d="M44 32h36v36H44a18 18 0 0 1 0-36z" fill="#f4f4f6"/><path d="M80 32h36a18 18 0 0 1 0 36H80z" fill="#222226"/>${eyes(68, 50, 0.9, '#111')}${eyes(100, 50, 0.9)}`), light: svg(`<defs>${WALL}</defs><rect width="160" height="100" fill="url(#w)"/><rect x="26" y="32" width="108" height="36" rx="18" fill="#f4f4f6"/>${eyes(80, 50, 1.1, '#111')}`), dark: svg(`<defs>${WALL}</defs><rect width="160" height="100" fill="url(#w)"/><rect x="26" y="32" width="108" height="36" rx="18" fill="#222226"/>${eyes(80, 50, 1.1)}`) };
const place = (at) => {
  if (at === 'left' || at === 'right') { const l = at === 'left'; return screen(`<rect x="${l ? 6 : 142}" y="28" width="12" height="44" rx="6" fill="#000"/>${eyes(l ? 12 : 148, 50, 0.4)}<rect x="${l ? 23 : 85}" y="12" width="52" height="76" rx="9" fill="#000" opacity=".32"/>`); }
  if (at === 'manual') return screen(`<rect x="74" y="44" width="44" height="12" rx="6" fill="#000"/>${eyes(96, 50, 0.45)}<path d="M96 25v10m-4-6l4-4 4 4M96 75V65m-4 6l4 4 4-4M55 50h10m-6-4l-4 4 4 4M137 50h-10m6-4l4 4-4 4" fill="none" stroke="#fff" stroke-width="2.500" stroke-linecap="round" stroke-linejoin="round"/>`);
  const w = 44, x = at.endsWith('left') ? 6 : at.endsWith('right') ? 160 - w - 6 : 80 - w / 2, y = at.startsWith('bottom') ? 82 : 6;
  return screen(`<rect x="${x}" y="${y}" width="${w}" height="12" rx="6" fill="#000"/>${eyes(x + w / 2, y + 6, 0.45)}`);
};
const { SIZES } = require('./geo.js');
const size = (id) => { const [k, q] = SIZES[id], z = k * q; return screen(`<g transform="translate(80 50) scale(${(z * 1.05).toFixed(3)})"><rect x="-58" y="-11" width="116" height="22" rx="11" fill="#000"/>${cover(-52, -7, 14)}${dots(38, 0)}${eyes(0, 0, 0.75)}</g>`); };
const face = (id) => svg(`<rect width="160" height="100" fill="#0b0b0d"/>${id === 'none' ? '<path d="M66 50h28" stroke="#fff" stroke-opacity=".25" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 7"/>' : `<g transform="translate(20 4) scale(2)">${Face.picture(id, 'happy')}</g>`}`);
const theme = (id) => { const c = THEMES[id]; return svg(`<defs>${WALL}${MICA}${GLASS}<linearGradient id="r"><stop stop-color="#d6336c"/><stop offset=".35" stop-color="#8a4be0"/><stop offset=".7" stop-color="#2563eb"/><stop offset="1" stop-color="#0e9f6e"/></linearGradient></defs><rect width="160" height="100" fill="url(#w)"/><rect x="30" y="32" width="100" height="36" rx="18" fill="${c}"${['glass', 'dynamic'].includes(id) ? ' stroke="#fff" stroke-opacity=".4"' : ''}/>${eyes(80, 50, 1.150, id === 'white' ? '#111' : '#fff')}`); };
const RIGHT = {
  dots: `${dots(72, 50).replace(/r="1.6"/g, 'r="4"').replace(/cx="(\d+)"/g, (m, x) => `cx="${80 + (x - 77) * 3}"`)}`,
  pause: '<rect x="68" y="34" width="8" height="32" rx="3" fill="#fff"/><rect x="84" y="34" width="8" height="32" rx="3" fill="#fff"/>',
  bars: [[62, 18], [72, 34], [82, 24], [92, 38]].map(([x, h]) => `<rect x="${x}" y="${50 - h / 2}" width="6" height="${h}" rx="3" fill="#fff"/>`).join(''),
};
const right = (id) => svg(`<rect width="160" height="100" fill="#0b0b0d"/>${RIGHT[id]}`);
const HAND = '<path d="M0 0l11 28 5.500-11.500L28 12z" fill="#fff" stroke="#222" stroke-width="1.800" stroke-linejoin="round"/>';
const OPEN = {
  click: screen(`<rect x="50" y="8" width="60" height="16" rx="8" fill="#000"/><g transform="translate(82 26)">${HAND}<path d="M-6-6l-5-5M0-9v-7M8-7l4-5" stroke="#fff" stroke-width="2.500" stroke-linecap="round"/></g>`),
  hover: screen(`<rect x="50" y="8" width="60" height="16" rx="8" fill="#000"/><g transform="translate(82 26)">${HAND}</g>`),
  hold: screen(`<rect x="50" y="8" width="60" height="16" rx="8" fill="#000"/><g transform="translate(82 30)"><circle r="11" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="3"/><path d="M0-11a11 11 0 1 1-10.500 8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>${HAND}</g>`),
};
// The small card first, or all of the tray at once.
const POINTER = (x, y) => `<path d="M${x} ${y}l0 21 5.500-5 4 9 5-2.200-4-8.800 7.500-.6z" fill="#fff" stroke="#111" stroke-width="1.600" stroke-linejoin="round"/>`;
const PEEKS = {
  card: screen(`<rect x="44" y="6" width="72" height="36" rx="11" fill="#000"/>${cover(50, 11, 13)}${eyes(80, 18, 0.62)}<circle cx="105" cy="17" r="5" fill="#fff" opacity=".3"/><rect x="50" y="29" width="34" height="3" rx="1.500" fill="#fff"/><rect x="50" y="35" width="22" height="2.500" rx="1.200" fill="#fff" opacity=".5"/>${POINTER(94, 33)}`),
  tray: screen(`<rect x="22" y="6" width="116" height="76" rx="14" fill="#000"/>${cover(31, 14, 20)}<rect x="57" y="18" width="36" height="3.500" rx="1.700" fill="#fff"/><rect x="57" y="26" width="24" height="2.500" rx="1.200" fill="#fff" opacity=".5"/>${eyes(121, 24, 0.8)}<rect x="31" y="42" width="98" height="2.500" rx="1.200" fill="#fff" opacity=".22"/><rect x="31" y="42" width="38" height="2.500" rx="1.200" fill="#ff8fb1"/><path d="M76 51v8M84 51v8" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect x="40" y="67" width="24" height="9" rx="4.500" fill="#ff8fb1"/>${[74, 87, 100, 113].map((x) => `<circle cx="${x}" cy="71.500" r="2.200" fill="#fff" opacity=".5"/>`).join('')}${POINTER(100, 46)}`),
};
const MAKE = { peek: (v) => PEEKS[v], style: (v) => STYLES[v], width: (v) => WIDTHS[v], clock: (v) => CLOCKS[v], alive: (v) => ALIVE[v], place, size, face, theme, right, wShow: says3, ...Object.fromEntries(Object.keys(CHIPS).map((k) => [k, (v) => CHIPS[k][v]])), wGrow: (v) => GROW[v], wPanel: (v) => PANEL3[v], tone: (v) => TONES[v], widget: (v) => WIDGETS[v], widgetAt, open: (v) => OPEN[v], peekOpen: (v) => OPEN[v] };
const made = new Map();
const of = (key, value) => { const k = `${key}/${value}`; if (!made.has(k)) made.set(k, MAKE[key](value)); return made.get(k); };

module.exports = { of, has: (key) => key in MAKE };
