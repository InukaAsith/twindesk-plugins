// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What its settings page shows (ui/settings.html), as data: [{id, title, cards: [{title, note, rows}]}]. A row is one of its
// settings as the control that changes it, or a control of its own: {label, hint, kind, op, args, value, …}.
'use strict';

const { settings } = require('../twindesk-plugin.json');
const Pictures = require('./pictures.js');

const DEF = new Map(settings.map((x) => [x.key, x]));
// How a number moves on its slider: [step, unit]
const STEPS = { wider: [5, '%'], taller: [5, '%'], moveX: [1, 'px'], moveY: [1, 'px'], atX: [0.5, '%'], atY: [0.5, '%'], edge: [20, 'ms'], wait: [50, 'ms'], stay: [1, 's'], focus: [1, 'min'], rest: [1, 'min'], remind: [1, 'min'] };
const LIVE = ['wider', 'taller', 'moveX', 'moveY', 'atX', 'atY']; // seen as it is dragged

function pages(o) {
  const { s, KEYS, ACTIONS } = o;
  const row = (key, more) => {
    const d = DEF.get(key), r = { key, label: d.label, hint: d.hint || '', op: 'set', args: { key }, value: s[key] };
    if (d.type === 'bool') r.kind = 'switch';
    else if (d.type === 'choice') { r.kind = 'select'; r.options = d.options; } else if (d.type === 'color') { r.kind = 'color'; r.options = d.options; } else if (d.type === 'number') { const [step, unit] = STEPS[key] || [1, '']; Object.assign(r, { kind: 'slider', min: d.min, max: d.max, step, unit, live: LIVE.includes(key) }); } else Object.assign(r, { kind: 'input', max: d.max });
    return { ...r, ...more };
  };
  const pick = (key, more) => row(key, { kind: 'pick', options: DEF.get(key).options.filter((x) => x.value !== 'auto').map((x) => ({ ...x, image: Pictures.of(key, x.value) })), ...more });
  const rows = (...l) => l.filter(Boolean).map((x) => (typeof x === 'string' ? row(x) : x));
  const spot = o.style === 'spot', round = o.real && o.style === 'notch', manual = s.place === 'manual';
  const move = (key, [min, max]) => max > min && row(key, { min, max, value: Math.min(max, Math.max(min, s[key])) });
  const key = (id, label) => ({ label, hint: o.whyKeys[id] || '', bad: !!o.whyKeys[id], kind: 'keys', op: 'key', args: { id }, value: o.keys[id] || '' });
  return [
    { id: 'position', title: 'Position', cards: [
      { note: o.wayland || '', rows: rows(pick('place', { hint: manual ? 'Drag Notchie on the screen, or use the sliders' : '' }), ...(manual ? ['atX', 'atY'] : o.room ? [move('moveX', o.room.x), move('moveY', o.room.y)] : []), 'taskbar',
        o.displays.length > 1 && row('display', { kind: 'select', options: [{ value: '', label: 'Primary' }, ...o.displays.map((d, i) => ({ value: d.id, label: d.name || `Display ${i + 1}` }))] })) },
    ] },
    { id: 'shape', title: 'Shape and size', cards: [
      { rows: rows(pick('style', { value: o.style }), o.real && { label: 'Built-in notch', hint: 'The notch shape surrounds it; other shapes sit below it', kind: 'info', value: round ? 'In use' : 'Not in use' }, pick('size'), ...(round || spot ? [] : ['wider', 'taller'])) },
      { title: 'Closed shape', rows: rows(!round && !spot && pick('width'), !spot && pick('clock'), pick('right'), s.right === 'bars' && 'waves') },
    ] },
    { id: 'look', title: 'Appearance', cards: [{ rows: rows(pick('theme'), 'accent', 'tabColors') }, { title: 'Motion', rows: rows('motion', pick('alive'), { label: 'Preview', kind: 'button', button: 'Show', op: 'try' }) }] },
    { id: 'face', title: 'Face', cards: [{ rows: rows(pick('face')) }, ...(s.face === 'none' ? [] : [{ title: 'Behaviour', rows: rows('look', 'blink', 'sleep', 'acts', 'shift', 'dance') }, { title: 'Performance', rows: rows('frames', 'battery') }])] },
    { id: 'open', title: 'Opening', cards: [
      { rows: rows(pick('peek'), ...(s.peek === 'tray' ? [pick('open')] : [pick('peekOpen'), pick('open', { value: o.opening, options: pick('open').options.filter((x) => x.value !== 'hover') })]), 'wait') },
      { title: 'Hiding', rows: rows('edge', 'tuck', o.full ? { label: DEF.get('full').label, hint: o.full, kind: 'info', value: '' } : 'full') },
      { title: 'Input', rows: rows('wheel') },
    ] },
    { id: 'pages', title: 'Pages', cards: [{ rows: rows('tabMusic', 'tabShelf', ...(o.windows ? ['tabWindows'] : []), 'tabDevices', 'tabNotifs', 'tabToday', 'tabAsk', 'clips', 'tabNote', 'tabRezume', 'tabFocus') }, ...(o.windows && s.tabWindows ? [{ title: 'Windows', rows: rows('desks', o.carry && 'carry') }] : [])] },
    { id: 'media', title: 'Media', cards: [{ rows: rows('devicesMedia', 'lyrics', 'titles') }] },
    { id: 'alerts', title: 'Notifications', cards: [
      { rows: rows('popNotify', o.system && row('sysNotify', o.systemWhy ? { hint: o.systemWhy, bad: true } : {}), 'popCall', 'popFile', 'popSend', 'popSong', 'popDevice', 'popBlue', 'popCharge', 'popRezume') },
      { rows: rows('stay') },
    ] },
    { id: 'time', title: 'Date and calendar', cards: [
      { rows: rows('topClock', s.topClock && 'ring', 'hours', 'week') },
      { title: 'Calendar', rows: rows({ label: 'iCal address', hint: o.calendar.says || (o.calendar.link ? 'Connected. Stored encrypted' : 'Secret address from Google Calendar, Outlook or iCloud. Stored encrypted'), bad: !!o.calendar.says, kind: 'input', password: true, op: 'calendar', value: o.calendar.link, placeholder: 'https://…/basic.ics', max: 2000 }, 'remind') },
      { title: 'Focus timer', rows: rows('focus', 'rest') },
    ] },
    ...(s.tabAsk ? [{ id: 'ask', title: 'Ask', cards: [{ rows: rows({ label: 'Gemini API key', hint: `${o.key ? 'Set' : 'Create one at aistudio.google.com'}. Stored encrypted. Requests go to Google`, kind: 'input', password: true, op: 'gemini', value: o.key, placeholder: 'API key', max: 200 }, ...(o.key ? ['askModel', 'askLanguage'] : [])) }] }] : []),
    { id: 'keys', title: 'Shortcuts', cards: [
      { title: 'Actions', rows: Object.keys(ACTIONS).map((id) => key(id, ACTIONS[id])) },
      { title: 'Open a page', rows: Object.keys(KEYS).filter((id) => !ACTIONS[id] && (id !== 'windows' || o.windows)).map((id) => key(id, KEYS[id])) },
    ] },
    { id: 'privacy', title: 'Privacy', cards: [{ rows: rows('private') }] },
  ];
}

module.exports = { pages };
