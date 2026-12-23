// TwinDesk plugins. GPL-3.0, see LICENSE.
// Runs the automations that are on. It listens only to the events they use, from the first that needs one to the last;
// with all of them off there is no listener, no timer and no shortcut.
//
//   new Engine(env)   env: what the app gives, by main.js (and made up in the tests):
//     now() after(ms, fn) → stop, on(event, fn, options) → stop, why(event), state(event), devices(), phones(), name(id), action(id, args),
//     confirm(o), notify?, copy(text), send(paths, device), phone?, control?, choose(o, run), fetch, shortcut(id, keys, fn) → {ok, why},
//     vars, save(), changed(), list() → automations, history [], off(automation, why)
//   sync()            after any change to the list
//   start(a, o)       o: {by, values?, payload?, test?, chain?} → the history's entry, once it's over
//   stop(id?)         one, or all of them
//
// What keeps an automation from running wild: what it copies itself starts nothing; one whose steps can bring about what
// starts it (loops()) is held back for a minute when it does so quickly, and switched off the third time; perMinute and
// cooldown; one run at a time; the time limit; MAX_STEPS in a run; no automation inside itself.
'use strict';

const M = require('./model.js');
const D = require('./defs.js');
const { check } = require('./conditions.js');
const { DO } = require('./steps.js');
const { Schedule } = require('./schedule.js');

const HISTORY = 200, TRACE = 60, QUEUE = 10, CHAIN = 5, MAX_STEPS = 500, WAITING = 20;
const QUICK_MS = 5000, STREAK = 5, HOLD_MS = 60000, HOLDS = 3, FORGET_MS = 600000, ECHO_MS = 10000, SEED_MS = 5000;
// Told once as it is when watching begins: nothing happened.
const SEED = ['app.front', 'media', 'computer.battery'];

// What a step can bring about, as the triggers' families. '*': anything.
const CAUSES = { ask: ['front'], choose: ['front'], link: ['front', 'media'], files: ['file'], sms: ['sms', 'notification'], reply: ['sms', 'notification'], call: ['call', 'media'], phonemedia: ['media'], toggle: ['wifi', 'device'], home: ['kvm'], setting: ['kvm', 'device', 'clipboard'], web: ['*'] };
const ACTS = [[/^script$/, ['*']], [/^(keys|text|clip\.)/, ['clipboard', 'front', 'media', 'lock']], [/^(app|open|win\.|sys\.(desktop|overview|switcher))/, ['front', 'media']], [/^(media|spotify)/, ['media', 'front']], [/^sys\.(lock|sleep)/, ['lock', 'wifi', 'device']], [/^bt\./, ['device', 'media']], [/^phone\.sendfile/, ['file']]];
const causes = (s) => (s.type === 'action' ? (ACTS.find(([re]) => re.test(s.id)) || [0, []])[1] : CAUSES[s.type] || []);

// The automations that can start themselves, directly or through others that are on → Set of ids
function loops(list) {
  const next = new Map(list.map((a) => {
    const all = [...M.walk(a.do)], out = new Set(all.flatMap(causes)), to = new Set(all.filter((s) => s.type === 'run').map((s) => s.automation));
    for (const b of list) if (b.when.some((t) => { const { family } = D.T.get(t.type); return out.has(family) || (out.has('*') && !['time', 'shortcut'].includes(family)); })) to.add(b.id);
    return [a.id, to];
  }));
  return new Set(list.map((a) => a.id).filter((id) => {
    const seen = new Set(), todo = [...next.get(id)];
    while (todo.length) { const x = todo.pop(); if (x === id) return true; if (!seen.has(x)) { seen.add(x); todo.push(...(next.get(x) || [])); } }
    return false;
  }));
}

