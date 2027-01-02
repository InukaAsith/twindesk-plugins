// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The menu's Today page, for lib/menu.js: what is on that day, the to-do list, and the month, as ui/notch.js draws it (drawToday). A task
// is typed on the page.
'use strict';

const Card = require('../card.js');
const { LINE, SUB } = require('./kit.js');

const dayAt = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const eventsOn = (m, key) => { const a = dayAt(key), b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1); return ((m.day && m.day.events) || []).filter((e) => e.start < +b && (e.end > +a || e.start >= +a)); };
const hm24 = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const month = (m, by) => { m.monthAt = by ? m.monthAt + by : 0; m.redraw(); m.days(m.monthAt); };

// That day's, by their time.
function rows(m) {
  const { isle, L, dayOn } = m, now = Date.now(), here = dayOn === m.dayKey(now), hm = (t) => Card.hm(isle, t);
  const events = eventsOn(m, dayOn).filter((e) => !here || e.day || e.end > now || e.start > now).map((e) => {
    const on = e.start <= now && !e.day && e.end > now, mins = Math.round((e.start - now) / 60000);
    return { at: e.day ? '' : hm24(e.start), time: e.day ? '' : hm(e.start), title: L.private ? 'Busy' : e.title, sub: [e.day ? 'All day' : on ? `Now, until ${hm(e.end)}` : here && mins < 60 ? `In ${mins} min` : `Until ${hm(e.end)}`, L.private ? '' : e.place && !/^https?:/.test(e.place) ? e.place : ''].filter(Boolean).join(', '), join: here && e.join };
  });
  const todo = m.tasksOn(dayOn).map((x) => ({ at: x.done ? '99' : x.time || '98', task: x, title: L.private ? 'A task' : x.text, sub: [x.time && hm(+dayAt(x.day) + (Number(x.time.slice(0, 2)) * 60 + Number(x.time.slice(3))) * 60000), x.day < dayOn && `From ${Card.dateOf(dayAt(x.day))}`].filter(Boolean).join(', ') }));
  return [...events, ...todo].sort((a, b) => a.at.localeCompare(b.at));
}

