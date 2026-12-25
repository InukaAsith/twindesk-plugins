// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// Finding and ranking, the sum, running an entry step by step, sources that are off or fail, what is kept and what is
// let go. Run: TWINDESK_APP=<a TwinDesk checkout> node plugins/command-palette/test/palette.test.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../ui/search.js');
const { sum } = require('../ui/calc.js');
const { setup, ran, T, tick } = require('./fake.js');

const E = (t, o = {}) => S.prep({ i: o.i || t, t, kind: 'action', s: '', g: '', k: '', ...o });
const names = (l) => l.map((e) => e.t);
const NOW = 1e12;

// ---- finding ----
{
  const l = [
    E('Volume up', { g: 'Sound' }), E('Set volume', { g: 'Sound' }), E('Mute or unmute', { k: 'sound volume' }), E('Zoë Müller', { kind: 'person', k: '4915123' }), E('Łukasz Nowak', { kind: 'person' }),
    E('Clipboard sharing', { kind: 'setting' }), E('Volume', { kind: 'app' }), E('Send files to Pixel', { kind: 'device' }), E('Play or pause'), E('Straße', { kind: 'person' }), E('設定を開く', { kind: 'page' }),
  ];
  const f = (q, o) => names(S.find(l, q, { now: NOW, ...o }));
  assert.strictEqual(f('volume')[0], 'Volume', 'the whole name first');
  assert.strictEqual(f('volume').pop(), 'Mute or unmute', 'other words last');
  assert.deepStrictEqual(f('up volume'), ['Volume up'], 'words in any order');
  assert.deepStrictEqual([f('zoe muller')[0], f('ZOË')[0], f('lukasz')[0], f('strasse')[0]], ['Zoë Müller', 'Zoë Müller', 'Łukasz Nowak', 'Straße']);
  assert.strictEqual(f('設定')[0], '設定を開く');
  assert.strictEqual(f('pop')[0], 'Play or pause', 'first letters');
  assert.strictEqual(f('clpbrd')[0], 'Clipboard sharing', 'letters left out');
  assert.match(f('volmue')[0], /^Volume/, 'two swapped');
  assert.strictEqual(f('pixle files')[0], 'Send files to Pixel');
  assert.deepStrictEqual(f('xqzw'), []);
  assert.deepStrictEqual(f('@vol'), [], 'a prefix keeps its kinds only');
  assert.deepStrictEqual(f('/vol'), ['Volume']);
  assert.strictEqual(f('@').length, 3);
  assert.ok(f('#').length === 2 && !f('').length && f('volume', { max: 2 }).length === 2);
  assert.deepStrictEqual(f('(.*)'), [], 'not a pattern');
}

// ---- use: often and lately first, and pinned ----
{
  const at = (days) => NOW - days * 86400000;
  const l = [E('Lock screen'), E('Lock Pixel', { n: 6, at: at(1) }), E('Lock tablet', { n: 6, at: at(90) }), E('Locker', { fav: 1 }), E('Block', { n: 1000, at: at(0) })];
  const found = names(S.find(l, 'lock', { now: NOW }));
  assert.ok(found.indexOf('Lock Pixel') < found.indexOf('Lock tablet') && found.indexOf('Lock Pixel') < found.indexOf('Lock screen'), found.join());
  assert.strictEqual(found.pop(), 'Block', 'use never beats a much better match');
  const home = S.home(l, NOW);
  assert.deepStrictEqual(home.map((x) => [x.title, names(x.items)]), [['Pinned', ['Locker']], ['Recent', ['Block', 'Lock Pixel', 'Lock tablet']]]);
}

