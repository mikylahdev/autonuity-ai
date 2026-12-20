#!/usr/bin/env python3
"""Export the early interest registry for the Headquarters: the one authorized way to read it. The registry was the
Global Summit's list and closed when the summit was retired on Dec 15, 2026 (docs/28): it holds only entries made
before then. The export's "of" label and file name are unchanged, so the Headquarters reads them as before.

  python3 tools/registry_export.py --local               the local prototype's registry (data/registry.sqlite3)
  python3 tools/registry_export.py --remote              the live registry (the website's Cloudflare D1 database)
  add --summary                                          counts only: no names or addresses, writes nothing
  add --include-flagged                                  also list entries flagged as likely spam, for review

How it keeps the two applications apart
  - The Headquarters never connects to the website, and the website cannot reach the Headquarters. A person runs
    this on an authorized computer, reads the summary, types EXPORT to approve, and carries the file across.
  - Only counts are shown on screen. The file is written to private/exports/ (this user only, never published),
    with a SHA-256 checksum beside it, so the Headquarters can confirm the copy it imports is complete.
  - --remote reads with a Cloudflare API token limited to this database's account. The token is taken from the
    macOS Keychain (service "autonuity-registry-read") or the EAA_REGISTRY_READ_TOKEN environment variable,
    never from a file, and is never printed. Setup: docs/09-deployment-runbook.md.
  - It only reads. Entries flagged as likely spam and people who left the registry are never in the records list;
    the withdrawals list (reference and address fingerprint only) is there so the Headquarters can remove them too.

It refuses to write a file unless a person is typing in Terminal.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))
from generator import registry as reglib  # noqa: E402
from deploy import load_config  # noqa: E402  (the same reading of wrangler.jsonc as uploads use)

LOCAL_DB = ROOT / "data" / "registry.sqlite3"
EXPORTS = ROOT / "private" / "exports"
KEYCHAIN_SERVICE = "autonuity-registry-read"
TOKEN_VARIABLE = "EAA_REGISTRY_READ_TOKEN"
DATABASE_PLACEHOLDER = "SET-AFTER-DATABASE-IS-CREATED"
QUERIES = ("export_active", "export_flagged", "export_withdrawn", "export_wordings", "export_log", "counts")

Rows = Callable[[str], List[Dict[str, Any]]]


def local_rows(path: Path = LOCAL_DB) -> Rows:
    if not path.exists():
        raise SystemExit(f"There is no local registry yet ({path.relative_to(ROOT)}). It closed with the Global Summit (docs/28), so no new entries arrive.")
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)  # read only
    conn.row_factory = sqlite3.Row
    return lambda key: [dict(r) for r in conn.execute(reglib.SQL[key])]


def read_token() -> str:
    token = os.environ.get(TOKEN_VARIABLE, "").strip()
    if token:
        return token
    try:
        found = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
                               capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        found = None
    if found is not None and found.returncode == 0 and found.stdout.strip():
        return found.stdout.strip()
    raise SystemExit(f"No read token: add it to the Keychain as \"{KEYCHAIN_SERVICE}\" (docs/09-deployment-runbook.md) "
                     f"or set {TOKEN_VARIABLE} for this Terminal window only. Nothing was read.")


def remote_rows() -> Rows:
    cfg = load_config()
    account = str(cfg.get("account_id", ""))
    databases = cfg.get("d1_databases") or []
    database = str(databases[0].get("database_id", "")) if len(databases) == 1 else ""
    if len(account) != 32 or not database or database == DATABASE_PLACEHOLDER:
        raise SystemExit("wrangler.jsonc does not name the website's Cloudflare account and registry database yet "
                         "(docs/09-deployment-runbook.md). Nothing was read.")
    token = read_token()
    address = f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}/query"

    def run(key: str) -> List[Dict[str, Any]]:
        request = urllib.request.Request(address, data=json.dumps({"sql": reglib.SQL[key], "params": []}).encode(),
                                         headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                                         method="POST")
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                body = json.load(response)
        except urllib.error.HTTPError as error:
            raise SystemExit(f"Cloudflare refused the request (HTTP {error.code}). Check the token's permissions "
                             "(docs/09-deployment-runbook.md). Nothing was written.") from None
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise SystemExit("Cloudflare could not be reached, or answered unexpectedly. Nothing was written.") from None
        result = body.get("result") if isinstance(body, dict) else None
        if not body.get("success") or not isinstance(result, list) or not result or "results" not in result[0]:
            messages = "; ".join(str(e.get("message", "")) for e in body.get("errors", []) if isinstance(e, dict))
            raise SystemExit(f"Cloudflare did not return the rows ({messages or 'unexpected answer'}). Nothing was written.")
        return list(result[0]["results"])

    return run


# The closed form's areas of interest, as people saw them when they joined (content/forms.json until the Global Summit
# was retired on Dec 15, 2026; docs/28), so entries made before then keep their labels in the export.
CLOSED_FORM_LABELS = {"attendee": "Prospective attendee", "researcher": "Researcher or academic", "speaker": "Potential speaker", "industry": "Industry professional", "entrepreneur": "Entrepreneur", "sponsor": "Potential sponsor or partner", "volunteer": "Volunteer", "general": "General interest"}


def interest_labels() -> Dict[str, str]:
    forms = json.loads((ROOT / "content" / "forms.json").read_text(encoding="utf-8"))
    labels: Dict[str, str] = dict(CLOSED_FORM_LABELS)
    for form in forms["forms"].values():
        if form.get("destination") == "registry":
            for field in form["fields"]:
                if field["name"] == "interest":
                    labels.update({o["value"]: o["label"] for o in field["options"]})
    return labels


def build(rows: Rows, source: str, include_flagged: bool) -> Dict[str, Any]:
    data = reglib.export(rows)
    labels = interest_labels()
    for record in data["records"]:
        record["interest_label"] = labels.get(record.get("interest") or "", record.get("interest"))
    if include_flagged:
        data["flagged_for_review"] = [{k: v for k, v in e.items() if k != "email_key"} | {"email_sha256": e["email_key"]}
                                      for e in rows("export_flagged")]
    created = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    return {
        "export": {
            "of": "AUTONUITY Global Summit: Early Interest Registry",
            "source": source,
            "created_at": created,
            "format": 1,
            "handling": [
                "Personal information. Import it into the Headquarters, then delete this file and any copies.",
                "Before any mailing, send only to the records of the newest export, and remove everyone in withdrawals "
                "(match on email_sha256): they left the registry and must not be emailed again.",
                "Use only for what people agreed to when they joined (consent_wordings). Never share with sponsors or "
                "partners without each person's explicit consent.",
                "Entries in flagged_for_review, if present, were flagged as likely spam: review them before any use.",
            ],
        },
        **data,
    }


def summary(export: Dict[str, Any]) -> List[str]:
    counts = export["counts"]
    lines = [f"Source: {export['export']['source']}",
             f"People on the registry (one record each): {counts['people']}",
             f"Entries, including repeat registrations: {counts['active_entries']}",
             f"Entries of people who left (details already deleted): {counts['withdrawn_entries']}"]
    flagged = sum(int(r["entries"]) for r in counts["by_review"] if r["review"] == "spam" and not int(r["withdrawn"]))
    lines.append(f"Entries flagged as likely spam (never exported as records): {flagged}")
    by_interest: Dict[str, int] = {}
    for record in export["records"]:
        by_interest[record["interest_label"] or "not given"] = by_interest.get(record["interest_label"] or "not given", 0) + 1
    for label, n in sorted(by_interest.items(), key=lambda item: (-item[1], item[0])):
        lines.append(f"  {label}: {n}")
    if export["records"]:
        lines.append(f"Joined between {export['records'][0]['created_at'][:10]} and {export['records'][-1]['created_at'][:10]}")
    return lines


def write(export: Dict[str, Any]) -> Path:
    EXPORTS.mkdir(parents=True, exist_ok=True)
    os.chmod(EXPORTS, 0o700)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = EXPORTS / f"summit-registry-{stamp}.json"
    payload = (json.dumps(export, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(payload)
    digest = hashlib.sha256(payload).hexdigest()
    checksum = path.with_name(path.name + ".sha256")
    fd = os.open(checksum, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as fh:
        fh.write(f"{digest}  {path.name}\n")
    return path


def main() -> int:
    parser = argparse.ArgumentParser(description="Export the early interest registry (closed with the Global Summit) for the Headquarters.")
    where = parser.add_mutually_exclusive_group(required=True)
    where.add_argument("--local", action="store_true", help="the local prototype's registry (data/registry.sqlite3)")
    where.add_argument("--remote", action="store_true", help="the live registry in Cloudflare D1 (read-only token)")
    parser.add_argument("--summary", action="store_true", help="show counts only and write nothing")
    parser.add_argument("--include-flagged", action="store_true", help="also export entries flagged as likely spam, for review")
    args = parser.parse_args()

    if not args.summary and not (sys.stdin.isatty() and sys.stdout.isatty()):
        raise SystemExit("An export must be approved by a person typing in Terminal. Nothing was written.")
    rows = local_rows() if args.local else remote_rows()
    source = ("local prototype (data/registry.sqlite3)" if args.local
              else "Cloudflare D1 database autonuity-website-registry")
    export = build(rows, source, args.include_flagged)
    print("\n".join(summary(export)))
    if args.summary:
        print("\nSummary only: nothing was written.")
        return 0
    print("\nThe file will hold names, email addresses and the other details people gave, for import into the "
          "Headquarters.")
    try:
        answer = input("Type EXPORT to write it to private/exports/, or press Return to stop: ")
    except EOFError:
        answer = ""
    if answer.strip() != "EXPORT":
        print("Stopped: nothing was written.")
        return 1
    path = write(export)
    print(f"Written: {path.relative_to(ROOT)} (readable by this user only)")
    print(f"Checksum: {path.name}.sha256. Import the file into the Headquarters, then delete it.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
