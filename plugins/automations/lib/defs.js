// TwinDesk plugins. GPL-3.0, see LICENSE.
// What an automation can be made of: when (TRIGGERS), only if (CONDITIONS), do (STEPS). Each has its fields, which is all
// the editor, the checks (model.js) and the review of an import know of it, so a new one is added here and in one place
// that carries it out (hit() below, conditions.js, steps.js).
//
//   field  {key, type, label, hint?, def?, need?, show?: {other key: [values]}, fill?}
//     type  text | lines | url | number (min, max) | select (options) | bool | time | days | device | keys | paths | automation | setting
//     need  it can't be switched on without it
//     fill  values may be used in it: {title}. ONLY where the text is shown, copied, stored or sent as text. Never a
//           program, a script, a path, a key or typing: those have no fill, and steps.js fills nothing else.
//     device: none is what '' means there
'use strict';

const f = (key, type, label, o = {}) => ({ key, type, label, ...o });
const need = { need: true };
const DEV = (none = 'Any device') => f('device', 'device', 'Device', { none });
const IT = 'The phone that started it, or the last one connected';
const opts = (...a) => ({ options: a.map(([value, label]) => ({ value, label })) });

// ---- matching ----

const low = (s) => String(s || '').toLowerCase();
const has = (text, part) => !part || low(text).includes(low(part));
const digits = (s) => String(s || '').replace(/\D/g, '');
// Any of several, with commas between them.
const any = (part, test) => { const l = String(part || '').split(',').map((x) => x.trim()).filter(Boolean); return !l.length || l.some(test); };
const app = (x, part) => any(part, (p) => has(x.appName, p) || has(x.app, p));
const sameNumber = (n, p) => { const d = digits(p).replace(/^0+/, ''); return d.length >= 5 && d.length >= p.length / 2 && digits(n).endsWith(d); }; // with or without the country
const person = (x, part) => any(part, (p) => has(x.name, p) || has(x.from || x.number, p) || sameNumber(x.from || x.number, p));
const dev = (t, x) => !t.device || t.device === x.device;
const codeIn = (s) => (/(?<![\d.,])(\d{4,8})(?![\d.,]*\d)/.exec(String(s || '')) || [])[1] || '';
const base = (p) => String(p || '').split(/[\\/]/).pop();
const ext = (p) => (/\.([^.]+)$/.exec(base(p)) || [])[1] || '';
const who = (x) => ({ sender: x.name || x.from || x.number || '', number: x.from || x.number || '' });
const level = (t, x, was) => {
  if (!was) return false; // how it was isn't known: nothing was passed
  if (t.is === 'charging') return x.charging && !was.charging;
  if (t.is === 'unplugged') return !x.charging && was.charging;
  return t.is === 'below' ? was.level >= t.level && x.level < t.level : was.level <= t.level && x.level > t.level;
};
const BATTERY = [
  f('is', 'select', 'When it', { def: 'below', ...opts(['below', 'Falls below'], ['above', 'Rises above'], ['charging', 'Starts charging'], ['unplugged', 'Stops charging']) }),
  f('level', 'number', 'Percent', { min: 1, max: 99, def: 20, show: { is: ['below', 'above'] } }),
];

// events: whose names (ctx.events) it is told by. hit(t, x, was): does this event start it; was: the one before from the
// same device. values(x): what {…} gives. family: what steps can bring about, for the check that nothing starts itself.
const CALL = [DEV('Any phone'), f('from', 'text', 'Name or number', { hint: 'Empty for anyone. Several with commas.' })];
const call = (type, label, more = [], hit = () => true) => ({
  type, group: 'Calls', label, family: 'call', events: [type], needs: 'hub.calls', fields: [...CALL, ...more], hit: (t, x) => dev(t, x) && person(x, t.from) && hit(t, x),
  values: who, gives: ['sender', 'number', 'device'], sample: { name: 'Ann Example', number: '+15550100', dir: 'in' },
});
const simple = (type, group, label, family, o = {}) => ({ type, group, label, family, events: [type], fields: [DEV()], hit: dev, values: () => ({}), gives: ['device'], sample: {}, ...o });

