// Accessibility checks that need a working page, run in WebKit (built into macOS; nothing to install).
//
//   python3 serve.py                        start the local site first (http://127.0.0.1:4173)
//   swift tools/a11y_flows.swift            run every group (a few minutes)
//   swift tools/a11y_flows.swift forms      only the groups you list: keyboard, widgets, forms, motion, spacing,
//                                           semantics, check, enquiry
//   PAGES=/check/ swift tools/a11y_flows.swift keyboard   only the pages listed (comma-separated)
//
// The page side is tools/a11y_flows.js. Groups:
//   keyboard  every page at 1440 and 375 px: the skip link comes first and works; every tab stop takes focus,
//             shows a visible change and is not hidden under the sticky header (WCAG 2.4.1, 2.4.3, 2.4.7, 2.4.11)
//   widgets   the mobile menu (375 px), the sub-menus (1440 px), the search dialog and the tab lists: names, states,
//             where focus goes, Escape, announcements, and nothing behind an open menu reachable; the Global Journey
//             globe: its drawing hidden from screen readers, each stop's status, Play's announcements and pausing
//   forms     every form: labels; an empty send (error summary, focus, messages linked to their fields); then each
//             answer a visitor can get back: sent, too many attempts, offline, not delivered, server error, a field
//             the server turned down, an answer that does not confirm the send (no confirmation may appear), the
//             registry not open yet, and a registry confirmation whose leave link points elsewhere (never shown).
//             The network is replaced inside the page, so nothing is sent anywhere.
//   motion    the system's reduced-motion setting and the site's Off setting: no animation keeps running and the
//             opening sequence does not play; with motion on, the check must see animations (the control). The
//             globe moves by script, so it is checked on a clock that supplies animation frames (globeClock): with
//             motion on it must sway and turn (the control); with reduced motion or Off it must stay still and jump
//   spacing   text spacing (WCAG 1.4.12) at 1440, 375 and 320 px: no text or control cut off; the header switches
//             to the menu button when its navigation no longer fits
//   semantics what a screen reader is given, at 1440 and 375 px: words that run together in names, landmarks and
//             their names, lists, images and drawings, frames, roles and states, live regions, page titles
//   check     the free AI scam readiness check (/check/; docs/28, 28.4) at 1440, 390 and 320 px: scores 0, 3, 4 and 5
//             with the playbook's result for each, checking without a choice, Back, the review, a full reset, focus,
//             targets of at least 48 px, nothing stored or sent; then the page with its own scripts off (every
//             situation on one page, the safest steps on request, reset, never submitted)
//   enquiry   the workshop request form (docs/28, 28.5) at 1440 and 390 px, with the network replaced inside the page:
//             labels, honeypot, route, no free text, consent unticked; an empty send and a broken email (summary, focus,
//             answers kept); the same date twice; a saved request (one request, its key, the reference, "nothing was
//             sent"); three quick presses (one request); a time limit, then trying again (the same key) or changing an
//             answer (a new key); offline; and each answer that is not a saved request (no confirmation, answers kept)
//
// What this does not cover: how a screen reader speaks the pages (VoiceOver is a separate, manual test), and the
// Tab key itself (focus is moved by script, in the order the browser would use). Frame rate is tools/fps.swift.
// It exits with status 1 if it finds any problem.
//
// WebKit applies :focus styles only in a window that has keyboard focus, and this test never takes focus from the
// person at the Mac: the page side copies each :focus, :focus-visible and :focus-within rule to a class and puts that
// class on the element it focuses, so focus indicators are measured either way.

import AppKit
import WebKit

let base = ProcessInfo.processInfo.environment["SITE"] ?? "http://127.0.0.1:4173"
let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
var lastProgress = Date()

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