// One run: its values, and its end. Every wait goes through guard(), so a stopped run ends at once.
class Run {
  constructor(engine, a, o) {
    const { env } = engine, p = o.payload || {};
    Object.assign(this, { engine, auto: a, by: o.by, test: !!o.test, chain: [...(o.chain || []), a.id], device: p.device || o.device || '', files: o.files || (Array.isArray(p.paths) ? p.paths : []), replyTo: o.replyTo || null, steps: [], n: 0, over: null, asked: a.allowed || a.from !== 'import' });
    const d = new Date(env.now()), two = (n) => String(n).padStart(2, '0');
    this.values = Object.assign(Object.create(null), { time: `${two(d.getHours())}:${two(d.getMinutes())}`, date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, device: this.device ? env.name(this.device) : '' }, o.values);
    this.get = (k) => (k in this.values ? this.values[k] : Object.hasOwn(env.vars, k) ? env.vars[k] : undefined);
    this.stops = new Set();
    this.stopped = new Promise((_, no) => { this.no = no; });
    this.stopped.catch(() => {});
  }
  fill(text, max) { return M.fill(text, this.get, max); }
  onStop(fn) { this.stops.add(fn); return () => this.stops.delete(fn); }
  // result: done | nothing | failed | stopped
  end(result, why) { if (!this.over) { this.over = { result, why }; for (const fn of [...this.stops]) fn(); this.no(new Error(why)); } }
  guard(p) { return Promise.race([p, this.stopped]); }
  sleep(ms) { let off; const w = new Promise((go) => { off = this.engine.env.after(ms, go); }); const un = this.onStop(() => off()); return w.then(un); }
}

class Engine {
  constructor(env) {
    this.env = env;
    this.heard = new Map(); // 'event' or 'computer.idle:600' → {stop, since}
    this.was = new Map(); // event → device → its last payload
    this.running = new Map(); // id → its Run
    this.queues = new Map(); // id → [start]
    this.stats = new Map(); // id → {starts, ended, streak, held, holds, last, pending, no}
    this.keys = new Map(); // shortcut → {keys, why}
    this.echo = [];
    this.loopy = new Set();
    this.times = null;
    env.copied = (text) => { this.echo = this.echo.filter((e) => env.now() - e.at < ECHO_MS).slice(-20); this.echo.push({ text, at: env.now() }); };
  }

  active() { return this.env.paused ? [] : this.env.list().filter((a) => a.on); }

  // ---- what is watched ----

  sync() {
    const { env } = this;
    const on = this.active(), want = new Map(), times = [], keys = new Map();
    for (const a of on) a.when.forEach((t, i) => {
      const id = `${a.id}/${i}`;
      if (t.type === 'time' || t.type === 'every') times.push([id, t]);
      else if (t.type === 'shortcut') keys.set(id, t.keys);
      else for (const e of D.T.get(t.type).events) want.set(e === 'computer.idle' ? `${e}:${t.minutes * 60}` : e, e);
    });
    if (times.length) want.set('computer.awake', 'computer.awake');
    for (const [k, h] of this.heard) if (!want.has(k)) { this.heard.delete(k); this.was.delete(k); h.stop(); }
    for (const [k, e] of want) if (!this.heard.has(k)) this._listen(k, e);
    if (times.length && !this.times) this.times = new Schedule({ now: env.now, after: env.after, fire: (id, t, late) => this._due(id, t, late), missed: (id, t) => this._missed(id, t) });
    if (this.times) this.times.set(times);
    if (!times.length) this.times = null;
    for (const [id, k] of this.keys) if (keys.get(id) !== k.keys) { this.keys.delete(id); env.shortcut(id, '', null); }
    for (const [id, k] of keys) if (!this.keys.has(id)) { const r = env.shortcut(id, k, () => this._due(id, { type: 'shortcut' })); this.keys.set(id, { keys: k, why: r.ok ? '' : r.why }); }
    this.loopy = loops(on);
    const ids = new Set(env.list().map((a) => a.id));
    for (const id of this.stats.keys()) if (!ids.has(id)) this.stats.delete(id);
    for (const [id, r] of this.running) if (!r.test && !on.some((a) => a.id === id) && r.by !== 'you') this.stop(id, 'It was switched off');
  }

