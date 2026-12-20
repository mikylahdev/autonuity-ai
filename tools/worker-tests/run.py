#!/usr/bin/env python3
"""Test the production form handler (worker/) on this computer: no Cloudflare account, no Node.js, nothing sent.

  python3 tools/worker-tests/run.py            run every test in WebKit (Safari's engine) and print the results
  python3 tools/worker-tests/run.py --serve    serve the tests at http://127.0.0.1:4174/harness.html instead,
                                               to run them in another browser (Chrome uses V8, like Cloudflare)

The tests drive worker/index.js, forms.js and registry.js with stand-ins for Cloudflare's email binding, rate
limiter, D1 database, Turnstile and static files (tests.js), and compare the handler's validation with the Python
validator in generator/forms.py on a few hundred generated cases, and the registry's fingerprints and unsubscribe
links with generator/registry.py, so the prototype and production can never disagree. The registry's SQL itself is
tested against SQLite by tools/test_registry.py.
"""
from __future__ import annotations

import argparse
import functools
import json
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Tuple

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT))
from generator import forms as formlib  # noqa: E402
from generator import registry as reglib  # noqa: E402

Case = Tuple[str, Dict[str, Any]]


def valid(form: Dict[str, Any], opt_in: bool = True) -> Dict[str, Any]:
    data: Dict[str, Any] = {"_elapsed": 5000}
    for f in form["fields"]:
        values = [o["value"] for o in f.get("options", [])]
        t = f["type"]
        if t == "email":
            data[f["name"]] = "sam.tester@example.test"
        elif t == "url":
            data[f["name"]] = "https://example.test/work"
        elif t == "textarea":
            data[f["name"]] = "A short note, written for testing."
        elif t in ("select", "radios"):
            data[f["name"]] = values[0]
        elif t == "checkboxes":
            data[f["name"]] = values[: max(1, int(f.get("min") or 0))]
        elif t == "consent":
            if f.get("required") or opt_in:
                data[f["name"]] = "yes"
        else:
            data[f["name"]] = "Sam Tester" if f["name"] == "name" else f"Test {f['name']}"
    return data


