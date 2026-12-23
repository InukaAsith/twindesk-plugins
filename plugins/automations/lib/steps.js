// TwinDesk plugins. GPL-3.0, see LICENSE.
// Carries out one step of a run. run.fill() puts values into text, and is used here only where that text is shown, copied,
// stored or sent as text: never for a program, script, file, key or typing, whatever the step says (defs.js fill).
//   DO[type](step, env, run)     throws a sentence when it couldn't
'use strict';

const M = require('./model.js');

const SMS_HOUR = 20; // messages in an hour, all automations together: they cost money, and two phones can answer each other
const ANSWER = 64 * 1024;
const WEB_MS = 20000;
// The actions of the catalogue whose fields are only shown as text.
const FILL = { 'phone.notify': ['title', 'text'] };

const fail = (why) => { throw new Error(why); };
const phoneOf = (s, env, run) => s.device || (run.device && env.phones().some((p) => p.id === run.device) ? run.device : '') || undefined;
const thePhone = (env) => env.phone || fail('Not in this TwinDesk');
const number = (v) => { const n = String(v).trim(); return /^\+?[\d\s().-]{3,30}$/.test(n) ? n : fail('That isn’t a phone number'); };

function sms(env, run, to, text, device) {
  const now = env.now();
  env.sms = (env.sms || []).filter((t) => now - t < 3600000 && t <= now);
  if (env.sms.length >= SMS_HOUR) fail(`${SMS_HOUR} messages in an hour is the most`);
  const n = number(to);
  if (!text.trim()) fail('The message is empty');
  env.sms.push(now);
  return thePhone(env).messages.send(n, text, device);
}

async function web(s, env, run) {
  const url = M.fillUrl(s.url, run.get);
  const post = s.method === 'POST';
  const body = !post || s.send === 'none' ? undefined : s.send === 'values' ? JSON.stringify({ automation: run.auto.name, ...run.values }) : run.fill(s.body);
  const stop = new AbortController();
  const off = run.onStop(() => stop.abort());
  const end = env.after(WEB_MS, () => stop.abort());
  try {
    // What is sent goes to the address the person entered and nowhere else, so a POST follows no redirect.
    const r = await env.fetch(url, { method: s.method, body, redirect: post ? 'error' : 'follow', signal: stop.signal, credentials: 'omit', headers: body === undefined ? {} : { 'Content-Type': s.send === 'values' ? 'application/json' : 'text/plain; charset=utf-8' } });
    const parts = [];
    let size = 0;
    if (r.body) for await (const b of r.body) { parts.push(b); size += b.length; if (size > ANSWER) break; }
    run.values.answer = M.lines(Buffer.concat(parts).toString('utf8').trim());
    if (!r.ok) fail(`The address answered ${r.status}`);
  } catch (e) {
    if (/^The address/.test(e.message)) throw e;
    fail(run.over ? run.over.why : stop.signal.aborted ? 'The address took too long' : 'The address couldn’t be reached');
  } finally { off(); end(); }
}

const DO = {
  async action(s, env, run) {
    const args = { ...s.args };
    for (const k of FILL[s.id] || []) if (typeof args[k] === 'string') args[k] = run.fill(args[k]);
    if (s.id.startsWith('phone.') && !args.device) { const d = phoneOf({}, env, run); if (d) args.device = d; else delete args.device; }
    const r = await env.action(s.id, args);
    if (!r || !r.ok) fail((r && r.why) || 'It couldn’t');
  },
  notify: (s, env, run) => { if (!env.notify) fail('Not in this TwinDesk'); env.notify(run.fill(s.title) || 'Automations', run.fill(s.text)); },
  async ask(s, env, run) {
    const a = await env.confirm({ title: run.fill(s.title, 120), body: run.fill(s.text, 1000), allow: 'Go on', deny: 'Stop', always: false, timeout: 300000 });
    if (a !== 'once' && a !== 'always') run.end('nothing', 'You didn’t say yes');
  },
  async choose(s, env, run) {
    const options = s.options.split('\n').map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, 50);
    if (!options.length) fail('No choices');
    const i = await env.choose({ title: run.fill(s.title, 200), options }, run);
    if (!Number.isInteger(i) || !options[i]) return run.end('nothing', 'Nothing was chosen');
    run.values.choice = options[i];
    return undefined;
  },
  wait: (s, env, run) => run.sleep(s.seconds * 1000),
  stop: (_s, _env, run) => run.end('done', ''),
  set(s, env, run) {
    const { vars } = env;
    if (s.how === 'clear') delete vars[s.name];
    else {
      if (!Object.hasOwn(vars, s.name) && Object.keys(vars).length >= M.MAX.vars) fail(`${M.MAX.vars} variables is the most`);
      const v = run.fill(s.value);
      if (s.how === 'add') {
        const a = Number(vars[s.name] || 0), b = Number(v.trim().replace(',', '.') || NaN);
        if (!Number.isFinite(a) || !Number.isFinite(b)) fail('Not a number');
        vars[s.name] = String(Number((a + b).toFixed(6)));
      } else vars[s.name] = v;
    }
    env.save();
  },
  copy(s, env, run) {
    const text = run.fill(s.text);
    if (!text) fail('Nothing to copy');
    env.copied(text); // so the copy starts nothing itself
    return env.copy(text);
  },
  link: (s, env, run) => DO.action({ id: 'url', args: { url: M.fillUrl(s.url, run.get) } }, env, run),
  files(s, env, run) {
    const paths = s.what === 'received' ? run.files : s.paths;
    if (!paths.length) fail('No files');
    return env.send(paths, s.device || undefined);
  },
  sms: (s, env, run) => sms(env, run, run.fill(s.to), run.fill(s.text), phoneOf(s, env, run)),
  reply(s, env, run) {
    const r = run.replyTo || fail('There is nothing to reply to');
    return r.number ? sms(env, run, r.number, run.fill(s.text), r.device) : thePhone(env).notifications.reply(r.id, run.fill(s.text), r.device);
  },
  call(s, env, run) {
    const p = thePhone(env), d = phoneOf(s, env, run);
    return s.what === 'dial' ? p.calls.dial(number(run.fill(s.number)), d) : s.what === 'answer' ? p.calls.answer(d) : p.calls.hangup(d);
  },
  phonemedia: (s, env, run) => thePhone(env).media.act(s.what, {}, phoneOf(s, env, run)),
  toggle: (s, env, run) => thePhone(env).toggles.set(s.name, s.on, phoneOf(s, env, run)),
  home: (_s, env) => (env.control || fail('Not in this TwinDesk')).kvm.home(),
  async setting(s, env) {
    const r = await (env.control || fail('Not in this TwinDesk')).set(s.path, s.value);
    if (!r.ok) fail(r.why || 'It couldn’t');
  },
  web,
};

module.exports = { DO, SMS_HOUR };
