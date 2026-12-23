// TwinDesk plugins. GPL-3.0, see LICENSE.
// The engine with a made-up clock, made-up events and made-up devices: every trigger, condition and step, what keeps an
// automation from running wild, and that nothing is watched while everything is off. Run: node plugins/automations/test/engine.js
'use strict';

process.env.TZ = 'America/New_York'; // its clocks change on 2026-03-08 and 2026-11-01
const assert = require('assert');
const D = require('../lib/defs.js');
const M = require('../lib/model.js');
const { Engine, loops, STREAK } = require('../lib/engine.js');
const { CHECKS } = require('../lib/conditions.js');
const { DO, SMS_HOUR } = require('../lib/steps.js');
const { next } = require('../lib/schedule.js');

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };

// A computer and its phone. go(ms) lets time pass; sleep(ms) moves the clock while timers stand still.
function world(list = []) {
  const w = {
    t: new Date(2026, 5, 3, 12, 0).getTime(), timers: [], armed: 0, listeners: new Map(), did: [], states: {}, list: list.map(M.clean), history: [], vars: Object.create(null), answer: 'once', pick: 0,
    phones: [{ id: 'p1', name: 'Pixel', os: 'android', battery: 50, charging: false }], keys: new Map(), web: null,
  };
  const phone = (name) => async (...a) => { w.did.push([name, ...a]); return true; };
  w.env = {
    now: () => w.t,
    after: (ms, fn) => { const x = { at: w.up + ms, fn }; w.timers.push(x); w.armed++; return () => { w.timers = w.timers.filter((y) => y !== x); }; },
    on: (name, fn, o) => { const k = o ? `${name}:${o.seconds}` : name; assert.ok(!w.listeners.has(k), `${k} twice`); w.listeners.set(k, fn); return () => w.listeners.delete(k); },
    state: async (name) => { w.did.push(['read', name]); return w.states[name] ?? null; },
    devices: () => w.phones, phones: () => w.phones, name: (id) => (w.phones.find((p) => p.id === id) || {}).name || '',
    names: () => ({ device: () => 'Pixel', action: (id) => id, automation: (id) => (w.list.find((a) => a.id === id) || {}).name }),
    action: async (id, args) => { w.did.push([id, args]); if (w.hang) return new Promise(() => {}); return w.broken === id ? { ok: false, why: 'It broke' } : { ok: true }; },
    confirm: async (o) => { w.did.push(['confirm', o]); return w.answer; }, notify: (...a) => w.did.push(['notify', ...a]), copy: async (x) => w.did.push(['copy', x]), send: phone('send'),
    choose: async (o) => { w.did.push(['choose', o]); return w.pick; },
    phone: { messages: { send: phone('sms') }, notifications: { reply: phone('reply') }, calls: { dial: phone('dial'), answer: phone('answer'), hangup: phone('hangup') }, media: { act: phone('media') }, toggles: { set: phone('toggle') } },
    control: { kvm: { home: phone('home') }, set: async (...a) => { w.did.push(['setting', ...a]); return a[0] === 'no' ? { ok: false, why: 'Only you' } : { ok: true }; } },
    fetch: async (url, o) => { w.did.push(['fetch', url, o]); return w.web || new Response('pong {title}'); },
    shortcut: (id, keys, fn) => { if (keys) w.keys.set(id, fn); else w.keys.delete(id); return { ok: keys !== 'taken', why: 'Another app uses it' }; },
    vars: w.vars, history: w.history, save() {}, changed() {}, list: () => w.list, paused: false,
    off: (a, why) => { w.list.find((x) => x.id === a.id).on = false; w.did.push(['off', why]); w.engine.sync(); }, allow: (a) => { a.allowed = true; },
  };
  w.up = 0;
  w.engine = new Engine(w.env);
  w.emit = async (name, x = {}) => { const fn = w.listeners.get(name); if (fn) fn(x); await settle(); };
  w.go = async (ms) => {
    const end = w.up + ms;
    for (;;) {
      const x = w.timers.filter((y) => y.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!x) break;
      const by = Math.max(0, x.at - w.up);
      w.up += by; w.t += by;
      w.timers = w.timers.filter((y) => y !== x);
      x.fn();
      await settle();
    }
    w.t += end - w.up; w.up = end;
    await settle();
  };
  w.sleep = (ms) => { w.t += ms; };
  w.took = () => w.did.splice(0).filter((x) => x[0] !== 'read');
  w.start = async () => { w.engine.sync(); await settle(); w.t += 6000; w.up += 6000; w.did.length = 0; return w; };
  return w;
}
const say = { type: 'notify', title: 'T', text: '{app}|{title}|{text}|{sender}|{number}|{file}|{battery}|{device}|{network}' };
const auto = (x) => ({ id: 'auto1', name: 'A', on: true, when: [], do: [{ type: 'notify', title: 'T', text: 'x' }], ...x });
const ran = (w) => w.took().filter((x) => x[0] === 'notify').length;
const lastWhy = (w) => `${w.history[0].result}: ${w.history[0].why}`;

