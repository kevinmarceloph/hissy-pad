// What the widget and the app pass each other, through the App Group's UserDefaults.
// Two JSON strings, written by the app in apps/mobile/src/widget.ts and shaped by
// packages/state/src/widget.ts:
//   widget.snapshot  every pad with its top-level lines and each coming hour with the
//                    lines put in it (the app writes it; the widget edits it in place
//                    after a button, so it redraws at once)
//   widget.actions   what happened outside the app since it was last in front: buttons
//                    pressed on the widget, lines added through Siri that Siri could not
//                    send to the server itself (appended here; the app applies them and
//                    clears the list)
//   widget.open      a link for the app to follow when it next comes to the front, left
//                    by the Add control ("add?pad=inbox"); the app clears it
// The shapes are in targets/_shared/Models.swift. This file is compiled into the widget
// and, through plugins/withNativeSources.js, into the app itself, where the Siri shortcut
// and the watch bridge use it.
import Foundation

let appGroup = "group.com.hissypad.app"

enum Shared {
  static let snapshotKey = "widget.snapshot"
  static let actionsKey = "widget.actions"
  static let openKey = "widget.open"
  static let maxItems = 50

  static var defaults: UserDefaults? { UserDefaults(suiteName: appGroup) }

  static func snapshot() -> Snapshot? {
    guard let text = defaults?.string(forKey: snapshotKey) else { return nil }
    return Snapshot.decode(text)
  }

  static func save(_ snapshot: Snapshot) {
    guard let text = snapshot.encoded() else { return }
    defaults?.set(text, forKey: snapshotKey)
  }

  static func enqueue(_ action: QueuedAction) {
    var queue: [QueuedAction] = []
    if let text = defaults?.string(forKey: actionsKey), let data = text.data(using: .utf8) {
      queue = (try? JSONDecoder().decode([QueuedAction].self, from: data)) ?? []
    }
    // A bullet tapped again before the app has run: only where it ended up matters.
    if action.dir == "state", let last = queue.last, last.dir == "state", last.id == action.id { queue.removeLast() }
    queue.append(action)
    guard let data = try? JSONEncoder().encode(queue), let text = String(data: data, encoding: .utf8) else { return }
    defaults?.set(text, forKey: actionsKey)
  }

  // A button was pressed on `line`: take it out of the pad it is in and put it at the
  // bottom of the pad it went to (crossed out, for Done), so every widget shows the result
  // before the app has run. The app does the real move when it next opens.
  static func send(line: String, dir: String) {
    if var snap = snapshot() {
      let moved = snap.remove(line: line)
      let target = dir == "left" ? snap.left : snap.right
      if var item = moved, let i = snap.pads.firstIndex(where: { $0.name == target }) {
        if dir == "up" { item.state = "done" }
        if !item.isDone { snap.pads[i].count += 1 }
        if snap.pads[i].items.count < maxItems { snap.pads[i].items.append(item) }
      }
      if dir == "up" { snap.set(line: line, state: "done") } // in its hours too
      save(snap)
    }
    enqueue(QueuedAction(id: line, dir: dir))
  }

  // A bullet tapped on a widget: the line goes to its next state (open, doing, done, and
  // round again) and stays where it is. The app writes the state when it next opens.
  static func cycle(line: String) {
    guard var snap = snapshot(), let now = snap.state(of: line) else { return }
    let next = now == "open" ? "doing" : now == "doing" ? "done" : "open"
    snap.set(line: line, state: next)
    save(snap)
    enqueue(QueuedAction(id: line, dir: "state", state: next))
  }

  // A new line typed outside the app (Siri, Shortcuts): for the Inbox, or for the pad and
  // the time Siri was told (`pad` a pad's row id, `slot` a day, a night or an hour, `done`
  // for a time that was over, `today` when the slot is the day it is now, which only the
  // caller can say). It gets its id here, so the widget can show it at once and
  // its buttons work on it before the app has run. The Inbox is the root level (mainPadId)
  // since 2026-11-24; a snapshot from an older app may still have it as a pad named Inbox,
  // which is used then. Returns the id.
  @discardableResult
  static func add(text: String, pad: String? = nil, slot: String? = nil, done: Bool = false, today: Bool = false) -> String {
    let id = UUID().uuidString.lowercased()
    var item = WidgetItem(id: id, text: String(text.prefix(140)), subs: 0)
    if done { item.state = "done" }
    if var snap = snapshot() {
      show(item, in: &snap, pad: pad, slot: slot, today: today)
      save(snap)
    }
    var action = QueuedAction(id: id, dir: "add", pad: pad ?? inboxKey, text: text)
    action.slot = slot
    if done { action.done = true }
    enqueue(action)
    return id
  }

