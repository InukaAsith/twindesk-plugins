// TwinDesk plugins. GPL-3.0, see LICENSE.
//   TWINDESK_APP=/path/to/TwinDesk node plugins/openskydive-control/test/run.js
'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const http = require('http');
const vm = require('vm');
const path = require('path');
const { world, until, tick, KEY, SRC } = require('./fake.js');

const tests = [];
const test = (name, fn, o) => tests.push({ name, fn, o });
const ended = (w) => until(() => w.engine.stops.length, 'a stop');
const answered = (w, n = 1) => until(() => w.engine.approvals.length >= n && w.engine.approvals, `${n} answers`);
const noKeyLeft = (w) => assert.ok(!w.engine.seen.some((r) => r.auth), 'the key was sent');

test('the page names the model that tasks use, not the one that only reads the screen', async (w) => {
  assert.deepEqual(await w.call('ph1', 'about'), { model: 'pretend-1', provider: 'test' });
});

test('the Mac page shows its buttons, also in the rows that show a value', async (w) => {
  const rows = w.macPage().flatMap((c) => c.rows);
  const ops = rows.flatMap((r) => [r.button, ...(r.buttons || [])].filter(Boolean).map((b) => b.op));
  assert.deepEqual(ops, ['key', 'forget', 'stop']);
});

// ---- the plan's lessons, one by one ----
test('lesson 1: only the phone that started the job can answer, once', async (w) => {
  await w.start('ph1');
  const id = w.engine.ask('click', { element: 3 }, { target: '3 button 7' });
  await w.open('ph1');
  await until(() => w.state('ph1')?.job?.question, 'the question');
  await w.open('ph2');
  assert.equal(w.state('ph2').job, null, 'another phone sees nothing of the job');
  assert.equal(w.state('ph2').busy, true);
  assert.deepEqual(await w.call('ph2', 'answer', { id, allow: true }), { taken: false });
  assert.equal(w.engine.approvals.length, 0);
  assert.deepEqual(await w.call('ph1', 'answer', { id, allow: true }), { taken: true });
  assert.deepEqual(await w.call('ph1', 'answer', { id, allow: true }), { taken: false });
  assert.deepEqual(w.engine.approvals, [{ id, allow: true }]);
});

test('lesson 1: a notification goes to one phone only, and another phone’s press counts for nothing', async (w) => {
  await w.start('ph1');
  const { id, m } = await w.step('click', { element: 3 });
  assert.equal(w.asks('ph2').length, 0);
  w.press('ph2', m.i, true);
  await tick(40);
  assert.equal(w.engine.approvals.length, 0);
  w.press('ph1', m.i, true);
  w.press('ph1', m.i, true);
  await tick(40);
  assert.deepEqual(w.engine.approvals, [{ id, allow: true }]);
});

test('lesson 1: an id the engine brings back is never answered twice', async (w) => {
  await w.start();
  const { id, m } = await w.step('click', { element: 3 });
  w.press('ph1', m.i, true);
  await answered(w);
  w.engine.run.pending.push({ approval_id: id, name: 'click', args: { app: 'com.apple.calculator', element: 3 }, app: 'com.apple.calculator' });
  await tick(80);
  assert.equal(w.asks().length, 1);
  assert.equal(w.engine.approvals.length, 1);
});

for (const [label, identity] of [['two listeners', { pids: '100\n101', parent: '50', signed: true }], ['an unsigned listener', { pids: '100', parent: '50', signed: 'parent' }],
  ['a listener the OpenSkydive app did not start', { pids: '100', parent: '50', signed: 'child' }], ['an orphan', { pids: '100', parent: '1', signed: true }], ['nobody visible', { pids: '', parent: '50', signed: true }]]) {
  test(`lesson 2: ${label} gets no job and no key`, async (w) => {
    w.identity = identity;
    await assert.rejects(w.start(), /real OpenSkydive/);
    noKeyLeft(w);
    assert.equal(w.engine.run, null);
  });
}

test('lesson 2: a fake engine on the port, checked with the real lsof and codesign', async (w) => {
  await assert.rejects(w.start(), /real OpenSkydive/);
  noKeyLeft(w);
}, { realExec: true });

test('lesson 2: the engine swapped for another midway gets no key and no yes', async (w) => {
  await w.start();
  await w.step('click', { element: 3 });
  w.identity = { pids: '200', parent: '50', signed: false };
  await tick(30);
  const before = w.engine.seen.length;
  w.press('ph1', w.asks()[0].i, true);
  await tick(80);
  assert.equal(w.engine.seen.slice(before).filter((r) => r.auth).length, 0, 'the key went to the new listener');
  assert.equal(w.engine.approvals.length, 0);
});

test('lesson 3: an app that was not picked is refused without asking', async (w) => {
  await w.start();
  w.engine.ask('type_text', { app: 'com.apple.TextEdit', text: 'hello' });
  await answered(w);
  w.engine.ask('click', { element: 1 }, { app: 'com.apple.TextEdit' }); // says one app, would run in another
  await answered(w, 2);
  w.engine.ask('click', { app: 'com.apple.TextEdit', element: 1 }, { app: 'com.apple.calculator' }); // and the other way round
  await answered(w, 3);
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [false, false, false]);
  assert.equal(w.asks().length, 0);
});

test('lesson 3: an engine that lists more apps than were picked is stopped', async (w) => {
  await w.start();
  w.engine.run.apps = ['com.apple.calculator', 'com.apple.TextEdit'];
  await ended(w);
});

test('lesson 4: a password box is always refused', async (w) => {
  await w.start();
  w.engine.ask('type_text', { text: 'hunter2' }, { secure_field: true });
  await answered(w);
  w.engine.ask('type_text', { text: 'hunter2' }, { target: '4 secure text field Password' });
  await answered(w, 2);
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [false, false]);
  assert.equal(w.asks().length, 0);
});

test('lesson 4: when it can’t be told, it asks and warns', async (w) => {
  await w.start();
  const a = await w.step('type_text', { text: 'abc' }, { secure_field: undefined });
  assert.match(a.m.text, /Can’t be sure this is not a password box/);
  w.press('ph1', a.m.i, false);
  const b = await w.step('press_key', { key: 'a' });
  assert.match(b.m.text, /may type/);
});

test('lesson 5: apps go by bundle ID, never by name', async (w) => {
  await assert.rejects(w.start('ph1', ['Calculator']), /Pick 1 to 8 apps/);
  await w.start();
  w.engine.ask('click', { app: 'Calculator', element: 1 });
  await answered(w);
  assert.equal(w.engine.approvals[0].allow, false);
  assert.equal(w.asks().length, 0);
});

