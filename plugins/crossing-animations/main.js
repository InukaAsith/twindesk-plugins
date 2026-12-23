// TwinDesk plugins, Crossing animations. GPL-3.0, see LICENSE.
// Gives TwinDesk the frames of the picked style (styles.js) once; TwinDesk draws them itself at each crossing. No
// timers, no windows, nothing between crossings.
'use strict';

const { make, picture, STYLES } = require('./styles.js');

exports.activate = (ctx) => {
  let last = '';
  const apply = () => {
    const s = ctx.settings(), key = [s.style, s.colour, s.second, s.size, s.speed].join();
    if (key === last) return;
    ctx.crossing.set(make(s)); // null for TwinDesk's own
    last = key;
    ctx.ui.refresh();
  };
  // Every animation as a picture, in the colours picked: made when the card is looked at and those changed.
  let drawn = '', list = [];
  const pictures = (s) => {
    const key = [s.colour, s.second].join();
    if (key !== drawn) { list = [['none', 'TwinDesk’s own'], ...Object.entries(STYLES).map(([id, x]) => [id, x.name])].map(([value, label]) => ({ value, label, image: picture(value, s) })); drawn = key; }
    return list;
  };
  const rows = () => {
    const why = ctx.crossing.why(), s = ctx.settings(), own = s.style === 'none';
    return {
      note: why ? { kind: 'warn', text: why } : null,
      rows: [
        { label: 'Animation', hint: 'For this computer only', pick: { op: 'style', value: s.style, options: pictures(s) } },
        { setting: 'colour' }, { setting: 'second' }, { setting: 'size' }, { setting: 'speed' },
        ...(own || why ? [] : [{ label: 'Preview', hint: 'At the edge of the screen nearest to the pointer', buttons: [{ label: 'Leaving', op: 'leaving' }, { label: 'Arriving', op: 'arriving' }] }]),
      ],
    };
  };
  ctx.handle('style', ({ value }) => ctx.save({ style: value }));
  ctx.handle('leaving', () => ctx.crossing.preview());
  ctx.handle('arriving', () => ctx.crossing.preview({ arriving: true }));
  ctx.ui.card('style', rows);
  ctx.onSettings(apply);
  apply();
};
