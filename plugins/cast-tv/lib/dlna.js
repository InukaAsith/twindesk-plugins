// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE. By hardiksethi22.
// A DLNA TV or speaker: one small SOAP request for each thing. The same methods as in cast.js.
'use strict';

const http = require('http');
const https = require('https');
const { tag } = require('./find.js');

const PLAY = 'urn:schemas-upnp-org:service:AVTransport:1', SOUND = 'urn:schemas-upnp-org:service:RenderingControl:1';
const MAX = 256 * 1024;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const two = (n) => String(n).padStart(2, '0');
const clock = (s) => { s = Math.max(0, Math.round(s)); return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
const seconds = (t) => { const m = /^(\d+):(\d\d?):(\d\d?)/.exec(t); return m ? m[1] * 3600 + m[2] * 60 + Number(m[3]) : 0; };

function soap(url, service, action, args) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(`<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${service}">${Object.entries(args).map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`);
    const req = (url.startsWith('https:') ? https : http).request(url, { method: 'POST', timeout: 6000, headers: { 'Content-Type': 'text/xml; charset="utf-8"', 'Content-Length': body.length, SOAPACTION: `"${service}#${action}"`, Connection: 'close' } }, (res) => {
      const parts = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size > MAX) req.destroy(); else parts.push(c); });
      res.on('end', () => {
        const xml = Buffer.concat(parts).toString('utf8');
        if (res.statusCode === 200) resolve(xml); else reject(new Error(`The TV refused: ${tag(xml, 'errorDescription') || tag(xml, 'faultstring') || `HTTP ${res.statusCode}`}`));
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => reject(new Error('The TV isn’t reachable.')));
    req.on('close', () => reject(new Error('The TV isn’t reachable.'))); // ignored once answered
    req.end(body);
  });
}

// What the TV shows of it, and how it knows the format before it asks.
const about = ({ url, title, type }) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${esc(title)}</dc:title><upnp:class>object.item.${type.startsWith('audio/') ? 'audioItem.musicTrack' : 'videoItem'}</upnp:class><res protocolInfo="http-get:*:${esc(type)}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000">${esc(url)}</res></item></DIDL-Lite>`;

class Dlna {
  constructor(tv) { this.tv = tv; this.now = { state: 'idle', pos: 0, at: 0, duration: 0, level: 0.5, muted: false }; }

  run(action, args) { return soap(this.tv.play, PLAY, action, { InstanceID: 0, ...args }); }
  hear(action, args) { return soap(this.tv.sound, SOUND, action, { InstanceID: 0, Channel: 'Master', ...args }); }

  async load(media) {
    await this.run('SetAVTransportURI', { CurrentURI: media.url, CurrentURIMetaData: about(media) });
    await this.play();
    if (this.tv.sound) {
      try {
        const v = Number(tag(await this.hear('GetVolume'), 'CurrentVolume')), m = tag(await this.hear('GetMute'), 'CurrentMute');
        if (Number.isFinite(v)) this.now.level = v / 100;
        this.now.muted = /^(1|true)$/i.test(m);
      } catch { /* it doesn't say */ }
    }
  }
  async play() { await this.run('Play', { Speed: 1 }); this.now.state = 'playing'; this.now.at = Date.now(); }
  async pause() { await this.run('Pause'); this.now.state = 'paused'; }
  async seek(s) { await this.run('Seek', { Unit: 'REL_TIME', Target: clock(s) }); Object.assign(this.now, { pos: s, at: Date.now() }); }
  async stop() { await this.run('Stop'); this.now.state = 'idle'; }
  async volume({ level, muted }) {
    if (level !== undefined) { await this.hear('SetVolume', { DesiredVolume: Math.round(level * 100) }); this.now.level = level; }
    if (muted !== undefined) { await this.hear('SetMute', { DesiredMute: muted ? 1 : 0 }); this.now.muted = muted; }
  }
  async look() {
    const state = tag(await this.run('GetTransportInfo'), 'CurrentTransportState'), at = await this.run('GetPositionInfo');
    Object.assign(this.now, { state: { PLAYING: 'playing', PAUSED_PLAYBACK: 'paused', TRANSITIONING: 'busy' }[state] || 'idle', pos: seconds(tag(at, 'RelTime')), at: Date.now(), duration: seconds(tag(at, 'TrackDuration')) });
  }
  close() {}
}

module.exports = { Dlna, clock };
