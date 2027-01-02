// TwinDesk plugins. GPL-3.0, see LICENSE.
// Minimal UPnP/DLNA AVTransport and RenderingControl SOAP client (zero dependencies).
'use strict';

const http = require('http');
const https = require('https');
const { tagText, isPrivateOrLocalIpv4 } = require('./ssdp.js');

const AVT_TYPE = 'urn:schemas-upnp-org:service:AVTransport:1';
const RC_TYPE = 'urn:schemas-upnp-org:service:RenderingControl:1';
const MAX_REPLY_BYTES = 128 * 1024;
const SOAP_TIMEOUT_MS = 6000;

function escXml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function validateMediaUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch (_) { throw new Error('Enter a valid http:// or https:// media URL.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http:// and https:// media URLs are supported.');
  return u.href;
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function parseTime(str) {
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})(?:\.\d+)?\s*$/.exec(String(str || ''));
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function didlMetadata({ uri, title, mime }) {
  const kind = String(mime || '').startsWith('audio/')
    ? 'object.item.audioItem.musicTrack'
    : 'object.item.videoItem';
  const safeMime = mime || 'video/mp4';
  const item = [
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">',
    '<item id="0" parentID="-1" restricted="1">',
    `<dc:title>${escXml(title || 'TwinDesk Cast')}</dc:title>`,
    `<upnp:class>${kind}</upnp:class>`,
    `<res protocolInfo="http-get:*:${escXml(safeMime)}:*">${escXml(uri)}</res>`,
    '</item></DIDL-Lite>',
  ].join('');
  return item;
}

function soapEnvelope(serviceType, action, fields) {
  const inner = Object.entries(fields || {}).map(([k, v]) => `<${k}>${escXml(v)}</${k}>`).join('');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">',
    `<s:Body><u:${action} xmlns:u="${serviceType}">${inner}</u:${action}></s:Body>`,
    '</s:Envelope>',
  ].join('');
}

function soapCall(controlUrl, serviceType, action, fields, timeoutMs = SOAP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(controlUrl); } catch (_) { return reject(new Error('Invalid TV control URL.')); }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !isPrivateOrLocalIpv4(u.hostname)) {
      return reject(new Error('Refused non-local TV control URL.'));
    }
    const body = Buffer.from(soapEnvelope(serviceType, action, fields), 'utf8');
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'POST',
      timeout: timeoutMs,
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        'Content-Length': body.length,
        SOAPACTION: `"${serviceType}#${action}"`,
        Connection: 'close',
      },
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > MAX_REPLY_BYTES) {
          req.destroy(new Error('TV response too large.'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(text);
        const desc = tagText(text, 'errorDescription') || tagText(text, 'faultstring');
        const code = tagText(text, 'errorCode');
        reject(new Error(desc ? `${desc}${code ? ` (${code})` : ''}` : `TV returned HTTP ${res.statusCode}.`));
      });
    });
    req.on('timeout', () => req.destroy(new Error('The TV didn’t answer in time.')));
    req.on('error', (e) => reject(new Error(e.message || 'Couldn’t reach the TV.')));
    req.end(body);
  });
}

class DlnaClient {
  constructor(device, { call = soapCall } = {}) {
    this.device = device;
    this.call = call;
  }

  _avt(action, fields) {
    if (!this.device.avTransport) throw new Error('This TV doesn’t support playback control.');
    return this.call(this.device.avTransport, AVT_TYPE, action, { InstanceID: 0, ...fields });
  }

  _rc(action, fields) {
    if (!this.device.renderingControl) throw new Error('This TV doesn’t support volume control.');
    return this.call(this.device.renderingControl, RC_TYPE, action, { InstanceID: 0, Channel: 'Master', ...fields });
  }

  async load({ uri, title, mime }) {
    const valid = validateMediaUrl(uri);
    await this._avt('SetAVTransportURI', {
      CurrentURI: valid,
      CurrentURIMetaData: didlMetadata({ uri: valid, title, mime }),
    });
    await this.play();
  }

  play() { return this._avt('Play', { Speed: 1 }); }
  pause() { return this._avt('Pause', {}); }
  stop() { return this._avt('Stop', {}); }
  seek(seconds) { return this._avt('Seek', { Unit: 'REL_TIME', Target: formatTime(seconds) }); }

  async transportInfo() {
    const xml = await this._avt('GetTransportInfo', {});
    return {
      state: tagText(xml, 'CurrentTransportState') || 'STOPPED',
      status: tagText(xml, 'CurrentTransportStatus') || 'OK',
    };
  }

  async positionInfo() {
    const xml = await this._avt('GetPositionInfo', {});
    return {
      duration: parseTime(tagText(xml, 'TrackDuration')),
      position: parseTime(tagText(xml, 'RelTime')),
      uri: tagText(xml, 'TrackURI'),
    };
  }

  async volume() {
    const xml = await this._rc('GetVolume', {});
    const v = Number(tagText(xml, 'CurrentVolume'));
    return Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
  }

  setVolume(level) {
    const v = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    return this._rc('SetVolume', { DesiredVolume: v });
  }

  async mute() {
    const xml = await this._rc('GetMute', {});
    return tagText(xml, 'CurrentMute') === '1' || /^true$/i.test(tagText(xml, 'CurrentMute'));
  }

  setMute(on) {
    return this._rc('SetMute', { DesiredMute: on ? 1 : 0 });
  }
}

module.exports = {
  AVT_TYPE,
  RC_TYPE,
  escXml,
  validateMediaUrl,
  formatTime,
  parseTime,
  didlMetadata,
  soapEnvelope,
  soapCall,
  DlnaClient,
};
