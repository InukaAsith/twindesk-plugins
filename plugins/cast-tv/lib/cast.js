// TwinDesk plugins. GPL-3.0, see LICENSE.
// Google Cast (_googlecast._tcp.local mDNS discovery + CastV2 protobuf-over-TLS client, zero dependencies).
'use strict';

const dgram = require('dgram');
const os = require('os');
const tls = require('tls');
const { isPrivateOrLocalIpv4 } = require('./ssdp.js');
const { validateMediaUrl } = require('./dlna.js');

const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;
const CAST_SERVICE = '_googlecast._tcp.local';
const CAST_PORT = 8009;
const DEFAULT_MEDIA_RECEIVER = 'CC1AD845';
const SENDER_ID = 'sender-0';
const RECEIVER_ID = 'receiver-0';
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const HEARTBEAT_MS = 5000;
const CONNECT_TIMEOUT_MS = 6000;
const REQUEST_TIMEOUT_MS = 8000;

const NS_CONN = 'urn:x-cast:com.google.cast.tp.connection';
const NS_HEARTBEAT = 'urn:x-cast:com.google.cast.tp.heartbeat';
const NS_RECEIVER = 'urn:x-cast:com.google.cast.receiver';
const NS_MEDIA = 'urn:x-cast:com.google.cast.media';

// ---- minimal protobuf codec for CastV2 CastMessage ----

function encodeVarint(n) {
  let v = BigInt(n);
  if (v < 0n) throw new Error('Negative varint');
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return Buffer.from(out);
}

function readVarint(buf, off) {
  let val = 0n;
  let shift = 0n;
  while (off < buf.length && shift < 70n) {
    const b = buf[off++];
    val |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [Number(val), off];
    shift += 7n;
  }
  throw new Error('Malformed protobuf varint');
}

function encodeStringField(fieldNo, str) {
  const data = Buffer.from(String(str), 'utf8');
  return Buffer.concat([encodeVarint((fieldNo << 3) | 2), encodeVarint(data.length), data]);
}

function encodeVarintField(fieldNo, val) {
  return Buffer.concat([encodeVarint((fieldNo << 3) | 0), encodeVarint(val)]);
}

function encodeMessage({ protocolVersion = 0, sourceId, destinationId, namespace, payloadType = 0, payloadUtf8 }) {
  return Buffer.concat([
    encodeVarintField(1, protocolVersion),
    encodeStringField(2, sourceId),
    encodeStringField(3, destinationId),
    encodeStringField(4, namespace),
    encodeVarintField(5, payloadType),
    encodeStringField(6, payloadUtf8),
  ]);
}

function decodeMessage(buf) {
  const msg = { protocolVersion: 0, sourceId: '', destinationId: '', namespace: '', payloadType: 0, payloadUtf8: '' };
  let off = 0;
  while (off < buf.length) {
    let tag;
    [tag, off] = readVarint(buf, off);
    const field = tag >>> 3;
    const wire = tag & 7;
    if (wire === 0) {
      let val;
      [val, off] = readVarint(buf, off);
      if (field === 1) msg.protocolVersion = val;
      else if (field === 5) msg.payloadType = val;
    } else if (wire === 2) {
      let len;
      [len, off] = readVarint(buf, off);
      if (off + len > buf.length) throw new Error('Truncated protobuf field');
      const slice = buf.subarray(off, off + len);
      off += len;
      if (field === 2) msg.sourceId = slice.toString('utf8');
      else if (field === 3) msg.destinationId = slice.toString('utf8');
      else if (field === 4) msg.namespace = slice.toString('utf8');
      else if (field === 6) msg.payloadUtf8 = slice.toString('utf8');
    } else if (wire === 5) {
      off += 4;
    } else if (wire === 1) {
      off += 8;
    } else {
      throw new Error(`Unsupported protobuf wire type ${wire}`);
    }
    if (off > buf.length) throw new Error('Malformed protobuf length');
  }
  return msg;
}

