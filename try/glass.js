// osascript -l JavaScript glass.js : panes of the system's own glass. A line on stdin: {"id","x","y","w","h","r","style","tint","dark"} or {"id","off":1}
ObjC.import('Cocoa');
function run() {
  const app = $.NSApplication.sharedApplication; app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const has = $.NSClassFromString('NSGlassEffectView'); const panes = {};
  const log = (t) => $.NSFileHandle.fileHandleWithStandardOutput.writeData($(t + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  log('glass ' + !!(has && !has.isNil && true) + ' screen ' + $.NSScreen.mainScreen.frame.size.width + 'x' + $.NSScreen.mainScreen.frame.size.height);
  const make = (m) => {
    const w = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 10, 10), 128, 2, false);
    w.opaque = false; w.backgroundColor = $.NSColor.clearColor; w.hasShadow = false; w.ignoresMouseEvents = true; w.level = 999; w.collectionBehavior = 1 | 16 | 256; w.releasedWhenClosed = false;
    const g = $.NSGlassEffectView.alloc.initWithFrame($.NSMakeRect(0, 0, 10, 10)); g.autoresizingMask = 18; w.contentView.addSubview(g); return { w, g };
  };
  const put = (m) => {
    let p = panes[m.id]; if (m.off) { if (p) p.w.orderOut($()); return; }
    if (!p) p = panes[m.id] = make(m);
    const H = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
    if (m.r !== undefined) p.g.cornerRadius = m.r; if (m.style !== undefined) p.g.style = m.style;
    if (m.dark !== undefined) p.w.appearance = $.NSAppearance.appearanceNamed(m.dark ? 'NSAppearanceNameDarkAqua' : 'NSAppearanceNameAqua');
    if (m.tint) p.g.tintColor = $.NSColor.colorWithSRGBRedGreenBlueAlpha(...m.tint);
    p.w.setFrameDisplay($.NSMakeRect(m.x, H - m.y - m.h, m.w, m.h), true); p.w.orderFrontRegardless;
  };
  const input = $.NSFileHandle.fileHandleWithStandardInput; let rest = '';
  ObjC.registerSubclass({ name: 'NotchieIn', methods: { 'got:': { types: ['void', ['id']], implementation: (n) => {
    const d = n.userInfo.objectForKey('NSFileHandleNotificationDataItem'); if (!d.length) { app.terminate($()); return; }
    rest += $.NSString.alloc.initWithDataEncoding(d, $.NSUTF8StringEncoding).js; const l = rest.split('\n'); rest = l.pop();
    for (const x of l) if (x.trim()) { try { put(JSON.parse(x)); } catch (e) { log('error ' + e.message); } }
    input.readInBackgroundAndNotify;
  } } } });
  const o = $.NotchieIn.alloc.init; $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(o, 'got:', 'NSFileHandleReadCompletionNotification', input);
  input.readInBackgroundAndNotify; app.run;
}