const TRIGGERS = [
  simple('device.connected', 'Devices', 'A device connects', 'device'),
  simple('device.disconnected', 'Devices', 'A device disconnects', 'device'),
  simple('device.near', 'Devices', 'A device is nearby', 'device'),
  simple('device.away', 'Devices', 'A device is no longer nearby', 'device'),
  {
    type: 'battery', group: 'Devices', label: 'A device’s battery', family: 'battery', events: ['battery'], fields: [DEV(), ...BATTERY],
    hit: (t, x, was) => dev(t, x) && level(t, x, was), values: (x) => ({ battery: x.level }), gives: ['battery', 'device'], sample: { level: 15, charging: false },
  },
  call('call.ringing', 'A call rings'),
  call('call.started', 'A call starts'),
  call('call.ended', 'A call ends', [f('missed', 'select', 'Which', { def: 'any', ...opts(['any', 'Any call'], ['missed', 'Missed only'], ['answered', 'Answered only']) })], (t, x) => t.missed === 'any' || !!x.missed === (t.missed === 'missed')),
  {
    type: 'sms', group: 'Messages', label: 'A text message arrives', family: 'sms', events: ['sms'], needs: 'hub.messages',
    fields: [DEV('Any phone'), f('from', 'text', 'From', { hint: 'A name or number. Empty for anyone. Several with commas.' }), f('text', 'text', 'Contains', { hint: 'Empty for any text' })],
    hit: (t, x) => dev(t, x) && person(x, t.from) && has(x.text, t.text),
    values: (x) => ({ ...who(x), text: x.text, code: codeIn(x.text) }), gives: ['sender', 'number', 'text', 'code', 'device'], sample: { name: 'Ann Example', from: '+15550100', text: 'Your code is 123456' },
  },
  {
    type: 'notification', group: 'Messages', label: 'A notification arrives', family: 'notification', events: ['notification'], needs: 'notifs.receive',
    fields: [DEV(), f('app', 'text', 'From the app', { hint: 'Empty for any app. Several with commas.' }), f('text', 'text', 'Contains', { hint: 'In its title or text' })],
    hit: (t, x) => dev(t, x) && app(x, t.app) && (has(x.title, t.text) || has(x.text, t.text)),
    values: (x) => ({ app: x.appName || x.app, title: x.title, text: x.text, code: codeIn(x.text) }), gives: ['app', 'title', 'text', 'code', 'device'], sample: { app: 'chat', appName: 'Chat', title: 'Ann Example', text: 'Hello from an example' },
  },
  {
    type: 'file.received', group: 'Files', label: 'A file arrives', family: 'file', events: ['file.received'],
    fields: [DEV(), f('name', 'text', 'Name contains'), f('types', 'text', 'Types', { hint: 'Like pdf, jpg. Empty for any.' })],
    hit: (t, x) => dev(t, x) && (!t.name && !t.types ? true : (x.paths || []).some((p) => has(base(p), t.name) && any(t.types, (e) => low(ext(p)) === low(e).replace(/^\./, '')))),
    values: (x) => ({ file: base((x.paths || [])[0]), files: x.count }), gives: ['file', 'files', 'device'], sample: { paths: ['example.pdf'], count: 1 },
  },
  {
    type: 'clipboard', group: 'This computer', label: 'Something is copied', family: 'clipboard', events: ['clipboard'], fields: [f('text', 'text', 'Contains', { hint: 'Empty for any text' })],
    hit: (t, x) => has(x.text, t.text), values: (x) => ({ text: x.text, code: codeIn(x.text) }), gives: ['text', 'code'], sample: { text: 'Copied text' },
  },
  {
    type: 'app.front', group: 'This computer', label: 'An app comes to the front', family: 'front', events: ['app.front'],
    fields: [DEV('This computer'), f('app', 'text', 'App', { hint: 'Its name, or part of it. Several with commas.', ...need }), f('title', 'text', 'Window title contains')],
    hit: (t, x, was) => { const is = (y) => !!y && app(y, t.app) && has(y.title, t.title); return (t.device || '') === (x.device || '') && is(x) && !is(was); },
    values: (x) => ({ app: x.app, title: x.title }), gives: ['app', 'title'], sample: { app: 'Example', title: 'A window' },
  },
  {
    type: 'media', group: 'This computer', label: 'Media starts or stops', family: 'media', events: ['media'],
    fields: [DEV('This computer'), f('is', 'select', 'When it', { def: 'starts', ...opts(['starts', 'Starts'], ['stops', 'Stops']) }), f('app', 'text', 'In the app', { hint: 'Empty for any' })],
    hit: (t, x, was) => (t.device || '') === (x.device || '') && app(t.is === 'stops' && was ? was : x, t.app) && (t.is === 'starts' ? x.playing && !(was && was.playing) : !x.playing && !!was && was.playing),
    values: (x) => ({ app: x.app, title: x.title, artist: x.artist }), gives: ['app', 'title', 'artist'], sample: { app: 'Music', title: 'A song', artist: 'Someone', playing: true },
  },
  simple('computer.locked', 'This computer', 'It is locked', 'lock', { fields: [], hit: () => true, gives: [] }),
  simple('computer.unlocked', 'This computer', 'It is unlocked', 'lock', { fields: [], hit: () => true, gives: [] }),
  {
    type: 'computer.idle', group: 'This computer', label: 'Nobody uses it', family: 'idle', events: ['computer.idle'],
    fields: [f('minutes', 'number', 'For minutes', { min: 1, max: 720, def: 10 }), f('is', 'select', 'When', { def: 'idle', ...opts(['idle', 'That time is up'], ['back', 'You are back after it']) })],
    hit: (t, x) => (t.is === 'idle') === !!x.idle, values: () => ({}), gives: [], sample: { idle: true },
  },
  {
    type: 'computer.battery', group: 'This computer', label: 'Its battery', family: 'battery', events: ['computer.battery'], fields: BATTERY,
    hit: level, values: (x) => ({ battery: x.level }), gives: ['battery'], sample: { level: 15, charging: false },
  },
  {
    type: 'wifi', group: 'This computer', label: 'Wi-Fi changes', family: 'wifi', events: ['wifi'],
    fields: [DEV('This computer'), f('is', 'select', 'When it', { def: 'joins', ...opts(['joins', 'Joins'], ['leaves', 'Leaves']) }), f('network', 'text', 'Network', { hint: 'Its exact name. Empty for any network.' })],
    hit: (t, x, was) => {
      if ((t.device || '') !== (x.device || '')) return false;
      const on = (y) => !!y && !!y.ssid && (!t.network || low(y.ssid) === low(t.network));
      return t.is === 'joins' ? on(x) && !(was && was.ssid === x.ssid) : on(was) && was.ssid !== x.ssid;
    },
    values: (x) => ({ network: x.ssid }), gives: ['network'], sample: { ssid: 'Example Wi-Fi' },
  },
  {
    type: 'kvm', group: 'This computer', label: 'Mouse and keyboard move', family: 'kvm', events: ['kvm'],
    fields: [f('is', 'select', 'When they', { def: 'away', ...opts(['away', 'Go to another device'], ['home', 'Come back here']) }), { ...DEV(), show: { is: ['away'] } }],
    hit: (t, x, was) => (t.is === 'home' ? x.mode === 'home' && !!was && was.mode !== 'home' : x.mode !== 'home' && dev(t, x) && !(was && was.mode === x.mode && was.device === x.device)),
    values: () => ({}), gives: ['device'], sample: { mode: 'driving' },
  },
  {
    type: 'time', group: 'Time', label: 'At a time of day', family: 'time', events: [],
    fields: [f('at', 'time', 'Time', { def: '09:00' }), f('days', 'days', 'Days', { hint: 'None chosen: every day' }), f('late', 'select', 'If the computer slept then', { def: 'skip', ...opts(['skip', 'Skip it'], ['run', 'Run when it wakes']) })],
    values: () => ({}), gives: [], sample: {},
  },
  { type: 'every', group: 'Time', label: 'Every few minutes', family: 'time', events: [], fields: [f('minutes', 'number', 'Minutes', { min: 1, max: 1440, def: 60 })], values: () => ({}), gives: [], sample: {} },
  { type: 'shortcut', group: 'You', label: 'A keyboard shortcut', family: 'shortcut', events: [], fields: [f('keys', 'keys', 'Shortcut', need)], values: () => ({}), gives: [], sample: {} },
];

