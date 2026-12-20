// Check every page of the local prototype in WebKit (built into macOS; nothing to install).
//
//   python3 serve.py                          start the local site first (http://127.0.0.1:4173)
//   swift tools/audit.swift                   all pages at 1440, 768, 375 and 320 px wide
//   swift tools/audit.swift 375 320           only the widths you list
//
// For each page and width it reports:
//   · script errors, failed files and Content-Security-Policy violations
//   · content cut off at the side of the window (decorations marked aria-hidden are allowed to be)
//   · the official wordmark shown narrower than 240 px (brand rule: use the symbol below that)
//   · the master artwork (the logo with the definition) shown narrower than a phone screen, up to 375 px
//   · one h1 per page and no skipped heading levels
//   · images without alt text, duplicate ids, broken aria references, unnamed buttons and links,
//     form fields without labels, focusable elements hidden from assistive technology
//   · on phone widths, buttons and controls smaller than 24 × 24 px (WCAG 2.2 target size)
// It exits with status 1 if it finds any problem.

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
    return found
}

let collector = """
(() => {
  const send = (kind, msg) => { try { window.webkit.messageHandlers.audit.postMessage(kind + ': ' + String(msg).slice(0, 240)); } catch (e) {} };
  addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window && (t.src || t.href)) send('failed file', t.src || t.href);
    else send('script error', (e.message || 'error') + (e.filename ? ' at ' + e.filename.split('/').pop() + ':' + e.lineno : ''));
  }, true);
  addEventListener('unhandledrejection', (e) => send('script error', 'unhandled rejection: ' + ((e.reason && e.reason.message) || e.reason)));
  document.addEventListener('securitypolicyviolation', (e) => send('CSP', e.violatedDirective + ' blocked ' + (e.blockedURI || 'inline code') + (e.sourceFile ? ' at ' + e.sourceFile.split('/').pop() + ':' + e.lineNumber : '')));
  const error = console.error, warn = console.warn;
  console.error = function (...a) { send('console.error', a.join(' ')); return error.apply(this, a); };
  console.warn = function (...a) { send('console.warn', a.join(' ')); return warn.apply(this, a); };
})();
"""

