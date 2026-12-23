// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// Neko's window on the Mac (JavaScript for Automation: osascript -l JavaScript neko-mac.js).
// A small click-through window that draws the cat, above every window or (level desktop) on the desktop: just
// above the desktop's icons, under every window. Same protocol as neko-win.cs.txt:
//   in:  cfg {sheet, scale, speed, level: top|desktop} | show {x, y} | hide | chase | stay | goto {x, y, side, id} | quit
//   out: ready {screens} | cfgd {size} | cur {x, y} | screens {screens} | arrived {id} | error {msg}
// Coordinates are desktop points with the origin at the top left of the main display.
// Timing: a tick 30 times a second moves the cat by the time gone by (its speed is per second, whatever the
// rate); its pictures change 10 times a second, as in the original Neko.
/* global ObjC, $ */
ObjC.import('Cocoa');

var TICK_S = 1 / 30;  // how often the cat moves
var STEP_MS = 100;    // how often its picture changes
var CUR_MS = 30;      // how often the pointer is told to the plugin, at most
var TOP_LEVEL = 25;   // the status window level: above normal windows

// Just above the desktop's icons (kCGDesktopIconWindowLevel + 1): under every window.
function desktopLevel() {
  try {
    ObjC.import('CoreGraphics');
    var l = Number($.CGWindowLevelForKey(18)); // kCGDesktopIconWindowLevelKey
    if (isFinite(l) && l < 0) return l + 1;
  } catch (e) { /* the number it has had for years */ }
  return -2147483648 + 20 + 20 + 1;
}

var SETS = {
  idle: [3, 3], alert: [7, 3], scratchSelf: [5, 0, 6, 0, 7, 0],
  scratchWallN: [0, 0, 0, 1], scratchWallS: [7, 1, 6, 2], scratchWallE: [2, 2, 2, 3], scratchWallW: [4, 0, 4, 1],
  tired: [3, 2], sleeping: [2, 0, 2, 1],
  N: [1, 2, 1, 3], NE: [0, 2, 0, 3], E: [3, 0, 3, 1], SE: [5, 1, 5, 2],
  S: [6, 3, 7, 2], SW: [5, 3, 6, 1], W: [4, 2, 4, 3], NW: [1, 0, 1, 1],
};

var inbox = [];
var inBuf = '';
var quit = false;

function out(o) {
  var s = $(JSON.stringify(o) + '\n');
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(s.dataUsingEncoding($.NSUTF8StringEncoding));
}

ObjC.registerSubclass({
  name: 'TDNekoReader',
  methods: {
    'got:': {
      types: ['void', ['id']],
      implementation: function (n) {
        var data = n.userInfo.objectForKey('NSFileHandleNotificationDataItem');
        if (!data || data.isNil() || Number(data.length) === 0) { quit = true; return; }
        inBuf += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
        var i;
        while ((i = inBuf.indexOf('\n')) >= 0) {
          var line = inBuf.slice(0, i);
          inBuf = inBuf.slice(i + 1);
          try { inbox.push(JSON.parse(line)); } catch (e) { /* not a command */ }
        }
        $.NSFileHandle.fileHandleWithStandardInput.readInBackgroundAndNotify;
      },
    },
  },
});

var app = $.NSApplication.sharedApplication;
app.setActivationPolicy(1); // accessory: no Dock icon
app.finishLaunching;

var win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 48, 48), 0, 2, false);
win.setOpaque(false);
win.setBackgroundColor($.NSColor.clearColor);
win.setHasShadow(false);
win.setIgnoresMouseEvents(true);
win.setLevel(TOP_LEVEL);
win.setCollectionBehavior(1 | 16 | 64 | 256); // all spaces, stationary, out of the window cycle, beside full-screen apps
win.setReleasedWhenClosed(false);
var view = $.NSImageView.alloc.initWithFrame($.NSMakeRect(0, 0, 48, 48));
view.setImageScaling(2); // none
win.setContentView(view);