const IS = opts(['yes', 'Is'], ['no', 'Is not']);
const CONDITIONS = [
  { type: 'time', label: 'Time of day', fields: [f('from', 'time', 'From', { def: '09:00' }), f('to', 'time', 'Until', { def: '17:00', hint: 'May be the next morning' })] },
  { type: 'days', label: 'Days', fields: [f('days', 'days', 'Days', need)] },
  { type: 'from', label: 'The device that started it', fields: [f('is', 'select', '', { def: 'yes', ...IS }), { ...DEV('Choose'), ...need }] },
  { type: 'connected', label: 'Connection', fields: [DEV('Any device'), f('is', 'select', '', { def: 'yes', ...opts(['yes', 'Is connected'], ['no', 'Is not connected']) })] },
  {
    type: 'battery', label: 'Battery', fields: [DEV('This computer'), f('is', 'select', '', { def: 'below', ...opts(['below', 'Is below'], ['above', 'Is above'], ['charging', 'Is charging'], ['unplugged', 'Is not charging']) }),
      f('level', 'number', 'Percent', { min: 1, max: 100, def: 20, show: { is: ['below', 'above'] } })],
  },
  { type: 'front', label: 'App in front', fields: [f('is', 'select', '', { def: 'yes', ...IS }), f('app', 'text', 'App', { hint: 'Its name, or part of it. Several with commas.', ...need })] },
  { type: 'network', label: 'Wi-Fi network', fields: [f('is', 'select', '', { def: 'yes', ...IS }), f('network', 'text', 'Network', need)] },
  { type: 'locked', label: 'This computer', fields: [f('is', 'select', '', { def: 'no', ...opts(['yes', 'Is locked'], ['no', 'Is not locked']) })] },
  {
    type: 'value', label: 'A value or variable', fields: [f('name', 'text', 'Name', { hint: 'Like text, sender, choice, or a variable of yours', ...need }),
      f('is', 'select', '', { def: 'is', ...opts(['is', 'Is'], ['not', 'Is not'], ['contains', 'Contains'], ['lacks', 'Does not contain'], ['empty', 'Is empty'], ['some', 'Is not empty'], ['less', 'Is less than'], ['more', 'Is more than']) }),
      f('to', 'text', 'This', { fill: true, show: { is: ['is', 'not', 'contains', 'lacks', 'less', 'more'] } })],
  },
];

