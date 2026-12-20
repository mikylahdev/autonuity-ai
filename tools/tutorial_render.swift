// AUTONUITY Mentor: Show Me How, the local tutorial video renderer (founder directive "Mentor: Show Me How",
// Dec 18, 2026; docs/36). Draws a render manifest (worker/academy/tutorials.js buildManifest) frame by frame and writes
// an H.264 MP4 with Apple's AVFoundation, which ships with macOS: nothing is installed or downloaded, and nothing leaves
// this computer. Every picture is a conceptual diagram drawn here from simple shapes: no screenshot, logo or real
// phone or app screen. There is no narration track (no voice provider is approved); captions and the transcript come
// from the same manifest.
//
//   swiftc -O tools/tutorial_render.swift -o <bin>      (tools/tutorial_worker.mjs compiles it once, into tools/.cache/)
//   <bin> render <manifest.json> <out.mp4> <fonts-dir> [--stills <dir>]
//   <bin> probe <file.mp4>
//
// While rendering it prints "progress <0-100>" lines, then one "result {json}" line: frames written, text boxes that
// overflowed, and the first frame of each scene, which the server checks against the manifest.
import AVFoundation
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

let W = 1280, H = 720
let HF = CGFloat(H)

func color(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
  CGColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}
let MIDNIGHT = color(0x011021), LAKE = color(0x082F4C), AURORA = color(0x5FE7FD), ICE = color(0x87F4FF)
let SNOW = color(0xF6FBFF), SAND = color(0xF3D08B), CORAL = color(0xFFB4A8), MINT = color(0xA3F0D2), MUTED = color(0xA9C1D6)

// ------------------------------------------------------------------------------------------------ fonts
var fontDescriptors: [String: CTFontDescriptor] = [:]
func loadFonts(_ dir: String) {
  for name in ["dm-sans-variable.woff2", "archivo-variable.woff2"] {
    let url = URL(fileURLWithPath: dir).appendingPathComponent(name) as CFURL
    if let descs = CTFontManagerCreateFontDescriptorsFromURL(url) as? [CTFontDescriptor] {
      for d in descs { if let n = CTFontDescriptorCopyAttribute(d, kCTFontNameAttribute) as? String { fontDescriptors[n] = d } }
    }
  }
}
func font(_ weight: String, _ size: CGFloat) -> CTFont {
  let names = ["regular": "DMSans-9ptRegular_Regular", "semibold": "DMSans-9ptRegular_SemiBold", "bold": "DMSans-9ptRegular_Bold",
               "wordmark": "Archivo-SemiBold"]
  if let d = fontDescriptors[names[weight] ?? ""] { return CTFontCreateWithFontDescriptor(d, size, nil) }
  return CTFontCreateWithName((weight == "regular" ? "HelveticaNeue" : "HelveticaNeue-Medium") as CFString, size, nil)
}

