#!/bin/sh
# Re-create the favicon and the app icons from the founder's app icon (Dec 18, 2026):
# brand/originals/Midnight North Star Glass Icon.png. Before Dec 18 they were scaled from the North Star symbol by
# tools/brand_assets.sh (the old files are in archive/2026-12-18-before-app-icon/).
#
# tools/app_icon.swift first trims the empty, see-through margin around the tile (nothing of the tile is cut) and, for the
# app icons only, places that square on Midnight #011021, because macOS and iOS round app icons themselves and macOS 26
# puts an icon with see-through corners on a light grey tile. Everything else is SCALING ONLY: never redrawn or recoloured.
# Requires macOS (sips, swift). Run from the project root:  sh tools/app_icon_assets.sh
set -eu
I="brand/originals/Midnight North Star Glass Icon.png"
(cd brand/originals && shasum -a 256 -c SHA256SUMS)          # refuse to run on altered originals
mkdir -p static/icons
tmp=$(mktemp -d)
swift tools/app_icon.swift "$I" "$tmp/tile.png" "$tmp/app.png"
# The favicons keep the tile's rounded, see-through corners: browsers draw them as they are, on any tab colour.
for s in 16 32 48; do sips -z $s $s "$tmp/tile.png" --out "static/icons/favicon-${s}.png" >/dev/null; done
python3 tools/make_ico.py static/icons/favicon.ico static/icons/favicon-16.png static/icons/favicon-32.png static/icons/favicon-48.png
# The app icons are opaque squares; each system rounds them itself. icon-512.png is also the Desktop shortcut's icon.
sips -z 180 180 "$tmp/app.png" --out static/icons/apple-touch-icon.png >/dev/null
for s in 192 512; do sips -z $s $s "$tmp/app.png" --out "static/icons/icon-${s}.png" >/dev/null; done
rm -rf "$tmp"
echo "Favicon and app icons rebuilt from the verified app icon."
echo "The Desktop shortcut takes its icon from static/icons/icon-512.png: quit AUTONUITY Preview, then run  python3 tools/desktop_shortcut.py"