  _listen(key, event) {
    const { env } = this, h = { since: env.now(), stop: () => {} };
    this.heard.set(key, h);
    this.was.set(key, new Map());
    if (event === 'computer.awake') { h.stop = env.on(event, () => this.times && this.times.check()); return; }
    h.stop = env.on(event, (x) => this._event(key, event, x), event === 'computer.idle' ? { seconds: Number(key.split(':')[1]) } : undefined);
    // How it is now, so that a change can be told from it.
    const was = this.was.get(key), first = (device, x) => { if (this.was.get(key) === was && !was.has(device)) was.set(device, x); };
    if (event === 'wifi') Promise.resolve(env.state('wifi')).then((x) => x && first('', x), () => {});
    if (event === 'battery') for (const p of env.phones()) if (Number.isFinite(p.battery)) first(p.id, { device: p.id, level: p.battery, charging: p.charging });
  }

  _event(key, event, x) {
    const { env } = this;
    const mem = this.was.get(key);
    if (!mem || !x) return;
    const from = event === 'kvm' ? '' : x.device || '', was = mem.get(from);
    if (mem.size < 100 || mem.has(from)) mem.set(from, x);
    if (!was && !from && SEED.includes(event) && env.now() - this.heard.get(key).since < SEED_MS) return;
    if (event === 'clipboard' && this.echo.some((e) => e.text === x.text && env.now() - e.at < ECHO_MS)) return;
    for (const a of this.active()) {
      const t = a.when.find((w) => D.T.get(w.type).events.includes(event) && (event !== 'computer.idle' || key === `${event}:${w.minutes * 60}`) && D.T.get(w.type).hit(w, x, was));
      if (t) this.trigger(a, t, x);
    }
  }

  trigger(a, t, x, more = {}) {
    const def = D.T.get(t.type);
    const values = {};
    for (const [k, v] of Object.entries(def.values(x))) values[k] = typeof v === 'number' ? v : M.lines(String(v || ''));
    if (def.family === 'device' && x.name) values.device = M.line(x.name); // it may be gone by now
    const replyTo = t.type === 'sms' ? { number: x.from, device: x.device } : t.type === 'notification' && x.reply ? { id: x.id, device: x.device } : null;
    return this.start(a, { by: def.label, event: true, family: def.family, payload: x, values, replyTo, ...more });
  }

  _find(key) { const [id, i] = key.split('/'); const a = this.active().find((x) => x.id === id); return a && a.when[i] ? a : null; }
  _due(key, t, late) { const a = this._find(key); if (a) this.start(a, { by: D.T.get(t.type).label + (late ? ', late' : ''), event: true, family: t.type }); }
  _missed(key, t) { const a = this._find(key); if (a) this._note(a, { by: D.T.get(t.type).label, result: 'nothing', why: `The computer slept at ${t.at}` }); }

  // ---- runs ----

  stat(id) { let s = this.stats.get(id); if (!s) this.stats.set(id, s = { starts: [], ended: -Infinity, last: -Infinity, streak: 0, held: 0, holds: 0, pending: 0, no: 0 }); return s; }

  _note(a, x) {
    const { history } = this.env, now = this.env.now(), last = history[0];
    if (last && last.id === a.id && x.result === 'nothing' && last.result === 'nothing' && last.why === x.why && !x.steps) { last.n = (last.n || 1) + 1; last.at = now; this.env.changed(); return last; }
    const e = { id: a.id, name: a.name, at: now, by: x.by, result: x.result, why: M.line(x.why || '', 300), ...(x.steps && x.steps.length ? { steps: x.steps } : {}), ...(x.ms ? { ms: x.ms } : {}) };
    history.unshift(e);
    history.length = Math.min(history.length, HISTORY);
    this.env.save();
    this.env.changed();
    return e;
  }

