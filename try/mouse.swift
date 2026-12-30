import CoreGraphics
import Foundation
let a = CommandLine.arguments, n = a.dropFirst(2).map { Double($0)! }
func post(_ t: CGEventType, _ x: Double, _ y: Double) { CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)!.post(tap: .cghidEventTap); usleep(12000) }
switch a[1] {
case "glide": for i in 0...25 { let f = Double(i) / 25; post(.mouseMoved, n[0] + (n[2] - n[0]) * f, n[1] + (n[3] - n[1]) * f) }
case "click": post(.mouseMoved, n[0], n[1]); usleep(200000); post(.leftMouseDown, n[0], n[1]); post(.leftMouseUp, n[0], n[1])
default: post(.mouseMoved, n[0], n[1])
}
