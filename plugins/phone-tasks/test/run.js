// TwinDesk plugins. GPL-3.0, see LICENSE.
//   TWINDESK_APP=/path/to/TwinDesk node plugins/phone-tasks/test/run.js
'use strict';

const assert = require('assert/strict');
const fs = require('fs');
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
  await until(() => w.state('ph1').job.question, 'the question');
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
  assert.match(a.m.text, /Can’t tell if this is a password box/);
  w.press('ph1', a.m.i, false);
  const b = await w.step('press_key', { key: 'a' });
  assert.match(b.m.text, /types characters/);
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
  assert.equal(m.text, 'In Calculator (com.apple.calculator)\nType “12+30 ⏎ yes”');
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
  await until(() => w.state('ph1').job.question, 'the question');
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
  await until(() => w.state('ph1').job.question, 'the question');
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
  await until(() => w.state('ph1').job.question, 'the question');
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
  await until(() => w.state('ph1').job.question, 'the question');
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
  await assert.rejects(w.start(), /Turn Phone Tasks on/);
  assert.deepEqual(await w.call('ph1', 'apps'), []);
});

test('the key never goes to a phone; it is saved from the Mac’s clipboard, which is emptied', async (w) => {
  w.clip = 'new-key-abcdefghijklmnop';
  await w.macOp('key');
  assert.equal(w.secrets.key, 'new-key-abcdefghijklmnop');
  assert.equal(w.clip, '');
  w.engine.key = w.secrets.key;
  await w.open('ph1');
  await w.call('ph1', 'about');
  await w.start();
  await assert.rejects(w.call('ph1', 'key'), /no key/);
  assert.ok(!JSON.stringify(w.sent).includes('new-key-abcdefghijklmnop'));
  assert.ok(!w.logs.join().includes('new-key-abcdefghijklmnop'));
});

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
