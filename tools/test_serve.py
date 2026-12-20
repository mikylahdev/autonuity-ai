#!/usr/bin/env python3
"""Tests for serve.py's byte ranges (Fri Dec 18, 2026). Nothing to install, nothing leaves this computer.

  python3 tools/test_serve.py           run them all
  python3 tools/test_serve.py -v        one line per test

Safari and the other WebKit browsers load a video only from a server that answers byte ranges (Apple's AVFoundation
refuses one that does not, with error -11850), so the local prototype answers them as a static host does: the home
page's moving landscape (docs/38). These tests start serve.py's handler on a free port, reading the built dist/
(nothing is written), and check:
  - one range: 206 with the exact bytes, Content-Range and Content-Length; from a point to the end; the last N bytes;
  - a range that starts past the end: 416 with "bytes */size";
  - the forms it leaves to the whole response (several ranges, other units, no numbers) and no range at all: 200 with
    the whole file, as before;
  - pages and missing files answer as before.
"""
from __future__ import annotations

import http.client
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))

VIDEO = "/static/video/midnight-calm-portrait-hevc.mp4"


class Ranges(unittest.TestCase):
    """serve.py's handler on a free port, reading the built dist/."""

    @classmethod
    def setUpClass(cls) -> None:
        import serve

        class Quiet(serve.Handler):
            def log_message(self, fmt: str, *args: Any) -> None:
                pass

        cls.file = serve.DIST / VIDEO.lstrip("/")
        if not cls.file.is_file():
            raise unittest.SkipTest(f"build the site first: {VIDEO} is not in dist/")
        cls.data = cls.file.read_bytes()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.host = f"127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def get(self, path: str, rng: Optional[str] = None) -> Tuple[int, Dict[str, str], bytes]:
        conn = http.client.HTTPConnection(self.host, timeout=30)
        try:
            conn.request("GET", path, headers={"Range": rng} if rng else {})
            response = conn.getresponse()
            return response.status, {k.lower(): v for k, v in response.getheaders()}, response.read()
        finally:
            conn.close()

    def test_one_range_answers_206_with_the_exact_bytes(self) -> None:
        size = len(self.data)
        for rng, start, end in (("bytes=0-1", 0, 1), ("bytes=1000-1999", 1000, 1999), (f"bytes={size - 10}-", size - 10, size - 1),
                                ("bytes=-100", size - 100, size - 1), (f"bytes=5-{size + 50}", 5, size - 1)):
            with self.subTest(rng=rng):
                status, headers, body = self.get(VIDEO + "?v=0123456789", rng)
                self.assertEqual(status, 206)
                self.assertEqual(headers["content-range"], f"bytes {start}-{end}/{size}")
                self.assertEqual(headers["content-length"], str(end - start + 1))
                self.assertEqual(headers["content-type"], "video/mp4")
                self.assertEqual(headers["accept-ranges"], "bytes")
                self.assertEqual(body, self.data[start:end + 1])
                self.assertIn("content-security-policy", headers, "the site's own headers come too")

    def test_a_range_past_the_end_answers_416(self) -> None:
        size = len(self.data)
        for rng in (f"bytes={size}-", f"bytes={size + 99}-{size + 200}", "bytes=-0"):
            with self.subTest(rng=rng):
                status, headers, body = self.get(VIDEO, rng)
                self.assertEqual(status, 416)
                self.assertEqual(headers["content-range"], f"bytes */{size}")
                self.assertEqual(body, b"")

    def test_other_forms_and_no_range_answer_with_the_whole_file(self) -> None:
        for rng in (None, "bytes=0-1,5-6", "items=0-1", "bytes=a-b", "bytes=-", "bytes=9-3"):
            with self.subTest(rng=rng):
                status, headers, body = self.get(VIDEO, rng)
                if rng == "bytes=9-3":
                    self.assertEqual(status, 416, "a range that ends before it starts cannot be met")
                    continue
                self.assertEqual(status, 200)
                self.assertNotIn("content-range", headers)
                self.assertEqual(body, self.data)

    def test_pages_and_missing_files_answer_as_before(self) -> None:
        status, _, body = self.get("/", "bytes=0-15")
        self.assertEqual(status, 200)
        self.assertTrue(body.startswith(b"<!DOCTYPE html>"))
        status, _, _ = self.get("/static/video/not-here.mp4", "bytes=0-1")
        self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main()