let checks = """
await document.fonts.ready;
document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-in'));
await new Promise((r) => setTimeout(r, 120));
for (const a of document.getAnimations()) { try { a.finish(); } catch (e) { a.pause(); } }
await new Promise((r) => setTimeout(r, 60));

const W = document.documentElement.clientWidth;
const phone = W < 700;
const issues = [];
const add = (kind, msg) => issues.push(kind + ': ' + msg);
const name = (el) => {
  let s = el.tagName.toLowerCase();
  if (el.id) s += '#' + el.id;
  const c = (el.getAttribute('class') || '').trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.');
  return c ? s + '.' + c : s;
};
const collapsed = (el) => { const d = el.closest('details:not([open])'); return !!d && !el.closest('summary'); };
const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !collapsed(el);
const decorative = (el) => el.closest('[aria-hidden="true"], .ambient, .launch, [hidden]');

// Content cut off at the side of the window. Scrolling containers (tables, code) are fine;
// main and the footer clip only decorations, so they do not count as containers here.
const inContainer = (el) => {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.matches('main, .site-footer')) continue;
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowX)) return true;
    if (/(hidden|clip)/.test(cs.overflowX)) { const r = p.getBoundingClientRect(); if (r.left >= -1 && r.right <= W + 1) return true; }
    if (cs.position === 'fixed') return true;
  }
  return false;
};
const cut = [];
for (const el of document.body.querySelectorAll('*')) {
  if (decorative(el) || el.closest('svg') || el.matches('.vh, .skip-link')) continue;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) continue;
  if (r.right <= W + 1 && r.left >= -1) continue;
  const cs = getComputedStyle(el);
  if (cs.position === 'fixed' || cs.visibility === 'hidden' || inContainer(el)) continue;
  if (cut.some((outer) => outer.contains(el))) continue;
  cut.push(el);
}
if (cut.length) add('cut off', cut.slice(0, 5).map((el) => { const r = el.getBoundingClientRect(); return name(el) + ' (' + Math.round(r.left) + ' to ' + Math.round(r.right) + ')'; }).join(', ') + (cut.length > 5 ? ' and ' + (cut.length - 5) + ' more' : ''));
if (document.documentElement.scrollWidth > W + 1) add('cut off', 'the page is ' + document.documentElement.scrollWidth + ' px wide');

// The official wordmark is never shown narrower than 240 px.
for (const img of document.querySelectorAll('img[src*="wordmark"]')) {
  if (img.closest('.launch') && !document.documentElement.classList.contains('is-launching')) continue;
  if (!shown(img) || img.closest('[hidden]')) continue;
  if (img.offsetWidth && img.offsetWidth < 239.5) add('brand', 'wordmark shown at ' + img.offsetWidth + ' px (' + name(img.closest('[class]') || img) + ')');
}

// The master artwork carries the definition of autonuity in its lettering, so it is never narrower than a phone screen
// (founder, Dec 12, 2026: "at a size where the definition is readable").
for (const img of document.querySelectorAll('img[src*="logo-full"]')) {
  if (!shown(img) || img.closest('[hidden]')) continue;
  if (img.offsetWidth && img.offsetWidth < Math.min(W, 375) - 0.5) add('brand', 'full logo shown at ' + img.offsetWidth + ' px, too small for its definition (' + name(img.closest('[class]') || img) + ')');
}

// Headings
const heads = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => (shown(h) || h.closest('.vh')) && !h.closest('[aria-hidden="true"]'));
const h1s = heads.filter((h) => h.tagName === 'H1').length;
if (h1s !== 1) add('headings', h1s + ' h1 elements');
let prev = 0;
for (const h of heads) {
  const level = +h.tagName[1];
  if (prev && level > prev + 1) add('headings', 'h' + prev + ' then h' + level + ' ("' + h.textContent.trim().slice(0, 40) + '")');
  prev = level;
}

// Names, labels and references
for (const img of document.querySelectorAll('img:not([alt])')) add('alt text', 'missing on ' + (img.getAttribute('src') || '').split('/').pop());
const seen = new Map();
for (const el of document.querySelectorAll('[id]')) seen.set(el.id, (seen.get(el.id) || 0) + 1);
for (const [id, n] of seen) if (n > 1) add('duplicate id', id + ' (' + n + ')');
for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
  for (const el of document.querySelectorAll('[' + attr + ']')) {
    for (const id of el.getAttribute(attr).split(/\\s+/).filter(Boolean)) if (!document.getElementById(id)) add('aria', attr + ' points to missing #' + id + ' on ' + name(el));
  }
}
for (const label of document.querySelectorAll('label[for]')) if (!document.getElementById(label.htmlFor)) add('aria', 'label for missing #' + label.htmlFor);
const accName = (el) => (el.getAttribute('aria-label') || '').trim() || (el.getAttribute('aria-labelledby') || '').trim() || (el.getAttribute('title') || '').trim()
  || (el.innerText || '').trim() || [...el.querySelectorAll('img[alt]')].map((i) => i.alt).join('').trim();
for (const el of document.querySelectorAll('button, a[href], [role="tab"], [role="button"]')) {
  if (!shown(el) || decorative(el)) continue;
  if (!accName(el)) add('no name', name(el));
}
for (const field of document.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
  if (decorative(field)) continue;
  const labelled = field.labels && field.labels.length || field.getAttribute('aria-label') || field.getAttribute('aria-labelledby') || field.getAttribute('title');
  if (!labelled) add('no label', name(field) + (field.name ? ' name=' + field.name : ''));
}
const focusable = 'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
for (const el of document.querySelectorAll('[aria-hidden="true"]')) {
  for (const f of el.querySelectorAll(focusable)) if (shown(f) && f.tabIndex >= 0) add('aria', 'focusable ' + name(f) + ' inside aria-hidden ' + name(el));
}
for (const a of document.querySelectorAll('a[target="_blank"]')) if (!/noopener/.test(a.rel)) add('links', 'target=_blank without rel=noopener: ' + a.href);

// Target size on phones: controls that are not links inside running text
if (phone) {
  const small = [];
  for (const el of document.querySelectorAll('button, [role="tab"], input:not([type="hidden"]), select, textarea, a.btn, .site-header a, .site-footer a, nav a, .chip[href], .explore-tile')) {
    if (!shown(el) || decorative(el)) continue;
    if (getComputedStyle(el).display === 'inline' && el.closest('p, li')) continue;
    // A checkbox or radio button's label is part of its target, so the pair is measured together.
    if (el.matches('input[type="checkbox"], input[type="radio"]') && el.labels && el.labels.length) {
      const box = el.labels[0].getBoundingClientRect();
      if (box.width >= 23.5 && box.height >= 23.5) continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 23.5 || r.height < 23.5) small.push(name(el) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
  }
  if (small.length) add('target size', small.slice(0, 5).join(', ') + (small.length > 5 ? ' and ' + (small.length - 5) + ' more' : ''));
}
return issues;
"""

