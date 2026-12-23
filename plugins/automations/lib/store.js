// TwinDesk plugins. GPL-3.0, see LICENSE.
// The plugin's file: {v, paused, automations, vars, names, history}, in its own folder. Written a moment after a change,
// beside the old one first, so a crash leaves one of the two. What messages say is never in it, only what ran and how
// it went; variables are, as they are set.
'use strict';

const fs = require('fs');
const path = require('path');
const M = require('./model.js');

const WRITE_MS = 1000;

class Store {
  constructor({ dir, after, log }) {
    Object.assign(this, { dir, after, log, file: path.join(dir, 'automations.json'), off: null, note: '' });
    let raw = null;
    try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) {
      if (e.code !== 'ENOENT') { this.note = 'Your automations couldn’t be read. The file was kept beside the new one.'; try { fs.copyFileSync(this.file, `${this.file}.bad`); } catch (_) { /* unreadable */ } }
    }
    raw = M.isObj(raw) ? raw : {};
    this.paused = raw.paused === true;
    this.list = [];
    this.kept = []; // from a newer version: not shown, not lost
    for (const a of Array.isArray(raw.automations) ? raw.automations : []) { try { this.list.push(M.clean(a)); } catch (_) { this.kept.push(a); } }
    if (this.kept.length) this.note = `${this.kept.length} of your automations need a newer version of this plugin.`;
    this.vars = Object.create(null);
    for (const [k, v] of Object.entries(M.isObj(raw.vars) ? raw.vars : {}).slice(0, M.MAX.vars)) if (M.varName(k) === k) this.vars[k] = M.lines(String(v));
    this.names = Object.create(null); // device id → its name, for one that isn't connected
    for (const [k, v] of Object.entries(M.isObj(raw.names) ? raw.names : {}).slice(0, 200)) this.names[k] = M.line(v, 100);
    this.history = (Array.isArray(raw.history) ? raw.history : []).filter((h) => M.isObj(h) && typeof h.id === 'string' && Number.isFinite(h.at)).slice(0, 200);
  }

  // Closed: another run of the plugin may have the file by now.
  close() { this.flush(); this.closed = true; }

  save() { if (!this.closed) this.off ||= this.after(WRITE_MS, () => this.flush()); }

  flush() {
    if (!this.off) return;
    this.off();
    this.off = null;
    const { paused, vars, names, history } = this;
    const tmp = `${this.file}.new`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, paused, automations: [...this.list, ...this.kept], vars, names, history }), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (e) { this.log(`could not save: ${e.message}`); }
  }
}

module.exports = { Store };
