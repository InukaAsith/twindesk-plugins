// TwinDesk plugins. GPL-3.0, see LICENSE.
// Plays one scheme in one phone window: its keys, mouse and controller become fingers. A layer of TwinDesk's
// (docs/plugins.md, phonewindow), put in the window only while a scheme is on there; `layer` is all it has of TwinDesk.
//   layer.data {scheme: {landscape, portrait}, chips: {landscape, portrait}, prefs, fingers}
// A key presses its finger in the key's own event. Moves wait for the next animation frame, one for each finger. With no
// key held and no controller in use nothing runs: no timer, no frame. Every way out (the window loses the focus, the picture
// turns or starts again, typing, the layer goes) ends in release(), which lifts every finger.
/* global layer */
'use strict';

const D = layer.data, P = D.prefs;
const MIN_TOUCH = 34; // ms: two frames of a phone, so a game sees even the shortest press
const now = () => performance.now();

// ---- the picture ----

let W = 1, H = 1, S = 1; // its size and its shorter side
let way = '';
function measure(size) {
  W = Math.max(1, size.width); H = Math.max(1, size.height); S = Math.min(W, H);
  return W >= H ? 'landscape' : 'portrait';
}
const px = (d) => (d * S) / W, py = (d) => (d * S) / H; // shorter sides → parts of the picture
const into = (v) => Math.max(0, Math.min(0.9995, v));

// ---- fingers ----
// TwinDesk's own window counts a touchscreen's fingers and a pinch from 0 up: these go from the top down.

const free = D.fingers === 1 ? [0] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const held = new Map(); // pointer id → finger
const timers = new Set();
const loops = new Set(); // run each frame, while there are any
let frame = 0, last = 0;

function after(ms, fn) {
  const t = setTimeout(() => { timers.delete(t); fn(); }, ms);
  timers.add(t);
  return t;
}
const cancel = (t) => { if (t) { clearTimeout(t); timers.delete(t); } };
const wake = () => { if (!frame) frame = requestAnimationFrame(tick); };
function tick(t) {
  frame = 0;
  const dt = last ? Math.min(50, Math.max(0, t - last)) : 16;
  for (const fn of [...loops]) if (loops.has(fn)) fn(dt);
  for (const f of held.values()) flush(f);
  last = loops.size ? t : 0;
  if (loops.size) wake();
}
const loop = (fn) => { loops.add(fn); wake(); };

const live = (f) => !!f && held.get(f.id) === f;
// null when all ten are down: the control does nothing until one is free.
function press(x, y) {
  if (!free.length) return null;
  const f = { id: free.pop(), x: into(x), y: into(y), at: now(), moved: false, ending: 0 };
  held.set(f.id, f);
  layer.touch('down', f.id, f.x, f.y);
  return f;
}
function flush(f) { if (f.moved) { f.moved = false; layer.touch('move', f.id, f.x, f.y); } }
function slide(f, x, y, soon = false) {
  if (!live(f) || f.ending) return;
  x = into(x); y = into(y);
  if (x === f.x && y === f.y) return;
  f.x = x; f.y = y; f.moved = true;
  if (soon) flush(f); else wake();
}
function drop(f) {
  if (!live(f)) return;
  cancel(f.ending);
  flush(f);
  layer.touch('up', f.id, f.x, f.y);
  held.delete(f.id);
  free.push(f.id);
}
function lift(f) {
  if (!live(f) || f.ending) return;
  const left = MIN_TOUCH - (now() - f.at);
  if (left <= 0) drop(f); else f.ending = after(left, () => drop(f));
}

// ---- the mouse ----

const mouse = { x: 0.5, y: 0.5 };
const eyes = []; // who has its movement: the last one that asked
const locks = new Set();
const watchers = new Set(); // told where the pointer is
let locked = false; // we want it held
let leaving = false; // we let go of it: the browser's word of that isn't the person's Esc
function lock(who, on) {
  if (on) locks.add(who); else locks.delete(who);
  if (locked === locks.size > 0) return;
  locked = !locked;
  if (locked) { lift(own); own = null; } else leaving = layer.locked;
  layer.pointerLock(locked);
}
function see(who, on) {
  const i = eyes.indexOf(who);
  if (i >= 0) eyes.splice(i, 1);
  if (on) eyes.push(who);
  lock(who, on);
}

