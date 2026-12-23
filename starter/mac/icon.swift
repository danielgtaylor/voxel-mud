import AppKit

// Use the same artwork as the installed web app, with the macOS mask and shadow.
let artwork = NSImage(contentsOfFile: "icon.svg")!
for n in [16, 32, 64, 128, 256, 512, 1024] {
  let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  let context = NSGraphicsContext(bitmapImageRep: rep)!
  NSGraphicsContext.current = context
  let cg = context.cgContext
  cg.scaleBy(x: CGFloat(n) / 1024, y: CGFloat(n) / 1024)
  let shape = NSBezierPath(
    roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 192, yRadius: 192)
  let shadow = NSShadow()
  shadow.shadowColor = NSColor.black.withAlphaComponent(0.34)
  shadow.shadowBlurRadius = CGFloat(n) / 45
  shadow.shadowOffset = CGSize(width: 0, height: -CGFloat(n) / 70)
  NSGraphicsContext.saveGraphicsState()
  shadow.set()
  NSColor.black.setFill()
  shape.fill()
  NSGraphicsContext.restoreGraphicsState()
  shape.addClip()
  context.imageInterpolation = .high
  artwork.draw(in: shape.bounds, from: .zero, operation: .sourceOver, fraction: 1)
  NSGraphicsContext.restoreGraphicsState()
  let png = rep.representation(using: .png, properties: [:])!
  for size in [16, 32, 128, 256, 512] where n == size || n == 2 * size {
    let filename =
      "build/KitStudio.iconset/icon_" + String(size) + "x" + String(size) + (n == size ? "" : "@2x")
      + ".png"
    try png.write(to: URL(fileURLWithPath: filename))
  }
}
