// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The taskbar, the Dock and the desktop behind it, for the Widget and the see-through backgrounds. Everything is read once, when it
// is wanted, and again only when it may have changed; nothing here runs by itself.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const run = (file, args) => new Promise((ok) => { execFile(file, args, { timeout: 4000, maxBuffer: 4 << 20, windowsHide: true }, (e, out) => ok(e ? '' : String(out))); });
const num = (text, name) => { const m = new RegExp(`\\b${name}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i').exec(text); return m ? parseInt(m[1], 16) : null; };

// How wide the Dock is, about: what it has in it, as `defaults read com.apple.dock` says. (Its own window says so only to an app with
// Accessibility.) An app that is open but not kept there isn't in it: that is what dragging the widget is for.
function dockOf(text) {
  if (!text) return null;
  if (/orientation = "?(left|right)/.test(text)) return { dock: 0 };
  const tile = Number((/\btilesize = "?([\d.]+)/.exec(text) || [])[1]) || 48, n = (text.match(/"tile-type" =/g) || []).length;
  return { dock: Math.round((n + 2) * tile * 1.17 + 34) }; // and the Finder and the Trash
}
// What is already there: {dock} on a Mac; on Windows {left: its apps start at the left, widgets: its own Widgets button shows}
async function facts(os) {
  if (os === 'mac') return dockOf(await run('/usr/bin/defaults', ['read', 'com.apple.dock'])) || {};
  if (os !== 'win') return {};
  const t = await run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced']);
  return { left: num(t, 'TaskbarAl') === 0, widgets: num(t, 'TaskbarDa') === 1 };
}

// Is the taskbar a light one? (Windows has a colour for it of its own.)
function light() {
  const { nativeTheme: t } = require('electron');
  return !(process.platform === 'win32' && typeof t.shouldUseDarkColorsForSystemIntegratedUI === 'boolean' ? t.shouldUseDarkColorsForSystemIntegratedUI : t.shouldUseDarkColors);
}

// The wallpaper's file on Linux, as whoever draws it has it: swaybg, hyprpaper, swww, KDE Plasma, GNOME and its like. '' if nobody says.
async function paper(home = require('os').homedir()) {
  const read = (f) => fs.promises.readFile(f, 'utf8').catch(() => ''), there = (f) => { f = String(f || '').trim().replace(/^file:\/\//, '').replace(/^~(?=\/)/, home); try { f = decodeURIComponent(f); } catch (_) { /* as it is */ } return f.startsWith('/') && fs.existsSync(f) && fs.statSync(f).isFile() ? f : ''; };
  const desk = String(process.env.XDG_CURRENT_DESKTOP || '').toLowerCase(), conf = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  if (desk.includes('kde')) return there((/^Image=(.+)$/m.exec(await read(path.join(conf, 'plasma-org.kde.plasma.desktop-appletsrc'))) || [])[1]);
  if (!/gnome|cinnamon|unity|budgie|pantheon/.test(desk)) {
    const bg = await run('pgrep', ['-a', 'swaybg']), a = there((/(?:-i|--image)[ =](.+?)(?= -[a-z]\b| --|$)/m.exec(bg) || [])[1]);
    if (a) return a;
    const w = there((/image: (.+)$/m.exec(await run('swww', ['query'])) || [])[1]);
    if (w) return w;
    const h = await read(path.join(conf, 'hypr/hyprpaper.conf')), b = there((/^\s*wallpaper\s*=\s*[^,\n]*,\s*(?:contain:|tile:)?(.+)$/m.exec(h) || /^\s*path\s*=\s*(.+)$/m.exec(h) || [])[1]);
    if (b) return b;
  }
  for (const k of ['picture-uri-dark', 'picture-uri']) { const f = there((/'(.*)'/.exec(await run('gsettings', ['get', 'org.gnome.desktop.background', k])) || [])[1]); if (f) return f; }
  return '';
}
const OWN = () => path.join(process.env.APPDATA || '', 'Microsoft/Windows/Themes/TranscodedWallpaper');
async function winPaper() {
  const t = await run('reg', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper']), file = ((/REG_SZ\s+(.+?)\s*$/m.exec(t) || [])[1] || '').trim();
  return file && !fs.existsSync(file) ? OWN() : file;
}
// Where the screen may not be looked at (Wayland, an old driver on Windows), glass shows the wallpaper that is behind it: its part at r ({x, y, width, height}
// on display d), filling the display as wallpapers do. As Back.look; null if there is none.
let big = { key: '', image: null };
async function wall(d, r, os = 'linux') {
  let file = '';
  if (os === 'win') { file = await winPaper(); if (file && fs.existsSync(OWN())) file = OWN(); } else file = await paper(); // (Windows keeps its own copy, in a kind that can be read)
  if (!file) return null;
  const at = await fs.promises.stat(file), key = `${file}/${at.mtimeMs}/${d.width}/${d.height}`;
  if (at.size > 60 << 20) return null;
  if (big.key !== key) {
    const i = require('electron').nativeImage.createFromBuffer(await fs.promises.readFile(file));
    if (i.isEmpty()) return null;
    const s = i.getSize(), k = Math.max(d.width / s.width, d.height / s.height), w = Math.max(d.width, Math.round(s.width * k)), h = Math.max(d.height, Math.round(s.height * k));
    big = { key, image: i.resize({ width: w, height: h, quality: 'good' }).crop({ x: (w - d.width) >> 1, y: (h - d.height) >> 1, width: d.width, height: d.height }) };
  }
  const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y)), c = { x, y, width: Math.min(d.width, Math.round(r.x + r.width)) - x, height: Math.min(d.height, Math.round(r.y + r.height)) - y };
  if (c.width < 2 || c.height < 2) return null;
  return { url: `data:image/jpeg;base64,${big.image.crop(c).toJPEG(85).toString('base64')}`, x: c.x - r.x, y: c.y - r.y, width: c.width, height: c.height, wall: true };
}

// Mica is the desktop's own picture, very blurred, under a tint. So it is made of a tiny picture of it, once: no blur runs, and
// nothing is looked at while it shows. → a data: URL, or ''
let mica = { key: '', url: '' };
async function desktop(os) {
  const { nativeImage } = require('electron');
  let file = '';
  if (os === 'win') {
    file = await winPaper();
  } else if (os === 'linux') {
    file = await paper();
  }
  if (!file) return '';
  try {
    const at = (await fs.promises.stat(file)), key = `${file}/${at.mtimeMs}/${at.size}`;
    if (mica.key === key) return mica.url;
    if (at.size > 60 << 20) return '';
    let i = null;
    if (os === 'win') { try { i = await nativeImage.createThumbnailFromPath(file, { width: 256, height: 256 }); } catch (_) { /* read below */ } }
    if (!i || i.isEmpty()) i = nativeImage.createFromBuffer(await fs.promises.readFile(file));
    if (i.isEmpty()) return '';
    // Down to a few points and up again: that is its blur.
    const url = i.resize({ width: 5, height: 3, quality: 'best' }).resize({ width: 112, height: 64, quality: 'best' }).toDataURL();
    mica = { key, url };
    return url;
  } catch (_) { return ''; }
}

// The colour there is most of. px: BGRA
function most(px) {
  const seen = new Map();
  for (let i = 0; i + 3 < px.length; i += 4) {
    const k = (px[i + 2] >> 3) << 10 | (px[i + 1] >> 3) << 5 | px[i] >> 3, x = seen.get(k) || [0, 0, 0, 0];
    x[0]++; x[1] += px[i + 2]; x[2] += px[i + 1]; x[3] += px[i]; seen.set(k, x);
  }
  const best = [...seen.values()].sort((a, b) => b[0] - a[0])[0];
  return best ? `#${best.slice(1).map((v) => Math.round(v / best[0]).toString(16).padStart(2, '0')).join('')}` : '';
}
// The colour on the screen in one of the areas ({x, y, width, height}, on the display), the first that has any. One look, when asked.
async function colour(display, areas) {
  const { desktopCapturer } = require('electron');
  const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: display.width, height: display.height } });
  const s = all.find((x) => String(x.display_id) === String(display.id)) || all[0], i = s && s.thumbnail;
  if (!i || i.isEmpty()) throw new Error('The screen can’t be read here');
  const at = i.getSize(), k = at.width / display.width;
  for (const a of areas) {
    const x = Math.max(0, Math.round(a.x * k)), y = Math.max(0, Math.round(a.y * k)), r = { x, y, width: Math.min(at.width - x, Math.round(a.width * k)), height: Math.min(at.height - y, Math.round(a.height * k)) };
    if (r.width > 0 && r.height > 0) { const c = most(i.crop(r).toBitmap()); if (c) return c; }
  }
  throw new Error('The screen can’t be read here');
}

module.exports = { facts, dockOf, light, desktop, paper, wall, most, colour };