function frameMessage(msg) {
  const payload = encodeMessage(msg);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(payload.length, 0);
  return Buffer.concat([head, payload]);
}

class FrameReader {
  constructor(onMessage, onError) {
    this.buf = Buffer.alloc(0);
    this.onMessage = onMessage;
    this.onError = onError;
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.buf.length >= 4) {
      const len = this.buf.readUInt32BE(0);
      if (len > MAX_FRAME_BYTES) {
        this.buf = Buffer.alloc(0);
        return this.onError(new Error('Cast frame too large.'));
      }
      if (this.buf.length < 4 + len) return;
      const body = this.buf.subarray(4, 4 + len);
      this.buf = this.buf.subarray(4 + len);
      try {
        this.onMessage(decodeMessage(body));
      } catch (e) {
        return this.onError(e);
      }
    }
  }
}

// ---- mDNS discovery for _googlecast._tcp.local ----

function encodeDnsName(name) {
  const parts = String(name).split('.').filter(Boolean).map((label) => {
    const b = Buffer.from(label, 'utf8');
    return Buffer.concat([Buffer.from([b.length]), b]);
  });
  return Buffer.concat([...parts, Buffer.from([0])]);
}

function buildPtrQuery(service = CAST_SERVICE) {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(1, 4); // QDCOUNT = 1
  return Buffer.concat([head, encodeDnsName(service), Buffer.from([0, 12, 0, 1])]); // PTR, IN
}

function readDnsName(buf, off) {
  const labels = [];
  let next = -1;
  let seen = new Set();
  for (let i = 0; i < 64 && off < buf.length; i++) {
    const len = buf[off];
    if (len === 0) { off++; break; }
    if ((len & 0xc0) === 0xc0) {
      if (off + 1 >= buf.length) break;
      const ptr = ((len & 0x3f) << 8) | buf[off + 1];
      if (seen.has(ptr)) break;
      seen.add(ptr);
      if (next < 0) next = off + 2;
      off = ptr;
      continue;
    }
    if ((len & 0xc0) !== 0 || off + 1 + len > buf.length) break;
    labels.push(buf.toString('utf8', off + 1, off + 1 + len));
    off += 1 + len;
  }
  return [labels.join('.'), next < 0 ? off : next];
}

function parseTxt(buf, at, len) {
  const out = {};
  const end = at + len;
  let off = at;
  while (off < end) {
    const l = buf[off++];
    if (!l || off + l > end) break;
    const s = buf.toString('utf8', off, off + l);
    off += l;
    const eq = s.indexOf('=');
    if (eq > 0) out[s.slice(0, eq).toLowerCase()] = s.slice(eq + 1);
  }
  return out;
}

function parseMdnsResponse(buf, fromIp) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return [];
  const qd = buf.readUInt16BE(4);
  const total = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
  let off = 12;
  for (let i = 0; i < qd; i++) {
    off = readDnsName(buf, off)[1] + 4;
    if (off > buf.length) return [];
  }
  const ptrs = new Set();
  const srvs = new Map();
  const txts = new Map();
  const addrs = new Map();
  for (let i = 0; i < total && off + 10 <= buf.length; i++) {
    const [name, o] = readDnsName(buf, off);
    if (o + 10 > buf.length) break;
    const type = buf.readUInt16BE(o);
    const len = buf.readUInt16BE(o + 8);
    const at = o + 10;
    if (at + len > buf.length) break;
    const lower = name.toLowerCase();
    if (type === 12 && lower === CAST_SERVICE) {
      ptrs.add(readDnsName(buf, at)[0]);
    } else if (type === 33 && len >= 7) {
      srvs.set(name, { port: buf.readUInt16BE(at + 4), target: readDnsName(buf, at + 6)[0] });
    } else if (type === 16) {
      txts.set(name, parseTxt(buf, at, len));
    } else if (type === 1 && len === 4) {
      const ip = [...buf.subarray(at, at + 4)].join('.');
      addrs.set(name.toLowerCase(), [...(addrs.get(name.toLowerCase()) || []), ip]);
    }
    off = at + len;
  }

  const out = [];
  for (const instance of ptrs) {
    const srv = srvs.get(instance);
    if (!srv || !srv.port) continue;
    const txt = txts.get(instance) || {};
    const hostList = addrs.get((srv.target || '').toLowerCase()) || [];
    const host = hostList.includes(fromIp) ? fromIp : (hostList[0] || fromIp);
    if (!isPrivateOrLocalIpv4(host)) continue;
    const id = txt.id ? `cast:${txt.id}` : `cast:${host}:${srv.port}`;
    const fallbackName = instance.replace(new RegExp(`\\.${CAST_SERVICE.replace(/\./g, '\\.')}$`, 'i'), '');
    out.push({
      id,
      kind: 'cast',
      name: String(txt.fn || fallbackName || host).slice(0, 80),
      manufacturer: 'Google Cast',
      model: String(txt.md || '').slice(0, 60),
      host,
      port: srv.port,
      renderingControl: true,
    });
  }
  return out;
}

