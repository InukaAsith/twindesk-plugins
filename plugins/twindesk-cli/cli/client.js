// TwinDesk plugins. GPL-3.0, see LICENSE.
// The command's end of the pipe (../wire.js). open(dir) → {call(name, ...args), watch(names, fn), close()} or null when
// nothing listens there.
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const W = require('../wire.js');

const HELLO_MS = 4000;

function link(dir) {
  try {
    const l = JSON.parse(fs.readFileSync(path.join(dir, 'link.json'), 'utf8'));
    return typeof l.address === 'string' && /^[0-9a-f]{64}$/.test(l.key) ? l : null;
  } catch (_) { return null; }
}

function open(dir) {
  const l = link(dir);
  if (!l) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const s = net.connect(l.address);
    const mine = W.nonce(), waits = new Map();
    let known = false, seq = 0, heard = null, left = null, over = false;
    const timer = setTimeout(() => fail(new Error('TwinDesk doesn’t answer')), HELLO_MS);
    const fail = (e) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      s.destroy();
      if (!known) return ['ENOENT', 'ECONNREFUSED'].includes(e.code) ? resolve(null) : reject(e); // a file left by a crash
      for (const w of waits.values()) w.reject(e);
      waits.clear();
      if (left) left();
    };
    s.on('error', fail);
    s.on('close', () => fail(Object.assign(new Error('TwinDesk went away'), { gone: true })));
    s.on('connect', () => W.say(s, { hello: 1, n: mine }));
    const ask = (m) => new Promise((ok, no) => { if (over) return no(Object.assign(new Error('TwinDesk went away'), { gone: true })); const q = ++seq; waits.set(q, { resolve: ok, reject: no }); W.say(s, { q, ...m }); });
    W.lines(s, {
      limit: () => (known ? 16 * W.MAX_LINE : W.MAX_HELLO), bad: () => fail(new Error('TwinDesk’s answer makes no sense')),
      on: (m) => {
        if (!known) {
          // Something else that took the name doesn't know the key: nothing is asked of it.
          if (!W.isNonce(m.n) || !W.same(m.proof, W.proof(l.key, 'app', mine, m.n))) return fail(new Error('That isn’t TwinDesk answering'));
          known = true;
          clearTimeout(timer);
          W.say(s, { proof: W.proof(l.key, 'command', mine, m.n) });
          return resolve({ call: (name, ...args) => ask({ call: name, args }), watch: (names, fn) => { heard = fn; return ask({ watch: names }); }, gone: (fn) => { left = fn; if (over) fn(); }, close: () => { left = null; s.end(); s.unref(); } });
        }
        if (m.event) return heard && heard(m.event, m.d);
        const w = waits.get(m.q);
        if (!w) return;
        waits.delete(m.q);
        if (typeof m.error === 'string') w.reject(new Error(m.error)); else w.resolve(m.value);
      },
    });
  });
}

module.exports = { open, link };
