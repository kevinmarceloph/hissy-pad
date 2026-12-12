import XCTest
@testable import HissyPadKit

final class CarryOverTests: XCTestCase {
  private var library: URL!
  private let fm = FileManager.default

  override func setUpWithError() throws {
    library = fm.temporaryDirectory.appendingPathComponent("hissypad-lib-" + UUID().uuidString)
    try fm.createDirectory(at: library.appendingPathComponent("WebKit"), withIntermediateDirectories: true)
  }

  override func tearDown() {
    try? fm.removeItem(at: library)
  }

  private func write(_ text: String, _ path: String) throws {
    let file = library.appendingPathComponent(path)
    try fm.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try text.write(to: file, atomically: true, encoding: .utf8)
  }

  private func read(_ path: String) -> String? {
    try? String(contentsOf: library.appendingPathComponent(path), encoding: .utf8)
  }

  func testTheFirstLaunchUnderTheNewNameTakesACopyOfTheOldData() throws {
    try write("rows", "WebKit/ph.marcelo.hissypad.mac/WebsiteData/Default/db")
    XCTAssertEqual(carryOverWebData(to: "com.hissypad.mac", library: library), .copied(from: "ph.marcelo.hissypad.mac"))
    XCTAssertEqual(read("WebKit/com.hissypad.mac/WebsiteData/Default/db"), "rows")
    // The old data is left where it was.
    XCTAssertEqual(read("WebKit/ph.marcelo.hissypad.mac/WebsiteData/Default/db"), "rows")
    XCTAssertFalse(fm.fileExists(atPath: library.appendingPathComponent("WebKit/com.hissypad.mac.part").path))
  }

  func testDataOfItsOwnIsNeverWrittenOver() throws {
    try write("old", "WebKit/ph.marcelo.hissypad.mac/WebsiteData/Default/db")
    try write("new", "WebKit/com.hissypad.mac/WebsiteData/Default/db")
    XCTAssertEqual(carryOverWebData(to: "com.hissypad.mac", library: library), .nothing)
    XCTAssertEqual(read("WebKit/com.hissypad.mac/WebsiteData/Default/db"), "new")
  }

  func testAMacThatNeverHadTheAppHasNothingToTake() {
    XCTAssertEqual(carryOverWebData(to: "com.hissypad.mac", library: library), .nothing)
    XCTAssertFalse(fm.fileExists(atPath: library.appendingPathComponent("WebKit/com.hissypad.mac").path))
  }

  func testASecondLaunchTakesNothing() throws {
    try write("rows", "WebKit/ph.marcelo.hissypad.mac/WebsiteData/Default/db")
    _ = carryOverWebData(to: "com.hissypad.mac", library: library)
    try write("edited", "WebKit/com.hissypad.mac/WebsiteData/Default/db")
    XCTAssertEqual(carryOverWebData(to: "com.hissypad.mac", library: library), .nothing)
    XCTAssertEqual(read("WebKit/com.hissypad.mac/WebsiteData/Default/db"), "edited")
  }

  func testAnAppStillUnderTheOldNameTakesNothingFromItself() throws {
    try write("rows", "WebKit/ph.marcelo.hissypad.mac/WebsiteData/Default/db")
    XCTAssertEqual(carryOverWebData(to: "ph.marcelo.hissypad.mac", library: library), .nothing)
  }
}
