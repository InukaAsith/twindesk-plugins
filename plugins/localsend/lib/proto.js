// TwinDesk plugins. GPL-3.0, see LICENSE.
// The LocalSend protocol's data (github.com/localsend/protocol, v2.2 and v1): what another device says, checked and
// cut to size, and file names made safe for every system. No I/O. Everything that comes in here is untrusted.
'use strict';

const VERSION = '2.2';
const PORT = 53317;
const GROUP = '224.0.0.167';
const MAX_FILES = 5000;
const MAX_BODY = 4 * 1024 * 1024; // a request's JSON
const MAX_TEXT = 1024 * 1024; // a text message
const MAX_NAME = 180; // bytes of UTF-8: every system takes 255, a number may follow
const TYPES = ['mobile', 'desktop', 'web', 'headless', 'server'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g; // control and direction marks
const line = (v, max) => (typeof v === 'string' ? [...v.slice(0, max * 4).toWellFormed().replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('') : '');
const portOf = (v, d = PORT) => (Number.isInteger(v) && v > 0 && v < 65536 ? v : d);
// Certificates' fingerprints compare as hex, whatever the case; other devices' are any short string.
const print = (v) => line(v, 200).replace(/:/g, '').toUpperCase();
const isV1 = (d) => /^1(\.|$)/.test(d.version);

// Who a device says it is. A v1 one leaves out version, port and protocol.
function info(v) {
  if (!isObj(v) || !line(v.alias, 60)) return null;
  return {
    alias: line(v.alias, 60), version: /^\d{1,3}\.\d{1,3}$/.test(v.version) ? v.version : '1.0', model: line(v.deviceModel, 60),
    type: TYPES.includes(v.deviceType) ? v.deviceType : 'desktop', fp: print(v.fingerprint), port: portOf(v.port),
    protocol: v.protocol === 'http' ? 'http' : 'https', download: v.download === true,
  };
}

// The files of prepare-upload (v2) or send-request (v1) → [{id, name, size, type, sha256, preview, modified}]; throws a reason.
function files(v) {
  if (!isObj(v)) throw new Error('files');
  const all = Object.entries(v);
  if (!all.length || all.length > MAX_FILES) throw new Error('number of files');
  return all.map(([id, f]) => {
    if (!isObj(f) || !id || id.length > 200 || typeof f.fileName !== 'string' || !f.fileName || f.fileName.length > 4000) throw new Error('file name');
    if (!Number.isSafeInteger(f.size) || f.size < 0) throw new Error('size');
    const sha = f.sha256 === undefined || f.sha256 === null || f.sha256 === '' ? '' : String(f.sha256).toLowerCase();
    if (sha && !/^[0-9a-f]{64}$/.test(sha)) throw new Error('sha256');
    const at = isObj(f.metadata) && typeof f.metadata.modified === 'string' ? Date.parse(f.metadata.modified) : NaN;
    return { id, name: f.fileName, size: f.size, type: line(f.fileType, 100), sha256: sha, preview: typeof f.preview === 'string' ? f.preview : '', modified: at > 0 && at < Date.now() + 86400000 ? at : 0 };
  });
}

// One text file that carries all of its text as the preview is a message: there is nothing left to transfer.
function message(list) {
  const f = list.length === 1 && list[0];
  if (!f || !/^text(\/|$)/.test(f.type) || !f.preview) return '';
  const bytes = Buffer.byteLength(f.preview);
  return bytes <= MAX_TEXT && (f.size === bytes || f.size === f.preview.length) ? f.preview.toWellFormed() : '';
}

// Cut to max bytes of UTF-8, never inside a character.
function cut(s, max) {
  let out = '', n = 0;
  for (const c of s) { n += Buffer.byteLength(c); if (n > max) break; out += c; }
  return out;
}

// One part of a path, safe on Windows, Mac and Linux.
function safePart(v) {
  let s = String(v).slice(0, 4000).toWellFormed().normalize('NFC').replace(HIDDEN, '').replace(/[\\/:*?"<>|]/g, '_').trim().replace(/^\.+/, '_');
  if (Buffer.byteLength(s) > MAX_NAME) {
    const ext = (/\.[^. ]{1,16}$/.exec(s) || [''])[0];
    s = cut(s.slice(0, s.length - ext.length), MAX_NAME - Buffer.byteLength(ext)) + ext;
  }
  s = s.replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])\s*(\.|$)/i.test(s)) s = `_${s}`;
  return s || 'file';
}

// A name from another device → ['folder', …, 'file']: inside the folder it's saved in, whatever it said.
function safePath(name) {
  const parts = String(name).split(/[\\/]+/).filter((p) => p.trim() && !/^\.+$/.test(p.trim()));
  if (parts.length > 1 && /^[a-z]:$/i.test(parts[0])) parts.shift(); // C:\…
  const at = parts.slice(-1), dirs = parts.slice(0, -1).slice(0, 16);
  return [...dirs, ...(at.length ? at : ['file'])].map(safePart);
}

// The first web link in a text.
function link(text) {
  const m = /https?:\/\/[^\s<>"'`]+/i.exec(text.slice(0, 20000));
  try { const u = new URL(m[0].replace(/[).,;!?\]]+$/, '')); return !u.username && u.href.length < 2000 ? u.href : ''; } catch (_) { return ''; }
}

const MIME = {
  image: { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp', heic: 'heic', bmp: 'bmp', svg: 'svg+xml' },
  video: { mp4: 'mp4', mov: 'quicktime', mkv: 'x-matroska', webm: 'webm' }, audio: { mp3: 'mpeg', m4a: 'mp4', wav: 'wav', flac: 'flac', ogg: 'ogg' },
  text: { txt: 'plain', md: 'markdown', csv: 'csv', html: 'html' }, application: { pdf: 'pdf', zip: 'zip', json: 'json', apk: 'vnd.android.package-archive' },
};
function mime(name) {
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(name) || ['', ''])[1].toLowerCase();
  for (const [kind, m] of Object.entries(MIME)) if (Object.hasOwn(m, ext)) return `${kind}/${m[ext]}`;
  return 'application/octet-stream';
}
const mimeV1 = (t) => (t === 'application/pdf' ? 'pdf' : /^(image|video|text)\//.test(t) ? t.split('/')[0] : 'other');

function human(n) {
  if (n < 1024) return `${Math.round(n)} B`;
  const u = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1023.95 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
}
const count = (n) => (n === 1 ? '1 file' : `${n} files`);

// An address the person typed: 192.168.1.20, a name, either with :port.
function address(v) {
  const m = /^(?:https?:\/\/)?([a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?)(?::(\d{1,5}))?\/?$/i.exec(String(v || '').trim());
  if (!m || (/^[\d.]+$/.test(m[1]) && !require('net').isIPv4(m[1]))) return null;
  const port = m[2] ? Number(m[2]) : PORT;
  return port > 0 && port < 65536 ? { host: m[1].toLowerCase(), port } : null;
}

module.exports = { VERSION, PORT, GROUP, MAX_FILES, MAX_BODY, MAX_TEXT, isObj, line, print, isV1, info, files, message, safePart, safePath, link, mime, mimeV1, human, count, address };