// ---- the controls ----
// Each: down(name, code), up(name), stop() lets go of everything, wants(name) → false: not now, the key is free.
// name is which of its keys (lib/model.js KINDS).

const KINDS = {
  tap(c) {
    let f = null, t = 0;
    return {
      down() {
        if (c.mode === 'toggle' && live(f)) { lift(f); f = null; return; }
        if (c.mode === 'tap') { cancel(t); drop(f); }
        f = press(c.x, c.y);
        if (c.mode === 'tap' && f) t = after(c.time, () => drop(f));
      },
      up() { if (c.mode === 'hold') { lift(f); f = null; } },
      stop() { cancel(t); drop(f); f = null; },
    };
  },

  repeat(c) {
    let f = null, t = 0, on = false, left = 0;
    const every = 1000 / c.rate;
    const end = () => { on = false; cancel(t); drop(f); f = null; };
    const go = () => {
      f = press(c.x, c.y);
      t = after(every / 2, () => {
        drop(f); f = null;
        if (c.mode === 'count' && --left <= 0) { on = false; return; }
        t = after(every / 2, go);
      });
    };
    return {
      down() { if (on) { if (c.mode === 'toggle') end(); return; } on = true; left = c.count; go(); },
      up() { if (c.mode === 'hold') { on = false; cancel(t); lift(f); f = null; } },
      stop: end,
    };
  },

  dpad(c) {
    const at = {}; // direction → when it was pressed
    let f = null, was = null, fast = false, twice = false, lastDir = '', lastAt = -1e9, stick = null;
    const axis = (neg, pos) => (at[neg] || at[pos] ? ((at[pos] || 0) > (at[neg] || 0) ? 1 : -1) : 0); // both: the later one
    function update() {
      let x = axis('left', 'right'), y = axis('up', 'down');
      const n = Math.hypot(x, y);
      let d = fast || twice ? c.far : c.r;
      if (n) { x /= n; y /= n; } else if (stick) { x = stick.x; y = stick.y; if (!fast) d = c.r; } else { lift(f); was = f || was; f = null; twice = false; return; }
      if (!live(f)) { drop(was); was = null; f = press(c.x, c.y); }
      slide(f, c.x + px(x * d), c.y + py(y * d), !stick);
    }
    return {
      down(k) {
        if (k === 'fast') { fast = true; if (f) update(); return; }
        const t = now();
        if (c.double && lastDir === k && t - lastAt < 280) twice = true;
        lastDir = k; lastAt = t; at[k] = t + 1;
        update();
      },
      up(k) { if (k === 'fast') { fast = false; if (f) update(); return; } at[k] = 0; update(); },
      stick: c.stick && ((v) => { if (!v && !stick) return; stick = v; update(); }),
      stop() { for (const k in at) at[k] = 0; fast = twice = false; stick = null; drop(f); drop(was); f = was = null; },
    };
  },

  // The mouse as a finger that drags over the picture and starts again when it has gone too far.
  drag(c) {
    let f = null, wait = 0, dx = 0, dy = 0, resting = 0, movedAt = 0;
    const rest = () => {
      const left = c.rest - (now() - movedAt);
      if (left > 5) resting = after(left, rest); else { resting = 0; drop(f); f = null; }
    };
    function run() {
      if (wait || (!dx && !dy)) return;
      if (!live(f)) { f = press(c.x, c.y); if (!f) { dx = dy = 0; return; } }
      movedAt = now();
      if (c.rest && !resting) resting = after(c.rest, rest);
      const x = f.x + dx, y = f.y + dy;
      dx = dy = 0;
      const far = Math.hypot(((x - c.x) * W) / S, ((y - c.y) * H) / S);
      slide(f, x, y);
      if (far < c.range && x > 0.005 && x < 0.995 && y > 0.005 && y < 0.995) return;
      drop(f); f = null; // it goes on from the middle, with what comes next
      if (c.gap) wait = after(c.gap, () => { wait = 0; if (dx || dy) soon(); });
    }
    const soon = () => loop(once);
    const once = () => { loops.delete(once); run(); };
    return {
      add(x, y) { dx += x; dy += P.invertY ? -y : y; soon(); }, // parts of the picture
      stop() { loops.delete(once); cancel(wait); cancel(resting); wait = resting = 0; dx = dy = 0; drop(f); f = null; },
    };
  },

  aim(c) {
    const finger = KINDS.drag(c);
    let on = false, paused = false, fire = null;
    const me = { delta: (x, y) => finger.add(x * c.sensX * P.sens, y * c.sensY * P.sens) };
    const active = () => on && !paused;
    const set = () => { see(me, active()); if (!active()) { finger.stop(); lift(fire); fire = null; } };
    return {
      wants: (k) => k === 'key' || (k === 'fire' ? active() : on),
      down(k) {
        if (k === 'key') { on = !on; paused = false; set(); say(on ? 'Aiming' : ''); }
        else if (k === 'pause') { paused = c.pauseMode === 'toggle' ? !paused : true; set(); } else { drop(fire); fire = press(c.fireAt.x, c.fireAt.y); }
      },
      up(k) { if (k === 'pause' && c.pauseMode === 'hold' && paused) { paused = false; set(); } else if (k === 'fire') { lift(fire); fire = null; } },
      unlocked() { if (active()) { on = false; set(); } }, // Esc: the browser's own way out
      stick: c.stick && ((v, dt) => { if (v) finger.add(...pushed(v, dt, c)); else if (!active()) finger.stop(); }),
      stop() { on = paused = false; set(); drop(fire); fire = null; },
    };
  },

  look(c) {
    const finger = KINDS.drag(c), at = {};
    let on = false;
    const me = { delta: (x, y) => finger.add(x * c.sensX * P.sens, y * c.sensY * P.sens) };
    const turning = () => at.up || at.down || at.left || at.right;
    const idle = () => { if (!on && !turning()) finger.stop(); };
    const run = (dt) => {
      const d = (c.speed * dt) / 1000;
      finger.add(px(((at.right || 0) - (at.left || 0)) * d), py(((at.down || 0) - (at.up || 0)) * d) * (P.invertY ? -1 : 1));
    };
    const set = (v) => { on = v; see(me, on); idle(); };
    return {
      down(k) { if (k === 'key') set(c.mode === 'toggle' ? !on : true); else { at[k] = 1; loop(run); } },
      up(k) { if (k === 'key') { if (c.mode === 'hold') set(false); return; } at[k] = 0; if (!turning()) { loops.delete(run); idle(); } },
      unlocked() { if (on) set(false); },
      stick: c.stick && ((v, dt) => { if (v) finger.add(...pushed(v, dt, c)); else idle(); }),
      stop() { for (const k in at) at[k] = 0; loops.delete(run); set(false); finger.stop(); },
    };
  },

  swipe(c) {
    let f = null, t = 0, side = 1, down = '';
    const a = (c.angle * Math.PI) / 180;
    const run = (dt) => {
      t += dt;
      const k = Math.min(1, t / c.time) * c.r * side;
      slide(f, c.x + px(Math.cos(a) * k), c.y + py(Math.sin(a) * k));
      if (t < c.time && live(f)) return;
      loops.delete(run);
      if (!(c.stay && down)) drop(f);
    };
    return {
      down(k) { drop(f); side = k === 'back' ? -1 : 1; down = k; t = 0; f = press(c.x, c.y); if (f) loop(run); },
      up(k) { if (down !== k) return; down = ''; if (!loops.has(run)) drop(f); },
      stop() { loops.delete(run); drop(f); f = null; down = ''; },
    };
  },

  // Two fingers either side of the middle: apart and together (zoom), or round (rotate).
  pair(c, turns) {
    let a = null, b = null, dir = 0, todo = 0, rest = 0, d = 0, angle = 0;
    const end = () => { loops.delete(run); drop(a); drop(b); a = b = null; rest = 0; };
    const put = (soon) => {
      const x = px(Math.cos(angle) * d), y = py(Math.sin(angle) * d);
      if (soon) { a = press(c.x + x, c.y + y); b = a && press(c.x - x, c.y - y); if (!b) end(); return !!b; }
      slide(a, c.x + x, c.y + y); slide(b, c.x - x, c.y - y);
      return true;
    };
    const start = () => {
      angle = turns ? 0 : (c.angle * Math.PI) / 180;
      d = turns ? c.r : dir > 0 ? c.r * 0.35 : c.r;
      return put(true);
    };
    const run = (dt) => {
      if (!holding && todo <= 0) { rest += dt; if (rest > 120) end(); return; } // the next notch goes on from here
      rest = 0;
      const each = turns ? (c.speed * dt) / 1000 : (c.speed * c.r * dt) / 1000;
      let go = todo > 0 ? Math.min(todo, Math.max(each, todo / 4)) : each;
      if (todo > 0) todo -= go;
      if (turns) angle += (dir * go * Math.PI) / 180;
      else {
        d += dir * go;
        if (d > c.r || d < c.r * 0.3) { d = Math.max(c.r * 0.3, Math.min(c.r, d)); put(); drop(a); drop(b); if (holding || todo > 0.0001) { if (!start()) todo = 0; } else { end(); } return; }
      }
      put();
    };
    let holding = 0;
    return {
      down(k) {
        const to = k === 'in' || k === 'right' ? 1 : -1;
        if (to !== dir && a && !turns) end();
        if (to !== dir) todo = 0;
        dir = to; holding = k;
        todo = Math.min(turns ? 360 : c.r * 2, todo + (turns ? c.step : c.step * c.r * 2));
        if (!live(a) && !start()) { todo = 0; holding = 0; return; }
        loop(run);
      },
      up(k) { if (holding === k) holding = 0; },
      stop() { holding = todo = 0; end(); },
    };
  },
  zoom: (c) => KINDS.pair(c, false),
  rotate: (c) => KINDS.pair(c, true),

  walk(c) {
    let f = null, t = 0;
    const to = () => { const v = toward(c.hero); slide(f, c.x + px(v.x * c.r), c.y + py(v.y * c.r), true); return v.d; };
    const follow = () => { loops.delete(follow); to(); };
    const w = () => loop(follow);
    const end = (atOnce) => { watchers.delete(w); loops.delete(follow); cancel(t); if (atOnce) drop(f); else lift(f); f = null; };
    return {
      down(k) {
        if (k === 'stop') return end(true);
        cancel(t);
        if (!live(f)) f = press(c.x, c.y);
        if (!f) return undefined;
        const d = to();
        if (c.mode === 'hold') watchers.add(w); else t = after(Math.max(60, d * c.pace), () => end(true));
        return undefined;
      },
      up(k) { if (k === 'key' && c.mode === 'hold') end(false); },
      stop() { end(true); },
    };
  },

  skill(c) {
    let f = null, t = 0;
    const to = () => { const v = toward(c.hero), k = Math.min(1, v.d / c.reach) * c.r; slide(f, c.x + px(v.x * k), c.y + py(v.y * k), true); };
    const follow = () => { loops.delete(follow); to(); };
    const w = () => loop(follow);
    const quit = () => { watchers.delete(w); loops.delete(follow); cancel(t); };
    return {
      wants: (k) => k === 'key' || live(f), // cancel: only while it's aimed
      down(k) {
        quit();
        if (k === 'cancel') { const g = f; f = null; slide(g, c.cancelAt.x, c.cancelAt.y, true); if (live(g)) g.ending = after(50, () => drop(g)); return; }
        drop(f);
        f = press(c.x, c.y);
        if (!f) return;
        to();
        if (c.mode === 'quick') t = after(50, () => { drop(f); f = null; }); else watchers.add(w);
      },
      up(k) { if (k === 'key' && c.mode === 'aim' && f) { if (loops.has(follow)) to(); quit(); lift(f); f = null; } },
      stop() { quit(); drop(f); f = null; },
    };
  },

  edge(c) {
    let f = null, on = !c.key, x = 0, y = 0;
    const end = () => { loops.delete(run); drop(f); f = null; x = y = 0; };
    const run = (dt) => {
      if (!live(f)) f = press(c.x, c.y);
      if (!f) return;
      const d = (c.speed * dt) / 1000, n = Math.hypot(x, y);
      slide(f, f.x - px((x / n) * d), f.y - py((y / n) * d)); // the map follows the finger: away from the edge
      if (Math.hypot(((f.x - c.x) * W) / S, ((f.y - c.y) * H) / S) >= c.range || f.x <= 0 || f.y <= 0 || f.x >= 0.999 || f.y >= 0.999) { drop(f); f = null; }
    };
    const w = (gone) => {
      const m = c.margin;
      x = mouse.x < px(m) ? -1 : mouse.x > 1 - px(m) ? 1 : 0;
      y = mouse.y < py(m) ? -1 : mouse.y > 1 - py(m) ? 1 : 0;
      if (gone || !on || locked || (!x && !y)) end(); else loop(run);
    };
    return {
      down() { on = !on; w(); }, up() {},
      stop: end, watch: w,
    };
  },

  scroll(c) {
    let t = 0;
    const go = (d) => { layer.scroll(c.x, c.y, 0, d * c.amount); t = after(1000 / c.rate, () => go(d)); };
    let which = '';
    return { down(k) { cancel(t); which = k; go(k === 'up' ? 1 : -1); }, up(k) { if (k === which) cancel(t); }, stop() { cancel(t); } };
  },

  script(c) {
    let on = 0, runs = 0, t = 0, down = [], keys = [], moving = null, one = null;
    const end = () => {
      on = 0; cancel(t); if (moving) { loops.delete(moving); moving = null; }
      for (const f of down) drop(f);
      drop(one);
      for (const k of keys) virtual(k, false);
      down = []; keys = [];
    };
    function next(i, id) {
      if (on !== id) return;
      const s = c.steps[i];
      if (!s) { for (const f of down) drop(f); down = []; if (c.mode === 'once') end(); else t = after(50, () => next(0, id)); return; }
      const go = (ms) => { if (ms > 0) t = after(ms, () => next(i + 1, id)); else next(i + 1, id); };
      if (s.do === 'wait') return go(s.ms);
      if (s.do === 'down') { drop(down[s.finger]); down[s.finger] = press(s.x, s.y); return go(0); }
      if (s.do === 'up') { drop(down[s.finger]); return go(0); }
      if (s.do === 'tap') { one = press(s.x, s.y); t = after(Math.max(MIN_TOUCH, s.ms), () => { drop(one); next(i + 1, id); }); return undefined; }
      if (s.do === 'key') { keys.push(s.key); virtual(s.key, true); t = after(Math.max(MIN_TOUCH, s.ms), () => { keys = keys.filter((k) => k !== s.key); virtual(s.key, false); next(i + 1, id); }); return undefined; }
      const f = down[s.finger];
      if (!live(f) || !s.ms) { slide(f, s.x, s.y, true); return go(s.ms); }
      const x0 = f.x, y0 = f.y;
      let at = 0;
      moving = (dt) => {
        at += dt;
        const k = Math.min(1, at / s.ms);
        slide(f, x0 + (s.x - x0) * k, y0 + (s.y - y0) * k);
        if (k === 1) { loops.delete(moving); moving = null; flush(f); next(i + 1, id); }
      };
      return loop(moving);
    }
    return {
      script: true,
      down() { if (on) { if (c.mode === 'toggle') end(); return; } if (c.steps.length) next(0, on = ++runs); },
      up() { if (c.mode === 'hold') end(); },
      stop: end,
    };
  },
};

