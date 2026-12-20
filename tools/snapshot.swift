// Capture the local prototype as images with WebKit, which is built into macOS. Nothing to install.
//
//   python3 serve.py                                   start the local site first (http://127.0.0.1:4173)
//   swift tools/snapshot.swift previews                full pages at desktop (1440 px) and mobile (390 px)
//                                                      → previews/desktop/*.jpg and previews/mobile/*.jpg, plus the
//                                                      home page with more contrast (previews/more-contrast/), the
//                                                      opening sequence (previews/opening/) and previews/index.html;
//                                                      ten pages at a time, each part in a fresh process
//   swift tools/snapshot.swift gallery                 rewrite previews/index.html from the images already there
//   swift tools/snapshot.swift og                      1200 × 630 social sharing cards → static/img/og/*.jpg
//   swift tools/snapshot.swift card                    the free check's phone card, 5 × 7 inches → static/downloads/
//                                                      autonuity-phone-card.pdf, read back with PDFKit, and its
//                                                      fingerprint → autonuity-phone-card.lock.json (docs/28, 28.4)
//   swift tools/snapshot.swift page /workshops/ out.jpg [width]    one page, full length
//   swift tools/snapshot.swift print /check/ out.pdf    one page as the browser prints it (US Letter, the print
//                                                      styles, page breaks), saved as a PDF to read back
//   swift tools/snapshot.swift screen /workshops/ out.jpg [width]  one page, first screen only
//   HEIGHT=1011 swift tools/snapshot.swift screen / out.jpg 1556   a screen of another height (default 900, or 844 on phones)
//
//   CLICK='#loop-tab-e04' swift tools/snapshot.swift ...     select something first (for example a stage of the
//                                                      agent loop on /technology/); separate several with |
//   AT='#offers' swift tools/snapshot.swift screen / out.jpg   a screen that starts at one
//                                                      part of the page, just below the header
//   SECTION='#request' swift tools/snapshot.swift page /workshops/seniors/ out.jpg   one part of a page, whole: cut from the
//                                                      full-length layout, so neither the screen's height nor the
//                                                      header cuts it off
//
// Scroll-in animations are finished and the ambient background is paused before each capture, so an
// image shows every section as a visitor sees it once it has scrolled into view. Captures show the
// standard design even if this Mac asks for more contrast or less transparency; KEEP_PREFERENCES=1
// keeps those settings (for example KEEP_PREFERENCES=1 swift tools/snapshot.swift page / hc.jpg).

import AppKit
import CryptoKit
import ImageIO
import PDFKit
import UniformTypeIdentifiers
import WebKit

let base = ProcessInfo.processInfo.environment["SITE"] ?? "http://127.0.0.1:4173"
let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let maxHeight: CGFloat = 16000
let debug = ProcessInfo.processInfo.environment["SNAPSHOT_DEBUG"] != nil
/// KEEP_PREFERENCES=1 captures what this Mac's own settings show (for example "Increase contrast")
var keepPreferences = ProcessInfo.processInfo.environment["KEEP_PREFERENCES"] != nil
/// Milliseconds into the home page's opening sequence to capture; nil captures the page behind it.
/// For one image: LAUNCH_AT=2200 swift tools/snapshot.swift screen / opening.jpg
var launchAt: Double? = ProcessInfo.processInfo.environment["LAUNCH_AT"].flatMap { Double($0) }
/// CSS selectors to click before the capture (separated by |), one to scroll to for a "screen" capture, and one
/// to cut out of a "page" capture.
var clickSelectors = ProcessInfo.processInfo.environment["CLICK"]
let atSelector = ProcessInfo.processInfo.environment["AT"]
/// HEIGHT=1011 sets the screen's height for "page" and "screen" (otherwise 900, or 844 below 700 px wide).
let viewportHeight: CGFloat? = ProcessInfo.processInfo.environment["HEIGHT"].flatMap { Double($0) }.map { CGFloat($0) }
let sectionSelector = ProcessInfo.processInfo.environment["SECTION"]

/// A Swift string as a JavaScript string literal.
func jsString(_ text: String) -> String {
    let data = try? JSONSerialization.data(withJSONObject: text, options: [.fragmentsAllowed])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? "''"
}
var lastProgress = Date()

func step(_ text: String) {
    lastProgress = Date()
    if debug { FileHandle.standardError.write("    · \(text)\n".data(using: .utf8)!) }
}

