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
  constructor(env, { device, runId, apps, auto = false, poll = 700, wait = 120000, grace = 30000 }) {
    Object.assign(this, { env, device, runId, apps, auto, poll, wait, grace });
    this.awaySince = 0; // when the phone dropped; 0: it is here
    this.state = 'running'; // running | done | error | stopped | timeout
    this.text = '';
    this.why = '';
    this.steps = [];
    this.question = null; // {card, raw, asked, deadline}
    this.decided = new Set(); // ids answered once; never again
    this.allowed = 0;
    this.allowAll = false; // "Allow all for this job", from the phone that started it
  }

  get running() { return this.state === 'running'; }

  // Allowed without a tap: after "Allow all", or a step with no warning in a job whose apps are all switched on.
  // "Do without asking" covers typing and clicks despite their warnings (the person's choice); a key press that warns still asks.
  free(card) { return this.allowAll || (this.auto && (!card.warning || card.kind === 'type_text' || card.kind === 'click')); }

  run() { this.next(0); }

  next(ms) {
    if (this.running) this.cancel = this.env.after(ms, () => this.tick().then(() => this.next(this.poll)));
  }

  // A dropped phone gets `grace` to come back. Until it does, no step is answered and none is asked.
  away() {
    if (this.env.present() === true) {
      // A notification sent before the drop may be gone, so it is sent again.
      if (this.awaySince && this.question) this.question.asked = false;
      this.awaySince = 0;
      return false;
    }
    this.awaySince ||= Date.now();
    return true;
  }

  async tick() {
    try {
      if ((await this.env.locked()) !== false) return await this.stop('locked');
      const away = this.away();
      if (away && Date.now() - this.awaySince >= this.grace) return await this.stop('phone_lost');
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
      return this.free(q.card) ? this.answer(q.card.id, true, false, true) : this.putToPhone();
    }
    const step = pending.find((p) => !p || !this.decided.has(p.approval_id));
    if (step === undefined) return;
    const v = safety.judge(step, { apps: this.apps, locked: await this.env.locked(), present: this.env.present() });
    if (!this.running || v.why === 'phone_lost') return; // dropped just now: the next tick waits for it
    if (v.verdict === 'stop') return this.stop(v.why);
    if (v.verdict === 'deny') {
      this.decided.add(step.approval_id);
      this.env.history({ ...safety.record(step), decision: 'refused', why: v.why });
      this.refused = v.why;
      await this.env.engine.approve(this.runId, step.approval_id, false);
      return;
    }
    this.question = { card: v.card, raw: step, asked: false, deadline: Date.now() + this.wait };
    // Judged above like any step, and checked again in answer(): only the tap is skipped.
    if (this.free(v.card)) await this.answer(v.card.id, true, false, true);
    else this.putToPhone();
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
  async answer(id, value, all, byItself) {
    const q = this.question;
    if (!this.running || !q || q.card.id !== id || this.decided.has(id)) return false;
    if (this.env.present() !== true) return false; // nothing counts while the phone is away
    this.decided.add(id);
    this.question = null;
    const yes = safety.allowed(value) && Date.now() < q.deadline;
    try {
      if (yes) {
        if ((await this.env.locked()) !== false) { await this.stop('locked'); return false; } // again, at the last moment
        if (!this.running) return false;
        if (this.env.present() !== true) { // dropped during that check: ask again later
          this.decided.delete(id);
          this.question = q;
          return false;
        }
        this.allowed++;
      }
      this.env.history({ ...safety.record(q.raw), decision: yes ? 'allowed' : 'denied', ...(yes && (byItself || this.allowAll) && { auto: true }) });
      if (yes && all === true && !this.auto) this.allowAll = true; // not where warnings must keep asking // after this step's own entry, which was a tap
      // A lock or a Stop while the engine was being checked turns a yes into a no.
      let sent = false; // what was really sent
      const taken = await this.env.engine.approve(this.runId, id, () => (sent = yes && this.running && this.env.present() === true));
      if (yes && !(sent && taken)) this.allowed--;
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
