// Frame rate of the local prototype in WebKit (built into macOS; nothing to install), in a window you can see.
//
//   python3 serve.py              start the local site first (http://127.0.0.1:4173)
//   swift tools/fps.swift         about three minutes: keep the Mac unlocked and awake, and leave the window alone
//   swift tools/fps.swift --quick only the home page
//
// A window opens on the main display and the tool loads each page with each motion setting (Full, Calm, Off). It
// counts animation frames (requestAnimationFrame) while:
//   · idle       4 seconds with nothing happening: the background animations alone
//   · scrolling  5 seconds scrolling down the page at a steady 1,200 px a second
//   · opening    the home page's opening sequence, from the moment the page loads (Full only)
// and reports frames a second, the 95th-percentile frame time, the share of dropped frames (longer than one and a
// half frames) and the longest frame. The frame budget is the pace WebKit gives the page, measured at idle first.
// Pass: dropped frames at most 1% when idle and 5% when scrolling, on every page and setting.
//
// Visitors see the default rendering, so the preferences for more contrast and less transparency are switched off
// in the page: they hide layers and blur, which would make the site look cheaper to draw than it is.
// The window must be visible: a locked screen, a sleeping display or a hidden window stops animation frames. The tool
// checks first, and stops with a message instead of printing numbers that mean nothing.

import AppKit
import WebKit

let base = ProcessInfo.processInfo.environment["SITE"] ?? "http://127.0.0.1:4173"
let quick = CommandLine.arguments.contains("--quick")
let pagesToMeasure = quick ? ["/"] : ["/", "/research/", "/workshops/", "/resources/what-is-agentic-ai/", "/resources/glossary/"]
let modes = ["full", "calm", "off"]
var lastProgress = Date()

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

func setting(_ mode: String, launch: Bool) -> String {
    """
    try { localStorage.setItem('eai-ambience', '\(mode)'); \(launch ? "sessionStorage.removeItem('eai-launch');" : "sessionStorage.setItem('eai-launch', '1');") } catch (e) {}
    """
}

/// Switches off the more-contrast and less-transparency rules, as for most visitors.
let defaultRendering = """
(() => {
  const visit = (rules) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule && /prefers-contrast|prefers-reduced-transparency/.test(rule.media.mediaText)) rule.media.mediaText = 'not all';
      if (rule.cssRules) visit(rule.cssRules);
    }
  };
  for (const sheet of document.styleSheets) { try { visit(sheet.cssRules); } catch (e) {} }
})();
"""

/// Counts frames for a number of seconds, scrolling at a steady speed if asked. Returns frame times in ms.
let sampler = """
if (document.visibilityState !== 'visible') return { hidden: true, state: document.visibilityState };
if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
const frames = [];
const ok = await new Promise((resolve) => {
  let start = null, prev = null;
  const guard = setTimeout(() => resolve(false), 3000);
  const tick = (t) => {
    if (start === null) { start = t; prev = t; clearTimeout(guard); }
    else { frames.push(t - prev); prev = t; }
    if (scroll) window.scrollBy({ top: 1200 * (frames.length ? frames[frames.length - 1] : 16) / 1000, behavior: 'instant' });
    if (t - start < seconds * 1000) requestAnimationFrame(tick); else resolve(true);
  };
  requestAnimationFrame(tick);
});
if (!ok) return { hidden: true, state: document.visibilityState };
const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
return { frames, end };
"""

struct Stats {
    let fps: Double, p95: Double, dropped: Double, longest: Double, count: Int
    init(_ frames: [Double], interval: Double) {
        let sorted = frames.sorted()
        count = frames.count
        let total = frames.reduce(0, +)
        fps = total > 0 ? Double(frames.count) / (total / 1000) : 0
        p95 = sorted.isEmpty ? 0 : sorted[min(sorted.count - 1, Int(Double(sorted.count) * 0.95))]
        dropped = frames.isEmpty ? 0 : Double(frames.filter { $0 > interval * 1.5 }.count) / Double(frames.count)
        longest = sorted.last ?? 0
    }
    var line: String {
        String(format: "%5.1f fps · 95%% of frames under %5.1f ms · %4.1f%% dropped · longest %5.1f ms", fps, p95, dropped * 100, longest)
    }
}

@MainActor
final class Meter: NSObject, WKNavigationDelegate {
    let web: WKWebView
    let window: NSWindow
    private var waiting: CheckedContinuation<Void, Error>?

