// The watch's own copy of the `nodes` table, and what it draws from it. The same rules as
// the apps, in Swift, because the watch cannot run the shared packages:
//   Outline.pads   packages/core/src/tree.ts (buildIndex) + packages/state/src/widget.ts
//                  (widgetSnapshot): which lines are open, in which pad, in what order
//   PadCopy.merge  packages/core/src/sync/engine.ts (pullNew): the newer updated_at wins,
//                  and the server's row over one of the same updated_at
//   PadCopy.tick   packages/core/src/clock.ts
//   PadCopy.add    packages/state/src/widget.ts (cmdAddToPad): a new line at the top of a pad
//   Rank.before    packages/core/src/rank.ts (between(null, b))
//   Slot           packages/core/src/slot.ts: a slot's shapes, the day a line is in
//                  (dayPlace), how a slot is said (slotLabel)
//   Outline.lists  packages/core/src/slot.ts (slotTops, scopeSlot's order for a day),
//                  schedule.ts (shelveTimed: a pad's lines with a time go last) and
//                  packages/state/src/pads.ts (padList's counts)
// apps/mobile/watch-tests holds the last two to core's own answers: `cases.json` is read by a
// Swift test and by apps/web/src/watch.test.ts.
// Change them together. Foundation only, so this file also compiles and runs on a Mac.
import Foundation

// Timestamps: ISO strings on the wire, whole milliseconds here (what the apps compare).
enum Stamp {
  private static let plain: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    return f
  }()
  private static let millis: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
  }()

  // Postgres writes zero to six fraction digits ("…:53+00:00", "…:53.6+00:00",
  // "…:53.605171+00:00"). The fraction is read by hand and cut to milliseconds, as a
  // JavaScript Date does.
  static func ms(_ iso: String) -> Int64? {
    var text = iso
    var fraction: Int64 = 0
    if let dot = text.firstIndex(of: ".") {
      let end = text[dot...].dropFirst().firstIndex { !$0.isNumber } ?? text.endIndex
      let digits = text[text.index(after: dot)..<end].prefix(3)
      fraction = Int64(digits.padding(toLength: 3, withPad: "0", startingAt: 0)) ?? 0
      text.removeSubrange(dot..<end)
    }
    guard let date = plain.date(from: text) else { return nil }
    return Int64((date.timeIntervalSince1970 * 1000).rounded()) + fraction
  }

  static func iso(_ ms: Int64) -> String {
    millis.string(from: Date(timeIntervalSince1970: Double(ms) / 1000))
  }

  static func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
}

// A row as PostgREST sends it. Only the columns the watch reads. `later_until` is a line's
// reminder day (Later, or forever for a recurring item's template; `due` in the apps) since
// 2026-12-09; `out_until` had it before, and is still read for a row an old build wrote.
struct WireRow: Decodable {
  static let columns = "id,parent_id,rank,text,done,pad,out_until,later_until,header,divider,checkbox,numbered,doing,hidden,icon,slot,slot_rank,updated_at,deleted_at,synced_at"
  let id: String
  let parent_id: String?
  let rank: String
  let text: String
  let done: Bool
  let pad: Bool?
  let out_until: String?
  let later_until: String?
  // What a line is and when it is for, read since 2026-12-24 (columnsEpoch 3). All optional:
  // a row written before a column existed has none.
  var header: Bool?
  var divider: Bool?
  var checkbox: Bool?
  var numbered: Bool?
  var doing: Bool?
  var hidden: Bool?
  var icon: String?
  var slot: String?
  var slot_rank: String?
  let updated_at: String
  let deleted_at: String?
  let synced_at: String
}

// A row as the watch keeps it.
struct Row: Codable, Equatable {
  let id: String
  var parent: String?
  var rank: String
  var text: String
  var done: Bool
  var pad: Bool
  var deleted: Bool
  var updated: Int64
  var out: String? // the reminder's day; optional, so a file from before reads
  // The rest are optional for the same reason, and nil for false: a file kept by a build
  // from before has none of them, and every row is fetched once more (columnsEpoch).
  var header: Bool?   // a header line: a sub-pad at the top level of a pad
  var divider: Bool?  // a section divider: a rule, never an item
  var checkbox: Bool? // drawn with a box
  var doing: Bool?    // being done
  var hidden: Bool?   // a pad left out of the list of pads
  var icon: String?   // a pad's emoji
  var slot: String?   // the day, night or hours the line is given to (core's slot.ts)
  var slotRank: String? // its place among the lines of its hour and its day