/// Every built page: dist/**/index.html plus the 404 page.
func pages() throws -> [String] {
    let dist = root.appendingPathComponent("dist")
    guard let walker = FileManager.default.enumerator(at: dist, includingPropertiesForKeys: nil) else {
        throw Failure("dist/ is missing: run python3 build.py first")
    }
    var found: [String] = []
    for case let url as URL in walker where url.lastPathComponent == "index.html" {
        let rel = url.deletingLastPathComponent().path.replacingOccurrences(of: dist.path, with: "")
        if rel.hasPrefix("/_") || rel.hasPrefix("/static") { continue }
        found.append(rel.isEmpty ? "/" : rel + "/")
    }
    found.sort()
    found.append("/404.html")
    // PAGES=/check/,/contact/ limits a run to the pages listed (for example after changing one page)
    if let only = ProcessInfo.processInfo.environment["PAGES"], !only.isEmpty {
        let wanted = Set(only.split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) })
        found = found.filter { wanted.contains($0) }
        if found.isEmpty { throw Failure("PAGES names no built page: \(only)") }
    }
    return found
}

let flows = try String(contentsOf: root.appendingPathComponent("tools/a11y_flows.js"), encoding: .utf8)

/// Script errors and blocked content during a check count as problems too.
let collector = """
(() => {
  const send = (kind, msg) => { try { window.webkit.messageHandlers.flows.postMessage(kind + ': ' + String(msg).slice(0, 240)); } catch (e) {} };
  addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window && (t.src || t.href)) send('failed file', t.src || t.href);
    else send('script error', (e.message || 'error') + (e.filename ? ' at ' + e.filename.split('/').pop() + ':' + e.lineno : ''));
  }, true);
  addEventListener('unhandledrejection', (e) => send('script error', 'unhandled rejection: ' + ((e.reason && e.reason.message) || e.reason)));
  document.addEventListener('securitypolicyviolation', (e) => send('CSP', e.violatedDirective + ' blocked ' + (e.blockedURI || 'inline code')));
})();
"""

/// The system's reduced-motion setting, as the page's scripts see it. (The CSS side is switched in the page by
/// tools/a11y_flows.js, because WebKit offers no way to set the media feature for one window.)
let reducedMotionSetting = """
(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => {
    if (/prefers-reduced-motion:\\s*reduce/.test(q)) return real('all');
    if (/prefers-reduced-motion:\\s*no-preference/.test(q)) return real('not all');
    return real(q);
  };
})();
"""

/// A visitor who chose Off on an earlier visit.
let offSetting = "try { localStorage.setItem('eai-ambience', 'off'); } catch (e) {}"

/// The globe clock. The Global Journey globe turns by script, one animation frame at a time, and a hidden window
/// draws no frames, so for the globe's motion check: animation frames come from ordinary tasks, about 60 a second;
/// the page counts as visible; and every figure counts as on screen. Only the clock is replaced: the site's own code
/// still decides whether anything moves.
let globeClock = """
(() => {
  const channel = new MessageChannel();
  let callbacks = new Map(), nextId = 1, last = 0, queued = false;
  channel.port1.onmessage = () => {
    const now = performance.now();
    if (now - last < 16) { channel.port2.postMessage(null); return; }
    last = now; queued = false;
    const run = callbacks; callbacks = new Map();
    run.forEach((cb) => { try { cb(now); } catch (e) { setTimeout(() => { throw e; }); } });
  };
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    callbacks.set(id, cb);
    if (!queued) { queued = true; channel.port2.postMessage(null); }
    return id;
  };
  window.cancelAnimationFrame = (id) => { callbacks.delete(id); };
  Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' });
  window.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(el) { Promise.resolve().then(() => this.cb([{ isIntersecting: true, intersectionRatio: 1, target: el }], this)); }
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
})();
"""

/// The pages with a Global Journey globe.
func globePages(_ list: [String]) -> [String] {
    list.filter { path in
        let file = root.appendingPathComponent("dist" + (path.hasSuffix("/") ? path + "index.html" : path))
        return ((try? String(contentsOf: file, encoding: .utf8)) ?? "").contains("data-globe")
    }
}

struct Outcome {
    var problems: [String]
    var notes: [String]
    var extra: [String: Any]
}

