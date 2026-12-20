#!/usr/bin/env python3
"""Make "AUTONUITY Preview" on this Mac's Desktop: double-click it to open the private preview of the website.

  python3 tools/desktop_shortcut.py      make the shortcut, or replace one this tool made earlier

What the shortcut does
- If the preview already answers at http://127.0.0.1:4173/ (for example while Claude runs serve.py), it opens it
  in the default browser and quits.
- If not, it starts  python3 serve.py  from this folder, waits until the site answers (a minute at most), opens
  it, and stays in the Dock while that server runs. Quitting it (Cmd-Q, or Quit in its Dock menu) stops the
  server, and so do logging out and restarting. Opening the shortcut again while it runs just opens the site.
- The server listens on 127.0.0.1 only, as always: nothing is reachable from other devices. What it prints goes
  to $HOME/Library/Logs/AUTONUITY Preview.log.
- The first time it starts the server, macOS asks whether "AUTONUITY Preview" may access files in the Desktop
  folder, where this project lives. It needs Allow (System Settings > Privacy & Security > Files & Folders).

How it is made: an AppleScript applet compiled with macOS's own osacompile. Its icon is the official app icon,
static/icons/icon-512.png, scaled only (sips, iconutil), as brand/README.md requires. It is signed ad hoc with
codesign so that macOS can remember that permission. Nothing is downloaded or installed, and nothing leaves this
Mac. Run this again if this folder moves. For tests, SHORTCUT_DIR, SHORTCUT_NAME, SHORTCUT_PORT and SHORTCUT_ID
make another copy elsewhere, under another name, on another port.
"""
from __future__ import annotations

import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "static" / "icons" / "icon-512.png"
NAME = os.environ.get("SHORTCUT_NAME", "AUTONUITY Preview")
DEST_DIR = Path(os.environ.get("SHORTCUT_DIR") or Path.home() / "Desktop")
PORT = int(os.environ.get("SHORTCUT_PORT", "4173"))
BUNDLE_ID = os.environ.get("SHORTCUT_ID", "local.autonuity.preview")
ICON_SIZES = [(16, "16x16"), (32, "16x16@2x"), (32, "32x32"), (64, "32x32@2x"), (128, "128x128"),
              (256, "128x128@2x"), (256, "256x256"), (512, "256x256@2x"), (512, "512x512")]

# The applet. It keeps no properties or globals, so it never rewrites itself and its signature stays valid.
SCRIPT = r'''-- @NAME@: opens the private preview of the AUTONUITY website on this Mac, starting its local
-- server (python3 serve.py, 127.0.0.1 only) when it isn't running. Made by tools/desktop_shortcut.py: change it there.

on run
	showPreview()
end run

on reopen
	showPreview()
end reopen

on idle
	if not serverIsOurs() then quit
	return 5
end idle

on quit
	stopServer()
	continue quit
end quit

on showPreview()
	if not siteAnswers() then
		if not startServer() then
			quit
			return
		end if
	end if
	open location siteURL()
	-- It stays open only while it looks after a server it started: quitting it stops that server.
	if not serverIsOurs() then quit
end showPreview

on startServer()
	try
		do shell script "cd " & quoted form of projectFolder() & " && /bin/test -f serve.py && /bin/mkdir -p " & quoted form of logFolder() & " " & quoted form of cacheFolder() & " && (PYTHONUTF8=1 /usr/bin/nohup /usr/bin/python3 serve.py --port " & serverPort() & " >> " & quoted form of logFile() & " 2>&1 < /dev/null & echo $! > " & quoted form of pidFile() & ")"
	on error errorText
		set alertText to "It looks for the website in:" & return & projectFolder() & return & return & "If macOS asked whether @NAME@ may access files in your Desktop folder, it needs Allow: System Settings > Privacy & Security > Files & Folders. If the folder has moved, make the shortcut again with tools/desktop_shortcut.py." & return & return & "(" & errorText & ")"
		display alert "@NAME@ couldn't open the website's folder" message alertText as critical
		return false
	end try
	repeat 120 times
		delay 0.5
		if siteAnswers() then return true
		if not serverIsOurs() then exit repeat
	end repeat
	stopServer()
	set alertText to "What the server printed is in " & logFile() & "."
	display alert "The preview didn't start" message alertText as critical
	return false
end startServer

on stopServer()
	try
		do shell script "f=" & quoted form of pidFile() & "; pid=$(/bin/cat \"$f\" 2>/dev/null); if [ -n \"$pid\" ] && /bin/ps -p \"$pid\" -o command= | /usr/bin/grep -q serve.py; then kids=$(/usr/bin/pgrep -P \"$pid\"); kill $pid $kids 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 $pid 2>/dev/null || break; /bin/sleep 0.3; done; for p in $pid $kids; do kill -0 $p 2>/dev/null && kill -9 $p; done; fi; /bin/rm -f \"$f\"; true"
	end try
end stopServer

on serverIsOurs()
	try
		do shell script "pid=$(/bin/cat " & quoted form of pidFile() & ") && /bin/ps -p \"$pid\" -o command= | /usr/bin/grep -q serve.py"
		return true
	on error
		return false
	end try
end serverIsOurs

on siteAnswers()
	try
		do shell script "/usr/bin/curl --silent --fail --output /dev/null --max-time 2 " & quoted form of siteURL()
		return true
	on error
		return false
	end try
end siteAnswers

on siteURL()
	return "http://127.0.0.1:" & serverPort() & "/"
end siteURL

on serverPort()
	return "@PORT@"
end serverPort

on projectFolder()
	return "@ROOT@"
end projectFolder

on logFolder()
	return (POSIX path of (path to home folder)) & "Library/Logs"
end logFolder

on logFile()
	return logFolder() & "/@NAME@.log"
end logFile

on cacheFolder()
	return (POSIX path of (path to home folder)) & "Library/Caches"
end cacheFolder

on pidFile()
	return cacheFolder() & "/@ID@.pid"
end pidFile
'''