// ------------------------------------------------------------------------------------------------ text
var overflow = Set<String>()
func attributed(_ text: String, _ f: CTFont, _ c: CGColor, align: CTTextAlignment = .left, lineHeight: CGFloat = 1.28) -> NSAttributedString {
  var a = align
  var lh = CTFontGetSize(f) * lineHeight
  let p: CTParagraphStyle = withUnsafeBytes(of: &a) { ap in
    withUnsafeBytes(of: &lh) { lp in
      let settings = [CTParagraphStyleSetting(spec: .alignment, valueSize: ap.count, value: ap.baseAddress!),
                      CTParagraphStyleSetting(spec: .minimumLineHeight, valueSize: lp.count, value: lp.baseAddress!),
                      CTParagraphStyleSetting(spec: .maximumLineHeight, valueSize: lp.count, value: lp.baseAddress!)]
      return CTParagraphStyleCreate(settings, settings.count)
    }
  }
  return NSAttributedString(string: text, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): f,
    NSAttributedString.Key(kCTForegroundColorAttributeName as String): c, NSAttributedString.Key(kCTParagraphStyleAttributeName as String): p])
}
/// Draws text in a box given by its top-left corner (y measured from the top). Records any text that doesn't fit.
func text(_ ctx: CGContext, _ s: String, x: CGFloat, top: CGFloat, w: CGFloat, h: CGFloat, _ f: CTFont, _ c: CGColor,
          align: CTTextAlignment = .left, key: String, alpha: CGFloat = 1) {
  if s.isEmpty { return }
  let str = attributed(s, f, c, align: align)
  let fs = CTFramesetterCreateWithAttributedString(str)
  let need = CTFramesetterSuggestFrameSizeWithConstraints(fs, CFRange(location: 0, length: 0), nil, CGSize(width: w, height: .greatestFiniteMagnitude), nil)
  if need.height > h + 1 { overflow.insert(key) }
  // A word wider than its box would be broken mid-word: that counts as overflow too.
  for word in s.split(whereSeparator: { $0 == " " || $0 == "\n" }) {
    let line = CTLineCreateWithAttributedString(attributed(String(word), f, c))
    if CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil)) > w { overflow.insert(key + ":word") }
  }
  let path = CGPath(rect: CGRect(x: x, y: HF - top - h, width: w, height: h), transform: nil)
  let frame = CTFramesetterCreateFrame(fs, CFRange(location: 0, length: 0), path, nil)
  if CTFrameGetVisibleStringRange(frame).length < str.length { overflow.insert(key) }
  ctx.saveGState()
  ctx.setAlpha(alpha)
  CTFrameDraw(frame, ctx)
  ctx.restoreGState()
}
func rect(_ x: CGFloat, _ top: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect { CGRect(x: x, y: HF - top - h, width: w, height: h) }
func rounded(_ ctx: CGContext, _ r: CGRect, _ radius: CGFloat, fill: CGColor? = nil, stroke: CGColor? = nil, width: CGFloat = 2) {
  let p = CGPath(roundedRect: r, cornerWidth: radius, cornerHeight: radius, transform: nil)
  if let f = fill { ctx.addPath(p); ctx.setFillColor(f); ctx.fillPath() }
  if let s = stroke { ctx.addPath(p); ctx.setStrokeColor(s); ctx.setLineWidth(width); ctx.strokePath() }
}
func clamp(_ x: Double) -> CGFloat { CGFloat(max(0, min(1, x))) }
func ease(_ x: Double) -> CGFloat { let t = clamp(x); return t * t * (3 - 2 * t) }

// ------------------------------------------------------------------------------------------------ background
func background() -> CGImage {
  let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
  let g = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [color(0x0A2A47), MIDNIGHT] as CFArray, locations: [0, 1])!
  ctx.drawLinearGradient(g, start: CGPoint(x: 0, y: 0), end: CGPoint(x: 0, y: HF), options: [])
  var seed: UInt32 = 20261218
  func rnd() -> CGFloat { seed = seed &* 1664525 &+ 1013904223; return CGFloat(seed >> 8) / CGFloat(1 << 24) }
  for _ in 0..<90 {
    let x = rnd() * CGFloat(W), y = HF * 0.45 + rnd() * HF * 0.55, r = 0.6 + rnd() * 1.2
    ctx.setFillColor(color(0xF6FBFF, 0.18 + rnd() * 0.3)); ctx.fillEllipse(in: CGRect(x: x, y: y, width: r, height: r))
  }
  return ctx.makeImage()!
}

// ------------------------------------------------------------------------------------------------ pictures
// Scenes are chosen by whole frame numbers from the manifest (first_frame), never by comparing times, so the frame a
// step starts on is exactly the one the server checks.
struct Scene { let d: [String: Any]; var start: Double { d["start"] as! Double }; var end: Double { d["end"] as! Double }
  var firstFrame: Int { d["first_frame"] as! Int } }
func sceneIndex(_ scenes: [Scene], _ frame: Int) -> Int { scenes.lastIndex(where: { frame >= $0.firstFrame }) ?? 0 }

