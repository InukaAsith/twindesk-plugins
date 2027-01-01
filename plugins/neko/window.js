// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// Neko's window in TwinDesk 4: TwinDesk's own (ctx.window), the same on every system, with no other program. It takes what the
// programs in helper/ take and says what they say, so the rest of Neko doesn't know which one draws the cat:
//   in:  cfg {sheet, scale, speed, level: top|desktop} | show {x, y} | hide | chase | stay | goto {x, y, side, id} | quit
//   out: ready {screens} | cfgd {size} | cur {x, y} | screens {screens} | arrived {id} | error {msg}
// The cat is moved 30 times a second while it walks, and its picture changes 10 times a second, as in the original Neko. At rest
// only the pointer is looked at, less often while it doesn't move.
'use strict';

const fs = require('fs');
const { EventEmitter } = require('events');
const geo = require('./geo.js');

const TICK_MS = 33;
const REST_MS = 100;
const STEP_MS = 100;
const STILL_MS = 2000; // the pointer hasn't moved for this long: at rest

const SETS = {
  idle: [[3, 3]], alert: [[7, 3]], scratchSelf: [[5, 0], [6, 0], [7, 0]],
  scratchWallN: [[0, 0], [0, 1]], scratchWallS: [[7, 1], [6, 2]], scratchWallE: [[2, 2], [2, 3]], scratchWallW: [[4, 0], [4, 1]],
  tired: [[3, 2]], sleeping: [[2, 0], [2, 1]],
  N: [[1, 2], [1, 3]], NE: [[0, 2], [0, 3]], E: [[3, 0], [3, 1]], SE: [[5, 1], [5, 2]],
  S: [[6, 3], [7, 2]], SW: [[5, 3], [6, 1]], W: [[4, 2], [4, 3]], NW: [[1, 0], [1, 1]],
};
const WALLS = { left: 'scratchWallW', right: 'scratchWallE', top: 'scratchWallN', bottom: 'scratchWallS' };

function dirOf(dx, dy, dist) {
  let d = '';
  if (dy / dist > 0.5) d += 'N';
  if (dy / dist < -0.5) d += 'S';
  if (dx / dist > 0.5) d += 'W';
  if (dx / dist < -0.5) d += 'E';
  return d || 'E';
}

// TwinDesk 4 has it. On Wayland only the program in helper/ may put a window anywhere and see the pointer (through X11 and KWin).
const can = (ctx) => !!(ctx.window && typeof ctx.window.materials === 'function')
  && !(ctx.system.os === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || process.env.WAYLAND_DISPLAY));

class Cat extends EventEmitter {
  constructor(ctx, random = Math.random) {
    super();
    this.ctx = ctx;
    this.random = random;
    const pipe = () => Object.assign(new EventEmitter(), { setEncoding() {} });
    this.stdout = pipe();
    this.stderr = pipe();
    this.stdin = Object.assign(new EventEmitter(), {
      writable: true,
      write: (s) => { for (const l of String(s).split('\n')) if (l) this.take(JSON.parse(l)); return true; },
      end() {},
    });
    Object.assign(this, { win: null, desktop: false, sheet: '', size: 48, speed: 10, x: 200, y: 200, shown: false, mode: 'stay', walking: false, dir: '', goal: null,
      arriving: 0, frame: 0, idleTime: 0, idleFrame: 0, idleAnim: null, at: null, placed: '', ptr: null, movedAt: 0, screens: [], last: Date.now(), step: 0, slowAt: 0, timer: null, done: false });
    setImmediate(() => this.start().catch((e) => this.fail(e)));
  }

  say(o) { if (!this.done) this.stdout.emit('data', JSON.stringify(o) + '\n'); }
  fail(e) {
    if (this.done) return;
    this.stderr.emit('data', String((e && e.message) || e));
    this.end(1);
  }
  end(code) {
    if (this.done) return;
    this.done = true;
    this.stdin.writable = false;
    clearTimeout(this.timer);
    if (this.win) this.win.close();
    this.win = null;
    this.emit('exit', code);
  }
  kill() { this.end(0); }

  async look() {
    const l = (await this.ctx.window.displays()).map((d) => ({ x: d.x, y: d.y, w: d.width, h: d.height })).filter(geo.validRect);
    const changed = JSON.stringify(l) !== JSON.stringify(this.screens);
    this.screens = l;
    return changed;
  }

