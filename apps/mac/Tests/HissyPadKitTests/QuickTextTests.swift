import XCTest
@testable import HissyPadKit

final class QuickTextTests: XCTestCase {
  func testALineIsOneLine() {
    XCTAssertEqual(QuickText.clean("  a thought  "), "a thought")
    XCTAssertEqual(QuickText.clean("pasted\n  over two lines\r\n\n"), "pasted over two lines")
    XCTAssertEqual(QuickText.clean(" \n "), "")
  }

  func testItSaysHowItWent() {
    XCTAssertEqual(QuickText.said("added"), "Added to Inbox")
    XCTAssertEqual(QuickText.said("duplicate"), "Already in your pad")
    XCTAssertTrue(QuickText.said("local").contains("this Mac"))
  }
}
