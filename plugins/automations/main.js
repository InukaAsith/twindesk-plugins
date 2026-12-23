// TwinDesk plugins. GPL-3.0, see LICENSE.
// Automations: "When this happens, do this". Here the app's plugin API (docs/plugins.md) is handed to the engine, and
// the page's buttons to both.
//   lib/defs.js        what automations are made of       lib/model.js     checks, words, import and export
//   lib/engine.js      watching, running, the limits      lib/schedule.js  times of day, with one timer
//   lib/conditions.js  Only if                            lib/steps.js     what each step does
//   lib/store.js       the file                           ui/              the page
'use strict';

const D = require('./lib/defs.js');
const M = require('./lib/model.js');
const { Engine, loops } = require('./lib/engine.js');
const { Store } = require('./lib/store.js');

exports.activate = (ctx) => {
  const store = new Store({ dir: ctx.dataDir(), after: ctx.after, log: ctx.log });
  const find = (id) => store.list.find((a) => a.id === id) || (() => { throw new Error('That automation is gone'); })();

  // ---- what the app gives ----

  let cat = null; // the actions, asked for when a page or a question needs their names
  const catalog = () => {
    const seen = new Set();
    // What has a step of its own here (lib/defs.js) isn't listed twice.
    return (cat ||= ctx.actions.catalog().filter((x) => !['macro', 'url', 'phone.sendfile'].includes(x.id) && !seen.has(x.id) && seen.add(x.id)));
  };
  const devices = () => {
    const l = ctx.devices ? ctx.devices.list() : ctx.phone ? ctx.phone.devices() : [];
    for (const d of l) if (d.name && store.names[d.id] !== d.name) { store.names[d.id] = d.name; if (store.list.length) store.save(); }
    return l;
  };
  const nameOf = (id) => ctx.deviceName(id) || store.names[id] || '';
  const names = () => ({ device: nameOf, action: (id) => (catalog().find((x) => x.id === id) || {}).label || id, automation: (id) => (store.list.find((a) => a.id === id) || {}).name || '' });

  let telling = null;
  const changed = () => { if (!store.closed) telling ||= ctx.after(150, () => { telling = null; ctx.refresh(); }); };

  const env = {
    now: Date.now, after: ctx.after, on: (name, fn, o) => (ctx.events.names.includes(name) ? ctx.events.on(name, fn, o) : () => {}),
    state: (name) => (ctx.events.now ? ctx.events.now(name) : Promise.resolve(null)),
    devices, phones: () => (ctx.phone ? ctx.phone.devices() : []), name: nameOf, names,
    action: (id, args) => ctx.actions.run({ id, args }), confirm: ctx.confirm, notify: ctx.notify, phone: ctx.phone, control: ctx.control,
    copy: (text) => (ctx.control ? ctx.control.clipboard.set(text) : ctx.clipboard.write(text)),
    send: async (paths, device) => {
      if (ctx.control) return ctx.control.send(paths, device);
      const r = await ctx.actions.run({ id: 'phone.sendfile', args: { paths, ...(device ? { device } : {}) } });
      if (!r.ok) throw new Error(r.why);
      return true;
    },
    choose: (o, run) => new Promise((resolve) => {
      const w = ctx.window.open({ html: 'ui/choose.html', width: 380, height: Math.min(560, 130 + 42 * o.options.length), onTop: true });
      let done = false;
      const end = (v) => { if (done) return; done = true; off(); w.close(); resolve(v); };
      const off = run.onStop(() => end(null));
      w.on('message', (m) => { if (m && Number.isInteger(m.pick)) end(m.pick); });
      w.on('closed', () => end(null));
      w.send(o);
    }),
    fetch: (...a) => fetch(...a),
    shortcut: (id, keys, fn) => (ctx.shortcuts ? ctx.shortcuts.set(id, keys, fn) : { ok: false, why: 'Not in this TwinDesk' }),
    get paused() { return store.paused; }, vars: store.vars, history: store.history, list: () => store.list, save: () => store.save(), changed,
    off: (a, why) => { const x = store.list.find((y) => y.id === a.id); if (!x) return; x.on = false; touched(); if (ctx.notify) ctx.notify(`${x.name} was switched off`, `Because ${why}`); },
    allow: (a) => { const x = store.list.find((y) => y.id === a.id); if (x) { x.allowed = true; touched(); } },
  };
  const engine = new Engine(env);
  const touched = () => { store.save(); engine.sync(); changed(); };
  ctx.onStop(() => { engine.dispose(); store.close(); });
  engine.sync();

  // ---- the page ----

  const ids = () => store.list.map((a) => a.id);
  // Why it can't hear what it waits for, on this computer or with these switches.
  const OFF = { 'hub.calls': 'Calls', 'hub.messages': 'Messages', 'notifs.receive': 'Notifications' };
  const deaf = (a) => [...new Set(a.when.flatMap((t) => {
    const def = D.T.get(t.type);
    const why = def.events.filter(() => !t.device).map((e) => ctx.events.why(e)).find(Boolean); // a phone still tells of its own
    let off = false;
    if (def.needs && ctx.control) try { off = ctx.control.get(def.needs) === false; } catch (_) { /* not in this app */ }
    return [why, off && `${OFF[def.needs]} is off in TwinDesk`].filter(Boolean);
  }))];
  const plain = () => {
    const n = names(), loopy = loops(store.list);
    return store.list.map((a) => ({
      ...a, whenText: a.when.map((t) => M.say(D.T, t, n, true)), doText: a.do.map((s) => M.say(D.S, s, n, true)), problems: M.problems(a, ids()), risks: M.risks(a, n), loops: loopy.has(a.id),
      warn: [...deaf(a), ...a.when.map((_t, i) => (engine.keys.get(`${a.id}/${i}`) || {}).why).filter(Boolean)],
      running: engine.running.has(a.id), last: store.history.find((h) => h.id === a.id) || null,
      next: Math.min(Infinity, ...a.when.map((_t, i) => (engine.times && engine.times.nextAt(`${a.id}/${i}`)) || Infinity)),
    }));
  };
  ctx.state(() => ({ list: plain(), paused: store.paused, history: store.history.slice(0, 100), devices: devices().map((d) => ({ id: d.id, name: d.name })), names: { ...store.names }, vars: { ...store.vars }, note: store.note }));

  const data = (defs) => defs.map(({ hit, values, sample, ...d }) => d);
  ctx.handle('defs', () => ({
    triggers: data(D.TRIGGERS).map((t) => ({ ...t, why: t.events.map((e) => ctx.events.why(e)).find(Boolean) || '' })), conditions: data(D.CONDITIONS), steps: data(D.STEPS), values: D.VALUES,
    actions: catalog(), settings: ctx.control ? ctx.control.list() : [], can: { files: !!ctx.pickFiles },
    examples: require('./lib/examples.js').map((x, i) => ({ n: i, name: x.name, about: x.about })),
  }));
  ctx.handle('apps', () => ctx.actions.apps());
  ctx.handle('pick', () => (ctx.pickFiles ? ctx.pickFiles() : []));

  // What the page may not say of itself: where an automation came from, and that it is allowed.
  const own = (raw) => {
    const was = store.list.find((a) => a.id === (raw && raw.id));
    const a = M.clean(raw);
    return Object.assign(a, { from: was ? was.from : 'me', allowed: was ? was.allowed : false });
  };
  const room = (n) => { if (store.list.length + n > M.MAX.automations) throw new Error(`${M.MAX.automations} automations is the most`); };
  const ready = (a) => { const p = M.problems(a, [...ids(), a.id]); if (p.length) throw new Error(p.join('. ')); };
  ctx.handle('save', ({ automation }) => {
    const a = own(automation), i = store.list.findIndex((x) => x.id === a.id);
    if (a.on) ready(a);
    if (i < 0) { room(1); store.list.push(a); } else store.list[i] = a;
    touched();
    return a.id;
  });
  ctx.handle('on', ({ id, on }) => { const a = find(id); if (on === true) ready(a); a.on = on === true; touched(); });
  ctx.handle('allow', ({ id, allow }) => { find(id).allowed = allow === true; touched(); });
  ctx.handle('remove', ({ id }) => { find(id); engine.stop(id); store.list = store.list.filter((a) => a.id !== id); touched(); });
  ctx.handle('copy', ({ id }) => { room(1); const a = find(id); store.list.push({ ...structuredClone(a), id: M.newId(), name: M.line(`${a.name} (copy)`, 80), on: false }); touched(); });
  ctx.handle('move', ({ id, by }) => { const i = store.list.indexOf(find(id)), j = i + (by < 0 ? -1 : 1); if (!store.list[j]) return; [store.list[i], store.list[j]] = [store.list[j], store.list[i]]; touched(); });
  ctx.handle('example', ({ n }) => { const x = require('./lib/examples.js')[n]; if (!x) throw new Error('No such example'); room(1); const a = M.clean(x); store.list.push(a); touched(); return a.id; });

  ctx.handle('run', ({ id }) => { const a = find(id); ready(a); return engine.start(a, { by: 'you' }); });
  // The one in the editor as it is there, with made-up values of its first trigger.
  ctx.handle('test', ({ automation }) => {
    const a = own(automation), def = a.when[0] && D.T.get(a.when[0].type);
    ready(a);
    const phone = env.phones()[0], x = def ? { ...def.sample, device: a.when[0].device || '' } : {};
    if (def && !x.device && phone && def.gives.includes('device')) x.device = phone.id;
    return engine.start(a, { by: 'you', test: true, values: def ? def.values(x) : {}, device: x.device });
  });
  ctx.handle('stop', ({ id }) => engine.stop(id));
  ctx.handle('stopAll', () => engine.stop());
  ctx.handle('pause', ({ on }) => { store.paused = on === true; touched(); });
  ctx.handle('clearHistory', () => { store.history.length = 0; store.save(); changed(); });
  ctx.handle('forget', ({ name }) => { delete store.vars[name]; store.save(); changed(); });

  ctx.handle('export', ({ id }) => M.toFile(id ? [find(id)] : store.list));
  // Looked at first (nothing is kept of it), then added: the same text, checked both times.
  ctx.handle('import', ({ text, add }) => {
    const l = M.fromFile(text);
    room(l.length);
    if (add === true) { store.list.push(...l); touched(); return l.length; }
    const n = names(), all = l.map((a) => a.id), called = { ...n, automation: (id) => (l.find((a) => a.id === id) || {}).name || '' };
    return l.map((a) => ({ name: a.name, lines: M.describe(a, called), risks: M.risks(a, called), problems: M.problems(a, all), limits: `When it is still running: ${{ skip: 'skip', queue: 'wait its turn', restart: 'start again' }[a.busy]}. At most ${a.perMinute} times a minute, ${a.limit} minutes long` }));
  });
};
