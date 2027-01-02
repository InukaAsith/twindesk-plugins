// TwinDesk plugins. GPL-3.0, see LICENSE.
// Files from anybody (import, export, the plugin's own file), the ready-made ones, and the plugin in TwinDesk's real
// plugin host and services with a made-up phone: what it watches there, and what the page can ask.
// The second half needs TwinDesk's source: TWINDESK_APP=<its folder>, or a worktree beside this one called app-automations.
//   node plugins/automations/test/plugin.js
'use strict';

const assert = require('assert');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../lib/model.js');
const D = require('../lib/defs.js');
const { Store } = require('../lib/store.js');

const HERE = path.join(__dirname, '..');
const APP = process.env.TWINDESK_APP || path.join(HERE, '../../../app-automations');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-automations-'));
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const names = { device: () => '', action: (id) => id, automation: () => '' };
const file = (...automations) => JSON.stringify({ format: 'twindesk-automations', version: 1, automations });
const one = (x) => ({ name: 'A', when: [{ type: 'sms' }], do: [{ type: 'copy', text: 'x' }], ...x });

// ---- a file from anybody ----
for (const [text, why] of [
  ['', /Not an automations/], ['null', /Not an/], ['[]', /Not an/], ['{"format":"x"}', /Not an/], ['{'.repeat(1e5), /Not an/], [`"${'a'.repeat(2e6)}"`, /too large/],
  [JSON.stringify({ format: 'twindesk-automations', version: 2, automations: [one()] }), /newer version/], [file(), /1 to 100/], [file(...Array(101).fill(one())), /1 to 100/], [file(null), /Not an automation/],
  [file(one({ when: [{ type: 'device.hacked' }] })), /A: A trigger this version doesn’t know: device.hacked/], [file(one({ when: [{ type: '__proto__' }] })), /doesn’t know/], [file(one({ when: { length: 1 } })), /not a list/],
  [file(one({ if: [{ type: 'constructor' }] })), /A condition/], [file(one({ do: [{ type: 'eval', code: 'x' }] })), /A step/], [file(one({ do: [{ type: 'action', id: 'macro', args: { steps: [] } }] })), /macro/],
  [file(one({ do: Array(101).fill({ type: 'stop' }) })), /more than 100/], [file(one({ do: Array(3).fill({ type: 'repeat', steps: Array(40).fill({ type: 'stop' }) }) })), /More than 100/],
  [file(one({ do: [{ type: 'link', url: 'javascript:alert(1)' }] })), /Only http/], [file(one({ do: [{ type: 'link', url: 'file:///etc/passwd' }] })), /Only http/], [file(one({ do: [{ type: 'web', url: 'https://a:b@x.example/' }] })), /No name or password/],
  [file(one({ do: [{ type: 'web', url: 'https://{text}/x' }] })), /only after the \?/], [file({ ...one(), id: 'same' }, { ...one(), id: 'same' }), /same id/],
]) assert.throws(() => M.fromFile(text), why, text.slice(0, 100));
{
  let deep = [{ type: 'stop' }];
  for (let i = 0; i < 6; i++) deep = [{ type: 'repeat', steps: deep }];
  assert.throws(() => M.fromFile(file(one({ do: deep }))), /too deep/);

  const [a, b] = M.fromFile(file(
    { ...one(), id: 'abcd', on: true, from: 'me', allowed: true, name: 'Nice\n\u202eevil\u0000', extra: 1, busy: 'x', limit: 1e9, perMinute: -5, cooldown: 'NaN',
      when: [{ type: 'sms', device: 'phone-id', from: { a: 1 }, text: 'x'.repeat(9999) }],
      do: [{ type: 'run', automation: 'efgh' }, { type: 'run', automation: 'one-of-yours' }, { type: 'action', id: 'script', args: JSON.parse('{"path":"C:\\\\x.bat","__proto__":{"y":1},"steps":[1],"k":"sys","deep":{"a":1}}') }, { type: 'copy', text: 'one\nDo\nnothing bad' }] },
    { ...one(), id: 'efgh' }));
  assert.ok(!a.on && a.from === 'import' && !a.allowed && a.id !== 'abcd' && !('extra' in a), 'off, asks, and with an id of its own');
  assert.strictEqual(a.name, 'Nice evil');
  assert.deepStrictEqual([a.busy, a.limit, a.perMinute, a.cooldown, a.when[0].from, a.when[0].text.length], ['skip', 1440, 1, 0, '', 500]);
  assert.deepStrictEqual([a.do[0].automation, a.do[1].automation], [b.id, ''], 'they can only run each other');
  assert.deepStrictEqual(a.do[2].args, { path: 'C:\\x.bat' });
  assert.strictEqual({}.y, undefined);
  assert.strictEqual(a.when[0].device, M.CHOOSE);
  const shown = M.describe(a, names).map((l) => l.text);
  assert.ok(shown.some((t) => t.includes('to be chosen')) && shown.some((t) => t.includes('C:\\x.bat')) && shown.every((t) => !t.includes('\n')), 'all of it, each on its own line');
  assert.ok(shown.some((t) => t.includes('one ⏎ Do ⏎ nothing bad')));
  assert.deepStrictEqual(M.risks(a, names).map((r) => r.why), ['Runs a script']);
  assert.ok(M.problems(a, [a.id, b.id]).some((x) => /choose the device/.test(x)) && M.problems(a, [a.id, b.id]).some((x) => /Automation is missing/.test(x)));
}
{ // what is pointed out
  const why = (s) => M.riskOf(M.clean(one({ do: [s] })).do[0]);
  for (const id of ['script', 'open', 'app', 'keys', 'text', 'clip.paste', 'phone.sendclip', 'obs.stream', 'mic.toggle', 'mic.unmute', 'win.close', 'something.new']) assert.ok(why({ type: 'action', id }), id);
  for (const id of ['volume.mute', 'media.next', 'sys.lock', 'phone.dnd', 'phone.notify', 'bright.set']) assert.ok(!why({ type: 'action', id }), id);
  for (const type of ['link', 'web', 'sms', 'reply', 'call', 'files', 'setting', 'toggle']) assert.ok(why({ type }), type);
  assert.ok(M.risks(M.clean(one({ do: [{ type: 'if', if: [], then: [{ type: 'repeat', steps: [{ type: 'action', id: 'script' }] }] }] })), names).length === 1, 'inside others too');
}
{ // out and in again
  const a = M.clean(one({ on: true, allowed: true, when: [{ type: 'time', at: '07:30', days: [1, 5] }, { type: 'sms', device: 'secret-id' }], if: [{ type: 'value', name: 'x', is: 'is', to: 'y' }], do: [{ type: 'if', if: [{ type: 'days', days: [1] }], then: [{ type: 'action', id: 'phone.ring', args: { device: 'secret-id' } }], else: [{ type: 'stop' }] }] }));
  const text = M.toFile([a]), [b] = M.fromFile(text);
  assert.ok(/\n {4}/.test(text) && !text.includes('secret-id') && !/allowed|"on": true,\s+"when"/.test(text), 'readable, without your devices');
  assert.deepStrictEqual({ ...b, id: 0 }, { ...a, id: 0, on: false, from: 'import', allowed: false, when: [a.when[0], { ...a.when[1], device: '?' }], do: [{ ...a.do[0], then: [{ ...a.do[0].then[0], args: { device: '?' } }] }] });
}
for (const x of require('../lib/examples.js')) { const a = M.clean(x); assert.ok(!a.on && a.do.length, x.name); }

