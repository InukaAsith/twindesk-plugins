// TwinDesk plugins, Crossing animations. GPL-3.0, see LICENSE.
// Every style, size and speed is one TwinDesk takes, and the plugin sets it once per change.
// TwinDesk's source: TWINDESK_APP, or a checkout next to this one.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const APP = [process.env.TWINDESK_APP, path.resolve(__dirname, '../../../../TwinDesk')].find((p) => p && fs.existsSync(path.join(p, 'shared/crossanim.js')));
if (!APP) { console.log('no TwinDesk source (TWINDESK_APP): not run'); process.exit(0); }
const { clean } = require(path.join(APP, 'shared/crossanim.js'));
const S = require('../styles.js');
const manifest = require('../twindesk-plugin.json');

const values = (key) => manifest.settings.find((s) => s.key === key).options.map((o) => o.value);
assert.deepStrictEqual(values('style'), ['none', ...Object.keys(S.STYLES)]);
assert.deepStrictEqual([values('colour'), values('size'), values('speed')], [S.COLOURS, S.SIZES, S.SPEEDS].map(Object.keys));
for (const style of Object.keys(S.STYLES)) for (const size of Object.keys(S.SIZES)) for (const speed of Object.keys(S.SPEEDS)) {
  const a = S.make({ style, size, speed, colour: 'ember' });
  assert.deepStrictEqual(clean(a), a, `${style} ${size} ${speed}: nothing changed or cut`);
  assert.ok(a.leave.frames.length >= 24, `${style}: smooth enough`);
}
assert.strictEqual(S.make({ style: 'none' }), null);

const set = [], ops = {};
let settings = { style: 'frost', colour: 'blue', size: 'normal', speed: 'normal' }, changed = null, card = null, why = '';
require('../main.js').activate({ settings: () => settings, onSettings: (f) => { changed = f; }, handle: (n, f) => { ops[n] = f; }, ui: { card: (_i, f) => { card = f; }, refresh() {} },
  crossing: { set: (a) => { clean(a || S.make({ style: 'tide' })); set.push(a); }, preview: (o) => set.push(['preview', o]), why: () => why } });
assert.strictEqual(set.length, 1);
changed();
assert.strictEqual(set.length, 1, 'the same settings: not made again');
settings = { ...settings, style: 'none' };
changed();
assert.strictEqual(set[1], null);
assert.strictEqual(card().rows.length, 4, 'no preview of TwinDesk’s own');
settings = { ...settings, style: 'tide' };
assert.strictEqual(card().rows.length, 5);
ops.arriving();
assert.deepStrictEqual(set.pop(), ['preview', { arriving: true }]);
why = 'off';
assert.strictEqual(card().note.text, 'off');
console.log('crossing-animations: ok');