// From a point of the picture to the pointer: a direction, and how far in shorter sides.
function toward(p) {
  const x = ((mouse.x - p.x) * W) / S, y = ((mouse.y - p.y) * H) / S, d = Math.hypot(x, y);
  return d < 0.005 ? { x: 0, y: 0, d: 0 } : { x: x / d, y: y / d, d };
}
// A stick pushed for dt → what the mouse would have moved.
const pushed = (v, dt, c) => { const d = (P.padSens * 1.2 * dt) / 1000; return [px(v.x * d * c.sensX), py(v.y * d * c.sensY)]; };

// ---- keys ----

const EITHER = { ControlLeft: 'Ctrl', ControlRight: 'Ctrl', ShiftLeft: 'Shift', ShiftRight: 'Shift', AltLeft: 'Alt', AltRight: 'Alt', MetaLeft: 'Meta', MetaRight: 'Meta' };
const MODS = [['shift', 'ShiftLeft', 'ShiftRight'], ['ctrl', 'ControlLeft', 'ControlRight'], ['alt', 'AltLeft', 'AltRight'], ['meta', 'MetaLeft', 'MetaRight']];
let controls = [];
let binds = new Map(); // a key's last part → [{parts, rest, name, c, on}]
let mine = new Set(); // every part of every key: these never reach the phone
const keys = new Set(); // held now
const eaten = new Set(); // keys whose press was kept from the phone: their release is too
const has = (p) => keys.has(p) || Object.keys(EITHER).some((k) => EITHER[k] === p && keys.has(k));