function localIpv4s() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
    }
  }
  return out;
}

function discoverCast({ timeoutMs = 2500, addr = MDNS_ADDR, port = MDNS_PORT, nets = localIpv4s, onDevice = () => {}, log = () => {}, signal } = {}) {
  return new Promise((resolve) => {
    const found = new Map();
    const sockets = [];
    let closed = false;
    let timer = null;

    const finish = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', finish);
      for (const s of sockets) try { s.close(); } catch (_) { /* already closed */ }
      resolve([...found.values()]);
    };

    if (signal && signal.aborted) return finish();
    if (signal) signal.addEventListener('abort', finish, { once: true });

    const onPacket = (buf, rinfo) => {
      for (const d of parseMdnsResponse(buf, rinfo.address)) {
        if (found.has(d.id)) continue;
        found.set(d.id, d);
        onDevice(d);
      }
    };

    const ifaces = nets();
    const query = buildPtrQuery(CAST_SERVICE);
    const openListener = (bindPort) => {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.on('error', (e) => log(`mdns listen ${bindPort}: ${e.code || e.message}`));
      s.on('message', onPacket);
      s.bind(bindPort, '0.0.0.0', () => {
        if (closed) return;
        if (bindPort === MDNS_PORT && addr === MDNS_ADDR) {
          for (const ip of ifaces) try { s.addMembership(MDNS_ADDR, ip); } catch (e) { log(`mdns join ${ip}: ${e.code || e.message}`); }
        }
      });
      sockets.push(s);
    };

    if (addr === MDNS_ADDR && port === MDNS_PORT) openListener(MDNS_PORT);

    const targets = ifaces.length ? ifaces : [''];
    for (const ip of targets) {
      const q = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      q.on('error', (e) => log(`mdns query ${ip || 'any'}: ${e.code || e.message}`));
      q.on('message', onPacket);
      q.bind(0, ip || '0.0.0.0', () => {
        if (closed) return;
        try {
          if (ip && addr === MDNS_ADDR) q.setMulticastInterface(ip);
          q.send(query, port, addr, (e) => {
            if (e) log(`mdns send ${ip || 'any'} -> ${addr}:${port}: ${e.code || e.message}`);
          });
        } catch (e) { log(`mdns send ${ip || 'any'}: ${e.code || e.message}`); }
      });
      sockets.push(q);
    }

    timer = setTimeout(finish, timeoutMs);
    if (timer.unref) timer.unref();
  });
}

// ---- CastV2 session client ----

function mapPlayerState(state) {
  switch (String(state || '').toUpperCase()) {
    case 'PLAYING': return 'PLAYING';
    case 'PAUSED': return 'PAUSED_PLAYBACK';
    case 'BUFFERING': return 'TRANSITIONING';
    default: return 'STOPPED';
  }
}