let previewPages: [(String, String, String)] = [
    ("01-home", "/", "Home"), ("02-north-star", "/academy/north-star/", "North Star"),
    ("03-north-star-simulator", "/academy/north-star/simulator/", "North Star simulator"),
    ("04-institutions", "/academy/institutions/", "For institutions"), ("05-academy", "/academy/", "Academy"),
    ("06-impact", "/about/impact/", "Impact"), ("07-about", "/about/", "About"), ("08-founder", "/about/founder/", "Founder profile"),
    ("09-research", "/research/", "Research"), ("10-resources", "/resources/", "Resource library"),
    ("11-resource-guide", "/resources/what-is-agentic-ai/", "Guide: What is agentic AI?"),
    ("12-glossary", "/resources/glossary/", "Glossary"), ("13-insights", "/insights/", "Insights"),
    ("14-insight-article", "/insights/introducing-autonuity/", "Article: Introducing AUTONUITY"),
    ("15-technology", "/technology/", "Technology"), ("16-workshops", "/workshops/", "Workshops"),
    ("17-workshop-seniors", "/workshops/seniors/", "Workshop: Outsmarting AI Scams"), ("18-check", "/check/", "Free scam check"),
    ("19-community", "/community/", "Community"), ("20-events", "/community/events/", "Virtual events"),
    ("21-newsletter", "/community/newsletter/", "Newsletter"), ("22-contact", "/contact/", "Contact"),
    ("23-academy-start", "/academy/start/", "Academy: start learning"),
    ("24-academy-kids", "/academy/programmes/kids/", "Academy: North Star Kids"),
    ("25-academy-senior", "/academy/programmes/senior/", "Academy: North Star Senior"),
    ("26-academy-lesson", "/academy/learn/#p=junior&u=junior-m1-l1", "Academy: a Junior lesson, explored without saving"),
    ("27-academy-verify", "/academy/verify/?id=NSA-Z5KY-Q7P5-K3FW", "Academy: checking a test certificate"),
    ("28-academy-portal", "/academy/institutions/portal/", "Academy: the institutions portal"),
    ("29-academy-privacy", "/academy/privacy/", "Academy: privacy"),
    ("30-academy-enrolment", "/academy/enrolment/?programme=foundations", "Academy: enrolment and fees (test mode)"),
    ("31-academy-sponsor", "/academy/sponsor/", "Academy: sponsor learners (test mode)"),
    ("32-one-moment", "/one-moment/", "One Moment: the chapter page (W5)"),
    ("33-series-article", "/insights/the-same-moment-at-4-and-at-65/", "Article: Making AUTONUITY · 02 (W3)"),
]

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

/// A borderless window may be larger than the screen, so a whole page can be laid out at once.
final class TallWindow: NSWindow {
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect { frameRect }
}

@MainActor
final class Camera: NSObject, WKNavigationDelegate {
    let web: WKWebView
    let window: TallWindow
    private var waiting: CheckedContinuation<Void, Error>?

    init(width: CGFloat, height: CGFloat) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
        window = TallWindow(contentRect: NSRect(x: -30000, y: -30000, width: width, height: height),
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

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        waiting?.resume()
        waiting = nil
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        waiting?.resume(throwing: error)
        waiting = nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        waiting?.resume(throwing: error)
        waiting = nil
    }

    func js(_ body: String) async throws -> Any? {
        try await web.callAsyncJavaScript(body, arguments: [:], in: nil, contentWorld: .page)
    }

    /// Finish scroll-in animations, pause the ambient motion and pin heights that depend on the
    /// window height, so making the window as tall as the page does not stretch the first screen.
    func settle() async throws {
        _ = try await js("""
            // Show the standard design, whatever this Mac's own display settings are: rules for
            // "Increase contrast" and "Reduce transparency" are switched off unless asked for.
            if (\(keepPreferences ? "false" : "true")) {
              for (const sheet of document.styleSheets) {
                for (const rule of [...sheet.cssRules]) {
                  if (rule.media && /prefers-contrast|prefers-reduced-transparency/.test(rule.media.mediaText)) rule.media.mediaText = 'not all';
                }
              }
            }
            // The opening sequence plays once per visit; a capture normally shows the page behind it.
            // With launchAt set, it is kept instead: a copy replaces it, so the page script's timer (which
            // still holds the original) cannot close it, and its animations are frozen at that moment below.
            const launchAt = \(launchAt.map { String($0) } ?? "null");
            const launchScreen = document.querySelector('[data-launch-screen]');
            if (launchAt === null) {
              document.documentElement.classList.remove('is-launching');
              launchScreen?.remove();
            } else if (launchScreen) {
              launchScreen.replaceWith(launchScreen.cloneNode(true));
            }
            await document.fonts.ready;
            document.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager'; });
            document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-in'));
            await new Promise((r) => setTimeout(r, 80));
            for (const a of document.getAnimations()) {
              if (launchAt !== null && a.effect?.target?.closest?.('.launch')) { a.pause(); a.currentTime = launchAt; continue; }
              try { a.finish(); } catch (e) { a.pause(); a.currentTime = 20000; }  // endless motion: a moment when the hues show
            }
            // Pin every minimum height (some use the window height, such as the home page's first
            // screen), so the page keeps its normal layout when the window grows to the page's length.
            for (const el of document.querySelectorAll('body, body *')) {
              const min = getComputedStyle(el).minHeight;
              if (min.endsWith('px') && min !== '0px') el.style.minHeight = min;
            }
            return true;
            """)
    }

    func pageHeight() async throws -> CGFloat {
        let value = try await js("return Math.ceil(document.documentElement.scrollHeight);")
        return CGFloat((value as? NSNumber)?.doubleValue ?? 0)
    }

