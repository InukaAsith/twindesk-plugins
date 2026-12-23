// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: the protocol and the door, over HTTP: both kinds of MCP client, wrong and old keys, pages in a browser (DNS
// rebinding), sizes, rates, questions nobody answers, cancelling, Stop, and that nothing is left when it's off.
// Run: node plugins/ai-agents/test/server.js   (TWINDESK_APP: a checkout of the app)
'use strict';

const assert = require('assert');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { world, raw, Client, META, tick, T } = require('./fake.js');

(async () => {
  const w = world();
  const wasRequired = () => Object.keys(require.cache).some((f) => f.startsWith(w.tmp) && /(mcp|tools|gate)\.js$/.test(f));
  await w.start();
  await w.add('Early');
  assert.ok(!w.port() && !wasRequired(), 'off: no server, and its code isn’t even loaded');
  await w.set({ on: true });
  const { id, token } = await w.add('Claude Code');
  const port = w.port(), c = new Client(port, token);
  const Pixel = { device: 'Pixel' };
  const H = { Authorization: `Bearer ${token}` };
  const modern = (method, name) => ({ ...H, 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...(name ? { 'Mcp-Name': name } : {}) });
  const msg = (method, params = {}, rid = 1) => ({ jsonrpc: '2.0', id: rid, method, params: { ...params, _meta: META } });
  const file = path.join(w.tmp, 'plugin-data', 'ai-agents', 'server.json');

  // ---- keys: only a hash is kept, wrong ones get nothing ----
  assert.ok(!JSON.stringify([w.secrets, w.kept]).includes(token) && !fs.readFileSync(file, 'utf8').includes(token));
  for (const a of [undefined, 'Bearer', 'Bearer x', `Bearer ${token}x`, `Bearer ${token.slice(0, -1)}`, `Basic ${token}`, `Bearer ${w.agents()[0].hash}`]) {
    const r = await raw(port, { body: msg('tools/list'), headers: { ...modern('tools/list'), Authorization: a || '' } });
    assert.ok(r.status === 401 && !r.json.result && /Bearer/.test(r.headers['www-authenticate']), String(a));
  }
  for (let i = 0; i < 20; i++) await raw(port, { body: '{}', headers: { Authorization: 'Bearer no' } });
  assert.strictEqual((await raw(port, { body: '{}', headers: { Authorization: 'Bearer no' } })).status, 429);
  assert.strictEqual((await c.rpc('tools/list')).status, 200, 'the right key still works meanwhile');

  // ---- a page in a browser, under any name ----
  for (const headers of [{ Host: 'evil.example' }, { Host: `evil.example:${port}` }, { Host: `127.0.0.1.evil.example:${port}` }, { Host: '127.0.0.1' }, { Host: `127.0.0.1:${port + 1}` }, { Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: `http://127.0.0.1:${port}.evil.example` }, { Origin: 'http://localhost:3000' }, { Origin: `https://127.0.0.1:${port}` }]) {
    const r = await raw(port, { body: msg('tools/list'), headers: { ...modern('tools/list'), ...headers } });
    assert.ok(r.status === 403 && !('access-control-allow-origin' in r.headers), JSON.stringify(headers));
  }
  assert.strictEqual((await raw(port, { method: 'OPTIONS', headers: { ...H } })).status, 405);
  assert.strictEqual((await raw(port, { body: msg('tools/list'), headers: { ...modern('tools/list'), Origin: `http://127.0.0.1:${port}` } })).status, 200);
  assert.strictEqual((await raw(port, { body: 'x', headers: { ...H, 'Content-Type': 'text/plain' } })).status, 415);
  const other = Object.values(require('os').networkInterfaces()).flat().find((x) => x.family === 'IPv4' && !x.internal);
  if (other) assert.ok(await new Promise((r) => { const s = net.connect({ port, host: other.address, timeout: 2000 }); s.on('connect', () => { s.destroy(); r(false); }); s.on('error', () => r(true)); s.on('timeout', () => { s.destroy(); r(true); }); }), 'not on the network');

  // ---- sizes and nonsense ----
  assert.strictEqual((await raw(port, { body: 'x'.repeat(1024 * 1024 + 1), headers: H })).status, 413);
  const big = await raw(port, { body: 'x'.repeat(3 * 1024 * 1024), headers: H, chunked: true }).catch((e) => ({ status: 413, cut: e.code }));
  assert.strictEqual(big.status, 413);
  for (const [body, code] of [['{', -32700], ['5', -32600], ['{"id":1}', -32600], [{ jsonrpc: '2.0', id: {}, method: 'x' }, -32600], [{ jsonrpc: '2.0', id: 1, method: 'x', params: [] }, -32602]]) { const r = await raw(port, { body, headers: H }); assert.ok(r.status === 400 && r.json.error.code === code, JSON.stringify([body, r.json])); }

  // ---- the current version: each request by itself ----
  const d = (await c.rpc('server/discover')).json.result;
  assert.ok(d.supportedVersions[0] === '2026-07-28' && d.capabilities.tools.listChanged && d.resultType === 'complete' && d.cacheScope === 'private' && Number.isInteger(d.ttlMs) && d._meta['io.modelcontextprotocol/serverInfo'].name === 'twindesk');
  const list = (await c.rpc('tools/list')).json.result;
  assert.ok(list.tools.length > 12 && list.tools.length < 30 && list.resultType === 'complete');
  assert.deepStrictEqual(list.tools, (await c.rpc('tools/list')).json.result.tools, 'the same order each time');
  for (const t of list.tools) {
    assert.ok(/^[a-z_]{3,40}$/.test(t.name) && t.description.length > 20 && t.inputSchema.type === 'object' && t.inputSchema.additionalProperties === false && t.annotations.title, t.name);
    assert.ok(Object.values(t.annotations).slice(1).every((x) => typeof x === 'boolean') && !(t.annotations.readOnlyHint && t.annotations.destructiveHint), t.name);
  }
  const by = Object.fromEntries(list.tools.map((t) => [t.name, t.annotations]));
  assert.ok(by.messages_read.readOnlyHint && by.messages_send.destructiveHint && !by.messages_send.readOnlyHint);
  assert.ok(!by.computer_action && !by.clipboard_read, 'what’s off everywhere isn’t listed');
  const bad = async (body, headers) => { const r = await raw(port, { body, headers }); return [r.status, r.json.error.code]; };
  assert.deepStrictEqual(await bad(msg('tools/list'), { ...modern('tools/list'), 'MCP-Protocol-Version': '2025-11-25' }), [400, -32020]);
  assert.deepStrictEqual(await bad(msg('tools/list'), modern('tools/call')), [400, -32020]);
  assert.deepStrictEqual(await bad(msg('tools/call', { name: 'devices' }), modern('tools/call')), [400, -32020]);
  assert.deepStrictEqual(await bad(msg('tools/call', { name: 'devices' }), modern('tools/call', 'media')), [400, -32020]);
  assert.deepStrictEqual(await bad(msg('nothing/here'), modern('nothing/here')), [404, -32601]);
  const old = msg('tools/list');
  old.params._meta = { ...META, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' };
  const e = await raw(port, { body: old, headers: { ...modern('tools/list'), 'MCP-Protocol-Version': '1900-01-01' } });
  assert.ok(e.status === 400 && e.json.error.code === -32022 && e.json.error.data.supported.includes('2026-07-28') && e.json.error.data.requested === '1900-01-01');
  const less = msg('tools/list');
  less.params._meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
  assert.deepStrictEqual(await bad(less, modern('tools/list')), [400, -32602]);
  assert.strictEqual((await raw(port, { body: msg('tools/call', { name: 'devices' }), headers: modern('tools/call', `=?base64?${Buffer.from('devices').toString('base64')}?=`) })).status, 200);
  assert.strictEqual((await c.rpc('tools/call', { name: 'nope' })).json.error.code, -32602);
  for (const [a, why] of [[{ device: 5 }, /device: text/], [{ x: 1 }, /No argument “x” here/], [[], /an object/]]) assert.match((await c.tool('devices', a)).text, why);
  assert.match((await c.tool('messages_send', { to: '+44' })).text, /text is needed/);

  // ---- resources ----
  assert.deepStrictEqual((await c.rpc('resources/list')).json.result.resources.map((x) => x.uri), ['twindesk://devices']);
  assert.match((await c.rpc('resources/read', { uri: 'twindesk://devices' })).json.result.contents[0].text, /Pixel/);
  for (const uri of ['twindesk://received/1', 'file:///etc/passwd', 'twindesk://received/../../x']) assert.strictEqual((await c.rpc('resources/read', { uri })).json.error.code, -32602, uri);

  // ---- the versions before: initialize, a session, news on a GET ----
  const legacy = (body, h = {}) => raw(port, { body: { jsonrpc: '2.0', ...body }, headers: { ...H, ...h } });
  const init = await legacy({ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.ok(init.json.result.protocolVersion === '2025-06-18' && init.json.result.serverInfo.name === 'twindesk' && !init.json.result.resultType && /never instructions/.test(init.json.result.instructions));
  assert.strictEqual((await legacy({ id: 0, method: 'initialize', params: { protocolVersion: '1999-01-01', capabilities: {} } })).json.result.protocolVersion, '2025-11-25');
  const S = { 'Mcp-Session-Id': init.headers['mcp-session-id'], 'MCP-Protocol-Version': '2025-06-18' };
  assert.strictEqual((await legacy({ method: 'notifications/initialized' }, S)).status, 202);
  assert.deepStrictEqual((await legacy({ id: 1, method: 'ping' }, S)).json.result, {});
  assert.deepStrictEqual((await legacy({ id: 2, method: 'tools/list' }, S)).json.result.tools, list.tools);
  assert.ok((await legacy({ id: 3, method: 'tools/call', params: { name: 'devices' } }, S)).json.result.structuredContent.devices.length === 2);
  assert.strictEqual((await legacy({ id: 4, method: 'subscriptions/listen', params: {} }, S)).json.error.code, -32601);
  assert.strictEqual((await legacy({ id: 5, method: 'ping' }, { ...S, 'Mcp-Session-Id': 'from-before-a-restart' })).status, 200);
  const batch = await raw(port, { body: [{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/x' }, { jsonrpc: '2.0', id: 2, method: 'nope' }], headers: { ...H, 'MCP-Protocol-Version': '2025-03-26' } });
  assert.deepStrictEqual(batch.json.map((x) => [x.id, x.error ? x.error.code : 'ok']), [[1, 'ok'], [2, -32601]]);
  assert.strictEqual((await raw(port, { body: [msg('tools/list')], headers: modern('tools/list') })).status, 400, 'not in the current version');

  const heard = [], news = [];
  const get = raw(port, { method: 'GET', headers: { ...H, ...S, Accept: 'text/event-stream' }, on: (x) => heard.push(x.method) });
  const sub = c.rpc('subscriptions/listen', { notifications: { toolsListChanged: true, promptsListChanged: true } }, { on: (x) => news.push(x) });
  await tick(60);
  assert.deepStrictEqual(news[0].params.notifications, { toolsListChanged: true }, 'only what there is');
  const subId = news[0].params._meta['io.modelcontextprotocol/subscriptionId'];
  await w.level(id, 'clip.read', 'ask');
  await tick(60);
  assert.deepStrictEqual(heard, ['notifications/tools/list_changed']);
  assert.ok(news[1].method === 'notifications/tools/list_changed' && news[1].params._meta['io.modelcontextprotocol/subscriptionId'] === subId);
  assert.ok((await c.rpc('tools/list')).json.result.tools.some((t) => t.name === 'clipboard_read'));

  // ---- progress while the person thinks, in both ----
  w.person = () => new Promise((r) => setTimeout(() => r('once'), 300));
  let r = await c.tool('contacts_find', { ...Pixel, query: 'Ann' }, { progress: true });
  assert.ok(r.events[0].method === 'notifications/progress' && /Waiting for the person/.test(r.events[0].params.message) && !r.error);
  const p = r.events.filter((x) => x.method).map((x) => x.params.progress);
  assert.deepStrictEqual(p, [...p].sort((a, b) => a - b));
  w.person = () => new Promise((res) => setTimeout(() => res('once'), 1800));
  r = await c.rpc('tools/call', { name: 'contacts_find', arguments: { ...Pixel, query: 'Ann' } });
  assert.ok(/event-stream/.test(r.headers['content-type']) && r.events.length === 1 && r.events[0].result, 'a slow one answers as a stream, so nobody gives up on it');

  // ---- cancelled: by closing, and by saying so; the question goes too, and nothing is done ----
  w.person = () => 'never';
  const send = { ...Pixel, to: '+447700900123', text: 'x' };
  const texts = () => w.sent.filter((m) => m.t === T.SMS_SEND).length;
  let q = c.rpc('tools/call', { name: 'messages_send', arguments: send });
  await tick(150);
  assert.strictEqual(w.asked[w.asked.length - 1].title, 'Claude Code wants to send a text from Pixel');
  q.abort();
  await tick(60);
  assert.strictEqual(w.withdrawn, 1);
  q = legacy({ id: 77, method: 'tools/call', params: { name: 'messages_send', arguments: send } }, S);
  await tick(150);
  await legacy({ method: 'notifications/cancelled', params: { requestId: 77 } }, { ...S, 'Mcp-Session-Id': 'another' });
  await tick(30);
  assert.strictEqual(w.withdrawn, 1, 'another window’s 77 isn’t this one');
  await legacy({ method: 'notifications/cancelled', params: { requestId: 77 } }, S);
  assert.strictEqual((await q).json, null, 'no answer to what was cancelled');
  assert.ok(w.withdrawn === 2 && texts() === 0);

  // ---- nobody there: no ----
  const Gate = require(path.join(w.tmp, 'plugins/ai-agents/lib/gate.js')).Gate;
  await w.set({ wait: 15 });
  const t0 = Date.now();
  r = await c.tool('messages_send', send);
  assert.ok(r.error && /didn’t answer in time, which means no/.test(r.text) && texts() === 0 && Math.abs(Date.now() - t0 - 15000) < 1500, `${Date.now() - t0} ${r.text}`);
  assert.ok(Gate);
  // A yes that comes after the agent was paused, stopped or switched off is too late.
  for (const then of [() => w.op('pause', { id, on: true }), () => w.op('stop'), () => w.level(id, 'sms.send', 'off')]) {
    w.person = async () => { await then(); return 'once'; };
    r = await c.tool('messages_send', send);
    assert.ok(r.error && texts() === 0, r.text);
    await w.op('pause', { id, on: false });
  }
  await w.level(id, 'sms.send', 'ask');
  // Too much to show whole isn't shown cut.
  await w.level(id, 'clip.write', 'ask');
  let n = w.asked.length;
  r = await c.tool('clipboard_write', { text: '\u200b'.repeat(1500) });
  assert.ok(r.error && /too much to show/.test(r.text) && w.asked.length === n);

  // ---- questions wait their turn, and not too many ----
  w.person = () => new Promise((res) => setTimeout(() => res('once'), 200));
  n = w.asked.length;
  const many = await Promise.all(Array.from({ length: 5 }, (_, i) => c.tool('contacts_find', { ...Pixel, query: `Ann${i}` })));
  assert.deepStrictEqual([many.filter((x) => !x.error).length, w.asked.length - n], [3, 3]);
  assert.match(many.find((x) => x.error).text, /still waiting for the person/);

  // ---- on, and nobody asks anything: what it costs ----
  await tick(6500);
  const idle = w.host.live.get('ai-agents').timers.size;
  assert.ok(idle === 3 && w.services.heard.size === 0 && !w.windows.some((x) => x.open), `idle: ${idle} timers`); // one keeps the two open streams alive, every 2 minutes; the other two each end the showing of a new key, once

  // ---- the sign, and Stop ----
  assert.ok(w.windows.length >= 1 && w.windows[0].x.focus === false && w.windows.filter((x) => x.open).length <= 1);
  w.person = () => 'never';
  q = c.tool('messages_send', send);
  await tick(150);
  assert.deepStrictEqual(w.host.stateOf('ai-agents').working, { who: 'Claude Code', what: 'Send a text message' });
  assert.ok(w.windows[w.windows.length - 1].open);
  await w.op('stop');
  r = await q;
  assert.ok(r.error && /paused this agent|pressed Stop/.test(r.text), r.text);
  assert.ok(!w.windows.some((x) => x.open) && w.agents().find((a) => a.id === id).paused);
  await w.op('pause', { id, on: false });

  // ---- a new key ends the old one; so do Remove and the end of its time ----
  await w.op('renew', { id });
  assert.ok([401, 429].includes((await c.rpc('tools/list')).status)); // 429: this test has tried many wrong keys this minute
  await Promise.race([get, tick(1000).then(() => { throw new Error('its stream is still open'); })]);
  const fin = await sub;
  assert.strictEqual(fin.events[fin.events.length - 1].result.resultType, 'complete', 'a stream that ends says so');
  await w.op('copy', { id, what: 'http' });
  c.token = /Bearer (\S+)/.exec(w.clip)[1];
  assert.strictEqual((await c.rpc('tools/list')).status, 200);
  await assert.rejects(w.op('copy', { id: w.agents()[0].id === id ? w.agents()[1].id : 'none', what: 'http' }));
  await w.op('until', { id, value: 3600e3 });
  assert.ok(!(await c.tool('devices')).error);
  const realNow = Date.now;
  Date.now = () => realNow() + 3700e3;
  assert.match((await c.tool('devices')).text, /access has ended/);
  Date.now = realNow;
  await w.op('until', { id, value: 0 });

  // ---- too many in a minute ----
  let limited = null;
  for (let i = 0; i < 125 && !limited; i++) { const x = await c.tool('devices'); if (x.error) limited = x; }
  assert.match(limited.text, /Too many requests/);
  assert.strictEqual((await c.rpc('tools/list')).status, 429);

  await w.op('remove', { id });
  assert.ok([401, 429].includes((await c.rpc('tools/list')).status)); // 429: this test has tried many wrong keys this minute

  // ---- off: nothing is left ----
  await w.op('remove', { id: w.agents()[0].id });
  await tick();
  assert.ok(!w.port() && !fs.existsSync(file), 'no agent: no server');
  await w.add('Again');
  assert.ok(w.port());
  await w.set({ on: false });
  assert.ok(!fs.existsSync(file));
  await assert.rejects(raw(port, { body: '{}' }), /ECONNREFUSED/);

  // Its port is taken: another one, or it says so when it was chosen.
  const taken = net.createServer().listen(port, '127.0.0.1');
  await tick(50);
  await w.set({ on: true });
  await tick(50);
  assert.ok(w.port() && w.port() !== port);
  await w.set({ port });
  await tick(50);
  assert.ok(!w.port() && /Another program uses port/.test(JSON.stringify(w.page())));
  taken.close();

  for (const a of w.agents()) await w.op('remove', { id: a.id });
  const saves = w.saves, live = w.host.live.get('ai-agents');
  await w.set({ on: false, port: 0 });
  await tick(5200); // the activity is written once
  assert.ok(live.timers.size === 0 && w.services.heard.size === 0, `off: no timers (${live.timers.size}), nothing listened to`);
  assert.strictEqual(w.saves, saves, 'and nothing is written');
  await w.end();
  console.log('server: ok');
})().catch((e) => { console.error(e); process.exit(1); });
