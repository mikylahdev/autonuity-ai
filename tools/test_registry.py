#!/usr/bin/env python3
"""Tests for the early interest registry on the Python side. Nothing to install, and nothing leaves this computer:
every database and export is a temporary file, deleted when the tests finish.

The registry was the Global Summit's list. It closed when the summit was retired on Dec 15, 2026 (docs/28): no site
form records into it, and the build refuses one that would. People already on it can still leave, and the export and
request tools still work, so these tests make fictional entries with a stand-in for the closed form
(tools/fixtures/legacy-registry-form.json) and test leaving, the links, the export and the request tool with them.

  python3 tools/test_registry.py           run them all
  python3 tools/test_registry.py -v        one line per test

What they cover
  - generator/registry.py against SQLite, with the migrations (worker/migrations/) and the statements
    (worker/registry_sql.json) that production runs in Cloudflare D1. They check that an entry is stored with its
    consent record, all or nothing, and that likely spam is flagged. They also cover leaving the registry,
    unsubscribe links, address fingerprints and the export for the Headquarters.
  - serve.py, the local prototype, over HTTP: a form that names the closed registry is refused (410) and records
    nothing; the unsubscribe pages; and what happens when the registry cannot be opened.
  - tools/registry_export.py: what it shows, what it writes and when it refuses.
  - tools/registry_request.py: the commands it prints for a person's request work, and never hold the address.
  - tools/deploy.py: the registry database's settings, and the check before an upload that its secret and tables
    are in place (with a stand-in for Wrangler, so nothing is contacted).
The Worker's side (worker/registry.js) is tested in tools/worker-tests/, which also checks that both sides make the
same unsubscribe links and fingerprints.
"""
from __future__ import annotations

import contextlib
import copy
import hashlib
import html
import http.client
import io
import json
import os
import re
import sqlite3
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from unittest import mock
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))
from generator import forms as formlib  # noqa: E402
from generator import registry as reglib  # noqa: E402

SITE_FORMS = json.loads((ROOT / "content" / "forms.json").read_text(encoding="utf-8"))
LEGACY = json.loads((HERE / "fixtures" / "legacy-registry-form.json").read_text(encoding="utf-8"))
FORM_ID = LEGACY["form_id"]
FORM = LEGACY["form"]
# The site's forms with the stand-in for the closed form added, as the registry's own functions expect them.
FORMS = {**SITE_FORMS, "forms": {**SITE_FORMS["forms"], FORM_ID: FORM},
         "consent_texts": {**SITE_FORMS["consent_texts"], "legacy": LEGACY["consent_text"]}}
TEXTS = FORMS["registry"]
PAGE = "/former-interest-form/"  # the page an entry was made on, before the registry closed (fictional)
SECRET = "test-unsubscribe-key"
PERSON = {"first_name": "Sam", "last_name": "Tester", "email": "sam.tester@example.test", "country": "Canada",
          "affiliation": "Test Lab", "interest": "researcher", "consent": "yes"}
PERSONAL = ("Tester", "sam.tester@example.test", "Test Lab")  # what must never reach a log or a summary
ALL_FIELDS = ("email", "first_name", "last_name", "country", "affiliation", "interest")


def cleaned(**changes: Any) -> Dict[str, Any]:
    """An entry as the form validator passes it on."""
    clean, errors = formlib.validate(FORM, {**PERSON, **changes})
    assert not errors, errors
    return clean


def wording() -> str:
    consent = next(f for f in FORM["fields"] if f["type"] == "consent")
    return reglib.plain(FORMS["consent_texts"][consent["text"]])


class TempFolder(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory(prefix="registry-test-")
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name)