// ---- 3,000 entries, each key press ----
{
  const A = ['Anna', 'Björn', 'Chloé', 'Dmitri', 'Eva', 'Farid', 'Grace', 'Hiroshi', 'Ines', 'Jamal'], B = ['Lindqvist', 'Moreau', 'Nakamura', 'Okafor', 'Petrov', 'Quispe', 'Rossi', 'Schäfer', 'Torres', 'Urbánek'];
  const l = [];
  for (let i = 0; i < 3000; i++) l.push(E(`${A[i % 10]} ${B[Math.floor(i / 10) % 10]} ${i}`, { i, kind: 'person', s: `+49 151 ${1000000 + i}`, k: `${49151}${1000000 + i} call message text`, g: 'Contact' }));
  const times = [];
  for (const q of ['s', 'sc', 'schafer an', 'nakamura hiroshi 27', 'hrsh', 'nakamrua', 'zzzzqqqq', '@eva t', '1000123', 'call message']) for (let k = 0; k < 20; k++) { const t = process.hrtime.bigint(); S.find(l, q); times.push([Number(process.hrtime.bigint() - t) / 1e6, q]); }
  times.sort((a, b) => a[0] - b[0]);
  const mid = times[times.length >> 1][0], p95 = times[Math.floor(times.length * 0.95)];
  console.log(`3,000 entries: median ${mid.toFixed(2)} ms, 95% under ${p95[0].toFixed(2)} ms, slowest ${times[times.length - 1][0].toFixed(2)} ms (${times[times.length - 1][1]})`);
  assert.ok(p95[0] < 10, `${p95[0]} ms for ${p95[1]}`);
}

// ---- the sum ----
assert.deepStrictEqual(['2*(3+4)', '=1.5 + 1,5', '1,000/8', '2^3^2', '-2^2', '20% * 50', '6×7', '0.1+0.2', '10 - -4'].map(sum), ['14', '3', '125', '512', '-4', '10', '42', '0.3', '14']);
assert.deepStrictEqual(['', '42', '-5', '2+', '(2', '1/0', '2 2+1', 'alert(1)', '1..2+3', '2**3', `${'('.repeat(150)}1+1`].map(sum), Array(11).fill(''));

