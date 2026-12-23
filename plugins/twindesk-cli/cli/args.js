// TwinDesk plugins. GPL-3.0, see LICENSE.
// The commands: their words, options and help, and how a command line is read. Also what the completions are made from.
'use strict';

class Usage extends Error {}

// Options every command takes, then those of some. value: what it's called in the help; none: a switch.
const COMMON = {
  json: { help: 'Print JSON' },
  help: { help: 'Show help for the command', short: 'h' },
};
const DEVICE = { device: { value: 'name', short: 'd', help: 'The device, by its name or id' } };
const SIDES = ['left', 'right', 'top', 'bottom'];

// words: what may follow, for the completions: a list, or 'devices', 'settings', 'layouts', 'plugins', 'actions', 'files'.
// app: true needs TwinDesk running; 'write' reads without it.
const COMMANDS = {
  status: { about: 'What is connected and where the pointer is', use: [''] },
  devices: { about: 'Every device TwinDesk knows', use: [''] },
  pair: { about: 'The paired devices. Pairing itself needs TwinDesk’s window', use: ['list'], words: [['list']] },
  connect: { about: 'Ask a paired device for its connection', use: ['<device>'], words: ['devices'], options: { wait: { value: 'seconds', help: 'How long to wait for it (default 15, 0: don’t)' } }, app: true },
  disconnect: { about: 'End a device’s connection', use: ['[device]'], words: ['devices'], app: true },
  layout: {
    about: 'Where your computers sit next to each other', words: [['show', 'list', 'set', 'reset', 'skip', 'save', 'load', 'apply', 'delete']],
    use: ['show', 'set <side>', 'set <device> <side> [of <device>] [--offset pixels]', 'set <device> --cell x,y | --at x,y', 'reset', 'skip on|off', 'save <name>', 'list', 'load <name>', 'delete <name>'],
    options: { offset: { value: 'pixels', help: 'How far down (left, right) or across (top, bottom) its edge starts from the other’s' }, cell: { value: 'x,y', help: 'A place in the grid (Multi-device)' }, at: { value: 'x,y', help: 'An exact place on the monitor map (Multi-device)' } },
    more: ['Sides: left, right, top (above), bottom (below). "this" is this computer.', 'reset lines the computers up from the grid again; skip lets the pointer pass devices that are away (both Multi-device).', 'apply is another word for load.'],
  },
  monitors: { about: 'The monitors, with their places and sizes', use: [''], words: [['list']] },
  mouse: { about: 'Mouse settings', use: ['', '<name>', '<name> <value>', 'lock on|off'], words: ['mouse'], more: ['mouse lock keeps the pointer on the computer it is on, and needs TwinDesk running.'] },
  keyboard: { about: 'Keyboard settings', use: ['', '<name>', '<name> <value>'], words: ['keyboard'] },
  audio: { about: 'Sound settings', use: ['', '<name>', '<name> <value>'], words: ['audio'] },
  kvm: { about: 'Move the keyboard and mouse', use: ['', 'to <device>', 'home', 'on', 'off'], words: [['to', 'home', 'on', 'off'], 'devices'], more: ['on and off switch the mouse and keyboard sharing, also without TwinDesk running.'] },
  clipboard: { about: 'The clipboard', use: ['get', 'set <text>', 'send [text]'], words: [['get', 'set', 'send']], options: DEVICE, more: ['- instead of the text reads it from standard input, whatever is in it.'], app: true },
  send: { about: 'Send files to a device', use: ['<file>... [--to device]'], words: 'files', options: { to: { value: 'name', help: 'The device, by its name or id' } }, app: true },
  notify: { about: 'Show a notification', use: ['<title> [text]'], options: { device: { value: 'name', short: 'd', help: 'A phone; without it, here' } }, app: true },
  phone: { about: 'Ring or lock a phone', use: ['ring', 'stop', 'lock'], words: [['ring', 'stop', 'lock']], options: DEVICE, app: true },
  share: {
    about: 'This computer’s screen on another device', use: ['list', 'start', 'stop'], words: [['list', 'start', 'stop']], app: true,
    options: { ...DEVICE, mode: { value: 'mirror|extend', words: ['mirror', 'extend'], help: 'The same picture, or a display of its own (default mirror)' }, monitor: { value: 'id', help: 'Which monitor to mirror (twindesk monitors)' }, wait: { value: 'seconds', help: 'How long to wait for a device (default 30)' } },
    more: ['start starts TwinDesk in the background when it isn’t running.'],
  },
  settings: {
    about: 'Every setting: list, read, change, reset, export, import', words: [['list', 'get', 'set', 'reset', 'export', 'import'], 'settings'],
    use: ['list [text]', 'get <setting>', 'set <setting> <value>', 'reset <setting>...', 'reset --all', 'export [file]', 'import <file>'], options: { all: { help: 'With reset: every setting in the list' } },
    more: ['import reads standard input for -. A setting that lets another device in can be switched off here, never on.'],
  },
  actions: { about: 'What TwinDesk can do for you: volume, windows, media, phone…', use: ['list [text]', 'run <action> [key=value]...'], words: [['list', 'run'], 'actions'], options: DEVICE, app: true },
  plugins: { about: 'Your plugins', use: ['list', 'on <plugin>', 'off <plugin>'], words: [['list', 'on', 'off'], 'plugins'], app: true },
  watch: { about: 'Print what happens, a line for each', use: ['[event]...'], words: 'events', app: true },
  start: { about: 'Start TwinDesk', use: ['[--hidden]'], options: { hidden: { help: 'In the background, without its window' }, wait: { value: 'seconds', help: 'Wait until the command can talk to it' } } },
  doctor: { about: 'Check that the command works', use: [''] },
  completion: { about: 'Completion for your shell', use: ['bash|zsh|fish|powershell'], words: [['bash', 'zsh', 'fish', 'powershell']] },
  help: { about: 'Help for a command', use: ['[command]'], words: ['commands'] },
};