class CastClient {
  constructor(device, { connect = null, requestTimeoutMs = REQUEST_TIMEOUT_MS, heartbeatMs = HEARTBEAT_MS } = {}) {
    this.device = device;
    this.connectFn = connect || ((opts) => tls.connect(opts));
    this.requestTimeoutMs = requestTimeoutMs;
    this.heartbeatMs = heartbeatMs;
    this.sock = null;
    this.reader = null;
    this.reqId = 1;
    this.pending = new Map(); // requestId -> { resolve, reject, timer }
    this.connectedTargets = new Set();
    this.mediaTransportId = '';
    this.receiverSessionId = '';
    this.mediaSessionId = null;
    this.heartbeat = null;
    this.lastMedia = { state: 'STOPPED', position: 0, duration: 0, uri: '' };
    this.lastVolume = { level: 50, muted: false };
  }

  async _ensureConnected() {
    if (this.sock && !this.sock.destroyed) return;
    if (!isPrivateOrLocalIpv4(this.device.host)) throw new Error('Refused non-local Google Cast address.');
    const reader = new FrameReader((msg) => this._onMessage(msg), (e) => this._drop(e));
    await new Promise((resolve, reject) => {
      const s = this.connectFn({
        host: this.device.host,
        port: Number(this.device.port) || CAST_PORT,
        rejectUnauthorized: false,
        servername: undefined,
      });
      const timer = setTimeout(() => {
        s.destroy(new Error('Timed out connecting to Google Cast device.'));
      }, CONNECT_TIMEOUT_MS);
      const onError = (e) => { clearTimeout(timer); reject(new Error(e.message || 'Couldn’t connect to Google Cast device.')); };
      s.once('error', onError);
      s.once('secureConnect', () => {
        clearTimeout(timer);
        s.removeListener('error', onError);
        // Attach frame reader before resolving so early messages on the socket are never lost.
        this.sock = s;
        this.reader = reader;
        this.connectedTargets.clear();
        s.on('data', (chunk) => reader.push(chunk));
        s.on('error', (e) => this._drop(e));
        s.on('close', () => this._drop(new Error('Google Cast connection closed.')));
        resolve(s);
      });
    });

    this._send(RECEIVER_ID, NS_CONN, { type: 'CONNECT' });
    this.connectedTargets.add(RECEIVER_ID);
    this.heartbeat = setInterval(() => {
      if (this.sock && !this.sock.destroyed) this._send(RECEIVER_ID, NS_HEARTBEAT, { type: 'PING' });
    }, this.heartbeatMs);
    if (this.heartbeat.unref) this.heartbeat.unref();
  }

  _send(destinationId, namespace, payload) {
    if (!this.sock || this.sock.destroyed) throw new Error('Google Cast device is disconnected.');
    this.sock.write(frameMessage({
      sourceId: SENDER_ID,
      destinationId,
      namespace,
      payloadType: 0,
      payloadUtf8: JSON.stringify(payload),
    }));
  }

