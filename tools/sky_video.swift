// The home page's moving landscape (Fri Dec 18, 2026, at the founder's request): their screensaver
// "Autonuity_Midnight_Calm.mp4" (2560 x 1600, 30 frames a second, a seamless 22-second loop, no sound) in web sizes,
// with its painted compass and AUTONUITY wordmark taken out, because the page draws its own compass and a real-text
// wordmark over it (text is never part of a picture).
//
// How the painted pieces come out (measured on the screensaver; docs/30, 30.10):
// - The compass sits in a part of the sky that never moves (no change between any two frames there), so one patch,
//   made once from the first frame, covers it in every frame: a smooth fill from the surrounding sky (pull-push), with
//   the stars and grain of the sky above the compass carried in.
// - Behind the ends of the wordmark the aurora's faint rays do move, so that band is filled again in every frame, from
//   the rows just above and below it (the rays are upright, so they carry straight through), with the same carried grain.
// Nothing else changes: the aurora, the water and the mountains are the screensaver's own pixels, scaled (wide screens)
// or cropped to the shape of the portrait scene and scaled (phones). The loop needs no joining: its last frame leads
// into its first like any other two frames.
//
// Writes, from one reading of the screensaver (run from the project root):
//   static/video/midnight-calm-landscape.mp4 (H.264) and -landscape-hevc.mp4 (HEVC), 1920 x 1200
//   static/video/midnight-calm-portrait.mp4 (H.264) and -portrait-hevc.mp4 (HEVC), 540 x 1140, for phones
//   static/img/scenery/midnight-calm-desktop-{960,1280,1600}.jpg and -mobile-{430,645,758}.jpg: the first frame, the
//     still picture shown before the video plays, and instead of it (reduced motion, the site's Off setting, Save-Data)
//   content/sky-video.json: what the build needs to know (files, sizes, codec strings, the source's checksum)
// Usage: sh tools/sky_video.sh "<path to Autonuity_Midnight_Calm.mp4>"
//        add --inspect <dir> to write before-and-after crops of two frames and stop (nothing in static/ changes)
import AVFoundation
import Accelerate
import CoreGraphics
import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers
import VideoToolbox

setvbuf(stdout, nil, _IOLBF, 0)
func fail(_ message: String) -> Never { FileHandle.standardError.write((message + "\n").data(using: .utf8)!); exit(1) }

// The founder's file, unchanged (checked before anything is written)
let EXPECTED_SHA256 = "17bf1e29b2a02c750d46f52c6f5c7df039514683bfde023fdf27ff02364e0fed"
let SRC_W = 2560, SRC_H = 1600, FRAMES = 660

// The painted compass: a disc round the star and its glow. The painted wordmark: a band round the letters and theirs.
let DISC_CX = 1279.0, DISC_CY = 568.0, DISC_R = 232.0, DISC_FEATHER = 26.0
let BAND_X0 = 880, BAND_X1 = 1722, BAND_Y0 = 818, BAND_Y1 = 902, BAND_FEATHER = 18, ANCHOR_ROWS = 6
let DONOR_Y = 40, DONOR_H = 300          // the sky above the compass: its stars and grain go into both cleaned areas
let ROI_X0 = Int(DISC_CX - DISC_R - DISC_FEATHER) - 2, ROI_X1 = Int(DISC_CX + DISC_R + DISC_FEATHER) + 2
let ROI_Y0 = Int(DISC_CY - DISC_R - DISC_FEATHER) - 2, ROI_Y1 = Int(DISC_CY + DISC_R + DISC_FEATHER) + 2
// Phones: the portrait scene's shape (863 x 1822), cut from the middle of the frame
let PORTRAIT_W = 758, PORTRAIT_X = (2560 - 758) / 2