(async () => {
  const w = setup();
  const start = () => { const r = w.host.run('command-palette'); assert.deepStrictEqual(r, { ok: true }, w.logs.join('\n')); };
  start();
  const live = () => w.host.live.get('command-palette');

  // ---- closed: the shortcut and nothing else ----
  assert.deepStrictEqual([[...w.keys.keys()], live().timers.size, w.windows.length, w.sent.length, w.services.heard.size], [['Control+Alt+Enter'], 0, 0, 0, 0]);

  const press = () => [...w.keys.values()][0]();
  let n = 0;
  let got = new Map();
  const take = (m) => { if (!m || m.do === 'clear') return; if (m.do === 'open') { got = new Map(); n = m.n; got.failed = []; } for (const e of m.entries) got.set(e.i, e); got.failed = m.failed; };
  const open = async () => {
    const seen = w.windows.length ? w.windows.at(-1).got.length : 0;
    press();
    const x = w.windows.at(-1);
    if (!x.met) { x.met = true; take(await w.call('ready')); }
    let at = x.got.length < seen ? 0 : seen;
    const read = () => { x.got.slice(at).forEach(take); at = x.got.length; };
    if (w.quiet) return x;
    read();
    await w.call('typed', { n });
    await tick();
    read();
    return x;
  };
  const find = (t, kind) => { const e = [...got.values()].find((x) => x.t === t && (!kind || x.kind === kind)); assert.ok(e, `no entry "${t}"`); return e; };
  const next = (e, a = {}) => w.call('next', { n, i: e.i, op: 0, ...a });
  const opOf = (e, label) => { const i = e.ops.findIndex((o) => o.label === label); assert.ok(i >= 0, `${e.t}: no ${label}: ${e.ops.map((o) => o.label)}`); return i; };
  // Says yes to the question, once it may be.
  const yes = async (e, a = {}) => { const q = await next(e, a); assert.ok(q.ask && q.token, JSON.stringify(q)); await tick(320); return [q.ask, await next(e, { ...a, token: q.token })]; };

  w.quiet = true;
  let win = await open();
  await tick();
  assert.ok(!w.sent.some((m) => m.t === T.CONTACTS), 'the phone is not asked before something is typed');
  w.quiet = false;
  await w.call('typed', { n });
  await tick();
  win.got.forEach(take);
  assert.ok(win.o.html === 'ui/palette.html' && win.o.center && win.o.onTop && win.o.frame === false);
  const kinds = new Set([...got.values()].map((e) => e.kind));
  assert.deepStrictEqual([...kinds].sort(), ['action', 'app', 'clip', 'device', 'layout', 'notif', 'page', 'person', 'program', 'setting']);
  assert.deepStrictEqual(got.failed, []);
  assert.ok(![...got.values()].some((e) => e.t === 'Terminal' && e.kind === 'page'), 'a module that is off has no page');
  assert.ok(!/550 ?0100.*function|"run"/.test(JSON.stringify([...got.values()])), 'the window gets text only');
  assert.ok(!got.size || JSON.stringify([...got.values()]).length < 400000);

  // ---- step by step ----
  const level = find('Set volume');
  let r = await next(level);
  assert.deepStrictEqual([r.step.key, r.step.type, r.step.hint], ['level', 'number', '0 to 100']);
  r = await next(level, { vals: { level: '130' } });
  assert.strictEqual(r.error, 'A number from 0 to 100');
  assert.deepStrictEqual(await next(level, { vals: { level: '30' } }), { done: true });
  assert.ok(win.visible === true, 'the window empties itself, then goes');
  await tick(60);
  assert.strictEqual(win.visible, false);
  assert.deepStrictEqual([win.got.at(-1), w.did.length], [{ do: 'clear' }, 0], 'run once the app in front is back');
  await tick(150);
  assert.deepStrictEqual(w.did.pop(), ['volume', { level: 0.3 }]);
  await assert.rejects(next(level), /closed/);

  // Two things: which phone is settled by itself, then the title (may be empty) and the text; then it asks.
  await open();
  const show = find('Show a notification on the phone');
  r = await next(show);
  assert.deepStrictEqual([r.step.key, r.vals], ['title', { device: 'phone1' }]);
  r = await next(show, { vals: { ...r.vals, title: '' } });
  assert.strictEqual(r.step.key, 'text');
  assert.strictEqual((await next(show, { vals: { ...r.vals, text: ' ' } })).error, 'Type something first');
  let [ask, end] = await yes(show, { vals: { device: 'phone1', title: '', text: 'Hi' } });
  assert.ok(ask.text === 'Hi' && end.done && w.sent.pop().body === 'Hi');
  // An app from the list, and nothing that isn't on it.
  await open();
  const app = find('Open app');
  r = await next(app);
  assert.deepStrictEqual(r.step.options.map((o) => o.label), ['Editor', 'Browser']);
  assert.match((await next(app, { vals: { id: '/bin/sh' } })).error, /from the list/);
  assert.strictEqual((await next(find('Keyboard shortcut'), { vals: { combo: 'Ctrl+K;rm' } })).error, 'Press a shortcut');
  assert.match((await next(find('Run script'), { vals: { path: 'evil.cmd' } })).error, /full path/);

  // ---- a contact: which number, what to say, then Send ----
  const zoe = find('Zoë Müller', 'person');
  assert.deepStrictEqual(zoe.ops.map((o) => o.label), ['Message', 'Call']);
  r = await next(zoe);
  assert.deepStrictEqual(r.step.options.map((o) => o.value), ['+49 151 2345', '030 1234']);
  const vals = { to: '030 1234', text: 'On my way' };
  r = await next(zoe, { vals });
  assert.deepStrictEqual(r.ask, { title: 'Send to Zoë Müller, 030 1234?', text: 'On my way', yes: 'Send', danger: false });
  const texts = () => w.sent.filter((m) => m.t === T.SMS_SEND).length;
  assert.ok((await next(zoe, { vals, token: r.token })).ask, 'a yes at once is not one');
  assert.ok((await next(zoe, { vals, token: 'made up' })).ask);
  r = await next(zoe, { vals });
  await tick(320);
  assert.ok((await next(zoe, { vals: { ...vals, text: 'Something else' }, token: r.token })).ask, 'a yes is for what was shown');
  assert.strictEqual(texts(), 0);
  w.smsFails = true;
  await assert.rejects(yes(zoe, { vals }), /No signal/);
  assert.ok(win.visible, 'it stays when it could not');
  w.smsFails = false;
  [, end] = await yes(zoe, { vals });
  assert.ok(end.done && texts() === 2 && w.sent.at(-1).body === 'On my way' && w.sent.at(-1).to === '030 1234');
  await open();
  const ann = find('Ann Lee', 'person');
  assert.ok(find('Zoë Müller', 'person').n === 1);
  [ask, end] = await yes(ann, { op: opOf(ann, 'Call') });
  assert.ok(ask.title === 'Call Ann Lee?' && end.done && w.sent.at(-1).number === '5550100');

  // ---- notifications ----
  await open();
  const lunch = find('Ann Lee', 'notif');
  assert.deepStrictEqual([lunch.ops.map((o) => o.label), lunch.keep], [['Reply', 'Archive', 'Dismiss'], 0]);
  assert.ok((await next(lunch, { op: 1 })).ask.danger);
  await yes(lunch, { vals: { text: 'Yes' } });
  assert.deepStrictEqual(w.did.pop(), ['reply', 'n1', 'Yes']);
  await open();
  assert.ok((await next(find('Bank', 'notif'))).done);
  assert.deepStrictEqual(w.did.pop(), ['copied', '482913']);

  // ---- settings: the palette stays and says so ----
  await open();
  r = await next(find('Clipboard sharing', 'setting'));
  assert.ok(r.stay && r.note === 'Clipboard sharing: Off' && r.entry.v === 'Off' && w.app.clipboard.enabled === false);
  const calls = find('Calls', 'setting');
  assert.ok((await next(calls)).ask.danger, 'what only the person can switch on again');
  const locked = find('Receive what is copied there', 'setting');
  assert.ok(locked.off && (await next(locked)).done);
  await tick(230);
  assert.deepStrictEqual(w.did.pop(), ['page', 'clipboard'], 'it opens its page instead');
  await open();
  r = await next(find('Keep files to send', 'setting'));
  assert.deepStrictEqual(r.step.options.map((o) => o.label), ['Don’t keep', '1 hour', '1 day', '1 week']);
  assert.strictEqual((await next(find('Keep files to send', 'setting'), { vals: { v: 168 } })).entry.v, '1 week');

  // ---- files: only what the person picked ----
  const files = find('Send files to Pixel');
  r = await next(files);
  assert.strictEqual(r.step.type, 'paths');
  assert.match((await next(files, { vals: { paths: ['C:\\secret'] } })).error, /No files/);
  w.picks = [path.resolve('/a/one.txt'), path.resolve('/a/two.txt')];
  const pick = await w.call('pick', { n });
  assert.deepStrictEqual(pick, { pick: 0, count: 2 });
  [ask] = await yes(files, { vals: { paths: 0 } });
  assert.strictEqual(ask.title, 'Send 2 files to Pixel?');
  assert.deepStrictEqual(w.did.pop(), ['files', w.picks]);

  // ---- this computer's apps, media, volume ----
  await open();
  const editor = find('Editor', 'program');
  assert.ok((await next(editor)).done);
  await tick(230);
  assert.deepStrictEqual(w.did.pop(), ['launch', 'editor']);
  await open();
  assert.strictEqual(find('Set volume').level, 'volume', '"volume 40" finds it');
  r = await next(find('Volume up'));
  assert.ok(r.stay && !r.step, 'nothing asked, and it stays for the next Enter');
  assert.deepStrictEqual(w.did.pop(), ['volume', { level: 0.56 }]);
  assert.ok((await next(find('Next track on Pixel'))).stay);
  assert.deepStrictEqual([w.sent.at(-1).t, w.sent.at(-1).a], [T.PHONE_MEDIA_CTL, 'next']);
  w.app.audio.phoneMedia = false;
  await assert.rejects(next(find('Next track on Pixel')), /off in TwinDesk/);
  w.app.audio.phoneMedia = true;
  await w.call('hide');

  // ---- power: always asked; the window in front; copies ----
  await open();
  const off = find('Shut down');
  assert.ok((await next(off)).ask.danger);
  assert.ok((await next(off, { token: 'made up' })).ask);
  assert.deepStrictEqual(ran, [], 'nothing without a yes');
  await yes(off);
  assert.ok(ran.length === 1 && /System32.shutdown\.exe$/.test(ran[0][0]) && ran[0][1].join(' ') === '/s /t 0', 'and never forced');
  {
    const { of } = require('../lib/power.js');
    assert.deepStrictEqual(['win', 'mac', 'linux'].map((s) => of(s).map((p) => p.id).join(' ')), ['restart shutdown signout hibernate', 'restart shutdown signout', 'restart shutdown hibernate']);
  }
  await open();
  const top = (q) => S.find([...got.values()].map((e) => S.prep({ ...e })), q).slice(0, 3).map((e) => e.t);
  assert.deepStrictEqual([top('reboot')[0], top('power off')[0], top('snap left')[0]], ['Restart', 'Shut down', 'Left half']);
  assert.ok(find('Close window').ops.length && (await next(find('Close window'))).ask.danger);
  const copy = find('copied words', 'clip');
  assert.deepStrictEqual(copy.ops.map((o) => o.label), ['Copy again', 'Paste it in the app before']);
  {
    const { Deck } = require(path.join(process.env.TWINDESK_APP, 'shared/deck.js'));
    const { _press } = Deck.prototype;
    const pressed = [];
    Deck.prototype._press = (codes) => { pressed.push(codes.at(-1)); };
    try {
      assert.ok((await next(copy, { op: 1 })).done);
      await tick(500);
    } finally { Deck.prototype._press = _press; }
    assert.deepStrictEqual(w.did.pop(), ['copyHistory', 0]);
    assert.deepStrictEqual(pressed, ['KeyV'], 'pasted once the palette is out of the way');
  }
  await w.call('hide');

  // ---- screenshots, downloads: the newest first ----
  assert.deepStrictEqual(['screenshots', 'screenshot', 'Downloads invoice', '?download', 'screenshare', 'my downloads'].map((q) => { const r1 = S.recent(q); return r1 && [r1.what, r1.rest, r1.many].join('|'); }),
    ['screenshots||true', 'screenshots||false', 'downloads|invoice|true', 'downloads||false', null, null]);
  {
    const home = path.join(w.dir, 'home2');
    const put = (f, days) => { fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true }); fs.writeFileSync(path.join(home, f), ''); fs.utimesSync(path.join(home, f), 1e9 - days * 86400, 1e9 - days * 86400); };
    put('Downloads/old invoice.pdf', 9); put('Downloads/new.zip', 1); put('Downloads/half.crdownload', 0); put('Pictures/Screenshots/a.png', 3); put('Desktop/Screenshot 2.png', 2); put('Desktop/letter.txt', 0);
    const { Files } = require('../lib/files.js');
    const f = new Files({ home });
    assert.deepStrictEqual((await f.recent('downloads')).map((x) => x.name), ['new.zip', 'old invoice.pdf']);
    assert.deepStrictEqual((await f.recent('downloads', 'invoice')).map((x) => x.name), ['old invoice.pdf']);
    assert.deepStrictEqual((await f.recent('screenshots')).map((x) => x.name), ['Screenshot 2.png', 'a.png']);
    assert.strictEqual(f.settled, null, 'only those folders');
    const homedir = os.homedir;
    os.homedir = () => home;
    try {
      const x = await open();
      const from = x.got.length;
      await w.call('files', { n, q: '', what: 'downloads' });
      await tick();
      x.got.slice(from).forEach(take);
      const e = find('new.zip', 'file');
      assert.ok(e.g === 'Download' && e.what === 'downloads' && e.when > find('old invoice.pdf', 'file').when);
      await w.call('hide');
    } finally { os.homedir = homedir; }
  }

  // ---- files: by name, only while it is open ----
  {
    const home = path.join(w.dir, 'home');
    for (const d of ['Documents/Tax', 'node_modules/tax', '.secret', 'AppData/tax']) fs.mkdirSync(path.join(home, d), { recursive: true });
    for (const f of ['Documents/Tax/Tax return 2026.pdf', 'Documents/Résumé.docx', 'setup tax.exe', '.secret/tax.txt', 'node_modules/tax/tax.js', 'AppData/tax/tax.log']) fs.writeFileSync(path.join(home, f), '');
    const { Files } = require('../lib/files.js');
    const f = new Files({ home });
    assert.strictEqual(f.settled, null, 'nothing is read before a search');
    assert.deepStrictEqual((await f.find('tax')).map((x) => x.name).sort(), ['Tax', 'Tax return 2026.pdf', 'setup tax.exe'], 'no hidden folder, no other app’s');
    assert.deepStrictEqual((await f.find('return tax')).map((x) => x.name), ['Tax return 2026.pdf']);
    assert.deepStrictEqual((await f.find('resume')).map((x) => x.name), ['Résumé.docx']);
    f.stop();
    assert.deepStrictEqual([f.names.length, await f.find('tax')], [0, []]);

    const homedir = os.homedir;
    os.homedir = () => home;
    try {
      const x = await open();
      const from = x.got.length;
      await w.call('files', { n, q: 'tax' });
      await tick();
      x.got.slice(from).forEach(take);
      const pdf = find('Tax return 2026.pdf', 'file');
      assert.deepStrictEqual([pdf.keep, pdf.ops.map((o) => o.label)], [0, ['Open', 'Open the folder it is in', 'Send to Pixel', 'Copy its path']]);
      assert.ok((await next(find('setup tax.exe', 'file'))).ask.danger, 'a program is asked about');
      assert.ok((await next(pdf, { op: 2 })).ask, 'and so is sending');
      const count = x.got.length;
      await w.call('files', { n, q: 'tax' });
      await tick();
      assert.strictEqual(x.got.length, count, 'the same files are not sent twice');
      assert.ok((await next(pdf)).done);
      await tick(230);
      assert.deepStrictEqual(w.did.pop(), ['open', path.join(home, 'Documents/Tax/Tax return 2026.pdf')]);
      await assert.rejects(w.call('files', { n, q: 'tax' }), /closed/);
      w.host.setSettings('command-palette', { files: false });
      const y = await open();
      const was = y.got.length;
      await w.call('files', { n, q: 'tax' });
      await tick();
      assert.strictEqual(y.got.length, was, 'off: not looked for');
      await w.call('hide');
      w.host.setSettings('command-palette', { files: true });
    } finally { os.homedir = homedir; }
  }

  // ---- layouts, devices ----
  await open();
  await next(find('The other computer is above'));
  assert.strictEqual(w.app.kvm.pcSide, 'bottom'); // on Windows: where this one is, seen from the other
  await open();
  await next(find('Connect to Old Mac'));
  assert.deepStrictEqual(w.did.pop(), ['connect']);
  await open();
  assert.ok(find('Ring Pixel').ops.some((o) => o.label === 'Lock Pixel'), 'Tab: the rest of that device');
  await next(find('Open Pixel’s screen'));
  await tick(230);
  assert.deepStrictEqual(w.did.pop(), ['screen']);

  // ---- what is kept: no name, number, app or message ----
  await open();
  await w.call('pin', { n, i: find('Maps', 'app').i, on: true });
  assert.ok(find('Set volume').n === 1);
  const kept = fs.readFileSync(w.file, 'utf8');
  for (const s of ['Zo', 'Ann', '555', 'Maps', 'com.maps', 'Pixel', 'phone1', 'n1', 'Lunch', '482913', 'On my way']) assert.ok(!kept.includes(s), `${s} is on disk`);
  await w.call('clear');
  await w.call('hide');
  await open();
  assert.ok(!find('Set volume').n && find('Maps', 'app').fav === 1, 'cleared, and pins stay');

  // ---- losing the focus closes it; unused, its window goes ----
  win = w.windows.at(-1);
  win.emit('blur');
  await tick(60);
  assert.ok(!win.visible && win.got.at(-1).do === 'clear' && live().timers.size === 1);
  await assert.rejects(w.call('next', { n, i: 1, op: 0 }), /closed/);
  await tick(20);
  assert.strictEqual(w.windows.length, 1, 'one window all along');
  press(); press();
  await tick(60);
  assert.ok(!win.visible && live().timers.size === 1, 'the shortcut again closes it');

  // ---- sources that are off, and ones that fail ----
  w.host.setSettings('command-palette', { people: false, notifs: false, clips: true });
  w.sent.length = 0;
  await open();
  assert.ok(![...got.values()].some((e) => ['person', 'notif'].includes(e.kind)) && !w.sent.some((m) => m.t === T.CONTACTS), 'not even asked for');
  await next(find('copied words', 'clip'));
  assert.deepStrictEqual(w.did.pop(), ['copyHistory', 0]);
  w.host.setSettings('command-palette', { people: true, notifs: true });
  w.app.hub.calls = false;
  w.app.notifs.receive = false;
  await open();
  assert.deepStrictEqual(got.failed.map((f) => `${f.label}: ${f.why}`).sort(), ['Contacts: Calls is off in TwinDesk', 'Notifications: Notifications is off in TwinDesk']);
  assert.ok(find('Set volume') && find('Maps', 'app'), 'the rest is there');
  await w.call('hide');
  w.app.hub.calls = true;
  w.silent.add(T.CONTACTS); // a phone that doesn't answer
  const t0 = Date.now();
  await open();
  assert.ok(find('Set volume') && Date.now() - t0 < 500, 'nothing waits for it');
  await w.call('hide');

  // ---- its size, and the shortcut ----
  w.host.setSettings('command-palette', { size: 'large' });
  await open();
  assert.ok(w.windows.length === 2 && w.windows[0].gone && w.windows[1].o.width === 840);
  await w.call('hide');
  w.taken = 'Alt+Space';
  await w.call('shortcut', { value: 'Alt+Space' });
  let g = w.host.surface('command-palette', 'page', 'main').cards[0];
  assert.match(g.note.text, /Alt\+Space doesn’t work: Another app uses it/);
  assert.strictEqual(w.keys.size, 0);
  await w.call('default');
  g = w.host.surface('command-palette', 'page', 'main').cards[0];
  assert.ok(!g.note && w.keys.has('Control+Alt+Enter'));
  assert.strictEqual(w.host.surface('command-palette', 'page', 'main').cards[1].rows.filter((x) => x.switch).length, 9);

  // ---- off: nothing of it stays ----
  w.host.stop('command-palette');
  assert.deepStrictEqual([w.keys.size, w.services.commands.size], [0, 0]);
  fs.writeFileSync(w.file, '{"pins": 5, "used": {"a": "x"}, "layouts": [null]');
  start(); // a broken file is a new one
  w.done();

  // ---- Multi-device ----
  {
    const m = setup({ mesh: true });
    assert.ok(m.host.run('command-palette').ok);
    [...m.keys.values()][0]();
    const x = await m.call('ready');
    const of = (t) => x.entries.find((e) => e.t === t) || assert.fail(t);
    await m.call('next', { n: x.n, i: of('Save this layout of devices…').i, op: 0, vals: { name: 'Desk' } });
    [...m.keys.values()][0]();
    const y = m.windows[0].got.at(-1);
    const desk = y.entries.find((e) => e.t === 'Layout: Desk');
    await m.call('next', { n: y.n, i: desk.i, op: 0 });
    assert.deepStrictEqual(m.did.pop(), ['layout', { cells: [{ id: 'self', x: 0, y: 0 }, { id: 'pc2', x: 1, y: 0 }] }]);
    [...m.keys.values()][0]();
    const z = m.windows[0].got.at(-1);
    await m.call('next', { n: z.n, i: z.entries.find((e) => e.t === 'Move keyboard and mouse to Studio').i, op: 0 });
    await tick(230);
    assert.deepStrictEqual(m.did.pop(), ['jump', 'pc2']);
    m.done();
  }

  // ---- Wayland: no shortcut, but a command for the system's own ----
  {
    const was = process.env.XDG_SESSION_TYPE;
    process.env.XDG_SESSION_TYPE = 'wayland';
    const m = setup({ system: 'linux' });
    assert.ok(m.host.run('command-palette').ok);
    const c = m.host.surface('command-palette', 'page', 'main').cards[0];
    assert.ok(/Wayland/.test(c.note.text) && !c.rows.some((x) => x.keys) && /--plugin=command-palette\/open/.test(c.rows[0].hint));
    m.services.runCommand('command-palette/open');
    assert.strictEqual(m.windows.length, 1);
    m.done();
    if (was === undefined) delete process.env.XDG_SESSION_TYPE; else process.env.XDG_SESSION_TYPE = was;
  }
  console.log('command-palette: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 50));
