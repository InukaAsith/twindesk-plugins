// TwinDesk plugins, Crossing animations. GPL-3.0, see LICENSE.
// Gives TwinDesk the frames of the picked style (styles.js) once; TwinDesk draws them itself at each crossing. No
// timers, no windows, nothing between crossings.
'use strict';

const { make } = require('./styles.js');

exports.activate = (ctx) => {
  let last = '';
  const apply = () => {
    const s = ctx.settings(), key = [s.style, s.colour, s.size, s.speed, ...(s.colour === 'custom' ? [s.main, s.second] : [])].join();
    if (key === last) return;
    ctx.crossing.set(make(s)); // null for TwinDesk's own
    last = key;
    ctx.ui.refresh();
  };
  const rows = () => {
    const why = ctx.crossing.why(), s = ctx.settings(), own = s.style === 'none';
    return {
      note: why ? { kind: 'warn', text: why } : null,
      rows: [
        { setting: 'style' }, { setting: 'colour' }, ...(s.colour === 'custom' ? [{ setting: 'main' }, { setting: 'second' }] : []), { setting: 'size' }, { setting: 'speed' },
        ...(own || why ? [] : [{ label: 'Preview', hint: 'At the edge of the screen nearest to the pointer', buttons: [{ label: 'Leaving', op: 'leaving' }, { label: 'Arriving', op: 'arriving' }] }]),
      ],
    };
  };
  ctx.handle('leaving', () => ctx.crossing.preview());
  ctx.handle('arriving', () => ctx.crossing.preview({ arriving: true }));
  ctx.ui.card('style', rows);
  ctx.onSettings(apply);
  apply();
};