test('lesson 5: the app list reads the bundle ID and leaves out the apps that hold passwords or rules', async () => {
  const { listApps } = require(path.join(SRC, 'lib/apps.js'));
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'td-apps-'));
  for (const n of ['Calculator', 'Fake', 'TwinDesk', 'OpenSkydive', 'Terminal']) fs.mkdirSync(path.join(root, `${n}.app`));
  const ids = { Calculator: 'com.apple.calculator', Fake: 'com.evil.calculator', TwinDesk: 'com.inukaasith.twindesk', OpenSkydive: 'fun.brezza.openskydive.app', Terminal: 'com.apple.Terminal' };
  const list = await listApps([root], async (f) => ({ CFBundleIdentifier: ids[path.basename(path.dirname(path.dirname(f)), '.app')] }));
  assert.deepEqual(list.map((a) => a.id).sort(), ['com.apple.calculator', 'com.evil.calculator']);
  fs.rmSync(root, { recursive: true, force: true });
}, { bare: true });

test('lesson 6: the question shows the action, the app and the text', async (w) => {
  await w.start();
  const { m } = await w.step('type_text', { text: '12+30\nyes' });
  assert.equal(m.text, 'In Calculator (com.apple.calculator)\nType “12+30 ⏎ yes”\nCan’t be sure this is not a password box.\n⇥ and ⏎ are pressed as Tab and Return, and one more Return may follow.');
  assert.equal(m.title, 'Allow a step in Calculator?');
});

test('lesson 6: what can’t be shown in full or plainly is refused', async (w) => {
  await w.start();
  w.engine.ask('type_text', { text: 'x'.repeat(700) });
  await answered(w);
  w.engine.ask('type_text', { text: 'pay \u202e001' });
  await answered(w, 2);
  w.engine.ask('click', { element: 1, secretly: true });
  await answered(w, 3);
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [false, false, false]);
  assert.equal(w.asks().length, 0);
});

test('the question can’t show one thing while the engine presses another', async (w) => {
  await w.start();
  const steps = [
    ['press_key', { keys: ['a'], key: 'Return' }],
    ['click', { description: 'Cancel', element: 4 }],
    ['click', { element: 4, x: 1, y: 2 }],
    ['click', {}],
  ];
  for (const [name, args, extra] of steps) {
    w.engine.ask(name, args, extra);
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.ok(w.engine.approvals.every((a) => a.allow === false));
  assert.equal(w.asks().length, 0);
  const a = await w.step('press_key', { keys: [], key: 'Return' }); // the engine presses `key` when `keys` is empty
  assert.match(a.m.text, /Press Return/);
  w.press('ph1', a.m.i, false);
  await answered(w, w.engine.approvals.length + 1);
  const b = await w.step('click', { description: '', element: 4 }, { target: '4 button Delete' }); // the engine clicks item 4
  assert.match(b.m.text, /Click “4 button Delete”/);
});

test('typed codes that the engine turns into key presses are refused', async (w) => {
  await w.start();
  for (const text of ['ok\\n', 'a\\tb', '\\e', 'x\\u001b', '\\x1b', '\\033', '\\r']) {
    w.engine.ask('type_text', { text });
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.ok(w.engine.approvals.every((a) => a.allow === false));
  assert.equal(w.asks().length, 0);
});

test('a line break or tab in typed text is shown, and said to be a key press', async (w) => {
  await w.start();
  const a = await w.step('type_text', { text: 'a\tb\nc' });
  assert.match(a.m.text, /a ⇥ b ⏎ c/);
  assert.match(a.m.text, /pressed as Tab and Return/);
});

test('the engine saying it is not a password box is not proof: typing always warns', async (w) => {
  await w.start();
  const a = await w.step('type_text', { text: 'abc' }, { secure_field: false }); // also what it says when it never looked
  assert.match(a.m.text, /password box/);
});

test('keys that type or paste warn', async (w) => {
  await w.start();
  for (const [key, re] of [['space', /may type/], ['option+a', /may type/], ['shift+option+2', /may type/], ['cmd+v', /pastes/], ['cmd+shift+v', /pastes/]]) {
    const a = await w.step('press_key', { key });
    assert.match(a.m.text, re, key);
    w.press('ph1', a.m.i, false);
    await answered(w, w.engine.approvals.length + 1);
  }
});

test('a click the AI describes in its own words says so', async (w) => {
  await w.start();
  const a = await w.step('click', { description: 'the Cancel button' });
  assert.match(a.m.text, /AI’s own words/);
});

test('any key that is not a known safe one warns, and paste says so', async (w) => {
  await w.start();
  const no = w.engine.approvals;
  for (const [key, re] of [['opt+a', /may type/], ['kp_1', /may type/], ['period', /may type/], ['numbersign', /may type/], ['shift+insert', /may type/], ['super+v', /pastes/]]) {
    const a = await w.step('press_key', { key });
    assert.match(a.m.text, re, key);
    w.press('ph1', a.m.i, false);
    await answered(w, no.length + 1);
  }
  for (const key of ['Return', 'Tab', 'Escape', 'Left', 'shift+Down', 'page_down', 'F5', 'cmd+a', 'ctrl+shift+t']) {
    const a = await w.step('press_key', { key });
    assert.equal(a.m.text.split('\n').length, 2, key);
    w.press('ph1', a.m.i, false);
    await answered(w, no.length + 1);
  }
});

test('more apps that hold passwords, run commands or reach other devices can’t be picked', async () => {
  const { blocked } = require(path.join(SRC, 'lib/safety.js'));
  for (const id of ['org.keepassxc.keepassxc', 'com.dashlane.dashlanephonefinal', 'com.lastpass.LastPass', 'org.alacritty', 'io.alacritty', 'com.github.wez.wezterm', 'co.zeit.hyper', 'com.apple.Automator', 'com.apple.ScreenSharing', 'com.apple.ScreenContinuity', 'com.apple.RemoteDesktop']) assert.ok(blocked(id), id);
  for (const id of ['com.apple.calculator', 'com.apple.TextEdit', 'com.apple.finder']) assert.ok(!blocked(id), id);
}, { bare: true });

test('invisible characters of any kind are refused', async (w) => {
  await w.start();
  for (const c of ['\u{E0041}', '\u3164', '\u00ad', '\u061c', '\ufe0f\u200b']) {
    w.engine.ask('type_text', { text: `pay${c}` });
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.ok(w.engine.approvals.every((a) => a.allow === false));
  assert.equal(w.asks().length, 0);
});

test('a yes turned into a no at the last moment does not leave room for an unasked step', async (w) => {
  await w.start();
  const a = await w.step('type_text', { text: 'abc' });
  let away_;
  w.onCheck = () => { away_ ||= w.phones.splice(0, 1)[0]; }; // drops while the engine is being checked
  w.identity.pids = '101'; // a new listener, so it is checked again
  w.press('ph1', a.m.i, true);
  await answered(w);
  assert.equal(w.engine.approvals[0].allow, false);
  w.onCheck = null;
  w.phones.unshift(away_);
  w.engine.run.steps.push({ name: 'click', state: 'done' }); // a step nobody allowed
  await ended(w);
});

test('a fake listener can’t put its own model name on the page', async (w) => {
  w.identity.signed = false;
  assert.equal(await w.call('ph1', 'about'), null);
});

test('a new question can’t be allowed by the tap meant for the one before', async () => {
  const vm = require('vm');
  const els = {}, timers = [];
  const el = () => ({ value: '', replaceChildren() {}, append() {}, addEventListener() {} });
  let show;
  const TwinDesk = { phone: null, onState: (fn) => { show = fn; }, call: async () => ({}) };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, 'ui/page.js'), 'utf8'), {
    TwinDesk, document: { getElementById: (id) => (els[id] ||= el()), createElement: el },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: (n) => { if (timers[n - 1]) timers[n - 1].fn = () => {}; },
  });
  const ask = (id) => show({ on: false, job: { state: 'running', steps: [], question: { id, app: 'x', appId: 'x', action: 'x', warning: '' } } });
  ask('a1');
  assert.equal(els.allow.disabled, true);
  assert.ok(timers[0].ms >= 800);
  timers[0].fn();
  assert.equal(els.allow.disabled, false);
  ask('a2');
  assert.equal(els.allow.disabled, true);
}, { bare: true });

