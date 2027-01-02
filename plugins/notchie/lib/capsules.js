// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// TwinDesk's own notifications as a pill at the top of the screen (Notifications › Pop-ups): is one there now? Each is a window of
// TwinDesk's (shared/notifpop.js), so it is heard of as it comes and goes, and nothing is looked at in between.
//   new Capsules(changed, ctx) → on, stop()
'use strict';

const PILL = /\/notifpop\.html\?(.*&)?look=capsule\b/;

class Capsules {
  constructor(changed, ctx) {
    this.changed = changed; this.all = new Set();
    if (ctx && ctx.window && typeof ctx.window.pill === 'function') { // TwinDesk 4 says so itself
      this.there = ctx.window.pill();
      this.off = ctx.window.pill((on) => { this.there = on; changed(); });
      return;
    }
    this.came = (_e, w) => {
      w.webContents.once('did-start-navigation', (e, url) => {
        if (!PILL.test((e && e.url) || url || '') || w.isDestroyed() || !this.app) return;
        this.all.add(w);
        w.once('closed', () => { if (this.all.delete(w) && !this.all.size && this.app) this.changed(); });
        if (this.all.size === 1) this.changed();
      });
    };
    try { this.app = require('electron').app; } catch (_) { /* a test without it */ }
    if (this.app) this.app.on('browser-window-created', this.came);
  }

  get on() { return this.there === true || this.all.size > 0; }
  stop() { if (this.off) this.off(); this.off = null; this.there = false; if (this.app) this.app.off('browser-window-created', this.came); this.app = null; this.all.clear(); }
}

module.exports = { Capsules, PILL };
