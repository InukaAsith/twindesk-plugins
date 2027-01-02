// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE. By hardiksethi22.
// The one file you cast, for the TV to fetch: behind an address no one can guess, only while it's cast.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { addresses } = require('./find.js');

const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/x-msvideo', ts: 'video/mp2t', m2ts: 'video/mp2t', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg' };
const typeOf = (name) => TYPES[path.extname(name).slice(1).toLowerCase()] || '';

// This computer's address on the TV's network.
function facing(tv, all = addresses()) {
  const n = (ip) => ip.split('.').reduce((a, x) => a * 256 + Number(x), 0);
  const near = all.filter((a) => { const m = n(a.netmask || '255.255.255.0'); return (n(a.address) & m) === (n(tv) & m); }).sort((a, b) => n(b.netmask || '0.0.0.0') - n(a.netmask || '0.0.0.0'))[0];
  const a = near || all.find((x) => !x.internal);
  if (!a) throw new Error('This computer isn’t on a network.');
  return a.address;
}

// 'bytes=a-b' → {from, to}; null: all of it; false: there's no such part.
function part(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || !(m[1] || m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - m[2]), to = m[1] && m[2] ? Math.min(size - 1, m[2]) : size - 1;
  return from <= to && from < size ? { from, to } : false;
}

// → {url, title, type, close()}
async function serve(file, tv) {
  const { size } = await fs.promises.stat(file), type = typeOf(file), name = path.basename(file), here = facing(tv);
  if (!type) throw new Error('TVs can’t play this kind of file.');
  const secret = `/${crypto.randomBytes(16).toString('hex')}/`;
  const server = http.createServer((req, res) => {
    const get = req.method === 'GET';
    if (!(get || req.method === 'HEAD') || !req.url.startsWith(secret)) { res.writeHead(404); res.end(); return; }
    const p = part(req.headers.range, size), head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'transferMode.dlna.org': 'Streaming', 'contentFeatures.dlna.org': 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000' };
    if (p === false) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    const { from, to } = p || { from: 0, to: size - 1 };
    res.writeHead(p ? 206 : 200, { ...head, 'Content-Length': to - from + 1, ...(p && { 'Content-Range': `bytes ${from}-${to}/${size}` }) });
    if (!get || !size) { res.end(); return; }
    const read = fs.createReadStream(file, { start: from, end: to, highWaterMark: 256 * 1024 });
    read.on('error', () => res.destroy());
    res.on('close', () => read.destroy()); // the TV jumps about: what it no longer wants isn't read
    read.pipe(res);
  });
  await new Promise((r, no) => { server.once('error', no); server.listen(0, here, r); });
  return {
    url: `http://${here}:${server.address().port}${secret}${encodeURIComponent(name)}`, title: path.parse(name).name, type,
    close: () => { server.close(); if (server.closeAllConnections) server.closeAllConnections(); },
  };
}

module.exports = { serve, typeOf, facing, part };