var sheet = null, sheetW = 256, sheetH = 128, tileW = 32, tileH = 32;
var frames = {};
var size = 48, scale = 1.5, speed = 10, level = 'top';
var x = 200, y = 200, shown = false, mode = 'stay', walking = false, walkDir = '';
var gx = 0, gy = 0, gside = 'right', gid = '';
var arriveFrames = 0, frameCount = 0, idleTime = 0, idleFrame = 0, idleAnim = null;
var curImg = null, ptr = null, sentX = null, sentY = null, sentAt = -1000, screensSig = '', scr = [];
var placedX = null, placedY = null, onScreen = false;
var lastT = 0, stepAcc = 0, slowAt = 0;

function applyLevel() {
  win.setLevel(level === 'desktop' ? desktopLevel() : TOP_LEVEL);
  if (onScreen) win.orderFrontRegardless;
}

function primaryHeight() {
  return $.NSScreen.screens.objectAtIndex(0).frame.size.height;
}

function screens() {
  var list = [];
  var all = $.NSScreen.screens;
  var ph = primaryHeight();
  for (var i = 0; i < Number(all.count); i++) {
    var f = all.objectAtIndex(i).frame;
    list.push({ x: Math.round(f.origin.x), y: Math.round(ph - (f.origin.y + f.size.height)), w: Math.round(f.size.width), h: Math.round(f.size.height) });
  }
  return list;
}

function cursor() {
  var m = $.NSEvent.mouseLocation;
  return { x: Math.round(m.x), y: Math.round(primaryHeight() - m.y) };
}

function loadSheet(path) {
  var img = $.NSImage.alloc.initWithContentsOfFile($(path));
  if (!img || img.isNil()) throw new Error('Could not open the sprite sheet ' + path);
  var rep = img.representations.objectAtIndex(0);
  var pw = Number(rep.pixelsWide), ph = Number(rep.pixelsHigh);
  if (!(pw >= 8 && ph >= 4)) throw new Error('The sprite sheet is too small: it needs 8 x 4 frames');
  img.setSize($.NSMakeSize(pw, ph));
  sheet = img; sheetW = pw; sheetH = ph; tileW = pw / 8; tileH = ph / 4;
}

function tile(col, row) {
  var img = $.NSImage.alloc.initWithSize($.NSMakeSize(size, size));
  img.lockFocus;
  $.NSGraphicsContext.currentContext.setImageInterpolation(1); // none: crisp pixels
  sheet.drawInRectFromRectOperationFraction(
    $.NSMakeRect(0, 0, size, size),
    $.NSMakeRect(col * tileW, sheetH - (row + 1) * tileH, tileW, tileH),
    2, 1.0);
  img.unlockFocus;
  return img;
}

function build() {
  size = Math.max(16, Math.round(32 * scale));
  frames = {};
  Object.keys(SETS).forEach(function (k) {
    var v = SETS[k], arr = [];
    for (var i = 0; i < v.length; i += 2) arr.push(tile(v[i], v[i + 1]));
    frames[k] = arr;
  });
  win.setContentSize($.NSMakeSize(size, size));
  view.setFrame($.NSMakeRect(0, 0, size, size));
  curImg = null;
  placedX = null; placedY = null;
  setSprite('idle', 0);
  place();
}

function setSprite(name, f) {
  var arr = frames[name];
  if (!arr || !arr.length) return;
  var img = arr[((f % arr.length) + arr.length) % arr.length];
  if (img !== curImg) {
    curImg = img;
    view.setImage(img);
    view.display;
  }
}

function place() {
  if (!shown) {
    if (onScreen) { win.orderOut(null); onScreen = false; }
    placedX = null; placedY = null;
    return;
  }
  var px = Math.round(x - size / 2), py = Math.round(y - size / 2);
  if (px !== placedX || py !== placedY) {
    placedX = px; placedY = py;
    win.setFrameOrigin($.NSMakePoint(px, Math.round(primaryHeight() - (py + size))));
  }
  if (!onScreen) { win.orderFrontRegardless; onScreen = true; }
}

function wallFor(side) {
  return { left: 'scratchWallW', top: 'scratchWallN', bottom: 'scratchWallS' }[side] || 'scratchWallE';
}