  async start() {
    await this.look();
    this.say({ ev: 'ready', screens: this.screens });
    this.tick();
  }

  take(m) {
    if (this.done) return;
    if (m.cmd === 'cfg') {
      this.speed = Math.max(2, Math.min(40, Number(m.speed) || 10));
      const size = Math.max(16, Math.round(32 * Math.max(0.5, Math.min(4, Number(m.scale) || 1.5))));
      const desktop = m.level === 'desktop';
      try {
        const b = fs.readFileSync(String(m.sheet || ''));
        const sheet = 'data:image/' + (b[0] === 0x47 ? 'gif' : 'png') + ';base64,' + b.toString('base64');
        if (!this.win || desktop !== this.desktop) this.open(desktop, size);
        if (size !== this.size) { this.size = size; this.placed = ''; }
        this.sheet = sheet;
        this.win.send({ sheet, size, at: this.at || SETS.idle[0] });
        this.place();
        this.say({ ev: 'cfgd', size });
      } catch (e) { if (this.win) this.say({ ev: 'error', msg: e.message }); else this.fail(e); }
    } else if (m.cmd === 'show') {
      Object.assign(this, { x: Number(m.x), y: Number(m.y), shown: true, walking: false, idleTime: 8, idleAnim: null, idleFrame: 0 });
      this.draw('alert', 0);
      this.place();
    } else if (m.cmd === 'hide') {
      Object.assign(this, { shown: false, walking: false, mode: 'stay' });
      this.place();
    } else if (m.cmd === 'chase') this.mode = 'chase';
    else if (m.cmd === 'stay') { this.mode = 'stay'; this.walking = false; }
    else if (m.cmd === 'goto') Object.assign(this, { mode: 'goto', goal: { x: Number(m.x), y: Number(m.y), side: m.side, id: m.id }, arriving: 0 });
    else if (m.cmd === 'quit') this.end(0);
    if (!this.done && this.shown) this.soon(0);
  }

  open(desktop, size) {
    const was = this.win;
    this.win = null;
    if (was) was.close();
    const o = { html: 'ui/cat.html', at: { x: Math.round(this.x - size / 2), y: Math.round(this.y - size / 2) }, width: size, height: size, transparent: true, clickThrough: true, focusable: false, focus: false };
    const w = this.win = this.ctx.window.open(Object.assign(o, desktop ? { desktop: true } : { over: true }));
    this.desktop = desktop;
    this.size = size;
    this.placed = '';
    w.on('closed', () => { if (this.win === w) { this.win = null; this.fail(new Error('The cat’s window was closed')); } });
    if (!this.shown) w.hide();
  }

  draw(name, n) {
    const s = SETS[name], at = s[((n % s.length) + s.length) % s.length];
    if (at === this.at) return;
    this.at = at;
    if (this.win) this.win.send({ at });
  }

  place() {
    if (!this.win) return;
    if (!this.shown) {
      if (this.placed) this.win.hide();
      this.placed = '';
      return;
    }
    const x = Math.round(this.x - this.size / 2), y = Math.round(this.y - this.size / 2), now = `${x},${y}`;
    if (now === this.placed) return;
    this.win.place({ at: { x, y }, width: this.size, height: this.size });
    if (!this.placed) this.win.show();
    this.placed = now;
  }

  // ---- what the cat does ----
  target() {
    if (this.mode === 'chase') return this.ptr && { x: this.ptr.x, y: this.ptr.y, near: this.size * 1.5 };
    return this.mode === 'goto' ? { x: this.goal.x, y: this.goal.y, near: 0 } : null;
  }

  arrive() {
    Object.assign(this, { x: this.goal.x, y: this.goal.y, mode: 'arrive', arriving: 0, idleAnim: null, idleFrame: 0, walking: false });
    this.draw(WALLS[this.goal.side] || 'scratchWallE', 0);
  }