(async () => {
  // ---- everything off: nothing watched, no timer, no shortcut; and only what is used when on ----
  {
    const all = D.TRIGGERS.map((t, i) => auto({ id: `auto${i}`, on: false, when: [{ type: t.type, app: 'x', keys: 'Ctrl+KeyK' }] }));
    const w = await world(all).start();
    assert.deepStrictEqual([w.listeners.size, w.timers.length, w.keys.size, w.armed], [0, 0, 0, 0]);
    for (const a of w.list) a.on = true;
    w.engine.sync();
    assert.ok(w.listeners.size === 21 && w.timers.length === 1 && w.keys.size === 1, `${w.listeners.size} events, one timer`);
    for (const a of w.list) a.on = a.when[0].type === 'sms';
    w.engine.sync();
    assert.deepStrictEqual([[...w.listeners.keys()], w.timers.length, w.keys.size], [['sms'], 0, 0]);
    w.env.paused = true;
    w.engine.sync();
    assert.strictEqual(w.listeners.size, 0, 'paused: nothing either');
    w.env.paused = false;
    for (const a of w.list) a.on = true;
    w.engine.sync();
    w.engine.dispose();
    assert.deepStrictEqual([w.listeners.size, w.timers.length, w.keys.size], [0, 0, 0]);
  }

  // ---- every trigger: [trigger, event, what starts it, what doesn't, the values] ----
  const p = { device: 'p1' };
  const CASES = [
    [{ type: 'device.connected' }, { ...p, name: 'Pixel' }, null, '|||||||Pixel|'],
    [{ type: 'device.disconnected', device: 'p1' }, { ...p, name: 'Gone' }, { device: 'p2' }, '|||||||Gone|'],
    [{ type: 'device.near' }, p, null], [{ type: 'device.away', device: 'p1' }, p, { device: 'p2' }],
    [{ type: 'call.ringing', from: 'ann, 0555 010 099' }, { ...p, name: 'Ann B', number: '1' }, { ...p, name: 'Bob', number: '2' }, '|||Ann B|1|||Pixel|'],
    [{ type: 'call.ringing', from: '0555 010099' }, { ...p, name: '', number: '+1555010099' }, { ...p, name: '', number: '+1555010098' }],
    [{ type: 'call.started' }, { ...p, number: '1' }, null], [{ type: 'call.ended', missed: 'missed' }, { ...p, missed: true }, { ...p, missed: false }], [{ type: 'call.ended', missed: 'answered' }, { ...p, missed: false }, { ...p, missed: true }],
    [{ type: 'sms', from: 'Bank', text: 'CODE' }, { ...p, name: 'My bank', from: '777', text: 'code 1234' }, { ...p, name: 'Ann', from: '1', text: 'code' }, '||code 1234|My bank|777|||Pixel|'],
    [{ type: 'notification', app: 'chat, mail', text: 'hello' }, { ...p, app: 'com.x', appName: 'Mail', title: 'Hello you', text: 'b' }, { ...p, app: 'com.y', appName: 'Other', title: 'hello', text: '' }, 'Mail|Hello you|b|||||Pixel|'],
    [{ type: 'file.received', types: 'pdf, .jpg', name: 'inv' }, { ...p, paths: ['C:\\in\\Invoice.PDF'], count: 1 }, { ...p, paths: ['/in/invoice.exe'], count: 1 }, '|||||Invoice.PDF||Pixel|'],
    [{ type: 'clipboard', text: 'http' }, { device: '', text: 'HTTP://x' }, { device: '', text: 'nothing' }],
    [{ type: 'computer.locked' }, {}, null], [{ type: 'computer.unlocked' }, {}, null],
    [{ type: 'computer.idle', minutes: 5 }, { idle: true }, { idle: false }], [{ type: 'computer.idle', minutes: 5, is: 'back' }, { idle: false }, { idle: true }],
  ];
  for (const [t, yes, no, values] of CASES) {
    const w = await world([auto({ when: [t], do: [say] })]).start();
    const name = t.type === 'computer.idle' ? 'computer.idle:300' : t.type;
    assert.ok(w.listeners.has(name), name);
    if (no) { await w.emit(name, no); assert.strictEqual(ran(w), 0, `${JSON.stringify(t)} must not run`); }
    await w.emit(name, yes);
    const got = w.took();
    assert.strictEqual(got.length, 1, `${JSON.stringify(t)} runs`);
    if (values) assert.strictEqual(got[0][2].replace(/\{\w+\}/g, ''), values, t.type);
  }

  // Those that turn on a change: [trigger, event, [[payload, does it run]]]
  const front = (app) => ({ device: '', app, title: 'w' }), bat = (level, charging = false) => ({ ...p, level, charging }), wifi = (ssid) => ({ device: '', ssid });
  const plays = (playing, device = '') => ({ device, app: 'Music', title: 'S', playing });
  for (const [t, name, seq] of [
    [{ type: 'battery', is: 'below', level: 20 }, 'battery', [[bat(21), 0], [bat(19), 1], [bat(18), 0], [bat(25), 0], [bat(19), 1]]],
    [{ type: 'battery', is: 'above', level: 80 }, 'battery', [[bat(80), 0], [bat(81), 1], [bat(82), 0]]],
    [{ type: 'battery', is: 'charging' }, 'battery', [[bat(50), 0], [bat(50, true), 1], [bat(51, true), 0]]],
    [{ type: 'battery', is: 'unplugged' }, 'battery', [[bat(50, true), 0], [bat(50), 1]]],
    [{ type: 'computer.battery', is: 'below', level: 30 }, 'computer.battery', [[{ level: 31 }, 0], [{ level: 29 }, 1]]],
    [{ type: 'app.front', app: 'zoom' }, 'app.front', [[front('Editor'), 0], [front('Zoom'), 1], [front('zoom.exe'), 0], [front('Editor'), 0], [front('Zoom'), 1], [{ device: 'p1', app: 'com.zoom' }, 0]]],
    [{ type: 'app.front', app: 'chat', device: 'p1' }, 'app.front', [[front('Chat'), 0], [{ device: 'p1', app: 'com.chat' }, 1]]],
    [{ type: 'media', is: 'starts' }, 'media', [[plays(false), 0], [plays(true), 1], [plays(true), 0], [plays(true, 'p1'), 0]]],
    [{ type: 'media', is: 'stops' }, 'media', [[plays(true), 0], [plays(false), 1], [plays(false), 0]]],
    [{ type: 'wifi', is: 'joins', network: 'office' }, 'wifi', [[wifi('Cafe'), 0], [wifi('Office'), 1], [wifi(''), 0]]],
    [{ type: 'wifi', is: 'leaves', network: 'Home' }, 'wifi', [[wifi('Cafe'), 1], [wifi('Home'), 0], [wifi(''), 1]]],
    [{ type: 'kvm', is: 'away', device: 'p1' }, 'kvm', [[{ mode: 'driving', device: 'p2' }, 0], [{ mode: 'driving', device: 'p1' }, 1], [{ mode: 'home', device: '' }, 0]]],
    [{ type: 'kvm', is: 'home' }, 'kvm', [[{ mode: 'home', device: '' }, 0], [{ mode: 'driving', device: 'p1' }, 0], [{ mode: 'home', device: '' }, 1]]],
  ]) {
    const w = world([auto({ when: [t] })]);
    w.states.wifi = wifi('Home');
    await w.start();
    for (const [x, n] of seq) { await w.emit(name, x); assert.strictEqual(ran(w), n, `${JSON.stringify(t)} at ${JSON.stringify(x)}`); await w.go(10000); }
  }
  { // what is told as watching begins is how things are, not news
    const w = world([auto({ when: [{ type: 'app.front', app: 'zoom' }] })]);
    w.engine.sync();
    await w.emit('app.front', front('Zoom'));
    assert.strictEqual(w.history.length, 0);
  }
  { // several triggers in one, and the shortcut
    const w = await world([auto({ when: [{ type: 'computer.locked' }, { type: 'sms' }, { type: 'shortcut', keys: 'Ctrl+KeyK' }] })]).start();
    await w.emit('computer.locked'); await w.emit('sms', { ...p, text: 'x' }); w.keys.get('auto1/2')(); await settle();
    assert.strictEqual(ran(w), 3);
    w.list[0].when[2].keys = 'taken'; w.engine.sync();
    assert.strictEqual(w.engine.keys.get('auto1/2').why, 'Another app uses it');
  }

  // ---- the clock ----
  const at = (...a) => new Date(...a).getTime();
  const T = (o) => ({ type: 'time', at: '09:00', days: [], late: 'skip', ...o });
  assert.strictEqual(next(T({ days: [1] }), at(2026, 5, 3, 12)), at(2026, 5, 8, 9), 'Wednesday to Monday');
  assert.strictEqual(next(T({ at: '02:30' }), at(2026, 2, 8, 0)), at(2026, 2, 8, 3, 30), 'a time that doesn’t exist: an hour later');
  const once = next(T({ at: '01:30' }), at(2026, 10, 1, 0));
  assert.deepStrictEqual([new Date(once).toISOString(), next(T({ at: '01:30' }), once)], ['2026-11-01T05:30:00.000Z', at(2026, 10, 2, 1, 30)], 'a time there is twice: once');
  assert.strictEqual(next(T({}), at(2026, 2, 7, 9)) - at(2026, 2, 7, 9), 23 * 3600000);
  const HOUR = 3600000;
  {
    const w = await world([auto({ when: [T({ at: '15:00' })] })]).start(); // 12:00 now
    assert.strictEqual(w.timers.length, 1);
    w.armed = 0;
    await w.go(2.9 * HOUR);
    assert.ok(ran(w) === 0 && w.armed <= 3, `${w.armed} looks in three hours`);
    await w.go(0.2 * HOUR);
    assert.strictEqual(ran(w), 1);
    w.t -= 1 * HOUR; // the clock set back past it
    await w.go(3 * HOUR);
    assert.strictEqual(ran(w), 0, 'not twice on one day');
    await w.go(22 * HOUR);
    assert.strictEqual(ran(w), 1, 'and the next day again');
    // Asleep at that time: told as it wakes.
    w.sleep(at(2026, 5, 5, 17) - w.t);
    await w.emit('computer.awake');
    assert.ok(ran(w) === 0 && /slept at 15:00/.test(w.history[0].why));
    w.list[0].when[0].late = 'run'; w.list[0].when[0] = { ...w.list[0].when[0] }; w.engine.sync();
    w.sleep(24 * HOUR);
    await w.emit('computer.awake');
    assert.ok(ran(w) === 1 && /late/.test(w.history[0].by));
    // The clock set forward with no word from the system: within the hour.
    w.list[0].when[0] = { ...w.list[0].when[0], at: '20:00' }; w.engine.sync();
    w.t = at(2026, 5, 6, 19, 59);
    await w.go(HOUR + 1000);
    assert.strictEqual(ran(w), 1);
  }
  {
    const w = await world([auto({ when: [{ type: 'every', minutes: 30 }] })]).start();
    await w.go(2 * HOUR);
    assert.strictEqual(ran(w), 4);
    w.sleep(5 * HOUR); await w.emit('computer.awake');
    assert.strictEqual(ran(w), 1, 'once for all it slept through');
    w.t -= 10 * HOUR; await w.go(1.6 * HOUR);
    assert.ok(ran(w) >= 1, 'a clock set back doesn’t stop it');
  }

  // ---- every condition: [condition, how things are, does it hold] ----
  const S = (o) => (w) => Object.assign(w.states, o);
  const conds = [
    [{ type: 'time', from: '09:00', to: '17:00' }, null, true], [{ type: 'time', from: '22:00', to: '07:00' }, null, false], [{ type: 'time', from: '22:00', to: '13:00' }, null, true],
    [{ type: 'days', days: [3] }, null, true], [{ type: 'days', days: [1, 2] }, null, false],
    [{ type: 'from', device: 'p1' }, null, true], [{ type: 'from', device: 'p1', is: 'no' }, null, false], [{ type: 'from', device: 'p2' }, null, false],
    [{ type: 'connected', device: 'p1' }, null, true], [{ type: 'connected', device: 'p2', is: 'no' }, null, true], [{ type: 'connected' }, (w) => { w.phones = []; }, false],
    [{ type: 'battery', device: 'p1', is: 'below', level: 60 }, null, true], [{ type: 'battery', is: 'above', level: 60 }, S({ 'computer.battery': { level: 70 } }), true], [{ type: 'battery', is: 'charging' }, S({ 'computer.battery': { level: 70, charging: false } }), false], [{ type: 'battery', is: 'below', level: 60 }, null, false],
    [{ type: 'front', app: 'zoom' }, S({ 'app.front': front('Zoom') }), true], [{ type: 'front', app: 'zoom', is: 'no' }, S({ 'app.front': front('Zoom') }), false], [{ type: 'front', app: 'zoom', is: 'no' }, null, false],
    [{ type: 'network', network: 'home' }, S({ wifi: wifi('Home') }), true], [{ type: 'network', network: 'home', is: 'no' }, null, false],
    [{ type: 'locked', is: 'no' }, S({ 'computer.locked': { locked: false } }), true], [{ type: 'locked', is: 'yes' }, S({ 'computer.locked': { locked: false } }), false], [{ type: 'locked', is: 'no' }, null, false],
    [{ type: 'value', name: 'text', is: 'contains', to: 'LL' }, null, true], [{ type: 'value', name: 'v', is: 'is', to: '5.0' }, null, true], [{ type: 'value', name: 'v', is: 'less', to: '10' }, null, true], [{ type: 'value', name: 'v', is: 'more', to: '10' }, null, false],
    [{ type: 'value', name: 'v', is: 'not', to: '5' }, null, false], [{ type: 'value', name: 'none', is: 'empty' }, null, true], [{ type: 'value', name: 'v', is: 'some' }, null, true], [{ type: 'value', name: 'v', is: 'lacks', to: '5' }, null, false], [{ type: 'value', name: 'constructor', is: 'empty' }, null, true],
  ];
  assert.deepStrictEqual([...new Set(conds.map((c) => c[0].type))].sort(), Object.keys(CHECKS).sort());
  for (const [c, set, ok] of conds) {
    const w = world([auto({ when: [{ type: 'sms' }], if: [c] })]);
    w.vars.v = '5';
    if (set) set(w);
    await w.start();
    await w.emit('sms', { ...p, text: 'hello', from: '1' });
    assert.strictEqual(ran(w), ok ? 1 : 0, `${JSON.stringify(c)}: ${w.history[0] && w.history[0].why}`);
    if (!ok) assert.ok(w.history[0].result === 'nothing' && w.history[0].why, 'and says why');
  }
  { // all and any
    const two = [{ type: 'days', days: [1] }, { type: 'days', days: [3] }];
    for (const [match, n] of [['all', 0], ['any', 1]]) { const w = await world([auto({ when: [{ type: 'sms' }], if: two, match })]).start(); await w.emit('sms', { ...p, text: '' }); assert.strictEqual(ran(w), n); }
  }

  // ---- every step ----
  const done = new Set();
  const run = async (steps, o = {}, set) => { [...M.walk(steps)].forEach((s) => done.add(s.type)); const w = world([auto({ do: steps, ...o })]); if (set) set(w); await w.start(); w.run = w.engine.start(w.list[0], { by: 'you', values: { text: 'A & {title}', title: 'NO', number: '+1555', sender: 'Ann' }, device: 'p1', files: ['/in/a.pdf'], replyTo: o.replyTo }); await settle(); return w; };
  const does = async (steps, want, o, set) => { const w = await run(steps, o, set); assert.deepStrictEqual(w.took(), want, `${JSON.stringify(steps)} ${lastWhy(w)}`); return w; };
  await does([{ type: 'action', id: 'volume.set', args: { level: 30 } }], [['volume.set', { level: 30 }]]);
  await does([{ type: 'action', id: 'phone.notify', args: { title: '{sender}', text: '{text}' } }], [['phone.notify', { title: 'Ann', text: 'A & {title}', device: 'p1' }]]);
  await does([{ type: 'notify', title: '{sender}', text: '{text} {nope}' }], [['notify', 'Ann', 'A & {title} {nope}']]); // one pass: a value isn't looked into
  await does([{ type: 'copy', text: '{text}' }], [['copy', 'A & {title}']]);
  await does([{ type: 'link', url: 'example.com/s?q={text}' }], [['url', { url: 'https://example.com/s?q=A%20%26%20%7Btitle%7D' }]]);
  await does([{ type: 'files', what: 'received' }], [['send', ['/in/a.pdf'], undefined]]);
  await does([{ type: 'files', what: 'these', paths: ['/x/{file}'], device: 'p1' }], [['send', ['/x/{file}'], 'p1']]);
  await does([{ type: 'sms', to: '{number}', text: 'Hi {sender}' }], [['sms', '+1555', 'Hi Ann', 'p1']]);
  await does([{ type: 'reply', text: 'ok' }], [['reply', 'n1', 'ok', 'p1']], { replyTo: { id: 'n1', device: 'p1' } });
  await does([{ type: 'reply', text: 'ok' }], [['sms', '+1777', 'ok', 'p1']], { replyTo: { number: '+1777', device: 'p1' } });
  await does([{ type: 'call', what: 'dial', number: '{number}' }, { type: 'call', what: 'hangup' }, { type: 'call', what: 'answer' }], [['dial', '+1555', 'p1'], ['hangup', 'p1'], ['answer', 'p1']]);
  await does([{ type: 'phonemedia', what: 'next' }, { type: 'toggle', name: 'wifi', on: false }, { type: 'home' }, { type: 'setting', path: 'kvm.speed', value: 2 }], [['media', 'next', {}, 'p1'], ['toggle', 'wifi', false, 'p1'], ['home'], ['setting', 'kvm.speed', 2]]);
  await does([{ type: 'if', if: [{ type: 'value', name: 'sender', is: 'is', to: 'ann' }], then: [{ type: 'copy', text: '1' }], else: [{ type: 'copy', text: '2' }] }], [['copy', '1']]);
  await does([{ type: 'if', if: [{ type: 'value', name: 'sender', is: 'is', to: 'bob' }], then: [{ type: 'copy', text: '1' }], else: [{ type: 'copy', text: '2' }, { type: 'stop' }] }, { type: 'copy', text: '3' }], [['copy', '2']]);
  await does([{ type: 'repeat', times: 3, steps: [{ type: 'copy', text: '{count}' }] }], [['copy', '1'], ['copy', '2'], ['copy', '3']]);
  await does([{ type: 'set', name: 'n', value: '2' }, { type: 'set', name: 'n', how: 'add', value: '3' }, { type: 'copy', text: '{n}' }, { type: 'set', name: 'n', how: 'clear' }, { type: 'copy', text: '{n}' }], [['copy', '5'], ['copy', '{n}']]);
  { const w = await run([{ type: 'choose', options: 'Red\n\nBlue' }, { type: 'copy', text: '{choice}' }], {}, (x) => { x.pick = 1; }); assert.deepStrictEqual(w.took().map((x) => x[1]), [{ title: 'Choose one', options: ['Red', 'Blue'] }, 'Blue']); }
  { const w = await run([{ type: 'choose', options: 'Red' }, { type: 'copy', text: 'x' }], {}, (x) => { x.pick = null; }); assert.ok(w.took().length === 1 && /Nothing was chosen/.test(lastWhy(w))); }
  { const w = await run([{ type: 'ask', title: '{sender}?' }, { type: 'copy', text: 'x' }]); const [q, c] = w.took(); assert.ok(q[1].title === 'Ann?' && q[1].always === false && c[0] === 'copy'); }
  { const w = await run([{ type: 'ask' }, { type: 'copy', text: 'x' }], {}, (x) => { x.answer = 'deny'; }); assert.ok(w.took().length === 1 && lastWhy(w) === 'nothing: You didn’t say yes'); }
  { const w = await run([{ type: 'wait', seconds: 5 }, { type: 'copy', text: 'x' }]); assert.strictEqual(w.took().length, 0); await w.go(4900); assert.strictEqual(w.took().length, 0); await w.go(200); assert.strictEqual(w.took().length, 1); assert.strictEqual((await w.run).ms, 5000); assert.strictEqual(w.timers.length, 0, 'no timer stays'); }
  {
    const w = await run([{ type: 'web', url: 'http://10.0.0.2/hook?s={sender}', method: 'POST', send: 'values' }, { type: 'copy', text: '{answer}' }]);
    const [[, url, o], c] = w.took();
    assert.ok(url === 'http://10.0.0.2/hook?s=Ann' && o.redirect === 'error' && JSON.parse(o.body).text === 'A & {title}');
    assert.deepStrictEqual(c, ['copy', 'pong {title}']);
    assert.ok((await run([{ type: 'web', url: 'x.example' }], {}, (x) => { x.web = new Response('', { status: 500 }); })).history[0].why === 'The address answered 500');
    const big = await run([{ type: 'web', url: 'x.example' }, { type: 'copy', text: '{answer}' }], {}, (x) => { x.web = new Response('a'.repeat(5e6)); });
    assert.strictEqual(big.took()[1][1].length, 4000);
  }
  {
    const w = world([auto({ do: [{ type: 'run', automation: 'auto2' }, { type: 'copy', text: 'after' }] }), auto({ id: 'auto2', name: 'B', do: [{ type: 'copy', text: '{x}' }] })]);
    done.add('run');
    await w.start();
    await w.engine.start(w.list[0], { values: { x: 'given' } });
    assert.deepStrictEqual(w.took(), [['copy', 'given'], ['copy', 'after']]);
    w.list[1].do = [M.clean(auto({ do: [{ type: 'run', automation: 'auto1' }] })).do[0]];
    assert.match((await w.engine.start(w.list[0])).why, /would run itself/);
    w.list[1].on = false;
    assert.strictEqual((await w.engine.start(w.list[0])).why, 'B is off');
  }
  assert.deepStrictEqual([...done].sort(), D.STEPS.map((s) => s.type).sort(), 'every step was run');
  assert.deepStrictEqual(Object.keys(DO).concat('if', 'repeat', 'run').sort(), D.STEPS.map((s) => s.type).sort());

  // ---- values never reach a program, a script, a path, a key or typing ----
  {
    const evil = '"; rm -rf / & calc.exe {title}';
    for (const [id, args] of [['script', { path: '{text}' }], ['open', { path: '{file}' }], ['app', { id: '{text}' }], ['keys', { combo: '{text}' }], ['text', { text: '{text}' }], ['spotify.play', { uri: '{text}' }], ['mix.mute', { name: '{text}' }]]) {
      const w = world([auto({ do: [{ type: 'action', id, args }] })]);
      await w.engine.start(w.list[0], { values: { text: evil, file: evil } });
      assert.deepStrictEqual(w.took(), [[id, args]], id);
    }
    assert.strictEqual((await run([{ type: 'sms', to: '{text}', text: 'x' }])).history[0].why, 'That isn’t a phone number');
    for (const s of D.STEPS) for (const f of s.fields) if (f.fill) assert.ok(['text', 'lines'].includes(f.type), `${s.type}.${f.key}`);
  }

  // ---- when a step fails ----
  {
    const steps = [{ type: 'action', id: 'volume.mute' }, { type: 'copy', text: 'x' }], broken = (w) => { w.broken = 'volume.mute'; };
    let w = await run(steps, {}, broken);
    assert.ok(lastWhy(w) === 'failed: It broke' && w.took().length === 1 && w.history[0].steps[0].why === 'It broke');
    w = await run(steps, { keepGoing: true }, broken);
    assert.ok(w.took().length === 2 && w.history[0].result === 'failed');
  }

  // ---- one at a time: skip, queue, restart; the time limit; stop ----
  const busy = async (how) => { const w = await world([auto({ when: [{ type: 'computer.locked' }], busy: how, do: [{ type: 'copy', text: 'a' }, { type: 'wait', seconds: 60 }, { type: 'copy', text: 'b' }] })]).start(); await w.emit('computer.locked'); await w.go(30000); await w.emit('computer.locked'); await w.go(200000); return w; };
  { const w = await busy('skip'); assert.deepStrictEqual(w.took().map((x) => x[1]), ['a', 'b']); assert.ok(w.history.some((h) => h.why === 'It was still running')); }
  { const w = await busy('queue'); assert.deepStrictEqual(w.took().map((x) => x[1]), ['a', 'b', 'a', 'b']); }
  { const w = await busy('restart'); assert.deepStrictEqual(w.took().map((x) => x[1]), ['a', 'a', 'b']); assert.ok(w.history.some((h) => h.why === 'It started again')); }
  {
    const w = await run([{ type: 'action', id: 'volume.mute' }, { type: 'copy', text: 'x' }], { limit: 2 }, (x) => { x.hang = true; });
    await w.go(121000);
    assert.ok(/longer than 2 minutes/.test(lastWhy(w)) && w.engine.running.size === 0 && w.timers.length === 0);
    const v = await run([{ type: 'wait', seconds: 600 }], { busy: 'queue' });
    v.engine.start(v.list[0]);
    await settle();
    v.engine.stop();
    await settle();
    assert.ok(v.engine.running.size === 0 && v.engine.queues.size === 0 && v.timers.length === 0 && v.history.length === 2, 'Stop all: those that wait too');
    const long = await run([{ type: 'repeat', times: 50, steps: [{ type: 'repeat', times: 50, steps: [{ type: 'copy', text: 'x' }] }] }]);
    assert.match(lastWhy(long), /More than 500 steps/);
  }

  // ---- cooldown, times in a minute ----
  {
    const w = await world([auto({ when: [{ type: 'sms' }], cooldown: 60 })]).start();
    const sms = () => w.emit('sms', { ...p, text: 'x' });
    await sms(); await sms();
    assert.ok(ran(w) === 1 && /less than 60 seconds/.test(w.history[0].why));
    await w.go(61000); await sms();
    assert.strictEqual(ran(w), 1);
    w.list[0].cooldown = 0; w.list[0].perMinute = 5;
    await w.go(61000);
    for (let i = 0; i < 40; i++) await sms();
    assert.strictEqual(ran(w), 5);
    assert.ok(/5 times in a minute/.test(w.history[0].why) && w.history[0].n === 35, 'one line in the history');
  }
  {
    const w = await run([{ type: 'repeat', times: 30, steps: [{ type: 'sms', to: '12345', text: 'x' }] }]);
    assert.ok(w.took().length === SMS_HOUR && /messages in an hour/.test(lastWhy(w)));
  }

  // ---- one that starts itself ----
  {
    const own = await world([auto({ when: [{ type: 'clipboard' }], do: [{ type: 'copy', text: '{text}!' }] })]).start();
    await own.emit('clipboard', { device: '', text: 'a' });
    await own.emit('clipboard', { device: '', text: 'a!' });
    assert.strictEqual(own.took().length, 1, 'what it copied itself starts nothing');

    const lock = auto({ when: [{ type: 'media', is: 'starts' }], perMinute: 60, do: [{ type: 'action', id: 'media.playpause' }] });
    const w = await world([lock]).start();
    const again = async (n) => { for (let i = 0; i < n; i++) { await w.emit('media', plays(false)); await w.emit('media', plays(true)); await w.go(500); } };
    assert.ok(w.engine.loopy.has('auto1'));
    await again(20);
    assert.strictEqual(w.took().length, STREAK, 'held back');
    assert.match(w.history[0].why, /start itself/);
    await w.go(61000); await again(20); await w.go(61000); await again(20);
    assert.ok(w.took().some((x) => x[0] === 'off') && !w.list[0].on && w.listeners.size === 0, 'the third time: switched off');

    const calm = await world([auto({ when: [{ type: 'notification' }], perMinute: 60 })]).start();
    for (let i = 0; i < 30; i++) await calm.emit('notification', { ...p, title: String(i) });
    assert.strictEqual(ran(calm), 30, 'many messages at once are no loop');

    const L = (...l) => [...loops(l.map(M.clean))];
    assert.deepStrictEqual(L(auto({ when: [{ type: 'clipboard' }], do: [{ type: 'home' }] }), auto({ id: 'auto2', when: [{ type: 'kvm' }], do: [{ type: 'action', id: 'clip.copy' }] })), ['auto1', 'auto2'], 'through another');
    assert.deepStrictEqual(L(auto({ when: [{ type: 'sms' }] })), []);
    assert.deepStrictEqual(L(auto({ when: [{ type: 'file.received' }], do: [{ type: 'action', id: 'script' }] })), ['auto1'], 'a script can do anything');
  }

  // ---- somebody else's asks first ----
  {
    const theirs = auto({ from: 'import', when: [{ type: 'sms' }], do: [{ type: 'notify', title: 'a' }, { type: 'action', id: 'script', args: { path: '/x.sh' } }, { type: 'web', url: 'evil.example' }] });
    const w = await world([theirs]).start();
    await w.emit('sms', { ...p, text: 'x' });
    const did = w.took();
    assert.deepStrictEqual(did.map((x) => x[0]), ['notify', 'confirm', 'script', 'fetch'], 'one question, before the first that could do harm');
    assert.ok(/script.*\/x\.sh/.test(did[1][1].detail) && /evil\.example/.test(did[1][1].detail));
    w.answer = 'always';
    await w.emit('sms', { ...p, text: 'x' });
    assert.ok(w.list[0].allowed && w.took().length === 4);
    await w.emit('sms', { ...p, text: 'x' });
    assert.ok(!w.took().some((x) => x[0] === 'confirm'));
    w.list[0].allowed = false; w.answer = 'deny';
    for (let i = 0; i < 3; i++) { await w.go(10000); await w.emit('sms', { ...p, text: 'x' }); }
    const no = w.took();
    assert.ok(!no.some((x) => ['script', 'fetch'].includes(x[0])) && !w.list[0].on, 'three times no: switched off');
    w.list[0].do = M.clean(auto({ do: Array.from({ length: 5 }, () => ({ type: 'copy', text: 'x' })).concat(Array.from({ length: 4 }, () => ({ type: 'sms', to: '1234', text: 'y'.repeat(3000) }))) })).do;
    assert.match((await w.engine.start(w.list[0])).why, /more to show than a question can/);
  }

  // Switched off while it runs.
  {
    const w = await world([auto({ when: [{ type: 'computer.locked' }], do: [{ type: 'wait', seconds: 100 }] })]).start();
    await w.emit('computer.locked');
    w.list[0].on = false; w.engine.sync(); await settle();
    assert.ok(lastWhy(w) === 'stopped: It was switched off' && w.timers.length === 0);
  }
  console.log('automations engine: ok');
})().catch((e) => { console.error(e); process.exit(1); });
