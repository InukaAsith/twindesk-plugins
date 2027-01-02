// TwinDesk plugins. GPL-3.0, see LICENSE.
// OpenSkydive Control, by nxbeeeel: the phone gives this Mac a job through OpenSkydive and allows or denies every step.
'use strict';

const fs = require('fs');
const path = require('path');
const { createEngine } = require('./lib/engine.js');
const { listApps } = require('./lib/apps.js');
const { Job } = require('./lib/job.js');
const { createVoice, recording } = require('./lib/voice.js');
const { createPrefs } = require('./lib/prefs.js');

const START_ERRORS = {
  no_key: 'Add the OpenSkydive key on the Mac first.',
  not_real: 'Can’t confirm that the real OpenSkydive app is running on the Mac, so nothing was sent.',
  bad_key: 'OpenSkydive refused the key. After a restart of the Mac it runs without one: set the key again (see the README).',
  busy: 'OpenSkydive is busy with another job. Try again when it ends.',
  no_model: 'No AI model is set up in OpenSkydive on the Mac.',
  no_engine: 'OpenSkydive is not answering on the Mac.',
  bad_reply: 'OpenSkydive said something unexpected. Nothing was started, or check OpenSkydive on the Mac.',
};

const NO_WORDS = {
  no_voice: 'FluidVoice is not answering on the Mac. Use the mic on your keyboard.',
  bad_reply: 'FluidVoice could not turn that into words. Use the mic on your keyboard.',
};