  // Why it may not start now, or ''. Only for what starts by itself.
  _held(a, s, o) {
    const now = this.env.now();
    if (s.held > now) return 'It seems to start itself: held back for a minute';
    const since = now - s.last;
    if (a.cooldown && since >= 0 && since < a.cooldown * 1000) return `It ran less than ${a.cooldown} seconds ago`;
    s.starts = s.starts.filter((t) => now - t < 60000 && t <= now);
    if (s.starts.length >= a.perMinute) return `It ran ${a.perMinute} times in a minute`;
    if (o.family === 'time' || o.family === 'every' || o.family === 'shortcut' || !this.loopy.has(a.id)) return '';
    s.streak = this.running.has(a.id) || now - s.ended < QUICK_MS ? s.streak + 1 : 0;
    if (s.streak < STREAK) return '';
    s.streak = 0;
    s.holds = now - (s.heldAt || 0) < FORGET_MS ? s.holds + 1 : 1;
    s.heldAt = now;
    s.held = now + HOLD_MS;
    if (s.holds >= HOLDS) { this.env.off(a, 'it kept starting itself'); return 'It kept starting itself: switched off'; }
    return 'It seems to start itself: held back for a minute';
  }

  async start(a, o = {}) {
    const { env } = this, s = this.stat(a.id), by = o.by || 'you';
    const nothing = (why) => this._note(a, { by, result: 'nothing', why });
    if (o.event && s.held > env.now()) return nothing('It seems to start itself: held back for a minute');
    if (s.pending >= WAITING) return nothing('Too much at once');
    const run = new Run(this, a, { ...o, by });
    // You pressed Run or Test: the conditions are for what starts by itself.
    if (o.event || o.chain) {
      s.pending++;
      let r;
      try { r = await check(a.if, a.match, env, run); } catch (e) { r = { ok: false, why: e.message }; } finally { s.pending--; }
      if (!r.ok) return nothing(r.why);
      if (o.event && !this.active().some((x) => x.id === a.id)) return nothing('It was switched off');
      const why = o.event ? this._held(a, s, o) : '';
      if (why) return nothing(why);
    }
    const now = this.running.get(a.id);
    if (now) {
      if (a.busy === 'skip' || o.test) return nothing('It was still running');
      if (a.busy === 'queue') {
        const q = this.queues.get(a.id) || [];
        if (q.length >= QUEUE) return nothing('Too many were waiting');
        this.queues.set(a.id, q);
        return new Promise((done) => { q.push({ go: () => done(this._run(run, s)), drop: () => done(nothing('Stopped while it waited')) }); });
      }
      now.end('stopped', 'It started again');
    }
    return this._run(run, s);
  }

  async _run(run, s) {
    const { env } = this, { auto: a } = run, at = env.now();
    this.running.set(a.id, run);
    s.starts.push(at);
    s.last = at;
    env.changed();
    const limit = env.after(a.limit * 60000, () => run.end('stopped', `It took longer than ${a.limit} ${a.limit === 1 ? 'minute' : 'minutes'}`));
    let failed = '';
    try { failed = await this._steps(a.do, run); } catch (e) { if (!run.over) failed = M.line(e.message, 300) || 'It failed'; }
    const over = run.over || (failed ? { result: 'failed', why: failed } : { result: 'done', why: '' });
    run.end(over.result, over.why); // what still runs of it is let go
    limit();
    s.ended = env.now();
    if (this.running.get(a.id) === run) {
      this.running.delete(a.id);
      const q = this.queues.get(a.id);
      if (q) { const n = q.shift(); if (!q.length) this.queues.delete(a.id); if (n) n.go(); }
    }
    return this._note(a, { by: run.test ? 'a test' : run.by, ...over, steps: run.steps, ms: Math.max(0, env.now() - at) });
  }

