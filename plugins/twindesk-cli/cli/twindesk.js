#!/usr/bin/env node
// TwinDesk plugins. GPL-3.0, see LICENSE.
// The twindesk command. It runs in TwinDesk's own program as plain Node (ELECTRON_RUN_AS_NODE: no window, no Chromium),
// started by the file install.js wrote. It asks the running TwinDesk (client.js), or without one works on its settings
// files (offline.js).
'use strict';

const fs = require('fs');
const path = require('path');
const A = require('./args.js');

const PLUGIN = path.dirname(__dirname);
const USER = path.resolve(PLUGIN, '..', '..'); // <profile>/plugins/twindesk-cli
const DIR = path.join(USER, 'plugin-data', 'twindesk-cli');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const need = (why, exit = 3) => Object.assign(new Error(why), { exit });

const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
const isOn = () => { const p = json(path.join(USER, 'plugins.json')); const me = p && p.installed && p.installed['twindesk-cli']; return !me || me.on !== false; };

// TwinDesk's own code: where the app said it is, else beside the program this runs in (an AppImage mounts elsewhere each time).
function appOf(info) {
  const here = [info.app, process.resourcesPath && path.join(process.resourcesPath, 'app.asar'), process.resourcesPath && path.join(process.resourcesPath, 'app')];
  return here.find((d) => d && fs.existsSync(path.join(d, 'shared', 'plugin-control.js'))) || '';
}

async function online(secs) {
  const C = require('./client.js');
  const end = Date.now() + secs * 1000;
  for (;;) {
    const c = await C.open(DIR);
    if (c || Date.now() >= end) return c && Object.assign(c, { mode: 'app', batch: (fn) => fn() });
    await pause(200);
  }
}

// → the running app, or the files. quick: a completion doesn't wait for an app that is starting.
async function open(quick) {
  const c = await online(0);
  if (c) return c;
  const info = json(path.join(DIR, 'cli.json'));
  if (!info) throw need('Press Add for the command on its page in TwinDesk’s sidebar first');
  if (!isOn()) throw need('TwinDesk CLI is switched off. Switch it on in Plugins & Modules');
  const { Files, running } = require('./offline.js');
  if (running(USER)) {
    const late = quick ? null : await online(8); // plugins start a few seconds after TwinDesk
    if (late) return late;
    if (running(USER)) throw need('TwinDesk is running but doesn’t answer. Is TwinDesk CLI on in Plugins & Modules, and added on its page there?');
  }
  const app = appOf(info);
  if (!app) throw need('TwinDesk isn’t where it was. Start it once, then try again');
  // The first TwinDesk 4 came without the code for it.
  if (!fs.existsSync(path.join(app, 'shared', 'plugin-services.js'))) throw need('This needs TwinDesk running. Start it with: twindesk start --hidden');
  return new Files({ userData: USER, dir: DIR, app, system: info.system, info });
}

// Starts TwinDesk as the person's own click would; the command doesn't wait for it to end.
async function launch(wait, show) {
  const info = json(path.join(DIR, 'cli.json')) || {};
  if (!info.start) throw need('TwinDesk isn’t where it was. Start it once, then try again');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('child_process').spawn(info.start, [...(info.args || []), ...(show ? [] : ['--hidden'])], { detached: true, stdio: 'ignore', env, windowsHide: false });
  await new Promise((ok, no) => { child.once('spawn', ok); child.once('error', () => no(need('TwinDesk didn’t start. Start it once by hand, then try again'))); });
  child.unref();
  if (!wait) return null;
  const c = await online(wait);
  if (!c) throw need(`TwinDesk didn’t answer in ${wait} seconds`);
  return c;
}

const write = (s, v) => new Promise((r) => s.write(v, r));
async function stdin() {
  const parts = [];
  let size = 0;
  for await (const b of process.stdin) { size += b.length; if (size > 4e6) throw need('Too much on standard input', 1); parts.push(b); }
  return Buffer.concat(parts).toString('utf8').replace(/^\ufeff/, '').replace(/\r?\n$/, '');
}

async function main(argv) {
  if (argv[0] === '__complete') return require('./completion.js').complete(argv.slice(1), () => open(true), (s) => write(process.stdout, s));
  const { name, args, opts } = A.parse(argv);
  const print = (s) => write(process.stdout, s + '\n');
  if (name === 'version') return print(json(path.join(PLUGIN, 'twindesk-plugin.json')).version);
  if (opts.help || name === 'help') return print(A.help(name === 'help' ? args[0] : name));
  if (name === 'completion') return print(require('./completion.js').script(args[0]));

  const notes = [], waiting = [];
  const put = (p) => { waiting.push(p); };
  let c = null;
  const t = {
    args, opts, dir: DIR, api: null, info: null, print: (s) => put(print(s)), raw: (s) => put(write(process.stdout, s + (process.stdout.isTTY ? '\n' : ''))), json: (v) => put(print(JSON.stringify(v, null, 2))),
    note: (s) => { notes.push(s); if (!opts.json) process.stderr.write(s + '\n'); }, read: stdin, app: () => appOf(json(path.join(DIR, 'cli.json')) || {}),
    out: (v, text) => (opts.json ? t.json(v) : t.print(text())),
    // A change: with only the files, it is for the next start.
    later: (v, text) => {
      const files = c.mode === 'files';
      for (const n of files ? c.notes : []) t.note(n);
      if (files) t.note('TwinDesk isn’t running: this applies when it starts.');
      t.out(opts.json && !Array.isArray(v) ? { ...v, applies: files ? 'start' : 'now', ...(notes.length ? { notes } : {}) } : v, () => text);
    },
    launch: async (wait, show) => { const n = await launch(wait, show); if (n) { c = t.api = n; t.info = await n.call('info'); } },
  };
  if (name === 'doctor') { const r = await require('./doctor.js').doctor(t, { USER, DIR, open, appOf, isOn, json }); await Promise.all(waiting); return r; }
  try { c = await open(false); } catch (e) {
    // Starting it is the one thing that needs nothing of it.
    if (name !== 'start' || !json(path.join(DIR, 'cli.json'))) throw e;
  }
  t.api = c;
  t.info = c ? await c.call('info') : { running: true };
  if (c && c.mode === 'files' && A.COMMANDS[name].app === true && !(name === 'share' && args[0] === 'start')) throw need('This needs TwinDesk running. Start it with: twindesk start --hidden');
  const stop = () => process.exit(0);
  if (name === 'watch') process.once('SIGINT', stop).once('SIGTERM', stop);
  try { return await require('./commands.js').RUN[name](t); } finally { await Promise.all(waiting); if (t.api) t.api.close(); }
}

// `twindesk settings list | head`: the reader left, and that's fine.
process.stdout.on('error', (e) => process.exit(e.code === 'EPIPE' ? 0 : 1));
main(process.argv.slice(2)).then((code) => { process.exitCode = typeof code === 'number' ? code : 0; }, (e) => {
  const exit = e instanceof A.Usage ? 2 : e.exit || (e.gone ? 3 : 1);
  const why = String((e && e.message) || e);
  process.stderr.write((process.argv.includes('--json') ? JSON.stringify({ error: why, exit }) : `twindesk: ${why.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ')}`) + '\n');
  process.exitCode = exit;
});
