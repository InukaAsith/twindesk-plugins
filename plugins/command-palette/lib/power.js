// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// Restart, shut down, sign out and hibernate, by the system's own program for it and nothing else: a fixed path and
// fixed words, no shell. None is forced, so an app with unsaved work can still stop it. The palette always asks first.
//   of(os, env) → [{id, t, k, title, run()}]      Lock, Sleep and Displays off are the Deck's (sources.js)
'use strict';

const cp = require('child_process');
const path = require('path');

const start = (file, args) => new Promise((done, fail) => {
  cp.execFile(file, args, { timeout: 20000, windowsHide: true }, (e, _out, err) => (e ? fail(new Error(String(err || '').trim().split('\n')[0].slice(0, 200) || 'This computer didn’t do it')) : done()));
});

function of(os, env = process.env) {
  const win = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'shutdown.exe');
  const mac = (what) => ['/usr/bin/osascript', ['-e', `tell application "System Events" to ${what}`]];
  const linux = (what) => ['systemctl', [what]];
  const list = [
    ['restart', 'Restart', 'reboot', 'Restart this computer?', { win: [win, ['/r', '/t', '0']], mac: mac('restart'), linux: linux('reboot') }],
    ['shutdown', 'Shut down', 'shutdown power off turn off', 'Shut down this computer?', { win: [win, ['/s', '/t', '0']], mac: mac('shut down'), linux: linux('poweroff') }],
    ['signout', 'Sign out', 'log out logout logoff', 'Sign out of this computer?', { win: [win, ['/l']], mac: mac('log out') }],
    ['hibernate', 'Hibernate', 'sleep suspend', 'Hibernate this computer?', { win: [win, ['/h']], linux: linux('hibernate') }],
  ];
  return list.filter((x) => x[4][os]).map(([id, t, k, title, how]) => ({ id, t, k, title, run: () => start(...how[os]) }));
}

module.exports = { of };
