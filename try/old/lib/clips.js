// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// What was copied, while Keep what I copy is on: in memory only, gone with TwinDesk, after a day or when it's cleared.
'use strict';

const KEEP = 50, MAX = 100000, DAY = 86400000;

class Clips {
  constructor(changed) { this.changed = changed; this.all = []; this.n = 0; }
  add(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > MAX) return;
    this.all = [{ id: ++this.n, text, at: Date.now() }, ...this.all.filter((c) => c.text !== text)].slice(0, KEEP);
    this.changed();
  }
  view() {
    this.all = this.all.filter((c) => Date.now() - c.at < DAY);
    return this.all.map((c) => ({ id: c.id, at: c.at, text: c.text.slice(0, 600), long: c.text.length }));
  }
  copy(id, clipboard) { const c = this.all.find((x) => x.id === id); return c ? clipboard.write(c.text) : undefined; }
  clear() { if (!this.all.length) return; this.all = []; this.changed(); }
}

module.exports = { Clips };
