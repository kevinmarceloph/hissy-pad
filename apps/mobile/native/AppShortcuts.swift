// "HissyPad inbox" for Siri, Spotlight and the Shortcuts app, and since 2026-12-24 a line
// for a pad ("HissyPad Work") or for a time ("HissyPad today", "HissyPad 3 PM"). Compiled
// into the app itself (plugins/withNativeSources.js adds this file and Shared.swift to the
// app target), because the system only looks for App Shortcuts in the app, not in its widget.
//
// The intents do not open the app or run its JavaScript. Each queues the line in the
// shared storage, the same way a widget button does, so the widget shows it straight
// away; then it sends the line to the server itself (SiriSync.swift) and takes it back out
// of the queue. If that does not work (signed out, no network), the
// line stays queued and the app adds it for real the next time it is in front.
//
// Three commands, since a phrase can name one thing and only a pad or a time can be in a
// phrase, never the line's own words: Siri asks for those after.
//   Add to Inbox     "HissyPad inbox"            the Inbox, no time
//   Add for a Time   "HissyPad today", "… 3 PM"  the Inbox with a day, a night or an hour
//   Add to a Pad     "HissyPad Work"             the top of that pad
// In the Shortcuts app the last two each take the other's as an option, so a shortcut can
// say both (time and pad are two things). The time's rules are SiriWhen.swift's.
import AppIntents
import WidgetKit

struct AddToInboxIntent: AppIntent {
  static let title: LocalizedStringResource = "Add to Inbox"
  static let description = IntentDescription("Adds a line at the top of your Inbox in HissyPad.")
  static let openAppWhenRun = false

  @Parameter(title: "Text", requestValueDialog: IntentDialog("What should I add?"))
  var text: String

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$text) to Inbox")
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !clean.isEmpty else {
      throw $text.needsValueError(IntentDialog("What should I add?"))
    }
    _ = await SiriAdd.run(clean)
    return .result(dialog: IntentDialog("Added to Inbox."))
  }
}

// A pad, as Siri and the Shortcuts app list them: the pads of the snapshot the app writes
// for the widgets (Shared.swift), by row id. Not the Inbox, which is the place with no pad,
// and not Today, which is a time.
struct SiriPad: AppEntity {
  let id: String
  let name: String

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Pad"
  static let defaultQuery = SiriPadQuery()

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)")
  }

  static func all() -> [SiriPad] {
    guard let snap = Shared.snapshot() else { return [] }
    return snap.pads
      .filter { $0.id != todayPadId && $0.id != mainPadId && $0.id != snap.inbox }
      .map { SiriPad(id: $0.id, name: $0.name) }
  }
}

struct SiriPadQuery: EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [SiriPad] {
    SiriPad.all().filter { identifiers.contains($0.id) }
  }

  func entities(matching string: String) async throws -> [SiriPad] {
    SiriPad.all().filter { $0.name.localizedCaseInsensitiveContains(string) }
  }

  func suggestedEntities() async throws -> [SiriPad] {
    SiriPad.all()
  }
}

// A time to give the line: a day, tonight, or an hour of today. Written out case by case
// because the build reads the names from the source.
enum SiriWhenOption: String, AppEnum {
  case today, now, tonight, tomorrow
  case h00, h01, h02, h03, h04, h05, h06, h07, h08, h09, h10, h11
  case h12, h13, h14, h15, h16, h17, h18, h19, h20, h21, h22, h23

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Time"
  static let caseDisplayRepresentations: [SiriWhenOption: DisplayRepresentation] = [
    .today: "Today",
    .now: "This Hour",
    .tonight: "Tonight",
    .tomorrow: "Tomorrow",
    .h00: "12 AM",
    .h01: "1 AM",
    .h02: "2 AM",
    .h03: "3 AM",
    .h04: "4 AM",
    .h05: "5 AM",
    .h06: "6 AM",
    .h07: "7 AM",
    .h08: "8 AM",
    .h09: "9 AM",
    .h10: "10 AM",
    .h11: "11 AM",
    .h12: "12 PM",
    .h13: "1 PM",
    .h14: "2 PM",
    .h15: "3 PM",
    .h16: "4 PM",
    .h17: "5 PM",
    .h18: "6 PM",
    .h19: "7 PM",
    .h20: "8 PM",
    .h21: "9 PM",
    .h22: "10 PM",
    .h23: "11 PM",
  ]

  // The hour of a case that is one ("h15" is 15), or nil.
  private var hour: Int? {
    rawValue.hasPrefix("h") ? Int(rawValue.dropFirst()) : nil
  }

  var time: SiriTime {
    switch self {
    case .today: return .today
    case .now: return .now
    case .tonight: return .tonight
    case .tomorrow: return .tomorrow
    default: return .hour(hour ?? 0)
    }
  }

