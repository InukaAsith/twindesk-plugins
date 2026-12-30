// The same glass from a script: no program to build, no permission.
ObjC.import('AppKit');
const app = $.NSApplication.sharedApplication; app.setActivationPolicy(1);
const cls = $.NSClassFromString('NSGlassEffectView'); console.log('class', !cls.isNil && !cls.isNil());
const p = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(200, 300, 400, 230), 128, 2, false);
p.setLevel(101); p.setOpaque(false); p.setBackgroundColor($.NSColor.clearColor); p.setHasShadow(false); p.setIgnoresMouseEvents(true);
const g = $.NSGlassEffectView.alloc.initWithFrame($.NSMakeRect(0, 0, 400, 230)); g.setCornerRadius(30); g.setStyle(1); p.setContentView(g); p.orderFrontRegardless;
$.NSRunLoop.mainRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.8));
let t = Date.now(), n = 0; for (let i = 0; i < 120; i++) { p.setFrameDisplay($.NSMakeRect(200 - i, 300 - i, 400 + i * 2, 230 + i), true); $.NSRunLoop.mainRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.001)); n++; }
console.log('frames', n, 'ms each', (Date.now() - t) / n, 'frame', p.frame.size.width);
$.NSRunLoop.mainRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(4));
