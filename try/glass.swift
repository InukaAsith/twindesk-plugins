// Apple's own glass over known pictures: what it bends, blurs, tints and lights.
import AppKit
let W = 640.0, H = 360.0
class Bg: NSView {
  var kind = ""
  override var isFlipped: Bool { true }
  override func draw(_ r: NSRect) {
    let c = NSGraphicsContext.current!.cgContext
    func px(_ f: (Int, Int) -> (UInt8, UInt8, UInt8)) {
      let w = Int(W), h = Int(H); var d = [UInt8](repeating: 255, count: w * h * 4)
      for y in 0..<h { for x in 0..<w { let v = f(x, y), i = (y * w + x) * 4; d[i] = v.0; d[i + 1] = v.1; d[i + 2] = v.2 } }
      let img = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: CGDataProvider(data: Data(d) as CFData)!, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
      c.saveGState(); c.translateBy(x: 0, y: CGFloat(H)); c.scaleBy(x: 1, y: -1); c.interpolationQuality = .none; c.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H)); c.restoreGState()
    }
    switch kind {
    case "map": px { x, y in (UInt8(x * 255 / 640), UInt8(y * 255 / 360), 128) }
    case "lines": px { x, y in let on = x % 20 < 2 || y % 20 < 2; return on ? (255, 255, 255) : (20, 60, 200) }
    case "black": px { _, _ in (0, 0, 0) }
    case "white": px { _, _ in (255, 255, 255) }
    case "grey": px { _, _ in (128, 128, 128) }
    case "colour": px { x, _ in x < 213 ? (230, 40, 40) : x < 426 ? (40, 200, 60) : (40, 60, 230) }
    default: px { x, _ in x < 320 ? (0, 0, 0) : (255, 255, 255) }
    }
  }
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory)
let scr = NSScreen.main!.frame
let win = NSWindow(contentRect: NSRect(x: 100, y: scr.height - H - 60, width: W, height: H), styleMask: .borderless, backing: .buffered, defer: false)
win.level = .statusBar; win.hasShadow = false; let bg = Bg(frame: NSRect(x: 0, y: 0, width: W, height: H)); win.contentView = bg; win.orderFrontRegardless()
let over = NSPanel(contentRect: win.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
over.level = .popUpMenu; over.isOpaque = false; over.backgroundColor = .clear; over.hasShadow = false; over.orderFrontRegardless()
func shoot(_ n: String) { RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.9)); let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture"); p.arguments = ["-x", "-R100,60,\(Int(W)),\(Int(H))", "out/\(n).png"]; try! p.run(); p.waitUntilExit(); print("PIC \(n) \((try! Data(contentsOf: URL(fileURLWithPath: "out/\(n).png"))).base64EncodedString())") }
print("scale", NSScreen.main!.backingScaleFactor, ProcessInfo.processInfo.operatingSystemVersionString, "reduce transparency", NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency)
if #available(macOS 26.0, *) {
  func set(_ style: NSGlassEffectView.Style, _ dark: Bool) {
    over.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
    let v = NSView(frame: over.contentView!.bounds)
    for (r, rad) in [(NSRect(x: 40, y: 90, width: 400, height: 230), 30.0), (NSRect(x: 480, y: 250, width: 110, height: 36), 18.0), (NSRect(x: 480, y: 100, width: 120, height: 120), 40.0)] { let g = NSGlassEffectView(frame: r); g.cornerRadius = rad; g.style = style; g.contentView = NSView(); v.addSubview(g) }
    over.contentView = v
  }
  bg.kind = "map"; bg.needsDisplay = true; over.orderOut(nil); shoot("none-map"); over.orderFrontRegardless()
  for (sn, st) in [("regular", NSGlassEffectView.Style.regular), ("clear", .clear)] { for dark in [true, false] { set(st, dark); for k in ["map", "lines", "black", "white", "grey", "colour", "edge"] { if !dark && ["lines", "colour", "edge"].contains(k) && sn == "clear" { continue }; bg.kind = k; bg.needsDisplay = true; shoot("\(sn)-\(dark ? "dark" : "light")-\(k)") } } }
}