  // As the answer says it: "for today", "for 3 PM".
  var said: String {
    switch self {
    case .today: return "today"
    case .now: return "this hour"
    case .tonight: return "tonight"
    case .tomorrow: return "tomorrow"
    default:
      let h = hour ?? 0
      return "\(h % 12 == 0 ? 12 : h % 12) \(h < 12 ? "AM" : "PM")"
    }
  }
}

// What the three commands do with a line that has its words. Returns what Siri says back.
enum SiriAdd {
  static func run(_ text: String, pad: SiriPad? = nil, when: SiriWhenOption? = nil) async -> String {
    let at = when.map { SiriWhen($0.time, start: Shared.snapshot()?.start ?? 0) }
    let id = Shared.add(text: text, pad: pad?.id, slot: at?.slot, done: at?.done ?? false, today: at?.today ?? false)
    if await SiriSync.shared.add(id: id, text: text, pad: pad?.id, when: at) { Shared.sent(id: id) }
    WidgetCenter.shared.reloadAllTimelines()
    var said = "Added to \(pad?.name ?? "Inbox")"
    if let when { said += " for \(when.said)" }
    // The past is for what was done: the line is crossed out as it is made.
    return at?.done == true ? said + ", as done: that hour has passed." : said + "."
  }
}

struct AddForTimeIntent: AppIntent {
  static let title: LocalizedStringResource = "Add for a Time"
  static let description = IntentDescription("Adds a line to HissyPad for today, tonight, tomorrow or an hour of today. It goes to your Inbox unless you choose a pad.")
  static let openAppWhenRun = false

  @Parameter(title: "Time", requestValueDialog: IntentDialog("For when?"))
  var when: SiriWhenOption

  @Parameter(title: "Text", requestValueDialog: IntentDialog("What should I add?"))
  var text: String

  @Parameter(title: "Pad")
  var pad: SiriPad?

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$text) for \(\.$when)") {
      \.$pad
    }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !clean.isEmpty else {
      throw $text.needsValueError(IntentDialog("What should I add?"))
    }
    let said = await SiriAdd.run(clean, pad: pad, when: when)
    return .result(dialog: IntentDialog("\(said)"))
  }
}

struct AddToPadIntent: AppIntent {
  static let title: LocalizedStringResource = "Add to a Pad"
  static let description = IntentDescription("Adds a line at the top of one of your pads in HissyPad, with a time if you choose one.")
  static let openAppWhenRun = false

  @Parameter(title: "Pad", requestValueDialog: IntentDialog("Which pad?"))
  var pad: SiriPad

  @Parameter(title: "Text", requestValueDialog: IntentDialog("What should I add?"))
  var text: String

  @Parameter(title: "Time")
  var when: SiriWhenOption?

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$text) to \(\.$pad)") {
      \.$when
    }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !clean.isEmpty else {
      throw $text.needsValueError(IntentDialog("What should I add?"))
    }
    let said = await SiriAdd.run(clean, pad: pad, when: when)
    return .result(dialog: IntentDialog("\(said)"))
  }
}

// The phrases, said as they are: Siri asks for the line after. The first ones are the ones
// to use. "Add to …" and "New line in …" came first and are kept, but Siri tends to hear
// them as its own (add a song to a playlist, a search), 2026-11-24. The watch app has the
// first command's list (targets/watch/WatchShortcuts.swift): keep them the same. It has no
// command for a time or a pad yet.
struct HissyPadShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AddToInboxIntent(),
      phrases: [
        "\(.applicationName) inbox",
        "Jot in \(.applicationName)",
        "Capture in \(.applicationName)",
        "Write in \(.applicationName)",
        "New \(.applicationName) line",
        "Add to \(.applicationName)",
        "Add to my \(.applicationName) Inbox",
        "New line in \(.applicationName)",
      ],
      shortTitle: "Add to Inbox",
      systemImageName: "plus"
    )
    // A phrase names one thing, the time or the pad, and the app's name. A pad is said by
    // its own name, so the system has to be told the names (SiriSync.tellPads).
    AppShortcut(
      intent: AddForTimeIntent(),
      phrases: [
        "\(.applicationName) \(\.$when)",
        "Jot in \(.applicationName) for \(\.$when)",
        "Capture in \(.applicationName) for \(\.$when)",
        "New \(.applicationName) line for \(\.$when)",
      ],
      shortTitle: "Add for a Time",
      systemImageName: "clock"
    )
    AppShortcut(
      intent: AddToPadIntent(),
      phrases: [
        "\(.applicationName) \(\.$pad)",
        "Jot in \(.applicationName) \(\.$pad)",
        "Capture in \(.applicationName) \(\.$pad)",
        "New \(.applicationName) line in \(\.$pad)",
      ],
      shortTitle: "Add to a Pad",
      systemImageName: "tray.and.arrow.down"
    )
  }
}
