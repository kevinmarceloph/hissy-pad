import XCTest
@testable import HissyPadKit

final class WindowsTests: XCTestCase {
  func testAPlaceIsThePagesOwnWordsOrNothing() {
    XCTAssertEqual(cleanPlace("focus"), "#focus")
    XCTAssertEqual(cleanPlace("#sort/inbox"), "#sort/inbox")
    XCTAssertEqual(cleanPlace("hours/2026-12-27T14"), "#hours/2026-12-27T14")
    XCTAssertEqual(cleanPlace("focus/0b1c-2d,3e4f"), "#focus/0b1c-2d,3e4f")
    XCTAssertEqual(cleanPlace(nil), "")
    XCTAssertEqual(cleanPlace("#"), "")
    XCTAssertEqual(cleanPlace("access_token=abc&refresh_token=def"), "")
    XCTAssertEqual(cleanPlace("pad/x';alert(1)//"), "")
    XCTAssertEqual(cleanPlace(String(repeating: "a", count: 2001)), "")
  }

  func testTheWindowsThatWereOpenAreReadBackAsTheyWereKept() {
    let open = [
      SavedWindow(kind: .app, place: "#focus", frame: "10 20 900 700 0 0 1440 900 "),
      SavedWindow(kind: .card, place: "#pad/inbox", frame: "50 60 520 560 0 0 1440 900 "),
    ]
    XCTAssertEqual(savedWindows(from: windowsToSave(open)), open)
  }

  func testWhatCannotBeReadIsLeftOut() {
    XCTAssertEqual(savedWindows(from: nil), [])
    XCTAssertEqual(savedWindows(from: "windows"), [])
    let raw: [[String: Any]] = [["kind": "panel", "place": "#focus"], ["place": "#focus"], ["kind": "app", "place": "<script>", "frame": 4]]
    XCTAssertEqual(savedWindows(from: raw), [SavedWindow(kind: .app, place: "", frame: "")])
  }

  func testNoMoreThanAFewAreOpenedAgain() {
    let many = (0..<20).map { _ in SavedWindow(kind: .app, place: "#today", frame: "") }
    XCTAssertEqual(windowsToSave(many).count, maxSavedWindows)
    XCTAssertEqual(savedWindows(from: many.map { ["kind": $0.kind.rawValue, "place": $0.place, "frame": $0.frame] }).count, maxSavedWindows)
  }

  func testAWindowIsNamedForItsPlace() {
    XCTAssertEqual(windowTitle(page: "Sort · HissyPad"), "Sort")
    XCTAssertEqual(windowTitle(page: "Work · HissyPad"), "Work")
    XCTAssertEqual(windowTitle(page: "HissyPad"), "HissyPad")
    XCTAssertEqual(windowTitle(page: nil), "HissyPad")
    XCTAssertEqual(windowTitle(page: " · HissyPad"), "HissyPad")
    XCTAssertEqual(windowTitle(page: "Inbox · HissyPad", card: true), "New Item")
  }
}
