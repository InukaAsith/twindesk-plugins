// TwinDesk plugins. GPL-3.0, see LICENSE.
// How a command line is read, and the values of settings. node test/args.js
'use strict';

const assert = require('assert');
const A = require('../cli/args.js');
const C = require('../cli/commands.js');

const p = (...a) => A.parse(a);
assert.deepStrictEqual(p('layout', 'set', 'My PC', 'left', '--offset', '-40', '--json'), { name: 'layout', args: ['set', 'My PC', 'left'], opts: { offset: '-40', json: true } });
assert.deepStrictEqual(p('--json', 'status').opts, { json: true }, 'before the command too');
assert.deepStrictEqual(p('send', 'a b.txt', '--to=The "Mac"').opts, { to: 'The "Mac"' });
assert.deepStrictEqual(p('clipboard', 'set', '--', '--json', '-x').args, ['set', '--json', '-x'], 'after -- all is text');
assert.deepStrictEqual(p('clipboard', 'set', '-').args, ['set', '-']);
assert.deepStrictEqual(p('settings', 'set', 'kvm.speed', '-1').args, ['set', 'kvm.speed', '-1'], 'a number isn’t an option');
assert.deepStrictEqual(p('notify', '', 'x').args, ['', 'x']);
assert.strictEqual(p().name, 'help');
assert.strictEqual(p('--version').name, 'version');
assert.strictEqual(p('phone', 'ring', '-d', 'Pixel').opts.device, 'Pixel');
for (const bad of [['nope'], ['__proto__'], ['constructor'], ['status', '--nope'], ['status', '--constructor'], ['status', '--json=1'], ['send', 'x', '--to'], ['send', 'x', '--to', '--json'], ['status', '--json', '--json'], ['status', '-x'], ['--device', 'x', 'phone'], ['status', '--device', 'x']])
  assert.throws(() => p(...bad), A.Usage, bad.join(' '));
for (const n of Object.keys(A.COMMANDS)) { assert.ok(A.help(n).includes(`twindesk ${n}`)); assert.ok(n === 'completion' || n === 'help' || n === 'doctor' || C.RUN[n], n); }
assert.throws(() => A.help('__proto__'), A.Usage);

const sw = { path: 'a.b', type: 'switch' }, num = { path: 'a.b', type: 'number', min: 0, max: 1 }, sel = { path: 'a.b', type: 'select', options: ['', 'Alt', 24] }, col = { path: 'a.b', type: 'color' };
assert.deepStrictEqual([C.valueOf(sw, 'ON'), C.valueOf(sw, 'no'), C.valueOf(num, '50%'), C.valueOf(num, '.5'), C.valueOf(sel, 'none'), C.valueOf(sel, 'alt'), C.valueOf(sel, '24'), C.valueOf(col, '#AABBCC'), C.valueOf(col, 'none')], [true, false, 0.5, 0.5, '', 'Alt', 24, '#aabbcc', '']);
for (const [s, v] of [[sw, '2'], [sw, ''], [num, '2'], [num, '0x1'], [num, ''], [num, 'Infinity'], [num, '1e-1'], [sel, 'toString'], [col, 'red']]) assert.throws(() => C.valueOf(s, v), (e) => e.exit === 2, `${s.type} ${v}`);

// Nothing a device calls itself moves the cursor or colours the terminal.
assert.strictEqual(C.table([['a\u001b[31mred\r\n', 'x'], ['\u202eabc', 'y']]), 'a [31mred    x\n abc         y');
console.log('args: ok');
