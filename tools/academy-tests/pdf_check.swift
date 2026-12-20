// AUTONUITY Academy: checks a certificate PDF with Apple's own PDF and image frameworks, independent of our code.
//   swift tools/academy-tests/pdf_check.swift <certificate.pdf> [<rendered.png>]
// Prints JSON: page count and size, the text a reader extracts, whether the PDF is tagged, the document title, link
// annotations, and every QR code CoreImage finds in the rendered page (it must decode to the verification address).
import AppKit
import CoreImage
import Foundation
import PDFKit

let args = CommandLine.arguments
guard args.count >= 2, let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else {
  print("{\"error\": \"could not open the PDF\"}")
  exit(1)
}
var out: [String: Any] = ["pages": doc.pageCount]
if let page = doc.page(at: 0) {
  let box = page.bounds(for: .mediaBox)
  out["width"] = box.width
  out["height"] = box.height
  out["text"] = page.string ?? ""
  out["links"] = page.annotations.compactMap { ($0.url?.absoluteString) }
  let scale: CGFloat = 3
  let w = Int(box.width * scale), h = Int(box.height * scale)
  let cs = CGColorSpaceCreateDeviceRGB()
  if let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                         bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.scaleBy(x: scale, y: scale)
    page.draw(with: .mediaBox, to: ctx)
    if let img = ctx.makeImage() {
      if args.count >= 3 {
        let rep = NSBitmapImageRep(cgImage: img)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: args[2]))
      }
      let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
      let found = detector?.features(in: CIImage(cgImage: img)) ?? []
      out["qr"] = found.compactMap { ($0 as? CIQRCodeFeature)?.messageString }
    }
  }
}
let attrs = doc.documentAttributes ?? [:]
out["title"] = attrs[PDFDocumentAttribute.titleAttribute] as? String ?? ""
out["author"] = attrs[PDFDocumentAttribute.authorAttribute] as? String ?? ""
if let raw = try? Data(contentsOf: URL(fileURLWithPath: args[1])) {
  let s = String(decoding: raw.prefix(4096), as: UTF8.self) + String(decoding: raw.suffix(200000), as: UTF8.self)
  out["tagged"] = s.contains("/StructTreeRoot") && s.contains("/Marked true")
}
let data = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
print(String(data: data, encoding: .utf8)!)