function dirOf(dx, dy, dist) {
  var d = '';
  if (dy / dist > 0.5) d += 'N';
  if (dy / dist < -0.5) d += 'S';
  if (dx / dist > 0.5) d += 'W';
  if (dx / dist < -0.5) d += 'E';
  return d || 'E';
}

function screenAt(px, py) {
  var list = scr.length ? scr : screens();
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return { r: r, inside: true };
  }
  var best = list[0], bd = Infinity;
  list.forEach(function (r) {
    var cx = Math.max(r.x, Math.min(r.x + r.w - 1, px)), cy = Math.max(r.y, Math.min(r.y + r.h - 1, py));
    var d = (px - cx) * (px - cx) + (py - cy) * (py - cy);
    if (d < bd) { bd = d; best = r; }
  });
  return { r: best, inside: false };
}

function handle(m) {
  var c = m.cmd;
  if (c === 'cfg') {
    scale = Math.max(0.5, Math.min(4, Number(m.scale) || 1.5));
    speed = Math.max(2, Math.min(40, Number(m.speed) || 10));
    var lv = m.level === 'desktop' ? 'desktop' : 'top';
    if (lv !== level) { level = lv; applyLevel(); }
    loadSheet(String(m.sheet || ''));
    build();
    out({ ev: 'cfgd', size: size });
  } else if (c === 'show') {
    x = Number(m.x); y = Number(m.y);
    shown = true; walking = false; idleTime = 8; idleAnim = null; idleFrame = 0;
    setSprite('alert', 0);
    place();
  } else if (c === 'hide') { shown = false; walking = false; mode = 'stay'; place(); }
  else if (c === 'chase') mode = 'chase';
  else if (c === 'stay') { mode = 'stay'; walking = false; }
  else if (c === 'goto') { gx = Number(m.x); gy = Number(m.y); gside = String(m.side || 'right'); gid = String(m.id); mode = 'goto'; arriveFrames = 0; }
  else if (c === 'quit') quit = true;
}

function idle() {
  idleTime++;
  if (idleTime > 10 && idleAnim === null && Math.floor(Math.random() * 200) === 0) {
    var opts = ['sleeping', 'scratchSelf'];
    var b = screenAt(x, y).r;
    if (x - b.x < size) opts.push('scratchWallW');
    if (b.x + b.w - x < size) opts.push('scratchWallE');
    if (y - b.y < size) opts.push('scratchWallN');
    if (b.y + b.h - y < size) opts.push('scratchWallS');
    idleAnim = opts[Math.floor(Math.random() * opts.length)];
  }
  if (idleAnim === 'sleeping') {
    if (idleFrame < 8) setSprite('tired', 0);
    else setSprite('sleeping', Math.floor(idleFrame / 4));
    if (idleFrame > 192) { idleAnim = null; idleFrame = 0; return; }
  } else if (idleAnim !== null) {
    setSprite(idleAnim, idleFrame);
    if (idleFrame > 9) { idleAnim = null; idleFrame = 0; return; }
  } else { setSprite('idle', 0); return; }
  idleFrame++;
}

function target() {
  if (mode === 'chase') return ptr ? { x: ptr.x, y: ptr.y, near: size * 1.5 } : null;
  if (mode === 'goto') return { x: gx, y: gy, near: 0 };
  return null;
}

function arrive() {
  mode = 'arrive'; arriveFrames = 0; idleAnim = null; idleFrame = 0; walking = false;
  setSprite(wallFor(gside), 0);
}

// 10 times a second: what the cat does, and its picture.
function step() {
  frameCount++;
  if (!shown) return;
  if (mode === 'arrive') {
    setSprite(wallFor(gside), arriveFrames);
    arriveFrames++;
    if (arriveFrames === 8) out({ ev: 'arrived', id: gid });
    if (arriveFrames >= 8) mode = 'stay';
    return;
  }
  var t = target();
  if (!t) { walking = false; idle(); return; }
  var dx = x - t.x, dy = y - t.y, dist = Math.sqrt(dx * dx + dy * dy);
  if (mode === 'goto' && dist <= 1) { x = t.x; y = t.y; arrive(); return; }
  if (mode === 'chase' && dist < t.near) { walking = false; idle(); return; }
  idleAnim = null; idleFrame = 0;
  if (idleTime > 1) {
    walking = false;
    setSprite('alert', 0);
    idleTime = Math.min(idleTime, 7);
    idleTime--;
    return;
  }
  walking = true;
  walkDir = dirOf(dx, dy, dist);
  setSprite(walkDir, frameCount);
}

