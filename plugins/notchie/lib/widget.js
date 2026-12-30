// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What the Widget says and how it looks, as the person wants it, and some more of Notchie's settings. Kept in a file of its own (widget.json).
'use strict';

const fs = require('fs');
const os = require('os');

const o = (...l) => l.map(([value, label]) => ({ value, label }));
const LINES = o(['deviceName', 'Device name'], ['deviceBattery', 'Device battery'], ['deviceState', 'Device connection'], ['event', 'Next event'], ['eventTime', 'Time of the next event'], ['weekday', 'Weekday'], ['date', 'Date'], ['time', 'Time'], ['battery', 'Battery of this computer'], ['cpu', 'CPU'], ['memory', 'Memory'], ['notifTitle', 'Latest notification'], ['notifText', 'Its text'], ['files', 'File shelf'], ['text1', 'Custom text 1'], ['text2', 'Custom text 2'], ['none', 'Nothing']);
// What each needs to be known for it.
const NEEDS = { deviceName: 'device', deviceBattery: 'device', deviceState: 'device', battery: 'battery', cpu: 'system', memory: 'system', notifTitle: 'notif', notifText: 'notif', files: 'shelf' };
const OPTIONS = [
  { key: 'wSong', type: 'bool', label: 'Show what is playing', default: true },
  { key: 'wShow', type: 'choice', label: 'When nothing is playing', hint: 'Automatic: the next event, else the connected device, else the date', default: 'date', options: o(['auto', 'Automatic'], ['device', 'Connected device'], ['next', 'Next event or task'], ['date', 'Date'], ['time', 'Time'], ['battery', 'Battery'], ['system', 'CPU and memory'], ['notif', 'Latest notification'], ['shelf', 'File shelf'], ['lines', 'Choose each line'], ['text', 'Custom text'], ['turns', 'Several in turn']) },
  { key: 'wDevice', type: 'text', label: 'Device', default: '', max: 200 },
  { key: 'wLine1', type: 'choice', label: 'First line', default: 'deviceName', options: LINES },
  { key: 'wLine2', type: 'choice', label: 'Second line', default: 'deviceBattery', options: LINES },
  { key: 'wGrow', type: 'choice', label: 'Opens', hint: 'In place: the pointer stays on it', default: 'here', options: o(['here', 'In place'], ['above', 'Beside the bar']) },
  { key: 'wPanel', type: 'choice', label: 'Open panel', default: 'taskbar', options: o(['taskbar', 'Match taskbar'], ['acrylic', 'Acrylic'], ['mica', 'Mica'], ['solid', 'Solid']) },
  { key: 'wBack', type: 'color', label: 'Panel colour', default: '#232323', options: o(['#232323', 'Taskbar dark'], ['#f3f3f3', 'Taskbar light'], ['#000000', 'Black'], ['#1c1c1e', 'Space grey'], ['#2b1738', 'Plum'], ['#0b2a3f', 'Ocean'], ['#17324d', 'Navy'], ['#3b2a6b', 'Violet'], ['#12372a', 'Forest']) },
  { key: 'tone', type: 'choice', label: 'Light or dark', hint: 'Automatic: as the system', default: 'auto', options: o(['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']) },
  { key: 'veil', type: 'number', label: 'Tint', hint: 'Less: more of what is behind it shows', default: 45, min: 0, max: 100 },
  { key: 'glassTint', type: 'color', label: 'Glass colour', default: '#24283a', options: o(['#24283a', 'Clear'], ['#0091ff', 'Blue'], ['#6d7cff', 'Indigo'], ['#db34f2', 'Purple'], ['#ff375f', 'Pink'], ['#ff4245', 'Red'], ['#ff9230', 'Orange'], ['#ffd600', 'Yellow'], ['#30d158', 'Green'], ['#00dac3', 'Mint'], ['#3cd3fe', 'Cyan']) },
  { key: 'wTurn', type: 'number', label: 'Time for each', default: 15, min: 5, max: 60 },
  { key: 'wTitle', type: 'text', label: 'First line', default: 'TwinDesk', max: 60 },
  { key: 'wText', type: 'text', label: 'Second line', default: '', max: 80 },
  { key: 'wLines', type: 'choice', label: 'Text', default: 'two', options: o(['two', 'Two lines'], ['one', 'One line'], ['icon', 'Icon only']) },
  { key: 'wIcon', type: 'choice', label: 'Icon', hint: 'Automatic: the cover, or a symbol for what it shows', default: 'auto', options: o(['auto', 'Automatic'], ['notchie', 'Notchie'], ['symbol', 'Symbol'], ['none', 'None']) },
  { key: 'wFont', type: 'number', label: 'Text size', default: 12, min: 10, max: 16 },
  { key: 'wMost', type: 'number', label: 'Maximum text width', default: 150, min: 60, max: 360 },
  { key: 'wPlate', type: 'choice', label: 'Closed background', default: 'auto', options: o(['auto', 'As the system'], ['always', 'Always visible'], ['solid', 'Solid'], ['none', 'None']) },
  { key: 'wRound', type: 'choice', label: 'Corners', default: 'auto', options: o(['auto', 'As the system'], ['square', 'Square'], ['soft', 'Rounded'], ['round', 'Fully rounded']) },
  { key: 'wKeys', type: 'choice', label: 'Media buttons', hint: 'Previous, play or pause, and next beside the song', default: 'auto', options: o(['auto', 'As the system'], ['on', 'Show'], ['off', 'Hide']) },
  { key: 'wTap', type: 'choice', label: 'Click opens', hint: 'Automatic: the page of what it shows', default: 'auto', options: o(['auto', 'Automatic'], ['card', 'Small card'], ['menu', 'Menu'], ['music', 'Music'], ['devices', 'Devices'], ['today', 'Today'], ['notifs', 'Notifications'], ['shelf', 'File shelf']) },
  { key: 'glass', type: 'number', label: 'Liquid Glass', hint: 'From clear to tinted', default: 40, min: 0, max: 100 },
  // Not of the Widget: more than the 80 TwinDesk keeps for a plugin
  { key: 'level', type: 'number', label: 'Glass level', hint: 'How far the black reaches before it melts into glass', default: 50, min: 0, max: 100 },
  { key: 'shut', type: 'choice', label: 'When closed', hint: 'With Liquid glass and Dynamic glass', default: 'black', options: o(['black', 'Black'], ['glass', 'Glass'], ['colour', 'Colour']) },
  { key: 'shutColour', type: 'color', label: 'Closed colour', default: '#1c1c1e', options: o(['#1c1c1e', 'Space grey'], ['#000000', 'Black'], ['#ffffff', 'White'], ['#2b1738', 'Plum'], ['#0b2a3f', 'Ocean']) },
  { key: 'still', type: 'bool', label: 'No animations at all', hint: 'Nothing moves: not the shape, not the face, not the visualizer', default: false },
  { key: 'high', type: 'choice', label: 'Height of the menu', hint: 'Locked: the same for every page', default: 'page', options: o(['page', 'As each page needs'], ['lock', 'Locked']) },
  { key: 'trayHigh', type: 'number', label: 'Locked height', default: 258, min: 214, max: 460 },
  { key: 'show', type: 'choice', label: 'Show Notchie', hint: 'Live: music, a timer, a transfer, a call or news. Otherwise it waits at the edge', default: 'always', options: o(['always', 'Always'], ['live', 'Only while something is live']) },
  { key: 'lyricsLook', type: 'choice', label: 'Lyrics in the menu', default: 'beside', options: o(['beside', 'Beside the song'], ['under', 'Under the song']) },
  { key: 'restLyrics', type: 'bool', label: 'Lyrics on the closed shape', hint: 'The line that is sung, beside the cover', default: true },
  { key: 'notchLine', type: 'bool', label: 'Lyrics under the built-in notch', hint: 'A strip right below it, as wide as Notchie is there', default: true },
  { key: 'lineWide', type: 'number', label: 'Width with lyrics', default: 280, min: 160, max: 520 },
  { key: 'glow', type: 'bool', label: 'Glow', hint: 'Round the cover and behind the lyrics, in the colour of the cover', default: true },
  { key: 'tabHome', type: 'bool', label: 'Home', hint: 'What comes next, ReZume, the newest notification, what plays and the connected devices, as a page of its own', default: false },
  { key: 'cardNews', type: 'bool', label: 'Notifications on the small card', hint: 'It opens at those you haven’t read, beside the time', default: true },
  { key: 'cardLive', type: 'bool', label: 'Live activities on the small card', hint: 'The timer, transfers, ReZume and devices that just connected. Scroll to go from page to page', default: true },
  { key: 'cardShelf', type: 'bool', label: 'File shelf on the small card', hint: 'While there are files on it', default: true },
  { key: 'hello', type: 'bool', label: 'Greeting', hint: 'Good morning, Sweet dreams and so on for a moment, when nothing is going on', default: true },
  { key: 'pending', type: 'bool', label: 'Icon for unviewed notifications', hint: 'Stays on the closed shape until you looked. Opening Notchie opens the notification', default: true },
  { key: 'popReply', type: 'bool', label: 'Reply in the pop-up', hint: 'A text box for messages that take a reply', default: true },
  { key: 'sharedNotes', type: 'bool', label: 'Use Shared notepad', hint: 'The Note page has the notes of that plugin, the same on all your computers', default: true },
];
const DEF = new Map(OPTIONS.map((x) => [x.key, x]));
// The value as it may be, or undefined.
function good(key, v) {
  const d = DEF.get(key);
  if (!d) return undefined;
  if (d.type === 'bool') return typeof v === 'boolean' ? v : undefined;
  if (d.type === 'number') return Number.isFinite(v) ? Math.min(d.max, Math.max(d.min, v)) : undefined;
  if (d.type === 'color') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined;
  if (d.type === 'choice') return d.options.some((x) => x.value === v) ? v : undefined;
  return typeof v === 'string' ? v.slice(0, d.max) : undefined;
}
class Options {
  constructor(file) {
    this.file = file;
    this.now = Object.fromEntries(OPTIONS.map((x) => [x.key, x.default]));
    let had = {};
    try { had = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) { /* none yet */ }
    for (const k of DEF.keys()) { const v = good(k, had[k]); if (v !== undefined) this.now[k] = v; }
  }
  set(key, v) {
    const x = good(key, v);
    if (x === undefined || x === this.now[key]) return false;
    this.now[key] = x;
    fs.writeFileSync(this.file, JSON.stringify(Object.fromEntries(Object.entries(this.now).filter(([k, y]) => y !== DEF.get(k).default))));
    return true;
  }
}

// How busy the processor was since the last time it was asked, 0–100, and how full the memory is.
let last = null;
function load() {
  let idle = 0, all = 0;
  for (const c of os.cpus()) { idle += c.times.idle; for (const t of Object.values(c.times)) all += t; }
  const was = last; last = { idle, all };
  return { cpu: was && all > was.all ? Math.round(100 - (idle - was.idle) / (all - was.all) * 100) : null, memory: Math.round(100 - os.freemem() / os.totalmem() * 100) };
}

module.exports = { NEEDS, OPTIONS, DEF, Options, load };
