// Media Library. GPL-3.0, see LICENSE.
// Small files kept without waiting for the disk: a slow one would hold up TwinDesk, and the mouse with it. The last state
// wins, written whole beside the old one and put in its place; only when it stops is it waited for.
//   const s = new Saver(file, () => text, log) · s.soon() · s.last()
'use strict';

const fs = require('fs');

class Saver {
  constructor(file, make, log = () => {}) { Object.assign(this, { file, make, log, busy: false, again: false, over: false }); }
  async soon() {
    if (this.over) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    do {
      this.again = false;
      try { await fs.promises.writeFile(`${this.file}.new`, this.make()); if (!this.over) await fs.promises.rename(`${this.file}.new`, this.file); } catch (e) { if (!this.over) this.log(`Couldn't save ${require('path').basename(this.file)}: ${e.message}`); }
    } while (this.again && !this.over);
    this.busy = false;
  }
  last() { this.over = true; try { fs.writeFileSync(`${this.file}.last`, this.make()); fs.renameSync(`${this.file}.last`, this.file); } catch (e) { this.log(`Couldn't save ${require('path').basename(this.file)}: ${e.message}`); } }
}

module.exports = { Saver };
