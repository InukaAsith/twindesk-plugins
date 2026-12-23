// TwinDesk plugins. GPL-3.0, see LICENSE.
// Receiving, against messages written by hand from the protocol's specification. Run: node plugins/localsend/test/receive.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const K = require('./kit.js');
const { computer, file, info, prepare, raw, sha, tick, until, upload } = K;

(async () => {
  // ---- off: nothing on the network, and nothing done ----
  const pc = await computer('Desk');
  await tick(200);
  assert.ok(!pc.secrets.identity && pc.pushes < 3, 'no certificate, no socket, nothing drawn');

  // The page open, receiving off: devices may say who they are, nobody may send.
  const seen = await pc.port();
  assert.strictEqual((await prepare(seen, [file('a', 'a.txt', 'x')])).status, 403);
  const hi = await raw(seen, 'POST', '/api/localsend/v2/register', info({ alias: 'Phone \u202e<b>', fingerprint: 'AA:bb' }));
  assert.ok(hi.status === 200 && hi.json.alias === 'Desk' && /^[0-9A-F]{64}$/.test(hi.json.fingerprint) && hi.json.version === '2.2');
  assert.ok(pc.row('Devices nearby', 'Phone <b>'), 'listed, without the hidden mark');

  pc.set('receive', true);
  const port = await pc.port();

  // The page closed and receiving off: its port closes. Switched on, it stays.
  const shut = await computer('Shut', { net: { look: 300, wait: 100 } });
  const was = await shut.port();
  const gone = (p) => raw(p, 'GET', '/api/localsend/v2/info').then(() => false, (e) => e.code === 'ECONNREFUSED');
  await until(() => gone(was), 'closed with the page');
  await tick(200); // its last drawing
  const drawn = shut.pushes;
  await tick(700);
  assert.strictEqual(shut.pushes, drawn, 'no timer left');
  shut.set('receive', true);
  const stays = await shut.port();
  await tick(900);
  assert.ok(!await gone(stays));
  shut.stop();

  // ---- normal ----
  const body = Buffer.from('hello, world');
  let asking = prepare(port, [file('one', 'note.txt', body, { sha256: sha(body), metadata: { modified: '2021-01-01T12:34:56Z' } }), file('two', 'trip/day 1/ä 🎉.jpg', 'jpg'), file('three', 'no.txt', 'no'), file('nil', 'empty', '')]);
  let q = await pc.asked();
  assert.deepStrictEqual([q.who, q.files.map((f) => f.name), q.total], ['Hand', ['note.txt', 'trip/day 1/ä 🎉.jpg', 'no.txt', 'empty'], 17]);
  assert.strictEqual(pc.windows.length, 1, 'asked in a window of its own');
  assert.strictEqual((await prepare(port, [file('x', 'x', 'x')])).status, 409, 'one session at a time');
  await pc.call('accept', { id: q.id, no: ['three'] });
  assert.ok(!pc.windows[0].open);
  let s = (await asking).json;
  assert.deepStrictEqual(Object.keys(s.files), ['one', 'two', 'nil']);
  assert.strictEqual((await prepare(port, [file('x', 'x', 'x')])).status, 409);
  assert.strictEqual((await raw(port, 'POST', `/api/localsend/v2/upload?sessionId=${s.sessionId}&fileId=one`, 'x')).status, 400);
  assert.strictEqual((await raw(port, 'POST', `/api/localsend/v2/upload?sessionId=${s.sessionId}&fileId=one&token=wrong`, 'x')).status, 403);
  assert.strictEqual((await raw(port, 'POST', `/api/localsend/v2/upload?sessionId=wrong&fileId=one&token=${s.files.one}`, 'x')).status, 403);
  assert.deepStrictEqual((await Promise.all([upload(port, s, 'one', body), upload(port, s, 'two', 'jpg')])).map((r) => r.status), [200, 200]);
  assert.strictEqual((await upload(port, s, 'one', body)).status, 403, 'a token works once');
  assert.strictEqual((await upload(port, s, 'nil', '')).status, 200);
  assert.deepStrictEqual(pc.files(), ['empty', 'note.txt', 'trip', 'trip/day 1', 'trip/day 1/ä 🎉.jpg']);
  assert.strictEqual(fs.statSync(path.join(pc.inbox, 'note.txt')).mtime.toISOString(), '2021-01-01T12:34:56.000Z');
  assert.match(pc.history()[0], /^From Hand \| 3 files, 15 B \| Received$/);

  // ---- never over a file, and hostile names stay inside ----
  const hostile = ['../../up.txt', '/abs.txt', 'C:\\Windows\\win.ini', 'CON', 'aux.txt', 'LPT¹.log', 'a:stream', 'trailing. . ', '.hidden', 'x'.repeat(3000) + '.jpg', '🎉'.repeat(200), 'note.txt', 'NOTE.txt', '..', '\u0000\u202egpj.exe', 'trip/../../../y', '\ud800lone', 'trip/new'];
  asking = prepare(port, hostile.map((n, i) => file(`f${i}`, n, `${i}`)));
  q = await pc.asked();
  await pc.call('accept', { id: q.id });
  s = (await asking).json;
  for (let i = 0; i < hostile.length; i++) assert.strictEqual((await upload(port, s, `f${i}`, `${i}`)).status, 200, hostile[i].slice(0, 30));
  const now = pc.files();
  assert.strictEqual(fs.readFileSync(path.join(pc.inbox, 'note.txt'), 'utf8'), 'hello, world');
  for (const f of ['up.txt', 'abs.txt', 'win.ini', '_CON', '_aux.txt', '_LPT¹.log', 'a_stream', 'trailing', '_hidden', 'note 2.txt', 'file', 'gpj.exe']) assert.ok(now.some((x) => x.split('/').pop() === f), `${f} in ${now}`);
  assert.ok(now.includes('trip 2/new') && now.includes('trip 2/y'), 'a folder that comes again gets one of its own');
  assert.ok(now.every((f) => Buffer.byteLength(path.basename(f)) <= 184 && !/part$/.test(f)));
  assert.deepStrictEqual(fs.readdirSync(pc.root).sort(), ['data', 'inbox', 'plugins'], 'nothing outside the folder');

  // ---- a wrong hash, too much, too little, a wrong length ----
  const before = pc.files().length;
  asking = prepare(port, [file('h', 'h.bin', 'good', { sha256: sha('good') }), file('m', 'm.bin', 'four')]);
  q = await pc.asked();
  await pc.call('accept', { id: q.id });
  s = (await asking).json;
  assert.strictEqual((await upload(port, s, 'h', 'evil')).status, 422);
  assert.strictEqual((await upload(port, s, 'm', 'longer than four')).status, 400);
  const chunked = await raw(port, 'POST', `/api/localsend/v2/upload?sessionId=${s.sessionId}&fileId=m&token=${s.files.m}`, 'longer than four', { headers: { 'Transfer-Encoding': 'chunked', 'Content-Length': undefined } }).catch((e) => e);
  assert.ok(chunked.status === 400 || chunked.code, 'no length given: counted');
  assert.strictEqual(pc.files().length, before, 'nothing of it stays');
  assert.strictEqual((await upload(port, s, 'h', 'good')).status, 200, 'and again, right');
  // The connection goes in the middle.
  const cut = await upload(port, s, 'm', 'four', { hold: 2 });
  await until(() => pc.files().some((f) => /part$/.test(f)), 'a part file');
  cut.req.destroy();
  await until(() => !pc.files().some((f) => /part$/.test(f)), 'the part file goes');
  assert.strictEqual(pc.files().length, before + 1);
  // Only a failed file is left: the same device may start again.
  asking = prepare(port, [file('m', 'm.bin', 'four')]);
  q = await pc.asked();
  assert.match(pc.history()[0], /Not complete, 1 of 2 saved/);
  await pc.call('decline', { id: q.id });
  assert.strictEqual((await asking).status, 403);

  // ---- cancelled from both sides, waiting and sending ----
  asking = prepare(port, [file('m', 'm.bin', 'four')]);
  await pc.asked();
  assert.strictEqual((await raw(port, 'POST', '/api/localsend/v2/cancel')).status, 200);
  await assert.rejects(asking);
  await until(() => !pc.host.stateOf('localsend') && !pc.windows.some((w) => w.open), 'the question goes');
  const big = Buffer.alloc(300000, 1);
  for (const side of ['sender', 'person']) {
    asking = prepare(port, [file('b', 'b.bin', big)]);
    q = await pc.asked();
    await pc.call('accept', { id: q.id });
    s = (await asking).json;
    await upload(port, s, 'b', big, { hold: 1000 });
    await until(() => pc.row('Transfers', 'From Hand'), 'it shows');
    if (side === 'sender') {
      assert.strictEqual((await raw(port, 'POST', '/api/localsend/v2/cancel?sessionId=nope')).status, 403);
      assert.strictEqual((await raw(port, 'POST', `/api/localsend/v2/cancel?sessionId=${s.sessionId}`)).status, 200);
    } else await pc.call('stopIn');
    await until(() => !pc.files().some((f) => /part$|^b/.test(f)), `${side}: nothing stays`);
    assert.match(pc.history()[0], side === 'sender' ? /Stopped by the sender/ : /\| Stopped, 0 of 1/);
    assert.strictEqual((await upload(port, s, 'b', big).catch(() => ({ status: 403 }))).status, 403);
  }

  // ---- sizes and bodies that can't be ----
  const pc2 = await computer('Two', { settings: { receive: true } });
  const p2 = await pc2.port();
  const huge = await prepare(p2, [file('a', 'a', '', { size: Number.MAX_SAFE_INTEGER })]);
  assert.ok(huge.status === 500 && huge.json.message === 'Not enough space' && !pc2.windows.length, 'refused without a question');
  assert.match(pc2.history()[0], /Not enough space for 8.0 PB/);
  for (const [f, why] of [[file('a', 'a', '', { size: -1 }), 'size'], [file('a', 'a', '', { size: 1.5 }), 'size'], [file('a', 'a', '', { size: '1' }), 'size'], [file('a', '', 'x'), 'name'], [file('a', 'a', 'x', { sha256: 'zz' }), 'sha256']]) {
    const r = await prepare(p2, [f]);
    assert.ok(r.status === 400 && r.json.message.includes(why), why);
  }
  assert.strictEqual((await raw(p2, 'POST', '/api/localsend/v2/prepare-upload', '{"info"')).status, 400);
  assert.strictEqual((await raw(p2, 'POST', '/api/localsend/v2/prepare-upload', 'x'.repeat(5e6)).catch(() => ({ status: 400 }))).status, 400);
  assert.strictEqual((await prepare(p2, Array.from({ length: 5001 }, (_, i) => file(`${i}`, 'a', '')))).status, 400);
  assert.strictEqual((await raw(p2, 'GET', '/api/localsend/v2/upload')).status, 404);
  assert.strictEqual((await raw(p2, 'GET', '/%2e%2e/x')).status, 404);
  await prepare(p2, [file('a', '', 'x')]); await prepare(p2, [file('a', '', 'x')]); await prepare(p2, [file('a', '', 'x')]);
  assert.strictEqual((await prepare(p2, [file('a', 'a', 'x')])).status, 429, 'twelve requests in a minute');
  pc2.stop();

  // ---- a PIN, with a limit ----
  const pc3 = await computer('Three', { settings: { receive: true } });
  const p3 = await pc3.port();
  await assert.rejects(pc3.call('setPin', { value: 'a b' }), /4 to 20/);
  await pc3.call('setPin', { value: '123456' });
  for (let i = 0; i < 2; i++) assert.strictEqual((await prepare(p3, [file('a', 'a', 'x')])).json.message, 'PIN required');
  asking = prepare(p3, [file('a', 'a', 'x')], { q: '?pin=123456' });
  await pc3.call('accept', { id: (await pc3.asked()).id });
  assert.strictEqual((await upload(p3, (await asking).json, 'a', 'x')).status, 200);
  for (let i = 0; i < 5; i++) assert.strictEqual((await prepare(p3, [file('a', 'a', 'x')], { q: '?pin=000000' })).status, 401);
  assert.strictEqual((await prepare(p3, [file('a', 'a', 'x')], { q: '?pin=123456' })).status, 429, 'the right one too, for a while');
  pc3.stop();

  // ---- texts, and v1 ----
  const pc4 = await computer('Four', { settings: { receive: true } });
  const p4 = await pc4.port();
  const text = 'see https://example.org/a?b=1. <script>';
  assert.strictEqual((await prepare(p4, [file('t', 't.txt', text, { fileType: 'text/plain', preview: text })])).status, 204);
  const row = pc4.row('Texts received', 'Hand');
  assert.strictEqual(row.hint, text);
  await pc4.call('copy', row.buttons.find((b) => b.label === 'Copy').args);
  await pc4.call('link', row.buttons.find((b) => b.label === 'Open link').args);
  assert.deepStrictEqual([pc4.clip, pc4.opened], [text, ['https://example.org/a?b=1']]);
  // A text file that isn't all in its preview is a file, asked about.
  asking = prepare(p4, [file('t', 't.txt', text, { fileType: 'text/plain', preview: 'see' })]);
  await pc4.call('decline', { id: (await pc4.asked()).id });
  await asking;
  const old = { alias: 'Old', deviceModel: 'Samsung', deviceType: 'mobile' };
  assert.strictEqual((await raw(p4, 'GET', '/api/localsend/v1/info?fingerprint=abc')).json.alias, 'Four');
  asking = prepare(p4, [file('i d', 'old.png', 'png', { fileType: 'image' })], { v1: true, who: old });
  await pc4.call('accept', { id: (await pc4.asked()).id });
  const tokens = (await asking).json;
  assert.strictEqual(typeof tokens['i d'], 'string', 'v1 answers with the tokens alone');
  assert.strictEqual((await raw(p4, 'POST', `/api/localsend/v1/send?fileId=${encodeURIComponent('i d')}&token=${tokens['i d']}`, 'png')).status, 200);
  assert.deepStrictEqual(pc4.files(), ['old.png']);

  // Switched off in the middle, and stopped: everything goes.
  asking = prepare(p4, [file('b', 'b.bin', big)]);
  await pc4.call('accept', { id: (await pc4.asked()).id });
  await upload(p4, (await asking).json, 'b', big, { hold: 1000 });
  pc4.set('receive', false);
  await until(() => pc4.files().length === 1, 'the part file goes');
  pc4.stop();
  pc.stop();
  await until(() => raw(p4, 'GET', '/api/localsend/v2/info').then(() => false, (e) => e.code === 'ECONNREFUSED'), 'the port is free');
  console.log('localsend receive: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { K.done(); setTimeout(() => process.exit(), 500).unref(); });
