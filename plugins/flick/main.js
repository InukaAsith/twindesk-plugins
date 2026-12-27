// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// Tells TwinDesk which page draws the files (scene.html) and how: the page runs only while files move. No timers, no
// windows, nothing between two flicks.
'use strict';

const fs = require('fs');
const path = require('path');

const LIGHT = { ufo: '#2bff77', rocket: '#ff2a20' }; // these light up and bend the edge itself; TwinDesk draws that, under the scene

exports.activate = (ctx) => {
  let last = '';
  const apply = () => {
    const { style, colour, size, speed, much } = ctx.settings(), key = [style, colour, size, speed, much].join();
    if (key === last) return;
    ctx.flick.set(style === 'none' ? null : { html: 'scene.html', data: { style, colour, size, speed, much }, ...(LIGHT[style] ? { light: colour === 'own' ? LIGHT[style] : colour } : {}) }); // null: TwinDesk's own
    last = key;
    ctx.ui.refresh();
  };
  let list = null; // the pictures, read when the card is first looked at
  const pictures = () => (list ||= require('./twindesk-plugin.json').settings[0].options.map(({ value, label }) => {
    let image = '';
    try { image = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'pictures', value + '.png'), 'base64'); } catch (_) { /* by its name */ }
    return { value, label, image };
  }));
  const rows = () => {
    const why = ctx.flick.why(), s = ctx.settings(), own = s.style === 'none';
    return {
      note: why ? { kind: 'warn', text: why } : null,
      rows: [
        { label: 'Animation', hint: 'For this computer only', pick: { op: 'style', value: s.style, options: pictures() } },
        ...(own ? [] : [{ setting: 'colour' }, { setting: 'size' }, { setting: 'speed' }, { setting: 'much' }]),
        ...(why ? [] : [{ label: 'Preview', hint: 'At the side of the screen nearest to the pointer', buttons: [{ label: 'Sending', op: 'sending' }, { label: 'Receiving', op: 'receiving' }] }]),
      ],
    };
  };
  ctx.handle('style', ({ value }) => ctx.save({ style: value }));
  ctx.handle('sending', () => ctx.flick.preview({ leaving: true }));
  ctx.handle('receiving', () => ctx.flick.preview());
  ctx.ui.card('style', rows);
  ctx.onSettings(apply);
  apply();
};