    init(before: String) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: before, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: defaultRendering, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(width: min(1440, screen.width), height: min(900, screen.height))
        let frame = NSRect(x: screen.midX - size.width / 2, y: screen.midY - size.height / 2, width: size.width, height: size.height)
        web = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: config)
        window = NSWindow(contentRect: frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.title = "Frame-rate test · local prototype (closes by itself)"
        super.init()
        web.navigationDelegate = self
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
    }

    func load(_ path: String) async throws {
        guard let url = URL(string: base + path) else { throw Failure("bad path \(path)") }
        lastProgress = Date()
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            waiting = c
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { waiting?.resume(); waiting = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }

    /// Frame times in ms, or a failure when the page is hidden.
    func sample(seconds: Double, scroll: Bool) async throws -> (frames: [Double], end: Bool) {
        lastProgress = Date()
        let value = try await web.callAsyncJavaScript(sampler, arguments: ["seconds": seconds, "scroll": scroll], in: nil, contentWorld: .page)
        let dict = value as? [String: Any] ?? [:]
        if dict["hidden"] != nil {
            throw Failure("the page reports \(dict["state"] ?? "hidden"): no animation frames arrive while the screen is locked, the display sleeps or the window is covered. Unlock the Mac, keep the display awake and run this again.")
        }
        return ((dict["frames"] as? [Double]) ?? [], (dict["end"] as? Bool) ?? false)
    }

    func close() { window.orderOut(nil) }
}

@MainActor
func run() async throws {
    let display = NSScreen.main
    let maxFPS = display?.maximumFramesPerSecond ?? 60
    print("Frame rate · \(base) · display: \(display?.localizedName ?? "unknown"), up to \(maxFPS) Hz")

    // The pace WebKit gives the page, from an idle page with motion off.
    let probe = Meter(before: setting("off", launch: false))
    try await probe.load("/about/")
    try await Task.sleep(nanoseconds: 800_000_000)
    let idle = try await probe.sample(seconds: 2, scroll: false).frames.sorted()
    probe.close()
    guard !idle.isEmpty else { throw Failure("no frames arrived on an idle page") }
    let interval = idle[idle.count / 2]
    print(String(format: "WebKit paces this page at %.0f frames a second (one frame every %.1f ms): that is the budget.\n", 1000 / interval, interval))

    var failures: [String] = []
    func judge(_ context: String, _ label: String, _ s: Stats, limit: Double) {
        let ok = s.dropped <= limit
        print("  \(ok ? "✓" : "✗") \(label.padding(toLength: 22, withPad: " ", startingAt: 0)) \(s.line)")
        if !ok { failures.append("\(context), \(label): \(String(format: "%.1f", s.dropped * 100))% dropped frames (limit \(Int(limit * 100))%)") }
    }

    if pagesToMeasure.contains("/") {
        print("/ · the opening sequence (Full)")
        let opening = Meter(before: setting("full", launch: true))
        try await opening.load("/?launch")
        judge("/ Full", "opening", Stats(try await opening.sample(seconds: 3, scroll: false).frames, interval: interval), limit: 0.05)
        opening.close()
    }

    for path in pagesToMeasure {
        for mode in modes {
            print("\(path) · \(mode.capitalized)")
            let meter = Meter(before: setting(mode, launch: false))
            try await meter.load(path)
            try await Task.sleep(nanoseconds: 1_200_000_000) // let the page settle
            let context = "\(path) \(mode.capitalized)"
            judge(context, "idle", Stats(try await meter.sample(seconds: 4, scroll: false).frames, interval: interval), limit: 0.01)
            let scrolled = try await meter.sample(seconds: 5, scroll: true)
            judge(context, scrolled.end ? "scrolling (to the end)" : "scrolling", Stats(scrolled.frames, interval: interval), limit: 0.05)
            meter.close()
        }
    }
    print(failures.isEmpty ? "\nFrame rate within limits everywhere." : "\n\(failures.count) result(s) over the limit:\n" + failures.map { "  · \($0)" }.joined(separator: "\n"))
    exit(failures.isEmpty ? 0 : 1)
}

setvbuf(stdout, nil, _IOLBF, 0)
let app = NSApplication.shared
app.setActivationPolicy(.regular)
app.activate(ignoringOtherApps: true)
Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
    if Date().timeIntervalSince(lastProgress) > 60 {
        FileHandle.standardError.write("fps: no progress for 60 seconds; stopping\n".data(using: .utf8)!)
        exit(3)
    }
}
Task { @MainActor in
    do { try await run() } catch {
        FileHandle.standardError.write("fps: \(error)\n".data(using: .utf8)!)
        exit(2)
    }
}
app.run()