  // Where the widgets list a line that was just made: with a time, in that hour or in
  // Today (the Inbox leaves out what has a time, and so does this); with none, at the top
  // of its pad, the Inbox when the pad is not one the snapshot has.
  private static func show(_ item: WidgetItem, in snap: inout Snapshot, pad: String?, slot: String?, today: Bool) {
    func put(_ i: Int) {
      snap.pads[i].items.insert(item, at: 0)
      snap.pads[i].items = Array(snap.pads[i].items.prefix(maxItems))
      if !item.isDone { snap.pads[i].count += 1 }
    }
    if let slot {
      if slot.contains("T") {
        guard var hours = snap.hours else { return }
        var hour = hours[slot] ?? WidgetHour(items: [], category: nil)
        hour.items.insert(item, at: 0)
        hours[slot] = hour
        snap.hours = hours
      } else if today, let i = snap.pads.firstIndex(where: { $0.id == todayPadId }) {
        put(i)
      }
      return
    }
    if let pad, let i = snap.pads.firstIndex(where: { $0.id == pad }) { return put(i) }
    if let i = snap.pads.firstIndex(where: { $0.id == snap.inbox }) ?? snap.pads.firstIndex(where: { $0.id == mainPadId }) { return put(i) }
    snap.pads.append(WidgetPad(id: mainPadId, name: "Inbox", count: 1, items: [item]))
    snap.inbox = mainPadId
  }

  // A queued new line reached the server by itself (native/SiriSync.swift), so the app has
  // nothing to add: it will get the line when it syncs. Take it out of the queue. If the
  // app applied it meanwhile, it made the same row under the same id.
  static func sent(id: String) {
    guard let text = defaults?.string(forKey: actionsKey), let data = text.data(using: .utf8),
      let queue = try? JSONDecoder().decode([QueuedAction].self, from: data) else { return }
    let rest = queue.filter { !($0.dir == "add" && $0.id == id) }
    if rest.count == queue.count { return }
    guard let kept = try? JSONEncoder().encode(rest), let json = String(data: kept, encoding: .utf8) else { return }
    defaults?.set(json, forKey: actionsKey)
  }

  // A new line typed on the watch, for the pad it was typed in, with the id the watch
  // gave it. The app adds it for real when it next opens. A watch that syncs by itself
  // sends its lines here as well (`at`, `rank`: the row it made), in case its own send is
  // cut off; the app skips one it already has, and so does the snapshot.
  // `slot` is for a line typed in the watch's Today or its current hour (`today` when the
  // slot is the day it is now): the app gives the line that slot, and the widgets list it
  // where a line with a time goes.
  static func add(id: String, pad: String, text: String, at: Double? = nil, rank: String? = nil, slot: String? = nil, today: Bool = false) {
    var action = QueuedAction(id: id, dir: "add", pad: pad, text: text)
    action.at = at
    action.rank = rank
    action.slot = slot
    if var snap = snapshot(), snap.state(of: id) == nil {
      if slot != nil {
        show(WidgetItem(id: id, text: String(text.prefix(140)), subs: 0), in: &snap, pad: nil, slot: slot, today: today)
      } else {
        snap.add(action, max: maxItems)
      }
      save(snap)
    }
    enqueue(action)
  }

  // A line crossed out on the watch: the widgets show it crossed out where it is, and
  // the app crosses it out for real when it next opens.
  static func done(line: String) {
    if var snap = snapshot() {
      snap.set(line: line, state: "done")
      save(snap)
    }
    enqueue(QueuedAction(id: line, dir: "done"))
  }
}
