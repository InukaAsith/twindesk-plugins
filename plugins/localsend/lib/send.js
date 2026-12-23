// TwinDesk plugins. GPL-3.0, see LICENSE.
// Sending: what was picked, and one transfer of it to one device. Files are read as they go out, never whole.
//   await collect(paths) → {files: [{abs, name, size}], skipped}
//   new Transfer({to, routes, me(), what: {files, text}, pin, changed(), log}).run()
//     routes: [{host, port, protocol, fp}] to try in turn. state: connecting, waiting, sending, done, failed, pin, declined, stopped, key
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const Proto = require('./proto.js');
const { Client } = require('./client.js');

const ANSWER_MS = 5 * 60 * 1000; // a person decides there
const STALL = 60 * 1000;
const AT_ONCE = 3;

// Files and folders, with what's in them. Links are left out: they could lead anywhere.
async function collect(paths) {
  const files = [];
  let skipped = 0;
  const walk = async (abs, name, depth) => {
    const st = await fsp.lstat(abs);
    if (st.isFile()) {
      if (files.length >= Proto.MAX_FILES) throw new Error(`At most ${Proto.MAX_FILES} files at once. Send that folder as one archive instead.`);
      files.push({ abs, name, size: st.size });
    } else if (st.isDirectory() && depth < 30) {
      for (const e of (await fsp.readdir(abs)).sort()) await walk(path.join(abs, e), `${name}/${e}`, depth + 1).catch((x) => { if (!x.code) throw x; skipped++; });
    } else skipped++;
  };
  for (const p of paths) if (typeof p === 'string' && path.isAbsolute(p)) await walk(p, path.basename(p) || 'Folder', 0).catch((x) => { if (!x.code) throw x; skipped++; });
  return { files, skipped };
}

class Transfer {
  constructor(o) {
    Object.assign(this, o);
    this.id = crypto.randomUUID();
    this.pin = o.pin || '';
    const { files = [], text = '' } = o.what;
    this.text = text;
    this.files = files.map((f) => ({ ...f, id: crypto.randomUUID(), state: 'wait' }));
    this.total = text ? Buffer.byteLength(text) : files.reduce((n, f) => n + f.size, 0);
    this.sent = 0;
    this.state = 'connecting';
    this.why = '';
    this.session = '';
  }

  get active() { return ['connecting', 'waiting', 'sending'].includes(this.state); }
  _set(state, why = '') { this.state = state; this.why = why; if (state === 'sending') this.at = Date.now(); this.changed(this); }

  async run() {
    this.stop = new AbortController();
    this.session = '';
    this._set('connecting');
    try {
      await this._go();
    } catch (e) {
      if (this.stop.signal.aborted) this._set('stopped', this.byThem ? 'Stopped by the other device' : 'Stopped');
      else if (e.code === 'FINGERPRINT') { this.newKey = e.key; this._set('key', 'Its key isn’t the one it had. It may be another device, or LocalSend was installed again there.'); } else {
        this.log(`send: ${e.code || ''} ${e.message}`);
        this._set('failed', e.say || { ECONNREFUSED: 'LocalSend isn’t open there', ETIMEDOUT: 'No answer', EHOSTUNREACH: 'It can’t be reached', ENETUNREACH: 'It can’t be reached', ENOTFOUND: 'No device with that name' }[e.code] || 'The connection was lost');
      }
    } finally { if (this.client) this.client.close(); this.client = null; }
    return this.state;
  }

