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
// Multicolour, also when no colour is said: several, and a second colour still counts.
for (const style of Object.keys(S.STYLES)) {
  const count = (o) => new Set(Object.values(S.make({ style, ...o })).flatMap((c) => c.frames.flat().map((x) => x[1])));
  assert.deepStrictEqual(S.make({ style }), S.make({ style, colour: 'multi' }));
  assert.deepStrictEqual(clean(S.make({ style })), S.make({ style }));
  assert.ok(S.STYLES[style].multi.every((c) => count({}).has(c)) && count({}).size >= 3, `${style}: all of its colours`);
  assert.ok(count({ second: '#123456' }).has(0x123456), `${style}: and a second one`);
  assert.ok(count({ colour: '#010203', second: 'multi' }).size >= 3 && count({ colour: '#010203', second: 'multi' }).has(0x010203), `${style}: one colour with multicolour details`);
  assert.ok(count({ colour: 'blue' }).size < 6 && count({ colour: 'blue' }).has(0x2f8cff), `${style}: blue is blue`);
}
// Colours of your own: only those two (and what's between them, in confetti).
for (const style of Object.keys(S.STYLES)) {
  const a = S.make({ style, colour: '#102030', second: '#a0b0c0' });
  const used = new Set(Object.values(a).flatMap((c) => c.frames.flat().map((x) => x[1])));
  assert.deepStrictEqual(clean(a), a);
  assert.ok(used.has(0x102030) && used.has(0xa0b0c0), `${style}: both colours`);
  assert.strictEqual(used.size, style === 'confetti' ? 4 : 2, `${style}: no others`);
}

const set = [], ops = {};
let settings = { style: 'frost', colour: 'blue', size: 'normal', speed: 'normal' }, changed = null, card = null, why = '';
require('../main.js').activate({ settings: () => settings, save: (x) => { settings = { ...settings, ...x }; changed(); }, onSettings: (f) => { changed = f; }, handle: (n, f) => { ops[n] = f; }, ui: { card: (_i, f) => { card = f; }, refresh() {} },
  crossing: { set: (a) => { clean(a || S.make({ style: 'tide' })); set.push(a); }, preview: (o) => set.push(['preview', o]), why: () => why } });
assert.strictEqual(set.length, 1);
changed();
assert.strictEqual(set.length, 1, 'the same settings: not made again');
settings = { ...settings, colour: '#ff0000' };
changed();
settings = { ...settings, second: '#0000ff' };
changed();
assert.strictEqual(set.length, 3, 'a new colour: made again');
set.splice(1);
settings = { ...settings, colour: 'blue', second: 'auto', style: 'none' };
changed();
assert.strictEqual(set[1], null);
assert.strictEqual(card().rows.length, 5, 'no preview of TwinDesk’s own');
settings = { ...settings, style: 'tide' };
assert.strictEqual(card().rows.length, 6);
const pick = () => card().rows[0].pick;
assert.deepStrictEqual(pick().options.map((o) => o.value), values('style'), 'a picture of each');
const M = require(path.join(APP, 'shared/plugin-model.js'));
assert.strictEqual(M.one(card()).rows[0].pick.options.length, 9, 'TwinDesk takes them all');
const [was, blue] = [set.length, pick().options[1].image];
ops.style({ value: 'petals' });
assert.deepStrictEqual([pick().value, set.length], ['petals', was + 1], 'a click on one uses it');
settings = { ...settings, colour: 'ember' };
assert.notStrictEqual(pick().options[1].image, blue, 'in the colours picked');
settings = { ...settings, colour: 'blue' };
ops.arriving();
assert.deepStrictEqual(set.pop(), ['preview', { arriving: true }]);
why = 'off';
assert.strictEqual(card().note.text, 'off');
console.log('crossing-animations: ok');