  // A recurring item's template: a reminder that never comes (FOREVER in core's boomerang.ts).
  var template: Bool { out == "9999-12-31" }
  var blank: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  init(id: String, parent: String? = nil, rank: String, text: String, done: Bool = false, pad: Bool = false, deleted: Bool = false, updated: Int64, out: String? = nil) {
    self.id = id; self.parent = parent; self.rank = rank; self.text = text
    self.done = done; self.pad = pad; self.deleted = deleted; self.updated = updated; self.out = out
  }

  // Whether the line is away: its reminder's day is still ahead (a recurring item's template
  // is away forever). A line whose day has come is listed like any other (2026-12-09: a
  // reminder stays in its pad; the watch leaves out the ones still ahead, in every pad).
  // The day is Hours' day (Slot.today, with the account's day start), as in the apps.
  func away(today: String) -> Bool {
    guard let out = out else { return false }
    return out > today
  }

  init?(_ w: WireRow) {
    guard let updated = Stamp.ms(w.updated_at) else { return nil }
    self.init(id: w.id, parent: w.parent_id, rank: w.rank, text: w.text, done: w.done, pad: w.pad == true, deleted: w.deleted_at != nil, updated: updated, out: w.later_until ?? w.out_until)
    // One type at most, in the order core reads them (fromWire in sync/wire.ts).
    let numbered = w.numbered == true
    let isHeader = w.header == true && !numbered
    let isDivider = w.divider == true && !numbered && !isHeader
    if isHeader { header = true }
    if isDivider { divider = true }
    if w.checkbox == true && !numbered && !isHeader && !isDivider { checkbox = true }
    if w.doing == true && !w.done { doing = true }
    if w.hidden == true && w.pad == true { hidden = true }
    if let i = w.icon, !i.isEmpty { icon = i }
    if let s = w.slot, !s.isEmpty {
      slot = s
      slotRank = w.slot_rank
    }
  }
}

// A line crossed out here that the server has not been told about yet. `at` is both its
// done_at and its updated_at. With `open` it is the other way: a Done taken back here
// (2026-12-24), sent after the Done it takes back if that one is still waiting.
struct DonePatch: Codable, Equatable {
  let id: String
  let at: Int64
  var open: Bool? = nil
}

// A line typed here that the server has not been told about yet, as it was when made.
struct AddPatch: Codable, Equatable {
  let id: String
  let parent: String?
  let rank: String
  let text: String
  let at: Int64
  var slot: String? = nil // for a line made in Today or in the hour it is now
}

// A line's text changed here that the server has not been told about yet (Kevin,
// 2026-11-27). One per line: a second edit before a sync replaces the first.
struct EditPatch: Codable, Equatable {
  let id: String
  let text: String
  let at: Int64
}

// Ranks are base-62 strings that sort as plain text (packages/core/src/rank.ts): a head
// letter that says how many digits the whole part has, then those digits, then maybe a
// fraction. The watch only ever needs one above the first line.
enum Rank {
  private static let digits = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".utf8)

  private static func headDigits(_ c: UInt8) -> Int? {
    if c >= 97 && c <= 122 { return Int(c) - 97 + 1 } // a..z
    if c >= 65 && c <= 90 { return 90 - Int(c) + 1 }  // A..Z
    return nil
  }

  // A rank that sorts before `first`: its whole part, less one. "a0" when there is no
  // first. Nil for a rank that cannot be read, or the very bottom of the range.
  static func before(_ first: String?) -> String? {
    guard let first else { return "a0" }
    let bytes = Array(first.utf8)
    guard let head = bytes.first, let n = headDigits(head), bytes.count >= 1 + n else { return nil }
    var whole = Array(bytes[0...n])
    for i in stride(from: n, to: 0, by: -1) {
      guard let d = digits.firstIndex(of: whole[i]) else { return nil }
      if d > 0 {
        whole[i] = digits[d - 1]
        return String(decoding: whole, as: UTF8.self)
      }
      whole[i] = digits[digits.count - 1]
    }
    if head == 65 { return nil }
    let prev: UInt8 = head == 97 ? 90 : head - 1
    return String(decoding: [prev] + Array(repeating: digits[digits.count - 1], count: headDigits(prev) ?? 0), as: UTF8.self)
  }
}

struct PadCopy: Codable {
  let user: String
  var rows: [String: Row] = [:]
  var pending: [DonePatch] = []
  var added: [AddPatch]? // optional: a file written before the watch could add has none
  var edited: [EditPatch]? // optional: a file written before the watch could edit has none
  var cursor: String?    // the newest synced_at fetched, as the server wrote it
  var clock: Int64 = 0   // the latest timestamp made or seen here
  var syncedAt: Double?  // when a sync last went all the way through
  var epoch: Int?        // which columns the rows here were fetched with (PadCopy.columnsEpoch)
  var refused: String?   // why the server said no to a change that is still held here
  var start: Int?        // the hour the account's days start at (hour_settings, `day.start`)

