// TwinDesk plugins. GPL-3.0, see LICENSE.
// Two computers with the plugin, and devices written by hand: finding, sending, PIN, keys, favourites, sharing.
// Run: node plugins/localsend/test/send.js
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const K = require('./kit.js');
const Cert = require('../lib/cert.js');
const { hosts } = require('../lib/discovery.js');
const { computer, file, freeUdp, info, prepare, raw, sha, tick, until } = K;

// A receiver by hand: how(kind, url, body) → [status, json] or nothing (it hangs).
async function device(how, { secure = true, port = 0 } = {}) {
  const id = Cert.make();
  const got = [];
  const on = async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const what = url.pathname.replace('/api/localsend/', '');
    const parts = [];
    try { for await (const c of req) parts.push(c); } catch (_) { got.push(['cut', what]); return; }
    const body = Buffer.concat(parts);
    got.push([what, url.searchParams, body]);
    const r = how(what, url.searchParams, body);
    if (!r) return;
    res.writeHead(r[0], { 'Content-Type': 'application/json' });
    res.end(r[1] ? JSON.stringify(r[1]) : '');
  };
  const server = secure ? https.createServer(id, on) : http.createServer(on);
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { got, port: server.address().port, fp: Cert.read(JSON.stringify(id)).fp, close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }) };
}
const me = (alias, x) => info({ alias, version: '2.1', ...x });
const all = (body) => Object.fromEntries(Object.keys(JSON.parse(body).files).map((id) => [id, `t-${id}`]));