// Every tick: the cat walks as far as the time gone by takes it.
function walk(dt) {
  if (!shown || !walking || dt <= 0) return;
  var t = target();
  if (!t) { walking = false; return; }
  var dx = x - t.x, dy = y - t.y, dist = Math.sqrt(dx * dx + dy * dy);
  var st = speed * size / 32 * 10 * dt / 1000; // speed: points per picture, 10 pictures a second
  if (mode === 'goto' && dist <= Math.max(st, 1)) { x = t.x; y = t.y; arrive(); return; }
  if (mode === 'chase' && dist < t.near) { walking = false; return; }
  if (dist < 0.001) return;
  var d = dirOf(dx, dy, dist);
  if (d !== walkDir) { walkDir = d; setSprite(d, frameCount); }
  st = Math.min(st, dist);
  x -= dx / dist * st;
  y -= dy / dist * st;
  var at = screenAt(x, y);
  if (!at.inside) {
    x = Math.max(at.r.x + 1, Math.min(at.r.x + at.r.w - 2, x));
    y = Math.max(at.r.y + 1, Math.min(at.r.y + at.r.h - 2, y));
  }
}

function onTick() {
  var now = Date.now();
  var dt = Math.min(100, Math.max(0, now - lastT));
  lastT = now;
  var p = cursor();
  ptr = p;
  if ((p.x !== sentX || p.y !== sentY) && now - sentAt >= CUR_MS) {
    sentX = p.x; sentY = p.y; sentAt = now;
    out({ ev: 'cur', x: p.x, y: p.y });
  }
  while (inbox.length) {
    try { handle(inbox.shift()); } catch (e) { out({ ev: 'error', msg: String(e && e.message || e) }); }
  }
  stepAcc += dt;
  var n = 0;
  while (stepAcc >= STEP_MS && n < 3) { stepAcc -= STEP_MS; step(); n++; }
  if (stepAcc >= STEP_MS) stepAcc = 0;
  walk(dt);
  if (shown) place();
  if (now - slowAt >= 2000) {
    slowAt = now;
    scr = screens();
    var sig = JSON.stringify(scr);
    if (sig !== screensSig) { screensSig = sig; out({ ev: 'screens', screens: scr }); }
  }
}

function main() {
  var reader = $.TDNekoReader.alloc.init;
  var fh = $.NSFileHandle.fileHandleWithStandardInput;
  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(reader, 'got:', 'NSFileHandleReadCompletionNotification', fh);
  fh.readInBackgroundAndNotify;
  scr = screens();
  screensSig = JSON.stringify(scr);
  out({ ev: 'ready', screens: scr });
  lastT = Date.now();
  slowAt = lastT;
  var loop = $.NSRunLoop.currentRunLoop;
  var runMode = $.NSDefaultRunLoopMode || $('kCFRunLoopDefaultMode');
  var next = Date.now();
  while (!quit) {
    next += TICK_S * 1000;
    if (next < Date.now() - 100) next = Date.now(); // far behind: start again from now
    var until = $.NSDate.dateWithTimeIntervalSinceNow(Math.max(0.001, (next - Date.now()) / 1000));
    while (!quit && Number(until.timeIntervalSinceNow) > 0) {
      if (!loop.runModeBeforeDate(runMode, until)) $.NSThread.sleepForTimeInterval(0.005);
    }
    if (quit) break;
    try { onTick(); } catch (e) { out({ ev: 'error', msg: String(e && e.message || e) }); }
  }
  win.orderOut(null);
}

try { main(); } catch (e) { out({ ev: 'error', msg: String(e && e.message || e) }); }
'';