  // Raised when WireRow learns a column: every row is fetched once more, so the rows kept
  // from before get it (PULL_EPOCH in core's sync engine, for the watch).
  static let columnsEpoch = 3

  init(user: String) { self.user = user }

  // The next timestamp for an edit made here: the wall clock, but never at or below one
  // already made or seen, so the edit is not thrown away as the older write.
  mutating func tick(now: Int64 = Stamp.now()) -> Int64 {
    clock = max(now, clock + 1)
    return clock
  }

  // Cross a line out. False if it is gone or already crossed out.
  mutating func done(_ id: String, now: Int64 = Stamp.now()) -> Bool {
    guard var row = rows[id], !row.deleted, !row.done else { return false }
    let at = tick(now: now)
    row.done = true
    row.updated = at
    rows[id] = row
    pending.append(DonePatch(id: id, at: at))
    return true
  }

  // Take a Done back. False if the line is gone or is not crossed out.
  mutating func reopen(_ id: String, now: Int64 = Stamp.now()) -> Bool {
    guard var row = rows[id], !row.deleted, row.done else { return false }
    let at = tick(now: now)
    row.done = false
    row.updated = at
    rows[id] = row
    pending.append(DonePatch(id: id, at: at, open: true))
    return true
  }

  // A new line at the top of a pad (nil for the Inbox, the root level). Returns its id, or
  // nil for blank text. `slot` gives it a day or an hour as it is made (Today's and the
  // current hour's "New line": a line of the Inbox, as one typed there is in the apps).
  mutating func add(_ text: String, pad: String?, slot: String? = nil, now: Int64 = Stamp.now()) -> String? {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if clean.isEmpty { return nil }
    let live = rows.values.filter { !$0.deleted }
    let ids = Set(live.map(\.id))
    // A pad that is gone meanwhile: the line goes to the Inbox, as cmdAddToPad does.
    let parent = pad.flatMap { ids.contains($0) ? $0 : nil }
    // Everything at that level, crossed out or not; a row whose parent is gone sits at the root.
    let first = live
      .filter { r in parent == nil ? (r.parent.map { !ids.contains($0) } ?? true) : r.parent == parent }
      .map(\.rank)
      .min { $0.utf8.lexicographicallyPrecedes($1.utf8) }
    guard let rank = Rank.before(first) else { return nil }
    let at = tick(now: now)
    let id = UUID().uuidString.lowercased()
    var row = Row(id: id, parent: parent, rank: rank, text: clean, updated: at)
    row.slot = slot
    rows[id] = row
    added = (added ?? []) + [AddPatch(id: id, parent: parent, rank: rank, text: clean, at: at, slot: slot)]
    return id
  }

  // Change a line's text. False if it is gone, or the text is the same. A blank text is
  // allowed: the line stays, as an empty line does in the pad.
  mutating func edit(_ id: String, text: String, now: Int64 = Stamp.now()) -> Bool {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard var row = rows[id], !row.deleted, row.text != clean else { return false }
    let at = tick(now: now)
    row.text = clean
    row.updated = at
    rows[id] = row
    // A line typed here and not sent yet is still sent as it was made, and this after it:
    // the phone may have been handed that line too (WatchStore.add), with the same stamp.
    edited = (edited ?? []).filter { $0.id != id } + [EditPatch(id: id, text: clean, at: at)]
    return true
  }

  // How many changes made here the server has not been told about.
  var unsent: Int { pending.count + (added?.count ?? 0) + (edited?.count ?? 0) }

  // The changes made here and not sent yet that another copy holds: taken over, so they
  // are not lost when this copy replaces that one (a file that could not be read at launch
  // and can now). A line typed there is put back among the rows.
  mutating func takeUnsent(from old: PadCopy) {
    guard old.user == user else { return }
    for patch in old.added ?? [] where !(added ?? []).contains(where: { $0.id == patch.id }) {
      if rows[patch.id] == nil {
        var row = Row(id: patch.id, parent: patch.parent, rank: patch.rank, text: patch.text, updated: patch.at)
        row.slot = patch.slot
        rows[patch.id] = row
      }
      added = (added ?? []) + [patch]
    }
    for patch in old.edited ?? [] where !(edited ?? []).contains(where: { $0.id == patch.id }) {
      edited = (edited ?? []) + [patch]
    }
    for patch in old.pending where !pending.contains(patch) {
      pending.append(patch)
    }
    clock = max(clock, old.clock)
    reapply()
  }

