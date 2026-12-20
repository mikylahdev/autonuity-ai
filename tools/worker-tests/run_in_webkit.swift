// Load a test page in WebKit (built into macOS), wait for window.__testsDone, print its results as one JSON line.
//
//   swift tools/worker-tests/run_in_webkit.swift http://127.0.0.1:PORT/harness.html
//
// Used by tools/worker-tests/run.py. Exits 0 when results were returned (run.py decides pass or fail).

import AppKit
import WebKit

@MainActor
final class Runner: NSObject, WKNavigationDelegate {
    let web: WKWebView
    let window: NSWindow
    private var waiting: CheckedContinuation<Void, Error>?

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 900, height: 700), configuration: config)
        window = NSWindow(contentRect: NSRect(x: -30000, y: -30000, width: 900, height: 700),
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
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
Timer.scheduledTimer(withTimeInterval: 120, repeats: false) { _ in
    FileHandle.standardError.write("run_in_webkit: no results after 120 seconds\n".data(using: .utf8)!)
    exit(3)
}
Task { @MainActor in
    guard CommandLine.arguments.count > 1, let url = URL(string: CommandLine.arguments[1]) else {
        FileHandle.standardError.write("usage: swift run_in_webkit.swift <url>\n".data(using: .utf8)!)
        exit(2)
    }
    let runner = Runner()
    do {
        try await runner.load(url)
        // Module scripts run after load; wait for the promise the test page publishes.
        var results: Any?
        for _ in 0..<200 {
            let ready = try await runner.web.callAsyncJavaScript("return typeof window.__testsDone !== 'undefined'", arguments: [:], in: nil, contentWorld: .page)
            if (ready as? Bool) == true { break }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        results = try await runner.web.callAsyncJavaScript("return JSON.stringify(await window.__testsDone)", arguments: [:], in: nil, contentWorld: .page)
        print(results as? String ?? "[]")
        exit(0)
    } catch {
        FileHandle.standardError.write("run_in_webkit: \(error)\n".data(using: .utf8)!)
        exit(2)
    }
}
app.run()