func arrow(_ ctx: CGContext, from a: CGPoint, to b: CGPoint, progress p: CGFloat, _ c: CGColor) {
  if p <= 0 { return }
  let e = CGPoint(x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p)
  ctx.setStrokeColor(c); ctx.setLineWidth(4); ctx.setLineCap(.round)
  ctx.move(to: a); ctx.addLine(to: e); ctx.strokePath()
  if p > 0.95 {
    let ang = atan2(b.y - a.y, b.x - a.x)
    ctx.move(to: e); ctx.addLine(to: CGPoint(x: e.x - 16 * cos(ang - 0.5), y: e.y - 16 * sin(ang - 0.5)))
    ctx.move(to: e); ctx.addLine(to: CGPoint(x: e.x - 16 * cos(ang + 0.5), y: e.y - 16 * sin(ang + 0.5))); ctx.strokePath()
  }
}
/// The animated callout: a ring that pulses around the part of the picture the step is about.
func callout(_ ctx: CGContext, _ r: CGRect, _ local: Double, _ p: CGFloat) {
  if p <= 0 { return }
  let pulse = CGFloat(0.5 + 0.5 * sin(local * 4))
  let grow = 6 + 6 * pulse
  rounded(ctx, r.insetBy(dx: -grow, dy: -grow), 22, stroke: color(0x5FE7FD, 0.35 + 0.5 * p * (1 - pulse * 0.5)), width: 3)
}
/// The guided cursor: a dot that travels to where the learner's attention should go.
func cursor(_ ctx: CGContext, from a: CGPoint, to b: CGPoint, _ p: CGFloat) {
  if p <= 0 { return }
  let q = ease(Double(p))
  let c = CGPoint(x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q)
  ctx.setFillColor(color(0xF6FBFF, 0.95)); ctx.fillEllipse(in: CGRect(x: c.x - 9, y: c.y - 9, width: 18, height: 18))
  ctx.setStrokeColor(AURORA); ctx.setLineWidth(3); ctx.strokeEllipse(in: CGRect(x: c.x - 14, y: c.y - 14, width: 28, height: 28))
}
func phone(_ ctx: CGContext, x: CGFloat, top: CGFloat, header: String, body: String, accent: CGColor, key: String, alpha: CGFloat) {
  ctx.saveGState(); ctx.setAlpha(alpha)
  rounded(ctx, rect(x, top, 150, 250), 24, fill: color(0x011021, 0.9), stroke: color(0x87F4FF, 0.7), width: 3)
  rounded(ctx, rect(x + 55, top + 12, 40, 6), 3, fill: color(0x87F4FF, 0.5))
  ctx.restoreGState()
  text(ctx, header, x: x + 12, top: top + 40, w: 126, h: 30, font("semibold", 17), accent, align: .center, key: key + "h", alpha: alpha)
  text(ctx, body, x: x + 12, top: top + 82, w: 126, h: 110, font("regular", 19), SNOW, align: .center, key: key + "b", alpha: alpha)
  ctx.saveGState(); ctx.setAlpha(alpha)
  ctx.setFillColor(accent); ctx.fillEllipse(in: rect(x + 55, top + 196, 40, 40))
  ctx.restoreGState()
}
func node(_ ctx: CGContext, _ center: CGPoint, _ label: String, _ c: CGColor, key: String, alpha: CGFloat, r: CGFloat = 56) {
  ctx.saveGState(); ctx.setAlpha(alpha)
  ctx.setFillColor(color(0x011021, 0.9)); ctx.fillEllipse(in: CGRect(x: center.x - r, y: center.y - r, width: 2 * r, height: 2 * r))
  ctx.setStrokeColor(c); ctx.setLineWidth(3); ctx.strokeEllipse(in: CGRect(x: center.x - r, y: center.y - r, width: 2 * r, height: 2 * r))
  ctx.restoreGState()
  text(ctx, label, x: center.x - r + 6, top: HF - center.y - 24, w: 2 * r - 12, h: 52, font("semibold", 17), SNOW, align: .center, key: key, alpha: alpha)
}

