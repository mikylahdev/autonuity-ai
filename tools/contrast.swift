// Measure text contrast against the animated background at its brightest (WebKit, built into macOS).
//
//   python3 serve.py                 start the local site first (http://127.0.0.1:4173)
//   swift tools/contrast.swift       report for desktop (1440 × 900) and phone (390 × 844)
//
// The ambient layer moves, so text over it has no single background colour. This tool hides the
// page, steps the ambient animations through 141 seconds (every 1.5 s), and keeps, for every point
// of the window, the brightest colour it ever shows. It then reports the contrast of the site's text
// colours against that brightest background, with and without a glass panel in between, for the
// standard design and for visitors who ask for more contrast (for example macOS "Increase contrast").
// Text shadows, which darken the area behind text, are ignored, so real contrast is a little higher.
// The thirty rising particles are left out: each is a point of light under 3 px wide that passes in a
// moment, not a background text sits on. PARTICLES=1 includes them.
//
// WCAG 2.2 AA asks for 4.5:1 for text (this tool applies it to every size) and 3:1 for icons and
// the edges of controls.

import AppKit
import WebKit

let base = ProcessInfo.processInfo.environment["SITE"] ?? "http://127.0.0.1:4173"
/// For diagnosis only: CSS selectors of ambient parts to leave out, for example HIDE=".amb-particles"
let hide = ProcessInfo.processInfo.environment["HIDE"]
    ?? (ProcessInfo.processInfo.environment["PARTICLES"] != nil ? "" : ".amb-particles")
/// For diagnosis only: ONLY=desktop or ONLY=phone, and ONLY_MODE=standard or ONLY_MODE=more
let only = ProcessInfo.processInfo.environment["ONLY"] ?? ""
let onlyMode = ProcessInfo.processInfo.environment["ONLY_MODE"] ?? ""
/// For trying values only: a JSON array of CSS rules added after the stylesheet
let extra = ProcessInfo.processInfo.environment["EXTRA_CSS"] ?? ""
var lastProgress = Date()

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

/// sRGB channel (0–255) to linear light
let linear: [Double] = (0..<256).map { v in
    let c = Double(v) / 255
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
}

struct RGB { var r: Double, g: Double, b: Double }   // 0–255

