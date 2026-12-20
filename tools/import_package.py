#!/usr/bin/env python3
"""Bring a content package from the private Headquarters into this website project, for review.

  python3 tools/import_package.py /path/to/package             check the package; writes nothing
  python3 tools/import_package.py /path/to/package --apply     copy it in, marked "review"
  python3 tools/import_package.py /path/to/package --apply --replace   also overwrite items with the same id

The Headquarters never writes into this project and this project never reads the Headquarters. A
person exports a package folder from the HQ, then runs this command. Imported items are always
marked "review"; nothing is published until the founder approves it (tools/approve.py) and a
production build is made.

A package is one folder:

  package.json   {"package": 1, "id": "2027-01-oversight-explainer",
                  "items": [{"type": "resource", "file": "approval-fatigue.md"}],
                  "images": ["img/approval-flow.png"]}
  approval-fatigue.md   Markdown with JSON front matter, like the files in content/resources/
  img/approval-flow.png optional; referenced in the Markdown as ![What it shows](img/approval-flow.png)

Safety rules:
  - only Markdown (.md), JPEG and PNG files; no SVG, HTML, scripts, PDFs or archives; no links or hidden files;
  - lowercase names of letters, numbers and hyphens, inside the package folder only;
  - at most 40 files, 200 KB per Markdown file and 5 MB per image;
  - images must really be JPEG or PNG; their metadata (EXIF, XMP, IPTC, text chunks, which can hold a
    location, device or name) is removed and a clean copy is written;
  - every item is set to status "review", whatever the package says, and approvals.json is never touched;
  - text is checked by the build's publication-safety rules; anything private (secrets, private paths,
    family, legal or financial details) stops the import completely.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from generator.checks import PRIVATE, Report, lint_text  # noqa: E402
from generator.util import parse_front_matter  # noqa: E402

CONTENT = ROOT / "content"
IMAGES = ROOT / "static" / "img" / "content"
DEST = {"resource": "resources", "insight": "insights", "publication": "publications"}
NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
MAX_FILES, MAX_MD, MAX_IMAGE = 40, 200 * 1024, 5 * 1024 * 1024
PRIVATE_MESSAGES = {message for _, message in PRIVATE}


class Problem(Exception):
    pass


# ------------------------------------------------------------------ image cleaning
def clean_jpeg(data: bytes) -> bytes:
    """Copy a JPEG, keeping only what is needed to show it: JFIF header, colour profile, Adobe colour
    transform and the image itself. EXIF (APP1), XMP, IPTC (APP13), other APPn segments and comments go."""
    if data[:2] != b"\xff\xd8":
        raise Problem("not a JPEG file")
    out, i = bytearray(b"\xff\xd8"), 2
    while i + 4 <= len(data):
        if data[i] != 0xFF:
            raise Problem("damaged JPEG")
        marker = data[i + 1]
        if marker == 0xFF:  # padding
            i += 1
            continue
        if marker == 0xDA:  # start of image data: copy the rest as it is
            out += data[i:]
            return bytes(out)
        if marker == 0xD9:
            break
        if 0xD0 <= marker <= 0xD7 or marker == 0x01:
            out += data[i:i + 2]
            i += 2
            continue
        length = int.from_bytes(data[i + 2:i + 4], "big")
        segment = data[i:i + 2 + length]
        payload = segment[4:]
        keep = True
        if 0xE0 <= marker <= 0xEF:
            keep = ((marker == 0xE0 and payload[:4] in (b"JFIF", b"JFXX"))
                    or (marker == 0xE2 and payload[:12] == b"ICC_PROFILE\x00")
                    or (marker == 0xEE and payload[:5] == b"Adobe"))
        elif marker == 0xFE:  # comment
            keep = False
        if keep:
            out += segment
        i += 2 + length
    raise Problem("JPEG has no image data")


def clean_png(data: bytes) -> bytes:
    """Copy a PNG without its text, EXIF and timestamp chunks."""
    signature = b"\x89PNG\r\n\x1a\n"
    if not data.startswith(signature):
        raise Problem("not a PNG file")
    drop = {b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"tIME"}
    out, i = bytearray(signature), 8
    while i + 12 <= len(data):
        length = int.from_bytes(data[i:i + 4], "big")
        kind = data[i + 4:i + 8]
        chunk = data[i:i + 12 + length]
        if len(chunk) < 12 + length:
            raise Problem("damaged PNG")
        if kind not in drop:
            out += chunk
        i += 12 + length
        if kind == b"IEND":
            return bytes(out)
    raise Problem("PNG has no end marker")


# ------------------------------------------------------------------ package checks
def safe_file(package: Path, name: str, suffixes: Tuple[str, ...]) -> Path:
    parts = name.split("/")
    if len(parts) > 2 or (len(parts) == 2 and parts[0] != "img"):
        raise Problem(f"{name}: files go at the top of the package, or in img/ for images")
    stem, dot, ext = parts[-1].rpartition(".")
    if not dot or f".{ext}" not in suffixes or not NAME.match(stem):
        raise Problem(f"{name}: allowed names are lowercase letters, numbers and hyphens, ending {' or '.join(suffixes)}")
    path = package / name
    if path.is_symlink() or not path.is_file():
        raise Problem(f"{name}: not a regular file in the package")
    if package.resolve() not in path.resolve().parents:
        raise Problem(f"{name}: outside the package folder")
    return path


def check_text(where: str, text: str) -> Tuple[List[str], List[str]]:
    report = Report()
    lint_text(where, text, report)
    private = [e for e in report.errors if any(f": {m}:" in e for m in PRIVATE_MESSAGES)]
    other = [e for e in report.errors if e not in private] + report.warnings
    return private, other


def taxonomy() -> Dict[str, set]:
    tax = json.loads((CONTENT / "taxonomy.json").read_text(encoding="utf-8"))
    return {key: {e["id"] for e in tax[key]} for key in ("topics", "levels", "formats", "evidence", "insight_types")}


def check_item(kind: str, meta: Dict[str, Any], stem: str, tax: Dict[str, set]) -> List[str]:
    issues = []
    if meta.get("id") != stem:
        issues.append(f'"id" must be "{stem}", the file name')
    for key in ("title", "summary"):
        if not str(meta.get(key, "")).strip():
            issues.append(f'"{key}" is missing')
    if kind == "resource":
        for key, group in (("topic", "topics"), ("level", "levels"), ("format", "formats"), ("evidence", "evidence")):
            if meta.get(key) not in tax[group]:
                issues.append(f'"{key}" must be one of: {", ".join(sorted(tax[group]))}')
    if kind == "insight" and meta.get("type") not in tax["insight_types"]:
        issues.append(f'"type" must be one of: {", ".join(sorted(tax["insight_types"]))}')
    if kind in ("insight", "publication") and meta.get("evidence") not in tax["evidence"]:
        issues.append(f'"evidence" must be one of: {", ".join(sorted(tax["evidence"]))}')
    for src in meta.get("sources", []):
        if not str(src.get("url", "")).startswith("https://"):
            issues.append(f"source “{src.get('title')}” needs an https:// link")
    return issues


def plan(package: Path, replace: bool) -> Tuple[List[Tuple[Path, bytes]], List[str]]:
    """Check everything first; return the files to write and the notes to show."""
    manifest_path = package / "package.json"
    if not manifest_path.is_file():
        raise Problem("package.json is missing")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("package") != 1:
        raise Problem('package.json must say "package": 1')
    pid = str(manifest.get("id", ""))
    if not NAME.match(pid):
        raise Problem('package.json needs an "id" of lowercase letters, numbers and hyphens')
    listed = {"package.json"} | {i.get("file", "") for i in manifest.get("items", [])} | set(manifest.get("images", []))
    present = {str(p.relative_to(package)) for p in package.rglob("*") if p.is_file() or p.is_symlink()}
    extra = sorted(present - listed)
    if extra:
        raise Problem(f"files not listed in package.json (nothing is imported unlisted): {', '.join(extra)}")
    if len(present) > MAX_FILES:
        raise Problem(f"more than {MAX_FILES} files")

    writes: List[Tuple[Path, bytes]] = []
    notes: List[str] = []
    image_urls: Dict[str, str] = {}
    for name in manifest.get("images", []):
        path = safe_file(package, name, (".jpg", ".jpeg", ".png"))
        data = path.read_bytes()
        if len(data) > MAX_IMAGE:
            raise Problem(f"{name}: larger than 5 MB")
        cleaned = clean_png(data) if name.endswith(".png") else clean_jpeg(data)
        target = IMAGES / pid / Path(name).name
        image_urls[name] = "/static/img/content/" + pid + "/" + Path(name).name
        writes.append((target, cleaned))
        notes.append(f"image  {name}: {len(data) - len(cleaned)} bytes of metadata removed")

    tax = taxonomy()
    stop: List[str] = []
    for entry in manifest.get("items", []):
        kind, name = entry.get("type"), entry.get("file", "")
        if kind not in DEST:
            raise Problem(f"{name}: type must be resource, insight or publication")
        path = safe_file(package, name, (".md",))
        raw = path.read_bytes()
        if len(raw) > MAX_MD:
            raise Problem(f"{name}: larger than 200 KB")
        text = raw.decode("utf-8")
        meta, body = parse_front_matter(text, name)
        issues = check_item(kind, meta, Path(name).stem, tax)
        if issues:
            raise Problem(f"{name}: " + "; ".join(issues))
        for original, url in image_urls.items():
            body = body.replace(f"]({original})", f"]({url})")
        for key in [k for k in meta if k.startswith("approv")]:
            del meta[key]
        meta["status"] = "review"
        private, other = check_text(name, " ".join([meta.get("title", ""), meta.get("summary", ""), body]))
        stop += private
        notes += [f"check  {o}" for o in other]
        target = CONTENT / DEST[kind] / f"{meta['id']}.md"
        if target.exists() and not replace:
            raise Problem(f"{name}: content/{DEST[kind]}/{target.name} already exists (use --replace to overwrite it)")
        out = "---\n" + json.dumps(meta, indent=2, ensure_ascii=False) + "\n---\n" + body
        writes.append((target, out.encode("utf-8")))
        notes.append(f"item   {name} → content/{DEST[kind]}/{target.name} (status: review)")
    if stop:
        raise Problem("private information found; nothing was imported:\n  " + "\n  ".join(stop))
    return writes, notes


def main() -> int:
    parser = argparse.ArgumentParser(description="Import a content package from the HQ for review.")
    parser.add_argument("package", help="the package folder")
    parser.add_argument("--apply", action="store_true", help="write the files (default: check only)")
    parser.add_argument("--replace", action="store_true", help="overwrite existing items with the same id")
    args = parser.parse_args()
    package = Path(args.package).expanduser()
    if not package.is_dir():
        print(f"{package}: not a folder", file=sys.stderr)
        return 2
    try:
        writes, notes = plan(package, args.replace)
    except (Problem, ValueError, UnicodeDecodeError) as exc:
        print(f"Package refused: {exc}", file=sys.stderr)
        return 1
    for note in notes:
        print("  " + note)
    if not args.apply:
        print(f"\nCheck passed: {len(writes)} file(s) would be imported. Run again with --apply to import them.")
        return 0
    for target, data in writes:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    print(f"\nImported {len(writes)} file(s), marked for review. Preview them with `python3 serve.py`; "
          "the founder approves with tools/approve.py.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
