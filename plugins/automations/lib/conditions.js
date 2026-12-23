// TwinDesk plugins. GPL-3.0, see LICENSE.
// "Only if" and "If": each condition read at the moment it is asked, and nothing watched for it.
//   check(list, match, env, run) → {ok, why}     why: what stopped it, in words
// Something this computer can't tell is never taken for yes.
'use strict';

const { DAYS } = require('./model.js');
const { any, has } = require('./defs.js');

const KEEP_MS = 2000; // several automations asking the same at once: one look
const minutes = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

async function look(env, name) {
  env.seen ||= new Map();
  const had = env.seen.get(name);
  if (had && Math.abs(env.now() - had.at) < KEEP_MS) return had.value;
  const e = { at: env.now(), value: Promise.resolve(env.state(name)).catch(() => null) };
  env.seen.set(name, e);
  return e.value;
}
const no = (why) => ({ ok: false, why });
const yes = { ok: true, why: '' };
const is = (c, v, name, what) => ((c.is === 'yes') === v ? yes : no(`${name} is ${v ? '' : 'not '}${what}`));

const CHECKS = {
  time(c, env) {
    const d = new Date(env.now()), at = d.getHours() * 60 + d.getMinutes(), a = minutes(c.from), b = minutes(c.to);
    return (a <= b ? at >= a && at < b : at >= a || at < b) ? yes : no(`It is not between ${c.from} and ${c.to}`);
  },
  days: (c, env) => { const d = new Date(env.now()).getDay(); return c.days.includes(d) ? yes : no(`It is ${DAYS[d]}`); },
  from: (c, env, run) => is(c, !!run.device && run.device === c.device, 'What started it', env.name(c.device) || 'that device'),
  connected(c, env) {
    const on = env.devices().some((d) => !c.device || d.id === c.device);
    return is(c, on, c.device ? env.name(c.device) || 'That device' : 'A device', 'connected');
  },
  async battery(c, env) {
    const b = c.device ? env.phones().find((p) => p.id === c.device) : await look(env, 'computer.battery');
    const level = b && (c.device ? b.battery : b.level);
    if (!b || !Number.isFinite(level)) return no('The battery isn’t known');
    if (c.is === 'charging' || c.is === 'unplugged') return !!b.charging === (c.is === 'charging') ? yes : no(`It is ${b.charging ? '' : 'not '}charging`);
    return (c.is === 'below' ? level < c.level : level > c.level) ? yes : no(`The battery is at ${level}%`);
  },
  async front(c, env) {
    const x = await look(env, 'app.front');
    return x ? is(c, any(c.app, (p) => has(x.app, p)), c.app, 'in front') : no('Which app is in front isn’t known');
  },
  async network(c, env) {
    const x = await look(env, 'wifi');
    return x ? is(c, !!x.ssid && x.ssid.toLowerCase() === c.network.toLowerCase(), 'The Wi-Fi', c.network) : no('The Wi-Fi network isn’t known');
  },
  async locked(c, env) {
    const x = await look(env, 'computer.locked');
    return x ? is(c, x.locked, 'This computer', 'locked') : no('Whether it is locked isn’t known');
  },
  value(c, env, run) {
    const v = String(run.get(c.name) ?? ''), to = run.fill(c.to), a = v.trim().toLowerCase(), b = to.trim().toLowerCase();
    const n = Number(a.replace(',', '.')), m = Number(b.replace(',', '.')), both = a !== '' && b !== '' && Number.isFinite(n) && Number.isFinite(m);
    const ok = { is: a === b || (both && n === m), not: !(a === b || (both && n === m)), contains: a.includes(b), lacks: !a.includes(b), empty: !a, some: !!a, less: both && n < m, more: both && n > m }[c.is];
    return ok ? yes : no(`${c.name} doesn’t fit`); // never what it says: that may be a message
  },
};

async function check(list, match, env, run) {
  const whys = [];
  for (const c of list) {
    const r = await CHECKS[c.type](c, env, run);
    if (r.ok && match === 'any') return yes;
    if (!r.ok) { if (match !== 'any') return r; whys.push(r.why); }
  }
  return whys.length ? no(whys.join('; ').slice(0, 300)) : yes;
}

module.exports = { check, CHECKS };
