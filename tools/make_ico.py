#!/usr/bin/env python3
"""Pack PNG files into a multi-size favicon.ico (PNG-in-ICO, standard library only).

The PNGs must already be exact derivatives of the official app icon, made by
tools/app_icon_assets.sh (before Dec 18, 2026: of the North Star symbol, by
tools/brand_assets.sh). This script only packages them; it never changes a pixel.

Usage: python3 tools/make_ico.py OUT.ico IN-16.png IN-32.png IN-48.png
"""
from __future__ import annotations

import struct
import sys
from pathlib import Path


def png_size(data: bytes) -> tuple[int, int]:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG file")
    width, height = struct.unpack(">II", data[16:24])
    return width, height


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        print(__doc__)
        return 2
    out = Path(argv[1])
    images = [Path(p).read_bytes() for p in argv[2:]]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = b""
    for data in images:
        w, h = png_size(data)
        if w > 256 or h > 256:
            raise ValueError("ICO entries must be 256 px or smaller")
        entries += struct.pack(
            "<BBBBHHII", w % 256, h % 256, 0, 0, 1, 32, len(data), offset
        )
        offset += len(data)
    out.write_bytes(header + entries + b"".join(images))
    print(f"wrote {out} ({out.stat().st_size} bytes, {len(images)} sizes)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
