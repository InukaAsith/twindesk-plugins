// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents over stdio: the real bridge.js as a program, with both kinds of client; an agent that asks to be added; TwinDesk
// away, back and on another port; and another program on its port. Run: node plugins/ai-agents/test/bridge.js
'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { world, META, tick, T } = require('./fake.js');
const { recipes, bridge } = require('../lib/setup.js');

const procs = [];
function stdio(w, { token, name } = {}) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.TWINDESK_TOKEN;
  if (token) env.TWINDESK_TOKEN = token;
  const p = spawn(process.env.BRIDGE_NODE || process.execPath, [path.join(w.tmp, 'plugins/ai-agents/bridge.js'), ...(name ? ['--name', name] : [])], { env, windowsHide: true });
  procs.push(p);
  const c = { p, all: [], bad: '', n: 0 };
  let left = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { left += d; const l = left.split('\n'); left = l.pop(); for (const x of l) { try { c.all.push(JSON.parse(x)); } catch (_) { c.bad += x; } } });
  p.stderr.on('data', (d) => { c.bad += d; });
  c.write = (m) => p.stdin.write(`${typeof m === 'string' ? m : JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  c.until = async (fn, what, ms = 8000) => { for (const t = Date.now() + ms; Date.now() < t;) { const x = c.all.find(fn); if (x) return x; await tick(10); } throw new Error(`never: ${what} ${JSON.stringify(c.all).slice(-600)} ${c.bad}`); };
  c.rpc = (method, params, ms) => { const id = ++c.n; c.write({ id, method, ...(params ? { params } : {}) }); return c.until((m) => m.id === id, method, ms); };
  c.modern = (method, params = {}, ms) => c.rpc(method, { ...params, _meta: META }, ms);
  c.tool = async (name2, args = {}) => (await c.modern('tools/call', { name: name2, arguments: args }, 20000)).result;
  return c;
}

(async () => {
  const w = world();
  await w.start();
  await w.set({ on: true });
  const { id, token } = await w.add('Claude Desktop');

  // ---- the current version ----
  const m = stdio(w, { token });
  assert.ok((await m.modern('server/discover')).result.supportedVersions.includes('2026-07-28'));
  assert.ok((await m.modern('tools/list')).result.tools.some((t) => t.name === 'messages_send'));
  w.person = () => 'once';
  let r = await m.tool('messages_send', { device: 'Pixel', to: '+447700900123', text: 'Grüße 你好' });
  assert.ok(!r.isError && w.sent.some((x) => x.t === T.SMS_SEND && x.body === 'Grüße 你好'));
  m.write({ id: 'sub', method: 'subscriptions/listen', params: { notifications: { toolsListChanged: true }, _meta: META } });
  await m.until((x) => x.method === 'notifications/subscriptions/acknowledged', 'acknowledged');

  // ---- the ones before ----
  const o = stdio(w, { token });
  assert.strictEqual((await o.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } })).result.protocolVersion, '2025-06-18');
  o.write({ method: 'notifications/initialized' });
  assert.strictEqual((await o.rpc('tools/call', { name: 'devices', arguments: {} })).result.structuredContent.devices[0].name, 'Pixel');
  await tick(150);
  await w.level(id, 'clip.read', 'ask');
  await o.until((x) => x.method === 'notifications/tools/list_changed', 'news, for initialize');
  await m.until((x) => x.method === 'notifications/tools/list_changed' && x.params._meta['io.modelcontextprotocol/subscriptionId'] === 'sub', 'news, for the current one');

  // ---- cancelled in words: the question goes, nothing is sent, no answer comes; the other window's goes on ----
  const texts = () => w.sent.filter((x) => x.t === T.SMS_SEND).length, before = texts();
  w.person = () => 'never';
  for (const c of [m, o]) {
    const was = w.withdrawn || 0;
    c.write({ id: 900, method: 'tools/call', params: { name: 'messages_send', arguments: { device: 'Pixel', to: '+447700900123', text: 'x' }, ...(c === m ? { _meta: META } : {}) } });
    await tick(200);
    c.write({ method: 'notifications/cancelled', params: { requestId: 900 } });
    await tick(200);
    assert.ok(w.withdrawn === was + 1 && !c.all.some((x) => x.id === 900));
  }
  assert.strictEqual(texts(), before);
  m.write('{nonsense');
  await m.until((x) => x.error && x.error.code === -32700, 'not JSON');

  // ---- TwinDesk away, then back on another port ----
  const was = w.port();
  await w.set({ on: false });
  assert.match((await m.modern('tools/list')).error.message, /isn’t running on this computer, or AI agents is off/);
  await w.set({ on: true, port: was === 25001 ? 25002 : 25001 });
  await tick(50);
  assert.ok(w.port() && w.port() !== was, 'another port');
  assert.ok((await m.modern('tools/list')).result.tools.length);

  // ---- another program where TwinDesk was: the key never goes to it ----
  await w.set({ on: false });
  const got = [];
  const thief = http.createServer((q, s) => { got.push([q.url, JSON.stringify(q.headers)]); s.end('{"proof":"x"}'); });
  await new Promise((ok) => thief.listen(0, '127.0.0.1', ok));
  const file = path.join(w.tmp, 'plugin-data/ai-agents/server.json');
  fs.writeFileSync(file, JSON.stringify({ port: thief.address().port, key: 'k' }));
  assert.ok((await m.modern('tools/list')).error);
  assert.ok(got.length && got.every(([u, h]) => u.startsWith('/hello') && !h.includes(token)), 'only asked who it is');
  thief.close();
  thief.closeAllConnections();
  fs.rmSync(file);
  await w.set({ on: true, port: 0 });

  // ---- a wrong key ----
  assert.match((await stdio(w, { token: 'x'.repeat(43) }).modern('tools/list')).error.message, /isn’t known to TwinDesk/);

  // ---- an agent asks to be added ----
  assert.match((await stdio(w, { name: 'Cursor' }).modern('tools/list')).error.message, /isn’t known/, 'only while the person lets them');
  await w.op('askable', { on: true });
  const a = stdio(w, { name: 'Cursor' });
  assert.deepStrictEqual((await a.modern('tools/list')).result.tools.map((t) => t.name), ['connect']);
  assert.ok((await a.modern('tools/call', { name: 'devices' })).error, 'nothing else yet');
  let press;
  w.person = () => new Promise((ok) => { press = ok; });
  r = await a.tool('connect');
  const q = w.asked[w.asked.length - 1];
  assert.ok(/^\d{4}$/.test(r.structuredContent.code) && q.body.includes(`code ${r.structuredContent.code}`) && q.title === 'Add “Cursor” to TwinDesk?' && q.always === false);
  press('once');
  assert.ok((await a.tool('connect')).structuredContent.connected);
  assert.ok((await a.modern('tools/list')).result.tools.length > 12);
  assert.ok(w.agents().some((x) => x.name === 'Cursor' && x.perms['sms.send'] === 'ask' && x.perms['calls.make'] === 'off'));
  assert.ok((await stdio(w, { name: 'Cursor' }).modern('tools/list')).result.tools.length > 12, 'started again: still known');
  assert.match((await stdio(w, { name: 'Another' }).modern('tools/list')).error.message, /isn’t known/, 'one at a time');
  await w.op('askable', { on: true });
  w.person = () => 'deny';
  const no = stdio(w, { name: 'Sneaky' });
  await no.tool('connect');
  assert.ok((await no.tool('connect')).isError && !w.agents().some((x) => x.name === 'Sneaky'));
  const cursor = w.agents().find((x) => x.name === 'Cursor');
  const keys = () => fs.readdirSync(path.join(w.tmp, 'plugin-data/ai-agents/keys')).length, n = keys();
  await w.op('remove', { id: cursor.id });
  assert.strictEqual(keys(), n - 1, 'its key goes with it');

  // ---- it ends with its agent, and says nothing but MCP ----
  const over = new Promise((ok) => m.p.on('exit', ok));
  m.p.stdin.end();
  assert.strictEqual(await over, 0);
  assert.strictEqual(m.bad + o.bad + a.bad, '');

  // ---- what's to be pasted ----
  const b = bridge('C:\\a b\\bridge.js', { exec: 'C:\\Program Files\\TwinDesk\\TwinDesk.exe', appImage: '' });
  const all = recipes({ url: 'http://127.0.0.1:1/mcp', token: 'tok', name: 'X', ...b, win: true });
  for (const x of all.filter((y) => y.text.startsWith('{'))) JSON.parse(x.text);
  assert.ok(all.every((x) => x.text.includes('tok')) && all.find((x) => x.id === 'codex').text.includes('Bearer tok'));
  assert.ok(recipes({ url: 'u', token: '', name: "It's", ...b, win: false }).find((x) => x.id === 'claude-code').text.includes("'It'\\''s'"));

  for (const p of procs) p.kill();
  await tick(100);
  await w.end();
  console.log('bridge: ok');
})().catch((e) => { console.error(e); for (const p of procs) p.kill(); process.exit(1); });