def literal(text: str) -> str:
    """Text for inside an AppleScript string literal."""
    return text.replace("\\", "\\\\").replace('"', '\\"')


def run(*cmd: str) -> None:
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit(f"{cmd[0]} failed: {(result.stdout + result.stderr).strip()}")


def build(work: Path) -> Path:
    source = work / "preview.applescript"
    source.write_text(SCRIPT.replace("@NAME@", literal(NAME)).replace("@ROOT@", literal(str(ROOT)))
                      .replace("@PORT@", str(PORT)).replace("@ID@", literal(BUNDLE_ID)), encoding="utf-8")
    app = work / f"{NAME}.app"
    run("/usr/bin/osacompile", "-s", "-o", str(app), str(source))

    resources = app / "Contents" / "Resources"
    iconset = work / "applet.iconset"
    iconset.mkdir()
    for size, label in ICON_SIZES:
        run("/usr/bin/sips", "-z", str(size), str(size), str(ICON), "--out", str(iconset / f"icon_{label}.png"))
    run("/usr/bin/iconutil", "-c", "icns", "-o", str(resources / "applet.icns"), str(iconset))
    (resources / "Assets.car").unlink(missing_ok=True)  # the stock icon, which would win over applet.icns

    info_path = app / "Contents" / "Info.plist"
    info = plistlib.loads(info_path.read_bytes())
    info.pop("CFBundleIconName", None)
    for key in [k for k in info if k.endswith("UsageDescription")]:
        del info[key]  # osacompile's stock texts for the camera, contacts and the rest, none of which it uses
    info.update({"CFBundleIdentifier": BUNDLE_ID, "CFBundleName": NAME, "CFBundleIconFile": "applet",
                 "NSDesktopFolderUsageDescription": f"{NAME} starts the private preview of the AUTONUITY website, "
                                                    "which is kept in a folder on your Desktop."})
    info_path.write_bytes(plistlib.dumps(info))

    run("/usr/bin/codesign", "--force", "--sign", "-", str(app))
    run("/usr/bin/codesign", "--verify", "--strict", str(app))
    return app


def main() -> int:
    if sys.platform != "darwin":
        sys.exit("The shortcut is a Mac app: run this on the Mac that holds this folder.")
    if not ICON.is_file() or not (ROOT / "serve.py").is_file():
        sys.exit(f"{ICON.relative_to(ROOT)} or serve.py is missing.")
    target = DEST_DIR / f"{NAME}.app"
    if target.exists():
        try:
            made_here = plistlib.loads((target / "Contents" / "Info.plist").read_bytes()).get("CFBundleIdentifier") == BUNDLE_ID
        except (OSError, ValueError):
            made_here = False
        if not made_here:
            sys.exit(f"{target} exists and this tool didn't make it, so it is left alone.")
        if subprocess.run(["/usr/bin/pgrep", "-f", str(target / "Contents" / "MacOS")], capture_output=True).returncode == 0:
            sys.exit(f"{NAME} is open: quit it first (that stops its server), then run this again.")
    with tempfile.TemporaryDirectory() as tmp:
        app = build(Path(tmp))
        if target.exists():
            shutil.rmtree(target)
        shutil.move(str(app), str(target))
    lsregister = ("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework"
                  "/Support/lsregister")
    subprocess.run([lsregister, "-f", str(target)], capture_output=True)
    print(f"Made {target}\nDouble-click it to open http://127.0.0.1:{PORT}/ (it starts the local server when needed).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
