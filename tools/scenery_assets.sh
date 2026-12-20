#!/bin/sh
# Web renditions of the artwork that came with the founder's brand guide (Dec 14, 2026; docs/26), by SCALING ONLY:
# never redrawn, recoloured, cropped, stretched or retouched.
#
# brand/brand-guide-2026-12-14/ holds the compass without its square (the guide's display adaptation) and the mountain lake,
# wide and portrait. The separate files the founder named (landscape-desktop.png, landscape-mobile.png, compass-display.png)
# were not in the brand kit folder, so these were taken out of Autonuity_Brand_Guide.pdf with their pixels unchanged. When the
# founder supplies the files, put them in that folder under the same names, rewrite its SHA256SUMS and run this script again.
#
# Requires macOS (sips, swift). Run from the project root:  sh tools/scenery_assets.sh
set -eu
D="brand/brand-guide-2026-12-14"
(cd "$D" && shasum -a 256 -c SHA256SUMS)          # refuse to run on altered artwork
mkdir -p static/img/brand static/img/scenery
tmp=$(mktemp -d)

# The compass: header and footer (PNG keeps its transparency everywhere) and the home page's sky (AVIF, PNG fallback)
for s in 64 128 192; do sips -z $s $s "$D/compass-display.png" --out "static/img/brand/compass-${s}.png" >/dev/null; done
for s in 240 480 720; do
  sips -z $s $s "$D/compass-display.png" --out "static/img/brand/compass-${s}.png" >/dev/null
  sips -s format avif -s formatOptions 80 "static/img/brand/compass-${s}.png" --out "static/img/brand/compass-${s}.avif" >/dev/null
  swift tools/compare_images.swift "static/img/brand/compass-${s}.png" "static/img/brand/compass-${s}.avif"
done

# The mountain lake: the wide scene for desktops and tablets held sideways, the portrait scene for phones
scene() {  # scene <name> <widths...>
  name=$1; shift
  for w in "$@"; do
    sips --resampleWidth "$w" "$D/$name.png" --out "$tmp/$name-$w.png" >/dev/null
    sips -s format jpeg -s formatOptions 84 "$tmp/$name-$w.png" --out "static/img/scenery/$name-$w.jpg" >/dev/null
    sips -s format avif -s formatOptions 70 "$tmp/$name-$w.png" --out "static/img/scenery/$name-$w.avif" >/dev/null
    swift tools/compare_images.swift "$tmp/$name-$w.png" "static/img/scenery/$name-$w.jpg" "static/img/scenery/$name-$w.avif"
  done
}
scene landscape-desktop 960 1280 1586
scene landscape-mobile 430 645 863
rm -rf "$tmp"
echo "Scenery renditions rebuilt from the verified artwork."
