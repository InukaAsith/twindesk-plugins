// TwinDesk plugins. GPL-3.0, see LICENSE.
// Requests to another LocalSend device. Its certificate is self-signed, so what counts is its fingerprint: it's checked
// when the connection is made, before a byte of the request leaves.
//   const c = new Client({host, port, protocol, fp})   fp '': any, and c.cert is what it was
//   await c.request(method, path, {json, body: stream, size, type, idle, signal}) → {status, json}
//   c.close()
'use strict';

const http = require('http');
const net = require('net');
const tls = require('tls');
const { fingerprint } = require('./cert.js');
const { MAX_BODY } = require('./proto.js');

const CONNECT_MS = 5000;
const fail = (code, message) => Object.assign(new Error(message), { code });

class Client {
  constructor({ host, port, protocol = 'https', fp = '', connectMs = CONNECT_MS, sockets = 3 }) {
    Object.assign(this, { host, port, protocol, fp, connectMs, cert: '' });
    this.agent = new http.Agent({ keepAlive: true, maxSockets: sockets, timeout: 0 });
    this.agent.createConnection = (_o, done) => { this._connect(done); };
  }

  _connect(done) {
    const secure = this.protocol === 'https';
    const s = secure ? tls.connect({ host: this.host, port: this.port, rejectUnauthorized: false }) : net.connect({ host: this.host, port: this.port });
    let over = false;
    const end = (e) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      s.removeListener('error', end);
      if (e) { s.on('error', () => {}); s.destroy(); done(e); } else done(null, s);
    };
    const timer = setTimeout(() => end(fail('ETIMEDOUT', 'no answer')), this.connectMs);
    s.on('error', end);
    s.once('close', () => end(fail('ECONNRESET', 'closed')));
    s.once(secure ? 'secureConnect' : 'connect', () => {
      s.setNoDelay(true);
      if (secure) {
        const c = s.getPeerCertificate();
        this.cert = c && c.raw ? fingerprint(c.raw) : '';
        if (!this.cert || (this.fp && this.cert !== this.fp)) return end(fail('FINGERPRINT', 'another certificate'));
      }
      return end();
    });
  }

  request(method, path, { json, body, size = 0, type = 'application/json', idle = 15000, signal } = {}) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(fail('ABORT', 'cancelled'));
      const data = json === undefined ? null : Buffer.from(JSON.stringify(json));
      const headers = data || body ? { 'Content-Type': type, 'Content-Length': data ? data.length : size } : { 'Content-Length': 0 };
      const req = http.request({ agent: this.agent, host: this.host, port: this.port, method, path, headers });
      let over = false;
      const end = (e, v) => {
        if (over) return;
        over = true;
        if (signal) signal.removeEventListener('abort', stop);
        if (body) body.destroy();
        if (e) { req.destroy(); reject(e); } else resolve(v);
      };
      const stop = () => end(fail('ABORT', 'cancelled'));
      if (signal) signal.addEventListener('abort', stop, { once: true });
      req.setTimeout(idle, () => end(fail('ETIMEDOUT', 'no answer')));
      req.on('error', (e) => end(e));
      req.on('close', () => end(fail('ECONNRESET', 'closed')));
      req.on('response', (res) => {
        const parts = [];
        let n = 0;
        res.on('data', (c) => { n += c.length; if (n > MAX_BODY) end(fail('TOOBIG', 'answer too large')); else parts.push(c); });
        res.on('error', (e) => end(e));
        res.on('end', () => {
          let v = null;
          try { v = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (_) { /* none */ }
          const early = body && !req.writableFinished; // refused before it had it all
          end(null, { status: res.statusCode, json: v });
          if (early) req.destroy();
        });
      });
      if (body) { body.on('error', (e) => end(Object.assign(e, { local: true }))); body.pipe(req); } else req.end(data || undefined);
      return undefined;
    });
  }

  close() { this.agent.destroy(); }
}

module.exports = { Client, fail };
