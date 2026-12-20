#!/bin/sh
# Re-create every web rendition of the official logo files, by SCALING ONLY.
# Never redraw, recolour, crop, stretch or add effects (Company Blueprint v3.0, section 02).
# Requires macOS (sips, swift). Run from the project root:  sh tools/brand_assets.sh
set -eu
S="brand/originals/Luminous Cyan Star Compass Emblem.png"   # symbol (no lettering)
W="brand/originals/Autonuity North Star logo.png"         # primary logo: the symbol with AUTONUITY in its lettering
# (the founder's file of Dec 12, 2026; the former wordmark, "former-wordmark.png", is kept in originals/ but no
# longer used: its lettering spells the former name)
F="brand/originals/Autonuity logo with thoughtful definition.png"   # master artwork: the logo with the definition of
# autonuity beneath it (the founder's file of Dec 12, 2026), shown whole on About where the definition can be read
(cd brand/originals && shasum -a 256 -c SHA256SUMS)          # refuse to run on altered originals
mkdir -p static/img/brand
# The favicon and the app icons (static/icons/) come from the founder's app icon since Dec 18, 2026: tools/app_icon_assets.sh.
for s in 96 192; do sips -z $s $s "$S" --out "static/img/brand/north-star-${s}.png" >/dev/null; done
tmp=$(mktemp -d)
for s in 320 640; do
  sips -z $s $s "$S" --out "$tmp/s$s.png" >/dev/null
  sips -s format jpeg -s formatOptions 90 "$tmp/s$s.png" --out "static/img/brand/north-star-${s}.jpg" >/dev/null
  sips -s format avif -s formatOptions 80 "$tmp/s$s.png" --out "static/img/brand/north-star-${s}.avif" >/dev/null
  swift tools/compare_images.swift "$tmp/s$s.png" "static/img/brand/north-star-${s}.jpg" "static/img/brand/north-star-${s}.avif"
done
for s in 480 720 960; do
  sips -z $s $s "$W" --out "$tmp/w$s.png" >/dev/null
  sips -s format jpeg -s formatOptions 90 "$tmp/w$s.png" --out "static/img/brand/wordmark-${s}.jpg" >/dev/null
  sips -s format avif -s formatOptions 80 "$tmp/w$s.png" --out "static/img/brand/wordmark-${s}.avif" >/dev/null
  swift tools/compare_images.swift "$tmp/w$s.png" "static/img/brand/wordmark-${s}.jpg" "static/img/brand/wordmark-${s}.avif"
done
for s in 480 720 960 1254; do
  sips -z $s $s "$F" --out "$tmp/f$s.png" >/dev/null
  sips -s format jpeg -s formatOptions 90 "$tmp/f$s.png" --out "static/img/brand/logo-full-${s}.jpg" >/dev/null
  sips -s format avif -s formatOptions 80 "$tmp/f$s.png" --out "static/img/brand/logo-full-${s}.avif" >/dev/null
  swift tools/compare_images.swift "$tmp/f$s.png" "static/img/brand/logo-full-${s}.jpg" "static/img/brand/logo-full-${s}.avif"
done
rm -rf "$tmp"
echo "Brand renditions rebuilt from the verified originals."
