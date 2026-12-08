import XCTest
@testable import HissyPadKit

final class DragRegionsTests: XCTestCase {
  func testAPressInAnAreaMovesTheWindowButNotInAHole() {
    let regions = DragRegions(message: ["areas": [[0, 0, 240, 70]], "holes": [[180, 40, 30, 30]]])
    XCTAssertTrue(regions.moves(x: 20, y: 10))
    XCTAssertFalse(regions.moves(x: 190, y: 50))
    XCTAssertFalse(regions.moves(x: 300, y: 10))
  }

  func testTheZoomScalesThePagesPixels() {
    let regions = DragRegions(areas: [CGRect(x: 0, y: 0, width: 100, height: 40)])
    XCTAssertTrue(regions.moves(x: 150, y: 50, zoom: 2))
    XCTAssertFalse(regions.moves(x: 150, y: 50, zoom: 1))
  }

  func testAMessageItCannotReadMovesNothing() {
    let regions = DragRegions(message: ["areas": [[0, 0, "wide", 40], [0, 0, 0, 40]], "holes": "none"])
    XCTAssertEqual(regions, DragRegions())
    XCTAssertFalse(regions.moves(x: 1, y: 1))
  }
}