    func resize(height: CGFloat) {
        let width = web.frame.width
        window.setContentSize(NSSize(width: width, height: height))
        web.frame = NSRect(x: 0, y: 0, width: width, height: height)
    }

    func waitForImages() async throws {
        _ = try await js("""
            const pending = [...document.images].filter((img) => !img.complete);
            await Promise.race([
              Promise.all(pending.map((img) => new Promise((r) => {
                img.addEventListener('load', r, { once: true });
                img.addEventListener('error', r, { once: true });
              }))),
              new Promise((r) => setTimeout(r, 5000)),
            ]);
            for (const a of document.getAnimations()) {
              try { a.finish(); } catch (e) { a.pause(); }
            }
            return pending.length;
            """)
    }

    /// `rect` is in page coordinates, measured from the top (WebKit's view is flipped).
    func snapshot(rect: NSRect) async throws -> NSImage {
        let config = WKSnapshotConfiguration()
        config.rect = rect
        // The window is off screen, so there are no screen updates to wait for: WebKit paints the
        // requested area directly.
        config.afterScreenUpdates = false
        return try await withCheckedThrowingContinuation { (c: CheckedContinuation<NSImage, Error>) in
            web.takeSnapshot(with: config) { image, error in
                if let image = image { c.resume(returning: image) } else { c.resume(throwing: error ?? Failure("empty snapshot")) }
            }
        }
    }
}

