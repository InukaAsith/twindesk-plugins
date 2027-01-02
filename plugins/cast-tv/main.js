// TwinDesk plugins, Cast to TV. GPL-3.0, see LICENSE. By hardiksethi22.
// Plays a file of this computer, or a link, on a Google Cast or DLNA TV or speaker, and controls it. Nothing is on the network
// until you press Find TVs or cast something.
'use strict';

const path = require('path');
const { find, local } = require('./lib/find.js');
const { Cast, PORT } = require('./lib/cast.js');
const { Dlna } = require('./lib/dlna.js');
const { serve, typeOf } = require('./lib/serve.js');

const LOOK = 5000; // a DLNA TV is asked this often, only while its page is looked at
const IDLE = 15000;

const two = (n) => String(n).padStart(2, '0');
const time = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}`; };

// to: for the tests.
exports.activate = (ctx, { to } = {}) => {
  const tvs = new Map();
  let tv = null, file = '', link = '', ip = '', note = null, looking = null;
  let on = null; // what is cast: {tv, player, media, title}
  let asking = null, seen = 0;

  const say = (text, kind = '') => { note = text ? { kind, text } : null; ctx.ui.refresh(); };
  const where = (p) => Math.min(p.duration || Infinity, p.pos + (p.state === 'playing' && p.at ? (Date.now() - p.at) / 1000 : 0));
  const playerOf = (d, changed) => (d.kind === 'cast' ? new Cast(d, changed) : new Dlna(d));

  // ---- finding ----

  function look() {
    if (looking) return;
    let heard = 0;
    looking = find({ ms: ctx.settings().timeout * 1000, to, found: (d) => { if (!looking) return; heard++; tvs.set(d.id, d); tv ||= d; ctx.ui.refresh(); } });
    say('Looking for TVs…');
    looking.done.then((errors) => {
      looking = null;
      if (errors.length) ctx.log('looking:', errors.join(' '));
      // macOS refuses the sending itself until TwinDesk is allowed on the local network.
      if (!heard && ctx.system.os === 'mac' && errors.some((e) => /EHOSTUNREACH|EPERM|EACCES|ENETUNREACH/.test(e))) say('The Mac keeps TwinDesk off your local network. Allow it in System Settings › Privacy & Security › Local Network, then start TwinDesk again. A TV can also be added by its IP address below.', 'warn');
      else if (!heard) say('No TV answered. It has to be on, and on the same network. A Google Cast one can also be added by its IP address below.', 'warn');
      else say('');
    });
  }

  async function add() {
    const m = /^(\d+\.\d+\.\d+\.\d+)(?::(\d{1,5}))?$/.exec(ip.trim());
    if (!m || !local(m[1]) || m[2] > 65535) throw new Error('Type the TV’s address on your network, such as 192.168.1.50.');
    const d = { id: `cast:${m[0]}`, kind: 'cast', name: m[1], about: 'Google Cast', host: m[1], port: Number(m[2]) || PORT }, p = new Cast(d);
    try { await p.look(); } finally { p.close(); }
    tvs.set(d.id, d);
    tv = d;
    say(`${d.name} answered.`, 'good');
  }

  // ---- casting ----

  async function cast(what) {
    if (!tv) { say('Ready. Find a TV and press Play on it.'); return; }
    const d = tv, media = what.file ? await serve(what.file, d.host) : { url: what.link, title: titleOf(what.link), type: typeOf(new URL(what.link).pathname) || 'video/mp4', close() {} };
    const mine = { tv: d, media, title: media.title, player: null };
    mine.player = playerOf(d, (e) => changed(mine, e));
    say(`Starting on ${d.name}…`);
    try { await mine.player.load(media); } catch (e) { mine.player.close(); media.close(); say(''); throw e; }
    const was = on;
    on = mine;
    if (was) { was.media.close(); if (was.tv.id === d.id) was.player.close(); else was.player.stop().catch(() => {}); }
    say('');
    follow();
  }
  const titleOf = (url) => { const u = new URL(url); try { return path.parse(decodeURIComponent(u.pathname)).name || u.hostname; } catch { return u.hostname; } };

  // The TV says something by itself, or is gone.
  function changed(mine, e) {
    if (on !== mine) return;
    if (e) { end(); say(e.message, 'warn'); return; }
    if (!mine.player.app) { end(); mine.player.close(); say(`${mine.tv.name} does something else now.`); return; }
    ctx.ui.refresh();
  }
  function end() {
    if (!on) return null;
    const was = on;
    on = null;
    rest();
    was.media.close();
    return was;
  }
  async function stop() {
    const was = end();
    say('');
    if (was) await was.player.stop().catch(() => {}); // it may be off
  }

  // While the page is looked at: the time goes on, and a DLNA TV, which says nothing by itself, is asked.
  function rest() { if (asking) asking(); asking = null; }
  function follow() {
    if (asking || !on) return;
    asking = ctx.every(LOOK, async () => {
      if (!on || Date.now() - seen > IDLE) { rest(); return; }
      const mine = on;
      try { if (mine.tv.kind === 'dlna') await mine.player.look(); } catch (e) { if (on === mine) say(e.message, 'warn'); return; }
      if (on === mine) ctx.ui.refresh();
    });
  }

  const now = () => { if (!on) throw new Error('Nothing is cast.'); return on.player; };
  const act = (op, fn) => ctx.handle(op, async (a) => { await fn(a || {}); ctx.ui.refresh(); });
  act('find', look);
  act('ip', ({ value }) => { ip = String(value || ''); });
  act('add', add);
  act('tv', ({ id }) => { tv = tvs.get(id) || tv; });
  act('pick', async () => { const [f] = (await ctx.pickFiles()) || []; if (!f) return; file = f; link = ''; await cast({ file }); });
  act('link', ({ value }) => { link = String(value || '').trim(); if (link) file = ''; });
  act('here', async ({ id }) => {
    tv = tvs.get(id) || tv;
    if (file) return cast({ file });
    let u = null;
    try { u = new URL(link); } catch { /* not one */ }
    if (!u || !/^https?:$/.test(u.protocol)) throw new Error(link ? 'The link has to start with http:// or https://.' : 'Choose a file or type a link first.');
    return cast({ link: u.href });
  });
  act('toggle', () => { const p = now(); return p.now.state === 'paused' ? p.play() : p.pause(); });
  act('stop', stop);
  act('seek', ({ value }) => { const p = now(); return p.seek(Math.min(100, Math.max(0, Number(value) || 0)) / 100 * p.now.duration); });
  act('jump', ({ by }) => { const p = now(); return p.seek(Math.max(0, Math.min(p.now.duration || Infinity, where(p.now) + by))); });
  act('volume', ({ value }) => now().volume({ level: Math.min(100, Math.max(0, Number(value) || 0)) / 100 }));
  act('mute', ({ value }) => now().volume({ muted: value === true }));
  ctx.onStop(() => { if (looking) looking.stop(); const was = end(); if (was) was.player.close(); });

  // ---- the page ----

  const STATES = { playing: 'Playing', paused: 'Paused', busy: 'Loading', idle: 'Ended' };
  function playing() {
    const p = on.player.now, at = where(p), sound = on.tv.kind === 'cast' || on.tv.sound;
    return { title: 'Playing', rows: [
      { label: on.title, hint: `${on.tv.name} · ${STATES[p.state]}`, buttons: [
        { label: '−15 s', op: 'jump', args: { by: -15 } }, { label: p.state === 'paused' ? 'Play' : 'Pause', op: 'toggle', primary: true }, { label: '+30 s', op: 'jump', args: { by: 30 } }, { label: 'Stop', op: 'stop' } ] },
      ...(p.duration ? [{ label: 'Position', value: `${time(at)} / ${time(p.duration)}`, slider: { op: 'seek', value: Math.round(at / p.duration * 200) / 2, min: 0, max: 100, step: 0.5 } }] : []),
      ...(sound ? [{ label: 'Volume', slider: { op: 'volume', value: Math.round(p.level * 100), min: 0, max: 100, step: 1 } }, { label: 'Mute', switch: { op: 'mute', value: p.muted } }] : []),
    ] };
  }

  ctx.ui.page('main', () => {
    seen = Date.now();
    follow();
    const ready = file || link;
    return [
      ...(on ? [playing()] : []),
      { title: 'What to play', note, rows: [
        { label: file ? path.basename(file) : 'A file', hint: 'The TV plays it itself: MP4 works on nearly all, MKV and others on some', buttons: [{ label: 'Choose…', op: 'pick', primary: !ready }] },
        { label: 'Or a link', hint: 'To a video or a song itself, not to a web page', input: { op: 'link', value: link, placeholder: 'https://', max: 2000 } },
      ] },
      { title: 'TVs and speakers', rows: [
        ...[...tvs.values()].map((d) => ({ label: d.name, hint: [d.kind === 'cast' ? 'Google Cast' : 'DLNA', d.about, d.host].filter((x, i, a) => x && a.indexOf(x) === i).join(' · '), value: d === tv && !ready ? 'Chosen' : '', kind: 'good',
          buttons: [ready ? { label: 'Play here', op: 'here', args: { id: d.id }, primary: d === tv } : d !== tv && { label: 'Choose', op: 'tv', args: { id: d.id } }].filter(Boolean) })),
        { label: tvs.size ? 'Look again' : 'Find TVs on your network', button: { label: looking ? 'Looking…' : 'Find TVs', op: 'find', primary: !tvs.size } },
        { label: 'Add a Google Cast TV by its IP address', input: { op: 'ip', value: ip, placeholder: '192.168.1.50', max: 21 }, button: { label: 'Add', op: 'add' } },
        { setting: 'timeout' },
      ] },
    ];
  });
};
