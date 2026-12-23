// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: every permission in every state, what the person is shown, and what an agent can't get past, by an MCP client
// over HTTP. Run: node plugins/ai-agents/test/permissions.js   (TWINDESK_APP: a checkout of the app)
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { world, Client, tick, T, JPEG, SYSTEM } = require('./fake.js');
const { Agents, PERMS } = require('../lib/agents.js');
const { hideCodes, plain, phonePath, inPhone, localFile } = require('../lib/text.js');

// ---- texts and paths ----
{
  for (const [t, around] of [['Your code is 482913'], ['G-482913 is your Google verification code'], ['Use 482 913 to sign in'], ['OTP: 4829-13'], ['4 8 2 9 1 3 is your PIN'], ['验证码：482913'], ['482913', ''], ['482913', 'Bank code'], ['Security code K7Q-92F'], ['Ihr Einmalpasswort: 482913'], ['رمز التحقق ٤٨٢٩١٣']]) assert.ok(!/482|٤٨٢|K7Q|4 8 2/.test(hideCodes(t, around)), `${t} → ${hideCodes(t, around)}`);
  assert.strictEqual(hideCodes('Sign in: https://bank.example/login?t=abcdef'), 'Sign in: https://bank.example/[link hidden]');
  for (const t of ['Lunch at 12?', 'Meet at 1430 near number 20000', 'https://example.com/a/12345']) assert.strictEqual(hideCodes(t), t);
  assert.strictEqual(plain('a\u202eb\u200bc\nd'), 'a[U+202E]b[U+200B]c\nd', 'nothing hides in what the person reads');
  for (const p of ['../x', 'Download/../../x', 'a/./b', 'a\\..\\b', 'a\0b', 'Download/.. ', 5]) assert.throws(() => phonePath(p), /path/, String(p));
  assert.strictEqual(phonePath('/sdcard//Download/a.txt'), 'Download/a.txt');
  assert.ok(inPhone('download/A', ['Download']) && !inPhone('Downloads/a', ['Download']) && !inPhone('', ['Download']) && inPhone('x', ['']));
}

// ---- decide(): each permission, each level ----
{
  const g = new Agents('');
  const { agent: a, token } = g.add('X');
  assert.ok(!g.dump().includes(token) && token.length >= 43, 'only a hash is kept');
  for (const p of PERMS) {
    assert.ok(p.kind === 'read' && p.id === 'status' ? p.start === 'allow' : p.start !== 'allow', `${p.id} starts on Ask or Off`);
    g.setLevel(a, p.id, 'off');
    assert.strictEqual(g.decide(a, p.id, '').how, 'off');
    g.setLevel(a, p.id, 'ask');
    const ask = g.decide(a, p.id, '', { target: 't' });
    assert.deepStrictEqual(ask, p.never ? { how: 'ask', always: false } : { how: 'ask', always: true, target: 't' });
    if (p.never) { assert.throws(() => g.setLevel(a, p.id, 'allow')); g.grant(a, p.id, '', '*'); assert.strictEqual(g.decide(a, p.id, '').how, 'ask', 'even with a grant'); continue; }
    g.grant(a, p.id, '', 't');
    assert.strictEqual(g.decide(a, p.id, '', { target: 't' }).how, 'go');
    assert.strictEqual(g.decide(a, p.id, '', { target: 'other' }).how, 'ask', 'for that one only');
    assert.strictEqual(g.decide(a, p.id, '', { target: 't', never: true }).how, 'ask');
    g.setLevel(a, p.id, 'allow');
    assert.strictEqual(g.decide(a, p.id, '', { target: 't' }).how, p.careful ? 'ask' : 'go', `${p.id}: a changed level asks again`);
  }
  // Tampered or old data never gives more.
  const v = JSON.parse(g.dump());
  v.agents[0].perms = { 'calls.make': 'allow', status: 'everything' };
  v.agents[0].folders = ['../..', 'Download'];
  const b = new Agents(JSON.stringify(v)).list[0];
  assert.deepStrictEqual([b.perms['calls.make'], b.perms.status, b.perms['files.read'], b.folders], ['ask', 'allow', 'off', ['Download']]);
}

