#!/bin/sh
# The home page's moving landscape, from the founder's screensaver "Autonuity_Midnight_Calm.mp4" (Fri Dec 18, 2026):
# web videos and still pictures without the painted compass and wordmark. What it does and why: tools/sky_video.swift.
# It refuses any file but the verified screensaver (its SHA-256 is in the Swift file and in brand/README.md).
#
# Requires macOS (swiftc and AVFoundation come with Xcode's command line tools). Run from the project root:
#   sh tools/sky_video.sh "<path to Autonuity_Midnight_Calm.mp4>"
#   sh tools/sky_video.sh "<path>" --inspect <folder>     before-and-after pictures of two frames; nothing in the site changes
set -eu
if [ $# -lt 1 ]; then echo 'usage: sh tools/sky_video.sh "<path to Autonuity_Midnight_Calm.mp4>" [--inspect <folder>]' >&2; exit 2; fi
tmp=$(mktemp -d)
if ! swiftc -O -o "$tmp/sky_video" tools/sky_video.swift 2>"$tmp/build.log"; then cat "$tmp/build.log" >&2; exit 1; fi
"$tmp/sky_video" "$@"
rm -f "$tmp/sky_video" "$tmp/build.log"; rmdir "$tmp"