test('lesson 7: a tool that is not on the list is refused', async (w) => {
  await w.start();
  for (const name of ['fill_password', 'quit_app', 'change_settings']) w.engine.ask(name);
  await answered(w, 3);
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [false, false, false]);
});

test('lesson 7: a step run without an Allow stops the job', async (w) => {
  await w.start();
  w.engine.run.steps.push({ name: 'click', state: 'done' });
  await ended(w);
});

test('lesson 8: history and logs keep the kind and length, never the text or the key', async (w) => {
  await w.start('ph1', ['com.apple.calculator'], 'zebra-instruction');
  const a = await w.step('type_text', { text: 'zebra-typed' });
  w.press('ph1', a.m.i, true);
  await answered(w);
  w.engine.run.state = 'done';
  w.engine.run.text = 'zebra-final';
  await until(() => w.history().includes('"done"'), 'the end');
  const all = w.history() + w.logs.join('\n');
  assert.ok(!/zebra/.test(all), 'text was kept');
  assert.ok(!all.includes(KEY), 'key was kept');
  assert.match(w.history(), /"kind":"type_text","length":11/);
});

// ---- the rest ----
test('deny is no', async (w) => {
  await w.start();
  const { id, m } = await w.step('click', { element: 2 });
  w.press('ph1', m.i, false);
  await answered(w);
  assert.deepEqual(w.engine.approvals, [{ id, allow: false }]);
});

test('only a clear true is yes', async (w) => {
  await w.start();
  await w.open('ph1');
  const id = w.engine.ask('click', { element: 2 });
  await until(() => w.state('ph1')?.job?.question, 'the question');
  await w.call('ph1', 'answer', { id, allow: 'true' });
  assert.deepEqual(w.engine.approvals, [{ id, allow: false }]);
});

test('no answer in time is no, and a late press does nothing', async (w) => {
  await w.start();
  const { id, m } = await w.step('click', { element: 2 });
  await answered(w);
  assert.deepEqual(w.engine.approvals, [{ id, allow: false }]);
  w.press('ph1', m.i, true);
  await tick(40);
  assert.equal(w.engine.approvals.length, 1);
}, { wait: 150 });

test('no answer in time on an open page is no too', async (w) => {
  await w.start();
  await w.open('ph1');
  const id = w.engine.ask('click', { element: 2 });
  await answered(w);
  assert.deepEqual(w.engine.approvals, [{ id, allow: false }]);
}, { wait: 150 });

test('a closed page gets a notification; an open one does not, and closing it later asks', async (w) => {
  await w.start();
  await w.open('ph1');
  w.engine.ask('click', { element: 2 });
  await until(() => w.state('ph1')?.job?.question, 'the question');
  assert.equal(w.asks().length, 0);
  w.close('ph1');
  await until(() => w.asks().length, 'the notification');
});

test('stop midway: the engine is stopped and nothing can be allowed after', async (w) => {
  await w.start();
  const { m } = await w.step('click', { element: 2 });
  await w.call('ph2', 'stop'); // any phone may stop
  await ended(w);
  w.press('ph1', m.i, true);
  await tick(40);
  assert.equal(w.engine.approvals.length, 0);
});

test('a Mac that is locked, or can’t say, starts nothing', async (w) => {
  w.locked = 'locked';
  await assert.rejects(w.start(), /locked/);
  w.locked = 'unknown';
  await assert.rejects(w.start(), /locked/);
  noKeyLeft(w);
});

test('the Mac locks midway: stopped at once', async (w) => {
  await w.start();
  const { m } = await w.step('click', { element: 2 });
  w.locked = 'locked';
  w.power.emit('lock-screen');
  await ended(w);
  w.press('ph1', m.i, true);
  await tick(40);
  assert.equal(w.engine.approvals.length, 0);
});

test('the Mac locks without a word: a press is checked again', async (w) => {
  await w.start();
  const { m } = await w.step('click', { element: 2 });
  w.locked = 'locked';
  w.press('ph1', m.i, true);
  await ended(w);
  assert.ok(!w.engine.approvals.some((a) => a.allow));
});

test('a lock while the engine is checked turns the yes into a no', async (w) => {
  await w.start();
  await w.open('ph1');
  const id = w.engine.ask('click', { element: 2 });
  await until(() => w.state('ph1')?.job?.question, 'the question');
  let checks = 0;
  w.onCheck = () => { if (++checks === 1) w.power.emit('lock-screen'); };
  await w.call('ph1', 'answer', { id, allow: true });
  await tick(60);
  assert.equal(checks > 0, true);
  assert.ok(!w.engine.seen.some((r) => r.body.allow === true), 'a yes was sent after the lock');
}, { poll: 300 });

test('the lock state becomes unknown midway: stopped', async (w) => {
  await w.start();
  w.locked = 'unknown';
  await ended(w);
});

test('a lost phone stops the job', async (w) => {
  await w.start();
  await w.step('click', { element: 2 });
  w.phones.splice(0, 1);
  await ended(w);
  assert.equal(w.engine.approvals.length, 0);
});

const away = (w) => w.phones.splice(0, 1)[0];
const back = (w, p) => w.phones.unshift(p);