// ---- its own file ----
{
  const mk = () => new Store({ dir: tmp, after: (_ms, _fn) => () => {}, log: () => {} });
  let s = mk();
  s.list.push(M.clean(one({ id: 'abcd', on: true })));
  s.vars.a = 'b';
  s.save(); s.flush();
  const raw = JSON.parse(fs.readFileSync(path.join(tmp, 'automations.json'), 'utf8'));
  raw.automations.push({ id: 'newer', when: [{ type: 'from.the.future' }] });
  raw.history = [null, { id: 'abcd', at: 5, result: 'done' }];
  fs.writeFileSync(path.join(tmp, 'automations.json'), JSON.stringify(raw));
  s = mk();
  assert.ok(s.list.length === 1 && s.list[0].on && s.vars.a === 'b' && s.history.length === 1 && /newer version/.test(s.note));
  s.save(); s.flush();
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'automations.json'), 'utf8')).automations[1].id, 'newer', 'not lost');
  fs.writeFileSync(path.join(tmp, 'automations.json'), '{broken');
  s = mk();
  assert.ok(!s.list.length && s.note && fs.readFileSync(path.join(tmp, 'automations.json.bad'), 'utf8') === '{broken');
}

// ---- in TwinDesk's own host ----
async function inApp() {
  if (!fs.existsSync(path.join(APP, 'shared/plugin-host.js'))) return console.log('automations plugin: ok (TwinDesk’s source isn’t here: not tried in its host)');
  const { PluginHost } = require(path.join(APP, 'shared/plugin-host.js'));
  const { PluginServices } = require(path.join(APP, 'shared/plugin-services.js'));
  const T = require(path.join(APP, 'shared/protocol.js')).T;
  const PM = require(path.join(APP, 'shared/plugin-model.js'));
  const strip = (s) => s.replace(/\r/g, '');
  assert.strictEqual(strip(fs.readFileSync(path.join(HERE, '../../tools/plugin-model.js'), 'utf8')), strip(fs.readFileSync(path.join(APP, 'shared/plugin-model.js'), 'utf8')), 'tools/plugin-model.js is TwinDesk’s');
  const man = PM.manifest(JSON.parse(fs.readFileSync(path.join(HERE, 'twindesk-plugin.json'), 'utf8')));
  assert.ok(man.ok && man.m.description.length < 300 && man.m.contributes.pages.length === 1, man.why);

  const plugins = path.join(tmp, 'plugins');
  fs.cpSync(HERE, path.join(plugins, 'automations'), { recursive: true });
  const link = Object.assign(new EventEmitter(), { current: { deviceId: 'phone1', name: 'Pixel', os: 'android' }, sent: [] });
  link.send = (m) => { link.sent.push(m); return true; };
  const helper = Object.assign(new EventEmitter(), { asked: [], request: async (cmd, a) => { helper.asked.push([cmd, a]); return cmd === 'wfdSsid' ? { ssid: 'Home' } : {}; }, send() {} });
  const settings = { hub: { calls: true, messages: false }, notifs: { receive: true }, audio: {}, clipboard: {}, kvm: {} };
  const clip = [], did = [], asked = [], shown = [];
  let locked = 'active', answer = 'deny';
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleTime: () => 0, getSystemIdleState: () => locked });
  const services = new PluginServices({
    system: 'win', net: () => host.net, log() {}, windows: () => ({ confirm: async (_id, _n, o) => { asked.push(o); return answer; } }),
    electron: { powerMonitor, globalShortcut: { isRegistered: () => false, register: () => true, unregister() {} }, clipboard: { readText: async () => '', writeText: (t) => clip.push(t) } },
    deckSys: { caps: () => ({}), audio: async () => ({ volume: 0.5 }), volume: async (v) => did.push(v), script: async (p) => did.push(p), wins: async () => ({ windows: [], front: 0 }), apps: async () => [] },
    deps: () => ({ settings, helper, actions: { hub() {} }, notifs: { history: [] }, phone: { info: { battery: 50 } }, hub: () => null }),
  });
  const kept = {};
  const host = new PluginHost({ system: 'win', version: '3.4.0', dir: plugins, dataDir: path.join(tmp, 'data'), log() {}, services: { v2: (c, h) => services.v2(c, h), stopped() {}, notify: (...a) => shown.push(a), clipboard: { read: async () => '', write() {} }, pick: async () => [] },
    store: { settings: (id) => kept[id], saveSettings() {}, secret: () => '', saveSecret() {} } });
  host.attach({ link });
  const intervals = [], real = [global.setInterval, global.setTimeout];
  global.setInterval = (...a) => { intervals.push(a[1]); return real[0](...a); };
  global.setTimeout = (...a) => { intervals.push(a[1]); return real[1](...a); };
  assert.deepStrictEqual(host.run('automations'), { ok: true });
  assert.deepStrictEqual([services.heard.size, helper.asked.length, link.sent.length, intervals], [0, 0, 0, []], 'installed, nothing set up: nothing watched, asked, sent or timed');
  [global.setInterval, global.setTimeout] = real;

  const call = async (op, args) => { const r = await host.callFrom('automations', op, args); if (!r.ok) throw new Error(r.error); return r.value; };
  const state = () => host.stateOf('automations');
  const defs = await call('defs');
  assert.ok(defs.actions.length > 30 && defs.actions.some((a) => a.id === 'phone.torch') && !defs.actions.some((a) => a.id === 'macro') && defs.settings.length && defs.triggers.length === D.TRIGGERS.length);
  assert.strictEqual(new Set(defs.actions.map((a) => a.id)).size, defs.actions.length);
  // Every action the checks call harmless is one of TwinDesk's, by the names it has there.
  for (const x of defs.examples) await call('example', { n: x.n });
  assert.ok(state().list.length === defs.examples.length && state().list.every((a) => !a.on) && services.heard.size === 0);
  const used = state().list.flatMap((a) => [...M.walk(a.do)]).filter((s) => s.type === 'action').map((s) => s.id);
  assert.ok(used.every((id) => defs.actions.some((a) => a.id === id)), 'the ready-made ones use what there is');
  await assert.rejects(call('on', { id: state().list.find((a) => a.name === 'Pass files on').id, on: true }), /choose the device/);
  for (const a of state().list) await call('remove', { id: a.id });

  // One that locks, in and out of use, by the app's own events.
  const id = await call('save', { automation: { name: 'Mute', on: true, allowed: true, from: 'import', when: [{ type: 'computer.locked' }, { type: 'wifi', is: 'leaves', network: 'home' }], if: [{ type: 'locked', is: 'yes' }], do: [{ type: 'action', id: 'volume.set', args: { level: 20 } }, { type: 'copy', text: '{time}' }] } });
  assert.strictEqual(state().list[0].from, 'me', 'the page can’t say where one came from');
  assert.deepStrictEqual([...services.heard.keys()].sort(), ['lock', 'wifi']);
  powerMonitor.emit('lock-screen');
  await tick();
  assert.match(state().history[0].why, /not locked/);
  locked = 'locked';
  await tick(2100);
  powerMonitor.emit('unlock-screen'); powerMonitor.emit('lock-screen');
  await tick();
  assert.deepStrictEqual(did.pop(), { level: 0.2 });
  assert.match(clip.pop(), /^\d\d:\d\d$/);
  assert.strictEqual(state().list[0].last.result, 'done');
  await call('on', { id, on: false });
  assert.strictEqual(services.heard.size, 0);

  // A switch of TwinDesk that is off is said.
  await call('save', { automation: { name: 'S', on: true, when: [{ type: 'sms' }], do: [{ type: 'copy', text: 'x' }] } });
  assert.deepStrictEqual(state().list[1].warn, ['Messages is off in TwinDesk']);
  await call('pause', { on: true });
  assert.strictEqual(services.heard.size, 0);
  await call('pause', { on: false });
  assert.strictEqual(services.heard.size, 1);
  settings.hub.messages = true;
  link.emit(T.SMS_NEW, { t: T.SMS_NEW, thread: 1, msg: { from: '1', body: 'hi' } });
  await tick();
  assert.strictEqual(clip.pop(), 'x');

  // Somebody's file: looked at, added, off; and its script asks first.
  const text = file(one({ name: 'Theirs', on: true, allowed: true, when: [], do: [{ type: 'action', id: 'script', args: { path: '/x.sh' } }] }));
  const [seen] = await call('import', { text });
  assert.ok(state().list.length === 2 && seen.risks.length === 1 && seen.lines.some((l) => l.text.includes('/x.sh')), 'only looked at');
  await call('import', { text, add: true });
  const theirs = state().list[2];
  assert.ok(!theirs.on && !theirs.allowed);
  const r = await call('run', { id: theirs.id });
  assert.ok(r.result === 'nothing' && asked.length === 1 && !did.length, 'not allowed: not run');
  await call('save', { automation: { ...theirs, allowed: true, from: 'me' } });
  assert.ok(state().list[2].from === 'import' && !state().list[2].allowed);
  answer = 'once';
  assert.strictEqual((await call('run', { id: theirs.id })).result, 'done');
  assert.deepStrictEqual(did, ['/x.sh']);
  assert.ok(!state().list[2].allowed);

  const test = await call('test', { automation: one({ do: [{ type: 'copy', text: '{sender}: {text}' }] }) });
  assert.ok(test.result === 'done' && /^Ann Example: /.test(clip.pop()));
  const out = await call('export', {});
  assert.strictEqual(M.fromFile(out).length, 3);

  // Stopped in the middle of a run: it ends, and writes nothing afterwards.
  const long = call('run', { id: await call('save', { automation: one({ do: [{ type: 'wait', seconds: 600 }] }) }) });
  await tick();
  host.stop('automations');
  assert.strictEqual((await long).result, 'stopped');
  const saved = path.join(tmp, 'data/automations/automations.json'), as = fs.readFileSync(saved, 'utf8');
  await tick(1200);
  assert.strictEqual(fs.readFileSync(saved, 'utf8'), as);
  assert.ok(services.heard.size === 0 && !fs.existsSync(path.join(tmp, 'data/automations/automations.json.new')));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'data/automations/automations.json'), 'utf8')).automations.length, 4, 'saved as it stops');
  assert.ok(!Object.keys(require.cache).some((f) => f.startsWith(plugins)), 'none of its code stays');
  const css = fs.readFileSync(path.join(__dirname, '../ui/style.css'), 'utf8');
  assert.ok(/@supports \(hanging-punctuation: first\) \{\s*select \{[^}]*appearance: none/.test(css), 'TwinDesk 3 (Chromium) keeps its own drop-downs');
  console.log('automations plugin: ok');
}
inApp().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { fs.rmSync(tmp, { recursive: true, force: true }); setTimeout(() => process.exit(), 50); });