const optionsOf = (name) => ({ ...((COMMANDS[name] || {}).options || {}), ...COMMON });

// The command line → {name, args, opts}. Options may stand anywhere; -- ends them; a negative number is a word.
function parse(argv) {
  const words = [], opts = {};
  const rest = [...argv];
  let name = '', open = true;
  const take = (key, given, def, inline) => {
    if (Object.hasOwn(opts, key)) throw new Usage(`${given} is there twice`);
    if (!def.value) { if (inline !== undefined) throw new Usage(`${given} takes no value`); opts[key] = true; return; }
    const v = inline !== undefined ? inline : rest.shift();
    if (v === undefined || (inline === undefined && /^--?[a-z]/i.test(v))) throw new Usage(`${given} needs a value: ${def.value}`);
    opts[key] = v;
  };
  while (rest.length) {
    const w = rest.shift();
    if (open && w === '--') { open = false; continue; }
    if (open && /^--?[a-z?]/i.test(w)) {
      const [, dashes, key, inline] = /^(--?)([^=]+)(?:=([\s\S]*))?$/.exec(w);
      if (dashes === '--' && key === 'version' && !name) return { name: 'version', args: [], opts };
      const all = name ? optionsOf(name) : COMMON;
      const found = dashes === '--' ? (Object.hasOwn(all, key) ? key : '') : Object.keys(all).find((k) => all[k].short === key);
      if (!found) throw new Usage(name ? `${name} has no ${w.split('=')[0]}` : `Put ${w.split('=')[0]} after the command`);
      take(found, w.split('=')[0], all[found], inline);
      continue;
    }
    if (!name) { name = w.toLowerCase(); if (!Object.hasOwn(COMMANDS, name)) throw new Usage(`No command "${w}". See twindesk help`); } else words.push(w);
  }
  return { name: name || 'help', args: words, opts };
}

function help(name) {
  if (!name) {
    const names = Object.keys(COMMANDS), wide = Math.max(...names.map((n) => n.length));
    return ['Usage: twindesk <command> [words] [--json]', '', ...names.map((n) => `  ${n.padEnd(wide)}  ${COMMANDS[n].about}`), '',
      'twindesk help <command> says more. Layouts and settings work without TwinDesk running and apply when it starts.',
      'Exit codes: 0 done, 1 refused or failed, 2 wrong command line, 3 needs TwinDesk running, 4 settings file damaged or busy.'].join('\n');
  }
  const c = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!c) throw new Usage(`No command "${name}". See twindesk help`);
  const o = optionsOf(name);
  const left = (k) => `${o[k].short ? `-${o[k].short}, ` : ''}--${k}${o[k].value ? ` <${o[k].value}>` : ''}`;
  const wide = Math.max(...Object.keys(o).map((k) => left(k).length));
  return [c.about, '', ...c.use.map((u, i) => `${i ? '      ' : 'Usage:'} twindesk ${name}${u ? ` ${u}` : ''}`), '', ...Object.keys(o).map((k) => `  ${left(k).padEnd(wide)}  ${o[k].help}`),
    ...(c.more ? ['', ...c.more] : []), ...(c.app === true ? ['', 'Needs TwinDesk running.'] : [])].join('\n');
}

module.exports = { COMMANDS, SIDES, Usage, optionsOf, parse, help };
