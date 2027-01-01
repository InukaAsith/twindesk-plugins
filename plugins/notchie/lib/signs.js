// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// An app without a picture gets a sign of its kind and a colour (the same as APPS in ui/notch.js), for lib/island.js.
'use strict';

const APPS = [[/mail|outlook|proton|thunderbird/i, 'mail', 212],
  [/whats|telegram|signal|messag|chat|sms|discord|slack|teams|messenger|viber|line$|wechat|skype|imo\b/i, 'chat', 152],
  [/calend|agenda/i, 'today', 12],
  [/phone|dialer|call/i, 'call', 140],
  [/photo|insta|gallery|camera|snap|pinterest/i, 'photo', 330],
  [/music|spotify|youtube|deezer|podcast|radio/i, 'music', 350],
  [/bank|pay|wallet|card|money/i, 'card', 186],
  [/shop|store|amazon|ebay|post|parcel|deliver|market/i, 'bag', 30],
  [/weather/i, 'sun', 44],
  [/chrome|firefox|browser|edge|safari|news/i, 'web', 212],
  [/file|drive|cloud|download/i, 'folder', 44],
  [/system|settings|android|windows|update/i, 'chip', 240]];
const sign = (name, pkg) => { const [, s, hue] = APPS.find(([re]) => re.test(name || '') || re.test(pkg || '')) || [null, 'bell', 262]; return [s, hue]; };
const hsl = (h, s, l) => { const a = s / 100 * Math.min(l / 100, 1 - l / 100), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`; };

module.exports = { APPS, sign, hsl };