  async _go() {
    const { signal } = this.stop;
    // The device at the first address that has the right key.
    let c = null, bad = null;
    for (const r of this.routes) {
      const x = new Client({ ...r, sockets: AT_ONCE });
      try {
        const i = await x.request('GET', `/api/localsend/v${this.v1 ? 1 : 2}/info`, { idle: 5000, signal });
        if (i.status === 404 && !this.v1) this.v1 = true;
        c = x;
        this.route = r;
        break;
      } catch (e) { if (e.code === 'FINGERPRINT') e.key = x.cert; bad = e; x.close(); if (signal.aborted) throw e; }
    }
    if (!c) throw bad;
    this.client = c;
    const v = this.v1 ? 1 : 2;
    const no = (say) => Object.assign(new Error(say), { say });

    // Again after a failure: what's left, at the size it has now.
    const left = [];
    if (!this.text) {
      for (const f of this.files.filter((x) => x.state !== 'done' && x.state !== 'refused')) {
        const st = await fsp.lstat(f.abs).catch(() => null);
        if (!st || !st.isFile()) throw no(`${f.name} isn’t there any more`);
        Object.assign(f, { size: st.size, modified: st.mtime, state: 'wait' });
        left.push(f);
      }
      this.total = this.files.filter((f) => f.state !== 'refused').reduce((n, f) => n + f.size, 0);
      this.sent = this.files.filter((f) => f.state === 'done').reduce((n, f) => n + f.size, 0);
    }
    const textId = crypto.randomUUID();
    const describe = this.text
      ? [[textId, { id: textId, fileName: `${textId}.txt`, size: this.total, fileType: v === 1 ? 'text' : 'text/plain', preview: this.text }]]
      : left.map((f) => { const t = Proto.mime(f.name); return [f.id, { id: f.id, fileName: f.name, size: f.size, fileType: v === 1 ? Proto.mimeV1(t) : t, ...(v === 1 ? {} : { metadata: { modified: f.modified.toISOString() } }) }]; });
    this._set('waiting');
    const r = await c.request('POST', `/api/localsend/${v === 1 ? 'v1/send-request' : 'v2/prepare-upload'}${this.pin ? `?pin=${encodeURIComponent(this.pin)}` : ''}`,
      { json: { info: this.me(), files: Object.fromEntries(describe) }, idle: ANSWER_MS, signal });
    if (r.status === 204) { this.sent = this.total; return this._set('done'); }
    if (r.status === 401) { const again = !!this.pin; this.pin = ''; return this._set('pin', again ? 'That PIN is wrong' : 'It asks for a PIN'); }
    if (r.status === 403) return this._set('declined', 'Declined');
    if (r.status === 409) throw no('It’s busy with another transfer');
    if (r.status === 429) throw no('Too many tries. Wait a few minutes.');
    const ok = r.status === 200 && Proto.isObj(r.json) && (v === 1 ? r.json : r.json.files);
    if (!Proto.isObj(ok)) throw no(`It answered with an error (${r.status})`);
    this.session = v === 1 ? '' : String(r.json.sessionId || '');
    const tokenOf = (id) => (Object.hasOwn(ok, id) && typeof ok[id] === 'string' ? ok[id] : '');
    this._set('sending');

    if (this.text) {
      if (tokenOf(textId)) await this._put(c, v, textId, tokenOf(textId), Buffer.from(this.text));
      return this._set('done');
    }
    const queue = [];
    for (const f of left) { if (tokenOf(f.id)) queue.push(f); else { f.state = 'refused'; this.total -= f.size; } }
    if (!queue.length) return this._set('declined', 'Declined');
    let failed = null;
    const lane = async () => {
      while (queue.length && !signal.aborted) {
        const f = queue.shift();
        try { await this._put(c, v, f.id, tokenOf(f.id), f); f.state = 'done'; } catch (e) {
          f.state = 'failed';
          failed ||= e;
          if (e.fatal) queue.length = 0;
        }
      }
    };
    await Promise.all(Array.from({ length: v === 1 ? 1 : AT_ONCE }, lane));
    if (signal.aborted) throw new Error('stopped');
    if (failed) throw failed;
    return this._set('done');
  }

  async _put(c, v, id, tok, f) {
    const { signal } = this.stop;
    const q = `fileId=${encodeURIComponent(id)}&token=${encodeURIComponent(tok)}`;
    const url = v === 1 ? `/api/localsend/v1/send?${q}` : `/api/localsend/v2/upload?sessionId=${encodeURIComponent(this.session)}&${q}`;
    let mine = 0;
    const bytes = Buffer.isBuffer(f);
    const size = bytes ? f.length : f.size;
    const body = bytes ? require('stream').Readable.from([f]) : size ? fs.createReadStream(f.abs, { end: size - 1, highWaterMark: 256 * 1024 }) : require('stream').Readable.from([]);
    const watch = new (require('stream').Transform)({
      transform: (d, _e, cb) => { mine += d.length; this.sent += d.length; cb(null, d); },
      flush: (cb) => cb(mine === size ? null : Object.assign(new Error('changed'), { say: 'A file changed while it was sent' })),
    });
    body.on('error', (e) => watch.destroy(Object.assign(e, { say: 'A file couldn’t be read' })));
    watch.on('close', () => body.destroy());
    body.pipe(watch);
    try {
      const r = await c.request('POST', url, { body: watch, size, type: 'application/octet-stream', idle: STALL, signal });
      if (r.status === 200 || r.status === 204) return;
      const say = { 403: 'Stopped by the other device', 409: 'It’s busy with another transfer', 422: 'A file arrived damaged' }[r.status] || `It answered with an error (${r.status})`;
      throw Object.assign(new Error(say), { say, fatal: r.status === 403 || r.status === 409 });
    } catch (e) { this.sent -= mine; throw e; }
  }

  // Says so to the other side too.
  cancel(byThem = false) {
    if (!this.active || !this.stop) return;
    this.byThem = byThem;
    const { route, session, v1, state } = this;
    this.stop.abort();
    if (byThem || !route || state !== 'sending') return; // while it's being asked, the closed connection says it
    const c = new Client({ ...route, connectMs: 3000 });
    c.request('POST', v1 ? '/api/localsend/v1/cancel' : `/api/localsend/v2/cancel?sessionId=${encodeURIComponent(session)}`, { idle: 3000 }).catch(() => {}).finally(() => c.close());
  }
}

module.exports = { collect, Transfer };
