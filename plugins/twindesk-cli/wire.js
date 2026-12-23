// TwinDesk plugins. GPL-3.0, see LICENSE.
// What the command and the running app say to each other over the private pipe (a Unix socket on Mac and Linux):
// one JSON object a line. Both first prove they know the key of plugin-data/twindesk-cli/link.json, a file only this
// user can read, without sending it: a program that took the pipe's name learns nothing, and one that can't read the file
// gets no further than the greeting.
//   command → {hello: 1, n}          app → {n, proof}          command → {proof}
//   command → {q, call, args}        app → {q, value} or {q, error}
//   command → {q, watch: [names]}    app → {q, value: true}, then {event, d} until the command leaves
'use strict';

const crypto = require('crypto');

const MAX_HELLO = 1024; // before the proof
const MAX_LINE = 4 * 1024 * 1024; // after it: the clipboard's text is up to a million letters

const nonce = () => crypto.randomBytes(24).toString('hex');
const proof = (key, who, a, b) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(`twindesk-cli 1 ${who} ${a} ${b}`).digest('hex');
const isNonce = (n) => typeof n === 'string' && /^[0-9a-f]{48}$/.test(n);
const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Calls on(object) for each line. A line that's too long or isn't an object: bad(). limit() is asked each time.
function lines(socket, { limit, on, bad }) {
  let parts = [], size = 0, over = false;
  const fail = () => { over = true; parts = []; bad(); };
  socket.on('data', (chunk) => {
    let from = 0;
    while (!over && from < chunk.length) {
      const at = chunk.indexOf(10, from);
      const piece = chunk.subarray(from, at < 0 ? chunk.length : at);
      size += piece.length;
      if (size > limit()) return fail();
      parts.push(piece);
      if (at < 0) return;
      const text = Buffer.concat(parts).toString('utf8');
      parts = []; size = 0; from = at + 1;
      let m;
      try { m = JSON.parse(text); } catch (_) { return fail(); }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return fail();
      on(m);
    }
  });
}
const say = (socket, m) => socket.write(JSON.stringify(m) + '\n');

module.exports = { MAX_HELLO, MAX_LINE, nonce, proof, isNonce, same, lines, say };