const PHONE = DEV(IT);
const STEPS = [
  { type: 'action', label: 'Action', fields: [] }, // {id, args}: one of the Deck's, or a phone's (ctx.actions.catalog)
  { type: 'notify', group: 'Tell and ask', label: 'Show a notification here', fields: [f('title', 'text', 'Title', { fill: true, def: 'Automations' }), f('text', 'lines', 'Text', { fill: true })] },
  { type: 'ask', group: 'Tell and ask', label: 'Ask me first', fields: [f('title', 'text', 'Question', { fill: true, def: 'Go on?' }), f('text', 'lines', 'More', { fill: true })], hint: 'Goes on only if you allow it' },
  { type: 'choose', group: 'Tell and ask', label: 'Choose from a list', fields: [f('title', 'text', 'Question', { fill: true, def: 'Choose one' }), f('options', 'lines', 'Choices', { hint: 'One on each line', ...need })], hint: 'What you choose is {choice}' },
  { type: 'wait', group: 'Flow', label: 'Wait', fields: [f('seconds', 'number', 'Seconds', { min: 0.1, max: 3600, def: 5 })] },
  { type: 'if', group: 'Flow', label: 'If', fields: [] }, // {match, if: [conditions], then: [steps], else: [steps]}
  { type: 'repeat', group: 'Flow', label: 'Repeat', fields: [f('times', 'number', 'Times', { min: 1, max: 50, def: 2 })] }, // {steps}
  { type: 'run', group: 'Flow', label: 'Run another automation', fields: [f('automation', 'automation', 'Automation', need)] },
  { type: 'stop', group: 'Flow', label: 'Stop here', fields: [] },
  {
    type: 'set', group: 'Values', label: 'Set a variable', fields: [f('name', 'text', 'Name', { max: 30, hint: 'Letters and digits. Use it as {name}.', ...need }), f('how', 'select', '', { def: 'set', ...opts(['set', 'Set to'], ['add', 'Add the number'], ['clear', 'Forget it']) }),
      f('value', 'lines', 'Value', { fill: true, show: { how: ['set', 'add'] } })],
  },
  { type: 'copy', group: 'Values', label: 'Copy text', fields: [f('text', 'lines', 'Text', { fill: true, ...need })] },
  { type: 'link', group: 'Open and send', label: 'Open a link', fields: [f('url', 'url', 'Address', { hint: 'Values can be used after the ?', ...need })], risk: 'Opens an address' },
  {
    type: 'files', group: 'Open and send', label: 'Send files', risk: 'Sends files',
    fields: [DEV('The first one connected'), f('what', 'select', 'Which', { def: 'these', ...opts(['these', 'These files'], ['received', 'The files that just arrived']) }), f('paths', 'paths', 'Files', { show: { what: ['these'] }, ...need })],
  },
  { type: 'sms', group: 'Phone', label: 'Send a text message', risk: 'Sends a message', fields: [PHONE, f('to', 'text', 'To', { fill: true, hint: 'A number, or {number}', ...need }), f('text', 'lines', 'Text', { fill: true, ...need })] },
  { type: 'reply', group: 'Phone', label: 'Reply', risk: 'Sends a message', fields: [f('text', 'lines', 'Text', { fill: true, ...need })], hint: 'To the message or notification that started it' },
  { type: 'call', group: 'Phone', label: 'Calls', risk: 'Uses the phone for calls', fields: [PHONE, f('what', 'select', '', { def: 'hangup', ...opts(['hangup', 'Hang up or decline'], ['answer', 'Answer'], ['dial', 'Call a number']) }), f('number', 'text', 'Number', { fill: true, show: { what: ['dial'] }, ...need })] },
  { type: 'phonemedia', group: 'Phone', label: 'Media on the phone', fields: [PHONE, f('what', 'select', '', { def: 'pause', ...opts(['play', 'Play'], ['pause', 'Pause'], ['next', 'Next'], ['prev', 'Previous']) })] },
  {
    type: 'toggle', group: 'Phone', label: 'Switch something on the phone', risk: 'Changes the phone’s settings', fields: [PHONE,
      f('name', 'select', 'What', { def: 'wifi', ...opts(['wifi', 'Wi-Fi'], ['bluetooth', 'Bluetooth'], ['data', 'Mobile data'], ['hotspot', 'Hotspot'], ['rotate', 'Auto-rotate'], ['saver', 'Battery saver']) }), f('on', 'bool', 'On', { def: true })],
  },
  { type: 'home', group: 'TwinDesk', label: 'Bring mouse and keyboard back here', fields: [] },
  { type: 'setting', group: 'TwinDesk', label: 'Change a TwinDesk setting', risk: 'Changes TwinDesk’s settings', fields: [f('path', 'setting', 'Setting', need)] }, // and value
  {
    type: 'web', group: 'Open and send', label: 'Call a web address', risk: 'Contacts an address', hint: 'What it answers is {answer}',
    fields: [f('url', 'url', 'Address', { hint: 'Values can be used after the ?', ...need }), f('method', 'select', 'Method', { def: 'GET', ...opts(['GET', 'GET'], ['POST', 'POST']) }),
      f('send', 'select', 'Send', { def: 'none', show: { method: ['POST'] }, ...opts(['none', 'Nothing'], ['values', 'All values, as JSON'], ['text', 'This text']) }), f('body', 'lines', 'Text', { fill: true, show: { method: ['POST'], send: ['text'] } })],
  },
];

const VALUES = {
  app: 'App', title: 'Title', text: 'Text', sender: 'Sender or caller', number: 'Number', code: 'Sign-in code in the text', file: 'File name', files: 'Number of files', battery: 'Battery', device: 'Device',
  network: 'Network', artist: 'Artist', time: 'Time', date: 'Date', choice: 'What you chose', answer: 'What the address answered', count: 'Round of the repeat',
};

const map = (l) => new Map(l.map((x) => [x.type, x]));
module.exports = { TRIGGERS, CONDITIONS, STEPS, VALUES, T: map(TRIGGERS), C: map(CONDITIONS), S: map(STEPS), any, has, base };
