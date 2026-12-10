// Any pad: the lines of one pad, each behind its bullet. Which pad is picked in Edit
// Widget; until one is, it is Today (the day's view, which the snapshot lists like a pad).
// It was the Today widget until 2026-12-01, and its kind is still "HissyPadToday" so the
// ones already on a Home Screen stay.
// A tap on the bullet moves the line on through open, doing and done (LineRow, in
// HourWidget.swift); a crossed-out line stays in the list, crossed out, as it does in the
// pad. The app writes the state for real when it is next in front.
// A tap on a line's words opens the app on that line, selected, and a tap anywhere else on
// the pad itself (Today's mode for Today).
import AppIntents
import SwiftUI
import WidgetKit

struct PadEntry: TimelineEntry {
  let date: Date
  let pad: WidgetPad? // nil: no such pad yet (or the app has not written a snapshot)
  let name: String    // what to call the pad when it is not there
  let ready: Bool     // false until the app has written a snapshot
}

struct PadProvider: AppIntentTimelineProvider {
  static let sample = PadEntry(
    date: .now,
    pad: WidgetPad(id: "today", name: "Today", count: 4, items: [
      WidgetItem(id: "1", text: "Call the dentist", subs: 0),
      WidgetItem(id: "2", text: "Send the invoice", subs: 0, state: "doing"),
      WidgetItem(id: "3", text: "Plan the trip", subs: 2),
      WidgetItem(id: "4", text: "Water the plants", subs: 0, state: "done"),
    ]),
    name: "Today",
    ready: true
  )

  private func entry(for configuration: InboxConfig) -> PadEntry {
    guard let snap = Shared.snapshot() else {
      return PadEntry(date: .now, pad: nil, name: "Today", ready: false)
    }
    // The pad that was picked, if it is still there; else Today.
    let picked = configuration.pad.flatMap { want in snap.pads.first { $0.id == want.id } }
    let pad = picked ?? snap.pads.first { $0.id == todayPadId }
    return PadEntry(date: .now, pad: pad, name: "Today", ready: true)
  }

  func placeholder(in context: Context) -> PadEntry {
    Self.sample
  }

  func snapshot(for configuration: InboxConfig, in context: Context) async -> PadEntry {
    let real = entry(for: configuration)
    return context.isPreview && real.pad == nil ? Self.sample : real
  }

  func timeline(for configuration: InboxConfig, in context: Context) async -> Timeline<PadEntry> {
    Timeline(entries: [entry(for: configuration)], policy: .never)
  }
}

struct PadView: View {
  @Environment(\.widgetFamily) private var family
  let entry: PadEntry

  private var rows: Int { family == .systemLarge ? 10 : 4 }

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Text(entry.pad?.name ?? entry.name)
          .font(.system(size: 13, design: serif)).italic().foregroundStyle(Color("inkSoft")).lineLimit(1)
        if let pad = entry.pad, pad.count > 0 {
          Text("\(pad.count)").font(.system(size: 12, design: serif)).foregroundStyle(Color("inkMute"))
        }
        Spacer(minLength: 0)
        if let pad = entry.pad, family != .systemSmall {
          Link(destination: appURL("add", pad: pad.id)) {
            Label("Add", systemImage: "plus")
              .font(.system(size: 13, design: serif))
              .foregroundStyle(Color("$accent"))
          }
        }
      }
      if let pad = entry.pad, !pad.items.isEmpty {
        ForEach(Array(pad.items.prefix(rows))) { item in
          // A small widget is one tap target (its bullets aside): there the whole of it
          // opens the pad.
          LineRow(item: item, link: family == .systemSmall ? nil : appURL("line", pad: pad.id, line: item.id))
        }
      } else {
        Text(entry.ready ? "Nothing in \(entry.pad?.name ?? entry.name)." : "Open the app once and this fills in.")
          .font(.system(size: 15, design: serif)).italic().foregroundStyle(Color("inkMute"))
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .widgetURL(entry.pad.map { appURL("pad", pad: $0.id) })
  }
}

struct PadWidget: Widget {
  let kind = "HissyPadToday"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: InboxConfig.self, provider: PadProvider()) { entry in
      PadView(entry: entry)
        .containerBackground(for: .widget) { Color("$widgetBackground") }
    }
    .configurationDisplayName("Any pad")
    .description("The lines of a pad you pick: Today, the Inbox or one of yours. Tap a bullet: open, doing, done.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