  // Changes held here show on the rows again, where they are the newer write.
  private mutating func reapply() {
    for patch in pending {
      guard var row = rows[patch.id], patch.at > row.updated else { continue }
      row.done = patch.open != true
      row.updated = patch.at
      rows[patch.id] = row
    }
    for patch in edited ?? [] {
      guard var row = rows[patch.id], patch.at > row.updated else { continue }
      row.text = patch.text
      row.updated = patch.at
      rows[patch.id] = row
    }
  }

  // Take in rows fetched from the server, oldest synced_at first. A row wins when it is
  // newer than the copy here, or as new: the server's row has the columns a row kept from
  // before lacks. A line crossed out here and not sent yet stays crossed out
  // if that is the newer change, which is also what the server will decide.
  mutating func merge(_ page: [WireRow]) {
    for wire in page {
      guard let row = Row(wire) else { continue }
      clock = max(clock, row.updated)
      if let mine = rows[row.id], mine.updated > row.updated { continue }
      rows[row.id] = row
    }
    reapply()
    if let last = page.last { cursor = last.synced_at }
  }

  // Where the next fetch starts: a little before the cursor, so a row the server stamped
  // just ahead of a slower write is still seen. Fetching a row twice does nothing.
  func since(slack: Int64 = 10_000) -> String? {
    guard let cursor, let ms = Stamp.ms(cursor) else { return nil }
    return Stamp.iso(ms - slack)
  }
}

// A line's slot (core's slot.ts): the day it is given to ("YYYY-MM-DD", the day as Hours
// draws it), that day's night ("YYYY-MM-DDN"), or hours of the calendar ("YYYY-MM-DDTHH",
// "+3" after it for a run of hours, commas between runs that are apart). Read one through
// these, never by hand.
enum Slot {
  struct Run: Equatable {
    let day: String
    let hour: Int
    let hours: Int
  }

  private static func isDay<S: StringProtocol>(_ s: S) -> Bool {
    let b = Array(s.utf8)
    guard b.count == 10 else { return false }
    for (i, c) in b.enumerated() {
      if i == 4 || i == 7 { if c != 45 { return false } } else if c < 48 || c > 57 { return false }
    }
    return true
  }

  // The day of a slot that is a day with no hour.
  static func dayOnly(_ slot: String?) -> String? {
    guard let slot, isDay(slot) else { return nil }
    return slot
  }

  // The day whose night a slot is.
  static func night(_ slot: String?) -> String? {
    guard let slot, slot.hasSuffix("N"), isDay(slot.dropLast()) else { return nil }
    return String(slot.dropLast())
  }

  static func key(_ day: String, _ hour: Int) -> String { day + String(format: "T%02d", hour) }

  private static func run<S: StringProtocol>(_ s: S) -> Run? {
    let parts = s.split(separator: "+", omittingEmptySubsequences: false)
    guard parts.count <= 2, let at = parts.first, at.utf8.count == 13 else { return nil }
    let day = at.prefix(10)
    let tail = at.dropFirst(10)
    guard isDay(day), tail.hasPrefix("T"), let hour = Int(tail.dropFirst()), tail.dropFirst().allSatisfy(\.isNumber), hour >= 0, hour <= 23 else { return nil }
    var hours = 1
    if parts.count == 2 {
      guard parts[1].utf8.count >= 1, parts[1].utf8.count <= 2, parts[1].allSatisfy(\.isNumber), let n = Int(parts[1]), n >= 1, n <= 24 else { return nil }
      hours = n
    }
    return Run(day: String(day), hour: hour, hours: hours)
  }

  // The runs of a slot, as written. Nothing for a slot with a part that does not read.
  static func runs(_ slot: String?) -> [Run] {
    guard let slot, !slot.isEmpty else { return [] }
    var out: [Run] = []
    for part in slot.split(separator: ",", omittingEmptySubsequences: false) {
      guard let r = run(part) else { return [] }
      out.append(r)
    }
    return out
  }

