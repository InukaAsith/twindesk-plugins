// TwinDesk plugins. GPL-3.0, see LICENSE.
// One job from one phone: watches the engine, puts each step to that phone, and stops when anything is unclear.
'use strict';

const safety = require('./safety.js');

const WHY = {
  locked: 'The Mac is locked, or this can’t be told. Stopped.',
  phone_lost: 'Your phone went away. Stopped.',
  unknown_state: 'The engine said something unexpected. Stopped.',
  gone: 'The engine restarted and the job is gone.',
  not_real: 'Can’t confirm this is the real OpenSkydive. Stopped.',
  bad_key: 'OpenSkydive refused the key. Check it on the Mac.',
  unasked: 'The engine ran a step nobody allowed. Stopped.',
  no_engine: 'OpenSkydive stopped answering.',
  user: 'Stopped.',
  off: 'Turned off on the Mac. Stopped.',
};

// env: {engine, locked(), present(), pageOpen(), ask(card, ms), changed(), history(entry), after(ms, fn)}
class Job {
  constructor(env, { device, runId, apps, poll = 700, wait = 120000 }) {
    Object.assign(this, { env, device, runId, apps, poll, wait });
    this.state = 'running'; // running | done | error | stopped | timeout
    this.text = '';
    this.why = '';
    this.steps = [];
    this.question = null; // {card, raw, asked, deadline}
    this.decided = new Set(); // ids answered once; never again
    this.allowed = 0;
  }

  get running() { return this.state === 'running'; }

  run() { this.next(0); }

  next(ms) {
    if (this.running) this.cancel = this.env.after(ms, () => this.tick().then(() => this.next(this.poll)));
  }

  async guard() {
    if ((await this.env.locked()) !== false) return 'locked';
    if (this.env.present() !== true) return 'phone_lost';
    return '';
  }

  async tick() {
    try {
      const bad = await this.guard();
      if (bad) return await this.stop(bad);
      const s = await this.env.engine.status(this.runId);
      if (!this.running) return;
      const picked = this.apps.map((a) => a.id.toLowerCase());
      if (!s.apps.every((a) => picked.includes(String(a).toLowerCase()))) return await this.stop('unknown_state');
      // A check after the fact: more input steps done than were allowed.
      if (s.steps.filter((x) => x && x.state === 'done' && safety.ACTS.includes(x.name)).length > this.allowed) return await this.stop('unasked');
      this.steps = s.steps.map((x) => ({ name: String((x && x.name) || '?').slice(0, 20), state: x && x.state === 'done' ? 'done' : 'failed' }));
      if (s.state !== 'running') {
        this.text = s.text.slice(0, 2000);
        this.finish(s.state);
        return;
      }
      await this.look(s.pending);
      this.env.changed();
    } catch (e) {
      await this.stop(WHY[e && e.code] ? e.code : 'unknown_state');
    }
  }

  async look(pending) {
    let q = this.question;
    if (q && !pending.some((p) => p && p.approval_id === q.card.id)) { // it stopped waiting on its own
      this.decided.add(q.card.id);
      this.question = q = null;
    }
    if (q) {
      if (Date.now() >= q.deadline) return this.answer(q.card.id, false);
      return this.putToPhone();
    }
    const step = pending.find((p) => !p || !this.decided.has(p.approval_id));
    if (step === undefined) return;
    const v = safety.judge(step, { apps: this.apps, locked: await this.env.locked(), present: this.env.present() });
    if (!this.running) return;
    if (v.verdict === 'stop') return this.stop(v.why);
    if (v.verdict === 'deny') {
      this.decided.add(step.approval_id);
      this.env.history({ ...safety.record(step), decision: 'refused', why: v.why });
      this.refused = v.why;
      await this.env.engine.approve(this.runId, step.approval_id, false);
      return;
    }
    this.question = { card: v.card, raw: step, asked: false, deadline: Date.now() + this.wait };
    this.putToPhone();
  }

  // The page shows the question by itself; a closed page gets a notification.
  putToPhone() {
    const q = this.question;
    if (!q || q.asked || this.env.pageOpen()) return;
    q.asked = true;
    this.env.ask(q.card, Math.max(1000, q.deadline - Date.now())).then(
      (ok) => this.answer(q.card.id, ok),
      () => {}, // couldn't ask: it waits in the page until it runs out
    );
  }

  // The first answer to a question is its only one.
  async answer(id, value) {
    const q = this.question;
    if (!this.running || !q || q.card.id !== id || this.decided.has(id)) return false;
    this.decided.add(id);
    this.question = null;
    const yes = safety.allowed(value) && Date.now() < q.deadline;
    try {
      if (yes) {
        const bad = await this.guard(); // again, at the last moment
        if (bad) { await this.stop(bad); return false; }
        if (!this.running) return false;
        this.allowed++;
      }
      this.env.history({ ...safety.record(q.raw), decision: yes ? 'allowed' : 'denied' });
      // A lock or a Stop while the engine was being checked turns a yes into a no.
      const taken = await this.env.engine.approve(this.runId, id, () => yes && this.running);
      if (yes && !taken) this.allowed--;
    } catch (e) {
      await this.stop(WHY[e && e.code] ? e.code : 'unknown_state');
      return false;
    }
    this.env.changed();
    return true;
  }

  finish(state, why = '') {
    if (!this.running) return;
    this.state = state;
    this.why = why;
    this.question = null;
    if (this.cancel) this.cancel();
    this.env.history({ kind: 'job', length: 0, decision: state });
    this.env.changed();
  }

  async stop(reason = 'user') {
    if (!this.running) return;
    this.finish('stopped', WHY[reason] || WHY.unknown_state); // first, so nothing can be allowed from here on
    if (reason === 'gone') return;
    try {
      await this.env.engine.stop(this.runId);
    } catch {
      this.why += ' Could not confirm that OpenSkydive stopped. Steps still ask, and unanswered ones are refused.';
      this.env.changed();
    }
  }
}

module.exports = { Job, WHY };
