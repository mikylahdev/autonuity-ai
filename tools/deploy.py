#!/usr/bin/env python3
"""The only way this website is uploaded to Cloudflare. Nothing here changes DNS, buys anything or creates accounts.

  python3 tools/deploy.py check        build the production site and run every pre-upload check; uploads nothing
  python3 tools/deploy.py status       show the signed-in Cloudflare account and recent deployments; changes nothing
  python3 tools/deploy.py preview      upload a private preview version (you type a confirmation)
  python3 tools/deploy.py production   publish the site to production (you type a confirmation)

Every upload runs `check` first and stops on any problem, and must be typed by a person in Terminal: it refuses to
run from a script or an automated assistant. The custom domain (autonuity.ai) is attached by hand in the
Cloudflare dashboard on launch day, because that is a DNS change (docs/09-deployment-runbook.md).

The private development phase (founder directive, Dec 8, 2026; public launch now targeted for January 2027, docs/17). While
content/site.json says "phase": "private":
  - `production` refuses to run at all;
  - every upload must keep all pages out of search engines (the build does this in the private phase);
  - wrangler.jsonc must set SITE_PHASE to "private", so every form on the Worker stays closed.
Only the founder ends the phase: "phase": "public" in site.json (approved like any content) and SITE_PHASE "public"
in wrangler.jsonc, together (docs/12-private-development-phase.md).

Wrangler is looked for in $EAA_WRANGLER, then $HOME/.autonuity-website-tools/wrangler/node_modules/.bin/wrangler,
then on PATH. Node.js is looked for in $HOME/.autonuity-website-tools/node/bin, then on PATH.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "wrangler.jsonc"
SITE = ROOT / "dist-production"
WORKER = ROOT / "worker"
TOOLS = Path.home() / ".autonuity-website-tools"
PREVIEW_ALIAS = "preview"
ACCOUNT_PLACEHOLDER = "SET-AFTER-ACCOUNT-IS-CREATED"
DATABASE_PLACEHOLDER = "SET-AFTER-DATABASE-IS-CREATED"
REGISTRY_DATABASE = {"binding": "REGISTRY", "database_name": "autonuity-website-registry", "migrations_dir": "worker/migrations"}
SITE_JSON = ROOT / "content" / "site.json"
PHASES = ("private", "public")


def site_phase() -> str:
    """The phase in content/site.json. Anything missing, unreadable or unknown counts as private."""
    try:
        phase = json.loads(SITE_JSON.read_text(encoding="utf-8")).get("phase")
    except (OSError, ValueError):
        return "private"
    return phase if phase in PHASES else "private"

# Everything wrangler.jsonc may contain. A route, a custom domain, another binding (storage, other databases,
# queues, service bindings to other Workers) or an environment block is refused, so this Worker can never be pointed
# at the domain, or at anything belonging to the Headquarters, without this file being changed on purpose. The one
# database allowed is the registry's own (REGISTRY_DATABASE).
ALLOWED_KEYS = {
    "name", "account_id", "main", "compatibility_date", "compatibility_flags", "workers_dev", "preview_urls",
    "send_metrics", "dependencies_instrumentation", "upload_source_maps", "assets", "send_email", "ratelimits",
    "d1_databases", "vars",
}
WORKER_FILES = {"index.js", "forms.js", "registry.js", "shared.js", "_schema.json", "registry_sql.json", "retired.json",
                "enquiries.js", "enquiries_hq.js", "enquiry_rules.json"}
WORKER_FOLDERS = {"migrations"}
WORKER_IMPORTS = {"./forms.js", "./registry.js", "./shared.js", "./_schema.json", "./registry_sql.json", "./retired.json",
                  "./enquiries.js", "./enquiries_hq.js", "./enquiry_rules.json"}
SITE_EXTENSIONS = {
    ".html", ".css", ".js", ".json", ".xml", ".txt", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif",
    ".ico", ".webmanifest", ".woff2", ".woff", ".pdf", ".mp4", ".webm", ".vtt",
}
SITE_SPECIAL = {"_headers", "_redirects"}
TEXT_EXTENSIONS = {".html", ".css", ".js", ".json", ".xml", ".txt", ".svg", ".webmanifest", ".vtt"}
MAX_FILES = 20_000           # Workers Free: files per Worker version
MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_HEADER_RULES = 100
MAX_HEADER_LINE = 2_000

GREEN, RED, YELLOW, BOLD, RESET = ("\033[32m", "\033[31m", "\033[33m", "\033[1m", "\033[0m") if sys.stdout.isatty() else ("",) * 5


def worker_first_paths() -> List[str]:
    """The paths the Worker answers before the static files: /api/*, and every retired address in worker/retired.json
    (docs/28), so a retired page answers 410 with its page and never the 404 page."""
    try:
        retired = json.loads((ROOT / "worker" / "retired.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        retired = {}
    paths = ["/api/*"]
    for route in retired.get("routes", []):
        paths += [route["prefix"], route["prefix"] + "/*"]
    return paths


class Problems:
    def __init__(self) -> None:
        self.items: List[str] = []
        self.notes: List[str] = []

    def add(self, message: str) -> None:
        self.items.append(message)

    def note(self, message: str) -> None:
        self.notes.append(message)

    def __bool__(self) -> bool:
        return bool(self.items)


# ------------------------------------------------------------------ configuration

def strip_jsonc(text: str) -> str:
    """Remove // and /* */ comments and trailing commas, leaving strings untouched."""
    out: List[str] = []
    i, n = 0, len(text)
    in_string = False
    while i < n:
        c = text[i]
        if in_string:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if c == '"':
                in_string = False
            i += 1
            continue
        if c == '"':
            in_string = True
            out.append(c)
            i += 1
        elif text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            i = n if end < 0 else end + 2
        else:
            out.append(c)
            i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def load_config(path: Path = CONFIG) -> Dict[str, Any]:
    return json.loads(strip_jsonc(path.read_text(encoding="utf-8")))


def check_config(cfg: Dict[str, Any], problems: Problems, for_upload: bool) -> None:
    extra = sorted(set(cfg) - ALLOWED_KEYS)
    if extra:
        problems.add(f"wrangler.jsonc has keys outside the allowlist: {', '.join(extra)} "
                     "(routes, custom domains, environments and other bindings are refused)")
    if "custom_domain" in json.dumps(cfg):
        problems.add("wrangler.jsonc mentions a custom domain; the domain is attached by hand in the dashboard")
    if cfg.get("main") != "worker/index.js":
        problems.add('wrangler.jsonc: "main" must be "worker/index.js"')
    if cfg.get("workers_dev") is not False:
        problems.add('wrangler.jsonc: "workers_dev" must be false (no public workers.dev address)')
    if cfg.get("send_metrics") is not False:
        problems.add('wrangler.jsonc: "send_metrics" must be false')
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(cfg.get("compatibility_date", ""))):
        problems.add('wrangler.jsonc: "compatibility_date" must be a date (yyyy-mm-dd)')

    assets = cfg.get("assets") or {}
    expected_assets = {"directory": "./dist-production", "binding": "ASSETS", "not_found_handling": "404-page",
                       "run_worker_first": worker_first_paths()}
    for key, value in expected_assets.items():
        if assets.get(key) != value:
            problems.add(f"wrangler.jsonc: assets.{key} must be {json.dumps(value)}")
    if set(assets) - {"directory", "binding", "html_handling", "not_found_handling", "run_worker_first"}:
        problems.add("wrangler.jsonc: assets has unexpected settings")

    variables = cfg.get("vars") or {}
    if set(variables) != {"FORM_FROM", "FORM_TO", "SITE_PHASE"}:
        problems.add("wrangler.jsonc: vars must be exactly FORM_FROM, FORM_TO and SITE_PHASE (secrets never go in this file)")
    if variables.get("SITE_PHASE") not in PHASES:
        problems.add('wrangler.jsonc: vars.SITE_PHASE must be "private" or "public"')
    elif variables.get("SITE_PHASE") != site_phase():
        problems.add(f'wrangler.jsonc: vars.SITE_PHASE is "{variables.get("SITE_PHASE")}" but content/site.json says the '
                     f'site is "{site_phase()}"; they change together, and only on the founder\'s authorization')
    email = re.compile(r"^[^\s@]+@[^\s@]+\.[a-z]{2,}$", re.I)
    for key in ("FORM_FROM", "FORM_TO"):
        if not email.match(str(variables.get(key, ""))):
            problems.add(f"wrangler.jsonc: vars.{key} must be an email address")

    bindings = cfg.get("send_email") or []
    if len(bindings) != 1 or bindings[0].get("name") != "INBOX":
        problems.add("wrangler.jsonc: send_email must be exactly one binding named INBOX")
    else:
        b = bindings[0]
        if b.get("destination_address") != variables.get("FORM_TO"):
            problems.add("wrangler.jsonc: the INBOX binding must be locked to FORM_TO (destination_address)")
        if b.get("allowed_sender_addresses") != [variables.get("FORM_FROM")]:
            problems.add("wrangler.jsonc: the INBOX binding must allow only FORM_FROM as sender")
        if b.get("remote"):
            problems.add('wrangler.jsonc: send_email must not set "remote" (local tests never send real email)')

    limits = cfg.get("ratelimits") or []
    if len(limits) != 1 or limits[0].get("name") != "FORM_RATE_LIMITER":
        problems.add("wrangler.jsonc: ratelimits must be exactly one binding named FORM_RATE_LIMITER")
    elif (limits[0].get("simple") or {}).get("period") not in (10, 60):
        problems.add("wrangler.jsonc: the rate-limit period must be 10 or 60 seconds")

    databases = cfg.get("d1_databases") or []
    if len(databases) != 1 or {k: v for k, v in databases[0].items() if k != "database_id"} != REGISTRY_DATABASE:
        problems.add("wrangler.jsonc: d1_databases must be exactly the registry's own database: binding REGISTRY, "
                     "database_name autonuity-website-registry, migrations_dir worker/migrations, and its "
                     "database_id (nothing else: no other database, no remote or preview settings)")
    else:
        database_id = str(databases[0].get("database_id", ""))
        if not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", database_id):
            message = ("wrangler.jsonc: the registry database is not created yet (its database_id is still "
                       f"{DATABASE_PLACEHOLDER}; see docs/09-deployment-runbook.md)")
            if for_upload:
                problems.add(message)
            else:
                problems.note(message)

    account = str(cfg.get("account_id", ""))
    if not re.fullmatch(r"[0-9a-f]{32}", account):
        message = ("wrangler.jsonc: account_id is not set yet (the website's own Cloudflare account ID, "
                   "32 characters; see docs/09-deployment-runbook.md)")
        if for_upload:
            problems.add(message)
        else:
            problems.note(message)


def check_worker(problems: Problems) -> None:
    present = {p.name for p in WORKER.iterdir() if not p.name.startswith(".") and p.is_file()}
    folders = {p.name for p in WORKER.iterdir() if not p.name.startswith(".") and p.is_dir()}
    if present != WORKER_FILES:
        problems.add(f"worker/ must contain exactly {', '.join(sorted(WORKER_FILES))} (found {', '.join(sorted(present))})")
    if folders != WORKER_FOLDERS:
        problems.add(f"worker/ must contain exactly one folder, migrations/ (found {', '.join(sorted(folders)) or 'none'})")
    migrations = WORKER / "migrations"
    if migrations.is_dir():
        for path in sorted(migrations.iterdir()):
            if path.name.startswith("."):
                continue
            if not re.fullmatch(r"\d{4}_[a-z0-9_]+\.sql", path.name) or not path.is_file():
                problems.add(f"worker/migrations/ holds only numbered .sql files (found {path.name})")
                continue
            scan_private(f"worker/migrations/{path.name}", path.read_text(encoding="utf-8"), problems)
    for name in sorted(WORKER_FILES):
        path = WORKER / name
        if not path.exists():
            continue
        source = path.read_text(encoding="utf-8")
        imports = set(re.findall(r"""^\s*import\s[^'"]*['"]([^'"]+)['"]""", source, re.M))
        if imports - WORKER_IMPORTS:
            problems.add(f"worker/{name} imports something outside the worker folder: {', '.join(sorted(imports - WORKER_IMPORTS))}")
        scan_private(f"worker/{name}", source, problems)


# ------------------------------------------------------------------ the built site

def private_patterns() -> List[Tuple[re.Pattern, str]]:
    sys.path.insert(0, str(ROOT))
    from generator import checks  # noqa: WPS433 (the build's own list, including the founder's guard terms)
    # File paths, secrets, private keys and the guard list. The guard list is inserted at index 3 when present.
    count = 4 if checks.GUARD_TERMS else 3
    return checks.PRIVATE[:count]


_PATTERNS: Optional[List[Tuple[re.Pattern, str]]] = None


def scan_private(where: str, text: str, problems: Problems) -> None:
    global _PATTERNS
    if _PATTERNS is None:
        _PATTERNS = private_patterns()
    for pattern, message in _PATTERNS:
        if pattern.search(text):
            # Never print the matched text: guard terms are private.
            problems.add(f"{where}: contains a {message}")


def header_rules(text: str) -> Dict[str, List[str]]:
    """Parse a _headers file into {pattern: [header lines]}."""
    rules: Dict[str, List[str]] = {}
    current: Optional[List[str]] = None
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line[0] in " \t":
            if current is not None:
                current.append(line.strip())
        else:
            current = rules.setdefault(line.strip(), [])
    return rules


def check_site(problems: Problems, site: Path = SITE) -> Tuple[int, int]:
    if not (site / "index.html").exists():
        problems.add(f"{site.name}/ has no index.html: run the production build first")
        return 0, 0
    files = [p for p in site.rglob("*") if p.is_file()]
    total = sum(p.stat().st_size for p in files)
    if len(files) > MAX_FILES:
        problems.add(f"{len(files)} files: more than the {MAX_FILES} allowed per Worker version")
    for path in files:
        rel = path.relative_to(site).as_posix()
        parts = rel.split("/")
        if any(part.startswith(".") for part in parts):
            problems.add(f"{rel}: hidden file in the upload")
            continue
        if parts[0] in ("private", "data", "content", "generator", "tools", "worker", "_og"):
            problems.add(f"{rel}: folder that must never be uploaded")
            continue
        if path.name not in SITE_SPECIAL and path.suffix.lower() not in SITE_EXTENSIONS:
            problems.add(f"{rel}: unexpected file type")
            continue
        if path.stat().st_size > MAX_FILE_BYTES:
            problems.add(f"{rel}: larger than 25 MiB")
        if path.suffix.lower() in TEXT_EXTENSIONS or path.name in SITE_SPECIAL:
            scan_private(rel, path.read_text(encoding="utf-8", errors="replace"), problems)

    headers = (site / "_headers").read_text(encoding="utf-8") if (site / "_headers").exists() else ""
    rules = header_rules(headers)
    if not headers:
        problems.add("_headers is missing: the security headers would not be sent")
    if len(rules) > MAX_HEADER_RULES:
        problems.add(f"_headers has {len(rules)} rules (the limit is {MAX_HEADER_RULES})")
    if any(len(line) > MAX_HEADER_LINE for line in headers.splitlines()):
        problems.add(f"_headers has a line longer than {MAX_HEADER_LINE} characters")
    everywhere = rules.get("/*", [])
    for name in ("Content-Security-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options"):
        if not any(line.startswith(f"{name}:") for line in everywhere):
            problems.add(f"_headers does not send {name} on every page")
    hidden = any(line.lower().startswith("x-robots-tag:") and "noindex" in line.lower() for line in everywhere)
    robots = (site / "robots.txt").read_text(encoding="utf-8") if (site / "robots.txt").exists() else ""
    blocked = bool(re.search(r"^Disallow:\s*/\s*$", robots, re.M))
    if site_phase() == "private":
        # The private development phase: whatever is uploaded must stay out of every search engine.
        if not hidden:
            problems.add("_headers does not hide every page from search engines, but the site is in its private phase")
        if not blocked:
            problems.add("robots.txt does not block the whole site, but the site is in its private phase")
    else:
        if hidden:
            problems.add("_headers hides the whole site from search engines (a development build?)")
        if blocked:
            problems.add("robots.txt blocks the whole site (a development build?)")
    return len(files), total


# ------------------------------------------------------------------ tools

def find_wrangler() -> Optional[List[str]]:
    candidates = [os.environ.get("EAA_WRANGLER", ""), str(TOOLS / "wrangler" / "node_modules" / ".bin" / "wrangler"),
                  shutil.which("wrangler") or ""]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return [candidate]
    return None


def tool_env() -> Dict[str, str]:
    env = dict(os.environ)
    node_bin = TOOLS / "node" / "bin"
    if node_bin.exists():
        env["PATH"] = f"{node_bin}{os.pathsep}{env.get('PATH', '')}"
    env["WRANGLER_SEND_METRICS"] = "false"
    return env


# Wrangler commands this script may run. Nothing else is ever passed to Wrangler. The last two only read: the
# names of the Worker's secrets, and which registry migrations the live database has not had yet.
ALLOWED_COMMANDS = (("--version",), ("whoami",), ("deploy", "--dry-run"), ("versions", "upload"), ("deploy",),
                    ("deployments", "list"), ("secret", "list"), ("d1", "migrations", "list", "REGISTRY", "--remote"))


def wrangler(args: List[str], capture: bool = False, extra_env: Optional[Dict[str, str]] = None) -> subprocess.CompletedProcess:
    if not any(tuple(args[:len(prefix)]) == prefix for prefix in ALLOWED_COMMANDS):
        raise SystemExit(f"refusing to run wrangler {' '.join(args)}")
    command = find_wrangler()
    if not command:
        raise SystemExit("Wrangler is not installed. See docs/09-deployment-runbook.md, step 1.")
    env = tool_env()
    env.update(extra_env or {})
    return subprocess.run(command + args, cwd=ROOT, env=env, text=True,
                          stdout=subprocess.PIPE if capture else None, stderr=subprocess.STDOUT if capture else None)


# ------------------------------------------------------------------ commands

def run_build() -> Tuple[bool, str]:
    result = subprocess.run([sys.executable, str(ROOT / "build.py"), "--production"], cwd=ROOT, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return result.returncode == 0, result.stdout


def check(for_upload: bool = False, build: bool = True) -> Tuple[Problems, Dict[str, Any]]:
    problems = Problems()
    info: Dict[str, Any] = {}
    print(f"{BOLD}1. Production build{RESET}")
    built = True
    if build:
        built, output = run_build()
        tail = [line for line in output.splitlines() if line.strip()]
        print("   " + (tail[-1] if tail else "(no output)"))
        if not built:
            problems.add("the production build stopped: run  python3 build.py --check  to see what still blocks launch")
    print(f"{BOLD}2. wrangler.jsonc{RESET}")
    try:
        cfg = load_config()
        info["config"] = cfg
        check_config(cfg, problems, for_upload)
    except (OSError, ValueError) as exc:
        problems.add(f"wrangler.jsonc could not be read: {exc}")
    print(f"{BOLD}3. worker/ code{RESET}")
    check_worker(problems)
    print(f"{BOLD}4. The files to upload ({SITE.name}/){RESET}")
    if built:
        count, size = check_site(problems)
        info["files"], info["bytes"] = count, size
        if count:
            print(f"   {count} files, {size / 1_048_576:.1f} MB")
    else:
        print("   skipped: there is no new production build to check")
    command = find_wrangler()
    print(f"{BOLD}5. Bundle check (Wrangler dry run){RESET}")
    if not command:
        problems.note("Wrangler is not installed, so the bundle dry run was skipped (docs/09-deployment-runbook.md, step 1)")
    elif problems:
        print("   skipped until the problems below are fixed")
    else:
        with tempfile.TemporaryDirectory() as outdir:
            result = wrangler(["deploy", "--dry-run", "--outdir", outdir], capture=True)
            if result.returncode != 0:
                problems.add("Wrangler's dry run failed:\n" + "\n".join("     " + l for l in result.stdout.splitlines()[-15:]))
            else:
                print("   bundled without uploading")
    return problems, info


def report(problems: Problems) -> int:
    for note in problems.notes:
        print(f"   {YELLOW}note{RESET}  {note}")
    if problems:
        print(f"\n{RED}{BOLD}Not ready to upload.{RESET} {len(problems.items)} problem(s):")
        for item in problems.items:
            print(f"   {RED}✗{RESET} {item}")
        return 1
    print(f"\n{GREEN}{BOLD}Every check passed.{RESET} Nothing was uploaded.")
    return 0


def require_person() -> None:
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        raise SystemExit("Uploads must be started by a person in Terminal. Nothing was uploaded.")


def confirm(phrase: str, prompt: str) -> bool:
    print(prompt)
    try:
        answer = input(f"Type {BOLD}{phrase}{RESET} to continue, or press Return to stop: ")
    except EOFError:
        return False
    return answer.strip() == phrase


def signed_in_account(cfg: Dict[str, Any]) -> bool:
    result = wrangler(["whoami"], capture=True)
    print(result.stdout.rstrip())
    if result.returncode != 0:
        print(f"{RED}Not signed in. Run the sign-in step in docs/09-deployment-runbook.md (step 4) yourself.{RESET}")
        return False
    if str(cfg.get("account_id")) not in result.stdout:
        print(f"{RED}The signed-in user cannot see the account in wrangler.jsonc. Nothing was uploaded.{RESET}")
        return False
    return True


def preview_is_private(url: str) -> Optional[bool]:
    request = urllib.request.Request(url, headers={"User-Agent": "autonuity-website-deploy-check/1.0"})

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args: Any, **kwargs: Any) -> None:
            return None

    opener = urllib.request.build_opener(NoRedirect)
    try:
        response = opener.open(request, timeout=20)
        return False if response.status == 200 else None
    except urllib.error.HTTPError as exc:
        location = exc.headers.get("Location", "")
        if exc.code in (301, 302, 303, 307, 308) and "cloudflareaccess.com" in location:
            return True
        if exc.code in (401, 403):
            return True
        return None
    except (urllib.error.URLError, OSError):
        return None


def structured_output(path: Path) -> List[Dict[str, Any]]:
    if not path.exists():
        return []
    records = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            records.append(json.loads(line))
        except ValueError:
            continue
    return records


def registry_ready(kind: str) -> bool:
    """The registry needs its secret and its tables. Production stops without them; a preview only warns, because
    the registry form then answers that it is not open yet, and records nothing."""
    ready = True
    secrets = wrangler(["secret", "list"], capture=True)
    if secrets.returncode != 0 or "UNSUBSCRIBE_KEY" not in secrets.stdout:
        ready = False
        print(f"{YELLOW}The registry's UNSUBSCRIBE_KEY secret is not set{RESET} (docs/09-deployment-runbook.md, registry "
              "steps). Until it is, the registry form records nothing and says it is not open yet.")
    migrations = wrangler(["d1", "migrations", "list", "REGISTRY", "--remote"], capture=True)
    if migrations.returncode != 0 or "no migrations to apply" not in migrations.stdout.lower():
        ready = False
        print(migrations.stdout.rstrip())
        print(f"{YELLOW}The registry database's tables are not confirmed{RESET}: apply them by hand first "
              "(docs/09-deployment-runbook.md, registry steps).")
    if not ready and kind == "production":
        print(f"{RED}Production needs a working registry. Nothing was uploaded.{RESET}")
        return False
    return True


def upload(kind: str) -> int:
    if kind == "production" and site_phase() != "public":
        print(f"{RED}{BOLD}Not uploaded: the website is in its private development phase.{RESET}\n"
              "   The public launch is targeted for January 2027, and only the founder can authorize it\n"
              '   ("phase": "public" in content/site.json, approved, and SITE_PHASE "public" in wrangler.jsonc).\n'
              "   Private previews stay possible: python3 tools/deploy.py preview")
        return 1
    require_person()
    problems, info = check(for_upload=True)
    if report(problems):
        return 1
    cfg = info["config"]
    if not find_wrangler():
        print("Wrangler is not installed (docs/09-deployment-runbook.md, step 1). Nothing was uploaded.")
        return 1
    if not signed_in_account(cfg):
        return 1
    if not registry_ready(kind):
        return 1
    size = f"{info['files']} files, {info['bytes'] / 1_048_576:.1f} MB"
    if kind == "preview":
        prompt = (f"\n{BOLD}Upload a private preview{RESET}\n"
                  f"   What:   the production build ({size}) and the form handler\n"
                  f"   Where:  Worker {cfg['name']} in Cloudflare account {cfg['account_id']}\n"
                  f"   Address: https://{PREVIEW_ALIAS}-{cfg['name']}.<your-subdomain>.workers.dev (Access-protected)\n"
                  f"   Not changed: DNS, the custom domain, the live site (if any)\n"
                  + (f"   Forms: closed (private phase). They store and send nothing.\n" if cfg["vars"].get("SITE_PHASE") != "public"
                     else f"   Form emails from the preview are real and go to {cfg['vars']['FORM_TO']}.\n")
                  + f"   Search engines: kept out (Cloudflare Access, and noindex on every page).")
        if not confirm("PREVIEW", prompt):
            print("Stopped. Nothing was uploaded.")
            return 1
        out = Path(tempfile.mkstemp(prefix="wrangler-output-")[1])
        try:
            result = wrangler(["versions", "upload", "--preview-alias", PREVIEW_ALIAS, "--message", "Private preview"],
                              capture=True, extra_env={"WRANGLER_OUTPUT_FILE_PATH": str(out)})
            print(result.stdout.rstrip())
            if result.returncode != 0:
                if re.search(r"10007|does not exist|not found", result.stdout, re.I):
                    print(f"\n{YELLOW}This Worker does not exist yet.{RESET} The first upload creates it with "
                          "`wrangler deploy`. It has no public address: no custom domain and no workers.dev route, "
                          "so only the Access-protected preview address can reach it.")
                    if not confirm("CREATE", "Create the Worker now?"):
                        print("Stopped. Nothing was uploaded.")
                        return 1
                    result = wrangler(["deploy", "--message", "First upload (no public address)"], capture=True,
                                      extra_env={"WRANGLER_OUTPUT_FILE_PATH": str(out)})
                    print(result.stdout.rstrip())
                if result.returncode != 0:
                    print(f"{RED}The upload failed. Nothing changed on the live site.{RESET}")
                    return 1
            urls = re.findall(r"https://[a-z0-9.-]+\.workers\.dev\S*", result.stdout)
            for record in structured_output(out):
                urls += [v for v in record.values() if isinstance(v, str) and v.endswith(".workers.dev")]
        finally:
            out.unlink(missing_ok=True)
        for url in dict.fromkeys(urls):
            private = preview_is_private(url)
            if private is True:
                print(f"{GREEN}✓ {url} asks visitors to sign in (Cloudflare Access).{RESET}")
            elif private is False:
                print(f"{RED}{BOLD}✗ {url} is PUBLIC.{RESET} Turn on Cloudflare Access for this Worker's previews now "
                      "(docs/09-deployment-runbook.md, step 3).")
                return 3
            else:
                print(f"{YELLOW}? Could not confirm that {url} is private. Open it in a private window: it must ask "
                      f"you to sign in.{RESET}")
        return 0

    prompt = (f"\n{BOLD}Publish to production{RESET}\n"
              f"   What:   the production build ({size}) and the form handler\n"
              f"   Where:  Worker {cfg['name']} in Cloudflare account {cfg['account_id']}\n"
              f"   Visible to the public only once autonuity.ai is attached to the Worker, which you do by hand\n"
              f"   in the dashboard (a DNS change; docs/09-deployment-runbook.md, step 8). This script never does it.")
    if not confirm("PUBLISH", prompt):
        print("Stopped. Nothing was uploaded.")
        return 1
    result = wrangler(["deploy", "--message", "Production"])
    return 0 if result.returncode == 0 else 1


def status() -> int:
    if not find_wrangler():
        print("Wrangler is not installed (docs/09-deployment-runbook.md, step 1).")
        return 1
    wrangler(["whoami"])
    return wrangler(["deployments", "list"]).returncode


def main() -> int:
    parser = argparse.ArgumentParser(description="Check, preview and publish the website on Cloudflare.")
    parser.add_argument("command", choices=["check", "status", "preview", "production"])
    args = parser.parse_args()
    if args.command == "check":
        problems, _ = check()
        return report(problems)
    if args.command == "status":
        return status()
    return upload(args.command)


if __name__ == "__main__":
    sys.exit(main())