  // Day keys are moved and compared on a calendar of their own, with no time zone in it.
  private static let utc: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "UTC") ?? .current
    return c
  }()

  private static func date(_ day: String) -> Date {
    let p = day.split(separator: "-").map { Int($0) ?? 1 }
    return utc.date(from: DateComponents(year: p.count > 0 ? p[0] : 1970, month: p.count > 1 ? p[1] : 1, day: p.count > 2 ? p[2] : 1)) ?? Date(timeIntervalSince1970: 0)
  }

  private static func dayKey(_ c: DateComponents) -> String {
    String(format: "%04d-%02d-%02d", c.year ?? 1970, c.month ?? 1, c.day ?? 1)
  }

  static func addDays(_ day: String, _ n: Int) -> String {
    let moved = utc.date(byAdding: .day, value: n, to: date(day)) ?? date(day)
    return dayKey(utc.dateComponents([.year, .month, .day], from: moved))
  }

  static func daysApart(_ a: String, _ b: String) -> Int {
    Int((date(b).timeIntervalSince(date(a)) / 86_400).rounded())
  }

  // Every single hour a slot covers, in order, each once.
  static func hours(_ slot: String?) -> [String] {
    var out: [String] = []
    for r in runs(slot) {
      for i in 0..<r.hours {
        let h = r.hour + i
        let k = key(addDays(r.day, h / 24), h % 24)
        if !out.contains(k) { out.append(k) }
      }
    }
    return out
  }

  // Whether a line's slot takes in one hour.
  static func covers(_ slot: String?, _ hour: String) -> Bool {
    guard let slot else { return false }
    if slot == hour { return true }
    return (slot.contains("+") || slot.contains(",")) && hours(slot).contains(hour)
  }

  // The hours kept for the copies of a recurring item's line: a year nobody opens.
  static func onRepeatDay(_ slot: String?) -> Bool { slot?.hasPrefix("9999-") == true }

  // The moment as the lists need it: Hours' day (an hour before the day start belongs to
  // the day before), the hour the day starts at, and the hour of the calendar it is now.
  struct Now: Equatable {
    let day: String
    let start: Int
    let hour: String

    init(day: String, start: Int, hour: String) {
      self.day = day; self.start = start; self.hour = hour
    }

    init(start: Int?, at now: Date = Date(), calendar: Calendar = .current) {
      let first = min(max(start ?? 0, 0), 23)
      let c = calendar.dateComponents([.year, .month, .day, .hour], from: now)
      let today = Slot.dayKey(c)
      let h = c.hour ?? 0
      self.init(day: h < first ? Slot.addDays(today, -1) : today, start: first, hour: Slot.key(today, h))
    }
  }

  enum Part: String {
    case own, scheduled, tonight, upcoming
  }

  struct Place: Equatable {
    let part: Part
    let late: Int     // days late; 0 for a line given to the day itself
    let first: String // what the day orders it by (dayPlace in core)
  }

  // Where a line that is not done sits in a day's view; nil when it is not in it (dayPlace
  // in core, for a live line: the watch lists the open ones, and a recurring item's
  // template is in no day here).
  static func place(_ r: Row, _ now: Now) -> Place? {
    if r.pad || r.template { return nil }
    guard let slot = r.slot else { return nil }
    let was: String
    if let only = dayOnly(slot) {
      if only == now.day { return Place(part: .own, late: 0, first: "") }
      if only > now.day { return Place(part: .upcoming, late: 0, first: "~" + only) }
      was = only
    } else if let n = night(slot) {
      if n == now.day { return Place(part: .tonight, late: 0, first: "{") }
      if n > now.day { return Place(part: .upcoming, late: 0, first: "~" + n + "U") }
      was = n
    } else {
      if onRepeatDay(slot) { return nil }
      let all = hours(slot)
      guard let last = all.last else { return nil }
      let from = key(now.day, now.start)
      let to = key(addDays(now.day, 1), now.start)
      if let first = all.first(where: { $0 >= from && $0 < to }) { return Place(part: .scheduled, late: 0, first: first) }
      if let next = all.first(where: { $0 >= to }) { return Place(part: .upcoming, late: 0, first: "~" + next) }
      let day = String(last.prefix(10))
      was = (Int(last.suffix(2)) ?? 0) < now.start ? addDays(day, -1) : day
    }
    let late = daysApart(was, now.day)
    return Place(part: .own, late: late, first: late > 0 ? "|" : "")
  }

  static func hourWord(_ hour: Int) -> String {
    let h = hour % 12 == 0 ? 12 : hour % 12
    return "\(h)\(hour < 12 ? "am" : "pm")"
  }

  // "9am", "9am-11am, 3pm": a slot's hours with no day.
  static func hoursLabel(_ slot: String?) -> String {
    runs(slot).map { $0.hours > 1 ? "\(hourWord($0.hour))-\(hourWord(($0.hour + $0.hours) % 24))" : hourWord($0.hour) }.joined(separator: ", ")
  }

  private static let dayName: DateFormatter = {
    let f = DateFormatter()
    f.calendar = utc
    f.timeZone = utc.timeZone
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "EEE, MMM d"
    return f
  }()

  // How a slot reads beside a line (slotLabel in core): "Today", "Tonight", "Today 2pm-5pm",
  // "Mon, Dec 28, 9am".
  static func label(_ slot: String, _ now: Now) -> String {
    let near = [addDays(now.day, -1): "Yesterday", now.day: "Today", addDays(now.day, 1): "Tomorrow"]
    if let only = dayOnly(slot) { return near[only] ?? dayName.string(from: date(only)) }
    if let n = night(slot) {
      if n == now.day { return "Tonight" }
      if n == addDays(now.day, -1) { return "Last night" }
      if n == addDays(now.day, 1) { return "Tomorrow night" }
      return dayName.string(from: date(n)) + ", night"
    }
    if onRepeatDay(slot) { return hoursLabel(slot) }
    var days: [(day: String, hours: [String])] = []
    for r in runs(slot) {
      let hour = r.hours > 1 ? "\(hourWord(r.hour))-\(hourWord((r.hour + r.hours) % 24))" : hourWord(r.hour)
      let day = r.hour < now.start ? addDays(r.day, -1) : r.day
      if let last = days.last, last.day == day {
        days[days.count - 1].hours.append(hour)
      } else {
        days.append((day, [hour]))
      }
    }
    return days.map { d in
      let hours = d.hours.joined(separator: ", ")
      if let word = near[d.day] { return "\(word) \(hours)" }
      return "\(dayName.string(from: date(d.day))), \(hours)"
    }.joined(separator: "; ")
  }
}