func write(_ image: NSImage, pixelWidth: Int, pixelHeight: Int, to url: URL, quality: Double = 0.84) throws {
    var rect = CGRect(origin: .zero, size: image.size)
    guard let source = image.cgImage(forProposedRect: &rect, context: nil, hints: nil),
          let space = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(data: nil, width: pixelWidth, height: pixelHeight, bitsPerComponent: 8, bytesPerRow: 0,
                              space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { throw Failure("could not prepare the image") }
    ctx.interpolationQuality = .high
    ctx.draw(source, in: CGRect(x: 0, y: 0, width: pixelWidth, height: pixelHeight))
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    let type = url.pathExtension.lowercased() == "png" ? UTType.png : UTType.jpeg
    guard let output = ctx.makeImage(),
          let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)
    else { throw Failure("could not write \(url.path)") }
    let options = type == .jpeg ? [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary : nil
    CGImageDestinationAddImage(dest, output, options)
    guard CGImageDestinationFinalize(dest) else { throw Failure("could not write \(url.path)") }
}

/// The free check's phone card (generator/check.py, card_page): the development page drawn at the card's size, saved
/// as a one-page PDF, then read back with PDFKit, as a reader would, before anything is written. The card's words must
/// all be in the file, the page must be the card's size, and the brand fonts must have loaded. Beside the PDF goes its
/// fingerprint, so the build can tell when the card changes in content/check.json and the file has not been made again.
@MainActor
func saveCard() async throws {
    let path = "/_card/phone-card.html"
    guard let address = URL(string: base + path) else { throw Failure("bad address \(path)") }
    let probe = Camera(width: 360, height: 504)
    defer {
        probe.web.stopLoading()
        probe.web.navigationDelegate = nil
        probe.window.orderOut(nil)
        probe.window.contentView = nil
    }
    step("load \(path)")
    try await probe.load(address)
    try await probe.waitForImages()
    let raw = try await probe.js("""
        await document.fonts.ready;
        const body = document.body, card = document.querySelector('.pc-card');
        if (!card) throw new Error('the card page has no .pc-card: is this a development build?');
        const fonts = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
        const broken = [...document.images].filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.src);
        return JSON.stringify({ card: body.dataset.card, width: +body.dataset.width, height: +body.dataset.height,
          title: document.title, lines: JSON.parse(document.getElementById('pc-lines').textContent),
          overflow: card.scrollHeight > card.clientHeight + 0.5 || card.scrollWidth > card.clientWidth + 0.5,
          fonts, broken });
        """) as? String
    guard let json = raw?.data(using: .utf8), let info = try JSONSerialization.jsonObject(with: json) as? [String: Any],
          let fingerprint = info["card"] as? String, !fingerprint.isEmpty,
          let width = (info["width"] as? NSNumber)?.doubleValue, let height = (info["height"] as? NSNumber)?.doubleValue,
          let lines = info["lines"] as? [String] else { throw Failure("the card page did not describe itself") }
    if info["overflow"] as? Bool == true { throw Failure("the card's words do not fit on the card: shorten them or change the layout") }
    if let broken = info["broken"] as? [String], !broken.isEmpty { throw Failure("images did not load: \(broken.joined(separator: ", "))") }
    let fonts = info["fonts"] as? [String] ?? []
    for family in ["DM Sans", "Archivo"] where !fonts.contains(family) { throw Failure("the font \(family) did not load") }
    probe.resize(height: CGFloat(height))
    step("make the PDF")
    let config = WKPDFConfiguration()
    config.rect = CGRect(x: 0, y: 0, width: width, height: height)
    let made: Data = try await withCheckedThrowingContinuation { (c: CheckedContinuation<Data, Error>) in
        probe.web.createPDF(configuration: config) { result in c.resume(with: result) }
    }
    guard let doc = PDFDocument(data: made) else { throw Failure("WebKit's PDF could not be read back") }
    var attributes = doc.documentAttributes ?? [:]
    attributes[PDFDocumentAttribute.titleAttribute] = info["title"] as? String ?? "AUTONUITY phone card"
    attributes[PDFDocumentAttribute.authorAttribute] = "AUTONUITY"
    attributes[PDFDocumentAttribute.creatorAttribute] = "swift tools/snapshot.swift card"
    doc.documentAttributes = attributes
    guard let out = doc.dataRepresentation(), let check = PDFDocument(data: out) else { throw Failure("the PDF could not be written") }
    step("read the PDF back")
    guard check.pageCount == 1, let page = check.page(at: 0) else { throw Failure("the PDF must have one page; it has \(check.pageCount)") }
    let box = page.bounds(for: .mediaBox)
    if abs(box.width - width) > 0.5 || abs(box.height - height) > 0.5 {
        throw Failure("the PDF's page is \(box.width) × \(box.height) points, not \(width) × \(height)")
    }
    let squash = { (s: String) -> String in s.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ") }
    let text = squash(page.string ?? "")
    let missing = lines.filter { !text.contains(squash($0)) }
    if !missing.isEmpty { throw Failure("the PDF's text is missing: \(missing.joined(separator: " | ")); it reads: \(text)") }
    let pdfURL = root.appendingPathComponent("static/downloads/autonuity-phone-card.pdf")
    try FileManager.default.createDirectory(at: pdfURL.deletingLastPathComponent(), withIntermediateDirectories: true)
    try out.write(to: pdfURL, options: .atomic)
    let digest = SHA256.hash(data: out).map { String(format: "%02x", $0) }.joined()
    let lock: [String: Any] = ["card": fingerprint, "sha256": digest, "made": ISO8601DateFormatter().string(from: Date()),
                               "by": "swift tools/snapshot.swift card", "points": [width, height], "pages": 1]
    let lockData = try JSONSerialization.data(withJSONObject: lock, options: [.prettyPrinted, .sortedKeys])
    try lockData.write(to: pdfURL.deletingPathExtension().appendingPathExtension("lock.json"), options: .atomic)
    print("card: \(pdfURL.path) · \(out.count) bytes · \(Int(width)) × \(Int(height)) points · fingerprint \(fingerprint)")
}

/// A page as the browser prints it: WebKit's own print operation, on US Letter with half-inch margins, saved as a PDF.
/// Used to check a printable version (the free check's situations, then its answers on a page of their own).
@MainActor
func printPage(_ path: String, to url: URL) async throws {
    guard let address = URL(string: base + path) else { throw Failure("bad address \(path)") }
    let camera = Camera(width: 816, height: 1056)
    defer {
        camera.web.stopLoading()
        camera.web.navigationDelegate = nil
        camera.window.orderOut(nil)
        camera.window.contentView = nil
    }
    step("load \(path)")
    try await camera.load(address)
    try await camera.settle()
    try await camera.waitForImages()
    let info = NSPrintInfo()
    info.paperSize = NSSize(width: 612, height: 792)
    info.topMargin = 36
    info.bottomMargin = 36
    info.leftMargin = 36
    info.rightMargin = 36
    info.jobDisposition = .save
    info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = url
    let op = camera.web.printOperation(with: info)
    op.showsPrintPanel = false
    op.showsProgressPanel = false
    op.view?.frame = NSRect(x: 0, y: 0, width: 816, height: 1056)
    step("print to \(url.lastPathComponent)")
    let done: Bool = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
        op.runModal(for: camera.window, delegate: PrintDone.shared, didRun: #selector(PrintDone.printOperationDidRun(_:success:contextInfo:)),
                    contextInfo: Unmanaged.passRetained(PrintDone.Box(c)).toOpaque())
    }
    if !done { throw Failure("the print operation did not finish") }
    guard let doc = PDFDocument(url: url) else { throw Failure("the printed PDF could not be read back") }
    print("print: \(url.path) · \(doc.pageCount) page(s)")
    for i in 0..<doc.pageCount {
        let text = (doc.page(at: i)?.string ?? "").components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
        print("  page \(i + 1): \(text.prefix(160))\(text.count > 160 ? "…" : "")")
    }
}

final class PrintDone: NSObject {
    static let shared = PrintDone()
    final class Box { let c: CheckedContinuation<Bool, Never>; init(_ c: CheckedContinuation<Bool, Never>) { self.c = c } }
    @objc func printOperationDidRun(_ op: NSPrintOperation, success: Bool, contextInfo: UnsafeMutableRawPointer?) {
        guard let contextInfo else { return }
        Unmanaged<Box>.fromOpaque(contextInfo).takeRetainedValue().c.resume(returning: success)
    }
}

/// `section`: a CSS selector for one part of the page to capture whole, cut from the full-length layout.
@MainActor
func capture(_ path: String, width: CGFloat, viewport: CGFloat, scale: CGFloat, fullPage: Bool, section: String? = nil,
             to url: URL) async throws {
    guard let address = URL(string: base + path) else { throw Failure("bad address \(path)") }
    let fullLength = fullPage || section != nil
    let camera = Camera(width: width, height: viewport)
    // Tear the page down completely: a hidden window that still holds its web view keeps the page's WebKit process
    // and its full-length layout alive, and over a long run (the previews make some 60 captures) WebKit then fails
    // or stops answering.
    defer {
        camera.web.stopLoading()
        camera.web.navigationDelegate = nil
        camera.window.orderOut(nil)
        camera.window.contentView = nil
    }
    step("load \(path) at \(Int(width)) px")
    try await camera.load(address)
    step("settle")
    try await camera.settle()
    if let clicks = clickSelectors {
        step("click \(clicks)")
        // Each click is followed by a pause long enough for the page's own transitions (the globe turns in under 2.5 s).
        _ = try await camera.js("""
            for (const selector of \(jsString(clicks)).split('|')) {
              const el = document.querySelector(selector.trim());
              if (!el) throw new Error('CLICK: nothing on the page matches ' + selector);
              el.click();
              await new Promise((r) => setTimeout(r, 2600));
            }
            return true;
            """)
        try await camera.settle()
    }
    if !fullLength, let at = atSelector {
        step("scroll to \(at)")
        _ = try await camera.js("""
            const el = document.querySelector(\(jsString(at)));
            if (!el) throw new Error('AT: nothing on the page matches ' + \(jsString(at)));
            const header = document.querySelector('.site-header');
            window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (header ? header.offsetHeight : 0) - 20, behavior: 'instant' });
            // WebKit's snapshots leave out the header's blurred background, which lets the text behind it show
            // through: give it the near-solid look it has in a browser, without the blur.
            if (header) {
              header.classList.add('is-scrolled');
              header.style.setProperty('-webkit-backdrop-filter', 'none');
              header.style.setProperty('backdrop-filter', 'none');
              header.style.setProperty('background', 'rgb(3, 12, 26)');
            }
            await new Promise((r) => setTimeout(r, 400));
            for (const a of document.getAnimations()) { try { a.finish(); } catch (e) { a.pause(); } }
            return true;
            """)
    }
    var height = viewport
    if fullLength {
        height = min(max(try await camera.pageHeight(), viewport), maxHeight)
        step("resize to \(Int(height)) px")
        camera.resize(height: height)
        try await Task.sleep(nanoseconds: 350_000_000)
        step("wait for images")
        try await camera.waitForImages()
    }
    try await Task.sleep(nanoseconds: 250_000_000)
    var rect = NSRect(x: 0, y: 0, width: width, height: height)
    if let section = section {
        // The part's own box with a little of the page around it. The window is as tall as the page, so nothing is
        // scrolled and the header stays at the top of the page, away from the part.
        step("measure \(section)")
        let value = try await camera.js("""
            const el = document.querySelector(\(jsString(section)));
            if (!el) throw new Error('SECTION: nothing on the page matches ' + \(jsString(section)));
            const box = el.getBoundingClientRect();
            return [box.top + window.scrollY, box.bottom + window.scrollY];
            """)
        guard let edges = (value as? [NSNumber])?.map({ CGFloat($0.doubleValue) }), edges.count == 2, edges[1] > edges[0]
        else { throw Failure("SECTION: \(section) has no size on \(path)") }
        guard edges[1] <= height else {
            throw Failure("SECTION: \(section) ends \(Int(edges[1])) px down \(path), past the \(Int(maxHeight)) px a capture can hold")
        }
        let top = max(0, (edges[0] - 24).rounded(.down)), bottom = min(height, (edges[1] + 24).rounded(.up))
        rect = NSRect(x: 0, y: top, width: width, height: bottom - top)
    }
    step("snapshot")
    let image = try await camera.snapshot(rect: rect)
    step("write")
    try write(image, pixelWidth: Int(width * scale), pixelHeight: Int(rect.height * scale), to: url)
    let what = section.map { "\(path) \($0)" } ?? path
    print("  ✓ \(what) → \(url.path.replacingOccurrences(of: root.path + "/", with: "")) (\(Int(width))×\(Int(rect.height)))")
}

/// previews/index.html: every capture on one page, opened straight from the folder (no server needed).
func writeGallery() throws {
    func esc(_ t: String) -> String {
        t.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: "\"", with: "&quot;")
    }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_CA")
    formatter.dateFormat = "MMMM d, yyyy"
    let today = formatter.string(from: Date())
    // AUTONUITY Academy's certificates (previews/certificates/): renders of certificate PDFs that the local Academy made
    // for fictional learners in testing (docs/19, 19.9), drawn by Apple's PDFKit. They are copied there by hand.
    let certDir = root.appendingPathComponent("previews/certificates")
    let certViews: [(file: String, caption: String)] = [
        ("kids", "North Star Kids · Certificate of Completion"),
        ("junior", "North Star Junior · Certificate of Completion"),
        ("youth", "North Star Youth · Certificate of Achievement"),
        ("foundations", "North Star Foundations · Certificate of Achievement"),
        ("professional", "North Star Professional · Certificate of Achievement"),
        ("senior", "North Star Senior · Certificate of Completion, supported route"),
    ].filter { FileManager.default.fileExists(atPath: certDir.appendingPathComponent("\($0.file).jpg").path) }
    let certFigures = certViews.map { c in
        "    <figure><a href=\"certificates/\(c.file).jpg\"><img src=\"certificates/\(c.file).jpg\" alt=\"\(esc(c.caption)), a test certificate for a fictional learner\" loading=\"lazy\"></a><figcaption>\(esc(c.caption))</figcaption></figure>"
    }.joined(separator: "\n")
    let certSection = certViews.isEmpty ? "" : """
      <section id="certificates"><h2>AUTONUITY Academy certificates <small>one per programme</small></h2>
        <p class="section-note">Each is a certificate PDF that the local Academy made for a fictional learner during testing
          (docs/19, 19.9), drawn by Apple's own PDF framework. Every one says PRIVATE PREVIEW, and the founder's signature
          line stays blank until an approved signature file exists. Some were later corrected or revoked to test those
          functions.</p>
        <div class="og certs">
    \(certFigures)
        </div></section>
    """
    let nav = previewPages.map { "<a href=\"#\($0.0)\">\(esc($0.2))</a>" }.joined()
        + (certViews.isEmpty ? "" : "<a href=\"#certificates\">Academy certificates</a>")
        + "<a href=\"#opening\">Opening sequence</a><a href=\"#more-contrast\">More contrast</a><a href=\"#social\">Social cards</a>"
    let sections = previewPages.map { (name, path, title) in
        """
          <section id="\(name)"><h2>\(esc(title)) <small>\(esc(path))</small></h2><div class="page">
            <figure><a href="desktop/\(name).jpg"><img src="desktop/\(name).jpg" alt="\(esc(title)) at desktop width" loading="lazy"></a><figcaption>Desktop · 1440 px</figcaption></figure>
            <figure><a href="mobile/\(name).jpg"><img src="mobile/\(name).jpg" alt="\(esc(title)) at phone width" loading="lazy"></a><figcaption>Phone · 390 px</figcaption></figure>
          </div></section>
        """
    }.joined(separator: "\n")
    let ogDir = root.appendingPathComponent("static/img/og")
    let cards = ((try? FileManager.default.contentsOfDirectory(atPath: ogDir.path)) ?? []).filter { $0.hasSuffix(".jpg") }.sorted()
    let og = cards.map { file -> String in
        let label = file.replacingOccurrences(of: ".jpg", with: "").capitalized
        return "    <figure><a href=\"../static/img/og/\(file)\"><img src=\"../static/img/og/\(file)\" alt=\"\(esc(label)) sharing card\" loading=\"lazy\"></a><figcaption>\(esc(label))</figcaption></figure>"
    }.joined(separator: "\n")
    let html = """
    <!DOCTYPE html>
    <html lang="en-CA">
    <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>Previews · AUTONUITY website prototype</title>
    <link rel="icon" href="../static/icons/favicon-32.png">
    <style>
      :root { --navy: #091E30; --blue: #80D4F7; --white: #E0F8FF; --deep: #010819; --line: rgba(128, 212, 247, .22); --muted: rgba(224, 248, 255, .78); }
      * { box-sizing: border-box; }
      body { margin: 0; font: 400 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--white);
             background: linear-gradient(168deg, var(--deep), var(--navy) 45%, #0d2a44) fixed; }
      header, main, footer { max-width: 1280px; margin: 0 auto; padding: 0 28px; }
      header { padding-top: 48px; padding-bottom: 12px; display: grid; grid-template-columns: auto 1fr; gap: 20px; align-items: center; }
      header img { width: 56px; height: 56px; border-radius: 10px; box-shadow: 0 0 0 1px var(--line); }
      h1 { margin: 0; font-size: clamp(26px, 3.4vw, 40px); line-height: 1.1; letter-spacing: -.02em; font-weight: 400; }
      .lede { grid-column: 1 / -1; max-width: 76ch; color: var(--muted); margin: 8px 0 0; }
      .note { grid-column: 1 / -1; margin: 4px 0 0; padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; color: var(--muted); font-size: 14px; }
      nav { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
      nav a { padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; color: var(--white); text-decoration: none; font-size: 14px; }
      nav a:hover, nav a:focus-visible { border-color: var(--blue); outline: none; }
      h2 { margin: 48px 0 6px; font-size: 22px; font-weight: 500; }
      h2 small { color: var(--muted); font-weight: 400; font-size: 14px; margin-left: 8px; }
      h3 { margin: 30px 0 4px; font-size: 17px; font-weight: 500; }
      p.section-note { margin: 0; max-width: 76ch; color: var(--muted); font-size: 14px; }
      .page { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 1fr); gap: 18px; margin-top: 14px; }
      figure { margin: 0; }
      figure a { display: block; border: 1px solid var(--line); border-radius: 14px; overflow: hidden; background: #020b18; }
      figure a:hover, figure a:focus-visible { border-color: var(--blue); outline: none; }
      figure img { display: block; width: 100%; height: 460px; object-fit: cover; object-position: top; }
      .page.whole figure img { height: auto; max-height: 820px; object-fit: cover; object-position: top; }
      figcaption { margin-top: 8px; font-size: 13px; color: var(--muted); }
      .og { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 18px; margin-top: 14px; }
      .og img { height: auto; aspect-ratio: 1200 / 630; }
      .og.certs img { aspect-ratio: 792 / 612; }
      footer { padding-top: 40px; padding-bottom: 60px; color: var(--muted); font-size: 14px; }
      code { font: 13px/1.4 ui-monospace, Menlo, monospace; color: var(--blue); }
      @media (max-width: 760px) { .page { grid-template-columns: 1fr 1fr; } figure img { height: 300px; } }
    </style>
    </head>
    <body>
    <header>
      <img src="../static/img/brand/north-star-96.png" alt="The North Star symbol">
      <h1>Website prototype previews</h1>
      <p class="lede">Captures of the proposed autonuity.ai:
        full-length captures of \(previewPages.count) key pages, at desktop width (1440 pixels) and phone width (390 pixels,
        shown at twice the resolution, as on a phone). Select any image to open it at full size.</p>
      <p class="note">Captured from the local development build on \(today). Drafts are shown and labelled, and the gold bar
        at the top of each page marks the prototype: none of this content is published or public, and the website stays
        private until you authorize its launch, targeted for January 2027. A still image cannot show
        the motion: the background is captured at one moment and scroll-in animations are shown finished. The home page's
        opening sequence has its own section below. To capture again: start <code>python3 serve.py</code>, then run
        <code>swift tools/snapshot.swift previews</code>.</p>
      <nav aria-label="Pages">\(nav)</nav>
    </header>
    <main>
    \(sections)
    \(certSection)
      <section id="opening"><h2>Opening sequence <small>/ first home-page visit in a browser session</small></h2>
        <p class="section-note">The North Star symbol illuminates for about three seconds: a halo glows behind it, a ring is drawn
          around it (never on it) and the mission appears beneath. A click or any key skips it, and it never plays when motion is
          off or a device asks for reduced motion. Captured 2.2 seconds in.</p>
        <div class="page">
        <figure><a href="opening/home-desktop.jpg"><img src="opening/home-desktop.jpg" alt="The opening sequence at desktop width" loading="lazy"></a><figcaption>Desktop · 1440 px</figcaption></figure>
        <figure><a href="opening/home-mobile.jpg"><img src="opening/home-mobile.jpg" alt="The opening sequence at phone width" loading="lazy"></a><figcaption>Phone · 390 px</figcaption></figure>
      </div></section>
      <section id="more-contrast"><h2>With more contrast <small>/ as this Mac shows it</small></h2>
        <p class="section-note">When a device asks for more contrast or less transparency (on a Mac: System Settings, Accessibility, Display),
          the site keeps its colours but quietens the background, makes panels solid and strengthens text. This Mac has those settings on,
          so your own browser shows this version; the captures above show the standard design most visitors see.</p>
        <div class="page">
        <figure><a href="more-contrast/home-desktop.jpg"><img src="more-contrast/home-desktop.jpg" alt="Home page with more contrast at desktop width" loading="lazy"></a><figcaption>Desktop · 1440 px</figcaption></figure>
        <figure><a href="more-contrast/home-mobile.jpg"><img src="more-contrast/home-mobile.jpg" alt="Home page with more contrast at phone width" loading="lazy"></a><figcaption>Phone · 390 px</figcaption></figure>
      </div></section>
      <section id="social"><h2>Social sharing cards <small>1200 × 630, used when a page is shared</small></h2><div class="og">
    \(og)
      </div></section>
    </main>
    <footer>
      <p>The live prototype has every page, the moving background, working search, filters and forms: run <code>python3 serve.py</code>
        in the project folder and open http://127.0.0.1:4173. See START_HERE.md.</p>
    </footer>
    </body>
    </html>

    """
    try html.write(to: root.appendingPathComponent("previews/index.html"), atomically: true, encoding: .utf8)
    print("  ✓ previews/index.html")
}

