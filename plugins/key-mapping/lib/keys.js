// TwinDesk plugins. GPL-3.0, see LICENSE.
// The keys a control can have, by where they sit on a keyboard (KeyboardEvent.code), so a layout works on any keyboard,
// and the mouse's, the wheel's and a controller's. A key together with others is written "Ctrl+Digit1" or "KeyL+Digit6":
// the last one is pressed while the others are held.
'use strict';

const LABELS = Object.create(null);
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') LABELS['Key' + c] = c;
for (let i = 0; i < 10; i++) { LABELS['Digit' + i] = String(i); LABELS['Numpad' + i] = 'Num ' + i; }
for (let i = 1; i <= 24; i++) LABELS['F' + i] = 'F' + i;
Object.assign(LABELS, {
  // either side's
  Ctrl: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Meta: 'Win/Cmd',
  ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', AltLeft: 'Left Alt', AltRight: 'Right Alt', MetaLeft: 'Left Win/Cmd', MetaRight: 'Right Win/Cmd',
  Space: 'Space', Tab: 'Tab', Enter: 'Enter', Escape: 'Esc', Backspace: 'Backspace', Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', CapsLock: 'Caps',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`',
  IntlBackslash: '<', IntlRo: 'Ro', IntlYen: '¥', Lang1: 'Lang 1', Lang2: 'Lang 2', Convert: 'Convert', NonConvert: 'NonConvert', KanaMode: 'Kana', ContextMenu: 'Menu', Pause: 'Pause', ScrollLock: 'ScrLk',
  NumLock: 'NumLk', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter', NumpadEqual: 'Num =', NumpadComma: 'Num ,',
  Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse back', Mouse4: 'Mouse forward', WheelUp: 'Wheel up', WheelDown: 'Wheel down',
});
// A controller's buttons in the browser's standard order (names as on an Xbox one), and its sticks as directions.
['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'].forEach((n, i) => { LABELS['Pad' + i] = 'Pad ' + n; });
for (const [s, n] of [['L', 'Left stick'], ['R', 'Right stick']]) for (const [d, a] of [['Up', '↑'], ['Down', '↓'], ['Left', '←'], ['Right', '→']]) LABELS[`Pad${s}${d}`] = `${n} ${a}`;

const MAX_PARTS = 3;
// A key as written in a file → the same, or null when it isn't one.
function key(v) {
  if (typeof v !== 'string' || v.length > 80) return null;
  const parts = v.split('+');
  if (parts.length > MAX_PARTS || new Set(parts).size !== parts.length || !parts.every((p) => p in LABELS)) return null;
  // The wheel turns, it isn't held: only ever the last.
  return parts.slice(0, -1).some((p) => p.startsWith('Wheel')) ? null : v;
}
const label = (v) => String(v || '').split('+').map((p) => LABELS[p] || p).join(' + ');
// One a script may type on the phone, and the switch to typing: the keyboard's alone.
const board = (v) => (typeof v === 'string' && v in LABELS && !/^(Mouse|Wheel|Pad(\d|L|R))/.test(v) && !['Ctrl', 'Shift', 'Alt', 'Meta'].includes(v) ? v : null);

module.exports = { LABELS, MAX_PARTS, key, label, board };