// A line as the watch draws it.
struct WatchLine: Identifiable, Hashable {
  enum Kind: String {
    case line     // a circle that crosses it out
    case checkbox // a box that ticks it
    case heading  // a header line (a sub-pad at a pad's top level): opens what is under it
    case divider  // a section divider: a rule with its words
    case section  // a heading the list itself makes ("Hourly Items", "Scheduled")
  }
  let id: String
  var text: String
  var subs: Int = 0       // lines under it
  var kind: Kind = .line
  var doing = false
  var done = false        // crossed out here a moment ago: still listed, so it can be taken back
  var when = ""           // its day and hour, or how late it is, said under it
}

// A list of them: Today, the hour it is now, a pad, or what is under one line.
struct WatchList: Identifiable, Hashable {
  let id: String // todayPadId, hourKeyNow, mainPadId, or a row's id
  var name: String
  var count: Int // lines left to do
  var items: [WatchLine]

  // The phone's snapshot as the watch draws it (no account: nothing but pads of plain lines).
  init(_ pad: WidgetPad) {
    self.init(id: pad.id, name: pad.name, count: pad.count, items: pad.items.map { WatchLine(id: $0.id, text: $0.text, subs: $0.subs) })
  }

  init(id: String, name: String, count: Int, items: [WatchLine]) {
    self.id = id; self.name = name; self.count = count; self.items = items
  }
}

enum Outline {
  // Today and Later were pads until 2026-11-29. Their rows are kept alive and out of sight
  // (isLegacyPad in core's pads.ts), and the apps move whatever is put under one to the
  // Inbox, so the watch lists neither: a line added there would leave it at the next sync.
  static let legacy = ["today", "later"]

  // The live rows as a tree: each row's lines, in order, by the row they are under (nil for
  // the root). Made once for everything drawn from one copy of the rows.
  struct Tree {
    var rows: [String: Row] = [:]
    var children: [String?: [Row]] = [:]
  }

  static func tree(_ rows: [String: Row]) -> Tree {
    let live = rows.values.filter { !$0.deleted }
    let ids = Set(live.map(\.id))
    // A row whose parent is missing or deleted sits at the root.
    var parentOf: [String: String?] = [:]
    for r in live { parentOf[r.id] = r.parent.flatMap { ids.contains($0) ? $0 : nil } }
    // Two devices can move a under b and b under a: cut the loop where the walk meets it.
    var settled = Set<String>()
    for r in live {
      var path: [String] = []
      var onPath = Set<String>()
      var cur: String? = r.id
      while let id = cur, !settled.contains(id) {
        if onPath.contains(id) {
          parentOf[id] = .some(nil)
          break
        }
        onPath.insert(id)
        path.append(id)
        cur = parentOf[id] ?? nil
      }
      settled.formUnion(path)
    }
    var children: [String?: [Row]] = [:]
    for r in live { children[parentOf[r.id] ?? nil, default: []].append(r) }
    // Rank, then id, compared byte by byte like the apps and Postgres do.
    for key in children.keys {
      children[key]!.sort { a, b in
        if a.rank != b.rank { return a.rank.utf8.lexicographicallyPrecedes(b.rank.utf8) }
        return a.id.utf8.lexicographicallyPrecedes(b.id.utf8)
      }
    }
    return Tree(rows: Dictionary(uniqueKeysWithValues: live.map { ($0.id, $0) }), children: children)
  }