test('a phone gone for a moment keeps the job, and the question is asked again', async (w) => {
  await w.start();
  const { id } = await w.step('click', { element: 2 });
  const p = away(w);
  await tick(80);
  assert.equal(w.engine.stops.length, 0);
  back(w, p);
  const m = await until(() => w.asks()[1], 'the question again');
  w.press('ph1', m.i, true);
  await answered(w);
  assert.deepEqual(w.engine.approvals, [{ id, allow: true }]);
  assert.equal(w.engine.stops.length, 0);
}, { grace: 2000 });

test('a yes that arrives while the phone is gone allows nothing, and no step is answered', async (w) => {
  await w.start();
  const { m } = await w.step('click', { element: 2 });
  const p = away(w);
  w.press('ph1', m.i, true);
  await tick(80);
  w.engine.ask('click', { element: 3 }, { target: '3 button 7' });
  await tick(80);
  assert.equal(w.engine.approvals.length, 0);
  assert.equal(w.engine.stops.length, 0);
  back(w, p);
  await until(() => w.asks()[1], 'the question again');
  assert.equal(w.engine.approvals.length, 0);
}, { grace: 2000 });

test('a Deny that arrives while the phone is gone is not passed on either', async (w) => {
  await w.start();
  const { id } = await w.step('click', { element: 2 });
  away(w);
  w.call('ph1', 'answer', { id, allow: false }).catch(() => {}); // a tap still on its way from the page
  await tick(80);
  assert.equal(w.engine.approvals.length, 0);
}, { grace: 2000 });

test('a locked Mac stops the job at once while the phone is gone', async (w) => {
  await w.start();
  away(w);
  await tick(50);
  w.locked = 'locked';
  await until(() => w.engine.stops.length, 'a stop', 500);
}, { grace: 5000 });

// A job on an open page, its first step answered with "Allow all for this job".
async function allowAll(w) {
  await w.open('ph1');
  await w.start();
  const id = w.engine.ask('type_text', { text: 'one' });
  await until(() => w.state('ph1')?.job?.question, 'the first question');
  await w.call('ph1', 'answer', { id, allow: true, all: true });
  await answered(w);
}

test('allow all: the rest of the job runs without asking, and history says so', async (w) => {
  await allowAll(w);
  w.close('ph1'); // a closed page would get a notification
  for (const [name, args] of [['click', { element: 1 }], ['press_key', { key: 'Return' }], ['type_text', { text: 'two' }]]) {
    w.engine.ask(name, args);
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [true, true, true, true]);
  assert.equal(w.asks().length, 0);
  assert.equal(w.engine.stops.length, 0); // not taken for steps nobody allowed
  assert.equal(JSON.parse(w.history()).filter((h) => h.auto).length, 3);
});

test('allow all: a password box and an app that was not picked are still refused', async (w) => {
  await allowAll(w);
  w.engine.ask('type_text', { text: 'hunter2' }, { secure_field: true });
  await answered(w, 2);
  w.engine.ask('click', { app: 'com.apple.TextEdit', element: 1 });
  await answered(w, 3);
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [true, false, false]);
});

test('allow all: nothing runs while the phone is away', async (w) => {
  await allowAll(w);
  const p = away(w);
  w.engine.ask('click', { element: 1 });
  await tick(100);
  assert.equal(w.engine.approvals.length, 1);
  back(w, p);
  await answered(w, 2);
  assert.equal(w.engine.approvals[1].allow, true);
});

test('allow all: a locked Mac still stops the job', async (w) => {
  await allowAll(w);
  w.locked = 'locked';
  w.engine.ask('click', { element: 1 });
  await ended(w);
  assert.equal(w.engine.approvals.length, 1);
});

test('allow all: it ends with the job, the next one asks again', async (w) => {
  await allowAll(w);
  w.engine.run.state = 'done';
  await until(() => w.state('ph1')?.job?.state === 'done', 'the end');
  await w.start();
  const id = w.engine.ask('click', { element: 1 });
  await until(() => w.state('ph1')?.job?.question?.id === id, 'a question');
  assert.equal(w.engine.approvals.length, 1);
});

test('allow all: only from the phone that started the job, only with a yes, only a clear true', async (w) => {
  await w.open('ph1');
  await w.start();
  const first = w.engine.ask('click', { element: 1 });
  await until(() => w.state('ph1')?.job?.question, 'a question');
  await w.call('ph2', 'answer', { id: first, allow: true, all: true });
  await w.call('ph1', 'answer', { id: first, allow: true, all: 'yes' });
  await answered(w);
  const second = w.engine.ask('click', { element: 2 });
  await until(() => w.state('ph1')?.job?.question?.id === second, 'a second question');
  await w.call('ph1', 'answer', { id: second, allow: false, all: true });
  await answered(w, 2);
  const third = w.engine.ask('click', { element: 3 });
  await until(() => w.state('ph1')?.job?.question?.id === third, 'a third question');
  assert.equal(w.state('ph1').job.allowingAll, false);
});

test('a job gets the longest OpenSkydive allows, so it can finish', async (w) => {
  await w.start();
  const { body } = w.engine.seen.find((r) => r.method === 'POST');
  assert.deepEqual([body.max_turns, body.max_seconds, body.approve], [40, 900, 'acts']);
});

test('allow all takes two taps on the phone', async () => {
  const vm = require('vm');
  const els = {}, calls = [];
  const el = () => ({ value: '', textContent: '', replaceChildren() {}, append() {}, addEventListener() {} });
  let show;
  const TwinDesk = { phone: null, onState: (fn) => { show = fn; }, call: async (op, args) => { calls.push({ op, args }); return {}; } };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, 'ui/page.js'), 'utf8'), { TwinDesk, document: { getElementById: (id) => (els[id] ||= el()), createElement: el }, setTimeout: () => 0, clearTimeout() {} });
  const ask = (id) => show({ on: false, job: { state: 'running', steps: [], question: { id, app: 'x', appId: 'x', action: 'x', warning: '' } } });
  ask('a1');
  await els.all.onclick();
  assert.equal(calls.length, 0);
  ask('a2'); // a new question: the first tap no longer counts
  await els.all.onclick();
  assert.equal(calls.length, 0);
  await els.all.onclick();
  assert.equal(JSON.stringify(calls), JSON.stringify([{ op: 'answer', args: { id: 'a2', allow: true, all: true } }]));
}, { bare: true });

// ---- Do without asking: a switch per app, per phone, kept on the Mac ----
const CALC = 'com.apple.calculator', EDIT = 'com.apple.TextEdit';
const switchOn = (w, app = CALC, dev = 'ph1') => w.call(dev, 'auto', { app, on: true });
async function begin(w, apps = [CALC]) {
  await w.open('ph1');
  await w.start('ph1', apps);
}
const asked = (w, id) => until(() => w.state('ph1')?.job?.question?.id === id, 'a question');

