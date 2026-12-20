#!/usr/bin/env python3
"""Answer a person's request about the early interest registry (the Global Summit's list, closed when the summit
was retired on Dec 15, 2026; docs/28): show what it holds for an email
address, or withdraw their consent and delete their details. For the live registry it prints the commands and runs
nothing: you run them yourself, in your own Terminal, signed in to Cloudflare (docs/09-deployment-runbook.md,
"Requests about the registry").

  python3 tools/registry_request.py show person@example.com
  python3 tools/registry_request.py withdraw person@example.com                 a written request (the default)
  python3 tools/registry_request.py withdraw person@example.com --how provider  an unsubscribe in the email provider
  add --local to apply it to the local prototype's registry (data/registry.sqlite3) instead, to practise

The address never appears in the commands, only its fingerprint (SHA-256 of the trimmed, lower-case address), the
same one the registry stores. So Terminal's history keeps no addresses. Withdrawing is safe to repeat: it changes
only entries that are still active, and logs the withdrawal once.
"""
from __future__ import annotations

import argparse
import re
import sqlite3
import sys
from pathlib import Path
from typing import List

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from generator import forms as formlib  # noqa: E402
from generator import registry as reglib  # noqa: E402

LOCAL_DB = ROOT / "data" / "registry.sqlite3"
HOW = {"written": "written request", "provider": "email provider unsubscribe"}
FINGERPRINT = re.compile(r"^[0-9a-f]{64}\Z")
TIME = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\Z")
PATH_LINE = ('export PATH="$HOME/.autonuity-website-tools/node/bin:'
             '$HOME/.autonuity-website-tools/wrangler/node_modules/.bin:$PATH"')


def show_sql(key: str) -> List[str]:
    assert FINGERPRINT.match(key)
    return [f"SELECT ref, created_at, first_name, last_name, email, country, affiliation, interest, page, review, "
            f"withdrawn_at FROM registry WHERE email_key = '{key}' ORDER BY created_at",
            f"SELECT ref, event, at, method FROM consent_log WHERE email_key = '{key}' ORDER BY id"]


def withdraw_sql(key: str, at: str, how: str) -> str:
    """Log the withdrawal first, then delete the details, so the record of it is never the part that is missing.
    The values are checked before they are written into the statement, so nothing else can be."""
    assert FINGERPRINT.match(key) and TIME.match(at) and how in HOW.values()
    return (f"INSERT INTO consent_log (ref, email_key, event, at, consent_hash, method, page) "
            f"SELECT ref, email_key, 'withdrawn', '{at}', NULL, '{how}', NULL FROM registry "
            f"WHERE email_key = '{key}' AND withdrawn_at IS NULL ORDER BY created_at DESC LIMIT 1; "
            f"UPDATE registry SET withdrawn_at = '{at}', email = NULL, first_name = NULL, last_name = NULL, "
            f"country = NULL, affiliation = NULL, interest = NULL WHERE email_key = '{key}' AND withdrawn_at IS NULL")


def remote(sql: str) -> str:
    return f'wrangler d1 execute REGISTRY --remote --command "{sql}"'


def main() -> int:
    parser = argparse.ArgumentParser(description="Show or withdraw an address in the Early Interest Registry.")
    parser.add_argument("action", choices=["show", "withdraw"])
    parser.add_argument("email")
    parser.add_argument("--how", choices=sorted(HOW), default="written",
                        help="written: a request by email or letter (default); provider: an unsubscribe in the email provider")
    parser.add_argument("--local", action="store_true", help="apply it to the local prototype's registry instead")
    args = parser.parse_args()

    address = args.email.strip()
    if not formlib.EMAIL.match(address):
        raise SystemExit("That doesn't look like an email address. Nothing was done.")
    key = reglib.email_fingerprint(address)

    if args.local:
        if not LOCAL_DB.exists():
            raise SystemExit("There is no local registry yet (data/registry.sqlite3). Nothing was done.")
        conn = reglib.connect(LOCAL_DB)
        try:
            if args.action == "withdraw":  # in one transaction: both statements, or neither
                conn.executescript(f"BEGIN; {withdraw_sql(key, reglib.now(), HOW[args.how])}; COMMIT;")
            for sql in show_sql(key):
                rows = [dict(r) for r in conn.execute(sql)]
                print("\n".join(str(r) for r in rows) or "(nothing)")
        finally:
            conn.close()
        return 0

    print(f"Fingerprint of the address: {key}\nThe address itself is in none of the commands below.\n")
    print("In Terminal, from the website folder, with Wrangler signed in (docs/09-deployment-runbook.md, steps 1 and 4):")
    print(f'   cd "{ROOT}"')
    print(f"   {PATH_LINE}\n")
    print("What the registry holds for this address (changes nothing):")
    for sql in show_sql(key):
        print(f"   {remote(sql)}")
    if args.action == "withdraw":
        print(f"\nWithdraw consent and delete the details ({HOW[args.how]}). This changes the live registry:")
        print(f"   {remote(withdraw_sql(key, reglib.now(), HOW[args.how]))}")
        print("\nThen run the first command again: every entry should show a withdrawn_at time and no details.")
        print("If the first command shows nothing, the registry holds nothing for this address: nothing to withdraw.")
        print("Remove the address from the email provider's list too, if it is there. CASL allows at most 10 business "
              "days; the privacy notice promises a reply within 30 days.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