  private static func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

  // A row's first line, cut to what a watch can show.
  private static func title(_ r: Row) -> String {
    let line = trimmed(String(r.text.split(separator: "\n", omittingEmptySubsequences: false).first ?? ""))
    return line.count > 140 ? String(line.prefix(139)) + "…" : line
  }

  private static func bytes(_ a: String, _ b: String) -> Bool { a.utf8.lexicographicallyPrecedes(b.utf8) }

  // What every list of one moment is made with: the tree, the moment, and the lines crossed
  // out here a moment ago (`kept`), which stay listed until the wrist goes down so a Done
  // can be taken back.
  struct Drawing {
    let tree: Tree
    let now: Slot.Now
    let kept: Set<String>
    // Where every line stands in the whole table: the Inbox as it reads, then each pad
    // (lineOrder in core). It orders the lines of an hour and a day, which come from any pad.
    let order: [String: Int]

    init(_ tree: Tree, now: Slot.Now, kept: Set<String> = []) {
      self.tree = tree; self.now = now; self.kept = kept
      var order: [String: Int] = [:]
      var n = 0
      func walk(_ parent: String?, root: Bool) {
        for r in tree.children[parent] ?? [] {
          if root && r.pad { continue }
          order[r.id] = n
          n += 1
          walk(r.id, root: false)
        }
      }
      walk(nil, root: true)
      for p in tree.children[nil] ?? [] where p.pad && !Outline.isLegacy(p) { walk(p.id, root: false) }
      self.order = order
    }
  }

  static func isLegacy(_ r: Row) -> Bool { legacy.contains(trimmed(r.text).lowercased()) }

  // Listed: not crossed out (or crossed out here a moment ago), and not a blank spacer (a
  // blank line with lines under it is kept).
  private static func listed(_ d: Drawing, _ r: Row) -> Bool {
    (!r.done || d.kept.contains(r.id)) && (!r.blank || d.tree.children[r.id] != nil)
  }

  // A row as a line of a list, with how many lines are under it. A blank line is not
  // counted (the counting rule, isBlank in core), nor is a divider.
  private static func item(_ d: Drawing, _ r: Row, when: String = "") -> WatchLine {
    func under(_ id: String) -> Int {
      (d.tree.children[id] ?? []).reduce(0) { $0 + ($1.blank || $1.divider == true ? 0 : 1) + under($1.id) }
    }
    let kind: WatchLine.Kind = r.divider == true ? .divider : r.header == true ? .heading : r.checkbox == true ? .checkbox : .line
    return WatchLine(id: r.id, text: title(r), subs: under(r.id), kind: kind, doing: r.doing == true && !r.done, done: r.done, when: when)
  }

  private static func section(_ key: String, _ title: String) -> WatchLine {
    WatchLine(id: "section:" + key, text: title, kind: .section)
  }

  // The lines left to do in a list: what its number says. A divider is not an item.
  private static func left(_ items: [WatchLine]) -> Int {
    items.filter { ($0.kind == .line || $0.kind == .checkbox || $0.kind == .heading) && !$0.done }.count
  }

  // The lines a view of time holds (an hour, a day), from every pad: the ones `holds` says,
  // less any that is under another of them, which lists it as one of its own lines
  // (slotTops in core). In the view's own order first (`slotRank`: the lines that were
  // placed there, then the ones that never were), then as the pads have them (slotLines).
  private static func tops(_ d: Drawing, holds: (Row) -> Bool) -> [Row] {
    var held: [String: Row] = [:]
    for r in d.tree.rows.values where !r.pad && !r.template && !r.blank && listed(d, r) && holds(r) { held[r.id] = r }
    let top = held.values.filter { r in
      var up = r.parent
      var n = 0
      while let id = up, n < 64 {
        if held[id] != nil { return false }
        up = d.tree.rows[id]?.parent
        n += 1
      }
      return true
    }
    return top.sorted { a, b in
      switch (a.slotRank, b.slotRank) {
      case let (x?, y?) where x != y: return bytes(x, y)
      case (_?, nil): return true
      case (nil, _?): return false
      default: break
      }
      let at = d.order[a.id] ?? Int.max, bt = d.order[b.id] ?? Int.max
      if at != bt { return at < bt }
      if a.rank != b.rank { return bytes(a.rank, b.rank) }
      return bytes(a.id, b.id)
    }
  }