var args = Array(CommandLine.arguments.dropFirst())
var inspectDir: String? = nil
var kbps = [3000, 1100, 2200, 750]       // landscape H.264, portrait H.264, landscape HEVC, portrait HEVC (kilobits a second)
if let i = args.firstIndex(of: "--inspect") { inspectDir = args[i + 1]; args.removeSubrange(i...(i + 1)) }
if let i = args.firstIndex(of: "--rates") { kbps = args[i + 1].split(separator: ",").map { Int($0)! }; args.removeSubrange(i...(i + 1)) }
guard let srcPath = args.first else { fail("usage: sky_video <Autonuity_Midnight_Calm.mp4> [--inspect <dir>] [--rates a,b,c,d]") }

func sha256(_ path: String) -> String {
    guard let h = FileHandle(forReadingAtPath: path) else { fail("cannot read \(path)") }
    var hasher = SHA256()
    while true {
        let chunk = h.readData(ofLength: 4 << 20)
        if chunk.isEmpty { break }
        hasher.update(data: chunk)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
}
let digest = sha256(srcPath)
if digest != EXPECTED_SHA256 { fail("refused: not the verified screensaver (sha256 \(digest))") }

func smoothstep(_ e0: Double, _ e1: Double, _ x: Double) -> Double {
    let t = min(1, max(0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)
}

// MARK: pixels (BGRA, 8 bits)
@inline(__always) func rgb(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, _ x: Int, _ y: Int) -> (Float, Float, Float) {
    let p = base + y * bpr + x * 4
    return (Float(p[2]), Float(p[1]), Float(p[0]))
}
@inline(__always) func put(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, _ x: Int, _ y: Int, _ c: (Float, Float, Float), _ a: Float) {
    let p = base + y * bpr + x * 4
    func mix(_ o: UInt8, _ n: Float) -> UInt8 { UInt8(max(0, min(255, (Float(o) * (1 - a) + n * a).rounded()))) }
    p[2] = mix(p[2], c.0); p[1] = mix(p[1], c.1); p[0] = mix(p[0], c.2)
}
// Fine detail of the donor sky (stars and grain): the pixel minus its 5 x 5 neighbourhood
func detail(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, _ x: Int, _ y: Int) -> (Float, Float, Float) {
    var s = (Float(0), Float(0), Float(0))
    for dy in -2...2 { for dx in -2...2 { let c = rgb(base, bpr, x + dx, y + dy); s.0 += c.0; s.1 += c.1; s.2 += c.2 } }
    let c = rgb(base, bpr, x, y)
    return (c.0 - s.0 / 25, c.1 - s.1 / 25, c.2 - s.2 / 25)
}
// Rows of the donor strip, mirrored at its ends so no star repeats side by side
func donorRow(_ k: Int) -> Int { let m = k % (2 * DONOR_H); return DONOR_Y + (m < DONOR_H ? m : 2 * DONOR_H - 1 - m) }
// The sky nearer the horizon is hazier, with fewer and fainter stars than the top of the sky the detail comes from:
// on each row the carried detail is scaled to the strength of the real sky beside it (its root mean square).
func rowEnergy(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, _ y: Int, _ xs: [Int]) -> Float {
    if xs.isEmpty { return 0 }
    var s: Float = 0
    for x in xs { let d = detail(base, bpr, x, y); let l = (d.0 + d.1 + d.2) / 3; s += l * l }
    return s / Float(xs.count)
}
func smoothed(_ v: [Float], _ r: Int) -> [Float] {
    (0..<v.count).map { i in let lo = max(0, i - r), hi = min(v.count - 1, i + r); return v[lo...hi].reduce(0, +) / Float(hi - lo + 1) }
}
func gains(_ local: [Float], _ donor: [Float]) -> [Float] {
    let l = smoothed(local, 12), d = smoothed(donor, 12)
    return (0..<l.count).map { d[$0] > 0 ? min(1, max(0.15, (l[$0] / d[$0]).squareRoot())) : 1 }
}

// MARK: the compass patch (once, from the first frame)
struct Patch { var color: [Float]; var alpha: [Float]; let w: Int; let h: Int }

func pullPush(_ color: [Float], _ known: [Float], _ w: Int, _ h: Int) -> [Float] {
    var levels: [(c: [Float], k: [Float], w: Int, h: Int)] = []
    var c0 = color
    for i in 0..<(w * h) { for ch in 0..<3 { c0[i * 3 + ch] *= known[i] } }
    levels.append((c0, known, w, h))
    while levels.last!.w > 1 || levels.last!.h > 1 {
        let (pc, pk, pw, ph) = levels.last!
        let nw = max(1, (pw + 1) / 2), nh = max(1, (ph + 1) / 2)
        var nc = [Float](repeating: 0, count: nw * nh * 3), nk = [Float](repeating: 0, count: nw * nh)
        for y in 0..<nh { for x in 0..<nw {
            var sw: Float = 0, s = (Float(0), Float(0), Float(0))
            for dy in 0..<2 { for dx in 0..<2 {
                let j = min(ph - 1, 2 * y + dy) * pw + min(pw - 1, 2 * x + dx)
                sw += pk[j]; s.0 += pc[j * 3]; s.1 += pc[j * 3 + 1]; s.2 += pc[j * 3 + 2]
            }}
            if sw > 0 {
                let i = y * nw + x, f = min(sw, 1) / sw
                nk[i] = min(sw, 1); nc[i * 3] = s.0 * f; nc[i * 3 + 1] = s.1 * f; nc[i * 3 + 2] = s.2 * f
            }
        }}
        levels.append((nc, nk, nw, nh))
    }
    for l in stride(from: levels.count - 2, through: 0, by: -1) {
        let (cc, _, cw, chh) = levels[l + 1]
        var (fc, fk, fw, fh) = levels[l]
        for y in 0..<fh { for x in 0..<fw {
            let i = y * fw + x, m = 1 - fk[i]
            if m <= 0 { continue }
            let sx = max(0, min(Float(cw - 1), (Float(x) + 0.5) / 2 - 0.5)), sy = max(0, min(Float(chh - 1), (Float(y) + 0.5) / 2 - 0.5))
            let x0 = Int(sx), y0 = Int(sy), x1 = min(cw - 1, x0 + 1), y1 = min(chh - 1, y0 + 1), tx = sx - Float(x0), ty = sy - Float(y0)
            for ch in 0..<3 {
                let a = cc[(y0 * cw + x0) * 3 + ch] * (1 - tx) + cc[(y0 * cw + x1) * 3 + ch] * tx
                let b = cc[(y1 * cw + x0) * 3 + ch] * (1 - tx) + cc[(y1 * cw + x1) * 3 + ch] * tx
                fc[i * 3 + ch] += (a * (1 - ty) + b * ty) * m
            }
            fk[i] = 1
        }}
        levels[l] = (fc, fk, fw, fh)
    }
    return levels[0].c
}

func boxBlur(_ v: inout [Float], _ w: Int, _ h: Int, _ r: Int, _ only: [Float]) {
    var tmp = v
    for y in 0..<h { for x in 0..<w where only[y * w + x] > 0 {
        var s = (Float(0), Float(0), Float(0)); var n: Float = 0
        for dx in -r...r { let xx = min(w - 1, max(0, x + dx)); let j = (y * w + xx) * 3; s.0 += v[j]; s.1 += v[j + 1]; s.2 += v[j + 2]; n += 1 }
        let i = (y * w + x) * 3; tmp[i] = s.0 / n; tmp[i + 1] = s.1 / n; tmp[i + 2] = s.2 / n
    }}
    for y in 0..<h { for x in 0..<w where only[y * w + x] > 0 {
        var s = (Float(0), Float(0), Float(0)); var n: Float = 0
        for dy in -r...r { let yy = min(h - 1, max(0, y + dy)); let j = (yy * w + x) * 3; s.0 += tmp[j]; s.1 += tmp[j + 1]; s.2 += tmp[j + 2]; n += 1 }
        let i = (y * w + x) * 3; v[i] = s.0 / n; v[i + 1] = s.1 / n; v[i + 2] = s.2 / n
    }}
}

func compassPatch(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int) -> Patch {
    let w = ROI_X1 - ROI_X0, h = ROI_Y1 - ROI_Y0
    var color = [Float](repeating: 0, count: w * h * 3), known = [Float](repeating: 0, count: w * h), alpha = known
    for y in 0..<h { for x in 0..<w {
        let i = y * w + x, d = hypot(Double(ROI_X0 + x) - DISC_CX, Double(ROI_Y0 + y) - DISC_CY)
        // stars are left out of the sky that feeds the fill, so none smears into it
        var c = rgb(base, bpr, ROI_X0 + x, ROI_Y0 + y)
        var m = (Float(0), Float(0), Float(0))
        for dy in -2...2 { for dx in -2...2 { let n = rgb(base, bpr, ROI_X0 + x + dx, ROI_Y0 + y + dy); m.0 += n.0; m.1 += n.1; m.2 += n.2 } }
        m = (m.0 / 25, m.1 / 25, m.2 / 25)
        if (c.0 + c.1 + c.2) - (m.0 + m.1 + m.2) > 24 { c = m }
        color[i * 3] = c.0; color[i * 3 + 1] = c.1; color[i * 3 + 2] = c.2
        known[i] = d > DISC_R + 2 ? 1 : 0
        alpha[i] = Float(smoothstep(DISC_R + DISC_FEATHER, DISC_R, d))
    }}
    var localE = [Float](repeating: 0, count: h), donorE = localE
    for y in 0..<h {
        let yy = ROI_Y0 + y, mirrored = y % (2 * DONOR_H) >= DONOR_H
        let xs = (Int(DISC_CX) - 420...Int(DISC_CX) + 420).filter { hypot(Double($0) - DISC_CX, Double(yy) - DISC_CY) > DISC_R + DISC_FEATHER + 4 }
        localE[y] = rowEnergy(base, bpr, yy, xs)
        donorE[y] = rowEnergy(base, bpr, donorRow(y), Array((ROI_X0 + (mirrored ? 97 : 0))..<(ROI_X1 + (mirrored ? 97 : 0))))
    }
    let gain = gains(localE, donorE)
    var fill = pullPush(color, known, w, h)
    boxBlur(&fill, w, h, 6, alpha)
    boxBlur(&fill, w, h, 6, alpha)
    for y in 0..<h { for x in 0..<w where alpha[y * w + x] > 0 {
        // the mirrored half of the strip is also moved sideways, so no star pattern lines up with another
        let mirrored = y % (2 * DONOR_H) >= DONOR_H
        let i = (y * w + x) * 3, d = detail(base, bpr, ROI_X0 + x + (mirrored ? 97 : 0), donorRow(y))
        fill[i] += d.0 * gain[y]; fill[i + 1] += d.1 * gain[y]; fill[i + 2] += d.2 * gain[y]
    }}
    return Patch(color: fill, alpha: alpha, w: w, h: h)
}

// The band's carried grain, made once (static, like the stars it comes from)
let BAND_L = BAND_X0 - BAND_FEATHER, BAND_R = BAND_X1 + BAND_FEATHER, BAND_N = BAND_R - BAND_L + 1, BAND_ROWS = BAND_Y1 - BAND_Y0 + 1
func bandGrain(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int) -> [Float] {
    var g = [Float](repeating: 0, count: BAND_N * BAND_ROWS * 3)
    // the real sky just above the band (away from the compass) and just below it
    let xsAbove = (BAND_X0...BAND_X1).filter { abs($0 - Int(DISC_CX)) >= 170 }, xsBelow = Array(BAND_X0...BAND_X1)
    var above: Float = 0, below: Float = 0
    for k in 6...36 { above += rowEnergy(base, bpr, BAND_Y0 - k, xsAbove); below += rowEnergy(base, bpr, BAND_Y1 + k, xsBelow) }
    above /= 31; below /= 31
    var localE = [Float](repeating: 0, count: BAND_ROWS), donorE = localE
    for r in 0..<BAND_ROWS {
        let t = Float(r + 1) / Float(BAND_ROWS + 1)
        localE[r] = above * (1 - t) + below * t
        donorE[r] = rowEnergy(base, bpr, DONOR_Y + r, Array(BAND_L...BAND_R))
    }
    let gain = gains(localE, donorE)
    for r in 0..<BAND_ROWS { for x in 0..<BAND_N {
        let d = detail(base, bpr, BAND_R - x, DONOR_Y + r)      // the top of the strip, turned left to right
        let i = (r * BAND_N + x) * 3; g[i] = d.0 * gain[r]; g[i + 1] = d.1 * gain[r]; g[i + 2] = d.2 * gain[r]
    }}
    return g
}

func clean(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, _ patch: Patch, _ grain: [Float]) {
    for y in 0..<patch.h { for x in 0..<patch.w {
        let a = patch.alpha[y * patch.w + x]
        if a <= 0 { continue }
        let i = (y * patch.w + x) * 3
        put(base, bpr, ROI_X0 + x, ROI_Y0 + y, (patch.color[i], patch.color[i + 1], patch.color[i + 2]), a)
    }}
    // the wordmark band, from this frame's own rows above and below it
    var top = [Float](repeating: 0, count: BAND_N * 3), bottom = top
    for x in 0..<BAND_N { for k in 1...ANCHOR_ROWS {
        let t = rgb(base, bpr, BAND_L + x, BAND_Y0 - k), b = rgb(base, bpr, BAND_L + x, BAND_Y1 + k)
        top[x * 3] += t.0; top[x * 3 + 1] += t.1; top[x * 3 + 2] += t.2
        bottom[x * 3] += b.0; bottom[x * 3 + 1] += b.1; bottom[x * 3 + 2] += b.2
    }}
    func soften(_ v: [Float]) -> [Float] {
        var o = v
        for x in 0..<BAND_N { for ch in 0..<3 {
            var s: Float = 0; var n: Float = 0
            for dx in -4...4 { let xx = min(BAND_N - 1, max(0, x + dx)); s += v[xx * 3 + ch]; n += 1 }
            o[x * 3 + ch] = s / n / Float(ANCHOR_ROWS)
        }}
        return o
    }
    top = soften(top); bottom = soften(bottom)
    let span = Float((BAND_Y1 + 1) - (BAND_Y0 - 1))
    for r in 0..<BAND_ROWS {
        let t = Float(r + 1) / span
        for x in 0..<BAND_N {
            let ax = BAND_L + x
            let edge = ax < BAND_X0 ? Double(ax - BAND_L) / Double(BAND_FEATHER) : ax > BAND_X1 ? Double(BAND_R - ax) / Double(BAND_FEATHER) : 1
            let a = Float(smoothstep(0, 1, edge))
            let i = x * 3, g = (r * BAND_N + x) * 3
            put(base, bpr, ax, BAND_Y0 + r, (top[i] * (1 - t) + bottom[i] * t + grain[g],
                                             top[i + 1] * (1 - t) + bottom[i + 1] * t + grain[g + 1],
                                             top[i + 2] * (1 - t) + bottom[i + 2] * t + grain[g + 2]), a)
        }
    }
}

// MARK: pictures
func scaled(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, crop: (Int, Int, Int, Int), _ w: Int, _ h: Int) -> [UInt8] {
    var out = [UInt8](repeating: 0, count: w * h * 4)
    out.withUnsafeMutableBytes { d in
        var s = vImage_Buffer(data: UnsafeMutableRawPointer(base + crop.1 * bpr + crop.0 * 4), height: vImagePixelCount(crop.3),
                              width: vImagePixelCount(crop.2), rowBytes: bpr)
        var t = vImage_Buffer(data: d.baseAddress, height: vImagePixelCount(h), width: vImagePixelCount(w), rowBytes: w * 4)
        if crop.2 == w && crop.3 == h { vImageCopyBuffer(&s, &t, 4, vImage_Flags(kvImageNoFlags)) }
        else { vImageScale_ARGB8888(&s, &t, nil, vImage_Flags(kvImageHighQualityResampling)) }
    }
    return out
}
func save(_ bgra: [UInt8], _ w: Int, _ h: Int, _ path: String, jpeg: Bool) {
    var b = bgra
    b.withUnsafeMutableBytes { p in
        let ctx = CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        let img = ctx.makeImage()!
        let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL,
                                                   (jpeg ? UTType.jpeg : UTType.png).identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, img, jpeg ? [kCGImageDestinationLossyCompressionQuality: 0.74] as CFDictionary : nil)
        if !CGImageDestinationFinalize(dest) { fail("could not write \(path)") }
    }
}

// MARK: videos
final class Rendition {
    let path: String, w: Int, h: Int, crop: (Int, Int, Int, Int)
    let writer: AVAssetWriter, input: AVAssetWriterInput, adaptor: AVAssetWriterInputPixelBufferAdaptor
    var started = false
    init(_ path: String, _ codec: AVVideoCodecType, _ w: Int, _ h: Int, crop: (Int, Int, Int, Int), kbps: Int) {
        self.path = path; self.w = w; self.h = h; self.crop = crop
        try? FileManager.default.removeItem(atPath: path)
        writer = try! AVAssetWriter(outputURL: URL(fileURLWithPath: path), fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true          // the index first, so playback starts before the whole file arrives
        // Frame reordering (B-frames) only for HEVC (Dec 18, 2026, measured with video_seam): with it, H.264 coded its last
        // frames unlike the rest, a double step at the loop point; without it, HEVC pulsed every third frame.
        var comp: [String: Any] = [AVVideoAverageBitRateKey: kbps * 1000, AVVideoMaxKeyFrameIntervalKey: FRAMES,
                                   AVVideoExpectedSourceFrameRateKey: 30, AVVideoAllowFrameReorderingKey: codec == .hevc]
        if codec == .h264 {
            comp[AVVideoProfileLevelKey] = AVVideoProfileLevelH264HighAutoLevel
            comp[AVVideoH264EntropyModeKey] = AVVideoH264EntropyModeCABAC
        } else {
            comp[AVVideoProfileLevelKey] = kVTProfileLevel_HEVC_Main_AutoLevel as String
        }
        input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: codec, AVVideoWidthKey: w, AVVideoHeightKey: h, AVVideoCompressionPropertiesKey: comp,
            AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                                        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                                        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]])
        input.expectsMediaDataInRealTime = false
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
        writer.add(input)
        if !writer.startWriting() { fail("\(path): \(writer.error?.localizedDescription ?? "cannot start")") }
    }
    func append(_ base: UnsafeMutablePointer<UInt8>, _ bpr: Int, _ pts: CMTime) {
        if !started { writer.startSession(atSourceTime: pts); started = true }
        var pb: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
        guard let dst = pb else { fail("\(path): no pixel buffer") }
        CVPixelBufferLockBaseAddress(dst, [])
        var s = vImage_Buffer(data: UnsafeMutableRawPointer(base + crop.1 * bpr + crop.0 * 4), height: vImagePixelCount(crop.3),
                              width: vImagePixelCount(crop.2), rowBytes: bpr)
        var t = vImage_Buffer(data: CVPixelBufferGetBaseAddress(dst), height: vImagePixelCount(h), width: vImagePixelCount(w),
                              rowBytes: CVPixelBufferGetBytesPerRow(dst))
        vImageScale_ARGB8888(&s, &t, nil, vImage_Flags(kvImageHighQualityResampling))
        CVPixelBufferUnlockBaseAddress(dst, [])
        while !input.isReadyForMoreMediaData { usleep(2000) }
        if !adaptor.append(dst, withPresentationTime: pts) { fail("\(path): \(writer.error?.localizedDescription ?? "append failed")") }
    }
    func finish() {
        input.markAsFinished()
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        if writer.status != .completed { fail("\(path): \(writer.error?.localizedDescription ?? "not completed")") }
        // the writer's own working copies ("<name>.sb-...") can outlive it: take them away
        let url = URL(fileURLWithPath: path), folder = url.deletingLastPathComponent().path
        for f in (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? [] where f.hasPrefix(url.lastPathComponent + ".sb-") {
            try? FileManager.default.removeItem(atPath: folder + "/" + f)
        }
    }
}