@MainActor
final class Inspector: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let web: WKWebView
    let window: NSWindow
    var messages: [String] = []
    private var waiting: CheckedContinuation<Void, Error>?
    /// Where the checks run: the page's own world, or, with the page's scripts off, a world of their own that shares
    /// the page's document but none of its scripts (pageScripts: false, for the no-JavaScript checks).
    let world: WKContentWorld

    init(width: CGFloat, before: String? = nil, pageScripts: Bool = true) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        world = pageScripts ? .page : .defaultClient
        if !pageScripts { config.defaultWebpagePreferences.allowsContentJavaScript = false }
        let controller = WKUserContentController()
        controller.addUserScript(WKUserScript(source: collector, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world))
        if let before { controller.addUserScript(WKUserScript(source: before, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world)) }
        controller.addUserScript(WKUserScript(source: flows, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: world))
        config.userContentController = controller
        let height: CGFloat = width < 700 ? 800 : 900
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
        window = NSWindow(contentRect: NSRect(x: -30000, y: -30000, width: width, height: height),
                          styleMask: [.borderless], backing: .buffered, defer: false)
        super.init()
        controller.add(self, contentWorld: world, name: "flows")
        web.navigationDelegate = self
        window.contentView = web
        window.orderFrontRegardless()
    }

    func close() {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "flows", contentWorld: world)
        window.orderOut(nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        messages.append("\(message.body)")
    }

    func load(_ path: String) async throws {
        guard let url = URL(string: base + path) else { throw Failure("bad path \(path)") }
        lastProgress = Date()
        messages = []
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            waiting = c
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
        }
        _ = try await web.callAsyncJavaScript("await document.fonts.ready; await new Promise((r) => setTimeout(r, 30)); return 1;",
                                              arguments: [:], in: nil, contentWorld: world)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { waiting?.resume(); waiting = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }

    /// Runs one check from tools/a11y_flows.js, for example `keyboard()` or `formAnswer(0, "busy")`.
    func run(_ call: String) async -> Outcome {
        lastProgress = Date()
        do {
            let body = "if (!window.__a11y) throw new Error('tools/a11y_flows.js did not load'); return await window.__a11y.\(call);"
            let value = try await web.callAsyncJavaScript(body, arguments: [:], in: nil, contentWorld: world)
            let dict = value as? [String: Any] ?? [:]
            var problems = dict["problems"] as? [String] ?? []
            problems += messages
            messages = []
            return Outcome(problems: problems, notes: dict["notes"] as? [String] ?? [], extra: dict)
        } catch {
            return Outcome(problems: ["the check \(call) could not run: \(error)"], notes: [], extra: [:])
        }
    }
}

final class Tally {
    var problems = 0
    var notes = 0
    /// Prints what one page produced; returns true when it has no problems.
    @discardableResult
    func show(_ where_: String, _ outcome: Outcome, showNotes: Bool = true) -> Bool {
        let notes = showNotes ? outcome.notes : []
        if outcome.problems.isEmpty && notes.isEmpty { return true }
        print("  \(where_)")
        for p in outcome.problems { print("    ✗ \(p)") }
        for n in notes { print("    · \(n)") }
        problems += outcome.problems.count
        self.notes += notes.count
        return outcome.problems.isEmpty
    }
}

@MainActor
func keyboardGroup(_ list: [String], _ tally: Tally) async throws {
    print("\nkeyboard · the control: a page with focus outlines removed, then one with a panel over it, must both fail")
    let control = Inspector(width: 1440)
    try await control.load("/about/")
    let caught = await control.run("keyboardControl()")
    control.close()
    if tally.show("/about/", caught) { print("  both caught") }

    for width: CGFloat in [1440, 375] {
        print("\nkeyboard · \(Int(width)) px · \(list.count) pages")
        let inspector = Inspector(width: width)
        defer { inspector.close() }
        var clean = 0, stops = 0
        for path in list {
            try await inspector.load(path)
            let out = await inspector.run("keyboard()")
            stops += (out.extra["stops"] as? Int) ?? 0
            if tally.show(path, out) { clean += 1 }
        }
        print("  \(clean) of \(list.count) pages without problems · \(stops) tab stops checked")
    }
}