(async () => {
  assert.deepStrictEqual(hosts({ address: '192.168.1.7', netmask: '255.255.255.252' }), ['192.168.1.5', '192.168.1.6'].filter((x) => x !== '192.168.1.7'));
  assert.strictEqual(hosts({ address: '10.0.5.7', netmask: '255.0.0.0' }).length, 253, 'never more than the 254 around');

  // ---- they find each other by the announcement ----
  const [ua, ub] = [await freeUdp(), await freeUdp()];
  const a = await computer('Alpha', { udp: { port: ua, to: ub } });
  const b = await computer('Beta', { settings: { receive: true }, udp: { port: ub, to: ua } });
  const pb = await b.port();
  a.page();
  await until(() => a.row('Devices nearby', 'Beta') && b.row('Devices nearby', 'Alpha'), 'both listed');
  // The announcement as the protocol has it, and the answer over UDP when there's no server where it came from.
  const heard = [];
  const ear = dgram.createSocket('udp4').on('message', (m) => heard.push(JSON.parse(m)));
  await new Promise((r) => ear.bind(0, '127.0.0.1', r));
  const c = await computer('Gamma', { settings: { receive: true }, udp: { to: ear.address().port } });
  await until(() => heard.length >= 3, 'three announcements');
  assert.ok(heard.every((h) => h.announce === true && h.announcement === true && h.alias === 'Gamma' && h.port && h.protocol === 'https' && h.fingerprint.length === 64));
  heard.length = 0;
  for (const junk of ['{', '[]', JSON.stringify({ alias: 5 }), 'x'.repeat(5000)]) ear.send(junk, c.udpPort, '127.0.0.1');
  ear.send(JSON.stringify(me('UDP only', { announce: true, port: 9, fingerprint: 'zz' })), c.udpPort, '127.0.0.1');
  await until(() => heard.some((h) => h.announce === false), 'the answer over UDP');
  assert.ok(c.row('Devices nearby', 'UDP only'));
  c.stop();
  ear.close();

  // ---- files, a folder and a text, to one that accepts some ----
  const src = path.join(K.tmp, 'src');
  fs.mkdirSync(path.join(src, 'Trip/deep'), { recursive: true });
  const big = crypto.randomBytes(5 * 1024 * 1024 + 7);
  fs.writeFileSync(path.join(src, 'big.bin'), big);
  fs.writeFileSync(path.join(src, 'Trip/deep/ü.txt'), 'deep');
  fs.writeFileSync(path.join(src, 'Trip/empty'), '');
  await assert.rejects(a.call('send'), /Choose a device/);
  const beta = a.row('Devices nearby', 'Beta');
  await a.call('choose', { ...beta.switch.args, value: true });
  await assert.rejects(a.call('send'), /Choose files/);
  a.pick = [path.join(src, 'big.bin')]; await a.call('files');
  a.pick = [path.join(src, 'Trip')]; await a.call('folders');
  assert.strictEqual(a.card('Send').rows[0].label, '3 files, 5.0 MB');
  await a.call('send');
  let q = await b.asked();
  assert.deepStrictEqual(q.files.map((f) => f.name).sort(), ['Trip/deep/ü.txt', 'Trip/empty', 'big.bin']);
  assert.strictEqual(a.row('Transfers', 'To Beta').value.text, 'Waiting for an answer…');
  await b.call('accept', { id: q.id });
  await until(() => a.history()[0], 'sent');
  assert.deepStrictEqual(a.history(), ['To Beta | 3 files, 5.0 MB | Sent']);
  assert.deepStrictEqual(b.files(), ['Trip', 'Trip/deep', 'Trip/deep/ü.txt', 'Trip/empty', 'big.bin']);
  assert.strictEqual(sha(fs.readFileSync(path.join(b.inbox, 'big.bin'))), sha(big));
  await a.call('text', { value: 'héllo' });
  await a.call('send');
  await until(() => b.row('Texts received', 'Alpha'), 'the text');
  assert.strictEqual(b.row('Texts received', 'Alpha').hint, 'héllo');
  assert.strictEqual((await until(() => b.notes.find((n) => /^Text from Alpha/.test(n)), 'said')).includes('héllo'), false, 'what it says stays off the notification');

  // ---- a wrong PIN, then the right one ----
  await b.call('setPin', { value: '2468' });
  a.pick = [path.join(src, 'big.bin')]; await a.call('files'); await a.call('send');
  let row = await until(() => { const r = a.row('Transfers', 'To Beta'); return r.input && r; }, 'asks for the PIN');
  await a.call('pin', { ...row.input.args, value: '1111' });
  await until(() => /wrong/.test(a.row('Transfers', 'To Beta').hint), 'wrong');
  await a.call('pin', { ...row.input.args, value: '2468' });
  q = await b.asked();
  // Declined, then again.
  await b.call('decline', { id: q.id });
  row = await until(() => { const r = a.row('Transfers', 'To Beta'); return /Declined/.test(r.hint) && r; }, 'declined');
  await a.call('retry', row.buttons[0].args);
  q = await b.asked();
  // The sender gives up while it's being asked.
  await a.call('stop', row.buttons[0].args);
  await until(() => !b.host.stateOf('localsend'), 'the question goes');
  assert.match(a.history()[0], /\| Stopped$/);
  await b.call('setPin', { value: '' });
  await a.call('dismiss', {});

  // ---- favourites: the key is kept, saved without asking only for the one that has it ----
  await b.call('add', { value: `127.0.0.1:${await a.port()}` });
  const fav = b.row('Favourites', 'Alpha');
  assert.ok(fav && !b.row('Devices nearby', 'Alpha'), 'in one place only');
  await assert.rejects(b.call('add', { value: 'ftp://x' }), /Write an address/);
  await assert.rejects(b.call('add', { value: '127.0.0.1:9' }), /No LocalSend answered/);
  await assert.rejects(b.call('add', { value: `127.0.0.1:${pb}` }), /this computer/);
  await b.call('auto', fav.menu.find((m) => /without asking/.test(m.label)).args);
  const asked = b.windows.length;
  a.pick = [path.join(src, 'big.bin')]; await a.call('files'); await a.call('send');
  await until(() => b.files().includes('big 2.bin'), 'saved');
  assert.strictEqual(b.windows.length, asked, 'without asking');
  // Somebody else with its name and fingerprint: asked, and warned.
  const mine = JSON.parse(fs.readFileSync(path.join(b.root, 'data/localsend/state.json'))).favourites[0];
  const liar = await device(() => [200, me('Alpha')]);
  let fake = prepare(pb, [file('x', 'x.exe', 'x')], { who: me('Alpha', { fingerprint: mine.fp, port: liar.port }) });
  q = await b.asked();
  assert.ok(q.bad && /its key is another one/.test(q.proof));
  await b.call('decline', { id: q.id });
  assert.strictEqual((await fake).status, 403);
  await until(() => !b.host.stateOf('localsend'), 'over');
  fake = prepare(pb, [file('x', 'x.exe', 'x')], { who: me('Alpha', { fingerprint: mine.fp, port: 9 }) });
  q = await b.asked();
  assert.match(q.proof, /couldn’t be checked/);
  await b.call('decline', { id: q.id });
  await fake;
  await liar.close();

  // ---- a device whose key changes: nothing is sent until the person says so ----
  const taken = (w, s, body) => (/info|register/.test(w) ? [200, me('Tablet')] : /prepare/.test(w) ? [200, { sessionId: 'S', files: all(body) }] : [200]);
  let tab = await device(taken);
  await a.call('add', { value: `127.0.0.1:${tab.port}` });
  await a.call('choose', { key: beta.switch.args.key, value: false });
  await a.call('choose', { ...a.row('Favourites', 'Tablet').switch.args, value: true });
  const { port } = tab;
  await tab.close();
  tab = await device(taken, { port });
  await a.call('text', { value: 'secret' }); await a.call('send');
  row = await until(() => { const r = a.row('Transfers', 'To Tablet'); return /key/.test(r.hint) && r; }, 'warned');
  assert.strictEqual(tab.got.length, 0, 'not a request reached it');
  await a.call('trust', row.buttons[0].args);
  await until(() => tab.got.find((g) => g[0] === 'v2/upload' && g[2].toString() === 'secret'), 'sent then');
  assert.strictEqual(JSON.parse(tab.got.find((g) => g[0] === 'v2/prepare-upload')[2]).files[tab.got.find((g) => g[0] === 'v2/upload')[1].get('fileId')].preview, 'secret');
  await until(() => a.row('Transfers', 'To Tablet').value.text === 'Sent', 'done');

  // ---- several at once; one takes a file and refuses the other, one fails and is tried again; plain HTTP and v1 ----
  let broken = true;
  const flaky = await device((w, s, body) => (/info|register/.test(w) ? [200, me('Flaky')] : /prepare/.test(w) ? [200, { sessionId: 'S', files: all(body) }] : broken ? [422] : [200]));
  const picky = await device((w, s, body) => (/info|register/.test(w) ? [200, me('Picky', { protocol: 'http' })] : /prepare/.test(w) ? [200, { sessionId: 'S', files: Object.fromEntries(Object.entries(all(body)).slice(0, 1)) }] : [200]), { secure: false });
  const old = await device((w, s, body) => (w === 'v1/info' ? [200, { alias: 'Old', deviceType: 'mobile' }] : w === 'v1/send-request' ? [200, all(body)] : w === 'v1/send' ? [200] : [404]));
  await a.call('choose', { ...a.row('Favourites', 'Tablet').switch.args, value: false });
  for (const [d, name] of [[flaky, 'Flaky'], [picky, 'Picky'], [old, 'Old']]) { await a.call('add', { value: `127.0.0.1:${d.port}` }); await a.call('choose', { ...a.row('Favourites', name).switch.args, value: true }); }
  assert.ok(/not encrypted/.test(a.row('Favourites', 'Picky').hint) && !a.row('Favourites', 'Picky').menu.some((m) => m.op === 'auto'), 'no key to check: never without asking');
  a.pick = [path.join(src, 'Trip')]; await a.call('folders'); await a.call('send');
  await until(() => !a.card('Transfers').rows.some((r) => r.value && !['Sent', 'Not sent'].includes(r.value.text)), 'all over');
  assert.strictEqual(a.row('Transfers', 'To Picky').value.text, 'Sent');
  assert.strictEqual(picky.got.filter((g) => g[0] === 'v2/upload').length, 1);
  assert.strictEqual(old.got.filter((g) => g[0] === 'v1/send').length, 2);
  row = a.row('Transfers', 'To Flaky');
  assert.match(row.hint, /arrived damaged/);
  broken = false;
  await a.call('retry', row.buttons[0].args);
  await until(() => a.row('Transfers', 'To Flaky').value.text === 'Sent', 'the second time');
  for (const d of [flaky, picky, old, tab]) await d.close();

  // ---- cancelled in the middle, busy, hostile answers ----
  for (const f of ['Flaky', 'Picky', 'Old']) await a.call('forget', a.row('Favourites', f).menu.find((m) => m.op === 'forget').args);
  let mode = 'hang';
  const odd = await device((w, s, body) => {
    if (/info|register/.test(w)) return [200, me('Odd')];
    if (w === 'v2/cancel') return [200];
    if (mode === 'busy') return [409];
    if (mode === 'proto') return [200, { sessionId: { a: 1 }, files: ['x'] }];
    if (mode === 'long') return [200, { files: 'x'.repeat(5e6) }];
    return /prepare/.test(w) ? [200, { sessionId: 'S', files: all(body) }] : null;
  });
  await a.call('add', { value: `127.0.0.1:${odd.port}` });
  await a.call('choose', { ...a.row('Favourites', 'Odd').switch.args, value: true });
  await a.call('dismiss', {});
  a.pick = [path.join(src, 'big.bin')]; await a.call('files'); await a.call('send');
  await until(() => odd.got.some((g) => g[0] === 'v2/upload'), 'under way');
  row = a.row('Transfers', 'To Odd');
  await a.call('stop', row.buttons[0].args);
  await until(() => odd.got.some((g) => g[0] === 'v2/cancel' && g[1].get('sessionId') === 'S'), 'it’s told');
  for (const [m, hint] of [['busy', /busy/], ['proto', /Declined|error/], ['long', /connection was lost/]]) {
    mode = m;
    await a.call('retry', row.buttons[0].args);
    await until(() => hint.test(a.row('Transfers', 'To Odd').hint), m);
  }
  await odd.close();
  await a.call('retry', row.buttons[0].args);
  await until(() => /isn’t open there/.test(a.row('Transfers', 'To Odd').hint), 'closed');

  // ---- Search asks the addresses, only then ----
  const s1 = await computer('Seeker', { net: { scanPort: pb } });
  Object.assign(globalThis.lsNet[Object.keys(globalThis.lsNet).length].udp, { nets: () => [{ address: '127.0.0.2', netmask: '255.255.255.252' }] });
  s1.page();
  await tick(300);
  assert.ok(!s1.row('Devices nearby', 'Beta'));
  await s1.call('search');
  await until(() => s1.row('Devices nearby', 'Beta'), 'found');
  s1.stop();

  // ---- a link for a browser ----
  a.pick = [path.join(src, 'Trip')]; await a.call('folders');
  await a.call('share');
  const url = a.row('Share with a browser', 'http://').label;
  const pin = a.row('Share with a browser', 'PIN').value.text;
  const page = await fetch(url);
  assert.ok(/<form/.test(await page.text()) && /script-src 'sha256-/.test(page.headers.get('content-security-policy')));
  const list = (p) => fetch(`${url}/api/localsend/v2/prepare-download${p}`, { method: 'POST' });
  assert.deepStrictEqual([(await list('')).status, (await list('?pin=1')).status], [401, 401]);
  const d = await (await list(`?pin=${pin}`)).json();
  assert.strictEqual((await list(`?sessionId=${d.sessionId}`)).status, 200, 'the page again');
  const u = Object.values(d.files).find((f) => /ü/.test(f.fileName));
  const got = await fetch(`${url}/api/localsend/v2/download?sessionId=${d.sessionId}&fileId=${u.id}`);
  assert.ok(await got.text() === 'deep' && /filename\*=UTF-8''%C3%BC\.txt/.test(got.headers.get('content-disposition')));
  assert.strictEqual((await fetch(`${url}/api/localsend/v2/download?sessionId=x&fileId=${u.id}`)).status, 403);
  assert.strictEqual((await fetch(`${url}/../../etc/passwd`)).status, 404);
  // The same over the encrypted port, as another LocalSend asks.
  assert.strictEqual((await raw(await a.port(), 'POST', `/api/localsend/v2/prepare-download?pin=${pin}`)).status, 200);
  await a.call('shareStop');
  await assert.rejects(fetch(url));

  // ---- stopped: nothing is left listening, and no key or PIN in the open ----
  const pa = await a.port();
  a.stop(); b.stop();
  for (const p of [pa, pb]) await until(() => raw(p, 'GET', '/api/localsend/v2/info').then(() => false, (e) => e.code === 'ECONNREFUSED'), 'closed');
  assert.ok(!/PRIVATE KEY|2468/.test(fs.readFileSync(path.join(b.root, 'data/localsend/state.json'), 'utf8')));
  assert.ok(![...a.logs, ...b.logs].some((l) => /TypeError|ReferenceError/.test(l)), a.logs.join('\n'));
  console.log('localsend send: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { K.done(); setTimeout(() => process.exit(), 500).unref(); });