func picture(_ ctx: CGContext, _ v: [String: Any], local: Double, length: Double, key: String) {
  let kind = v["kind"] as? String ?? ""
  let words = v["words"] as? [String] ?? []
  let w = { (i: Int) -> String in i < words.count ? words[i] : "" }
  let px: CGFloat = 712, ptop: CGFloat = 132, pw: CGFloat = 504, ph: CGFloat = 400
  let span = max(4.0, length * 0.55)
  let p = { (from: Double, to: Double) -> CGFloat in ease((local - from * span) / max(0.01, (to - from) * span)) }
  // A gentle zoom into the picture as the step begins.
  let z = 0.94 + 0.06 * ease(local / 1.2)
  ctx.saveGState()
  ctx.translateBy(x: px + pw / 2, y: HF - ptop - ph / 2); ctx.scaleBy(x: z, y: z); ctx.translateBy(x: -(px + pw / 2), y: -(HF - ptop - ph / 2))
  rounded(ctx, rect(px, ptop, pw, ph), 26, fill: color(0x082F4C, 0.72), stroke: color(0x87F4FF, 0.22), width: 1.5)
  switch kind {
  case "pause":
    let a = p(0, 0.3), c = CGPoint(x: px + pw / 2, y: HF - ptop - 150)
    ctx.saveGState(); ctx.setAlpha(a)
    ctx.setStrokeColor(AURORA); ctx.setLineWidth(5); ctx.strokeEllipse(in: CGRect(x: c.x - 70, y: c.y - 70, width: 140, height: 140))
    ctx.setFillColor(SNOW); ctx.fill(CGRect(x: c.x - 28, y: c.y - 36, width: 18, height: 72)); ctx.fill(CGRect(x: c.x + 10, y: c.y - 36, width: 18, height: 72))
    ctx.restoreGState()
    callout(ctx, CGRect(x: c.x - 76, y: c.y - 76, width: 152, height: 152), local, p(0.3, 0.5))
    text(ctx, w(0), x: px + 24, top: ptop + 246, w: pw - 48, h: 50, font("semibold", 34), SNOW, align: .center, key: key + "0", alpha: p(0.2, 0.5))
    text(ctx, w(1), x: px + 24, top: ptop + 300, w: pw - 48, h: 40, font("regular", 22), ICE, align: .center, key: key + "1", alpha: p(0.4, 0.7))
  case "callback":
    let a1 = p(0, 0.2), cross = p(0.25, 0.4), ar = p(0.4, 0.7), a2 = p(0.4, 0.6), ok = p(0.75, 0.9)
    phone(ctx, x: px + 34, top: ptop + 60, header: w(0), body: w(1), accent: CORAL, key: key + "a", alpha: a1)
    if cross > 0 {
      ctx.setStrokeColor(color(0xFFB4A8, cross)); ctx.setLineWidth(8); ctx.setLineCap(.round)
      // The call is ended: a cross over its answer button, leaving the words readable.
      let c = CGPoint(x: px + 109, y: HF - ptop - 276)
      ctx.setStrokeColor(color(0x011021, cross)); ctx.setLineWidth(6)
      ctx.move(to: CGPoint(x: c.x - 13, y: c.y - 13)); ctx.addLine(to: CGPoint(x: c.x + 13, y: c.y + 13))
      ctx.move(to: CGPoint(x: c.x + 13, y: c.y - 13)); ctx.addLine(to: CGPoint(x: c.x - 13, y: c.y + 13)); ctx.strokePath()
      text(ctx, "Ended", x: px + 34, top: ptop + 318, w: 150, h: 28, font("semibold", 18), CORAL, align: .center, key: key + "x", alpha: cross)
    }
    arrow(ctx, from: CGPoint(x: px + 200, y: HF - ptop - 185), to: CGPoint(x: px + 300, y: HF - ptop - 185), progress: ar, AURORA)
    phone(ctx, x: px + 318, top: ptop + 60, header: "You call", body: w(2), accent: MINT, key: key + "b", alpha: a2)
    callout(ctx, rect(px + 318, ptop + 60, 150, 250), local, ok)
    cursor(ctx, from: CGPoint(x: px + 240, y: HF - ptop - 330), to: CGPoint(x: px + 393, y: HF - ptop - 276), p(0.55, 0.8))
    text(ctx, "Conceptual diagram", x: px + 20, top: ptop + ph - 38, w: pw - 40, h: 26, font("regular", 15), MUTED, align: .center, key: key + "c")
  case "network":
    let you = CGPoint(x: px + pw / 2, y: HF - ptop - 110)
    let a = CGPoint(x: px + 120, y: HF - ptop - 290), b = CGPoint(x: px + pw - 120, y: HF - ptop - 290)
    arrow(ctx, from: CGPoint(x: you.x - 40, y: you.y - 50), to: CGPoint(x: a.x + 40, y: a.y + 50), progress: p(0.2, 0.45), AURORA)
    arrow(ctx, from: CGPoint(x: you.x + 40, y: you.y - 50), to: CGPoint(x: b.x - 40, y: b.y + 50), progress: p(0.45, 0.7), AURORA)
    node(ctx, you, w(0), ICE, key: key + "0", alpha: p(0, 0.2))
    node(ctx, a, w(1), MINT, key: key + "1", alpha: p(0.25, 0.45))
    node(ctx, b, w(2), MINT, key: key + "2", alpha: p(0.5, 0.7))
    callout(ctx, CGRect(x: a.x - 62, y: a.y - 62, width: 124, height: 124), local, p(0.75, 0.9))
  case "flags":
    for i in 0..<min(4, words.count) {
      let col = CGFloat(i % 2), row = CGFloat(i / 2)
      let r = rect(px + 30 + col * 230, ptop + 40 + row * 150, 214, 124)
      let a = p(0.1 + Double(i) * 0.15, 0.25 + Double(i) * 0.15)
      ctx.saveGState(); ctx.setAlpha(a)
      rounded(ctx, r, 18, fill: color(0x011021, 0.85), stroke: CORAL, width: 3)
      ctx.setFillColor(CORAL)
      let fx = r.maxX - 44, fy = r.maxY - 22
      ctx.fill(CGRect(x: fx, y: fy - 40, width: 4, height: 44))
      ctx.move(to: CGPoint(x: fx + 4, y: fy + 4)); ctx.addLine(to: CGPoint(x: fx + 34, y: fy - 7)); ctx.addLine(to: CGPoint(x: fx + 4, y: fy - 18)); ctx.fillPath()
      ctx.restoreGState()
      text(ctx, words[i], x: r.minX + 16, top: HF - r.maxY + 50, w: 182, h: 60, font("semibold", 20), SNOW, key: key + "\(i)", alpha: a)
    }
    text(ctx, "Warning signs", x: px + 20, top: ptop + ph - 50, w: pw - 40, h: 30, font("semibold", 18), SAND, align: .center, key: key + "t", alpha: p(0.75, 0.9))
  case "report":
    for i in 0..<min(3, words.count) {
      let top = ptop + 30 + CGFloat(i) * 120
      let a = p(Double(i) * 0.25, Double(i) * 0.25 + 0.2)
      ctx.saveGState(); ctx.setAlpha(a)
      rounded(ctx, rect(px + 90, top, pw - 180, 84), 18, fill: color(0x011021, 0.85), stroke: i == 1 ? AURORA : ICE, width: 3)
      ctx.restoreGState()
      text(ctx, words[i], x: px + 104, top: top + 24, w: pw - 208, h: 40, font("semibold", 24), SNOW, align: .center, key: key + "\(i)", alpha: a)
      if i < 2 { arrow(ctx, from: CGPoint(x: px + pw / 2, y: HF - top - 88), to: CGPoint(x: px + pw / 2, y: HF - top - 116), progress: p(Double(i) * 0.25 + 0.15, Double(i) * 0.25 + 0.25), AURORA) }
    }
    callout(ctx, rect(px + 90, ptop + 150, pw - 180, 84), local, p(0.7, 0.85))
  case "codeword":
    let l = CGPoint(x: px + 76, y: HF - ptop - 170), r = CGPoint(x: px + pw - 76, y: HF - ptop - 170)
    node(ctx, l, w(0), ICE, key: key + "0", alpha: p(0, 0.2))
    node(ctx, r, w(2), MINT, key: key + "2", alpha: p(0.1, 0.3))
    let k = p(0.3, 0.55)
    ctx.saveGState(); ctx.setAlpha(k)
    ctx.setLineDash(phase: 0, lengths: [10, 8]); ctx.setStrokeColor(AURORA); ctx.setLineWidth(3)
    ctx.move(to: CGPoint(x: l.x + 58, y: l.y)); ctx.addLine(to: CGPoint(x: r.x - 58, y: r.y)); ctx.strokePath()
    ctx.setLineDash(phase: 0, lengths: [])
    rounded(ctx, CGRect(x: px + pw / 2 - 70, y: l.y - 32, width: 140, height: 64), 16, fill: color(0x011021, 0.95), stroke: SAND, width: 3)
    ctx.restoreGState()
    text(ctx, w(1), x: px + pw / 2 - 66, top: HF - l.y - 16, w: 132, h: 34, font("semibold", 20), SAND, align: .center, key: key + "1", alpha: k)
    callout(ctx, CGRect(x: px + pw / 2 - 70, y: l.y - 32, width: 140, height: 64), local, p(0.6, 0.8))
    text(ctx, "Chosen in person. Never posted online.", x: px + 20, top: ptop + 300, w: pw - 40, h: 36, font("regular", 19), ICE, align: .center, key: key + "n", alpha: p(0.6, 0.8))
  default:
    overflow.insert(key + ":unknown-picture")
  }
  ctx.restoreGState()
}