  // → what failed, when it goes on after that ('' when nothing did)
  async _steps(list, run) {
    let failed = '';
    for (const st of list) {
      if (run.over) throw new Error(run.over.why);
      if (++run.n > MAX_STEPS) { run.end('stopped', `More than ${MAX_STEPS} steps in one run`); throw new Error(run.over.why); }
      const e = { label: D.S.get(st.type).label, ok: true };
      if (st.type === 'action') e.label = st.id;
      if (run.steps.length < TRACE) run.steps.push(e);
      try { failed = await this._step(st, run) || failed; } catch (x) {
        const said = run.over && run.over.result === 'done'; // Stop here
        e.ok = !!said;
        if (!said) e.why = M.line(x.message, 200);
        if (run.over || !run.auto.keepGoing) throw x;
        failed = e.why || 'A step failed';
      }
    }
    return failed;
  }

  async _step(s, run) {
    const { env } = this;
    if (s.type === 'if') { const r = await run.guard(check(s.if, s.match, env, run)); return this._steps(r.ok ? s.then : s.else, run); }
    if (s.type === 'repeat') { let f = ''; for (let i = 1; i <= s.times; i++) { run.values.count = i; f = await this._steps(s.steps, run) || f; } return f; }
    if (s.type === 'run') {
      const b = env.list().find((x) => x.id === s.automation);
      if (!b) throw new Error('That automation is gone');
      if (!b.on) throw new Error(`${b.name} is off`);
      if (run.chain.includes(b.id)) throw new Error(`${b.name} would run itself`);
      if (run.chain.length >= CHAIN) throw new Error('Too many automations inside each other');
      const off = run.onStop(() => { const r = this.running.get(b.id); if (r && r.chain.includes(run.auto.id)) r.end('stopped', `${run.auto.name} was stopped`); });
      try {
        const r = await run.guard(this.start(b, { by: run.auto.name, chain: run.chain, values: { ...run.values }, device: run.device, files: run.files, replyTo: run.replyTo }));
        if (r.result === 'failed' || r.result === 'stopped') throw new Error(`${b.name}: ${r.why}`);
      } finally { off(); }
      return '';
    }
    if (!run.asked && M.riskOf(s)) await this._mayI(run);
    await run.guard(DO[s.type](s, env, run));
    if (run.over) throw new Error(run.over.why);
    return '';
  }

  // Somebody else's automation, before its first step that could do harm: one question for all of them in this run.
  async _mayI(run) {
    const { env } = this, a = run.auto, s = this.stat(a.id);
    const detail = M.risks(a, env.names()).map((r) => `${r.why}: ${r.text}`).join('\n');
    if (detail.length > 7500) throw new Error('It has more to show than a question can: open it in Automations and allow it there');
    const r = await run.guard(env.confirm({ title: `Let “${a.name}” do this?`, body: 'You got this automation from a file.', detail, allow: 'Allow once', deny: 'Don’t allow', timeout: 120000 }));
    if (r === 'always') env.allow(a);
    if (r === 'once' || r === 'always') { run.asked = true; s.no = 0; return; }
    if (++s.no >= 3 && a.on) { env.off(a, 'you didn’t allow what it does'); s.no = 0; }
    run.end('nothing', 'You didn’t allow it');
    throw new Error('You didn’t allow it');
  }

  stop(id, why = 'You stopped it') {
    for (const k of id ? [id] : [...this.queues.keys()]) { const q = this.queues.get(k); this.queues.delete(k); for (const x of q || []) x.drop(); }
    for (const [k, r] of [...this.running]) if (!id || k === id) r.end('stopped', why);
  }

  dispose() {
    this.stop(undefined, 'TwinDesk or the plugin was closed');
    for (const h of this.heard.values()) h.stop();
    this.heard.clear();
    if (this.times) this.times.stop();
    this.times = null;
    for (const id of this.keys.keys()) this.env.shortcut(id, '', null);
    this.keys.clear();
  }
}

module.exports = { Engine, loops, STREAK, HOLDS, HOLD_MS };