  // Today (the Today screen's own tab in the apps): the day's own lines, then under their
  // headings the ones with an hour, earliest first, the night's and the late ones.
  static func today(_ d: Drawing) -> WatchList {
    var places: [String: Slot.Place] = [:]
    let rows = tops(d) { r in
      guard let p = Slot.place(r, d.now), p.part != .upcoming else { return false }
      places[r.id] = p
      return true
    }
    // (A stable sort by where the day puts each: scopeSlot in core.)
    let sorted = rows.enumerated().sorted { a, b in
      let fa = places[a.element.id]?.first ?? "", fb = places[b.element.id]?.first ?? ""
      return fa != fb ? bytes(fa, fb) : a.offset < b.offset
    }.map(\.element)
    var items: [WatchLine] = []
    var last = ""
    for r in sorted {
      guard let p = places[r.id] else { continue }
      let part = p.late > 0 ? "stale" : p.part == .own ? "" : p.part.rawValue
      if part != last, !part.isEmpty {
        items.append(section(part, part == "stale" ? "Leftovers" : part == "tonight" ? "Tonight" : "Hourly Items"))
      }
      last = part
      let when = p.late > 0 ? (p.late == 1 ? "Yesterday" : "\(p.late) days late") : p.part == .scheduled ? Slot.hoursLabel(r.slot) : ""
      items.append(item(d, r, when: when))
    }
    return WatchList(id: todayPadId, name: "Today", count: left(items), items: items)
  }

  // The hour the clock is in: the lines put in it, the first one the current task.
  static func hour(_ d: Drawing) -> WatchList {
    let items = tops(d) { Slot.covers($0.slot, d.now.hour) }.map { item(d, $0) }
    return WatchList(id: hourKeyNow, name: "Now · " + Slot.hourWord(Int(d.now.hour.suffix(2)) ?? 0), count: left(items), items: items)
  }

  // A pad's top-level lines (nil for the Inbox, the root level): its own first, then under
  // "Scheduled" the ones that have a time, which Today or a later day holds (shelveTimed in
  // core). A line that waits for a reminder's day is left out, as is a recurring item's
  // template (`out`, as padLines in core skips `due`).
  static func pad(_ d: Drawing, _ id: String?, name: String) -> WatchList {
    let rows = (d.tree.children[id] ?? []).filter { !$0.pad && !$0.away(today: d.now.day) && (listed(d, $0) || $0.divider == true) }
    var own: [WatchLine] = []
    var timed: [WatchLine] = []
    for r in rows {
      if r.divider != true, let slot = r.slot, Slot.place(r, d.now) != nil {
        timed.append(item(d, r, when: Slot.label(slot, d.now)))
      } else {
        own.append(item(d, r))
      }
    }
    // The Inbox's number leaves out what has a time; another pad's counts every line (padList).
    let count = left(own) + (id == nil ? 0 : left(timed))
    let items = own + (timed.isEmpty ? [] : [section("timed", "Scheduled")] + timed)
    return WatchList(id: id ?? mainPadId, name: name, count: count, items: items)
  }

  // Everything the first screen lists, in its order: Today, the hour it is now, the Inbox,
  // then each other row at the root with `pad` set, in the app's order, a hidden pad left out.
  static func lists(_ d: Drawing) -> [WatchList] {
    let root = d.tree.children[nil] ?? []
    let others = root.filter { $0.pad && !isLegacy($0) && $0.hidden != true }.map { p -> WatchList in
      let name = trimmed(p.text)
      let said = name.isEmpty ? "Untitled pad" : name
      return pad(d, p.id, name: p.icon.map { "\($0) \(said)" } ?? said)
    }
    return [today(d), hour(d), pad(d, nil, name: "Inbox")] + others
  }

  // What is under one line, as a list of its own (Kevin, 2026-12-24: a tap on a line opens
  // its sub-items): the open lines right under it, named by the line. A sub-item with a
  // reminder still ahead is listed, as it is under its line in the apps (only a pad's
  // top-level lines are left out for that). Nil when the line is gone.
  static func under(_ d: Drawing, _ id: String) -> WatchList? {
    guard let line = d.tree.rows[id] else { return nil }
    let items = (d.tree.children[id] ?? []).filter { listed(d, $0) || $0.divider == true }.map { r in
      item(d, r, when: r.slot.map { Slot.label($0, d.now) } ?? "")
    }
    return WatchList(id: id, name: title(line), count: left(items), items: items)
  }
}