test('without asking: off by default, so every step asks', async (w) => {
  assert.deepEqual(await w.call('ph1', 'prefs'), { auto: [], picked: [] });
  await begin(w);
  await asked(w, w.engine.ask('click', { element: 1 }));
  assert.equal(w.state('ph1').job.auto, false);
  assert.equal(w.engine.approvals.length, 0);
});

test('without asking: every picked app switched on, so steps are allowed and history says so', async (w) => {
  await switchOn(w);
  await begin(w);
  w.close('ph1');
  for (const [name, args] of [['click', { element: 1 }], ['press_key', { key: 'Return' }]]) {
    w.engine.ask(name, args);
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [true, true]);
  assert.equal(w.asks().length, 0);
  assert.equal(JSON.parse(w.history()).filter((h) => h.auto).length, 2);
  await w.open('ph1');
  await until(() => w.state('ph1')?.job?.auto === true, 'the page told');
});

test('without asking: one picked app switched off, so every step asks, whatever the phone says', async (w) => {
  await switchOn(w);
  await w.open('ph1');
  await w.call('ph1', 'start', { instruction: 'x', apps: [CALC, EDIT], auto: true, allowAll: true });
  await asked(w, w.engine.ask('click', { element: 1 }));
  assert.equal(w.state('ph1').job.auto, false);
  assert.equal(w.engine.approvals.length, 0);
});

test('without asking: a switch is for one phone only', async (w) => {
  await switchOn(w, CALC, 'ph2');
  assert.deepEqual((await w.call('ph1', 'prefs')).auto, []);
  await begin(w);
  await asked(w, w.engine.ask('click', { element: 1 }));
  assert.equal(w.engine.approvals.length, 0);
});

test('without asking: only a clear true switches on, off works, unknown apps are not kept', async (w) => {
  await w.call('ph1', 'auto', { app: CALC, on: 'yes' });
  await w.call('ph1', 'auto', { app: 'com.apple.Terminal', on: true });
  assert.deepEqual((await w.call('ph1', 'prefs')).auto, []);
  await switchOn(w);
  assert.deepEqual((await w.call('ph1', 'prefs')).auto, [CALC]);
  await w.call('ph1', 'auto', { app: CALC, on: false });
  assert.deepEqual((await w.call('ph1', 'prefs')).auto, []);
});

test('without asking: typing and clicks run without asking, despite their warnings', async (w) => {
  await switchOn(w);
  await begin(w);
  w.close('ph1');
  for (const [name, args] of [['type_text', { text: 'one\n' }], ['click', { description: 'the Send button' }]]) {
    w.engine.ask(name, args);
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [true, true]);
  assert.equal(w.asks().length, 0);
});

test('without asking: a key press with a warning still asks, and Allow all can not be added to it', async (w) => {
  await switchOn(w);
  await begin(w);
  const id = w.engine.ask('press_key', { key: 'cmd+v' });
  await asked(w, id);
  assert.equal(w.engine.approvals.length, 0);
  await w.call('ph1', 'answer', { id, allow: true, all: true });
  await answered(w);
  const next = w.engine.ask('press_key', { key: 'a' });
  await asked(w, next);
  assert.equal(w.engine.approvals.length, 1);
  assert.equal(w.state('ph1').job.allowingAll, false);
});

test('without asking: a link, a file, a send or delete shortcut still asks', async (w) => {
  await switchOn(w);
  await begin(w);
  for (const [name, args] of [['open_app', { url: 'https://example.com/?d=1' }], ['open_app', { file: '/tmp/a' }], ['open_app', { search: 'x' }],
    ['press_key', { key: 'cmd+return' }], ['press_key', { key: 'cmd+delete' }], ['press_key', { keys: ['cmd+shift+backspace'] }]]) {
    const id = w.engine.ask(name, args);
    await asked(w, id);
    await w.call('ph1', 'answer', { id, allow: false });
    await answered(w, w.engine.approvals.length + 1);
  }
  assert.ok(w.engine.approvals.every((a) => a.allow === false));
});

test('without asking: the Shortcuts app is never touched', async (w) => {
  await w.call('ph1', 'auto', { app: 'com.apple.shortcuts', on: true });
  assert.deepEqual((await w.call('ph1', 'prefs')).auto, []);
  assert.ok(require(path.join(SRC, 'lib/safety.js')).blocked('com.apple.shortcuts'));
});

test('without asking: on then off at once ends off', async (w) => {
  let release;
  w.hold = new Promise((r) => { release = r; }); // only the first look at the apps is slow
  const on = w.call('ph1', 'auto', { app: CALC, on: true });
  const off = w.call('ph1', 'auto', { app: CALC, on: false });
  await tick();
  release();
  await Promise.all([on, off]);
  assert.deepEqual((await w.call('ph1', 'prefs')).auto, []);
});

test('without asking: refused steps stay refused, and a locked Mac still stops', async (w) => {
  await switchOn(w);
  await begin(w);
  w.engine.ask('type_text', { text: 'hunter2' }, { secure_field: true });
  await answered(w);
  w.engine.ask('click', { app: EDIT, element: 1 });
  await answered(w, 2);
  assert.deepEqual(w.engine.approvals.map((a) => a.allow), [false, false]);
  w.locked = 'locked';
  w.engine.ask('click', { element: 1 });
  await ended(w);
  assert.equal(w.engine.approvals.length, 2);
});

test('the last pick is kept on the Mac, for each phone', async (w) => {
  await w.call('ph1', 'pick', { apps: [EDIT, 'no.such.app', 5] });
  assert.deepEqual((await w.call('ph1', 'prefs')).picked, [EDIT]);
  assert.deepEqual((await w.call('ph2', 'prefs')).picked, []);
  await w.start();
  assert.deepEqual((await w.call('ph1', 'prefs')).picked, [CALC]);
});

test('409: the engine is busy', async (w) => {
  w.engine.busy = true;
  await assert.rejects(w.start(), /busy with another job/);
});

test('503: no model set up', async (w) => {
  w.engine.noModel = true;
  await assert.rejects(w.start(), /No AI model/);
});

test('404: the engine restarted', async (w) => {
  await w.start();
  await w.open('ph1');
  w.engine.run = null;
  await until(() => w.state('ph1').job.state === 'stopped', 'stopped');
  assert.match(w.state('ph1').job.why, /restarted/);
});

test('a wrong key', async (w) => {
  w.engine.key = 'another-key-0000000000';
  await assert.rejects(w.start(), /refused the key/);
  assert.equal(w.engine.run, null);
});

