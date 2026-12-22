// The cat windows' own checks: `node test-helpers.js`. The Windows one is compiled as the plugin does it
// (PowerShell 5.1's Add-Type, not run) when this runs on Windows; the others are checked for their timing.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const plugin = require('../main.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'helper', f), 'utf8');

// What a stopped window said: without warnings (Python's deprecation warning and the line it points at).
{
  const err = [
    '/x/neko-linux.py:212: PyGIDeprecationWarning: GLib.unix_signal_add is deprecated; use GLibUnix.signal_add instead',
    '  GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, self.quit)',
    'Gdk-Message: 07:45:47.390: python3: Fatal IO error 11 (Resource temporarily unavailable) on X server :0.',
  ].join('\n');
  const said = plugin._lastWords(err);
  assert.ok(!/Warning/.test(said) && !/unix_signal_add/.test(said), 'warnings left out: ' + said);
  assert.ok(/Fatal IO error/.test(said), 'the real reason kept');
  assert.strictEqual(plugin._lastWords(''), '', 'nothing said');
}

const win = read('neko-win.cs');
const py = read('neko-linux.py');
const mac = read('neko-mac.js');

// Every window moves the cat by the time gone by, and changes its picture 10 times a second.
{
  assert.ok(/CreateWaitableTimerExW/.test(win) && /timeBeginPeriod/.test(win), 'Windows: a precise clock, with a fallback');
  assert.ok(!/System\.Windows\.Forms\.Timer/.test(win), 'Windows: not the Forms timer');
  assert.ok(/UpdateLayeredWindow/.test(win), 'Windows: picture and place in one call');
  assert.ok(/TickMs = 1000\.0 \/ 60\.0/.test(win) && /StepMs = 100\.0/.test(win), 'Windows: 60 moves, 10 pictures a second');
  assert.ok(/TICK_MS = 16\b/.test(py) && /STEP_MS = 100\.0/.test(py), 'Linux: 60 moves, 10 pictures a second');
  assert.ok(/GLibUnix/.test(py) && /PyGIDeprecationWarning/.test(py), 'Linux: today’s signal call, warnings kept quiet');
  // Linux: a shown window is moved on its X window, not through Gtk.Window.move (which waits for each move to be
  // confirmed and falls behind at 60 moves a second); Gtk.Window.move only before it shows and on a resize.
  const place = py.slice(py.indexOf('    def place(self):'), py.indexOf('    def check_lag('));
  assert.ok(/gw\.move\(at\[0\], at\[1\]\)/.test(place), 'Linux: moved straight on its X window');
  assert.ok(/def check_lag/.test(py) && /get_origin/.test(py), 'Linux: says when the window is behind the cat');
  // Linux: a drag icon, which desktops draw where it is. As a notification, KDE's Sliding notifications slid it
  // to each new place: it trailed the cat and drifted after it stopped.
  assert.ok(/set_type_hint\(Gdk\.WindowTypeHint\.DND\)/.test(py), 'Linux: a drag icon');
  assert.ok(!/WindowTypeHint\.NOTIFICATION/.test(py), 'Linux: not a notification');
  assert.ok(/TICK_S = 1 \/ 30/.test(mac) && /STEP_MS = 100\b/.test(mac), 'Mac: 30 moves, 10 pictures a second');
  // The same speed everywhere: points per picture × 10 pictures a second × the time gone by.
  for (const [n, src] of [['Windows', win], ['Linux', py], ['Mac', mac]]) {
    assert.ok(/speed \* (self\.)?size \/ 32(\.0)? \* 10(\.0)? \* dt \/ 1000/.test(src.replace(/self\.speed/g, 'speed')), n + ': speed per second');
  }
}

// Only on the desktop: each window reads level and goes under every window.
{
  for (const [n, src] of [['Windows', win], ['Linux', py], ['Mac', mac]]) {
    assert.ok(/level/.test(src) && /== ?'desktop'|== "desktop"|=== 'desktop'/.test(src), n + ': reads level');
  }
  // Windows: not topmost from the start (the level says), kept just above the desktop's icons.
  const cp = win.slice(win.indexOf('CreateParams CreateParams'), win.indexOf('protected override void WndProc'));
  assert.ok(!/0x8\b/.test(cp), 'Windows: not made topmost');
  assert.ok(/SHELLDLL_DefView/.test(win) && /GetWindow\(host, 3\)/.test(win) && /HWND_NOTOPMOST/.test(win), 'Windows: under the windows, over the icons');
  assert.ok(/level != "desktop"\) SetWindowPos\(this\.Handle, HWND_TOPMOST/.test(win), 'Windows: topmost again only above the windows');
  // Linux: a drag icon can't be kept below: a managed window, kept below, made again when the level changes.
  const mk = py.slice(py.indexOf('    def make_window('), py.indexOf('    def set_level('));
  assert.ok(/set_keep_below\(True\)/.test(mk) && /WindowType\.TOPLEVEL/.test(mk) && /WindowType\.POPUP/.test(mk), 'Linux: a window for each level');
  assert.ok(/set_accept_focus\(False\)/.test(mk) && /set_skip_taskbar_hint\(True\)/.test(mk), 'Linux: never in the taskbar or the focus');
  assert.ok(/self\.set_level\(/.test(py) && /old\.destroy\(\)/.test(py), 'Linux: the old window goes');
  // Mac: just above the desktop's icons.
  assert.ok(/CGWindowLevelForKey\(18\)/.test(mac) && /applyLevel\(\)/.test(mac), 'Mac: the desktop icons’ level + 1');
}

// The Windows window compiles.
if (process.platform === 'win32') {
  const src = path.join(__dirname, '..', 'helper', 'neko-win.cs').replace(/'/g, "''");
  const cmd = "$ErrorActionPreference='Stop'; Add-Type -TypeDefinition ([IO.File]::ReadAllText('" + src + "')) "
    + "-ReferencedAssemblies System.Windows.Forms,System.Drawing; 'compiled: ' + [TwinDeskNeko.CatForm].FullName";
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { encoding: 'utf8', windowsHide: true, timeout: 50000 });
  assert.ok(r.status === 0 && /compiled: TwinDeskNeko\.CatForm/.test(r.stdout || ''), 'the Windows window compiles: ' + (r.stderr || r.stdout));
}

console.log('neko helpers: ok');