// The exact codec string a browser checks (RFC 6381), read back from the written file
func codecString(_ path: String) -> String {
    let track = AVURLAsset(url: URL(fileURLWithPath: path)).tracks(withMediaType: .video)[0]
    let fd = track.formatDescriptions[0] as! CMFormatDescription
    let atoms = CMFormatDescriptionGetExtension(fd, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms) as! [String: Any]
    if let avcC = atoms["avcC"] as? Data {
        let b = [UInt8](avcC)
        return String(format: "avc1.%02X%02X%02X", b[1], b[2], b[3])
    }
    let b = [UInt8](atoms["hvcC"] as! Data)
    let space = ["", "A", "B", "C"][Int(b[1] >> 6)], tier = (b[1] >> 5) & 1 == 1 ? "H" : "L", profile = Int(b[1] & 0x1F)
    var compat = UInt32(b[2]) << 24 | UInt32(b[3]) << 16 | UInt32(b[4]) << 8 | UInt32(b[5])
    var reversed: UInt32 = 0
    for _ in 0..<32 { reversed = (reversed << 1) | (compat & 1); compat >>= 1 }
    var constraints = Array(b[6...11])
    while let last = constraints.last, last == 0 { constraints.removeLast() }
    let tail = constraints.map { String(format: "%X", $0) }.joined(separator: ".")
    return "hvc1.\(space)\(profile).\(String(reversed, radix: 16, uppercase: true)).\(tier)\(b[12])" + (tail.isEmpty ? "" : ".\(tail)")
}

