// TwinDesk plugins. GPL-3.0, see LICENSE.
// AI agents: the only way from a tool to a device. Every tool asks need() for what it's about to do, with exactly what
// the person is to see; need() returns when it may go on and throws a sentence for the agent when not.
//
//   new Gate({agents, confirm(o), settings(), after(ms, fn), every(ms, fn), here(), onPaused(agent), now})
//   need(call, perm, device, {title, body, detail, always, change, careful, never, target})
//     call    {agent, signal, progress(text), outcome}
//     device  {id, name} or null for this computer
//     title   what it wants, after the agent's name: 'send a text'
//     detail  all of what will be sent, deleted or changed; too long to show whole = refused
//     always  what "Always allow" would let it do, as a sentence
'use strict';

const { PERM, HERE } = require('./agents.js');
const { plain, line } = require('./text.js');

const DETAIL_MAX = 7500; // TwinDesk's question shows 8000 and cuts the rest: nothing may be cut
const WAITING_MAX = 3; // per agent
const CAREFUL = 'Agents can be misled by what they read. Allow it only if you want exactly this.';

class Refused extends Error { constructor(how, text) { super(text); this.how = how; } }

class Gate {
  constructor(o) {
    Object.assign(this, { now: () => Date.now(), onPaused: () => {} }, o);
    this.queue = Promise.resolve();
    this.waiting = new Map(); // agent id → how many of its questions wait
  }

  // Still there, not paused, not stopped.
  check(call) {
    const why = this.agents.held(call.agent);
    if (why) throw new Refused('refused', why);
    if (call.signal.aborted) throw new Refused('stopped', call.signal.reason === 'stop' ? 'The person pressed Stop. Stop what you are doing, and ask them.' : 'Cancelled');
  }

  // May it, going by its permissions alone → decide()'s answer; throws when it's off.
  allowed(call, perm, device, o = {}) {
    this.check(call);
    const p = PERM[perm], dev = device ? device.id : HERE;
    if ((o.change === undefined ? p.kind === 'change' : o.change) && this.settings().readonly) throw new Refused('refused', 'TwinDesk is set to read only for every agent, so nothing can be changed or sent. The person can switch that off in TwinDesk, AI agents.');
    const d = this.agents.decide(call.agent, perm, dev, o);
    if (d.how === 'off') throw new Refused('refused', `“${p.label}” is off for ${device ? line(device.name) || 'that device' : 'this computer'}. The person can switch it on in TwinDesk, AI agents, ${call.agent.name}. Don’t try another way around it.`);
    return d;
  }

  async need(call, perm, device, o) {
    const d = this.allowed(call, perm, device, o);
    if (d.how === 'go') { call.outcome = 'allowed'; return; }
    const detail = plain(o.detail || '');
    if (detail.length > DETAIL_MAX) throw new Refused('refused', 'That is too much to show the person at once. Do it in smaller parts.');
    const n = this.waiting.get(call.agent.id) || 0;
    if (n >= WAITING_MAX) throw new Refused('refused', 'Other questions of yours are still waiting for the person. Wait for those first.');
    this.waiting.set(call.agent.id, n + 1);
    let answer;
    try { answer = await this.ask(call, d, { ...o, detail }); } finally {
      const left = this.waiting.get(call.agent.id) - 1;
      if (left) this.waiting.set(call.agent.id, left); else this.waiting.delete(call.agent.id);
    }
    // Things may have changed while it was up: stopped, paused, switched off.
    this.check(call);
    if (answer === 'once' || answer === 'always') {
      this.allowed(call, perm, device, o);
      if (answer === 'always' && d.always) this.agents.grant(call.agent, perm, device ? device.id : HERE, d.target);
      call.outcome = answer === 'always' ? 'always allowed' : 'allowed once';
      return;
    }
    if (this.agents.no(call.agent)) this.onPaused(call.agent);
    if (answer === 'silence') throw new Refused('no answer', 'The person didn’t answer in time, which means no. Don’t ask again by yourself: tell them what you wanted to do.');
    throw new Refused('denied', 'The person said no. Don’t try again or look for another way: ask them what they want.');
  }

  // One question at a time. The time runs from when the agent asked, so a queue can't hold a yes for later.
  ask(call, d, o) {
    const ms = Math.min(300, Math.max(15, Number(this.settings().wait) || 50)) * 1000;
    const until = this.now() + ms;
    const mine = this.queue.then(async () => {
      const left = until - this.now();
      if (call.signal.aborted) return 'deny';
      if (left < 5000) return 'silence';
      const always = d.always ? `\n\n“Always allow” lets it ${o.always || 'do this'} without asking, until you change that in AI agents.` : '';
      const a = await this.confirm({
        title: `${call.agent.name} wants to ${plain(o.title)}`, body: `${plain(o.body || '')}${o.change === false ? '' : `\n${CAREFUL}`}${always}`.trim(),
        detail: o.detail, allow: 'Allow once', deny: 'Deny', always: !!d.always, timeout: left, signal: call.signal,
      });
      return a === 'once' || a === 'always' ? a : this.now() >= until - 250 ? 'silence' : 'deny';
    });
    this.queue = mine.catch(() => {});
    call.progress('Waiting for the person to answer in TwinDesk');
    const tick = this.every(10000, () => call.progress('Still waiting for the person to answer in TwinDesk'));
    return this.race(call, mine.catch(() => 'deny')).finally(tick);
  }

  // A promise, or the end of the call if that's first.
  race(call, p) {
    return new Promise((resolve, reject) => {
      const stop = () => { try { this.check(call); } catch (e) { reject(e); } };
      if (call.signal.aborted) return stop();
      call.signal.addEventListener('abort', stop, { once: true });
      Promise.resolve(p).then(resolve, reject).finally(() => call.signal.removeEventListener('abort', stop));
      return undefined;
    });
  }
}

module.exports = { Gate, Refused, DETAIL_MAX };