function keyDown(code, plain = false) { // plain: from a script, which starts no other
  if (!plain) keys.add(code);
  const all = [];
  for (const n of [code, EITHER[code]]) for (const b of (n && binds.get(n)) || []) if (!b.on && !(plain && b.c.script) && b.rest.every(has) && (!b.c.wants || b.c.wants(b.name))) all.push(b);
  const most = Math.max(0, ...all.map((b) => b.parts.length)); // Ctrl+1 is not also 1
  for (const b of all) if (b.parts.length === most) { b.on = true; b.c.down(b.name); }
  return most > 0;
}
function keyUp(code) {
  keys.delete(code);
  const gone = [code, EITHER[code]].filter((p) => p && !has(p));
  for (const l of binds.values()) for (const b of l) if (b.on && b.parts.some((p) => gone.includes(p))) { b.on = false; b.c.up(b.name); }
}
const isMine = (code) => mine.has(code) || (code in EITHER && mine.has(EITHER[code]));

// A script's key: what is mapped to it, or the key itself on the phone.
let typing = false; // a key of ours on its way to the phone: not to be looked at
const typed = new Set();
function virtual(code, down) {
  if (binds.has(code)) { if (down) keyDown(code, true); else if (!keys.has(code)) keyUp(code); return; }
  if (down === typed.has(code)) return;
  if (down) typed.add(code); else typed.delete(code);
  const m = /^(?:Key|Digit)(.)$/.exec(code);
  typing = true;
  window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: m ? m[1].toLowerCase() : code === 'Space' ? ' ' : code, bubbles: true, cancelable: true }));
  typing = false;
}