// MARK: one reading of the screensaver
let asset = AVURLAsset(url: URL(fileURLWithPath: srcPath))
guard let track = asset.tracks(withMediaType: .video).first, Int(track.naturalSize.width) == SRC_W, Int(track.naturalSize.height) == SRC_H
else { fail("unexpected video") }
let reader = try! AVAssetReader(asset: asset)
let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
output.alwaysCopiesSampleData = false
reader.add(output)
reader.startReading()

let full = (0, 0, SRC_W, SRC_H), tall = (PORTRAIT_X, 0, PORTRAIT_W, SRC_H)
let names = ["midnight-calm-landscape.mp4", "midnight-calm-portrait.mp4", "midnight-calm-landscape-hevc.mp4", "midnight-calm-portrait-hevc.mp4"]
var renditions: [Rendition] = []
if inspectDir == nil {
    try? FileManager.default.createDirectory(atPath: "static/video", withIntermediateDirectories: true)
    try? FileManager.default.createDirectory(atPath: "static/img/scenery", withIntermediateDirectories: true)
    renditions = [Rendition("static/video/" + names[0], .h264, 1920, 1200, crop: full, kbps: kbps[0]),
                  Rendition("static/video/" + names[1], .h264, 540, 1140, crop: tall, kbps: kbps[1]),
                  Rendition("static/video/" + names[2], .hevc, 1920, 1200, crop: full, kbps: kbps[2]),
                  Rendition("static/video/" + names[3], .hevc, 540, 1140, crop: tall, kbps: kbps[3])]
}
var patch: Patch? = nil
var grain: [Float] = []
var n = 0
while let sample = output.copyNextSampleBuffer() {
    autoreleasepool {
        guard let pb = CMSampleBufferGetImageBuffer(sample) else { return }
        CVPixelBufferLockBaseAddress(pb, [])
        let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self), bpr = CVPixelBufferGetBytesPerRow(pb)
        if patch == nil { patch = compassPatch(base, bpr); grain = bandGrain(base, bpr) }
        let region = (760, 300, 1040, 680)
        if let dir = inspectDir, n == 0 || n == 330 {
            save(scaled(base, bpr, crop: region, 1040, 680), 1040, 680, "\(dir)/frame\(n)-before.png", jpeg: false)
        }
        clean(base, bpr, patch!, grain)
        if let dir = inspectDir, n == 0 || n == 330 {
            save(scaled(base, bpr, crop: region, 1040, 680), 1040, 680, "\(dir)/frame\(n)-after.png", jpeg: false)
            save(scaled(base, bpr, crop: full, 1280, 800), 1280, 800, "\(dir)/frame\(n)-whole.png", jpeg: false)
        }
        if inspectDir == nil {
            if n == 0 {
                for w in [960, 1280, 1600] { save(scaled(base, bpr, crop: full, w, w * 10 / 16), w, w * 10 / 16, "static/img/scenery/midnight-calm-desktop-\(w).jpg", jpeg: true) }
                for (w, h) in [(430, 908), (645, 1362), (758, 1600)] { save(scaled(base, bpr, crop: tall, w, h), w, h, "static/img/scenery/midnight-calm-mobile-\(w).jpg", jpeg: true) }
            }
            let pts = CMSampleBufferGetPresentationTimeStamp(sample)
            for r in renditions { r.append(base, bpr, pts) }
        }
        CVPixelBufferUnlockBaseAddress(pb, [])
        n += 1
    }
    if inspectDir != nil && n > 330 { break }
}
if inspectDir != nil { print("inspection pictures written to \(inspectDir!) (\(n) frames read)"); exit(0) }
if reader.status != .completed { fail("reading stopped: \(reader.error?.localizedDescription ?? "unknown")") }
if n != FRAMES { fail("expected \(FRAMES) frames, read \(n)") }
for r in renditions { r.finish() }

