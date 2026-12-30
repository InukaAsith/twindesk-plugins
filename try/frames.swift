// Each frame of a film: where the white pill is. off: its middle from the middle of the picture
import AVFoundation
import CoreVideo
let sem = DispatchSemaphore(value: 0)
Task {
  defer { sem.signal() }
  for f in CommandLine.arguments.dropFirst() {
    do {
      let a = AVURLAsset(url: URL(fileURLWithPath: f)), t = try await a.loadTracks(withMediaType: .video)[0], r = try AVAssetReader(asset: a)
      let o = AVAssetReaderTrackOutput(track: t, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]); r.add(o); r.startReading()
      var out: [String] = [], n = 0, last = "", offs = 0, blank = 0, was = 0, back = 0
      while let s = o.copyNextSampleBuffer() {
        guard let p = CMSampleBufferGetImageBuffer(s) else { continue }
        CVPixelBufferLockBaseAddress(p, .readOnly); defer { CVPixelBufferUnlockBaseAddress(p, .readOnly) }
        let w = CVPixelBufferGetWidth(p), h = CVPixelBufferGetHeight(p), row = CVPixelBufferGetBytesPerRow(p), b = CVPixelBufferGetBaseAddress(p)!.assumingMemoryBound(to: UInt8.self)
        var x0 = w, x1 = -1, y0 = h, y1 = -1
        for y in stride(from: 0, to: h, by: 1) { for x in stride(from: 0, to: w, by: 1) { let q = y * row + x * 4; if b[q] > 225 && b[q + 1] > 225 && b[q + 2] > 225 { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) } } }
        let k = Double(w) / 640, ms = Int(CMSampleBufferGetPresentationTimeStamp(s).seconds * 1000); n += 1
        if x1 < 0 { blank += 1; if last != "none" { out.append("\(ms):none"); last = "none" }; continue }
        let off = Int((Double(x0 + x1) / 2 - Double(w) / 2) / k), wd = Int(Double(x1 - x0) / k), hh = Int(Double(y1) / k); if abs(off) > 3 { offs += 1 }
        if wd < was - 25 { back += 1 }; was = wd
        let v = "\(off)/\(wd)/\(hh)"; if v != last { out.append("\(ms):\(v)"); last = v }
      }
      print("FILM \(f) frames \(n) offcentre \(offs) blank \(blank) shrinks \(back)\n  " + out.prefix(90).joined(separator: " "))
    } catch { print("FILM \(f) \(error)") }
  }
}
sem.wait()
