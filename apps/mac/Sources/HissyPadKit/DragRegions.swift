import CoreGraphics
import Foundation

// Where a press on the page moves the window: the empty places where a title bar would be
// (the top of the sidebar, the column's title, the strip under the window's buttons). The
// page says where they are (apps/web/src/platform/dragRegions.ts), in its own pixels from
// the top left, with holes for what is pressed there (buttons, menus).
public struct DragRegions: Equatable {
  public var areas: [CGRect]
  public var holes: [CGRect]

  public init(areas: [CGRect] = [], holes: [CGRect] = []) {
    self.areas = areas
    self.holes = holes
  }

  // From the page's message: `areas` and `holes`, each a list of [x, y, width, height].
  public init(message body: [String: Any]) {
    func rects(_ key: String) -> [CGRect] {
      guard let list = body[key] as? [[Any]] else { return [] }
      return list.compactMap { r in
        let n = r.compactMap { ($0 as? NSNumber)?.doubleValue }
        guard n.count == 4, n[2] > 0, n[3] > 0 else { return nil }
        return CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
      }
    }
    self.init(areas: rects("areas"), holes: rects("holes"))
  }

  // A point in the view's own points from the top left; `zoom` is the page's zoom, so a
  // page pixel is `zoom` points.
  public func moves(x: Double, y: Double, zoom: Double = 1) -> Bool {
    let z = zoom > 0 ? zoom : 1
    let at = CGPoint(x: x / z, y: y / z)
    return areas.contains { $0.contains(at) } && !holes.contains { $0.contains(at) }
  }
}