  _request(destinationId, namespace, payload) {
    const requestId = this.reqId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('The TV didn’t answer in time.'));
      }, this.requestTimeoutMs);
      this.pending.set(requestId, { resolve, reject, timer });
      try {
        this._send(destinationId, namespace, { ...payload, requestId });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(e);
      }
    });
  }

  _onMessage(msg) {
    if (msg.payloadType !== 0 || !msg.payloadUtf8) return;
    let data;
    try { data = JSON.parse(msg.payloadUtf8); } catch (_) { return; }

    if (msg.namespace === NS_HEARTBEAT && data.type === 'PING') {
      try { this._send(msg.sourceId || RECEIVER_ID, NS_HEARTBEAT, { type: 'PONG' }); } catch (_) { /* ignore */ }
      return;
    }
    if (msg.namespace === NS_RECEIVER && data.type === 'RECEIVER_STATUS' && data.status) {
      this._noteReceiverStatus(data.status);
    }
    if (msg.namespace === NS_MEDIA && data.type === 'MEDIA_STATUS' && Array.isArray(data.status)) {
      this._noteMediaStatus(data.status);
    }
    if (data.type === 'CLOSE' && msg.sourceId === this.mediaTransportId) {
      this.mediaTransportId = '';
      this.mediaSessionId = null;
      this.connectedTargets.delete(msg.sourceId);
    }

    const waiter = data.requestId ? this.pending.get(data.requestId) : null;
    if (!waiter) return;
    clearTimeout(waiter.timer);
    this.pending.delete(data.requestId);
    if (data.type === 'INVALID_REQUEST' || data.type === 'LOAD_FAILED' || data.type === 'LAUNCH_ERROR') {
      return waiter.reject(new Error(data.reason || data.type));
    }
    waiter.resolve(data);
  }

  _noteReceiverStatus(status) {
    if (status.volume) {
      if (typeof status.volume.level === 'number') {
        this.lastVolume.level = Math.max(0, Math.min(100, Math.round(status.volume.level * 100)));
      }
      if (typeof status.volume.muted === 'boolean') this.lastVolume.muted = status.volume.muted;
    }
  }

  _noteMediaStatus(list) {
    const cur = list[0];
    if (!cur) {
      this.mediaSessionId = null;
      this.lastMedia.state = 'STOPPED';
      this.lastMedia.position = 0;
      return;
    }
    if (cur.mediaSessionId != null) this.mediaSessionId = cur.mediaSessionId;
    this.lastMedia.state = mapPlayerState(cur.playerState);
    if (typeof cur.currentTime === 'number') this.lastMedia.position = Math.max(0, Math.floor(cur.currentTime));
    if (cur.media && typeof cur.media.duration === 'number') this.lastMedia.duration = Math.max(0, Math.floor(cur.media.duration));
    if (cur.media && typeof cur.media.contentId === 'string') this.lastMedia.uri = cur.media.contentId;
  }

  _drop(err) {
    if (this.heartbeat) { clearInterval(this.heartbeat); this.heartbeat = null; }
    for (const w of this.pending.values()) {
      clearTimeout(w.timer);
      w.reject(err);
    }
    this.pending.clear();
    this.connectedTargets.clear();
    this.mediaTransportId = '';
    this.receiverSessionId = '';
    this.mediaSessionId = null;
    if (this.sock) {
      const s = this.sock;
      this.sock = null;
      if (!s.destroyed) s.destroy();
    }
  }

  async _ensureReceiverApp() {
    await this._ensureConnected();
    const st = await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'GET_STATUS' });
    const apps = (st.status && Array.isArray(st.status.applications)) ? st.status.applications : [];
    let app = apps.find((a) => a.appId === DEFAULT_MEDIA_RECEIVER && a.transportId);
    if (!app) {
      const launched = await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'LAUNCH', appId: DEFAULT_MEDIA_RECEIVER });
      const lApps = (launched.status && Array.isArray(launched.status.applications)) ? launched.status.applications : [];
      app = lApps.find((a) => a.appId === DEFAULT_MEDIA_RECEIVER && a.transportId);
    }
    if (!app) throw new Error('Couldn’t launch the media receiver on the TV.');
    if (app.transportId !== this.mediaTransportId) this.mediaSessionId = null;
    this.receiverSessionId = app.sessionId || '';
    this.mediaTransportId = app.transportId;
    if (!this.connectedTargets.has(this.mediaTransportId)) {
      this._send(this.mediaTransportId, NS_CONN, { type: 'CONNECT' });
      this.connectedTargets.add(this.mediaTransportId);
    }
  }

  async load({ uri, title, mime }) {
    const valid = validateMediaUrl(uri);
    await this._ensureReceiverApp();
    const res = await this._request(this.mediaTransportId, NS_MEDIA, {
      type: 'LOAD',
      autoplay: true,
      media: {
        contentId: valid,
        contentType: mime || 'video/mp4',
        streamType: 'BUFFERED',
        metadata: { metadataType: 0, title: title || 'TwinDesk Cast' },
      },
    });
    if (Array.isArray(res.status)) this._noteMediaStatus(res.status);
  }

  async _mediaCmd(payload, retried = false) {
    await this._ensureReceiverApp();
    if (this.mediaSessionId == null) {
      const st = await this._request(this.mediaTransportId, NS_MEDIA, { type: 'GET_STATUS' });
      if (Array.isArray(st.status)) this._noteMediaStatus(st.status);
    }
    if (this.mediaSessionId == null) throw new Error('Nothing is playing on the TV right now.');
    try {
      return await this._request(this.mediaTransportId, NS_MEDIA, { ...payload, mediaSessionId: this.mediaSessionId });
    } catch (e) {
      if (!retried && /INVALID_MEDIA_SESSION_ID/.test(e.message)) {
        this.mediaSessionId = null;
        return this._mediaCmd(payload, true);
      }
      throw e;
    }
  }

  async play() { await this._mediaCmd({ type: 'PLAY' }); }
  async pause() { await this._mediaCmd({ type: 'PAUSE' }); }
  async seek(seconds) { await this._mediaCmd({ type: 'SEEK', currentTime: Math.max(0, Number(seconds) || 0) }); }

  async stop() {
    if (!this.sock || this.sock.destroyed) return;
    try {
      if (this.mediaTransportId && this.mediaSessionId != null) {
        try {
          await this._request(this.mediaTransportId, NS_MEDIA, { type: 'STOP', mediaSessionId: this.mediaSessionId });
        } catch (e) {
          if (!/INVALID_MEDIA_SESSION_ID/.test(e.message)) throw e;
        }
      } else if (this.receiverSessionId) {
        await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'STOP', sessionId: this.receiverSessionId });
      }
    } finally {
      this.close();
    }
  }

  async transportInfo() {
    if (!this.mediaTransportId) return { state: 'STOPPED', status: 'OK' };
    const st = await this._request(this.mediaTransportId, NS_MEDIA, { type: 'GET_STATUS' });
    if (Array.isArray(st.status)) this._noteMediaStatus(st.status);
    return { state: this.lastMedia.state, status: 'OK' };
  }

  async positionInfo() {
    return {
      duration: this.lastMedia.duration,
      position: this.lastMedia.position,
      uri: this.lastMedia.uri,
    };
  }

  async volume() {
    await this._ensureConnected();
    const st = await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'GET_STATUS' });
    if (st.status) this._noteReceiverStatus(st.status);
    return this.lastVolume.level;
  }

  async setVolume(level) {
    await this._ensureConnected();
    const v = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'SET_VOLUME', volume: { level: v / 100 } });
    this.lastVolume.level = v;
  }

  async mute() {
    await this._ensureConnected();
    const st = await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'GET_STATUS' });
    if (st.status) this._noteReceiverStatus(st.status);
    return this.lastVolume.muted;
  }

  async setMute(on) {
    await this._ensureConnected();
    await this._request(RECEIVER_ID, NS_RECEIVER, { type: 'SET_VOLUME', volume: { muted: Boolean(on) } });
    this.lastVolume.muted = Boolean(on);
  }

  close() {
    this._drop(new Error('Google Cast session closed.'));
  }
}

module.exports = {
  MDNS_ADDR,
  MDNS_PORT,
  CAST_SERVICE,
  CAST_PORT,
  DEFAULT_MEDIA_RECEIVER,
  NS_CONN,
  NS_HEARTBEAT,
  NS_RECEIVER,
  NS_MEDIA,
  encodeMessage,
  decodeMessage,
  frameMessage,
  FrameReader,
  buildPtrQuery,
  parseMdnsResponse,
  discoverCast,
  mapPlayerState,
  CastClient,
};