@MainActor
func widgetsGroup(_ list: [String], _ tally: Tally) async throws {
    print("\nwidgets · mobile menu and search at 375 px · \(list.count) pages")
    let phone = Inspector(width: 375)
    var clean = 0
    for path in list {
        try await phone.load(path)
        var out = await phone.run("mobileMenu()")
        try await phone.load(path)
        let search = await phone.run("searchDialog()")
        out.problems += search.problems
        out.notes += search.notes
        if tally.show(path, out, showNotes: false) { clean += 1 }
    }
    phone.close()
    print("  \(clean) of \(list.count) pages without problems")

    print("\nwidgets · sub-menus, search and tab lists at 1440 px · \(list.count) pages")
    let desk = Inspector(width: 1440)
    clean = 0
    var tabLists: [String] = []
    for path in list {
        var out = Outcome(problems: [], notes: [], extra: [:])
        for call in ["navDisclosure()", "searchDialog()", "tabWidgets()"] {
            try await desk.load(path)
            let one = await desk.run(call)
            out.problems += one.problems
            if call == "tabWidgets()" && !one.notes.isEmpty { tabLists.append(path) }
        }
        if tally.show(path, out) { clean += 1 }
    }
    desk.close()
    print("  \(clean) of \(list.count) pages without problems · tab lists checked on \(tabLists.isEmpty ? "no pages" : tabLists.joined(separator: ", "))")

    let globes = globePages(list)
    print("\nwidgets · the Global Journey globe: hidden drawing, stop tabs, Play and pause · \(globes.isEmpty ? "no pages" : globes.joined(separator: ", "))")
    for width in [1440.0, 375.0] {
        let inspector = Inspector(width: width)
        for path in globes {
            try await inspector.load(path)
            let out = await inspector.run("globeWidget()")
            if tally.show("\(path) at \(Int(width)) px", out, showNotes: false) { print("  \(path) at \(Int(width)) px · \(out.notes.joined(separator: "; "))") }
        }
        inspector.close()
    }
}

@MainActor
func formsGroup(_ list: [String], _ tally: Tally) async throws {
    let inspector = Inspector(width: 1440)
    defer { inspector.close() }
    var withForms: [(String, Int)] = []
    for path in list {
        try await inspector.load(path)
        let value = try await inspector.web.callAsyncJavaScript("return window.__a11y ? window.__a11y.formCount() : -1;", arguments: [:], in: nil, contentWorld: .page)
        let count = (value as? Int) ?? 0
        if count < 0 { tally.show(path, Outcome(problems: ["tools/a11y_flows.js did not load"], notes: [], extra: [:])) }
        if count > 0 { withForms.append((path, count)) }
    }
    let kinds = ["sent", "busy", "offline", "failed", "broken", "rejected", "unconfirmed", "closed", "offsite"]
    print("\nforms · \(withForms.count) pages with forms · an empty send, then answers: \(kinds.joined(separator: ", "))")
    var clean = 0, total = 0
    for (path, count) in withForms {
        for index in 0..<count {
            total += 1
            try await inspector.load(path)
            var out = await inspector.run("formEmpty(\(index))")
            for kind in kinds {
                try await inspector.load(path)
                let one = await inspector.run("formAnswer(\(index), \"\(kind)\")")
                out.problems += one.problems.map { "[\(kind)] \($0)" }
            }
            if tally.show("\(path) (form \(index + 1))", out) { clean += 1 }
        }
    }
    print("  \(clean) of \(total) forms without problems")
}