func luminance(_ c: RGB) -> Double {
    func lin(_ v: Double) -> Double { let c = v / 255; return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
}

func over(_ top: RGB, _ alpha: Double, _ bottom: RGB) -> RGB {
    RGB(r: top.r * alpha + bottom.r * (1 - alpha), g: top.g * alpha + bottom.g * (1 - alpha), b: top.b * alpha + bottom.b * (1 - alpha))
}

func ratio(_ a: RGB, _ b: RGB) -> Double {
    let la = luminance(a), lb = luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
}

let prepare = """
if (standard) {
  for (const sheet of document.styleSheets) {
    for (const rule of [...sheet.cssRules]) {
      if (rule.media && /prefers-contrast|prefers-reduced-transparency/.test(rule.media.mediaText)) rule.media.mediaText = 'not all';
    }
  }
}
document.documentElement.setAttribute('data-ambience', 'full');
document.documentElement.classList.remove('is-launching');
for (const el of document.body.children) if (!el.classList.contains('ambient')) el.style.setProperty('visibility', 'hidden', 'important');
if (hide) for (const el of document.querySelectorAll(hide)) el.style.setProperty('display', 'none', 'important');
if (extra) { const sheet = [...document.styleSheets].find((s) => s.href && s.href.includes('site.css')); for (const rule of JSON.parse(extra)) sheet.insertRule(rule, sheet.cssRules.length); }
await new Promise((r) => setTimeout(r, 200));
return matchMedia('(prefers-contrast: more)').matches;
"""

let seek = """
for (const a of document.querySelector('.ambient').getAnimations({ subtree: true })) { a.pause(); a.currentTime = t; }
getComputedStyle(document.querySelector('.orb-1')).transform;
await new Promise((r) => setTimeout(r, 30));
return true;
"""

@MainActor
final class Meter: NSObject, WKNavigationDelegate {
    let web: WKWebView
    let window: NSWindow
    private var waiting: CheckedContinuation<Void, Error>?

    init(width: CGFloat, height: CGFloat) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
        window = NSWindow(contentRect: NSRect(x: -30000, y: -30000, width: width, height: height),
                          styleMask: [.borderless], backing: .buffered, defer: false)
        super.init()
        web.navigationDelegate = self
        window.contentView = web
        window.orderFrontRegardless()
    }

    func load(_ url: URL) async throws {
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            waiting = c
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { waiting?.resume(); waiting = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }

    func js(_ body: String, _ args: [String: Any] = [:]) async throws -> Any? {
        try await web.callAsyncJavaScript(body, arguments: args, in: nil, contentWorld: .page)
    }

    /// The window as pixels, reduced to a quarter of its size: the background is made of soft
    /// gradients, and averaging removes single-pixel particles and grid lines, which text never sits on for long.
    func pixels(scaleDown: Int = 4) async throws -> (Int, Int, [UInt8]) {
        let config = WKSnapshotConfiguration()
        config.rect = web.bounds
        config.afterScreenUpdates = false
        let image: NSImage = try await withCheckedThrowingContinuation { c in
            web.takeSnapshot(with: config) { image, error in
                if let image = image { c.resume(returning: image) } else { c.resume(throwing: error ?? Failure("empty snapshot")) }
            }
        }
        var rect = CGRect(origin: .zero, size: image.size)
        guard let cg = image.cgImage(forProposedRect: &rect, context: nil, hints: nil) else { throw Failure("no image") }
        let w = Int(web.bounds.width) / scaleDown, h = Int(web.bounds.height) / scaleDown
        var data = [UInt8](repeating: 0, count: w * h * 4)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: &data, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { throw Failure("no context") }
        ctx.interpolationQuality = .medium
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        return (w, h, data)
    }
}

struct Envelope {
    var width = 0, height = 0
    var lum: [Double] = []
    var color: [RGB] = []

    mutating func add(_ w: Int, _ h: Int, _ data: [UInt8]) {
        if lum.isEmpty { width = w; height = h; lum = Array(repeating: -1, count: w * h); color = Array(repeating: RGB(r: 0, g: 0, b: 0), count: w * h) }
        for i in 0..<(w * h) {
            let r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
            let l = 0.2126 * linear[Int(r)] + 0.7152 * linear[Int(g)] + 0.0722 * linear[Int(b)]
            if l > lum[i] { lum[i] = l; color[i] = RGB(r: Double(r), g: Double(g), b: Double(b)) }
        }
    }

    /// The brightest point inside a band of the window (fractions of width and height).
    func brightest(x0: Double = 0, x1: Double = 1, y0: Double = 0, y1: Double = 1) -> RGB {
        brightestAt(x0: x0, x1: x1, y0: y0, y1: y1).0
    }

    /// The brightest colour and where it is, as percentages of the window's width and height.
    func brightestAt(x0: Double = 0, x1: Double = 1, y0: Double = 0, y1: Double = 1) -> (RGB, Int, Int) {
        var best = -1.0, pick = RGB(r: 0, g: 0, b: 0), at = (0, 0)
        for y in Int(Double(height) * y0)..<max(Int(Double(height) * y1), 1) {
            for x in Int(Double(width) * x0)..<max(Int(Double(width) * x1), 1) where lum[y * width + x] > best {
                best = lum[y * width + x]; pick = color[y * width + x]; at = (x * 100 / width, y * 100 / height)
            }
        }
        return (pick, at.0, at.1)
    }
}

let arctic = RGB(r: 224, g: 248, b: 255)       // --white: headings, labels, buttons
let blueText = RGB(r: 152, g: 221, b: 249)     // --blue-text #98DDF9: eyebrows, links, small blue text
let blue = RGB(r: 128, g: 212, b: 247)         // Intelligence Blue #80D4F7: icons, borders, focus rings
let glassTop = RGB(r: 17, g: 46, b: 72)        // --glass-top, alpha .50
let glassTopMore = RGB(r: 10, g: 32, b: 52)    // with more contrast, alpha .94

func line(_ label: String, _ value: Double, needs: Double) -> String {
    let mark = value >= needs ? "pass" : "FAIL"
    return "    \(label.padding(toLength: 46, withPad: " ", startingAt: 0)) \(String(format: "%5.2f", value)):1  \(mark) (needs \(needs))"
}

@MainActor
func run() async throws {
    var failures = 0
    for (name, w, h) in [("Desktop 1440 × 900", 1440.0, 900.0), ("Phone 390 × 844", 390.0, 844.0)] {
        if only == "desktop" && w < 700 || only == "phone" && w >= 700 { continue }
        for standard in [true, false] {
            if onlyMode == "standard" && !standard || onlyMode == "more" && standard { continue }
            lastProgress = Date()
            let meter = Meter(width: w, height: h)
            defer { meter.window.orderOut(nil) }
            try await meter.load(URL(string: base + "/")!)
            let more = (try await meter.js(prepare, ["standard": standard, "hide": hide, "extra": extra]) as? Bool) ?? false
            if !standard && !more {
                print("\n\(name) · more contrast: skipped (this Mac does not ask for more contrast)")
                continue
            }
            var env = Envelope()
            var t = 0.0
            while t <= 141_000 {
                lastProgress = Date()
                _ = try await meter.js(seek, ["t": t])
                let (pw, ph, data) = try await meter.pixels()
                env.add(pw, ph, data)
                t += 1500
            }
            let (worst, wx, wy) = env.brightestAt()
            let reading = env.brightest(x0: 0.08, x1: 0.92, y0: 0.12, y1: 0.88)
            let ink2 = { (bg: RGB) in over(arctic, standard ? 0.86 : 0.92, bg) }   // --ink-2
            let ink3 = { (bg: RGB) in over(arctic, standard ? 0.80 : 0.84, bg) }   // --ink-3
            print("\n\(name) · \(standard ? "standard design" : "more contrast")")
            print(String(format: "  brightest background: rgb(%.0f, %.0f, %.0f), luminance %.3f, at %d%% across and %d%% down; away from the edges rgb(%.0f, %.0f, %.0f)",
                         worst.r, worst.g, worst.b, luminance(worst), wx, wy, reading.r, reading.g, reading.b))
            var rows: [(String, Double, Double)] = [
                ("Headings and labels (Arctic White)", ratio(arctic, worst), 4.5),
                ("Body text (ink-2)", ratio(ink2(worst), worst), 4.5),
                ("Small print (ink-3)", ratio(ink3(worst), worst), 4.5),
                ("Eyebrows and links (blue text tint)", ratio(blueText, worst), 4.5),
                ("Icons and borders (Intelligence Blue)", ratio(blue, worst), 3.0),
            ]
            let glass = standard ? over(glassTop, 0.50, worst) : over(glassTopMore, 0.94, worst)
            rows += [
                ("Body text (ink-2) on a glass panel", ratio(ink2(glass), glass), 4.5),
                ("Small print (ink-3) on a glass panel", ratio(ink3(glass), glass), 4.5),
                ("Links (blue text tint) on a glass panel", ratio(blueText, glass), 4.5),
            ]
            for (label, value, needs) in rows {
                print(line(label, value, needs: needs))
                if value < needs { failures += 1 }
            }
        }
    }
    print(failures == 0 ? "\nAll text colours meet WCAG AA at the brightest moment." : "\n\(failures) combination(s) below WCAG AA at the brightest moment.")
    exit(failures == 0 ? 0 : 1)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
    if Date().timeIntervalSince(lastProgress) > 60 {
        FileHandle.standardError.write("contrast: no progress for 60 seconds; stopping\n".data(using: .utf8)!)
        exit(3)
    }
}
Task { @MainActor in
    do { try await run() } catch {
        FileHandle.standardError.write("contrast: \(error)\n".data(using: .utf8)!)
        exit(2)
    }
}
app.run()