  idle() {
    this.idleTime += 1;
    if (this.idleTime > 10 && this.idleAnim === null && Math.floor(this.random() * 200) === 0) {
      const l = ['sleeping', 'scratchSelf'], r = geo.nearestScreen(this.screens, this);
      if (r) {
        if (this.x - r.x < this.size) l.push('scratchWallW');
        if (r.x + r.w - this.x < this.size) l.push('scratchWallE');
        if (this.y - r.y < this.size) l.push('scratchWallN');
        if (r.y + r.h - this.y < this.size) l.push('scratchWallS');
      }
      this.idleAnim = l[Math.floor(this.random() * l.length)];
    }
    if (this.idleAnim === null) { this.draw('idle', 0); return; }
    if (this.idleAnim === 'sleeping') this.draw(this.idleFrame < 8 ? 'tired' : 'sleeping', Math.floor(this.idleFrame / 4));
    else this.draw(this.idleAnim, this.idleFrame);
    if (this.idleFrame > (this.idleAnim === 'sleeping' ? 192 : 9)) { this.idleAnim = null; this.idleFrame = 0; return; }
    this.idleFrame += 1;
  }

  // 10 times a second: what it does, and its picture.
  picture() {
    this.frame += 1;
    if (!this.shown) return;
    if (this.mode === 'arrive') {
      this.draw(WALLS[this.goal.side] || 'scratchWallE', this.arriving);
      this.arriving += 1;
      if (this.arriving >= 8) { this.mode = 'stay'; this.say({ ev: 'arrived', id: String(this.goal.id) }); }
      return;
    }
    const t = this.target();
    if (!t) { this.walking = false; this.idle(); return; }
    const dx = this.x - t.x, dy = this.y - t.y, dist = Math.hypot(dx, dy);
    if (this.mode === 'goto' && dist <= 1) { this.arrive(); return; }
    if (this.mode === 'chase' && dist < t.near) { this.walking = false; this.idle(); return; }
    this.idleAnim = null;
    this.idleFrame = 0;
    if (this.idleTime > 1) { // it has to get up first
      this.walking = false;
      this.draw('alert', 0);
      this.idleTime = Math.min(this.idleTime, 7) - 1;
      return;
    }
    this.walking = true;
    this.dir = dirOf(dx, dy, dist);
    this.draw(this.dir, this.frame);
  }

  // As far as the time gone by takes it.
  walk(dt) {
    if (!this.shown || !this.walking || dt <= 0) return;
    const t = this.target();
    if (!t) { this.walking = false; return; }
    const dx = this.x - t.x, dy = this.y - t.y, dist = Math.hypot(dx, dy), far = this.speed * this.size / 32 * 10 * dt / 1000;
    if (this.mode === 'goto' && dist <= Math.max(far, 1)) { this.arrive(); return; }
    if (this.mode === 'chase' && dist < t.near) { this.walking = false; return; }
    if (dist < 0.001) return;
    const d = dirOf(dx, dy, dist);
    if (d !== this.dir) { this.dir = d; this.draw(d, this.frame); }
    this.x -= dx / dist * Math.min(far, dist);
    this.y -= dy / dist * Math.min(far, dist);
    const r = geo.nearestScreen(this.screens, this);
    if (r && !geo.contains(r, this)) {
      this.x = Math.max(r.x + 1, Math.min(r.x + r.w - 2, this.x));
      this.y = Math.max(r.y + 1, Math.min(r.y + r.h - 2, this.y));
    }
  }

  soon(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.tick(), ms); }
  tick() {
    if (this.done) return;
    const now = Date.now(), dt = Math.min(200, Math.max(0, now - this.last));
    this.last = now;
    try {
      const p = this.ctx.window.pointer();
      if (!this.ptr || p.x !== this.ptr.x || p.y !== this.ptr.y) {
        this.ptr = { x: p.x, y: p.y };
        this.movedAt = now;
        this.say({ ev: 'cur', x: p.x, y: p.y });
      }
      for (this.step += dt; this.step >= STEP_MS; this.step -= STEP_MS) this.picture();
      this.walk(dt);
      if (this.shown) this.place();
      if (now - this.slowAt >= 2000) {
        this.slowAt = now;
        this.look().then((changed) => { if (changed) this.say({ ev: 'screens', screens: this.screens }); }).catch(() => {});
      }
    } catch (e) { this.say({ ev: 'error', msg: e.message }); }
    if (!this.done) this.soon(this.walking || now - this.movedAt < STILL_MS ? TICK_MS : REST_MS);
  }
}

module.exports = { can, Cat, SETS };