@MainActor
func motionGroup(_ list: [String], _ tally: Tally) async throws {
    print("\nmotion · the control: with motion on, running animations must be visible to the check")
    let control = Inspector(width: 1440)
    try await control.load("/")
    let seen = await control.run("fullMode()")
    control.close()
    let loops = (seen.extra["loops"] as? Int) ?? 0
    if loops == 0 {
        tally.show("/", Outcome(problems: ["no running animations seen with motion on, so the motion checks below prove nothing"], notes: [], extra: [:]))
    } else {
        print("  / · \(loops) running animations seen with motion on")
    }

    for (label, setting, call) in [("the system asks for reduced motion", reducedMotionSetting, "reducedMotion()"),
                                   ("the visitor chose Off", offSetting, "offMode()")] {
        print("\nmotion · \(label) · \(list.count) pages")
        let inspector = Inspector(width: 1440, before: setting)
        var clean = 0
        for path in list {
            try await inspector.load(path)
            if tally.show(path, await inspector.run(call)) { clean += 1 }
        }
        inspector.close()
        print("  \(clean) of \(list.count) pages without problems")
    }

    // The globe moves by script, which the checks above cannot see: it runs here on the globe clock.
    let globes = globePages(list)
    print("\nmotion · the Global Journey globe, on the globe clock · \(globes.isEmpty ? "no pages" : globes.joined(separator: ", "))")
    for path in globes {
        for (label, setting, moves) in [("motion on (the control)", globeClock, true),
                                        ("the system asks for reduced motion", globeClock + reducedMotionSetting, false),
                                        ("the visitor chose Off", globeClock + offSetting, false)] {
            let inspector = Inspector(width: 1440, before: setting)
            try await inspector.load(path)
            var out = await inspector.run("globeMotion()")
            inspector.close()
            guard let idle = out.extra["idle"] as? Bool, let turn = out.extra["turn"] as? Bool else {
                tally.show("\(path) · \(label)", out)
                continue
            }
            if moves {
                if !idle { out.problems.append("with motion on, the globe was not seen swaying, so the reduced-motion and Off checks prove nothing") }
                if !turn { out.problems.append("with motion on, the globe was not seen turning to a chosen stop, so the reduced-motion and Off checks prove nothing") }
            } else {
                if idle { out.problems.append("the globe keeps swaying (WCAG 2.2.2, 2.3.3)") }
                if turn { out.problems.append("the globe turns gradually to a chosen stop instead of jumping there") }
            }
            if tally.show("\(path) · \(label)", out) {
                print("  \(path) · \(label): \(moves ? "sways when idle and turns to each stop" : "still, and jumps straight to each stop")")
            }
        }
    }
}

@MainActor
func spacingGroup(_ list: [String], _ tally: Tally) async throws {
    print("\ntext spacing · the control: text clipped by a narrow box must be reported")
    let control = Inspector(width: 1440)
    try await control.load("/about/")
    if tally.show("/about/", await control.run("spacingControl()")) { print("  caught") }
    print("\ntext spacing · the header fits at desktop widths, and switches to the menu button when the navigation no longer fits")
    for width: CGFloat in [1920, 1440, 1320, 1319, 1280, 1201] {
        try await control.load("/")
        control.web.frame.size.width = width
        control.window.setContentSize(NSSize(width: width, height: 900))
        try await control.load("/")
        let out = await control.run("headerFit()")
        if out.problems.isEmpty { print("  \(Int(width)) px · \(out.notes.joined(separator: "; "))") } else { tally.show("/ at \(Int(width)) px", out) }
    }
    control.close()

    for width: CGFloat in [1440, 375, 320] {
        print("\ntext spacing · \(Int(width)) px · \(list.count) pages")
        let inspector = Inspector(width: width)
        defer { inspector.close() }
        var clean = 0
        for path in list {
            try await inspector.load(path)
            if tally.show(path, await inspector.run("textSpacing()")) { clean += 1 }
        }
        print("  \(clean) of \(list.count) pages without problems")
    }
}

@MainActor
func semanticsGroup(_ list: [String], _ tally: Tally) async throws {
    for width: CGFloat in [1440, 375] {
        print("\nsemantics · \(Int(width)) px · \(list.count) pages: names, landmarks, lists, images, roles and states")
        let inspector = Inspector(width: width)
        defer { inspector.close() }
        var clean = 0
        var titles: [String: [String]] = [:]
        for path in list {
            try await inspector.load(path)
            let out = await inspector.run("semantics()")
            if let title = out.extra["title"] as? String { titles[title, default: []].append(path) }
            if tally.show(path, out) { clean += 1 }
        }
        let shared = titles.filter { $0.value.count > 1 && !$0.value.contains("/404.html") }
        for (title, paths) in shared {
            tally.show("page titles", Outcome(problems: ["\"\(title)\" is the title of \(paths.count) pages: \(paths.joined(separator: ", "))"], notes: [], extra: [:]))
        }
        print("  \(clean) of \(list.count) pages without problems")
    }
}

