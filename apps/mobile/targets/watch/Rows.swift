// The watch's own copy of the `nodes` table, and what it draws from it. The same rules as
// the apps, in Swift, because the watch cannot run the shared packages:
//   Outline.pads   packages/core/src/tree.ts (buildIndex) + packages/state/src/widget.ts
//                  (widgetSnapshot): which lines are open, in which pad, in what order
//   PadCopy.merge  packages/core/src/sync/engine.ts (pullNew): the newer updated_at wins,
//                  and the server's row over one of the same updated_at
//   PadCopy.tick   packages/core/src/clock.ts
//   PadCopy.add    packages/state/src/widget.ts (cmdAddToPad): a new line at the top of a pad
//   Rank.before    packages/core/src/rank.ts (between(null, b))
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
  static let columns = "id,parent_id,rank,text,done,pad,out_until,later_until,updated_at,deleted_at,synced_at"
  let id: String
  let parent_id: String?
  let rank: String
  let text: String
  let done: Bool
  let pad: Bool?
  let out_until: String?
  let later_until: String?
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

  init(id: String, parent: String? = nil, rank: String, text: String, done: Bool = false, pad: Bool = false, deleted: Bool = false, updated: Int64, out: String? = nil) {
    self.id = id; self.parent = parent; self.rank = rank; self.text = text
    self.done = done; self.pad = pad; self.deleted = deleted; self.updated = updated; self.out = out
  }

  // Whether the line is away: its reminder's day is still ahead (a recurring item's template
  // is away forever). A line whose day has come is listed like any other (2026-12-09: a
  // reminder stays in its pad; the watch leaves out the ones still ahead, in every pad).
  // The day is the calendar's here: the watch does not know the hour a day starts at.
  func away(today: String = Row.today()) -> Bool {
    guard let out = out else { return false }
    return out > today
  }
  static func today() -> String {
    let c = Calendar.current.dateComponents([.year, .month, .day], from: Date())
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }

  init?(_ w: WireRow) {
    guard let updated = Stamp.ms(w.updated_at) else { return nil }
    self.init(id: w.id, parent: w.parent_id, rank: w.rank, text: w.text, done: w.done, pad: w.pad == true, deleted: w.deleted_at != nil, updated: updated, out: w.later_until ?? w.out_until)
  }
}

// A line crossed out here that the server has not been told about yet. `at` is both its
// done_at and its updated_at.
struct DonePatch: Codable, Equatable {
  let id: String
  let at: Int64
}

// A line typed here that the server has not been told about yet, as it was when made.
struct AddPatch: Codable, Equatable {
  let id: String
  let parent: String?
  let rank: String
  let text: String
  let at: Int64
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

  // Raised when WireRow learns a column: every row is fetched once more, so the rows kept
  // from before get it (PULL_EPOCH in core's sync engine, for the watch).
  static let columnsEpoch = 2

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

  // A new line at the top of a pad (nil for the Inbox, the root level). Returns its id, or
  // nil for blank text.
  mutating func add(_ text: String, pad: String?, now: Int64 = Stamp.now()) -> String? {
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
    rows[id] = Row(id: id, parent: parent, rank: rank, text: clean, updated: at)
    added = (added ?? []) + [AddPatch(id: id, parent: parent, rank: rank, text: clean, at: at)]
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
      if rows[patch.id] == nil { rows[patch.id] = Row(id: patch.id, parent: patch.parent, rank: patch.rank, text: patch.text, updated: patch.at) }
      added = (added ?? []) + [patch]
    }
    for patch in old.edited ?? [] where !(edited ?? []).contains(where: { $0.id == patch.id }) {
      edited = (edited ?? []) + [patch]
    }
    for patch in old.pending where !pending.contains(where: { $0.id == patch.id }) {
      pending.append(patch)
    }
    clock = max(clock, old.clock)
    reapply()
  }

  // Changes held here show on the rows again, where they are the newer write.
  private mutating func reapply() {
    for patch in pending {
      guard var row = rows[patch.id], patch.at > row.updated else { continue }
      row.done = true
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

  // A row as a line of a list, with how many lines are under it. A blank line is not
  // counted (the counting rule, isBlank in core).
  private static func item(_ tree: Tree, _ r: Row) -> WidgetItem {
    func under(_ id: String) -> Int {
      (tree.children[id] ?? []).reduce(0) { $0 + (trimmed($1.text).isEmpty ? 0 : 1) + under($1.id) }
    }
    return WidgetItem(id: r.id, text: title(r), subs: under(r.id))
  }

  // Not crossed out and not a blank spacer (a blank line with lines under it is kept).
  private static func open(_ tree: Tree, _ r: Row) -> Bool {
    !r.done && (!trimmed(r.text).isEmpty || tree.children[r.id] != nil)
  }

  // Every pad with its open top-level lines, top first, in the app's tab order: the Inbox
  // (the root level), then each other row at the root with `pad` set. Open means not
  // crossed out, not a blank spacer and not out until a later day (Later, and a recurring
  // item's template: `out`, as padLines in core skips `due`).
  static func pads(_ rows: [String: Row]) -> [WidgetPad] { pads(tree(rows)) }

  static func pads(_ tree: Tree) -> [WidgetPad] {
    func pad(_ id: String?, _ name: String) -> WidgetPad {
      let items = (tree.children[id] ?? []).filter { !$0.pad && !$0.away() && open(tree, $0) }.map { item(tree, $0) }
      return WidgetPad(id: id ?? mainPadId, name: name, count: items.count, items: items)
    }
    let root = tree.children[nil] ?? []
    let others = root.filter { $0.pad && !legacy.contains(trimmed($0.text).lowercased()) }.map { p -> WidgetPad in
      let name = trimmed(p.text)
      return pad(p.id, name.isEmpty ? "Untitled pad" : name)
    }
    return [pad(nil, "Inbox")] + others
  }

  // What is under one line, as a list of its own (Kevin, 2026-12-24: a tap on a line opens
  // its sub-items): the open lines right under it, named by the line. A sub-item with a
  // reminder still ahead is listed, as it is under its line in the apps (only a pad's
  // top-level lines are left out for that). Nil when the line is gone.
  static func under(_ tree: Tree, _ id: String) -> WidgetPad? {
    guard let line = tree.rows[id] else { return nil }
    let items = (tree.children[id] ?? []).filter { open(tree, $0) }.map { item(tree, $0) }
    return WidgetPad(id: id, name: title(line), count: items.count, items: items)
  }
}
