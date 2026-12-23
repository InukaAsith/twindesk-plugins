// TwinDesk plugins. GPL-3.0, see LICENSE.
// twindesk doctor: what the command needs, checked one by one. Reads only.
'use strict';

const fs = require('fs');
const path = require('path');
const { MARK } = require('../install.js');

async function doctor(t, { USER, DIR, open, appOf, isOn, json }) {
  const out = [];
  const say = (what, ok, more = '') => out.push({ what, ok, more });
  const info = json(path.join(DIR, 'cli.json')) || {};
  const win = process.platform === 'win32';
  const bin = win ? path.join(DIR, 'bin') : path.join(require('os').homedir(), '.local', 'bin');
  const shim = path.join(bin, win ? 'twindesk.cmd' : 'twindesk');
  let made = false;
  try { made = fs.readFileSync(shim, 'utf8').includes(MARK); } catch (_) { /* not there */ }
  say('The command is added', made, made ? shim : 'TwinDesk CLI in TwinDesk’s sidebar');
  const plain = (s) => { const p = path.resolve(s.replace(/"/g, '')); return win ? p.toLowerCase() : p; };
  const found = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean).some((p) => plain(p) === plain(bin));
  say('This terminal finds it', found, found ? '' : win ? 'Open a new terminal' : 'Add to your shell’s profile: export PATH="$HOME/.local/bin:$PATH"');
  say('The plugin is on', isOn());
  const app = appOf(info);
  say('TwinDesk is where it was', !!app && !!info.start && fs.existsSync(info.start), info.start || 'Start TwinDesk once');
  for (const f of ['settings.json', 'multi.json']) {
    const at = path.join(USER, f);
    if (fs.existsSync(at)) say(`${f} is whole`, json(at) !== null, json(at) ? '' : `The last copies are in ${path.join(DIR, 'backup')}`);
  }
  const runs = require('./offline.js').running(USER);
  try {
    const t0 = Date.now(), c = await open(false), i = await c.call('info');
    c.close();
    say(i.running ? 'TwinDesk is running and answers' : 'TwinDesk isn’t running: its files are used', true, `${Date.now() - t0} ms, version ${i.version}, plugin ${json(path.join(__dirname, '..', 'twindesk-plugin.json')).version}`);
  } catch (e) { say(runs ? 'TwinDesk is running and answers' : 'Its files can be used', false, e.message); }
  const bad = out.some((x) => !x.ok);
  t.out(out, () => out.map((x) => `${x.ok ? 'ok ' : 'NO '} ${x.what}${x.more ? `: ${x.more}` : ''}`).join('\n'));
  return bad ? 1 : 0;
}

module.exports = { doctor };
