// TwinDesk plugins. GPL-3.0, see LICENSE.
// The only file that knows FluidVoice (github.com/altic-dev/FluidVoice, its Local API): a recording in, words out.
// Works with it when its Local API is turned on. Not an official FluidVoice plugin, and none of its code is here.
'use strict';

const http = require('http');
const net = require('net');

const PORT = 47733; // FluidVoice's own
const MAX_SOUND = 240000; // base64 characters: what one message from the phone can hold
const MAX_REPLY = 256 * 1024;
const MAX_WORDS = 4000; // as much as a job takes

class VoiceError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// An m4a or AAC ADTS in base64, as TwinDesk records them: the file name for it, or null.
function recording(audio) {
  if (typeof audio !== 'string' || !audio.length || audio.length > MAX_SOUND || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return null;
  const head = Buffer.from(audio.slice(0, 16), 'base64');
  if (head.toString('latin1', 4, 8) === 'ftyp') return 'voice.m4a';
  return head[0] === 0xff && (head[1] & 0xf6) === 0xf0 ? 'voice.aac' : null;
}

// One plain line. The two joiners stay: Malayalam and others need them.
const clean = (text) => text.replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS);

function createVoice({ port = () => PORT, timeout = 20000 } = {}) {
  // Is anything listening where FluidVoice does? Nothing is sent to find out.
  const ready = () => new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: port() });
    const done = (yes) => { socket.destroy(); resolve(yes); };
    socket.setTimeout(1000, () => done(false));
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
  });

  function transcribe(audio, filename, within = timeout) {
    return new Promise((resolve, reject) => {
      const data = Buffer.from(JSON.stringify({ audioBase64: audio, filename }));
      // No Origin header: FluidVoice refuses a request that has one.
      const req = http.request({ host: '127.0.0.1', port: port(), method: 'POST', path: '/v1/transcribe', headers: { 'content-type': 'application/json', 'content-length': data.length }, agent: false }, (res) => {
        const parts = [];
        let size = 0;
        res.on('data', (c) => { size += c.length; if (size > MAX_REPLY) { reject(new VoiceError('bad_reply')); req.destroy(); } else parts.push(c); });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* not JSON */ }
          if (res.statusCode !== 200 || !json || typeof json.text !== 'string') reject(new VoiceError('bad_reply'));
          else resolve(clean(json.text));
        });
        res.on('error', () => reject(new VoiceError('no_voice')));
      });
      const timer = setTimeout(() => req.destroy(), within);
      req.on('error', () => reject(new VoiceError('no_voice')));
      req.on('close', () => { clearTimeout(timer); reject(new VoiceError('no_voice')); }); // ignored once settled
      req.end(data);
    });
  }

  return { ready, transcribe };
}

module.exports = { createVoice, recording };