// Everything up, now.
function release(all = true) {
  for (const c of controls) c.stop();
  for (const t of timers) clearTimeout(t);
  timers.clear();
  loops.clear();
  for (const f of [...held.values()]) drop(f);
  for (const k of [...typed]) virtual(k, false);
  for (const l of binds.values()) for (const b of l) b.on = false;
  own = null;
  if (all) { seen = 0; passed = false; }
  keys.clear();
  if (all) eaten.clear(); // (kept when the picture turns: those keys are still down)
  locks.clear();
  eyes.length = 0;
  if (locked) { locked = false; leaving = layer.locked; layer.pointerLock(false); }
  if (frame) cancelAnimationFrame(frame);
  frame = last = 0;
  pad.stop();
}

// ---- events ----

const BIT = [1, 4, 2, 8, 16];
let own = null; // the left button's own finger, where nothing is mapped to it
let seen = 0; // the mouse buttons whose press we saw
let passed = false; // the mouse button now down went to TwinDesk's window: so does the rest of it
let wheel = 0, wheelAt = 0;

function event(e) {
  if (typing) return false;
  if (e.type === 'blur') { release(); return false; }
  if (e.type === 'keydown' || e.type === 'keyup') return keyEvent(e);
  if (e.pointer === 'touch') return false; // a finger on this computer's own screen is one on the phone already
  mods(e);
  if (!locked) { mouse.x = e.x; mouse.y = e.y; }
  if (e.type === 'wheel') return turned(e);
  const bit = BIT[e.button] || 0, code = 'Mouse' + e.button;
  const pressing = !!(e.buttons & bit) && !(seen & bit);
  // A button pressed before we were here is TwinDesk's window's: it gets the rest of it too, or its finger would stay.
  if (e.buttons & ~(seen | bit) || (bit && !(e.buttons & bit) && !(seen & bit))) passed = true;
  if (pressing) seen |= bit;
  // Buttons go by what is held: a release that was missed is found at the next event.
  for (let b = 0; b < 5; b++) if (!(e.buttons & BIT[b])) { seen &= ~BIT[b]; if (keys.has('Mouse' + b)) keyUp('Mouse' + b); }
  if (own && !(e.buttons & 1)) { slide(own, e.x, e.y); lift(own); own = null; }
  if (pressing) {
    if (locked && !layer.locked) layer.pointerLock(true); // refused before (just after Esc)
    const used = keyDown(code);
    if (!isMine(code)) keys.delete(code);
    if (!used && !locked && !passed) {
      if (e.button === 0) own = press(e.x, e.y);
      else if (!isMine(code) && e.buttons === bit) passed = true; // Back and Home, as always
    }
  }
  const eat = !passed;
  if (e.type === 'mousemove') {
    if (own) slide(own, e.x, e.y);
    const r = eyes.length && (e.dx || e.dy) ? layer.canvasRect : null;
    if (r) eyes[eyes.length - 1].delta(e.dx / r.width, e.dy / r.height);
    for (const w of watchers) w();
  }
  if (!e.buttons) passed = false;
  return eat;
}