def cases(form: Dict[str, Any]) -> List[Case]:
    base = valid(form)
    out: List[Case] = [("valid", base), ("valid without opt-ins", valid(form, opt_in=False)), ("empty", {}),
                       ("only timing", {"_elapsed": 5000})]

    def variant(label: str, **changes: Any) -> None:
        data = dict(base)
        for key, value in changes.items():
            if value is ...:
                data.pop(key, None)
            else:
                data[key] = value
        out.append((label, data))

    for f in form["fields"]:
        name, t = f["name"], f["type"]
        values = [o["value"] for o in f.get("options", [])]
        variant(f"{name} missing", **{name: ...})
        variant(f"{name} null", **{name: None})
        variant(f"{name} empty", **{name: ""})
        variant(f"{name} as a number", **{name: 42})
        if t in ("text", "textarea", "email", "url"):
            variant(f"{name} only spaces", **{name: "   "})
            variant(f"{name} too long", **{name: "x" * (int(f.get("max") or 5000) + 1)})
            variant(f"{name} at the limit", **{name: "y" * int(f.get("max") or 5000)})
            variant(f"{name} as a list", **{name: ["first", "second"]})
            variant(f"{name} empty list", **{name: []})
            variant(f"{name} padded", **{name: "  padded value \r\n"})
            variant(f"{name} emoji at the limit", **{name: "🙂" * (int(f.get("max") or 5000) // 2)})
            variant(f"{name} emoji over the limit", **{name: "🙂" * (int(f.get("max") or 5000) // 2 + 1)})
        if t == "textarea":
            variant(f"{name} with Windows line breaks", **{name: "line one\r\nline two"})
        if t == "email":
            for bad in ("not-an-email", "a@b", "sam@example.test\nBcc: x@example.test", "<sam@example.test>",
                        "two@example.test, three@example.test", "sam@exa mple.test", "sam@@example.test"):
                variant(f"{name} = {bad!r}", **{name: bad})
            variant(f"{name} upper case", **{name: "SAM@EXAMPLE.TEST"})
        if t == "url":
            for bad in ("example.test", "ftp://example.test", "https://nodot", "https://exa mple.test", "javascript:alert(1)"):
                variant(f"{name} = {bad!r}", **{name: bad})
            variant(f"{name} http", **{name: "http://example.test/a?b=c"})
        if t == "select":
            variant(f"{name} not an option", **{name: "something-else"})
        if t == "radios":
            variant(f"{name} not an option", **{name: "something-else"})
            if len(values) > 1:
                variant(f"{name} two choices", **{name: values[:2]})
            variant(f"{name} as a one-item list", **{name: values[:1]})
        if t == "checkboxes":
            variant(f"{name} as a single string", **{name: values[0]})
            variant(f"{name} with an unknown value", **{name: values[:1] + ["unknown"]})
            variant(f"{name} all options", **{name: values})
            variant(f"{name} with empty strings", **{name: ["", values[0], ""]})
        if t == "consent":
            for answer in ("on", "TRUE", "1", "no", "false", "0", True, False, "yes please"):
                variant(f"{name} = {answer!r}", **{name: answer})
    # spam signals
    for label, value in (("timing 100 ms", 100), ("timing 2499 ms", 2499), ("timing 2500 ms", 2500), ("timing as text", "3000"),
                         ("timing malformed", "soon"), ("timing empty text", ""), ("timing true", True), ("timing null", None)):
        variant(label, _elapsed=value)
    variant("no timing field", _elapsed=...)
    variant("honeypot filled", website="https://spam.example")
    variant("honeypot spaces only", website="   ")
    variant("honeypot null", website=None)
    variant("five links", _links=" ".join(f"https://x{i}.example" for i in range(5)))
    variant("six links", _links=" ".join(f"http://x{i}.example" for i in range(6)))
    return out


def vectors() -> List[Dict[str, Any]]:
    definitions = json.loads((ROOT / "content" / "forms.json").read_text(encoding="utf-8"))
    result = []
    for form_id, form in definitions["forms"].items():
        for label, data in cases(form):
            clean, errors = formlib.validate(form, json.loads(json.dumps(data)))
            result.append({"form": form_id, "label": label, "data": data, "clean": clean, "errors": errors,
                           "spam": formlib.spam_signals(json.loads(json.dumps(data)))})
    return result


def registry_vectors() -> Dict[str, Any]:
    """What the Python registry makes, for the Worker to match: unsubscribe tokens, address fingerprints and the
    fingerprint of the consent wording."""
    legacy = json.loads((HERE.parent / "fixtures" / "legacy-registry-form.json").read_text(encoding="utf-8"))
    secrets = ["test-unsubscribe-key", "a much longer secret, with spaces and accents: éàü ✓", "x"]
    refs = ["EAA-ABCDEF", "EAA-234567", "EAA-ZZZZZZ"]
    emails = ["sam.tester@example.test", "  Sam.Tester@EXAMPLE.test ", "émile@example.test", "a+b@example.test"]
    wording = reglib.plain(legacy["consent_text"])  # the closed form's stand-in (docs/28)
    return {
        "tokens": [{"secret": s, "ref": r, "token": reglib.unsubscribe_token(s, r)} for s in secrets for r in refs],
        "fingerprints": [{"email": e, "key": reglib.email_fingerprint(e)} for e in emails],
        "wording": {"text": wording, "hash": reglib.sha256(wording)},
    }


def prepare(folder: Path) -> None:
    schema_file = ROOT / "worker" / "_schema.json"
    if not schema_file.exists():
        raise SystemExit("worker/_schema.json is missing: run  python3 build.py  first")
    (folder / "worker").mkdir(parents=True)
    for name in ("index.js", "forms.js", "registry.js", "shared.js", "enquiries.js", "enquiries_hq.js"):
        shutil.copy2(ROOT / "worker" / name, folder / "worker" / name)
    # Browsers cannot import JSON as a module the way Wrangler does, so each JSON file gets a JavaScript twin.
    for name in ("_schema", "registry_sql", "retired", "enquiry_rules"):
        data = json.loads((ROOT / "worker" / f"{name}.json").read_text(encoding="utf-8"))
        (folder / "worker" / f"{name}.js").write_text("export default " + json.dumps(data, ensure_ascii=False) + ";\n",
                                                      encoding="utf-8")
    import_map = json.dumps({"imports": {"/worker/_schema.json": "/worker/_schema.js",
                                         "/worker/registry_sql.json": "/worker/registry_sql.js",
                                         "/worker/retired.json": "/worker/retired.js",
                                         "/worker/enquiry_rules.json": "/worker/enquiry_rules.js"}})
    legacy = json.loads((HERE.parent / "fixtures" / "legacy-registry-form.json").read_text(encoding="utf-8"))
    (folder / "legacy_registry_form.js").write_text("export default " + json.dumps(legacy, ensure_ascii=False) + ";\n",
                                                    encoding="utf-8")
    harness = (HERE / "harness.html").read_text(encoding="utf-8").replace("__IMPORT_MAP__", import_map)
    (folder / "harness.html").write_text(harness, encoding="utf-8")
    shutil.copy2(HERE / "tests.js", folder / "tests.js")
    (folder / "vectors.json").write_text(json.dumps(vectors(), ensure_ascii=False), encoding="utf-8")
    (folder / "registry_vectors.json").write_text(json.dumps(registry_vectors(), ensure_ascii=False), encoding="utf-8")


class QuietHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json"}

    def log_message(self, *args: Any) -> None:
        pass

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> int:
    parser = argparse.ArgumentParser(description="Test the production form handler locally.")
    parser.add_argument("--serve", action="store_true", help="serve the tests for another browser instead of running them")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="eaa-worker-tests-") as tmp:
        folder = Path(tmp)
        prepare(folder)
        server = ThreadingHTTPServer(("127.0.0.1", 4174 if args.serve else 0),
                                     functools.partial(QuietHandler, directory=str(folder)))
        url = f"http://127.0.0.1:{server.server_address[1]}/harness.html"
        if args.serve:
            print(f"Serving the tests at {url}  (Ctrl+C to stop)")
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
            return 0
        threading.Thread(target=server.serve_forever, daemon=True).start()
        result = subprocess.run(["swift", str(HERE / "run_in_webkit.swift"), url], text=True, stdout=subprocess.PIPE)
        server.shutdown()
        try:
            results = json.loads(result.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError):
            print(result.stdout)
            print("The WebKit runner did not return results.", file=sys.stderr)
            return 2
    if not results:
        print("No tests ran: the test page did not load. Run with --serve and open it in a browser to see the error.")
        return 2
    failed = [r for r in results if not r["ok"]]
    for r in results:
        print(("  PASS  " if r["ok"] else "  FAIL  ") + r["name"])
        if not r["ok"]:
            print("        " + r["error"].replace("\n", "\n        "))
    print(f"\n{len(results) - len(failed)} of {len(results)} passed in WebKit (JavaScriptCore).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