@MainActor
final class Inspector: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let web: WKWebView
    let window: NSWindow
    var messages: [String] = []
    private var waiting: CheckedContinuation<Void, Error>?

    init(width: CGFloat) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let controller = WKUserContentController()
        controller.addUserScript(WKUserScript(source: collector, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = controller
        let height: CGFloat = width < 700 ? 800 : 900
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
        window = NSWindow(contentRect: NSRect(x: -30000, y: -30000, width: width, height: height),
                          styleMask: [.borderless], backing: .buffered, defer: false)
        super.init()
        controller.add(self, name: "audit")
        web.navigationDelegate = self
        window.contentView = web
        window.orderFrontRegardless()
    }

    nonisolated func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let text = "\(message.body)"
        MainActor.assumeIsolated { messages.append(text) }
    }

    func load(_ url: URL) async throws {
        messages = []
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            waiting = c
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { waiting?.resume(); waiting = nil }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { waiting?.resume(throwing: error); waiting = nil }

    func check() async throws -> [String] {
        let found = try await web.callAsyncJavaScript(checks, arguments: [:], in: nil, contentWorld: .page)
        return (found as? [String] ?? []) + messages
    }
}

@MainActor
func run(_ args: [String]) async throws {
    let widths = args.compactMap { Double($0) }.map { CGFloat($0) }
    let list = try pages()
    var problems = 0
    for width in widths.isEmpty ? [1440, 768, 375, 320] : widths {
        let inspector = Inspector(width: width)
        defer { inspector.window.orderOut(nil) }
        print("\n\(Int(width)) px · \(list.count) pages")
        var clean = 0
        for path in list {
            lastProgress = Date()
            guard let url = URL(string: base + path) else { continue }
            try await inspector.load(url)
            let issues = try await inspector.check()
            if issues.isEmpty { clean += 1; continue }
            problems += issues.count
            print("  \(path)")
            for issue in issues { print("    · \(issue)") }
        }
        print("  \(clean) of \(list.count) pages clean")
    }
    print(problems == 0 ? "\nNo problems found." : "\n\(problems) problem(s) found.")
    exit(problems == 0 ? 0 : 1)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
    if Date().timeIntervalSince(lastProgress) > 60 {
        FileHandle.standardError.write("audit: no progress for 60 seconds; stopping\n".data(using: .utf8)!)
        exit(3)
    }
}
Task { @MainActor in
    do { try await run(Array(CommandLine.arguments.dropFirst())) } catch {
        FileHandle.standardError.write("audit: \(error)\n".data(using: .utf8)!)
        exit(2)
    }
}
app.run()