// ------------------------------------------------------------------------------------------------ one frame
func draw(_ ctx: CGContext, _ m: [String: Any], _ scenes: [Scene], _ bg: CGImage, frame: Int) {
  let fps = Double(m["fps"] as! Int)
  let t = Double(frame) / fps
  ctx.draw(bg, in: CGRect(x: 0, y: 0, width: W, height: H))
  let si = sceneIndex(scenes, frame)
  let s = scenes[si].d
  let nextFirst = si + 1 < scenes.count ? scenes[si + 1].firstFrame : (m["frames"] as! Int)
  let local = Double(frame - scenes[si].firstFrame) / fps, length = Double(nextFirst - scenes[si].firstFrame) / fps
  _ = t
  let fadeIn = ease(local / 0.45), fadeOut = ease((length - local) / 0.35)
  let a = min(fadeIn, fadeOut)
  let key = "s\(si)"
  // The frame of every scene: the brand, and the label that this is a conceptual walkthrough.
  text(ctx, "AUTONUITY\u{2122}", x: 64, top: 26, w: 220, h: 34, font("wordmark", 22), SNOW, key: "brand")
  text(ctx, "/  CONCEPTUAL WALKTHROUGH", x: 222, top: 30, w: 420, h: 30, font("semibold", 16), AURORA, key: "label")
  text(ctx, "Not a real phone or app screen", x: 816, top: 30, w: 400, h: 30, font("regular", 16), MUTED, align: .right, key: "notreal")
  let kind = s["kind"] as! String
  let stepCount = scenes.filter { ($0.d["kind"] as! String) == "step" }.count
  // Step progress: one segment per step, the current one filling as it plays.
  for i in 0..<stepCount {
    let x = 64 + CGFloat(i) * (1152 / CGFloat(stepCount)), w = 1152 / CGFloat(stepCount) - 8
    rounded(ctx, rect(x, 70, w, 6), 3, fill: color(0x87F4FF, 0.18))
    let idx = (s["index"] as? Int) ?? 0
    let fill: CGFloat = kind == "closing" || i < idx - 1 ? 1 : (i == idx - 1 && kind == "step" ? clamp(local / length) : 0)
    if fill > 0 { rounded(ctx, rect(x, 70, w * fill, 6), 3, fill: AURORA) }
  }
  switch kind {
  case "intro":
    text(ctx, "Your personalized tutorial", x: 64, top: 150, w: 1152, h: 36, font("semibold", 22), AURORA, align: .center, key: key + "e", alpha: a)
    text(ctx, s["title"] as! String, x: 64, top: 196, w: 1152, h: 140, font("semibold", 52), SNOW, align: .center, key: key + "t", alpha: a)
    text(ctx, "Made for your answers", x: 64, top: 356, w: 1152, h: 30, font("regular", 20), MUTED, align: .center, key: key + "m", alpha: a)
    let lines = s["lines"] as! [String]
    for (i, l) in lines.enumerated() {
      let top = 400 + CGFloat(i) * 52
      ctx.saveGState(); ctx.setAlpha(a * ease((local - 0.6 - Double(i) * 0.5) / 0.5))
      rounded(ctx, rect(290, top, 700, 42), 21, fill: color(0x082F4C, 0.9), stroke: color(0x87F4FF, 0.45), width: 1.5)
      ctx.restoreGState()
      text(ctx, l, x: 310, top: top + 8, w: 660, h: 30, font("regular", 20), SNOW, align: .center, key: key + "l\(i)", alpha: a * ease((local - 0.6 - Double(i) * 0.5) / 0.5))
    }
  case "step":
    text(ctx, "Step \(s["index"] as! Int) of \(s["of"] as! Int)", x: 64, top: 104, w: 600, h: 32, font("semibold", 21), AURORA, key: key + "n", alpha: a)
    text(ctx, s["title"] as! String, x: 64, top: 138, w: 616, h: 116, font("semibold", 40), SNOW, key: key + "t", alpha: a)
    text(ctx, s["action"] as! String, x: 64, top: 262, w: 616, h: 214, font("regular", 25), SNOW, key: key + "a", alpha: a * ease((local - 0.4) / 0.6))
    let caution = s["caution"] as? String ?? ""
    if !caution.isEmpty {
      let ca = a * ease((local - 1.2) / 0.6)
      ctx.saveGState(); ctx.setAlpha(ca)
      rounded(ctx, rect(64, 484, 616, 82), 14, fill: color(0xF3D08B, 0.08), stroke: color(0xF3D08B, 0.7), width: 2)
      ctx.restoreGState()
      text(ctx, caution, x: 84, top: 494, w: 584, h: 64, font("regular", 19), SAND, key: key + "c", alpha: ca)
    }
    text(ctx, s["source"] as? String ?? "", x: 64, top: 578, w: 1152, h: 26, font("regular", 16), MUTED, key: key + "s", alpha: a)
    ctx.saveGState(); ctx.setAlpha(a)
    picture(ctx, s["visual"] as! [String: Any], local: local, length: length, key: key + "p")
    ctx.restoreGState()
  default:
    text(ctx, s["title"] as! String, x: 64, top: 180, w: 1152, h: 70, font("semibold", 48), SNOW, align: .center, key: key + "t", alpha: a)
    text(ctx, s["text"] as! String, x: 190, top: 270, w: 900, h: 110, font("regular", 27), SNOW, align: .center, key: key + "x", alpha: a)
    ctx.saveGState(); ctx.setAlpha(a)
    rounded(ctx, rect(240, 410, 800, 64), 18, fill: color(0x082F4C, 0.9), stroke: color(0xF3D08B, 0.7), width: 2)
    ctx.restoreGState()
    text(ctx, s["help"] as! String, x: 260, top: 428, w: 760, h: 34, font("semibold", 21), SAND, align: .center, key: key + "h", alpha: a)
  }
}