/// The pages `previews` captures in each fresh process.
let pagesPerPart = 10

/// One part of `previews`, run in a process of its own: ten of the pages from the given index ("0", "10", ...), or the
/// special views ("views").
@MainActor
func previewsPart(_ part: String) async throws {
    if let first = Int(part) {
        for (name, path, _) in previewPages.dropFirst(first).prefix(pagesPerPart) {
            try await capture(path, width: 1440, viewport: 900, scale: 1, fullPage: true,
                              to: root.appendingPathComponent("previews/desktop/\(name).jpg"))
            try await capture(path, width: 390, viewport: 844, scale: 2, fullPage: true,
                              to: root.appendingPathComponent("previews/mobile/\(name).jpg"))
        }
        return
    }
    guard part == "views" else { throw Failure("PREVIEWS_PART: \(part) is not a part of the previews") }
    // What a visitor sees when their device asks for more contrast and less transparency
    keepPreferences = true
    try await capture("/", width: 1440, viewport: 900, scale: 1, fullPage: false,
                      to: root.appendingPathComponent("previews/more-contrast/home-desktop.jpg"))
    try await capture("/", width: 390, viewport: 844, scale: 2, fullPage: false,
                      to: root.appendingPathComponent("previews/more-contrast/home-mobile.jpg"))
    keepPreferences = false
    // The opening sequence, 2.2 seconds in: halo, ring and wordmark fully lit, just before it fades
    launchAt = 2200
    try await capture("/", width: 1440, viewport: 900, scale: 1, fullPage: false,
                      to: root.appendingPathComponent("previews/opening/home-desktop.jpg"))
    try await capture("/", width: 390, viewport: 844, scale: 2, fullPage: false,
                      to: root.appendingPathComponent("previews/opening/home-mobile.jpg"))
    launchAt = nil
}