function keyEvent(e) {
  if (e.type === 'keydown') {
    if (e.code === P.typeKey) { if (!e.repeat) { eaten.add(e.code); play(false); } return true; }
    if (e.repeat) return eaten.has(e.code);
    mods(e, e.code);
    keyDown(e.code);
    if (!isMine(e.code)) { keys.delete(e.code); return false; }
    eaten.add(e.code);
    return true;
  }
  keyUp(e.code);
  mods(e);
  // macOS tells of no other key's release while Command is held: they go with it.
  if (/^Meta/.test(e.code)) for (const k of [...keys]) if (!/^(Mouse|Pad)/.test(k)) keyUp(k);
  return eaten.delete(e.code);
}
// Shift, Ctrl, Alt or Command let go where we couldn't see it.
function mods(e, but = '') { for (const [flag, l, r] of MODS) if (!e[flag]) for (const k of [l, r]) if (k !== but && k !== 'AltRight' && keys.has(k)) keyUp(k); } // (AltGr has no flag of its own)

function turned(e) {
  const t = now();
  if (t - wheelAt > 200 || Math.sign(wheel) !== Math.sign(e.deltaY)) wheel = 0;
  wheelAt = t;
  const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
  if (!e.deltaY || !mine.has(code)) return false;
  wheel += e.deltaY;
  if (Math.abs(wheel) >= 50) { wheel = 0; keyDown(code); keyUp(code); } // a notch; a touchpad's small steps add up to one
  return true;
}

