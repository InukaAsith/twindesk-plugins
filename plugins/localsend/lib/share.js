// TwinDesk plugins. GPL-3.0, see LICENSE.
// Files for any browser on the network (the protocol's download API): a link, a PIN and a page of its own, over plain
// HTTP as the protocol says, because browsers refuse a self-signed certificate. It ends by itself.
//   new Share({files, pin, gate, me(), changed()})   .page(req, res) → for http.createServer   .api(what, req, res, q, ip) → handled?
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const { mime } = require('./proto.js');
const { ipOf, answer, say, token } = require('./server.js');

const LIFE = 30 * 60 * 1000;

const SCRIPT = `
const $ = (id) => document.getElementById(id), api = '/api/localsend/v2/';
const size = (n) => { let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return (i && n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i]; };
$('ask').addEventListener('submit', async (e) => {
  e.preventDefault();
  let r;
  try { r = await fetch(api + 'prepare-download?pin=' + encodeURIComponent($('pin').value.trim()), { method: 'POST' }); } catch (_) { $('say').textContent = 'The computer can’t be reached.'; return; }
  if (!r.ok) { $('say').textContent = r.status === 401 ? 'That PIN is wrong.' : r.status === 429 ? 'Too many tries. Wait a few minutes.' : 'This link has ended.'; return; }
  const d = await r.json();
  $('ask').hidden = true;
  $('say').textContent = '';
  for (const f of Object.values(d.files)) {
    const a = document.createElement('a'), n = document.createElement('span'), s = document.createElement('small');
    a.href = api + 'download?sessionId=' + encodeURIComponent(d.sessionId) + '&fileId=' + encodeURIComponent(f.id);
    a.download = '';
    n.textContent = f.fileName;
    s.textContent = size(f.size);
    a.append(n, s);
    $('files').append(a);
  }
});`;
const STYLE = `:root{color-scheme:light dark}body{font:16px/1.4 system-ui,sans-serif;max-width:560px;margin:auto;padding:24px 16px}h1{font-size:22px}
a{display:flex;justify-content:space-between;gap:12px;padding:14px 16px;margin:8px 0;border-radius:12px;background:#7f7f7f22;color:inherit;text-decoration:none}a span{overflow-wrap:anywhere}small{opacity:.65;white-space:nowrap}
input,button{font:inherit;padding:10px 14px;border-radius:10px;border:1px solid #7f7f7f66}button{background:#0b7a6b;color:#fff;border:0}`;
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Shared files</title><style>${STYLE}</style>
<h1>Shared files</h1><form id="ask"><label for="pin">PIN shown on the computer</label><p><input id="pin" autocomplete="off" autofocus> <button>Show files</button></p></form><p id="say" role="status"></p><div id="files"></div><script>${SCRIPT}</script></html>`;
const sum = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const CSP = `default-src 'none'; connect-src 'self'; style-src ${sum(STYLE)}; script-src ${sum(SCRIPT)}; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`;

class Share {
  constructor(o) {
    Object.assign(this, o);
    this.files = new Map(o.files.map((f) => [crypto.randomUUID(), f]));
    this.sessions = new Map(); // id → address
    this.until = Date.now() + LIFE;
    this.downloads = 0;
  }

  page(req, res) {
    res.on('error', () => {});
    const url = new URL(req.url, 'http://x');
    const m = /^\/api\/localsend\/v2\/([a-z-]{1,30})$/.exec(url.pathname);
    if (m && this.api(`${req.method} ${m[1]}`, req, res, url.searchParams, ipOf(req))) return;
    if (req.method !== 'GET' || url.pathname !== '/') return say(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(PAGE);
  }

  api(what, req, res, q, ip) {
    if (what === 'POST prepare-download') {
      let id = q.get('sessionId') || '';
      if (this.sessions.get(id) !== ip) { // the same session may ask again
        const no = this.gate.check(this.pin, q.get('pin') || '', ip);
        if (no) { say(res, no, no === 401 ? 'PIN required' : 'Too many requests'); return true; }
        id = token();
        this.sessions.set(id, ip);
        if (this.sessions.size > 100) this.sessions.delete(this.sessions.keys().next().value);
      }
      answer(res, 200, { info: this.me(), sessionId: id, files: Object.fromEntries([...this.files].map(([fid, f]) => [fid, { id: fid, fileName: f.name, size: f.size, fileType: mime(f.name) }])) });
      return true;
    }
    if (what === 'GET download') {
      const f = this.sessions.get(q.get('sessionId') || '') === ip && this.files.get(q.get('fileId') || '');
      if (f) this._file(f, res); else say(res, 403, 'Rejected');
      return true;
    }
    return false;
  }

  _file(f, res) {
    fs.open(f.abs, 'r', (e, fd) => {
      if (e) return say(res, 404, 'That file isn’t there any more');
      return fs.fstat(fd, (x, st) => {
        if (x || !st.isFile() || res.destroyed) { fs.close(fd, () => {}); return say(res, 404, 'That file isn’t there any more'); }
        const name = f.name.split('/').pop();
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
        });
        this.downloads++;
        this.changed();
        if (!st.size) { fs.close(fd, () => {}); return res.end(); }
        const s = fs.createReadStream('', { fd, end: st.size - 1 });
        s.on('error', () => res.destroy());
        res.on('close', () => s.destroy());
        return s.pipe(res);
      });
    });
  }
}

module.exports = { Share, LIFE };