@MainActor
func checkGroup(_ tally: Tally) async throws {
    print("\ncheck · the free AI scam readiness check (/check/): scores 0, 3, 4 and 5, Back, review, reset, focus, targets, nothing kept or sent")
    for width in [1440.0, 390.0, 320.0] {
        let page = Inspector(width: width)
        try await page.load("/check/")
        let outcome = await page.run("checkQuiz()")
        page.close()
        if tally.show("/check/ at \(Int(width)) px", outcome, showNotes: false) {
            print("  /check/ at \(Int(width)) px: \(outcome.extra["summary"] as? String ?? "")")
        }
    }
    print("\ncheck · /check/ with the page's own scripts off")
    for width in [1440.0, 390.0] {
        let page = Inspector(width: width, pageScripts: false)
        try await page.load("/check/")
        let outcome = await page.run("checkQuizNoScript()")
        page.close()
        if tally.show("/check/ without scripts at \(Int(width)) px", outcome, showNotes: false) {
            print("  /check/ without scripts at \(Int(width)) px: \(outcome.extra["summary"] as? String ?? "")")
        }
    }
}

// Workshop requests (docs/28, 28.5): the request form's own rules, with the network replaced inside the page.
let enquiryKinds = ["form", "empty", "keep", "twice", "sent", "double", "retry", "changed", "offline", "unreachable",
                    "rejected", "review", "closed", "busy", "unconfirmed", "noref", "broken"]

@MainActor
func enquiryGroup(_ list: [String], _ tally: Tally) async throws {
    for width in [1440.0, 390.0] {
        let inspector = Inspector(width: width)
        var found: [String] = []
        for path in list {
            try await inspector.load(path)
            let value = try await inspector.web.callAsyncJavaScript("return window.__a11y ? window.__a11y.enquiryCount() : -1;", arguments: [:], in: nil, contentWorld: .page)
            let count = (value as? Int) ?? 0
            if count < 0 { tally.show(path, Outcome(problems: ["tools/a11y_flows.js did not load"], notes: [], extra: [:])) }
            if count > 1 { tally.show(path, Outcome(problems: ["\(count) workshop request forms on one page"], notes: [], extra: [:])) }
            if count > 0 { found.append(path) }
        }
        print("\nenquiry · \(Int(width)) px · \(found.count) pages with a workshop request form · \(enquiryKinds.joined(separator: ", "))")
        var clean = 0
        for path in found {
            var out = Outcome(problems: [], notes: [], extra: [:])
            for kind in enquiryKinds {
                try await inspector.load(path)
                let one = await inspector.run("enquiryFlow(\"\(kind)\")")
                out.problems += one.problems.map { "[\(kind)] \($0)" }
            }
            if tally.show(path, out, showNotes: false) { clean += 1 }
        }
        inspector.close()
        print("  \(clean) of \(found.count) pages without problems")
    }
}

@MainActor
func run(_ args: [String]) async throws {
    let all = ["keyboard", "widgets", "forms", "motion", "spacing", "semantics", "check", "enquiry"]
    let chosen = args.isEmpty ? all : args
    for name in chosen where !all.contains(name) { throw Failure("unknown group \(name); choose from \(all.joined(separator: ", "))") }
    let list = try pages()
    let tally = Tally()
    print("Accessibility flows · \(base) · \(list.count) pages")
    if chosen.contains("keyboard") { try await keyboardGroup(list, tally) }
    if chosen.contains("widgets") { try await widgetsGroup(list, tally) }
    if chosen.contains("forms") { try await formsGroup(list, tally) }
    if chosen.contains("motion") { try await motionGroup(list, tally) }
    if chosen.contains("spacing") { try await spacingGroup(list, tally) }
    if chosen.contains("semantics") { try await semanticsGroup(list, tally) }
    if chosen.contains("check") { try await checkGroup(tally) }
    if chosen.contains("enquiry") { try await enquiryGroup(list, tally) }
    print(tally.problems == 0 ? "\nNo problems found." : "\n\(tally.problems) problem(s) found.")
    if tally.notes > 0 { print("\(tally.notes) note(s): worth a look, not failures.") }
    exit(tally.problems == 0 ? 0 : 1)
}

setvbuf(stdout, nil, _IOLBF, 0) // show each line as it is printed, even when the output goes to a file
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
    if Date().timeIntervalSince(lastProgress) > 90 {
        FileHandle.standardError.write("a11y_flows: no progress for 90 seconds; stopping\n".data(using: .utf8)!)
        exit(3)
    }
}
Task { @MainActor in
    do { try await run(Array(CommandLine.arguments.dropFirst())) } catch {
        FileHandle.standardError.write("a11y_flows: \(error)\n".data(using: .utf8)!)
        exit(2)
    }
}
app.run()