/// Runs one part of `previews` in a fresh process of this tool, which has its own watchdog, and waits for it.
@MainActor
func runPart(_ part: String) async throws {
    let child = Process()
    child.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    child.arguments = ["swift", root.appendingPathComponent("tools/snapshot.swift").path, "previews"]
    child.currentDirectoryURL = root
    var environment = ProcessInfo.processInfo.environment
    environment["PREVIEWS_PART"] = part
    child.environment = environment
    try child.run()
    while child.isRunning {
        step("previews, part \(part)")
        try await Task.sleep(nanoseconds: 500_000_000)
    }
    guard child.terminationStatus == 0 else {
        throw Failure("the previews stopped in part \(part) (exit \(child.terminationStatus))")
    }
}

@MainActor
func run(_ args: [String]) async throws {
    switch args.first {
    case "previews":
        if let part = ProcessInfo.processInfo.environment["PREVIEWS_PART"] {
            try await previewsPart(part)
            return
        }
        for folder in ["previews/desktop", "previews/mobile", "previews/more-contrast", "previews/opening"] {
            try? FileManager.default.removeItem(at: root.appendingPathComponent(folder))
        }
        // WebKit wears down over a long run in one process: on Dec 13, 2026 a run of some 80 captures stopped at the
        // 64th twice, a page that captured on its own. So each part runs in a fresh process of this tool: ten pages
        // at a time, then the special views.
        var parts = stride(from: 0, to: previewPages.count, by: pagesPerPart).map { String($0) }
        parts.append("views")
        for part in parts { try await runPart(part) }
        try writeGallery()
    case "gallery":
        try writeGallery()
    case "og":
        let data = try Data(contentsOf: root.appendingPathComponent("content/site.json"))
        guard let site = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cards = site["og_cards"] as? [String: Any] else { throw Failure("og_cards missing in site.json") }
        for key in cards.keys.sorted() {
            try await capture("/_og/\(key).html", width: 1200, viewport: 630, scale: 1, fullPage: false,
                              to: root.appendingPathComponent("static/img/og/\(key).jpg"))
        }
    case "card":
        try await saveCard()
    case "print" where args.count >= 3:
        try await printPage(args[1], to: URL(fileURLWithPath: args[2]))
    case "page" where args.count >= 3:
        let width = CGFloat(Double(args.count > 3 ? args[3] : "1440") ?? 1440)
        try await capture(args[1], width: width, viewport: viewportHeight ?? (width < 700 ? 844 : 900), scale: width < 700 ? 2 : 1,
                          fullPage: true, section: sectionSelector, to: URL(fileURLWithPath: args[2]))
    case "screen" where args.count >= 3:
        let width = CGFloat(Double(args.count > 3 ? args[3] : "1440") ?? 1440)
        try await capture(args[1], width: width, viewport: viewportHeight ?? (width < 700 ? 844 : 900), scale: width < 700 ? 2 : 1,
                          fullPage: false, to: URL(fileURLWithPath: args[2]))
    default:
        throw Failure("usage: swift tools/snapshot.swift previews | gallery | og | card | print /path/ out.pdf | page /path/ out.jpg [width] | screen /path/ out.jpg [width]")
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
// Watchdog: stop with an error rather than wait forever if WebKit stops responding.
Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
    if Date().timeIntervalSince(lastProgress) > 60 {
        FileHandle.standardError.write("snapshot: no progress for 60 seconds; stopping\n".data(using: .utf8)!)
        exit(3)
    }
}
Task { @MainActor in
    do {
        try await run(Array(CommandLine.arguments.dropFirst()))
        exit(0)
    } catch {
        FileHandle.standardError.write("snapshot: \(error)\n".data(using: .utf8)!)
        exit(1)
    }
}
app.run()
