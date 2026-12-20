// The two masters behind the favicon and the app icons, made from the founder's app icon (Dec 18, 2026):
// brand/originals/Midnight North Star Glass Icon.png, a rounded tile on a transparent 1254 px square.
//
//   TILE  the tile itself: the empty, see-through margin around it is trimmed to a square centred on the tile.
//         The cut is an exact pixel crop (no resampling) and nothing of the tile is cut. Used for the favicons, which
//         browsers draw as they are, so the rounded corners show on any tab colour.
//   APP   the same square placed on Midnight #011021, with no transparency left. Used for the app icons (Apple touch
//         icon, the manifest's icons, the Desktop shortcut): macOS and iOS round app icons themselves, and macOS 26
//         puts any app icon with see-through corners on a light grey tile.
//
// Nothing is redrawn or recoloured; the sizes are then made by scaling only (tools/app_icon_assets.sh).
// Usage: swift tools/app_icon.swift ORIGINAL.png TILE.png APP.png
import AppKit
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count == 4 else { print("usage: swift tools/app_icon.swift ORIGINAL.png TILE.png APP.png"); exit(2) }
guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let original = CGImageSourceCreateImageAtIndex(source, 0, nil) else { print("cannot read \(args[1])"); exit(1) }
let w = original.width, h = original.height

// Find the tile: the pixels at least a quarter opaque (the artwork's faint specks further out are left behind).
var rgba = [UInt8](repeating: 0, count: w * h * 4)
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
let reader = CGContext(data: &rgba, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: srgb,
                       bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
reader.draw(original, in: CGRect(x: 0, y: 0, width: w, height: h))
var minX = w, maxX = -1, minY = h, maxY = -1
for y in 0..<h {
    for x in 0..<w where rgba[(y * w + x) * 4 + 3] >= 64 {
        minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
    }
}
guard maxX >= 0 else { print("no tile found: the image is empty"); exit(1) }

// The smallest square holding the tile, centred on it and kept inside the picture.
let side = max(maxX - minX + 1, maxY - minY + 1)
guard side <= min(w, h) else { print("the tile does not fit in a square of the picture"); exit(1) }
let left = min(max(0, (minX + maxX + 1 - side) / 2), w - side)
let top = min(max(0, (minY + maxY + 1 - side) / 2), h - side)
guard let tile = original.cropping(to: CGRect(x: left, y: top, width: side, height: side)) else { print("crop failed"); exit(1) }
print("tile \(maxX - minX + 1) x \(maxY - minY + 1) px at (\(minX), \(minY)); square \(side) px from (\(left), \(top)) of \(w) x \(h)")

func save(_ image: CGImage, _ path: String) {
    guard let out = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil)
    else { print("cannot write \(path)"); exit(1) }
    CGImageDestinationAddImage(out, image, nil)
    guard CGImageDestinationFinalize(out) else { print("cannot write \(path)"); exit(1) }
}
save(tile, args[2])

// The app icon master: Midnight first, then the tile at the same size (no scaling), and no alpha channel.
let flat = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: srgb,
                     bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
flat.setFillColor(CGColor(srgbRed: 0x01 / 255.0, green: 0x10 / 255.0, blue: 0x21 / 255.0, alpha: 1))  // Midnight #011021
flat.fill(CGRect(x: 0, y: 0, width: side, height: side))
flat.draw(tile, in: CGRect(x: 0, y: 0, width: side, height: side))
save(flat.makeImage()!, args[3])
print("wrote \(args[2]) (transparent corners) and \(args[3]) (on Midnight)")
