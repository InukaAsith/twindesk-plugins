// TwinDesk plugins. GPL-3.0, see LICENSE.
// Schemes to start from: general ones for a kind of game, held sideways. Each game puts its buttons elsewhere, so the
// controls are moved onto them in the editor.
'use strict';

const M = require('./model.js');

const tap = (key, x, y, o) => ({ type: 'tap', key, x, y, ...o });
const make = (name, note, landscape) => M.scheme({ format: M.FORMAT, version: M.VERSION, name, note, landscape });

module.exports = {
  shooter: make('Shooter', 'F1 starts and stops aiming with the mouse. Hold Alt for the pointer.', [
    { type: 'dpad', x: 0.16, y: 0.72, r: 0.16, far: 0.28, up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', fast: 'ShiftLeft', stick: 'left' },
    { type: 'aim', x: 0.6, y: 0.45, key: 'F1', fire: 'Mouse0', pause: 'Alt', fireAt: { x: 0.86, y: 0.62 }, stick: 'right' },
    tap('Mouse2', 0.93, 0.45), tap('Space', 0.94, 0.72), tap('KeyC', 0.9, 0.9), tap('KeyZ', 0.8, 0.92), tap('KeyR', 0.72, 0.9), tap('KeyF', 0.65, 0.6),
    tap('Digit1', 0.45, 0.92), tap('Digit2', 0.55, 0.92), tap('KeyM', 0.07, 0.12), tap('Tab', 0.04, 0.5),
    tap('Pad7', 0.86, 0.62), tap('Pad0', 0.94, 0.72), tap('Pad2', 0.72, 0.9),
  ]),
  moba: make('MOBA', 'Right click walks. Hold a skill’s key, aim with the mouse, let go. X cancels it.', [
    { type: 'walk', x: 0.15, y: 0.74, r: 0.16, key: 'Mouse2', stop: 'KeyS' },
    { type: 'skill', x: 0.72, y: 0.88, key: 'KeyQ', cancel: 'KeyX' }, { type: 'skill', x: 0.77, y: 0.68, key: 'KeyW', cancel: 'KeyX' }, { type: 'skill', x: 0.88, y: 0.56, key: 'KeyE', cancel: 'KeyX' },
    tap('Space', 0.9, 0.84), tap('KeyD', 0.62, 0.9), tap('KeyF', 0.55, 0.9), tap('KeyB', 0.47, 0.9), tap('Ctrl+Digit1', 0.69, 0.78), tap('Ctrl+Digit2', 0.74, 0.58), tap('Ctrl+Digit3', 0.85, 0.45),
  ]),
  racing: make('Racing', '', [
    tap('KeyA', 0.08, 0.8), tap('KeyD', 0.22, 0.8), tap('KeyW', 0.92, 0.75), tap('KeyS', 0.78, 0.82), tap('Space', 0.7, 0.62), tap('ShiftLeft', 0.92, 0.45), tap('KeyC', 0.95, 0.12),
    tap('PadLLeft', 0.08, 0.8), tap('PadLRight', 0.22, 0.8), tap('Pad7', 0.92, 0.75), tap('Pad6', 0.78, 0.82), tap('Pad0', 0.92, 0.45),
  ]),
  platformer: make('Platformer', '', [
    tap('ArrowLeft', 0.08, 0.82), tap('ArrowRight', 0.22, 0.82), tap('ArrowDown', 0.15, 0.93), tap('Space', 0.92, 0.82), tap('KeyX', 0.8, 0.86), tap('KeyC', 0.88, 0.62),
    tap('Pad14', 0.08, 0.82), tap('Pad15', 0.22, 0.82), tap('Pad0', 0.92, 0.82), tap('Pad2', 0.8, 0.86),
  ]),
};