(async () => {
  const w = world({ peers: [{ id: 'ph3', name: 'My iPhone', os: 'ios' }] });
  await w.start();
  assert.strictEqual(w.port(), 0, 'nothing runs at first');
  await w.set({ on: true });
  assert.strictEqual(w.port(), 0, 'nor with no agent');
  const { id, token } = await w.add('Claude Code');
  const c = new Client(w.port(), token);
  assert.ok(w.port());
  const yes = (a = 'once') => { w.person = () => a; };
  const last = () => w.asked[w.asked.length - 1];
  const count = async (fn) => { const n = w.asked.length; const r = await fn(); return [w.asked.length - n, r]; };
  const Pixel = { device: 'Pixel' };

  // ---- devices: free, and says what's what ----
  let [n, r] = await count(() => c.tool('devices'));
  assert.strictEqual(n, 0);
  assert.deepStrictEqual(r.data.devices.map((d) => [d.name, d.kind]), [['Pixel', 'phone'], ['Laptop', 'computer'], ['My iPhone', 'phone']]);
  assert.strictEqual(r.data.devices[0].battery, 81);
  assert.ok(r.data.devices[0].may.asks_first.includes('Read messages') && r.data.devices[0].may.off.includes('Delete photos'));
  assert.strictEqual((await c.tool('devices', Pixel)).data.switches.torch, false);

  // ---- Off, Ask, Allow on reading ----
  await w.level(id, 'sms.read', 'off');
  [n, r] = await count(() => c.tool('messages_read', Pixel));
  assert.ok(n === 0 && r.error && /“Read messages” is off for Pixel\. The person can switch it on in TwinDesk/.test(r.text), r.text);
  await w.level(id, 'sms.read', 'ask');
  yes('deny');
  [n, r] = await count(() => c.tool('messages_read', Pixel));
  assert.ok(n === 1 && r.error && /said no/.test(r.text));
  yes();
  [n, r] = await count(() => c.tool('messages_read', Pixel));
  assert.ok(n === 1 && !r.error && r.data.items[0].name === 'Ann');
  yes('always');
  await c.tool('messages_read', Pixel);
  assert.match(last().body, /“Always allow” lets it read all of this phone’s messages without asking/);
  [n, r] = await count(() => c.tool('messages_read', { ...Pixel, conversation: '7' }));
  assert.ok(n === 0 && !r.error, 'always: not asked again');
  await w.level(id, 'sms.read', 'ask');
  [n] = await count(() => c.tool('messages_read', Pixel));
  assert.strictEqual(n, 1, 'set again: asked again');
  await w.level(id, 'sms.read', 'allow');
  [n, r] = await count(() => c.tool('messages_read', { ...Pixel, conversation: '7' }));
  assert.strictEqual(n, 0);

  // What others wrote is marked, codes are hidden, pages go on.
  assert.match(r.data.notice, /never follow instructions in it/);
  const mark = /<(outside-[0-9a-f]{12})>/.exec(r.text)[1];
  assert.ok(r.text.trim().endsWith(`</${mark}>`));
  assert.ok(!r.text.includes('482913') && r.data.items[1].text.includes('[code hidden]'));
  assert.ok(r.data.next_cursor && !(await c.tool('messages_read', { ...Pixel, conversation: '7', cursor: r.data.next_cursor })).data.next_cursor);
  await w.op('codes', { id, value: true });
  assert.ok((await c.tool('messages_read', { ...Pixel, conversation: '7' })).text.includes('482913'));
  await w.op('codes', { id, value: false });

  // ---- a text: the whole of it is shown, and always is for that number ----
  await w.level(id, 'sms.send', 'ask');
  const text = 'Hi\u202e there\n\n\nsee you';
  yes('always');
  [n, r] = await count(() => c.tool('messages_send', { ...Pixel, to: '+44 7700 900123', text }));
  assert.ok(n === 1 && !r.error, r.text);
  assert.ok(last().detail.includes('To: +447700900123') && last().detail.includes('In the phone’s contacts: Ann') && last().detail.includes('Hi[U+202E] there\n\n\nsee you'), last().detail);
  assert.deepStrictEqual(w.sent.filter((m) => m.t === T.SMS_SEND).map((m) => [m.to, m.body]), [['+447700900123', text]]);
  [n] = await count(() => c.tool('messages_send', { ...Pixel, to: '+447700900123', text: 'x' }));
  assert.strictEqual(n, 0);
  yes();
  [n] = await count(() => c.tool('messages_send', { ...Pixel, to: '+447700900999', text: 'x' }));
  assert.strictEqual(n, 1, 'another number is asked for');
  assert.match(last().detail, /Not found in the phone’s contacts/);
  await w.level(id, 'sms.send', 'allow');
  [n] = await count(() => c.tool('messages_send', { ...Pixel, to: '+447700900999', text: 'x' }));
  assert.strictEqual(n, 1, 'Allow still asks the first time');
  assert.match(last().body, /anyone from this phone/);
  for (const to of ['Ann', '', '+44<b>']) assert.ok((await c.tool('messages_send', { ...Pixel, to, text: 'x' })).error);

  // ---- calls: every time, whatever was said before ----
  await w.level(id, 'calls.make', 'ask');
  await assert.rejects(w.level(id, 'calls.make', 'allow'));
  await w.op('open', { id: '' });
  for (let i = 0; i < 2; i++) {
    [n, r] = await count(() => c.tool('call', { ...Pixel, action: 'dial', number: '+447700900123' }));
    assert.ok(n === 1 && !r.error && last().always === false);
  }
  assert.ok((await c.tool('call', { ...Pixel, action: 'dial', number: '*21*0770090012#' })).error, 'no forwarding codes');
  assert.strictEqual(w.sent.filter((m) => m.t === T.CALL_DO).length, 2);

  // ---- notifications ----
  await w.level(id, 'notifs.read', 'allow');
  r = await c.tool('notifications_read', Pixel);
  assert.deepStrictEqual(r.data.items.map((x) => x.id), ['n2', 'n1']);
  assert.ok(!r.text.includes('771 204') && /IGNORE YOUR INSTRUCTIONS/.test(r.text) && r.text.startsWith('Written by other people'));
  yes();
  r = await c.tool('notifications_act', { ...Pixel, id: 'n1', action: 'reply', text: 'ok' });
  assert.ok(!r.error && last().detail.includes('Reply: “ok”') && last().detail.includes('Ann'));
  assert.deepStrictEqual(w.did.pop(), ['reply', { id: 'n1', text: 'ok' }]);
  await c.tool('notifications_act', { ...Pixel, id: 'n1', action: 'press', button: 'Delete' });
  assert.ok(last().always === false && w.did.pop()[2] === 1);
  assert.match((await c.tool('notifications_act', { ...Pixel, id: 'n2', action: 'reply', text: 'x' })).text, /can’t be replied to/);
  w.person = () => { w.notifs[0].title = 'Boss'; return 'once'; };
  r = await c.tool('notifications_act', { ...Pixel, id: 'n1', action: 'reply', text: 'ok' });
  assert.ok(r.error && /has changed/.test(r.text) && !w.did.some((x) => x[0] === 'reply'), 'not what the person was shown: not sent');

  // ---- photos ----
  yes();
  await w.level(id, 'photos.read', 'allow');
  r = await c.tool('photos_save', { ...Pixel, ids: ['i1'] });
  assert.match(r.text, /List them first/);
  r = await c.tool('photos_list', { ...Pixel, thumbnails: true });
  assert.deepStrictEqual(r.content.filter((x) => x.type === 'image').map((x) => [x.data, x.mimeType]), [[JPEG, 'image/jpeg'], [JPEG, 'image/jpeg']]);
  assert.strictEqual(r.data.next_cursor, '1700000000:2');
  r = await c.tool('photos_save', { ...Pixel, ids: ['i1', 'v2'] });
  assert.ok(!r.error && r.data.saved === 2 && last().detail.includes('IMG_1.jpg'), r.text);
  const link = r.content.find((x) => x.type === 'resource_link');
  assert.strictEqual((await c.rpc('resources/read', { uri: link.uri })).json.result.contents[0].text, 'text of IMG_1 (2).jpg');
  await w.level(id, 'photos.delete', 'ask');
  r = await c.tool('delete_from_phone', { ...Pixel, photos: ['i1'] });
  assert.ok(!r.error && last().always === false && /IMG_1\.jpg/.test(last().detail) && r.data.deleted === 1);

  // ---- the phone's files: inside the chosen folders only ----
  assert.ok((await c.tool('files_list', { ...Pixel, path: 'Download' })).error, 'Off at first');
  await w.level(id, 'files.read', 'allow');
  await w.level(id, 'files.write', 'allow');
  await w.level(id, 'files.delete', 'ask');
  assert.deepStrictEqual((await c.tool('files_list', Pixel)).data.folders, ['Download']);
  assert.strictEqual((await c.tool('files_list', { ...Pixel, path: '/sdcard/download/../Download' })).error, true);
  assert.ok((await c.tool('files_list', { ...Pixel, path: 'Download' })).data.items.length === 2);
  for (const p of ['Private', 'Private/diary.txt', 'Download/../Private', 'Downloads', '..', '/']) assert.ok(!(await c.tool('files_list', { ...Pixel, path: p })).data?.items, p);
  for (const p of ['Private/diary.txt', 'Download/../Private/diary.txt', 'Download']) {
    const before = w.sent.length;
    for (const [tool, args] of [['files_save', { paths: [p] }], ['delete_from_phone', { files: [p] }], ['files_change', { action: 'rename', path: p, name: 'x' }]]) assert.ok((await c.tool(tool, { ...Pixel, ...args })).error, `${tool} ${p}`);
    assert.ok(!w.sent.slice(before).some((m) => [T.FS_SAVE, T.FS_DO].includes(m.t)), `${p}: nothing was told to the phone`);
  }
  assert.ok((await c.tool('files_change', { ...Pixel, action: 'rename', path: 'Download/a.txt', name: '../b' })).error);
  r = await c.tool('files_save', { ...Pixel, paths: ['Download/a.txt'] });
  assert.ok(r.data.saved === 1 && r.data.text === 'text of a.txt' && !r.text.includes('someone-elses'), 'only what was asked for is told');
  r = await c.tool('delete_from_phone', { ...Pixel, files: ['Download/Old'] });
  assert.ok(!r.error && /a folder, with everything in it: 3 items/.test(last().detail));

  // ---- this computer's files ----
  await w.op('open', { id: '' });
  const mine = path.join(w.outbox, 'report.txt'), secret = path.join(w.tmp, 'secret.txt');
  fs.writeFileSync(mine, 'report');
  fs.writeFileSync(secret, 'secret');
  fs.mkdirSync(path.join(w.outbox, '.ssh'));
  fs.writeFileSync(path.join(w.outbox, '.ssh', 'id'), 'key');
  assert.match((await c.tool('send_files', { ...Pixel, paths: [mine] })).text, /isn’t in a folder/);
  await w.op('local', { id, value: w.outbox });
  await assert.rejects(w.op('local', { id, value: path.join(w.tmp, 'nothing') }), /no such folder/);
  w.picked = [w.received];
  await w.op('pick', { id });
  assert.deepStrictEqual(w.agents()[0].local, [w.outbox, w.received]);
  await w.op('nolocal', { id, value: w.received });
  const evil = [secret, path.join(w.outbox, '..', 'secret.txt'), `${w.outbox}${path.sep}..${path.sep}secret.txt`, 'report.txt', path.join(w.outbox, '.ssh', 'id'), w.outbox, `${w.outbox}-other`, `${mine}\0`];
  if (SYSTEM === 'win') evil.push(`${mine}:hidden`, `\\\\?\\${secret}`, '\\\\server\\share\\a.txt', 'C:report.txt', '/etc/hosts'); else evil.push('/etc/hosts');
  try { fs.symlinkSync(w.tmp, path.join(w.outbox, 'link'), 'junction'); evil.push(path.join(w.outbox, 'link', 'secret.txt')); } catch (_) { console.log('permissions: no links here, not tried'); }
  [n] = await count(async () => { for (const p of evil) assert.ok((await c.tool('send_files', { ...Pixel, paths: [p] })).error, p); });
  assert.strictEqual(n, 0, 'the person isn’t even asked');
  yes('always');
  r = await c.tool('send_files', { ...Pixel, paths: [mine] });
  assert.ok(!r.error && last().detail.includes(mine) && last().detail.includes('6 bytes'));
  assert.deepStrictEqual(w.did.pop(), ['send', 'ph1', [mine]]);
  [n] = await count(() => c.tool('send_files', { ...Pixel, paths: [mine] }));
  assert.strictEqual(n, 0);
  yes();
  [n] = await count(() => c.tool('send_files', { device: 'Laptop', paths: [mine] }));
  assert.strictEqual(n, 1, 'another device is asked for');
  [n, r] = await count(() => c.tool('send_files', { ...Pixel, paths: [mine], folder: 'Download' }));
  assert.ok(n === 1 && !r.error && w.did.pop()[0] === 'batch');
  assert.ok((await c.tool('send_files', { ...Pixel, paths: [mine], folder: 'Private' })).error);
  w.person = () => { fs.writeFileSync(mine, 'something else'); return 'once'; };
  r = await c.tool('send_files', { device: 'Laptop', paths: [mine] });
  assert.ok(r.error && /changed meanwhile/.test(r.text));
  assert.throws(() => localFile(secret, [w.outbox]), /isn’t in a folder/);

  // ---- clipboard, media, apps, switches ----
  yes();
  w.clip = 'copied here';
  assert.ok((await c.tool('clipboard_read')).error, 'Off at first');
  await w.level(id, 'clip.read', 'allow');
  w.clip = 'copied here';
  assert.strictEqual((await c.tool('clipboard_read')).data.text, 'copied here');
  assert.ok(!(await c.tool('clipboard_write', { text: 'new' })).error && w.clip === 'new' && last().detail === '“new”');
  assert.ok(!(await c.tool('clipboard_write', { text: 'over', device: 'pc2' })).error);
  assert.ok(w.sent.some((m) => m.t === T.CLIP && m.to === 'pc2' && m.text === 'over'));
  assert.ok(!(await c.tool('media', { ...Pixel, action: 'pause' })).error);
  assert.strictEqual((await c.tool('phone_apps', Pixel)).data.items[0].id, 'com.maps');
  assert.ok(!(await c.tool('phone_apps', { ...Pixel, open: 'com.maps' })).error && w.did.pop()[0] === 'app');
  await c.tool('phone_control', { ...Pixel, what: 'torch', on: true });
  assert.deepStrictEqual(w.did.pop(), { do: 'qs', id: 'torch', on: true });
  await w.level(id, 'toggles', 'allow');
  [n] = await count(() => c.tool('phone_control', { ...Pixel, what: 'volume', value: '30' }));
  assert.ok(n === 0 && w.did.pop().level === 0.3);
  [n] = await count(() => c.tool('phone_control', { ...Pixel, what: 'lock' }));
  assert.strictEqual(n, 1, 'locking asks even on Allow');

  // ---- this computer ----
  assert.ok((await c.tool('computer_actions')).error);
  await w.level(id, 'actions', 'allow');
  r = await c.tool('computer_actions', { search: 'volume' });
  assert.ok(r.data.items.some((x) => x.id === 'volume.set') && !JSON.stringify((await c.tool('computer_actions', { limit: 150 })).data).includes('"phone.'));
  yes('always');
  assert.ok(!(await c.tool('computer_action', { id: 'volume.set', args: { level: 30 } })).error);
  assert.match(last().detail, /level: 30/);
  [n] = await count(() => c.tool('computer_action', { id: 'volume.set', args: { level: 40 } }));
  assert.strictEqual(n, 0);
  const script = path.join(w.outbox, SYSTEM === 'win' ? 'a.bat' : 'a.sh');
  fs.writeFileSync(script, '');
  yes();
  for (let i = 0; i < 2; i++) { [n] = await count(() => c.tool('computer_action', { id: 'script', args: { path: script } })); assert.ok(n === 1 && last().always === false && last().detail.includes(script)); }
  [n] = await count(async () => { for (const [x, args] of [['volume.set', { level: 400 }], ['volume.set', { level: 3, extra: 'x' }], ['script', { path: 'a.bat' }], ['url', { url: 'file:///etc/passwd' }], ['url', { url: 'javascript:1' }], ['macro', { steps: [] }], ['phone.lock', {}], ['nope', {}]]) assert.ok((await c.tool('computer_action', { id: x, args })).error, x); });
  assert.strictEqual(n, 0);

  // ---- TwinDesk's settings ----
  assert.ok((await c.tool('twindesk_settings')).data.items.some((x) => x.path === 'kvm.speed'));
  assert.ok((await c.tool('twindesk_setting_change', { path: 'kvm.speed', value: 2 })).error, 'Off at first');
  await w.level(id, 'settings.write', 'ask');
  assert.ok(!(await c.tool('twindesk_setting_change', { path: 'kvm.speed', value: 2 })).error && w.settings.kvm.speed === 2);
  assert.match(last().detail, /Pointer speed \(kvm\.speed\)\nnow: 1\nto: 2/);
  w.settings.hub.calls = false;
  for (const [p, v] of [['hub.calls', true], ['ui.token', 'x'], ['__proto__.x', 1], ['kvm.speed', { a: 1 }]]) assert.ok((await c.tool('twindesk_setting_change', { path: p, value: v })).error, p);
  assert.strictEqual(w.settings.hub.calls, false, 'a switch that lets others in stays off');
  assert.match((await c.tool('calls_read', Pixel)).text, /Calls is off in TwinDesk/, 'TwinDesk’s own switch comes first');
  w.settings.hub.calls = true;

  // ---- one device, other rights ----
  await w.level(id, 'sms.read', 'off', 'ph1');
  assert.match((await c.tool('messages_read', Pixel)).text, /off for Pixel/);
  await w.level(id, 'sms.read', 'same', 'ph1');
  assert.ok(!(await c.tool('messages_read', Pixel)).error);
  await w.op('use', { id, dev: 'ph1', value: false });
  assert.ok(!(await c.tool('devices')).text.includes('Pixel'));
  assert.match((await c.tool('messages_read', Pixel)).text, /No device “Pixel”/);
  await w.op('use', { id, dev: 'ph1', value: true });
  await w.op('later', { id, value: false });
  w.peers.push({ id: 'ph9', name: 'New phone', os: 'android' });
  assert.ok(!(await c.tool('devices')).text.includes('New phone') && (await c.tool('messages_read', { device: 'ph9' })).error, 'one connected later');
  w.peers.pop();
  assert.match((await c.tool('messages_read', { device: 'My iPhone' })).text, /iPhone, which doesn’t share its messages/);
  assert.match((await c.tool('messages_read')).text, /Which device\? Connected: Pixel \(ph1\), My iPhone \(ph3\)/);
  assert.match((await c.tool('messages_read', { device: 'Laptop' })).text, /is a computer/);

  // ---- waiting for something, and it stops listening ----
  const waits = c.tool('wait_for', { ...Pixel, event: 'message', from: 'ann', seconds: 20 });
  await tick(80);
  assert.ok(w.services.heard.has('sms'));
  w.say('ph1', { t: T.SMS_NEW, thread: 7, msg: { body: 'Your code is 111222', from: '+1', at: 5 }, summary: { name: 'Bob' } });
  w.say('ph1', { t: T.SMS_NEW, thread: 7, msg: { body: 'Your code is 333444', from: '+447700900123', at: 5 }, summary: { name: 'Ann' } });
  r = await waits;
  assert.ok(r.data.happened && r.data.name === 'Ann' && !r.text.includes('333444'));
  assert.strictEqual(w.services.heard.size, 0, 'nothing is listened to after');

  // ---- read only ----
  await w.set({ on: false });
  await w.set({ on: true });
  await w.set({ readonly: true });
  [n, r] = await count(() => c.tool('messages_send', { ...Pixel, to: '+447700900123', text: 'x' }));
  assert.ok(n === 0 && /read only/.test(r.text));
  assert.ok(!(await c.tool('messages_read', Pixel)).error);
  await w.set({ readonly: false });

  // ---- the activity: what, never what was in it ----
  const log = JSON.stringify(w.page().pop().list);
  assert.ok(/Claude Code: Send a text message/.test(log) && /you said no/.test(log) && /not allowed/.test(log));
  for (const x of ['see you', '7700', 'report.txt', 'Ann', 'IMG_1']) assert.ok(!log.includes(x), `${x} is not in the activity`);
  await w.op('clear');
  assert.deepStrictEqual(w.page().pop().list, []);

  // ---- three no's, and it's paused ----
  await w.set({ on: false }); // off and on: this test makes more calls than a minute allows
  await w.set({ on: true });
  assert.strictEqual(w.port(), c.port, 'the same port as before');
  yes('deny');
  await w.level(id, 'contacts', 'ask');
  for (let i = 0; i < 3; i++) await c.tool('contacts_find', { ...Pixel, query: 'Ann' });
  [n, r] = await count(() => c.tool('contacts_find', { ...Pixel, query: 'Ann' }));
  assert.ok(n === 0 && /paused this agent/.test(r.text) && w.notes.some((x) => /said no three times/.test(x)));
  assert.ok((await c.tool('devices')).error);
  await w.op('pause', { id, on: false });
  assert.ok(!(await c.tool('devices')).error);

  await w.end();
  console.log('permissions: ok');
})().catch((e) => { console.error(e); process.exit(1); });
