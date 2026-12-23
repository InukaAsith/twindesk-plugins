// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// Running an entry: what it still needs is asked for one thing at a time, then, for what sends, calls or can't be
// undone, whether to go on. The window only says which entry, which of its ops and what was answered; all of it is
// checked again here.
//
//   An op: {label, fields, ask, run, after, danger}
//     fields   [{key, type, label, hint, min, max, options, optional, multiline}]
//              type: text, number, switch, choice, keys, device, app, path, paths. options may be a function
//     ask      (vals) → {title, text, yes, danger} or null; may be async
//     run      (vals) → nothing, or {stay, note, v}: the palette stays open and says so
//     after    true: run once the palette is gone and the app before it is in front again
//
//   new Steps({ctx, files(id)}).next(op, id, vals, token) → {step, vals, error} | {ask, token, vals} | {go: vals}
'use strict';

const crypto = require('crypto');
const path = require('path');

const ASK_GUARD_MS = 300; // a yes in the first moment was meant for whatever was there before
const TEXT_MAX = 5000;
const KEYS = /^((Mod|Ctrl|Alt|Shift|Meta)\+)*[A-Za-z0-9]{1,32}$/;

class Steps {
  constructor({ ctx, files }) {
    this.ctx = ctx;
    this.files = files; // what the person picked, by number: a path never comes from the window for a send
    this.asked = null; // the one question that is open: {token, what, at}
  }

  // The choices of a field, or null when it is typed.
  async options(f, vals) {
    if (f.type === 'device') {
      const list = this.ctx.phone.devices().map((d) => ({ value: d.id, label: d.name || d.id }));
      if (!list.length) throw new Error('No phone is connected');
      return list;
    }
    if (f.type === 'app') return (await this.ctx.actions.apps()).slice(0, 2000).map((a) => ({ value: a.id, label: a.name }));
    if (f.type === 'switch') return [{ value: true, label: 'On' }, { value: false, label: 'Off' }];
    if (f.type === 'choice') return typeof f.options === 'function' ? f.options(vals) : f.options;
    return null;
  }

  // A given value as the op gets it; throws a sentence when it isn't one.
  check(f, v, options) {
    if (options) { const o = options.find((x) => x.value === v); if (!o) throw new Error('Pick one from the list'); return o.value; }
    if (f.type === 'paths' || (f.type === 'path' && typeof v === 'number')) {
      const l = this.files(v);
      if (!l || !l.length) throw new Error('No files');
      return f.type === 'path' ? l[0] : l;
    }
    if (f.type === 'path') { const p = String(v || '').trim().replace(/^"(.*)"$/, '$1'); if (!path.isAbsolute(p) || p.length > 1000) throw new Error('A full path, or choose a file'); return p; }
    if (f.type === 'number') {
      const n = Number(String(v).trim().replace(',', '.'));
      if (String(v).trim() === '' || !Number.isFinite(n) || n < f.min || n > f.max) throw new Error(`A number from ${f.min} to ${f.max}`);
      return n;
    }
    if (f.type === 'keys') { if (typeof v !== 'string' || !KEYS.test(v)) throw new Error('Press a shortcut'); return v; }
    if (typeof v !== 'string' || v.length > TEXT_MAX) throw new Error('Too much text');
    if (!v.trim() && !f.optional) throw new Error('Type something first');
    if (f.valid && !f.valid(v)) throw new Error(f.hint);
    return v;
  }

  // given: what the window has so far, by the fields' keys.
  async next(op, id, given, token) {
    const vals = {}; // for the window: as it was given
    const real = {}; // for the op: checked, with the files
    for (const f of op.fields || []) {
      const options = await this.options(f, real);
      let error = '';
      if (options && options.length === 1 && f.type !== 'switch') { vals[f.key] = real[f.key] = options[0].value; continue; } // nothing to choose
      if (Object.hasOwn(given, f.key)) {
        try { real[f.key] = this.check(f, given[f.key], options); vals[f.key] = given[f.key]; continue; } catch (e) { error = e.message; }
      }
      return { vals, error, step: { key: f.key, type: options ? 'choice' : f.type, label: f.label, hint: f.hint || (f.type === 'number' ? `${f.min} to ${f.max}` : ''), multiline: !!f.multiline, ...(f.value !== undefined ? { value: f.value } : {}), ...(options ? { options } : {}) } };
    }
    const ask = op.ask ? await op.ask(real) : null;
    if (ask) {
      const what = JSON.stringify([id, op.label, real]);
      const a = this.asked;
      this.asked = null; // each question is answered once
      if (!(a && token && a.token === token && a.what === what && Date.now() - a.at >= ASK_GUARD_MS)) {
        this.asked = { token: crypto.randomUUID(), what, at: Date.now() };
        return { vals, token: this.asked.token, ask: { title: ask.title, text: ask.text || '', yes: ask.yes, danger: !!ask.danger } };
      }
    }
    return { vals, go: real };
  }
}

module.exports = { Steps, ASK_GUARD_MS };