module.exports = {
  size: () => 258,
  open(m) { m.dayOn = m.newDay = m.dayKey(Date.now()); m.monthAt = 0; m.days(); },
  tick(m) { const today = m.dayKey(Date.now()); if (m.newDay !== today) { if (m.dayOn === m.newDay) m.dayOn = today; m.newDay = today; m.days(m.monthAt); } return 0; },
  draw(k, m, x, y, w, h) {
    const { L } = m, side = L.aside, none = m.off('today', 'month'), swap = m.part('today').order[0] === 'month' && !none && !side, right = side || none ? 0 : 188, lx = x + (swap ? 188 : 0), lw = w - right, l = rows(m), now = Date.now(), here = m.dayOn === m.dayKey(now), low = y + h;
    const type = (more) => m.away('today', { box: 'add', day: m.dayOn, ...more });
    if (m.day && !l.length) {
      k.text(m.day.why || (here ? 'Nothing planned today' : `Nothing on ${Card.dateOf(dayAt(m.dayOn))}`), lx, y + 26, lw, SUB, 12, k.soft, { align: 'middle' });
      if (!m.day.linked && here) { const pw = k.pillWide('Add your calendar'); k.pill('link', 'Add your calendar', '', lx + (lw - pw) / 2, y + 35 + SUB, () => m.send('settings')); }
    } else k.scroll('page', lx, y, lw, h - (side ? 222 : 36), (top) => {
      let at = top;
      l.forEach((r, i) => { if (k.seen(at, 38)) this[r.task ? 'task' : 'event'](k, m, r, i, lx, at, lw, type); at += 42; });
      return at - 4 - top;
    });
    if (!L.private) {
      const today = m.tasksOn(m.dayKey(now));
      k.box(lx, low - 30, lw, 30, 11, k.line).text(here ? 'Add a task, 14:00 if you like' : `Add a task for ${Card.dateOf(dayAt(m.dayOn))}`, lx + 11, low - 30, lw - 22, 30, 13, k.soft).hit('add', lx, low - 30, lw, 30, () => type(), { types: true });
      if (today.length) k.text(`${today.filter((t) => t.done).length}/${today.length}`, lx + lw - 91, low - 22.525, 80, 15.525, 11.5, k.soft, { align: 'right' });
    }
    if (!none) this.month(k, m, side || swap ? x : x + w - 162, side ? low - 212 : y, side ? w : 162, side ? 172 : h, side);
  },
  event(k, m, r, _i, x, y, w) {
    const tw = Math.max(40, k.wide(r.time, 12, 400, true)), jw = r.join ? k.pillWide('Join') : 0, bx = x + 9 + tw + 9, bw = w - 18 - tw - 9 - (jw ? jw + 9 : 0), top = y + (38 - LINE - SUB) / 2;
    k.box(x, y, w, 38, 11, k.line).text(r.time, x + 9, y, tw + 1, 38, 12, k.accent, { even: true }).text(r.title, bx, top, bw, LINE, 13, k.fg, { weight: 600 }).text(r.sub, bx, top + LINE, bw, SUB, 12, k.soft);
    if (jw) k.pill(`join ${r.join}`, 'Join', 'go', x + w - 9 - jw, y + 5, () => m.send('join', { url: r.join }));
  },
  task(k, m, r, i, x, y, w, type) {
    const t = r.task, id = `t${i}`, over = m.hover.split(' ')[0] === id, high = LINE + (r.sub ? SUB : 0), top = y + (38 - high) / 2, bx = x + 35, bw = w - 35 - 9 - 24 - 9;
    k.box(x, y, w, 38, 11, k.line).hit(`${id} row`, x, y, w, 38);
    k.button(`${id} tick`, x + 9, y + 10.5, 17, 17, () => { if (!t.done) m.isle.face.act('happy'); m.send('task', { a: 'done', id: t.id, on: !t.done }); }, () => { if (t.done) { k.add({ circle: [x + 17.5, y + 19, 8.5], fill: k.accent }); k.mid('check', x + 9, y + 10.5, 17, 17, 12, '#0b0b0d'); } else k.add({ circle: [x + 17.5, y + 19, 7.75], stroke: k.soft, width: 1.5 }); });
    k.hit(`${id} name`, bx, top, bw, high, () => { if (!m.L.private) type({ edit: t.id }); }, { types: true });
    k.text(r.title, bx, top, bw, LINE, 13, t.done ? k.soft : k.fg, { weight: t.done ? 400 : 600 }); if (t.done) k.box(bx, top + LINE / 2 + 0.7, Math.min(bw, k.wide(r.title, 13)), 1, 0, k.soft);
    if (r.sub) k.text(r.sub, bx, top + LINE, bw, SUB, 12, k.soft);
    if (over) k.round(`${id} off`, 'x', x + w - 33, y + 7, 24, 12, k.soft, () => m.send('task', { a: 'remove', id: t.id })); else k.hit(`${id} off`, x + w - 33, y + 7, 24, 24, () => m.send('task', { a: 'remove', id: t.id }));
  },
  month(k, m, x, y, w, h, side) {
    const { first, days } = m.grid(m.monthAt), cw = w / 7, top = side ? y : y + (h - 42 - days.length / 7 * 25) / 2, today = m.dayKey(Date.now()), which = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
    k.text(which, x, top, w - 44, 22, 12.5, k.fg, { weight: 600, ...k.loose }).hit('which', x, top + 2.5, w - 44, 17, () => { m.dayOn = today; month(m, 0); });
    k.round('before', 'back', x + w - 44, top, 22, 14, k.soft, () => month(m, -1)); k.round('after', 'on', x + w - 22, top, 22, 14, k.soft, () => month(m, 1));
    days.slice(0, 7).forEach((d, i) => k.text(d.toLocaleDateString([], { weekday: 'narrow' }), x + i * cw, top + 26, cw, 13.5, 10, k.soft, { align: 'middle', even: true }));
    days.forEach((d, i) => {
      const key = m.dayKey(d), bx = x + (i % 7) * cw, by = top + 42 + Math.floor(i / 7) * 25, is = key === today, on = key === m.dayOn, other = d.getMonth() !== first.getMonth(), todo = m.tasksOn(key).some((t) => !t.done), busy = todo || eventsOn(m, key).length > 0;
      k.button(`day ${key}`, bx, by, cw, 25, () => { m.dayOn = key; m.redraw(); }, (over) => k.add({ ...(other && { seen: 0.6 }), in: k.apart(() => {
        if (is && on) k.add({ box: [bx - 0.75, by - 0.75, cw + 1.5, 26.5], round: 8.75, stroke: k.fg, width: 1.5 });
        if (is || on || over) k.box(bx, by, cw, 25, 8, is ? k.accent : on ? k.key : k.line);
        k.text(String(d.getDate()), bx, by, cw, 25, 11, is ? '#0b0b0d' : other ? k.soft : k.fg, { align: 'middle', even: true, weight: is ? 700 : 400 });
        if (busy) k.add({ circle: [bx + cw / 2, by + 22, 2], fill: is ? '#0b0b0d' : todo ? k.accent : k.soft });
      }) }));
    });
    k.wheels.push({ box: [x, y, w, h], roll: (by, t) => { if (t - (m.monthRolled || 0) > 250) m.monthBy = 0; m.monthRolled = t; m.monthBy = (m.monthBy || 0) + by; if (Math.abs(m.monthBy) < 50) return; const way = Math.sign(m.monthBy); m.monthBy = 0; month(m, way); } });
  },
};
