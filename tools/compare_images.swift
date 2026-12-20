// Brand fidelity check: mean absolute per-channel difference (0–255) between two images
// of the same size. Used to confirm that web renditions (AVIF/JPEG) of the official logo
// files differ from the scaled PNG only by compression noise, never by recolouring.
//
// Usage: swift tools/compare_images.swift reference.png candidate.avif [more candidates...]
import AppKit
import CoreGraphics
import Foundation

func rgba(_ path: String) -> (pixels: [UInt8], width: Int, height: Int)? {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    let w = img.width, h = img.height
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                              space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    return (buf, w, h)
}

let args = CommandLine.arguments
guard args.count >= 3, let ref = rgba(args[1]) else {
    print("usage: swift compare_images.swift reference candidate...")
    exit(2)
}
var worst = 0.0
for path in args.dropFirst(2) {
    guard let cand = rgba(path) else { print("cannot read \(path)"); exit(1) }
    guard cand.width == ref.width, cand.height == ref.height else {
        print("\(path): size \(cand.width)x\(cand.height) differs from reference \(ref.width)x\(ref.height)")
        exit(1)
    }
    var total = 0.0
    var count = 0.0
    var means = [0.0, 0.0, 0.0]
    for i in stride(from: 0, to: ref.pixels.count, by: 4) {
        for c in 0..<3 {
            let d = abs(Double(ref.pixels[i + c]) - Double(cand.pixels[i + c]))
            total += d
            means[c] += Double(cand.pixels[i + c]) - Double(ref.pixels[i + c])
        }
        count += 3
    }
    let mad = total / count
    let px = count / 3
    worst = max(worst, mad)
    print(String(format: "%@  mean |diff| %.2f/255  colour shift R %+.2f G %+.2f B %+.2f",
                 (path as NSString).lastPathComponent, mad, means[0] / px, means[1] / px, means[2] / px))
}
exit(worst <= 4.0 ? 0 : 1)
