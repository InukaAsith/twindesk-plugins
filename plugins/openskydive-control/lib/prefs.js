// TwinDesk plugins. GPL-3.0, see LICENSE.
// What the Mac keeps for each paired phone: the apps switched to "Do without asking", and the last pick.
'use strict';

const fs = require('fs');
const path = require('path');

function createPrefs(dir) {
  const file = () => path.join(dir(), 'prefs.json');
  const all = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { return {}; } };
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const get = (device) => {
    const p = all(), mine = Object.hasOwn(p, device) ? p[device] : {};
    return { auto: list(mine.auto), picked: list(mine.picked) };
  };
  const set = (device, change) => {
    const next = { ...get(device), ...change };
    fs.writeFileSync(file(), JSON.stringify({ ...all(), [device]: next }), { mode: 0o600 });
    return next;
  };
  // At least one app, and every one of them switched on.
  const quiet = (device, ids) => { const { auto } = get(device); return ids.length > 0 && ids.every((id) => auto.includes(id)); };
  return { get, set, quiet };
}

module.exports = { createPrefs };
