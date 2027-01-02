// TwinDesk plugins. GPL-3.0, see LICENSE.
// TwinDesk CLI: the twindesk command. This part runs in TwinDesk: it adds the command to PATH when asked (install.js) and,
// once that was done, answers it over a private pipe (server.js). The command itself is cli/twindesk.js.
'use strict';

const fs = require('fs');
const path = require('path');
const { Install } = require('./install.js');

// What starts TwinDesk, and what runs the command: the same program, except where TwinDesk's own file moves around.
function programs(system, app, env = process.env) {
  // TwinDesk 4: the command runs in its engine, which is this program; its window is what starts it, as it starts itself again.
  if (env.TWINDESK_SHELL) {
    const args = [...(env.TWINDESK_SHELL_APP ? [`--app=${env.TWINDESK_SHELL_APP}`] : []), ...(env.TWINDESK_SHELL_ENGINE ? [`--engine=${env.TWINDESK_SHELL_ENGINE}`] : [])];
    return { start: (system === 'linux' && (env.TWINDESK_BIN || env.APPIMAGE)) || env.TWINDESK_SHELL, args, exe: process.execPath };
  }
  const dev = process.defaultApp && process.argv[1] ? [path.resolve(process.argv[1])] : [];
  let start = process.execPath;
  if (system === 'win') { try { start = require(path.join(app, 'windows', 'storepkg.js')).launcher(); } catch (_) { /* a test's app */ } }
  if (system === 'linux') start = env.TWINDESK_BIN || env.APPIMAGE || start;
  // TwinDesk Portable unpacks itself for each run, so its command is there only while it runs.
  return { start, args: dev, exe: system === 'win' && env.PORTABLE_EXECUTABLE_FILE ? process.execPath : start };
}

// TwinDesk's own code, for the settings files when it isn't running: the folder of the module that loaded this one. In
// TwinDesk 4 none did: beside its window's program, or where that was told.
function code(loader, env = process.env) {
  if (!env.TWINDESK_SHELL) return loader ? path.dirname(path.dirname(loader)) : '';
  const at = path.dirname(env.TWINDESK_SHELL);
  return [env.TWINDESK_SHELL_APP && path.dirname(env.TWINDESK_SHELL_APP), path.join(at, 'resources', 'app'), path.join(at, '..', 'Resources', 'app'), path.join(at, 'app')]
    .find((d) => d && fs.existsSync(path.join(d, 'shared', 'plugin-control.js'))) || '';
}

exports.activate = (ctx) => {
  const dir = ctx.dataDir();
  const system = ctx.system.os;
  const app = code(module.parent && module.parent.filename);
  const p = programs(system, app);
  const install = new Install({ system, dir, exe: p.exe, script: path.join(__dirname, 'cli', 'twindesk.js') });
  let server = null, trouble = '';

  // What the command has to know when TwinDesk isn't there to ask. Nothing secret.
  function leave() {
    let monitors = [];
    try { monitors = ctx.control.monitors().filter((m) => !m.device); } catch (_) { /* no screen yet */ }
    const text = JSON.stringify({ v: 1, app, system, version: ctx.system.version, id: ctx.system.id(), name: ctx.system.name(), start: p.start, args: p.args, monitors }, null, 2);
    const f = path.join(dir, 'cli.json');
    let had = '';
    try { had = fs.readFileSync(f, 'utf8'); } catch (_) { /* the first time */ }
    if (had !== text) { fs.writeFileSync(`${f}.tmp`, text, { mode: 0o600 }); fs.renameSync(`${f}.tmp`, f); }
  }

  function listen() {
    if (server) return;
    leave();
    const s = server = require('./server.js').serve(ctx, dir);
    s.ready.catch((e) => { ctx.log(`the pipe didn’t open: ${e.message}`); if (server === s) server = null; trouble = 'The command can’t reach TwinDesk while it runs. Switch the plugin off and on.'; ctx.ui.refresh(); });
  }
  const quiet = () => { if (server) server.stop(); server = null; };

  ctx.handle('add', async () => { await install.add(); trouble = ''; listen(); ctx.ui.refresh(); });
  ctx.handle('remove', async () => { await install.remove(); quiet(); ctx.ui.refresh(); });

  // Its page in the sidebar.
  ctx.ui.page('cli', () => {
    const on = install.on, win = system === 'win';
    const where = win ? 'your PATH' : '~/.local/bin';
    if (win && !ctx.can('exec')) return [{ title: 'Command', rows: [{ label: 'The twindesk command', hint: 'Allow Programs for this plugin first: it needs PowerShell to change your PATH' }] }];
    return [{
      title: 'Command',
      note: trouble ? { kind: 'bad', text: trouble } : null,
      rows: [
        { label: 'The twindesk command', hint: on ? 'Open a new terminal and type twindesk help' : `Adds it to ${where}, for you only`, ...(on ? { value: 'Added', kind: 'good' } : {}),
          buttons: [on ? { label: 'Remove', op: 'remove', confirm: `Take the twindesk command out of ${where}?` }
            : { label: win ? 'Add to PATH' : 'Add', op: 'add', primary: true, confirm: win ? `Add the twindesk command to your PATH? Only yours changes, and Remove takes it out again.` : 'Put the twindesk command in ~/.local/bin? Remove takes it out again.' }] },
        ...(on && !win ? [{ label: 'If your terminal doesn’t find it', hint: 'Add this line to your shell’s profile: export PATH="$HOME/.local/bin:$PATH"' }] : []),
        ...(on ? [{ label: 'Before you uninstall this plugin', hint: 'Press Remove first' }] : []),
      ],
    }];
  });

  ctx.onStop(quiet);
  if (install.on) {
    try { install.refresh(); } catch (e) { trouble = e.message; }
    listen();
  }
};
exports.programs = programs;
exports.code = code;
