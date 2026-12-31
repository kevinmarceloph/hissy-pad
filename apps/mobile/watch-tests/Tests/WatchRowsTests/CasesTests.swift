import XCTest
@testable import WatchRows

// The watch's lists against core's own answers. `cases.json` is written by
// apps/web/src/watch.test.ts from core (rows as the server sends them, a moment, and what
// core says of them), and that test fails when the file is not what core says now. So a
// rule that changes in core fails here until Rows.swift follows.
final class CasesTests: XCTestCase {
  struct Cases: Decodable {
    struct Moment: Decodable {
      let day: String
      let start: Int
      let hour: String
    }
    struct Placed: Decodable, Equatable {
      let id: String
      let part: String
    }
    struct Pad: Decodable {
      let own: [String]
      let timed: [String]
      let count: Int
    }
    struct Expect: Decodable {
      let today: [Placed]
      let hour: [String]
      let pads: [String]
      let inbox: Pad
      let p1: Pad
      let p5: Pad
      let labels: [String: String]
    }
    let now: Moment
    let rows: [WireRow]
    let expect: Expect
  }

  static let cases: Cases = {
    let url = Bundle.module.url(forResource: "cases", withExtension: "json")!
    return try! JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
  }()

  var cases: Cases { CasesTests.cases }
  var now: Slot.Now { Slot.Now(day: cases.now.day, start: cases.now.start, hour: cases.now.hour) }

  func drawing(kept: Set<String> = []) -> Outline.Drawing {
    var copy = PadCopy(user: "u")
    copy.merge(cases.rows)
    return Outline.Drawing(Outline.tree(copy.rows), now: now, kept: kept)
  }

  // A list's lines by the section they are under ("" before the first heading).
  func sections(_ list: WatchList) -> [(section: String, id: String)] {
    var section = ""
    var out: [(String, String)] = []
    for item in list.items {
      if item.kind == .section {
        section = String(item.id.dropFirst("section:".count))
      } else {
        out.append((section, item.id))
      }
    }
    return out
  }

  func testTodayListsWhatCoreLists() {
    let today = Outline.today(drawing())
    XCTAssertEqual(sections(today).map { Cases.Placed(id: $0.id, part: $0.section) }, cases.expect.today)
    XCTAssertEqual(today.count, cases.expect.today.count)
  }

  func testTheHourListsWhatCoreLists() {
    XCTAssertEqual(Outline.hour(drawing()).items.map(\.id), cases.expect.hour)
  }

  func testThePadsAndTheirLines() {
    let lists = Outline.lists(drawing())
    XCTAssertEqual(lists.map(\.id), [todayPadId, hourKeyNow, mainPadId] + cases.expect.pads)
    for (id, want) in [(mainPadId, cases.expect.inbox), ("p1", cases.expect.p1), ("p5", cases.expect.p5)] {
      guard let list = lists.first(where: { $0.id == id }) else { return XCTFail("no list \(id)") }
      let got = sections(list)
      XCTAssertEqual(got.filter { $0.section.isEmpty }.map(\.id), want.own, id)
      XCTAssertEqual(got.filter { $0.section == "timed" }.map(\.id), want.timed, id)
      XCTAssertEqual(list.count, want.count, id)
    }
    XCTAssertEqual(lists.first { $0.id == "p1" }?.name, "🏠 Home")
    XCTAssertEqual(lists.first { $0.id == "p5" }?.name, "Untitled pad")
  }

  func testASlotIsSaidAsCoreSaysIt() {
    for (slot, said) in cases.expect.labels {
      XCTAssertEqual(Slot.label(slot, now), said, slot)
    }
  }

  func testTheKindsOfLine() {
    let inbox = Outline.pad(drawing(), nil, name: "Inbox")
    func item(_ id: String) -> WatchLine? { inbox.items.first { $0.id == id } }
    XCTAssertEqual(item("i13")?.kind, .line)
    XCTAssertEqual(item("i13")?.text, "--- Errands")
    XCTAssertEqual(item("i14")?.kind, .heading)
    XCTAssertEqual(item("i14")?.subs, 2)
    XCTAssertEqual(item("i17")?.kind, .checkbox)
    XCTAssertEqual(item("i18")?.doing, true)
    XCTAssertEqual(item("i03")?.when, "Today 2pm")
    XCTAssertEqual(item("i07")?.when, "Yesterday")
    let today = Outline.today(drawing())
    XCTAssertEqual(today.items.first { $0.id == "i04" }?.when, "9am-11am")
    XCTAssertEqual(today.items.first { $0.id == "i08" }?.when, "3 days late")
    XCTAssertEqual(today.items.filter { $0.kind == .section }.map(\.text), ["Hourly Items", "Tonight", "Leftovers"])
    // What is under a header: its open lines.
    XCTAssertEqual(Outline.under(drawing(), "i14")?.items.map(\.id), ["i14a"])
  }

  func testTheDayAndTheHourItIsNow() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Manila")!
    func at(_ day: Int, _ hour: Int) -> Date { calendar.date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: 30))! }
    XCTAssertEqual(Slot.Now(start: 6, at: at(24, 14), calendar: calendar), Slot.Now(day: "2026-12-24", start: 6, hour: "2026-12-24T14"))
    // Before the day start it is still the day before, in the calendar's own hour.
    XCTAssertEqual(Slot.Now(start: 6, at: at(25, 2), calendar: calendar), Slot.Now(day: "2026-12-24", start: 6, hour: "2026-12-25T02"))
    XCTAssertEqual(Slot.Now(start: nil, at: at(25, 2), calendar: calendar), Slot.Now(day: "2026-12-25", start: 0, hour: "2026-12-25T02"))
    XCTAssertEqual(Slot.addDays("2026-12-31", 1), "2027-01-01")
    XCTAssertEqual(Slot.runs("2026-12-24T25"), [])
    XCTAssertEqual(Slot.runs("2026-12-24T09,nonsense"), [])
  }
}
