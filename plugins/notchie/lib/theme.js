// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Its settings page in TwinDesk's own clothes: it stands on TwinDesk's background, in the colours TwinDesk has now, whatever its
// style or theme. TwinDesk says them (ctx.look); null: its window is closed.
'use strict';

const as = (d) => { const { card: c, btn: b } = d.as; return { ...d, card: { background: c.bg, border: c.border, radius: c.r, shadow: c.sh }, btn: { background: b.bg, border: b.border, radius: b.r, color: b.fg, shadow: b.sh } }; };
const of = (ctx) => ctx.look().then((d) => (d ? as(d) : null), () => null);
module.exports = { of };
