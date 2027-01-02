// TwinDesk plugins. GPL-3.0, see LICENSE.
// Token-gated HTTP/1.1 Range server for serving one explicitly picked local media file to a TV.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream');

const READ_CHUNK_BYTES = 1024 * 1024;

const MIME = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

function mimeFor(filePath) {
  return MIME[path.extname(String(filePath || '')).toLowerCase()] || 'application/octet-stream';
}

function ipToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || ''));
  if (!m) return null;
  const nums = m.slice(1).map(Number);
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return (((nums[0] << 24) >>> 0) + (nums[1] << 16) + (nums[2] << 8) + nums[3]) >>> 0;
}

// Pick the local IPv4 address sharing the longest prefix with targetIp (for multi-homed computers).
function pickLocalIp(targetIp, ifaces = os.networkInterfaces()) {
  const target = ipToInt(targetIp);
  let best = '';
  let bestMask = -1;
  let fallback = '';
  for (const list of Object.values(ifaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal && targetIp !== '127.0.0.1' && targetIp !== 'localhost') continue;
      if (!fallback && !a.internal) fallback = a.address;
      const ip = ipToInt(a.address);
      const mask = ipToInt(a.netmask || '255.255.255.0');
      if (target !== null && ip !== null && mask !== null) {
        if (((ip & mask) >>> 0) === ((target & mask) >>> 0) && mask > bestMask) {
          bestMask = mask;
          best = a.address;
        }
      }
    }
  }
  if (targetIp === '127.0.0.1' || targetIp === 'localhost') return '127.0.0.1';
  return best || fallback || '127.0.0.1';
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (size === 0) return { invalid: true };
  let start, end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) return { invalid: true };
  }
  return { start, end };
}

class MediaServer {
  constructor({ bind = '0.0.0.0' } = {}) {
    this.bind = bind;
    this.server = null;
    this.port = 0;
    this.entries = new Map(); // token -> { path, size, mime, name }
  }

  async ensureStarted() {
    if (this.server) return this.port;
    const server = http.createServer((req, res) => this._handle(req, res));
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 70000;
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, this.bind, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    this.server = server;
    this.port = server.address().port;
    return this.port;
  }

  async share(filePath, targetHost) {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) throw new Error('Choose a video or audio file.');
    await this.ensureStarted();
    const token = crypto.randomBytes(16).toString('hex');
    const name = path.basename(filePath).replace(/[^\w.()-]+/g, '_') || 'media';
    const mime = mimeFor(filePath);
    this.entries.set(token, { path: filePath, size: stat.size, mime, name });
    const host = pickLocalIp(targetHost);
    return {
      token,
      url: `http://${host}:${this.port}/media/${token}/${encodeURIComponent(name)}`,
      title: path.basename(filePath, path.extname(filePath)),
      mime,
      size: stat.size,
    };
  }

  revoke(token) {
    if (token) this.entries.delete(token);
  }

  async stop() {
    this.entries.clear();
    const s = this.server;
    this.server = null;
    this.port = 0;
    if (!s) return;
    if (typeof s.closeAllConnections === 'function') s.closeAllConnections();
    await new Promise((resolve) => s.close(() => resolve()));
  }

  _handle(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    const m = /^\/media\/([0-9a-f]{32})(?:\/[^?]*)?(?:\?.*)?$/.exec(req.url || '');
    const entry = m && this.entries.get(m[1]);
    if (!entry) {
      res.writeHead(404);
      return res.end();
    }
    const baseHeaders = {
      'Content-Type': entry.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'transferMode.dlna.org': 'Streaming',
      'contentFeatures.dlna.org': 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000',
    };
    const streamRange = (opts) => pipeline(fs.createReadStream(entry.path, { highWaterMark: READ_CHUNK_BYTES, ...opts }), res, () => {});
    const rangeHeader = req.headers.range;
    if (!rangeHeader) {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': entry.size });
      if (req.method === 'HEAD') return res.end();
      return streamRange({});
    }
    const range = parseRange(rangeHeader, entry.size);
    if (!range) {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': entry.size });
      if (req.method === 'HEAD') return res.end();
      return streamRange({});
    }
    if (range.invalid) {
      res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${entry.size}` });
      return res.end();
    }
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${range.start}-${range.end}/${entry.size}`,
      'Content-Length': range.end - range.start + 1,
    });
    if (req.method === 'HEAD') return res.end();
    return streamRange({ start: range.start, end: range.end });
  }
}

module.exports = {
  mimeFor,
  pickLocalIp,
  parseRange,
  MediaServer,
};