// ------------------------------------------------------------------------------------------------ commands
func fail(_ msg: String) -> Never { FileHandle.standardError.write((msg + "\n").data(using: .utf8)!); exit(2) }

func makeContext(_ buffer: CVPixelBuffer) -> CGContext {
  CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: W, height: H, bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
}

func render(manifestPath: String, out: String, fontsDir: String, stills: String?) {
  guard let data = FileManager.default.contents(atPath: manifestPath),
        let m = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { fail("manifest unreadable") }
  guard (m["width"] as? Int) == W, (m["height"] as? Int) == H, let fps = m["fps"] as? Int, let frames = m["frames"] as? Int,
        let raw = m["scenes"] as? [[String: Any]], !raw.isEmpty else { fail("manifest not in the expected form") }
  loadFonts(fontsDir)
  let scenes = raw.map { Scene(d: $0) }
  let bg = background()
  try? FileManager.default.removeItem(atPath: out)
  let writer = try! AVAssetWriter(outputURL: URL(fileURLWithPath: out), fileType: .mp4)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W,
    AVVideoHeightKey: H, AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 900_000, AVVideoMaxKeyFrameIntervalKey: fps * 2,
    AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel]])
  input.expectsMediaDataInRealTime = false
  let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
  writer.add(input)
  guard writer.startWriting() else { fail("writer: \(writer.error?.localizedDescription ?? "unknown")") }
  writer.startSession(atSourceTime: .zero)
  var sceneFrames: [Int] = []
  var lastScene = -1
  var lastPct = -1
  for f in 0..<frames {
    while !input.isReadyForMoreMediaData { usleep(2000) }
    var pb: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
    guard let buffer = pb else { fail("no pixel buffer") }
    CVPixelBufferLockBaseAddress(buffer, [])
    draw(makeContext(buffer), m, scenes, bg, frame: f)
    CVPixelBufferUnlockBaseAddress(buffer, [])
    let si = sceneIndex(scenes, f)
    if si != lastScene { sceneFrames.append(f); lastScene = si }
    if !adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: CMTimeScale(fps))) {
      fail("append failed at frame \(f): \(writer.error?.localizedDescription ?? "unknown")")
    }
    let pct = f * 100 / frames
    if pct != lastPct { print("progress \(pct)"); fflush(stdout); lastPct = pct }
  }
  input.markAsFinished()
  let done = DispatchSemaphore(value: 0)
  writer.endSession(atSourceTime: CMTime(value: CMTimeValue(frames), timescale: CMTimeScale(fps)))
  writer.finishWriting { done.signal() }
  done.wait()
  if writer.status != .completed { fail("writer: \(writer.error?.localizedDescription ?? "not completed")") }
  if let dir = stills {
    try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
    for (i, s) in scenes.enumerated() {
      let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                          bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
      draw(ctx, m, scenes, bg, frame: Int((s.start + (s.end - s.start) * 0.85) * Double(fps)))
      let url = URL(fileURLWithPath: dir).appendingPathComponent(String(format: "scene-%02d.png", i)) as CFURL
      let dest = CGImageDestinationCreateWithURL(url, UTType.png.identifier as CFString, 1, nil)!
      CGImageDestinationAddImage(dest, ctx.makeImage()!, nil); CGImageDestinationFinalize(dest)
    }
  }
  let result: [String: Any] = ["frames": frames, "overflow": overflow.count, "overflow_keys": Array(overflow).sorted(), "scene_frames": sceneFrames]
  print("result " + String(data: try! JSONSerialization.data(withJSONObject: result), encoding: .utf8)!)
}