// ---- a controller ----
// Looked at once a frame, and only while a scheme that uses one is on, one is connected and the window has the focus.

const pad = {
  on: false,
  first: () => { for (const g of navigator.getGamepads()) if (g && g.connected) return g; return null; },
  start() { if (pad.uses && playing && !pad.on && document.hasFocus() && pad.first()) { pad.on = true; loop(pad.look); } },
  stop() { pad.on = false; loops.delete(pad.look); },
  set(code, v) { const was = keys.has(code); if (v > (was ? 0.4 : 0.5)) { if (!was) keyDown(code); } else if (was) keyUp(code); },
  axis(g, i) {
    const x = g.axes[i] || 0, y = g.axes[i + 1] || 0, d = Math.hypot(x, y);
    if (d <= P.dead || !d) return null;
    const k = Math.min(1, (d - P.dead) / (1 - P.dead)) / d;
    return { x: x * k, y: y * k };
  },
  look(dt) {
    const g = pad.first();
    if (!g) { pad.off(); return; }
    for (let i = 0; i < 17 && i < g.buttons.length; i++) if (mine.has('Pad' + i)) pad.set('Pad' + i, g.buttons[i].value);
    const l = pad.axis(g, 0), r = pad.axis(g, 2);
    for (const [s, v] of [['L', l], ['R', r]]) for (const [d, x] of [['Up', v ? -v.y : 0], ['Down', v ? v.y : 0], ['Left', v ? -v.x : 0], ['Right', v ? v.x : 0]]) if (mine.has(`Pad${s}${d}`)) pad.set(`Pad${s}${d}`, x);
    for (const c of controls) if (c.stick) c.stick(c.side === 'left' ? l : r, dt);
  },
  off() { for (const k of [...keys]) if (/^Pad/.test(k)) keyUp(k); for (const c of controls) if (c.stick) c.stick(null, 0); pad.stop(); },
  uses: false,
};

