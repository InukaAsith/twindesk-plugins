// TwinDesk plugins, Trackpad edges. GPL-3.0, see LICENSE.
// One finger along an edge of the trackpad changes what that edge is set to. TwinDesk tells when one slides (ctx.trackpad), so
// nothing runs in between.
'use strict';

const { Slide, KINDS } = require('./lib/slide.js');
const { Level } = require('./lib/level.js');

const EDGES = ['left', 'right', 'top', 'bottom'];

exports.activate = (ctx) => {
  const level = new Level(ctx);
  let set = ctx.settings(), stop = null, slide = null, pad = null, note = '';

  const used = () => EDGES.filter((e) => KINDS[set[e]]);
  const can = () => ctx.computer.can();

  function finger(m) {
    const kind = set[m.edge];
    if (m.at === 'start') {
      if (slide) slide.end();
      slide = new Slide(ctx.computer, kind, { speed: Number(set.speed) || 1, flip: set.flip, shown: (v) => { if (set.show) level.show(m.edge, kind, v); }, failed });
    }
    if (!slide) return;
    slide.move(m.by);
    if (m.at === 'end') { slide.end(); slide = null; }
  }

  // What went wrong is said on the page, once.
  function failed(e) {
    const was = note;
    note = String((e && e.message) || e);
    if (note !== was) { ctx.log(note); ctx.ui.refresh(); }
  }

  function listen() {
    if (stop) stop();
    slide = null;
    const edges = used();
    stop = edges.length ? ctx.trackpad.edges({ edges, size: Number(set.width) || 0.06 }, finger) : null;
  }

  async function look() {
    const was = JSON.stringify(pad);
    try { pad = await ctx.trackpad.info(); } catch (e) { pad = { here: false, why: e.message }; }
    if (JSON.stringify(pad) !== was) ctx.ui.refresh();
  }

  ctx.onSettings((s) => { set = s; note = ''; listen(); ctx.ui.refresh(); });
  ctx.onStop(() => level.close());
  ctx.handle('again', look);

  ctx.ui.page('main', () => {
    if (!pad) look();
    const have = can(), lacks = [...new Set(used().map((e) => KINDS[set[e]]).filter((k) => !have[k.needs]).map((k) => k.name))];
    const say = pad && !pad.here ? { kind: 'warn', text: pad.why }
      : lacks.length ? { kind: 'warn', text: `Not on this computer: ${lacks.join(', ')}.` }
      : note ? { kind: 'bad', text: note } : null;
    return [
      { title: 'Edges', note: say, rows: [...(pad && !pad.here ? [{ label: 'Trackpad', button: { label: 'Look again', op: 'again' } }] : []), ...EDGES.map((setting) => ({ setting }))] },
      { title: 'How it feels', rows: ['width', 'speed', 'flip', 'show'].map((setting) => ({ setting })) },
    ];
  });

  listen();
};
