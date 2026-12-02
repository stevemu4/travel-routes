import AppKit
import Foundation

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let assets = root.appendingPathComponent("assets", isDirectory: true)

func pngData(_ image: NSImage) throws -> Data {
    guard let tiff = image.tiffRepresentation,
          let bitmap = NSBitmapImageRep(data: tiff),
          let data = bitmap.representation(using: .png, properties: [:]) else {
        throw NSError(domain: "TravelAssets", code: 1)
    }
    return data
}

func drawText(_ text: String, rect: NSRect, size: CGFloat, weight: NSFont.Weight, color: NSColor) {
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byWordWrapping
    let attributes: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: size, weight: weight),
        .foregroundColor: color,
        .paragraphStyle: style,
        .kern: size > 30 ? -1.8 : 1.2,
    ]
    (text as NSString).draw(in: rect, withAttributes: attributes)
}

func socialCard(title: String, subtitle: String, filename: String) throws {
    let size = NSSize(width: 1200, height: 630)
    let image = NSImage(size: size)
    image.lockFocus()
    let rect = NSRect(origin: .zero, size: size)
    NSGradient(colors: [
        NSColor(calibratedRed: 0.05, green: 0.06, blue: 0.18, alpha: 1),
        NSColor(calibratedRed: 0.14, green: 0.16, blue: 0.43, alpha: 1),
        NSColor(calibratedRed: 0.47, green: 0.31, blue: 0.73, alpha: 1),
    ])!.draw(in: rect, angle: -18)

    for (inset, alpha) in [(70.0, 0.16), (125.0, 0.10), (185.0, 0.07)] {
        let ring = NSBezierPath(ovalIn: NSRect(x: 690 - inset, y: 50 - inset, width: 620 + inset * 2, height: 620 + inset * 2))
        NSColor.white.withAlphaComponent(alpha).setStroke()
        ring.lineWidth = 2
        ring.stroke()
    }

    drawText("TRAVEL ROUTES", rect: NSRect(x: 74, y: 505, width: 520, height: 40), size: 22, weight: .bold, color: NSColor(calibratedRed: 0.78, green: 0.79, blue: 1.0, alpha: 1))
    drawText(title, rect: NSRect(x: 70, y: 210, width: 820, height: 245), size: 72, weight: .bold, color: .white)
    drawText(subtitle, rect: NSRect(x: 74, y: 105, width: 760, height: 70), size: 25, weight: .medium, color: NSColor.white.withAlphaComponent(0.76))
    drawText("travel.auspex-ai.cn", rect: NSRect(x: 74, y: 48, width: 520, height: 34), size: 18, weight: .medium, color: NSColor.white.withAlphaComponent(0.58))
    image.unlockFocus()
    try pngData(image).write(to: assets.appendingPathComponent(filename))
}

func icon(size: CGFloat, filename: String) throws {
    let image = NSImage(size: NSSize(width: size, height: size))
    image.lockFocus()
    let rect = NSRect(x: 0, y: 0, width: size, height: size)
    NSGradient(colors: [
        NSColor(calibratedRed: 0.06, green: 0.07, blue: 0.20, alpha: 1),
        NSColor(calibratedRed: 0.39, green: 0.38, blue: 0.86, alpha: 1),
    ])!.draw(in: rect, angle: -35)
    let route = NSBezierPath()
    route.move(to: NSPoint(x: size * 0.23, y: size * 0.28))
    route.curve(to: NSPoint(x: size * 0.72, y: size * 0.75), controlPoint1: NSPoint(x: size * 0.36, y: size * 0.62), controlPoint2: NSPoint(x: size * 0.58, y: size * 0.42))
    NSColor.white.withAlphaComponent(0.92).setStroke()
    route.lineWidth = size * 0.055
    route.lineCapStyle = .round
    route.stroke()
    for point in [NSPoint(x: size * 0.23, y: size * 0.28), NSPoint(x: size * 0.72, y: size * 0.75)] {
        NSColor.white.setFill()
        NSBezierPath(ovalIn: NSRect(x: point.x - size * 0.055, y: point.y - size * 0.055, width: size * 0.11, height: size * 0.11)).fill()
    }
    image.unlockFocus()
    try pngData(image).write(to: assets.appendingPathComponent(filename))
}

try socialCard(title: "把旅程放进地图里。", subtitle: "路线、每日停靠点与住宿安排", filename: "og-home.png")
try socialCard(title: "冰岛南岸 · 七天自驾", subtitle: "雷克雅未克 → 黄金圈 → 维克 → 冰河湖 → 霍芬", filename: "og-iceland.png")
try icon(size: 512, filename: "icon-512.png")
try icon(size: 180, filename: "apple-touch-icon.png")
try icon(size: 64, filename: "favicon.png")