// deps: for the tests only; TwinDesk passes none.
exports.activate = (ctx, deps = {}) => {
  const settings = () => ctx.settings();
  const engine = createEngine({ port: () => settings().port, key: () => ctx.secret.get('key'), exec: deps.exec, timeout: deps.timeout });
  const appsNow = deps.listApps || listApps;
  const voice = createVoice(deps.voicePort ? { port: () => deps.voicePort } : {});
  const prefs = createPrefs(() => ctx.dataDir());
  let saving = Promise.resolve(); // switch and pick changes are kept in the order they were tapped
  const inTurn = (fn) => { const next = saving.then(fn); saving = next.catch(() => {}); return next; };
  let hearing = null; // the recording FluidVoice has in hand: {live, done}
  let job = null, starting = false, model = null, keyNote = '';

  const history = (entry) => {
    try {
      const file = path.join(ctx.dataDir(), 'history.json');
      let list = [];
      try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
      list.push({ at: Date.now(), ...entry });
      fs.writeFileSync(file, JSON.stringify(list.slice(-200)), { mode: 0o600 });
    } catch (e) { ctx.log('history:', e.code || 'failed'); }
  };

  // true, false, or null when the Mac can't say.
  const locked = async () => {
    try {
      const r = await ctx.events.now('computer.locked');
      return r && typeof r.locked === 'boolean' ? r.locked : null;
    } catch { return null; }
  };
  const phone = ctx.phonePage;
  const present = (device) => !!phone && phone.devices().some((d) => d.id === device);
  const changed = () => { if (phone) phone.refresh(); ctx.refresh(); };

  const stopJob = (reason) => (job ? job.stop(reason) : Promise.resolve());

  ctx.events.on('computer.locked', () => stopJob('locked'));
  ctx.onSettings((s) => { if (!s.on) stopJob('off'); changed(); });
  ctx.onStop(() => stopJob('off'));

  function env(device) {
    return {
      engine, locked, changed, history,
      present: () => present(device),
      pageOpen: () => phone.open().includes(device),
      ask: (card, ms) => phone.ask({ title: `Allow a step in ${card.app}?`, text: card.text, allow: 'Allow', deny: 'Deny', timeout: ms, device }),
      after: (ms, fn) => ctx.after(ms, fn),
    };
  }

  async function start(args, device) {
    if (!settings().on) throw new Error('Turn OpenSkydive Control on in TwinDesk on the Mac first.');
    if (ctx.system.os !== 'mac') throw new Error('OpenSkydive Control works on a Mac only.');
    if ((job && job.running) || starting) throw new Error('A job is already running.');
    starting = true; // two phones at once: the second is refused
    try {
      const instruction = typeof args.instruction === 'string' ? args.instruction.trim() : '';
      if (!instruction || instruction.length > 4000) throw new Error('Type a job, up to 4000 characters.');
      const ids = Array.isArray(args.apps) ? args.apps : [];
      const all = await appsNow();
      const apps = ids.map((id) => all.find((a) => a.id === id));
      if (!apps.length || apps.length > 8 || apps.some((a) => !a)) throw new Error('Pick 1 to 8 apps.');
      if ((await locked()) !== false) throw new Error('The Mac is locked, or this can’t be told. Unlock it first.');
      if (!present(device)) throw new Error('This phone is not connected.');
      let runId;
      const chosen = apps.map((a) => a.id);
      // Decided here, from the Mac's own list. Nothing the phone sends can switch it on.
      const auto = prefs.quiet(device, chosen);
      try { prefs.set(device, { picked: chosen }); } catch (e) { ctx.log('prefs:', e.code || 'failed'); }
      try { ({ runId } = await engine.start({ instruction, apps: chosen })); } catch (e) { throw new Error(START_ERRORS[e.code] || START_ERRORS.bad_reply); }
      job = new Job(env(device), { device, runId, apps, auto, poll: deps.poll, wait: deps.wait, grace: deps.grace });
      job.run();
      history({ kind: 'job', length: instruction.length, decision: 'started' });
      // Locked, switched off or gone while it started.
      if ((await locked()) !== false) await job.stop('locked'); else if (!settings().on) await job.stop('off');
      changed();
      return { started: true };
    } finally { starting = false; }
  }

  if (phone) {
    phone.handle('apps', async () => (settings().on ? appsNow() : []));
    phone.handle('about', async () => {
      try { model = await engine.health(); } catch { model = null; }
      return model;
    });
    phone.handle('start', start);
    // Changed only by a tap on that phone's page; kept here, for that phone alone.
    phone.handle('prefs', async (_args, device) => prefs.get(device));
    phone.handle('auto', (args, device) => inTurn(async () => {
      if (!settings().on) throw new Error('Turn OpenSkydive Control on in TwinDesk on the Mac first.');
      const known = (await appsNow()).some((a) => a.id === args.app);
      const rest = prefs.get(device).auto.filter((id) => id !== args.app);
      return prefs.set(device, { auto: known && args.on === true ? [...rest, args.app] : rest });
    }));
    phone.handle('pick', (args, device) => inTurn(async () => {
      const ids = (await appsNow()).map((a) => a.id);
      const picked = (Array.isArray(args.apps) ? args.apps : []).filter((id) => ids.includes(id)).slice(0, 8);
      return prefs.set(device, { picked });
    }));
    // Talk: the phone's recording becomes words on this Mac. They go back to the phone to be read; nothing is started.
    phone.handle('voice', async () => ({ ready: !!settings().on && await voice.ready() }));
    phone.handle('hear', async (args) => {
      if (!settings().on) throw new Error('Turn OpenSkydive Control on in TwinDesk on the Mac first.');
      const filename = recording(args.audio);
      if (!filename) throw new Error('That was not a recording, or it was too long.');
      // A look at the words so far (live) is skipped while another is in hand; the final ones wait for such a look.
      const live = args.live === true;
      if (live && hearing) return { text: '' };
      while (hearing && hearing.live) await hearing.done;
      if (hearing) throw new Error('Still working on the last one. Try again in a moment.');
      let free;
      hearing = { live, done: new Promise((r) => { free = r; }) };
      try {
        return { text: await voice.transcribe(args.audio, filename, live ? 10000 : undefined) };
      } catch (e) {
        if (live) return { text: '' };
        throw new Error(NO_WORDS[e.code] || NO_WORDS.bad_reply);
      } finally { hearing = null; free(); }
    });
    // Only the phone that started the job answers for it.
    phone.handle('answer', async (args, device) => {
      if (!job || job.device !== device) return { taken: false };
      return { taken: await job.answer(args.id, args.allow, args.all) };
    });
    phone.handle('stop', async () => { await stopJob('user'); return { stopped: true }; }); // any allowed phone may stop
    phone.state((device) => {
      const base = { on: settings().on, job: null, busy: false };
      if (!job) return base;
      if (job.device !== device) return { ...base, busy: job.running };
      const q = job.question;
      return { ...base, job: { state: job.state, why: job.why, text: job.text, steps: job.steps, refused: job.refused || '', allowingAll: job.allowAll, auto: job.auto, question: q ? { id: q.card.id, app: q.card.app, appId: q.card.appId, action: q.card.action, warning: q.card.warning } : null } };
    });
  }

  // On the Mac: nothing here is reachable from a phone.
  ctx.handle('key', async () => {
    const value = await engine.launchKey();
    if (!/^[\x21-\x7e]{16,200}$/.test(value)) keyNote = 'No key found on this Mac. A key is 16 or more characters without spaces. The README shows how to set one.';
    else {
      ctx.secret.set('key', value);
      keyNote = 'Key saved.';
    }
    ctx.refresh();
  });
  ctx.handle('forget', () => { ctx.secret.set('key', ''); keyNote = 'Key removed.'; stopJob('off'); ctx.refresh(); });
  ctx.handle('stop', () => stopJob('user'));
  const draw = () => [
    { rows: [{ setting: 'on' }, { setting: 'port' }] },
    {
      title: 'OpenSkydive key',
      note: keyNote ? { kind: 'info', text: keyNote } : null,
      rows: [
        { label: 'Key', value: ctx.secret.get('key') ? 'Saved' : 'Not set', buttons: [{ label: 'Read the key from this Mac', op: 'key' }] },
        { label: 'Remove the key', button: { label: 'Remove', op: 'forget' } },
        { label: 'Job', value: job && job.running ? 'Running' : 'None', buttons: [{ label: 'Stop', op: 'stop' }] },
      ],
    },
  ];
  ctx.ui.page('main', draw); // its place in the sidebar
  ctx.page(draw);
};