var videos: [[String: Any]] = []
for (i, r) in renditions.enumerated() {
    let bytes = (try! FileManager.default.attributesOfItem(atPath: r.path)[.size] as! NSNumber).intValue
    let codec = codecString(r.path)
    videos.append(["src": "/static/video/" + names[i], "type": "video/mp4; codecs=\"\(codec)\"", "width": r.w, "height": r.h,
                   "media": i % 2 == 1 ? "(max-aspect-ratio: 4/5)" : "", "bytes": bytes, "kbps": kbps[i]])
    print(String(format: "%@  %@  %dx%d  %.2f MB", names[i], codec, r.w, r.h, Double(bytes) / 1_000_000))
}
// Phones first, and HEVC before H.264 in each pair: a browser takes the first source it can play
let order = [3, 1, 2, 0]
let manifest: [String: Any] = ["_about": "Written by tools/sky_video.sh from the founder's screensaver (Dec 18, 2026); the home page reads it when content/pages/home.json names it (hero.scenery). Do not edit by hand: run the tool again.",
                               "source": "Autonuity_Midnight_Calm.mp4", "source_sha256": digest, "frames": FRAMES, "fps": 30,
                               "videos": order.map { videos[$0] },
                               "stills": ["desktop": ["widths": [960, 1280, 1600], "width": 1600, "height": 1000], "mobile": ["widths": [430, 645, 758], "width": 758, "height": 1600]]]
let json = try! JSONSerialization.data(withJSONObject: manifest, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
try! (json + Data("\n".utf8)).write(to: URL(fileURLWithPath: "content/sky-video.json"))
print("frames: \(n); manifest: content/sky-video.json")