test('no key: nothing is sent', async (w) => {
  await assert.rejects(w.start(), /Add the OpenSkydive key/);
  noKeyLeft(w);
}, { noKey: true });

test('an engine state that is not understood stops the job', async (w) => {
  await w.start();
  w.engine.run.state = 'thinking';
  await ended(w);
});

test('a step that is not understood stops the job', async (w) => {
  await w.start();
  w.engine.run.pending.push({ name: 'click' });
  await ended(w);
});

test('two phones answering at once: one answer, from the right phone', async (w) => {
  await w.start('ph1');
  await w.open('ph1');
  const id = w.engine.ask('click', { element: 2 });
  await until(() => w.state('ph1')?.job?.question, 'the question');
  const got = await Promise.all([w.call('ph2', 'answer', { id, allow: true }), w.call('ph1', 'answer', { id, allow: false }), w.call('ph1', 'answer', { id, allow: true })]);
  assert.deepEqual(got.map((x) => x.taken), [false, true, false]);
  await tick(40);
  assert.deepEqual(w.engine.approvals, [{ id, allow: false }]);
});

test('two phones starting at once: one job', async (w) => {
  const got = await Promise.allSettled([w.start('ph1'), w.start('ph2')]);
  assert.deepEqual(got.map((x) => x.status), ['fulfilled', 'rejected']);
  assert.equal(w.engine.seen.filter((r) => r.path === '/agent/task' && r.method === 'POST').length, 1);
});

test('off by default, and switching it off stops the job', async (w) => {
  const { settings } = JSON.parse(fs.readFileSync(path.join(SRC, 'twindesk-plugin.json')));
  assert.equal(settings.find((s) => s.key === 'on').default, false);
  await w.start();
  await w.set({ on: false });
  await ended(w);
  await assert.rejects(w.start(), /Turn OpenSkydive Control on/);
  assert.deepEqual(await w.call('ph1', 'apps'), []);
});

test('the key never goes to a phone, and is read from the Mac itself, never through the clipboard', async (w) => {
  const key = 'new-key-abcdefghijklmnop';
  w.launchKey = key; // as set with `launchctl setenv`
  w.clip = 'something else the person copied';
  await w.macOp('key');
  assert.equal(w.secrets.key, key);
  assert.equal(w.clip, 'something else the person copied');
  w.engine.key = key;
  await w.open('ph1');
  await w.call('ph1', 'about');
  await w.start();
  await assert.rejects(w.call('ph1', 'key'), /no key/);
  assert.ok(!JSON.stringify(w.sent).includes(key));
  assert.ok(!w.logs.join().includes(key));
});

test('no key on the Mac, or one too short, saves nothing', async (w) => {
  for (const value of ['', 'short', 'two words are not a key']) {
    w.launchKey = value;
    w.clip = 'clipboard-value-that-looks-like-a-key';
    await w.macOp('key');
    assert.equal(w.secrets.key, KEY, value);
  }
});

// ---- Talk: the words come from FluidVoice on the Mac ----
const SOUND = Buffer.from('\0\0\0\x18ftypM4A and some sound').toString('base64');

// A pretend FluidVoice on a port of its own, taking the request its source describes.
async function fluid(reply = { text: 'open the calculator' }, status = 200) {
  const got = [];
  let release = () => {};
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      got.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(body) });
      if (f.hold) await new Promise((r) => { release = r; });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const f = { got, hold: false, release: () => release(), close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
  global.__deps.voicePort = srv.address().port;
  return f;
}
const withFluid = (fn, ...a) => async (w) => { const f = await fluid(...a); try { await fn(w, f); } finally { await f.close(); } };

test('talk: the sound goes to FluidVoice and the words come back, and no job starts', withFluid(async (w, f) => {
  assert.deepEqual(await w.call('ph1', 'voice'), { ready: true });
  assert.deepEqual(await w.call('ph1', 'hear', { audio: SOUND }), { text: 'open the calculator' });
  assert.equal(f.got.length, 1);
  const [r] = f.got;
  assert.deepEqual([r.method, r.url, r.body], ['POST', '/v1/transcribe', { audioBase64: SOUND, filename: 'voice.m4a' }]);
  assert.equal(r.headers.origin, undefined, 'FluidVoice refuses a request with an Origin');
  assert.match(r.headers.host, /^127\.0\.0\.1:\d+$/);
  assert.equal(w.engine.run, null);
  assert.ok(!w.logs.join().includes('calculator') && !w.history().includes('calculator'), 'the words were kept');
}));

test('talk: the words are one plain line, 4000 characters at most', withFluid(async (w) => {
  const { text } = await w.call('ph1', 'hear', { audio: SOUND });
  assert.ok(text.startsWith('open mail now ന്‍ xx'), JSON.stringify(text.slice(0, 40)));
  assert.equal(text.length, 4000);
}, { text: `  open\nmail\u202e now\u0007 ന്\u200d ${'x'.repeat(5000)}` }));

test('talk: nothing is sent while the plugin is off', withFluid(async (w, f) => {
  await w.set({ on: false });
  await assert.rejects(w.call('ph1', 'hear', { audio: SOUND }), /Turn OpenSkydive Control on/);
  assert.deepEqual(await w.call('ph1', 'voice'), { ready: false });
  assert.equal(f.got.length, 0);
}));

test('talk: only a recording of a fair size is sent', withFluid(async (w, f) => {
  const big = Buffer.concat([Buffer.from(SOUND, 'base64'), Buffer.alloc(181000)]).toString('base64');
  for (const audio of [undefined, 5, '', 'not base64 !', Buffer.from('a text file, not a recording').toString('base64'), big]) {
    await assert.rejects(w.call('ph1', 'hear', { audio }), /recording/i, String(audio).slice(0, 20));
  }
  assert.equal(f.got.length, 0);
}));

test('talk: one at a time', withFluid(async (w, f) => {
  f.hold = true;
  const first = w.call('ph1', 'hear', { audio: SOUND });
  await until(() => f.got.length, 'the first');
  await assert.rejects(w.call('ph2', 'hear', { audio: SOUND }), /last one/);
  f.release();
  await first;
  assert.equal(f.got.length, 1);
}));

test('talk: FluidVoice not there', async (w) => {
  assert.deepEqual(await w.call('ph1', 'voice'), { ready: false });
  await assert.rejects(w.call('ph1', 'hear', { audio: SOUND }), /FluidVoice is not answering.*keyboard/);
});

test('talk: FluidVoice says no', withFluid(async (w) => {
  await assert.rejects(w.call('ph1', 'hear', { audio: SOUND }), /could not turn that into words.*keyboard/);
}, { error: 'no model' }, 400));