# ---------------------------------------------------------------- storage (generator/registry.py)
class Storage(TempFolder):
    def setUp(self) -> None:
        super().setUp()
        self.path = self.tmp / "registry.sqlite3"
        self.conn = reglib.connect(self.path)
        self.addCleanup(self.conn.close)

    def record(self, flagged: bool = False, at: Optional[str] = None, **changes: Any) -> Dict[str, Any]:
        return reglib.record(self.conn, FORMS, FORM_ID, cleaned(**changes), secret=SECRET, page=PAGE,
                             flagged=flagged, at=at)

    def rows(self, sql: str, *args: Any) -> List[Dict[str, Any]]:
        return [dict(r) for r in self.conn.execute(sql, args)]

    def count(self, table: str) -> int:
        return int(self.conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])

    def test_the_tables_are_made_once_and_tracked_as_wrangler_tracks_them(self) -> None:
        tables = {r["name"] for r in self.rows("SELECT name FROM sqlite_master WHERE type = 'table'")}
        self.assertLessEqual({"registry", "consent_wordings", "consent_log", "d1_migrations"}, tables)
        self.assertEqual(reglib.migrate(self.conn), [])
        self.assertEqual([r["name"] for r in self.rows("SELECT name FROM d1_migrations ORDER BY id")],
                         sorted(p.name for p in reglib.MIGRATIONS.glob("*.sql")))

    def test_the_file_is_readable_by_this_user_only(self) -> None:
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        os.chmod(self.path, 0o644)
        reglib.connect(self.path).close()
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600, "opening it again puts the permissions back")

    def test_every_statement_fits_the_tables(self) -> None:
        for key, sql in reglib.SQL.items():
            count = max((int(n) for n in re.findall(r"\?(\d+)", sql)), default=0)
            with self.subTest(statement=key):
                self.conn.execute("EXPLAIN " + sql, [None] * count)

    def test_an_entry_is_stored_with_its_consent_record(self) -> None:
        entry = self.record()
        ref = entry["reference"]
        self.assertRegex(ref, reglib.REFERENCE)
        self.assertEqual(entry["unsubscribe"], reglib.unsubscribe_link(SECRET, ref))
        self.assertFalse(entry["flagged"])
        row = self.rows("SELECT * FROM registry")[0]
        self.assertEqual(row, {"ref": ref, "created_at": entry["recorded"], "email": PERSON["email"],
                               "email_key": reglib.email_fingerprint(PERSON["email"]), "first_name": "Sam",
                               "last_name": "Tester", "country": "Canada", "affiliation": "Test Lab",
                               "interest": "researcher", "consent_hash": reglib.sha256(wording()), "page": PAGE,
                               "review": "ok", "withdrawn_at": None})
        self.assertRegex(row["created_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        self.assertEqual(self.rows("SELECT * FROM consent_wordings"),
                         [{"hash": row["consent_hash"], "wording": wording(), "first_used": row["created_at"]}])
        self.assertNotIn("**", wording())
        self.assertEqual(self.rows("SELECT ref, email_key, event, at, consent_hash, method, page FROM consent_log"),
                         [{"ref": ref, "email_key": row["email_key"], "event": "given", "at": row["created_at"],
                           "consent_hash": row["consent_hash"], "method": "web form", "page": PAGE}])

    def test_the_consent_wording_is_kept_once_however_many_join(self) -> None:
        first = self.record()
        self.record(email="someone.else@example.test")
        self.assertEqual(self.rows("SELECT first_used FROM consent_wordings"), [{"first_used": first["recorded"]}])
        self.assertEqual(self.count("consent_log"), 2)

    def test_optional_fields_left_blank_are_stored_as_empty(self) -> None:
        self.record(country="", affiliation="   ")
        self.assertEqual(self.rows("SELECT country, affiliation FROM registry"), [{"country": None, "affiliation": None}])

    def test_likely_spam_is_kept_for_review_and_never_exported_as_a_record(self) -> None:
        entry = self.record(flagged=True)
        self.assertTrue(entry["flagged"])
        self.assertEqual(self.rows("SELECT review FROM registry"), [{"review": "spam"}])
        self.assertEqual(reglib.export(lambda key: reglib.rows(self.conn, key))["records"], [])
        self.assertEqual([r["ref"] for r in reglib.rows(self.conn, "export_flagged")], [entry["reference"]])

    def test_the_tables_refuse_values_outside_their_rules(self) -> None:
        ref = self.record()["reference"]
        refused = {
            "review is ok or spam": ("UPDATE registry SET review = 'maybe'", ()),
            "consent is given or withdrawn": ("INSERT INTO consent_log (ref, email_key, event, at, method) "
                                              "VALUES ('EAA-AAAAAA', 'k', 'sold', 't', 'm')", ()),
            "one entry per reference": (reglib.SQL["add_entry"], (ref, "t", "e", "k", None, None, None, None, None, "h", None, "ok")),
            "every entry has its address fingerprint": (reglib.SQL["add_entry"], ("EAA-BBBBBB", "t", "e", None, None, None,
                                                                                   None, None, None, "h", None, "ok")),
            "every entry has its consent wording": (reglib.SQL["add_entry"], ("EAA-CCCCCC", "t", "e", "k", None, None,
                                                                               None, None, None, None, None, "ok")),
        }
        for rule, (sql, args) in refused.items():
            with self.subTest(rule=rule), self.assertRaises(sqlite3.IntegrityError):
                with self.conn:
                    self.conn.execute(sql, args)
        self.assertEqual(self.count("registry"), 1)

    def test_a_failed_write_keeps_nothing(self) -> None:
        self.conn.execute("CREATE TRIGGER refuse BEFORE INSERT ON consent_log BEGIN SELECT RAISE(ABORT, 'simulated failure'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.record()
        self.assertEqual([self.count("registry"), self.count("consent_wordings"), self.count("consent_log")], [0, 0, 0])

    def test_a_reference_already_in_use_is_replaced_by_a_new_one(self) -> None:
        taken = self.record()["reference"]
        offered = iter([taken, "EAA-FRESH2"])
        with mock.patch.object(reglib, "new_reference", lambda: next(offered)):
            self.assertEqual(self.record(email="someone.else@example.test")["reference"], "EAA-FRESH2")
        with mock.patch.object(reglib, "new_reference", lambda: taken), self.assertRaises(sqlite3.IntegrityError):
            self.record(email="third@example.test")  # three tries, then it stops rather than overwrite
        self.assertEqual(self.count("registry"), 2)

    def test_leaving_deletes_the_details_keeps_the_fingerprint_and_is_logged_once(self) -> None:
        entry = self.record()
        when = "2031-10-01T12:00:00.000Z"
        self.assertEqual(reglib.withdraw(self.conn, entry["reference"], "unsubscribe page", at=when), "done")
        row = self.rows("SELECT * FROM registry")[0]
        self.assertEqual({k: row[k] for k in ALL_FIELDS}, dict.fromkeys(ALL_FIELDS))
        self.assertEqual((row["withdrawn_at"], row["email_key"]), (when, reglib.email_fingerprint(PERSON["email"])))
        self.assertEqual(reglib.withdraw(self.conn, entry["reference"], "unsubscribe page"), "done", "a second time")
        self.assertEqual(self.rows("SELECT event, at, method, consent_hash, page FROM consent_log ORDER BY id")[1:],
                         [{"event": "withdrawn", "at": when, "method": "unsubscribe page", "consent_hash": None, "page": None}])
        self.assertEqual(reglib.withdraw(self.conn, "EAA-ZZZZZZ", "unsubscribe page"), "missing")

    def test_leaving_covers_every_entry_for_the_address_whatever_its_capitals(self) -> None:
        first = self.record()
        self.record(email="  SAM.Tester@Example.TEST ")
        self.record(email="someone.else@example.test")
        reglib.withdraw(self.conn, first["reference"], "one-click unsubscribe")
        self.assertEqual([r["gone"] for r in self.rows("SELECT withdrawn_at IS NOT NULL AS gone FROM registry ORDER BY rowid")],
                         [1, 1, 0])

    def test_someone_who_left_can_join_again_and_any_old_link_lets_them_leave(self) -> None:
        old = self.record()
        reglib.withdraw(self.conn, old["reference"], "unsubscribe page")
        new = self.record()
        self.assertEqual(self.rows("SELECT ref FROM registry WHERE withdrawn_at IS NULL"), [{"ref": new["reference"]}])
        self.assertEqual(reglib.withdraw(self.conn, old["reference"], "unsubscribe page"), "done")
        self.assertEqual(self.rows("SELECT ref FROM registry WHERE withdrawn_at IS NULL"), [])
        self.assertEqual([r["event"] for r in self.rows("SELECT event FROM consent_log ORDER BY id")],
                         ["given", "withdrawn", "given", "withdrawn"])

    def test_the_export_lists_each_person_once_with_the_withdrawals_and_consent_records(self) -> None:
        self.record(at="2027-01-01T10:00:00.000Z", interest="attendee")
        again = self.record(at="2027-02-01T10:00:00.000Z")  # the same person, later: their latest entry counts
        other = self.record(at="2027-03-01T10:00:00.000Z", email="someone.else@example.test", first_name="Alex")
        gone = self.record(at="2027-04-01T10:00:00.000Z", email="left@example.test")
        spam = self.record(at="2027-05-01T10:00:00.000Z", email="spam@example.test", flagged=True)
        reglib.withdraw(self.conn, gone["reference"], "unsubscribe page", at="2027-04-02T10:00:00.000Z")
        export = reglib.export(lambda key: reglib.rows(self.conn, key))
        self.assertEqual([r["ref"] for r in export["records"]], [again["reference"], other["reference"]])
        record = export["records"][0]
        self.assertEqual((record["email"], record["interest"], record["email_sha256"]),
                         (PERSON["email"], "researcher", reglib.email_fingerprint(PERSON["email"])))
        self.assertNotIn("email_key", record)
        self.assertEqual(export["withdrawals"], [{"ref": gone["reference"], "email_sha256": reglib.email_fingerprint("left@example.test"),
                                                  "withdrawn_at": "2027-04-02T10:00:00.000Z"}])
        self.assertEqual([w["wording"] for w in export["consent_wordings"]], [wording()])
        self.assertEqual([(e["ref"], e["event"]) for e in export["consent_log"]][-2:],
                         [(spam["reference"], "given"), (gone["reference"], "withdrawn")])
        self.assertTrue(all("email_key" not in e and e["email_sha256"] for e in export["consent_log"]))
        self.assertEqual({k: export["counts"][k] for k in ("people", "active_entries", "withdrawn_entries")},
                         {"people": 2, "active_entries": 3, "withdrawn_entries": 1})
        self.assertEqual(export["counts"]["by_review"], [{"review": "ok", "withdrawn": 0, "entries": 3},
                                                        {"review": "ok", "withdrawn": 1, "entries": 1},
                                                        {"review": "spam", "withdrawn": 0, "entries": 1}])


# ---------------------------------------------------------------- links, fingerprints and the form check
class Links(unittest.TestCase):
    def test_a_link_is_signed_for_one_reference_with_one_secret(self) -> None:
        ref = "EAA-ABCDEF"
        token = reglib.unsubscribe_token(SECRET, ref)
        self.assertRegex(token, r"^[A-Za-z0-9_-]{43}\Z")
        self.assertEqual(reglib.unsubscribe_link(SECRET, ref), f"/api/registry/unsubscribe?r={ref}&t={token}")
        self.assertTrue(reglib.token_is_valid(SECRET, ref, token))
        flipped = ("B" if token[0] == "A" else "A") + token[1:]
        refused = [("another-key", ref, token), (SECRET, "EAA-ABCDEG", token), (SECRET, ref, flipped),
                   (SECRET, ref, token[:-1]), (SECRET, ref, token + "A"), (SECRET, ref, token + "="),
                   (SECRET, ref, token[:-1] + "+"), (SECRET, ref, token + "\n"), (SECRET, ref + "\n", token),
                   (SECRET, ref, ""), (SECRET, "eaa-abcdef", token), (SECRET, "EAA-ABCDE1", token), (SECRET, "", token)]
        for secret, reference, given in refused:
            with self.subTest(secret=secret, reference=reference, token=given):
                self.assertFalse(reglib.token_is_valid(secret, reference, given))

    def test_an_address_has_one_fingerprint_whatever_its_capitals_and_spaces(self) -> None:
        self.assertEqual(reglib.email_fingerprint("  Sam.Tester@Example.TEST "),
                         hashlib.sha256(b"sam.tester@example.test").hexdigest())

    def test_the_consent_wording_is_kept_as_plain_text(self) -> None:
        self.assertEqual(reglib.plain("I agree to **the terms** in our [Privacy Notice](/privacy/)."),
                         "I agree to the terms in our Privacy Notice (/privacy/).")

    def test_no_site_form_records_into_the_closed_registry(self) -> None:
        self.assertEqual(reglib.check_form(SITE_FORMS), [])
        self.assertFalse([fid for fid, f in SITE_FORMS["forms"].items() if f.get("destination") == "registry"])

    def test_the_build_refuses_a_form_that_records_into_the_closed_registry(self) -> None:
        problems = reglib.check_form(FORMS)
        self.assertEqual(len(problems), 1, problems)
        self.assertIn("closed when the Global Summit was retired", problems[0])

    def test_the_build_stops_if_the_form_and_the_tables_drift_apart(self) -> None:
        extra = copy.deepcopy(FORMS)
        extra["forms"][FORM_ID]["fields"].append({"name": "phone", "type": "text"})
        self.assertIn("no longer match", " ".join(reglib.check_form(extra)))
        unmarked = copy.deepcopy(FORMS)
        next(f for f in unmarked["forms"][FORM_ID]["fields"] if f["type"] == "consent")["casl"] = False
        self.assertIn("exactly one required consent", " ".join(reglib.check_form(unmarked)))
        untexted = copy.deepcopy(FORMS)
        del untexted["registry"]
        self.assertIn("texts (unsubscribe pages) are missing", " ".join(reglib.check_form(untexted)))


# ---------------------------------------------------------------- the export tool (tools/registry_export.py)
class ExportTool(TempFolder):
    def setUp(self) -> None:
        super().setUp()
        import registry_export
        self.exporter = registry_export
        self.db = self.tmp / "registry.sqlite3"
        conn = reglib.connect(self.db)
        self.entry = reglib.record(conn, FORMS, FORM_ID, cleaned(), secret=SECRET, page=PAGE, flagged=False)
        self.spam = reglib.record(conn, FORMS, FORM_ID, cleaned(email="spam@example.test"), secret=SECRET,
                                  page=PAGE, flagged=True)
        conn.close()

    def build(self, include_flagged: bool = False) -> Dict[str, Any]:
        return self.exporter.build(self.exporter.local_rows(self.db), "test", include_flagged)

    def test_the_summary_shows_counts_and_no_personal_details(self) -> None:
        export = self.build()
        lines = "\n".join(self.exporter.summary(export))
        self.assertIn("People on the registry (one record each): 1", lines)
        self.assertIn("Entries flagged as likely spam (never exported as records): 1", lines)
        for value in PERSONAL:
            self.assertNotIn(value, lines)
        self.assertNotIn("flagged_for_review", export)
        label = next(o["label"] for f in FORM["fields"] if f["name"] == "interest" for o in f["options"] if o["value"] == "researcher")
        self.assertEqual(export["records"][0]["interest_label"], label)

    def test_flagged_entries_are_included_only_when_asked(self) -> None:
        flagged = self.build(include_flagged=True)["flagged_for_review"]
        self.assertEqual([e["ref"] for e in flagged], [self.spam["reference"]])
        self.assertNotIn("email_key", flagged[0])

    def test_the_file_is_private_and_has_a_checksum_beside_it(self) -> None:
        exports = self.tmp / "exports"
        with mock.patch.object(self.exporter, "EXPORTS", exports):
            path = self.exporter.write(self.build())
        self.assertEqual(stat.S_IMODE(exports.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        checksum = path.with_name(path.name + ".sha256")
        self.assertEqual(stat.S_IMODE(checksum.stat().st_mode), 0o600)
        self.assertEqual(checksum.read_text(encoding="ascii"), f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n")
        data = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual((data["export"]["format"], data["records"][0]["ref"]), (1, self.entry["reference"]))

    def run_tool(self, *args: str) -> Tuple[int, str]:
        env = {k: v for k, v in os.environ.items() if k != self.exporter.TOKEN_VARIABLE}
        done = subprocess.run([sys.executable, str(HERE / "registry_export.py"), *args], cwd=ROOT, env=env,
                              stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        return done.returncode, done.stdout + done.stderr

    def test_it_writes_nothing_unless_a_person_is_typing(self) -> None:
        code, output = self.run_tool("--local")
        self.assertNotEqual(code, 0)
        self.assertIn("approved by a person typing in Terminal", output)

    def test_it_reads_nothing_remote_until_the_database_is_named(self) -> None:
        if self.exporter.DATABASE_PLACEHOLDER not in (ROOT / "wrangler.jsonc").read_text(encoding="utf-8"):
            self.skipTest("wrangler.jsonc names a database now: this test would ask the Keychain for a token")
        code, output = self.run_tool("--remote", "--summary")
        self.assertNotEqual(code, 0)
        self.assertIn("does not name the website's Cloudflare account and registry database yet", output)


# ---------------------------------------------------------------- requests about the registry (tools/registry_request.py)
class RequestTool(TempFolder):
    def setUp(self) -> None:
        super().setUp()
        import registry_request
        self.tool = registry_request
        self.conn = reglib.connect(self.tmp / "registry.sqlite3")
        self.addCleanup(self.conn.close)
        self.key = reglib.email_fingerprint(PERSON["email"])

    def record(self, **changes: Any) -> Dict[str, Any]:
        return reglib.record(self.conn, FORMS, FORM_ID, cleaned(**changes), secret=SECRET, page=PAGE, flagged=False)

    def test_the_printed_withdrawal_deletes_every_entry_for_the_address_and_logs_it_once(self) -> None:
        self.record()
        self.record(email="SAM.TESTER@example.test")
        self.record(email="someone.else@example.test")
        at = "2028-03-04T05:06:07.890Z"
        for _ in range(2):  # safe to repeat
            self.conn.executescript(f"BEGIN; {self.tool.withdraw_sql(self.key, at, 'written request')}; COMMIT;")
        rows = [dict(r) for r in self.conn.execute("SELECT * FROM registry ORDER BY rowid")]
        self.assertEqual([r["withdrawn_at"] for r in rows], [at, at, None])
        self.assertEqual([r["email"] for r in rows[:2]], [None, None])
        self.assertEqual([{k: r[k] for k in ALL_FIELDS} for r in rows[:2]], [dict.fromkeys(ALL_FIELDS)] * 2)
        log = [dict(r) for r in self.conn.execute("SELECT email_key, event, at, method FROM consent_log WHERE event = 'withdrawn'")]
        self.assertEqual(log, [{"email_key": self.key, "event": "withdrawn", "at": at, "method": "written request"}])

    def test_the_printed_queries_show_what_is_held(self) -> None:
        entry = self.record()
        entries, events = (list(self.conn.execute(sql)) for sql in self.tool.show_sql(self.key))
        self.assertEqual([e["ref"] for e in entries], [entry["reference"]])
        self.assertEqual([(e["event"], e["method"]) for e in events], [("given", "web form")])

    def test_only_checked_values_reach_a_statement(self) -> None:
        for key, at, how in (("x' OR '1'='1", "2028-03-04T05:06:07.890Z", "written request"),
                             (self.key, "now'); DROP TABLE registry; --", "written request"),
                             (self.key, "2028-03-04T05:06:07.890Z", "anything")):
            with self.subTest(key=key, at=at, how=how), self.assertRaises(AssertionError):
                self.tool.withdraw_sql(key, at, how)

    def run_tool(self, *args: str) -> Tuple[int, str]:
        done = subprocess.run([sys.executable, str(HERE / "registry_request.py"), *args], cwd=ROOT,
                              stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        return done.returncode, done.stdout + done.stderr

    def test_the_commands_hold_the_fingerprint_never_the_address(self) -> None:
        code, output = self.run_tool("withdraw", "  Sam.Tester@Example.TEST ", "--how", "provider")
        self.assertEqual(code, 0, output)
        self.assertIn(self.key, output)
        self.assertNotIn("sam.tester", output.lower())
        self.assertIn("'email provider unsubscribe'", output)
        commands = [line.strip() for line in output.splitlines() if line.strip().startswith("wrangler d1 execute")]
        self.assertEqual(len(commands), 3)
        for command in commands:  # one double-quoted argument, with nothing the shell would expand
            sql = command[len('wrangler d1 execute REGISTRY --remote --command "'):-1]
            self.assertFalse(set(sql) & set('"$`\\'), command)

    def test_it_refuses_something_that_is_not_an_address(self) -> None:
        code, output = self.run_tool("show", "not an address")
        self.assertNotEqual(code, 0)
        self.assertIn("doesn't look like an email address", output)


# ---------------------------------------------------------------- the deploy checks (tools/deploy.py)
FAKE_WRANGLER = """#!/bin/sh
# A stand-in for Wrangler: answers the registry checks from environment variables, and contacts nothing.
echo "$*" >> "$FAKE_LOG"
case "$*" in
  "secret list")
    if [ -n "$FAKE_SECRET" ]; then echo '[{"name": "UNSUBSCRIBE_KEY", "type": "secret_text"}]'; else echo '[]'; fi
    exit 0 ;;
  "d1 migrations list REGISTRY --remote")
    case "$FAKE_TABLES" in
      applied) echo "No migrations to apply!"; exit 0 ;;
      pending) echo "Migrations to be applied:"; echo "0001_registry.sql"; exit 0 ;;
      *) echo "[ERROR] Couldn't find a D1 DB with the name or binding 'REGISTRY'"; exit 1 ;;
    esac ;;
esac
echo "unexpected: $*"; exit 9
"""


class DeployCheck(TempFolder):
    def setUp(self) -> None:
        super().setUp()
        import deploy
        self.deploy = deploy
        fake = self.tmp / "wrangler"
        fake.write_text(FAKE_WRANGLER, encoding="utf-8")
        fake.chmod(0o700)
        self.calls = self.tmp / "calls.log"
        self.env = {"EAA_WRANGLER": str(fake), "FAKE_LOG": str(self.calls)}

    def ready(self, kind: str, secret: bool, tables: str) -> Tuple[bool, str]:
        out = io.StringIO()
        env = {**self.env, "FAKE_SECRET": "yes" if secret else "", "FAKE_TABLES": tables}
        with mock.patch.dict(os.environ, env), contextlib.redirect_stdout(out):
            result = self.deploy.registry_ready(kind)
        return result, out.getvalue()

    def config_problems(self, cfg: Dict[str, Any], for_upload: bool) -> Tuple[List[str], List[str]]:
        problems = self.deploy.Problems()
        self.deploy.check_config(cfg, problems, for_upload)
        about = ("d1_databases", "registry database")
        return ([m for m in problems.items if any(a in m for a in about)],
                [m for m in problems.notes if any(a in m for a in about)])

    def test_production_goes_ahead_only_with_the_secret_and_every_table(self) -> None:
        self.assertEqual(self.ready("production", True, "applied"), (True, ""))
        for secret, tables, says in ((False, "applied", "UNSUBSCRIBE_KEY secret is not set"),
                                     (True, "pending", "tables are not confirmed"),
                                     (True, "missing", "tables are not confirmed")):
            with self.subTest(secret=secret, tables=tables):
                result, output = self.ready("production", secret, tables)
                self.assertFalse(result)
                self.assertIn(says, output)
                self.assertIn("Nothing was uploaded.", output)

    def test_a_preview_only_warns_because_the_form_then_records_nothing(self) -> None:
        result, output = self.ready("preview", False, "missing")
        self.assertTrue(result)
        self.assertIn("UNSUBSCRIBE_KEY secret is not set", output)
        self.assertIn("tables are not confirmed", output)
        self.assertNotIn("Nothing was uploaded.", output)

    def test_it_only_asks_read_only_questions(self) -> None:
        self.ready("production", True, "applied")
        asked = self.calls.read_text(encoding="utf-8").splitlines()
        self.assertEqual(asked, ["secret list", "d1 migrations list REGISTRY --remote"])
        for command in asked:
            self.assertIn(tuple(command.split()), self.deploy.ALLOWED_COMMANDS)

    def test_the_registry_database_settings(self) -> None:
        cfg = self.deploy.load_config()
        self.assertEqual(self.config_problems(cfg, for_upload=False)[0], [])
        placeholder = self.deploy.DATABASE_PLACEHOLDER in json.dumps(cfg)
        if placeholder:  # until the database is created: a note for checks, a stop for uploads
            self.assertTrue(self.config_problems(cfg, for_upload=False)[1])
            self.assertTrue(self.config_problems(cfg, for_upload=True)[0])
        created = copy.deepcopy(cfg)
        created["d1_databases"][0]["database_id"] = "01234567-89ab-cdef-0123-456789abcdef"
        self.assertEqual(self.config_problems(created, for_upload=True), ([], []))
        for change in ({"remote": True}, {"preview_database_id": "x"}, {"database_name": "hq"}, {"binding": "DB"}):
            changed = copy.deepcopy(created)
            changed["d1_databases"][0].update(change)
            with self.subTest(change=change):
                self.assertIn("must be exactly the registry's own database", " ".join(self.config_problems(changed, True)[0]))
        second = copy.deepcopy(created)
        second["d1_databases"].append(dict(created["d1_databases"][0], binding="HQ"))
        self.assertTrue(self.config_problems(second, for_upload=False)[0], "a second database is refused")


# ---------------------------------------------------------------- the local prototype over HTTP (serve.py)
class Reply:
    def __init__(self, status: int, headers: List[Tuple[str, str]], text: str) -> None:
        self.status, self.headers, self.text = status, headers, text

    def header(self, name: str) -> List[str]:
        return [v for k, v in self.headers if k.lower() == name.lower()]

    def json(self) -> Dict[str, Any]:
        return json.loads(self.text)


class LocalServer(unittest.TestCase):
    """serve.py with its data folder moved to a temporary one, so the real data/ is never touched."""

    @classmethod
    def setUpClass(cls) -> None:
        import serve
        cls.serve = serve
        if not (serve.DIST / "_headers").exists():
            subprocess.run([sys.executable, str(ROOT / "build.py"), "--quiet"], cwd=ROOT, check=True, capture_output=True)
        cls.folder = tempfile.TemporaryDirectory(prefix="registry-serve-test-")
        cls.tmp = Path(cls.folder.name)
        data = cls.tmp / "data"
        cls.saved = {name: getattr(serve, name) for name in ("DATA", "DB_PATH", "REGISTRY_PATH")}
        serve.DATA, serve.DB_PATH, serve.REGISTRY_PATH = data, data / "submissions.sqlite3", data / "registry.sqlite3"
        cls.printed: List[str] = []
        serve.print = lambda *args, **kwargs: cls.printed.append(" ".join(str(a) for a in args))

        class Quiet(serve.Handler):
            def log_message(self, fmt: str, *args: Any) -> None:
                pass

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.host = f"127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        for name, value in cls.saved.items():
            setattr(cls.serve, name, value)
        del cls.serve.print
        cls.folder.cleanup()

    def setUp(self) -> None:
        self.serve._rate.clear()  # the prototype's limit of five posts per form every ten minutes

    def request(self, method: str, path: str, body: Any = None, headers: Optional[Dict[str, str]] = None,
                as_form: bool = False) -> Reply:
        sent = dict(headers or {})
        data: Optional[bytes] = None
        if isinstance(body, bytes):
            data = body
        elif body is not None and as_form:
            data = urlencode(body).encode()
            sent.setdefault("Content-Type", "application/x-www-form-urlencoded")
        elif body is not None:
            data = json.dumps(body).encode()
            sent.setdefault("Content-Type", "application/json")
        conn = http.client.HTTPConnection(self.host, timeout=30)
        try:
            conn.request(method, path, body=data, headers=sent)
            response = conn.getresponse()
            return Reply(response.status, response.getheaders(), response.read().decode("utf-8"))
        finally:
            conn.close()

    def seed(self, **changes: Any) -> Dict[str, Any]:
        """A fictional entry made before the registry closed, written as the closed form wrote it."""
        conn = reglib.connect(self.serve.REGISTRY_PATH)
        try:
            return reglib.record(conn, FORMS, FORM_ID, cleaned(**changes), secret=self.serve.registry_secret(),
                                 page=PAGE, flagged=False)
        finally:
            conn.close()

    def entries(self, where: str = "1", *args: Any) -> List[Dict[str, Any]]:
        conn = sqlite3.connect(self.serve.REGISTRY_PATH)
        conn.row_factory = sqlite3.Row
        try:
            return [dict(r) for r in conn.execute(f"SELECT * FROM registry WHERE {where}", args)]
        finally:
            conn.close()

    def log(self, ref: str) -> List[Tuple[str, str]]:
        conn = sqlite3.connect(self.serve.REGISTRY_PATH)
        try:
            return list(conn.execute("SELECT event, method FROM consent_log WHERE ref = ? ORDER BY id", (ref,)))
        finally:
            conn.close()

    def secret(self) -> str:
        return (self.serve.DATA / ".registry-key").read_text(encoding="ascii").strip()

    def blocked(self) -> Path:
        """A registry address that cannot be opened: its folder is a file."""
        blocker = self.tmp / "not-a-folder"
        blocker.write_text("x", encoding="ascii")
        return blocker / "registry.sqlite3"

    def test_a_form_that_names_the_closed_registry_is_refused_and_records_nothing(self) -> None:
        before = len(self.entries()) if self.serve.REGISTRY_PATH.exists() else 0
        with mock.patch.object(self.serve, "load_forms", lambda: FORMS):
            for as_form in (False, True):
                with self.subTest(as_form=as_form):
                    body = {**PERSON, **({} if as_form else {"_elapsed": 5000})}
                    reply = self.request("POST", f"/api/forms/{FORM_ID}", body, {"Referer": f"http://{self.host}{PAGE}"}, as_form)
                    self.assertEqual(reply.status, 410, reply.text)
                    self.assertEqual((reply.json()["ok"], reply.json()["retired"]), (False, True))
        self.assertEqual(len(self.entries()) if self.serve.REGISTRY_PATH.exists() else 0, before)

    def test_the_retired_form_address_is_unknown_now(self) -> None:
        reply = self.request("POST", "/api/forms/summit-interest", {**PERSON, "_elapsed": 5000})
        self.assertEqual((reply.status, reply.json()["ok"]), (404, False))

    def test_a_post_from_another_site_is_refused(self) -> None:
        reply = self.request("POST", "/api/forms/contact", {**PERSON, "_elapsed": 5000}, {"Origin": "https://elsewhere.example"})
        self.assertEqual(reply.status, 403)

    def test_the_link_only_shows_a_page_with_one_button_and_never_passes_itself_on(self) -> None:
        body = self.seed()
        reply = self.request("GET", body["unsubscribe"])
        self.assertEqual(reply.status, 200)
        self.assertEqual(reply.header("Referrer-Policy"), ["no-referrer"])
        self.assertIn(f'<form method="post" action="{body["unsubscribe"].replace("&", "&amp;")}">', reply.text)
        self.assertIsNone(self.entries("ref = ?", body["reference"])[0]["withdrawn_at"])

    def test_one_click_unsubscribe_from_an_email_program_works_cross_site_without_a_redirect(self) -> None:
        body = self.seed()
        reply = self.request("POST", body["unsubscribe"], b"List-Unsubscribe=One-Click",
                             {"Content-Type": "application/x-www-form-urlencoded", "Origin": "https://mail.example",
                              "Sec-Fetch-Site": "cross-site"})
        self.assertEqual(reply.status, 200)
        self.assertEqual(reply.header("Location"), [])
        self.assertEqual(reply.header("Referrer-Policy"), ["no-referrer"])
        self.assertIn(html.escape(TEXTS["unsubscribe"]["done_title"]), reply.text)
        [row] = self.entries("ref = ?", body["reference"])
        self.assertEqual({k: row[k] for k in ALL_FIELDS}, dict.fromkeys(ALL_FIELDS))
        self.assertEqual(self.log(body["reference"]), [("given", "web form"), ("withdrawn", "one-click unsubscribe")])

    def test_the_button_on_the_page_withdraws_consent(self) -> None:
        body = self.seed()
        reply = self.request("POST", body["unsubscribe"], b"", {"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(reply.status, 200)
        self.assertEqual(self.log(body["reference"])[-1], ("withdrawn", "unsubscribe page"))

    def test_a_forged_or_incomplete_link_changes_nothing(self) -> None:
        body = self.seed()
        ref = body["reference"]
        path = reglib.UNSUBSCRIBE_PATH
        for link in (f"{path}?r={ref}&t={reglib.unsubscribe_token('another-key', ref)}", f"{path}?r={ref}", path,
                     f"{path}?r={ref}&t={reglib.unsubscribe_token(self.secret(), ref)}%0A"):
            for method in ("GET", "POST"):
                with self.subTest(method=method, link=link):
                    self.assertEqual(self.request(method, link, b"" if method == "POST" else None).status, 400)
        self.assertIsNone(self.entries("ref = ?", ref)[0]["withdrawn_at"])

    def test_a_valid_link_for_an_entry_that_does_not_exist_answers_404(self) -> None:
        self.seed()  # so the registry file exists
        reply = self.request("POST", reglib.unsubscribe_link(self.secret(), "EAA-ZZZZZZ"), b"")
        self.assertEqual(reply.status, 404)
        self.assertIn(html.escape(TEXTS["unsubscribe"]["invalid_title"]), reply.text)

    def test_if_the_registry_cannot_be_opened_leaving_says_to_try_later(self) -> None:
        body = self.seed()
        with mock.patch.object(self.serve, "REGISTRY_PATH", self.blocked()):
            reply = self.request("POST", body["unsubscribe"], b"")
        self.assertEqual(reply.status, 503)
        self.assertIn(html.escape(TEXTS["unsubscribe"]["unavailable_title"]), reply.text)

    def test_the_console_never_shows_personal_details(self) -> None:
        body = self.seed()
        self.request("POST", body["unsubscribe"], b"List-Unsubscribe=One-Click")
        printed = "\n".join(self.printed)
        self.assertIn(body["reference"], printed)
        for value in PERSONAL:
            self.assertNotIn(value, printed)


if __name__ == "__main__":
    unittest.main()
