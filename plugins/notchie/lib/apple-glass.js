// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Liquid glass on a Mac is Apple's own (NSGlassEffectView, macOS 26 and later): the system bends, blurs and lights what is behind it,
// live, and nobody has to look at the screen for it. A small script of the system's own (osascript) holds one window with it, right
// behind Notchie's, and is told where it goes, a line at a time. It ends as soon as nobody talks to it.
'use strict';

const os = require('os');

// What runs there. Only the newest line counts, so it never falls behind; a glass that isn't wanted is hidden.
const SCRIPT = String.raw`ObjC.import('AppKit');
const app = $.NSApplication.sharedApplication; app.setActivationPolicy(1);
const out = (t) => $.NSFileHandle.fileHandleWithStandardOutput.writeData($(t + '\n').dataUsingEncoding(4));
if ($.NSClassFromString('NSGlassEffectView').js === undefined) { out('none'); $.exit(0); }
const p = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 60, 30), 128, 2, false);
p.setLevel(999); p.setOpaque(false); p.setBackgroundColor($.NSColor.clearColor); p.setHasShadow(false); p.setIgnoresMouseEvents(true); p.setCollectionBehavior(1 | 16 | 256); p.setHidesOnDeactivate(false); p.setReleasedWhenClosed(false); p.setAnimationBehavior(2);
const v = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, 60, 30)); v.setWantsLayer(true); v.layer.setMasksToBounds(true); p.setContentView(v);
const g = $.NSGlassEffectView.alloc.initWithFrame($.NSMakeRect(0, 0, 60, 30)); g.setStyle(1); v.addSubview(g);
let dark = null, shown = false, rest = '';
function put(m) {
  if (!m.w) { if (shown) { shown = false; p.orderOut(null); } return; }
  const H = $.NSScreen.screens.objectAtIndex(0).frame.size.height, f = m.f;
  if (m.dark !== dark) { dark = m.dark; p.setAppearance($.NSAppearance.appearanceNamed(dark ? 'NSAppearanceNameDarkAqua' : 'NSAppearanceNameAqua')); }
  p.setFrameDisplay($.NSMakeRect(m.x, H - m.y - m.h, m.w, m.h), false);
  g.setCornerRadius(m.r); g.setFrame($.NSMakeRect(-60 * f[0], -60 * f[3], m.w + 60 * (f[0] + f[2]), m.h + 60 * (f[1] + f[3])));
  p.display;
  if (!shown) { shown = true; p.orderFrontRegardless; }
}
const inp = $.NSFileHandle.fileHandleWithStandardInput;
ObjC.registerSubclass({ name: 'NotchieGlass', methods: { 'heard:': { types: ['void', ['id']], implementation: function () {
  const d = inp.availableData;
  if (!d.length) $.exit(0);
  const all = (rest + ($.NSString.alloc.initWithDataEncoding(d, 4).js || '')).split('\n'); rest = all.pop();
  if (all.length) try { put(JSON.parse(all[all.length - 1])); } catch (e) { out('error ' + e); }
  inp.waitForDataInBackgroundAndNotify;
} } } });
const me = $.NotchieGlass.alloc.init;
$.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(me, 'heard:', 'NSFileHandleDataAvailableNotification', inp);
inp.waitForDataInBackgroundAndNotify;
out('ready');
app.run;`;

class AppleGlass {
  // changed(): it is there now, or no longer
  constructor({ platform = process.platform, release = os.release(), spawn, log = () => {}, changed = () => {} } = {}) {
    Object.assign(this, { spawn, log, changed, child: null, ready: false, last: '', fails: 0 });
    this.can = platform === 'darwin' && parseInt(release, 10) >= 25; // Darwin 25 is macOS 26
  }
  start() {
    if (this.child || !this.can) return;
    let c;
    try { c = (this.spawn || require('child_process').spawn)('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { this.can = false; this.log(`Apple's glass: ${e.message}`); return; }
    this.child = c; this.last = '';
    let err = '';
    const gone = (why) => {
      if (this.child !== c) return;
      this.child = null; const was = this.ready; this.ready = false;
      if (++this.fails > 2) this.can = false; // then as before macOS 26
      this.log(`Apple's glass ended: ${why || err.trim() || 'no reason given'}`);
      this.changed(was);
    };
    c.stdout.on('data', (d) => {
      if (this.child !== c) return;
      const t = String(d);
      if (/^none/m.test(t)) { this.can = false; return; }
      if (/^error/m.test(t)) this.log(`Apple's glass: ${t.trim()}`);
      if (/^ready/m.test(t) && !this.ready) { this.ready = true; this.changed(true); }
    });
    c.stderr.on('data', (d) => { err = (err + d).slice(-300); });
    c.stdin.on('error', () => {}); c.on('error', (e) => gone(e.message)); c.on('exit', () => gone(''));
  }
  // {x, y, w, h, r: its corners, f: [left, top, right, bottom] flat there, dark}, in points from the first display's upper left; null: none
  put(m) {
    if (!this.ready) return;
    const t = JSON.stringify(m || {});
    if (t === this.last) return;
    this.last = t;
    try { this.child.stdin.write(`${t}\n`); } catch (_) { /* it says so itself */ }
  }
  stop() { const c = this.child; this.child = null; this.ready = false; this.last = ''; if (c) { try { c.stdin.end(); } catch (_) { /* gone */ } c.kill(); } }
}

module.exports = { AppleGlass, SCRIPT };