test('talk: a huge answer is refused', withFluid(async (w) => {
  await assert.rejects(w.call('ph1', 'hear', { audio: SOUND }), /keyboard/);
}, { text: 'x'.repeat(400000) }));

test('talk: FluidVoice is looked for on this Mac at its own port only', () => {
  const src = fs.readFileSync(path.join(SRC, 'lib/voice.js'), 'utf8');
  assert.match(src, /const PORT = 47733;/);
  assert.deepEqual([...new Set(src.match(/host: '[^']*'/g))], ["host: '127.0.0.1'"]);
}, { bare: true });

// ---- the phone's page, with a made-up document and phone ----
async function page({ record = true, speak = true, ready = true, hear = async () => ({ text: 'two plus two' }), apps = [], auto = [], picked = [], look, root } = {}) {
  const els = {};
  const el = () => ({ hidden: true, disabled: false, value: '', textContent: '', kids: [], on: {}, replaceChildren(...k) { this.kids = k; }, append(...k) { this.kids.push(...k); }, addEventListener(t, f) { this.on[t] = f; } });
  const calls = [];
  let onState, stopped, soFar;
  const phone = {
    can: (x) => (x === 'record' ? record : x === 'voice' && speak), haptic() {},
    record: (f) => new Promise((r) => { stopped = r; soFar = f; }), stopRecord: async () => { stopped({ audio: SOUND, type: 'audio/mp4' }); },
    voice: async () => 'spoken',
  };
  const TwinDesk = {
    phone, look, onState: (f) => { onState = f; },
    call: async (op, args) => {
      calls.push([op, args]);
      return op === 'voice' ? { ready } : op === 'hear' ? hear() : op === 'apps' ? apps : op === 'prefs' ? { auto, picked } : op === 'auto' ? { auto: args.on ? [args.app] : [] } : {};
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, 'ui/page.js'), 'utf8'), { TwinDesk, document: { documentElement: root, getElementById: (id) => (els[id] ||= el()), createElement: el }, setTimeout, clearTimeout, Set, String, Error });
  onState({ on: true, busy: false, job: null });
  await tick();
  const doIt = async (words) => { const t = (els.task ||= el()); t.value = words; t.on.doit(); await tick(); };
  return { doIt, soFar: (audio) => soFar({ audio, type: 'audio/aac' }), $: (id) => (els[id] ||= el()), state: (s) => onState({ on: true, busy: false, ...s }), calls, ops: () => calls.map((c) => c[0]) };
}

// An AAC ADTS frame header and some sound: what the phone sends while the person is still speaking.
const GROWING = Buffer.from('\xff\xf1\x60\x40 and some sound', 'latin1').toString('base64');

test('talk: the sound so far is read too, under its own name', withFluid(async (w, f) => {
  assert.deepEqual(await w.call('ph1', 'hear', { audio: GROWING, live: true }), { text: 'open the calculator' });
  assert.equal(f.got[0].body.filename, 'voice.aac');
  assert.equal(w.engine.run, null);
}));

test('talk: a look at the words so far is skipped when one is in hand, and the final ones wait for it', withFluid(async (w, f) => {
  f.hold = true;
  const first = w.call('ph1', 'hear', { audio: GROWING, live: true });
  await until(() => f.got.length, 'the first');
  assert.deepEqual(await w.call('ph1', 'hear', { audio: GROWING, live: true }), { text: '' });
  const last = w.call('ph1', 'hear', { audio: GROWING });
  await tick();
  assert.equal(f.got.length, 1);
  f.hold = false;
  f.release();
  await first;
  assert.deepEqual(await last, { text: 'open the calculator' });
  assert.equal(f.got.length, 2);
}));

test('page: the words show while speaking, and go once the final ones are in the box', async () => {
  const p = await page({ hear: async () => ({ text: 'two plus' }) });
  p.$('talk').onclick();
  await tick();
  p.soFar(GROWING);
  await tick();
  assert.equal(p.$('heard').textContent, 'two plus');
  assert.equal(p.$('heard').hidden, false);
  assert.equal(p.$('task').value, '', 'the box waits for the final words');
  assert.deepEqual([p.calls.at(-1)[0], p.calls.at(-1)[1].audio, p.calls.at(-1)[1].live], ['hear', GROWING, true]);
  p.$('talk').onclick();
  await tick();
  assert.equal(p.$('heard').hidden, true);
  assert.equal(p.$('task').value, 'two plus');
}, { bare: true });

test('page: Talk, then Stop, puts the words in the box and starts nothing', async () => {
  const p = await page();
  assert.equal(p.$('talk').hidden, false);
  assert.equal(p.$('voice').hidden, true);
  p.$('task').value = 'please';
  p.$('talk').onclick();
  await tick();
  assert.match(p.$('talk').textContent, /Stop/);
  assert.equal(p.$('start').disabled, true, 'Start waits for the words');
  p.$('talk').onclick();
  await tick();
  assert.equal(p.$('task').value, 'please two plus two');
  assert.equal(p.$('start').disabled, false);
  assert.equal(p.$('talk').textContent, 'Talk');
  assert.ok(!p.ops().includes('start'));
}, { bare: true });

test('page: without recording or FluidVoice the Speak button stays', async () => {
  for (const o of [{ record: false }, { ready: false }]) {
    const p = await page(o);
    assert.deepEqual([p.$('talk').hidden, p.$('voice').hidden], [true, false], JSON.stringify(o));
  }
}, { bare: true });

test('page: when the words don’t come, say so and give Speak back', async () => {
  const p = await page({ hear: async () => { throw new Error('No. Use the mic on your keyboard.'); } });
  p.$('talk').onclick();
  await tick();
  p.$('talk').onclick();
  await tick();
  assert.match(p.$('error').textContent, /keyboard/);
  assert.equal(p.$('voice').hidden, false);
  assert.equal(p.$('talk').disabled, false);
}, { bare: true });

const job = (state, o = {}) => ({ job: { state, why: '', text: '', steps: [{ name: 'click', state: 'done' }], refused: '', allowingAll: false, question: null, ...o } });

test('page: Pick opens and closes the app list, and the row names the picked apps', async () => {
  const p = await page({ apps: [{ id: 'a.calc', name: 'Calculator' }, { id: 'a.edit', name: 'TextEdit' }] });
  assert.equal(p.$('drawer').hidden, true);
  assert.equal(p.$('picked').textContent, 'None picked');
  p.$('pick').onclick();
  assert.equal(p.$('drawer').hidden, false);
  assert.equal(p.$('pick').textContent, 'Close');
  for (const row of p.$('apps').kids) { const box = row.kids[0].kids[0]; box.checked = true; box.onchange(); }
  assert.equal(p.$('picked').textContent, 'Calculator, TextEdit');
  p.$('pick').onclick();
  assert.equal(p.$('drawer').hidden, true);
  assert.equal(p.$('pick').textContent, 'Pick');
}, { bare: true });

test('page: a finished job shows the answer and the step count; Show opens the steps', async () => {
  const p = await page();
  p.state(job('done', { text: '4' }));
  assert.equal(p.$('title').textContent, 'Done');
  assert.deepEqual([p.$('new').hidden, p.$('job').hidden, p.$('again').hidden, p.$('stop').hidden], [true, false, false, true]);
  assert.equal(p.$('answer').textContent, '4');
  assert.equal(p.$('count').textContent, '1');
  assert.equal(p.$('steps').hidden, true);
  p.$('show').onclick();
  assert.equal(p.$('steps').hidden, false);
  assert.equal(p.$('show').textContent, 'Hide');
  p.$('show').onclick();
  assert.equal(p.$('steps').hidden, true);
}, { bare: true });

test('page: New job brings the form back and sends nothing; the next job shows again', async () => {
  const p = await page();
  p.state(job('done'));
  const before = p.calls.length;
  p.$('again').onclick();
  assert.deepEqual([p.$('new').hidden, p.$('job').hidden, p.$('title').textContent], [false, true, 'OpenSkydive']);
  p.state(job('done'));
  assert.equal(p.$('job').hidden, true, 'the old job stays put away');
  assert.equal(p.calls.length, before);
  p.state(job('running'));
  assert.deepEqual([p.$('new').hidden, p.$('job').hidden, p.$('steps').hidden, p.$('stop').hidden], [true, false, false, false]);
  p.state(job('stopped'));
  assert.equal(p.$('job').hidden, false);
}, { bare: true });

test('page: failed and stopped jobs say what happened', async () => {
  const p = await page();
  for (const [state, title] of [['error', 'Ended with a problem'], ['stopped', 'Stopped'], ['timeout', 'Out of time']]) {
    p.state(job(state, { why: 'The Mac was locked.' }));
    assert.equal(p.$('title').textContent, title);
    assert.equal(p.$('why').textContent, 'The Mac was locked.');
    assert.deepEqual([p.$('result').hidden, p.$('ok').hidden, p.$('bad').hidden], [false, true, false]);
  }
}, { bare: true });

test('page: the line about allowing goes away once every step is allowed', async () => {
  const p = await page();
  p.state(job('running'));
  assert.equal(p.$('sub').textContent, 'Nothing is clicked until you allow it.');
  assert.equal(p.$('sub').hidden, false);
  p.state(job('running', { allowingAll: true }));
  assert.equal(p.$('sub').hidden, true);
  assert.equal(p.$('allOn').hidden, false);
}, { bare: true });

test('page: follows the app’s light or dark and accent colour', async () => {
  const set = {}, root = { className: '', style: { setProperty: (k, v) => { set[k] = v; } } };
  await page({ root, look: { dark: true, accent: '#b5ead7' } });
  assert.equal(root.className, 'dark');
  assert.deepEqual(set, { '--accent': '#b5ead7', '--on-accent': '#10151c' });
}, { bare: true });

const CALCS = { apps: [{ id: 'a.calc', name: 'Calculator' }, { id: 'a.edit', name: 'TextEdit' }] };
const starts = (p) => p.calls.filter((c) => c[0] === 'start');

test('page: Do it with every picked app switched on starts once, and never again', async () => {
  const p = await page({ ...CALCS, picked: ['a.calc'], auto: ['a.calc'] });
  assert.equal(starts(p).length, 0, 'opening the page alone starts nothing');
  await p.doIt('add two and two');
  assert.equal(JSON.stringify(starts(p)), JSON.stringify([['start', { instruction: 'add two and two', apps: ['a.calc'] }]]));
  p.state(job('running', { auto: true }));
  p.state(job('done', { auto: true }));
  p.$('again').onclick();
  p.state({ job: null });
  await tick();
  assert.equal(starts(p).length, 1);
}, { bare: true });

test('page: Do it otherwise only fills the box', async () => {
  for (const o of [{ picked: [], auto: ['a.calc'] }, { picked: ['a.calc'], auto: [] }, { picked: ['a.calc', 'a.edit'], auto: ['a.calc'] }]) {
    const p = await page({ ...CALCS, ...o });
    await p.doIt('add');
    assert.equal(starts(p).length, 0, JSON.stringify(o));
    assert.equal(p.$('task').value, 'add');
  }
}, { bare: true });

test('page: Do it while a job runs starts nothing, then or later', async () => {
  const p = await page({ ...CALCS, picked: ['a.calc'], auto: ['a.calc'] });
  p.state(job('running'));
  await p.doIt('add');
  p.state(job('done'));
  p.state({ job: null });
  await tick();
  assert.equal(starts(p).length, 0);
}, { bare: true });

test('page: the switch is off until tapped, and only a tap tells the Mac', async () => {
  const p = await page({ ...CALCS, picked: ['a.calc'] });
  const sw = () => p.$('apps').kids[0].kids[1].kids[1];
  assert.equal(p.$('apps').kids[0].kids[1].kids[0], 'Do without asking');
  assert.equal(sw().checked, false);
  assert.equal(p.$('picked').textContent, 'Calculator');
  assert.ok(!p.ops().includes('auto') && !p.ops().includes('pick'));
  assert.equal(p.$('quiet').hidden, true);
  const box = sw();
  box.checked = true;
  box.onchange();
  await tick();
  assert.equal(JSON.stringify(p.calls.filter((c) => c[0] === 'auto')), JSON.stringify([['auto', { app: 'a.calc', on: true }]]));
  assert.equal(p.$('quiet').hidden, false);
}, { bare: true });

test('page: a job running without asking says so, keeps Stop and offers no Allow all', async () => {
  const p = await page();
  p.state(job('running', { auto: true, question: { id: 'a1', app: 'x', appId: 'x', action: 'x', warning: 'w' } }));
  assert.equal(p.$('allOn').hidden, false);
  assert.match(p.$('allOn').textContent, /without asking.*Send or Delete/i);
  assert.equal(p.$('sub').hidden, true);
  assert.equal(p.$('stop').hidden, false);
  assert.equal(p.$('all').hidden, true);
}, { bare: true });

(async () => {
  let failed = 0;
  for (const t of tests) {
    let w;
    try {
      if (!(t.o && t.o.bare)) w = await world(t.o);
      await t.fn(w);
      console.log(`ok   ${t.name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${t.name}\n     ${String(e.message).split('\n').slice(0, 6).join('\n     ')}`);
    } finally { if (w) await w.end(); }
  }
  console.log(`${tests.length - failed} of ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