func probe(_ path: String) {
  let asset = AVURLAsset(url: URL(fileURLWithPath: path))
  let done = DispatchSemaphore(value: 0)
  var out: [String: Any] = [:]
  Task {
    do {
      let duration = try await asset.load(.duration)
      let tracks = try await asset.loadTracks(withMediaType: .video)
      out["duration"] = CMTimeGetSeconds(duration)
      out["video_tracks"] = tracks.count
      out["audio_tracks"] = try await asset.loadTracks(withMediaType: .audio).count
      if let t = tracks.first {
        let size = try await t.load(.naturalSize)
        out["width"] = Int(size.width); out["height"] = Int(size.height)
        if let f = try await t.load(.formatDescriptions).first {
          let c = CMFormatDescriptionGetMediaSubType(f)
          out["codec"] = String(bytes: [UInt8((c >> 24) & 255), UInt8((c >> 16) & 255), UInt8((c >> 8) & 255), UInt8(c & 255)], encoding: .ascii)
        }
        out["fps"] = Double(try await t.load(.nominalFrameRate))
      }
    } catch { out["error"] = String(describing: error) }
    done.signal()
  }
  done.wait()
  print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
}

let args = CommandLine.arguments
if args.count >= 5 && args[1] == "render" {
  let i = args.firstIndex(of: "--stills")
  render(manifestPath: args[2], out: args[3], fontsDir: args[4], stills: i.map { args[$0 + 1] })
} else if args.count == 3 && args[1] == "probe" {
  probe(args[2])
} else {
  fail("usage: tutorial_render render <manifest.json> <out.mp4> <fonts-dir> [--stills <dir>] | probe <file.mp4>")
}
