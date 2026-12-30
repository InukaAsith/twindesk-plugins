// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// The Today tab: what a calendar link (iCal, .ics) says of the next day or two, repeated events too, and the meeting's link.
'use strict';

const DAY = 86400000;
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MEET = /https:\/\/(?:[\w-]+\.)?(?:zoom\.us\/(?:j|my|w)\/|meet\.google\.com\/|teams\.microsoft\.com\/(?:l\/meetup-join|meet)\/|teams\.live\.com\/meet\/|[\w-]+\.webex\.com\/|webex\.com\/)[^\s"<>\\]+/i;
const MAX = 5e6;

const text = (v) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// The clock of a time zone at a moment, as if it were UTC; what isn't known is this computer's own.
const clocks = new Map();
function wall(zone, t) {
  if (!clocks.has(zone)) { let f = null; try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone || undefined, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch (_) { f = new Intl.DateTimeFormat('en-US', { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } clocks.set(zone, f); }
  const p = Object.fromEntries(clocks.get(zone).formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
// A time on that clock → the moment.
function moment(zone, w) {
  if (zone === 'UTC') return w;
  let t = w - (wall(zone, w) - w);
  t = w - (wall(zone, t) - t);
  return t;
}
// "20260102T090000Z" → {wall, zone, day}
function when(value, zone) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  return { wall: Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0, m[6] || 0), zone: m[7] ? 'UTC' : zone || '', day: m[4] === undefined };
}

function events(ics) {
  const out = [];
  let e = null, inside = 0;
  for (const line of String(ics).slice(0, MAX).replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const i = /^([A-Za-z-]+)((?:;[^:";]+=(?:"[^"]*"|[^:;"]*))*):(.*)$/.exec(line);
    if (!i) continue;
    const name = i[1].toUpperCase(), value = i[3], zone = (/;TZID="?([^":;]+)"?/i.exec(i[2]) || [])[1];
    if (name === 'BEGIN') { if (value === 'VEVENT') { e = { out: [], rule: null }; inside = 0; } else if (e) inside += 1; continue; }
    if (name === 'END') { if (value === 'VEVENT') { if (e && e.start) out.push(e); e = null; } else if (e) inside -= 1; continue; }
    if (!e || inside) continue; // an alarm's own lines
    if (name === 'DTSTART') e.start = when(value, zone);
    else if (name === 'DTEND') e.end = when(value, zone);
    else if (name === 'DURATION') { const d = /P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(value); if (d) e.lasts = (((Number(d[1]) || 0) * 7 + (Number(d[2]) || 0)) * 24 + (Number(d[3]) || 0)) * 3600000 + (Number(d[4]) || 0) * 60000; } else if (name === 'SUMMARY') e.title = text(value).slice(0, 200);
    else if (name === 'LOCATION') e.place = text(value).slice(0, 200);
    else if (name === 'UID') e.uid = value;
    else if (name === 'STATUS') e.off = value === 'CANCELLED';
    else if (name === 'RRULE') e.rule = Object.fromEntries(value.toUpperCase().split(';').map((x) => x.split('=')));
    else if (name === 'EXDATE') for (const v of value.split(',')) { const w = when(v, zone); if (w) e.out.push(moment(w.day ? '' : w.zone, w.wall)); }
    else if (name === 'RECURRENCE-ID') { const w = when(value, zone); if (w) e.instead = moment(w.day ? '' : w.zone, w.wall); }
    if (['LOCATION', 'DESCRIPTION', 'URL', 'X-GOOGLE-CONFERENCE', 'X-MICROSOFT-SKYPETEAMSMEETINGURL'].includes(name) && !e.join) e.join = (MEET.exec(text(value)) || [''])[0];
  }
  return out;
}

// Whether a repeated event is on that day; both as days of its own clock.
function on(rule, first, day) {
  const a = new Date(first), d = new Date(day), every = Math.max(1, Number(rule.INTERVAL) || 1), n = Math.round((day - first) / DAY);
  const by = (rule.BYDAY || '').split(',').filter(Boolean), months = (d.getUTCFullYear() - a.getUTCFullYear()) * 12 + d.getUTCMonth() - a.getUTCMonth();
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(), date = d.getUTCDate();
  // "2TU": the second Tuesday, "-1FR": the last Friday
  const fits = () => by.some((x) => { const m = /^([+-]?\d+)?(\w\w)$/.exec(x); if (!m || DAYS[d.getUTCDay()] !== m[2]) return false; const k = Number(m[1]) || 0; return !k || (k > 0 ? Math.ceil(date / 7) === k : Math.ceil((last - date + 1) / 7) === -k); });
  if (rule.BYMONTH && !rule.BYMONTH.split(',').includes(String(d.getUTCMonth() + 1))) return false;
  switch (rule.FREQ) {
    case 'DAILY': return n % every === 0 && (!by.length || fits());
    case 'WEEKLY': { const start = DAYS.indexOf(rule.WKST || 'MO'), back = (x) => (x.getUTCDay() - start + 7) % 7, weeks = Math.round((n + back(a) - back(d)) / 7); return weeks % every === 0 && (by.length ? fits() : d.getUTCDay() === a.getUTCDay()); }
    case 'MONTHLY': return months % every === 0 && (by.length ? fits() : rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').some((x) => (Number(x) > 0 ? Number(x) === date : last + Number(x) + 1 === date)) : date === a.getUTCDate());
    case 'YEARLY': return (d.getUTCFullYear() - a.getUTCFullYear()) % every === 0 && (rule.BYMONTH || d.getUTCMonth() === a.getUTCMonth()) && (by.length ? fits() : date === (Number(rule.BYMONTHDAY) || a.getUTCDate()));
    default: return false;
  }
}

// What is on from one moment to another, the soonest first: [{title, place, join, start, end, day}]
function between(all, from, to, most = 40) {
  const moved = new Map();
  for (const e of all) if (e.instead !== undefined) { if (!moved.has(e.uid)) moved.set(e.uid, new Set()); moved.get(e.uid).add(e.instead); }
  const out = [];
  for (const e of all) {
    if (e.off) continue;
    const zone = e.start.day ? '' : e.start.zone, first = moment(zone, e.start.wall);
    const lasts = e.end ? Math.max(0, moment(e.end.day ? '' : e.end.zone, e.end.wall) - first) : e.lasts || (e.start.day ? DAY : 0);
    const add = (start) => { if (start < to && start + Math.max(lasts, 60000) > from) out.push({ title: e.title || 'Busy', place: e.place || '', join: e.join || '', start, end: start + lasts, day: e.start.day }); };
    if (!e.rule || e.instead !== undefined) { add(first); continue; }
    const day0 = Math.floor(e.start.wall / DAY) * DAY, clock = e.start.wall - day0;
    const until = e.rule.UNTIL ? when(e.rule.UNTIL) : null, stop = until ? (until.day ? moment('', until.wall + DAY - 1000) : moment(until.zone, until.wall)) : Infinity;
    const lastDay = Math.floor((wall(zone, Math.min(to, stop)) + DAY) / DAY) * DAY;
    let left = Number(e.rule.COUNT) || Infinity, day = day0;
    if (left === Infinity) day = Math.max(day0, Math.floor((wall(zone, from) - lasts) / DAY) * DAY - DAY);
    for (; day <= lastDay && left > 0; day += DAY) {
      if (day !== day0 && !on(e.rule, day0, day)) continue;
      left -= 1;
      const start = moment(zone, day + clock);
      if (start > stop) break;
      if (e.out.includes(start) || (moved.has(e.uid) && moved.get(e.uid).has(start))) continue;
      add(start);
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end).slice(0, most);
}

class Calendar {
  constructor(get = (...a) => fetch(...a)) { this.get = get; this.all = []; this.at = 0; this.link = ''; }

  // A link people paste: webcal:// is https://.
  static link(v) { try { const u = new URL(String(v).trim().replace(/^webcals?:/i, 'https:')); return u.protocol === 'https:' ? u.href : ''; } catch (_) { return ''; } }
  set(link) { if (link !== this.link) { this.link = link; this.all = []; this.at = 0; } }
  async read(older = 0) {
    if (!this.link || Date.now() - this.at < older) return;
    const link = this.link, r = await this.get(link, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
    if (!r.ok) throw new Error(`The calendar said ${r.status}`);
    const t = await r.text();
    if (!/BEGIN:VCALENDAR/.test(t.slice(0, 2000))) throw new Error('That link isn’t a calendar');
    if (link === this.link) { this.all = events(t); this.at = Date.now(); }
  }
  range(from, to) { return between(this.all, from, to, 400); }
  next(now = Date.now()) { return between(this.all, now, now + 2 * DAY); }
}

module.exports = { Calendar, events, between };
