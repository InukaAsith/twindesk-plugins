// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// TwinDesk's own notifications as a pill at the top of the screen (Notifications › Pop-ups): is one there now? TwinDesk says so as it
// comes and goes, and nothing is looked at in between.
//   new Capsules(changed, ctx) → on, stop()
'use strict';

class Capsules {
  constructor(changed, ctx) {
    this.on = ctx.window.pill() === true;
    this.off = ctx.window.pill((on) => { this.on = on; changed(); });
  }
  stop() { if (this.off) this.off(); this.off = null; this.on = false; }
}

module.exports = { Capsules };
