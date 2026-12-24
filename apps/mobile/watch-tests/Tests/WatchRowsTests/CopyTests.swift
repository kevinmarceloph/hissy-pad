import XCTest
@testable import WatchRows

// What the watch does to its own copy of the rows: a Done and its undo, a line made with a
// time, and a file kept by a build from before.
final class CopyTests: XCTestCase {
  let now = Slot.Now(day: "2026-12-24", start: 6, hour: "2026-12-24T14")

  func twoLines() -> PadCopy {
    var c = PadCopy(user: "u")
    c.rows["a"] = Row(id: "a", rank: "a1", text: "One", updated: 100)
    c.rows["b"] = Row(id: "b", rank: "a2", text: "Two", updated: 100)
    c.clock = 100
    return c
  }

  func testADoneIsTakenBack() {
    var c = twoLines()
    XCTAssertTrue(c.done("a", now: 200))
    XCTAssertFalse(c.reopen("b", now: 250), "a line that is not crossed out")
    XCTAssertTrue(c.reopen("a", now: 300))
    XCTAssertEqual(c.rows["a"]?.done, false)
    XCTAssertEqual(c.rows["a"]?.updated, 300)
    // Both are sent, the Done first: the server ends on the later one.
    XCTAssertEqual(c.pending, [DonePatch(id: "a", at: 200), DonePatch(id: "a", at: 300, open: true)])
    XCTAssertEqual(c.unsent, 2)
  }

  func testALineCrossedOutStaysListedUntilItIsLetGoOf() {
    var c = twoLines()
    _ = c.done("a", now: 200)
    let tree = Outline.tree(c.rows)
    XCTAssertEqual(Outline.pad(Outline.Drawing(tree, now: now), nil, name: "Inbox").items.map(\.id), ["b"])
    let kept = Outline.pad(Outline.Drawing(tree, now: now, kept: ["a"]), nil, name: "Inbox")
    XCTAssertEqual(kept.items.map(\.id), ["a", "b"])
    XCTAssertEqual(kept.items.first?.done, true)
    XCTAssertEqual(kept.count, 1, "a line that is done is not left to do")
  }

  func testAnOlderRowFromTheServerDoesNotUndoWhatIsHeldHere() {
    var c = twoLines()
    _ = c.done("a", now: 200)
    _ = c.reopen("a", now: 300)
    let wire = try! JSONDecoder().decode([WireRow].self, from: Data(#"[{"id":"a","parent_id":null,"rank":"a1","text":"One","done":true,"pad":false,"updated_at":"1970-01-01T00:00:00.250Z","deleted_at":null,"synced_at":"2026-12-24T00:00:00Z"}]"#.utf8))
    c.merge(wire)
    XCTAssertEqual(c.rows["a"]?.done, false)
  }

  func testALineMadeInTodayOrTheHourIsAnInboxLineWithItsTime() {
    var c = twoLines()
    let id = c.add("Call the bank", pad: nil, slot: now.day, now: 400)!
    XCTAssertEqual(c.rows[id]?.slot, "2026-12-24")
    XCTAssertNil(c.rows[id]?.parent)
    XCTAssertEqual(c.added?.first?.slot, "2026-12-24")
    let d = Outline.Drawing(Outline.tree(c.rows), now: now)
    XCTAssertEqual(Outline.today(d).items.map(\.id), [id])
    let inbox = Outline.pad(d, nil, name: "Inbox")
    XCTAssertEqual(inbox.items.map(\.id), ["a", "b", "section:timed", id])
    XCTAssertEqual(inbox.count, 2)
    let hour = c.add("Now this", pad: nil, slot: now.hour, now: 500)!
    XCTAssertEqual(Outline.hour(Outline.Drawing(Outline.tree(c.rows), now: now)).items.map(\.id), [hour])
  }

  // A file written before the watch read the newer columns still reads, with what it held to send.
  func testAFileFromBeforeStillReads() throws {
    let old = #"{"user":"u","rows":{"a":{"id":"a","rank":"a1","text":"One","done":false,"pad":false,"deleted":false,"updated":100}},"pending":[{"id":"a","at":200}],"added":[{"id":"n","rank":"a0","text":"New","at":150}],"clock":200,"epoch":2}"#
    let c = try JSONDecoder().decode(PadCopy.self, from: Data(old.utf8))
    XCTAssertEqual(c.pending, [DonePatch(id: "a", at: 200)])
    XCTAssertNil(c.added?.first?.slot)
    XCTAssertNil(c.rows["a"]?.slot)
    XCTAssertNotEqual(c.epoch, PadCopy.columnsEpoch, "every row is fetched once more")
    // And what a copy holds to send goes over to a fresh one, a line's time with it.
    var from = PadCopy(user: "u")
    _ = from.add("Later today", pad: nil, slot: "2026-12-24", now: 600)
    var fresh = PadCopy(user: "u")
    fresh.takeUnsent(from: from)
    XCTAssertEqual(fresh.rows.values.first?.slot, "2026-12-24")
  }

  func testAReminderComesBackWhenTheDayStarts() {
    var r = Row(id: "x", rank: "a1", text: "Back tomorrow", updated: 1)
    r.out = "2026-12-25"
    XCTAssertTrue(r.away(today: "2026-12-24"))
    XCTAssertFalse(r.away(today: "2026-12-25"))
  }
}