// ---- the keys on the picture, and what is going on ----

const box = document.createElement('div');
box.className = 'tdkm-keys';
const toast = document.createElement('div');
toast.className = 'tdkm-say';
layer.root.append(box, toast);
let saying = 0;
function say(text, ms = 1600) {
  clearTimeout(saying);
  toast.textContent = text;
  toast.classList.toggle('on', !!text);
  if (text) saying = setTimeout(() => toast.classList.remove('on'), ms);
}
function where() {
  const r = layer.canvasRect;
  Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
}
function draw() {
  const show = P.overlay && playing;
  box.hidden = !show;
  box.style.opacity = String(P.opacity);
  box.replaceChildren(...(show ? D.chips[way] : []).map((c) => {
    const s = document.createElement('span');
    s.textContent = c.text;
    s.style.left = `${into(c.x + px(c.dx)) * 100}%`;
    s.style.top = `${into(c.y + py(c.dy)) * 100}%`;
    return s;
  }));
  where();
}
const sizes = new ResizeObserver(where);
const canvas = document.getElementById('screen');
sizes.observe(canvas);
sizes.observe(document.documentElement);

// ---- on and off ----

let playing = false;
// Which controls: the ones for the way the picture is turned now.
function load() {
  release(false);
  way = measure(layer.size);
  binds = new Map(); mine = new Set();
  controls = D.scheme[way].map((c) => {
    const x = KINDS[c.type](c);
    x.side = c.stick;
    for (const [k, v] of Object.entries(c)) {
      if (!D.keys[c.type].includes(k) || !v) continue;
      const parts = v.split('+'), end = parts[parts.length - 1];
      for (const p of parts) mine.add(p);
      if (!binds.has(end)) binds.set(end, []);
      binds.get(end).push({ parts, rest: parts.slice(0, -1), name: k, c: x, on: false });
    }
    return x;
  });
  watchers.clear();
  for (const c of controls) if (c.watch) watchers.add(c.watch);
  pad.uses = controls.some((c) => c.stick) || [...mine].some((k) => /^Pad/.test(k));
  play(playing);
}
const leave = () => { for (const c of controls) if (c.watch) c.watch(true); };
const back = (e) => { if (e.code === P.typeKey && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); play(true); eaten.add(e.code); } };
let shown = null;
// Playing, or typing: then the window's own keys and mouse are TwinDesk's again, and only the switch's key is looked for.
function play(on) {
  const some = controls.length > 0;
  if (!on) release();
  playing = on && some;
  layer.capture(playing ? event : null);
  window[on || !some ? 'removeEventListener' : 'addEventListener']('keydown', back, true);
  canvas[playing ? 'addEventListener' : 'removeEventListener']('pointerleave', leave);
  for (const n of ['gamepadconnected', 'focus']) window[playing && pad.uses ? 'addEventListener' : 'removeEventListener'](n, pad.start);
  if (playing) pad.start();
  draw();
  const said = !some ? `No keys for ${way === 'portrait' ? 'an upright' : 'a sideways'} picture in ${D.scheme.name}` : on ? `Key mapping: ${D.scheme.name}. Press ${P.typeLabel} to type` : `Typing. Press ${P.typeLabel} to play`;
  if (said !== shown) say(shown = said, 2200);
  if (!some) playing = on; // it plays when the picture turns back
}

layer.on('size', load); // turned, or the picture started again: what was down there is gone
layer.on('lock', (on) => { if (on) return; if (leaving) { leaving = false; return; } if (locked) { locked = false; locks.clear(); eyes.length = 0; for (const c of controls) if (c.unlocked) c.unlocked(); } });
layer.on('stop', () => { play(false); clearTimeout(saying); sizes.disconnect(); window.removeEventListener('keydown', back, true); });
playing = true;
load();
