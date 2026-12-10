// The Current hour: the hour the clock is in, large, and the first of the lines put in it
// as a card (the hour's first item is the hour, in the app too: its words, its state),
// with its state at the left. What is under that item is listed below the card where the
// widget has room, and noted in words where it has not; the hour's other items are only
// counted. No summary and no flags; the category shown is the first line's. A tap on a
// bullet moves the line on through open, doing and done. Its + opens the app on a new item
// for this hour, which lands first in it. A tap anywhere else opens the app's Hours on the
// hour it is now.
//
// The app cannot run when the hour turns, so the snapshot holds the coming hours too
// (Snapshot.hours, by "YYYY-MM-DDTHH" in local time) and the timeline has an entry for the
// start of each of the next 24.
import AppIntents
import SwiftUI
import WidgetKit

// ---- a line behind its bullet, as the Any pad list and the Current hour draw it ------------

// The bullet is the line's state, as in the app: a dot (open), a dot in a ring (doing), a
// cross (done). Three shapes, so nothing rests on the color.
struct Bullet: View {
  let item: WidgetItem
  var big = false // on the Current hour's card

  private var name: String {
    switch item.state {
    case "doing": return "Doing. Tap to mark done"
    case "done": return "Done. Tap to reopen"
    default: return "Open. Tap to mark doing"
    }
  }

  var body: some View {
    let k: CGFloat = big ? 1.3 : 1
    Button(intent: CycleIntent(line: item.id)) {
      ZStack {
        switch item.state {
        case "done":
          Image(systemName: "xmark").font(.system(size: 11 * k, weight: .semibold)).foregroundStyle(Color("inkMute"))
        case "doing":
          Circle().stroke(Color("$accent"), lineWidth: 1.5).frame(width: 14 * k, height: 14 * k)
          Circle().fill(Color("$accent")).frame(width: 6 * k, height: 6 * k)
        default:
          // On the card an open item has a ring to press, as doing has: empty, where doing's holds a dot.
          if big { Circle().stroke(Color("inkMute"), lineWidth: 1.5).frame(width: 14 * k, height: 14 * k) }
          else { Circle().fill(Color("inkSoft")).frame(width: 6, height: 6) }
        }
      }
      .frame(width: big ? 28 : 22, height: big ? 28 : 22)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(name)
  }
}

struct LineRow: View {
  let item: WidgetItem
  var outdent = 0 // levels to draw it further left: 1 for the lines under the hour's card
  var link: URL? = nil // where a tap on its words opens the app; nil leaves it to the widget's own

  var body: some View {
    HStack(alignment: .center, spacing: 6) {
      Bullet(item: item)
      if let link {
        Link(destination: link) {
          HStack(spacing: 0) {
            words
            Spacer(minLength: 0)
          }
        }
      } else {
        words
        Spacer(minLength: 0)
      }
    }
    .padding(.leading, CGFloat(min(max((item.depth ?? 0) - outdent, 0), 4)) * 14)
  }

  private var words: some View {
    Text(item.text.isEmpty ? "(blank line)" : item.text)
      .font(.system(size: 15, design: serif))
      .strikethrough(item.isDone)
      .foregroundStyle(Color(item.isDone ? "inkMute" : "ink"))
      .lineLimit(1)
  }
}

// ---- the widget ----------------------------------------------------------------------------

struct HourEntry: TimelineEntry {
  let date: Date
  let hour: WidgetHour? // nil: nothing was put in this hour
  let ready: Bool       // false until the app has written a snapshot
}

// The slot key of the hour a moment is in, the way the app writes it (core/slot.ts).
func hourKey(_ date: Date) -> String {
  let c = Calendar.current.dateComponents([.year, .month, .day, .hour], from: date)
  return String(format: "%04d-%02d-%02dT%02d", c.year ?? 1970, c.month ?? 1, c.day ?? 1, c.hour ?? 0)
}

// "2pm", as the app says it.
func hourWord(_ date: Date) -> String {
  let hour = Calendar.current.component(.hour, from: date)
  let h = hour % 12 == 0 ? 12 : hour % 12
  return "\(h)\(hour < 12 ? "am" : "pm")"
}

struct HourProvider: TimelineProvider {
  static let sample = HourEntry(
    date: .now,
    hour: WidgetHour(items: [
      WidgetItem(id: "1", text: "Write the proposal", subs: 3, state: "doing"),
      WidgetItem(id: "2", text: "Outline", subs: 0, state: "done", depth: 1),
      WidgetItem(id: "3", text: "First draft", subs: 0, depth: 1),
      WidgetItem(id: "4", text: "Send it to Ana", subs: 0, depth: 1),
      WidgetItem(id: "5", text: "Send the invoice", subs: 0),
    ], category: WidgetCategory(label: "Deep work", icon: "", light: "#5589e0", dark: "#145dff")),
    ready: true
  )

  private func entry(at date: Date, from snap: Snapshot?) -> HourEntry {
    HourEntry(date: date, hour: snap?.hours?[hourKey(date)], ready: snap != nil)
  }

  func placeholder(in context: Context) -> HourEntry {
    Self.sample
  }

  func getSnapshot(in context: Context, completion: @escaping (HourEntry) -> Void) {
    let real = entry(at: .now, from: Shared.snapshot())
    completion(context.isPreview && real.hour == nil ? Self.sample : real)
  }

  // Now, then the start of each of the next 24 hours; after that the system asks again.
  // The app reloads the widget when its data changes, and a bullet reloads it by itself.
  func getTimeline(in context: Context, completion: @escaping (Timeline<HourEntry>) -> Void) {
    let snap = Shared.snapshot()
    let calendar = Calendar.current
    let now = Date()
    let start = calendar.dateInterval(of: .hour, for: now)?.start ?? now
    var entries = [entry(at: now, from: snap)]
    var last = start
    for i in 1...24 {
      guard let next = calendar.date(byAdding: .hour, value: i, to: start) else { break }
      entries.append(entry(at: next, from: snap))
      last = next
    }
    completion(Timeline(entries: entries, policy: .after(last)))
  }
}

extension Color {
  // "#5589e0"; nil for anything else.
  init?(hex: String) {
    let text = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    guard text.count == 6, let n = UInt32(text, radix: 16) else { return nil }
    self.init(red: Double((n >> 16) & 0xff) / 255, green: Double((n >> 8) & 0xff) / 255, blue: Double(n & 0xff) / 255)
  }
}

struct HourView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  let entry: HourEntry

  private var small: Bool { family == .systemSmall }
  // How many of the lines under the first item are listed below its card.
  private var rows: Int { family == .systemLarge ? 9 : family == .systemMedium ? 2 : 0 }
  private var add: URL { appURL("add", pad: hourKeyNow) }

  var body: some View {
    let items = entry.hour?.items ?? []
    // The hour's first item is the hour (its words and its state are the hour's in the
    // app too), so it alone is drawn, as a card; what is under it follows, where it fits.
    let top = items.first
    let under = Array(items.dropFirst().prefix { ($0.depth ?? 0) > 0 })
    let listed = Array(under.prefix(rows))
    let others = max(0, items.filter { ($0.depth ?? 0) == 0 }.count - 1)
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Text(hourWord(entry.date))
          .font(.system(size: small ? 24 : 26, weight: .semibold, design: serif))
          .foregroundStyle(Color("ink")).lineLimit(1).fixedSize()
        if let category = entry.hour?.category {
          // The color is a swatch beside the name, never the only sign of the category.
          RoundedRectangle(cornerRadius: 3)
            .fill(Color(hex: scheme == .dark ? category.dark : category.light) ?? Color("inkMute"))
            .frame(width: 10, height: 10)
          // A small widget has room for the swatch and the icon, not the name.
          if !small || !category.icon.isEmpty {
            Text(small || category.icon.isEmpty ? (small ? category.icon : category.label) : "\(category.icon) \(category.label)")
              .font(.system(size: 12, design: serif)).foregroundStyle(Color("inkSoft")).lineLimit(1)
          }
        }
        Spacer(minLength: 0)
        // A small widget is one tap target (its bullet aside), so there the whole widget adds.
        if small {
          Image(systemName: "plus").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color("$accent"))
            .accessibilityLabel("Add to this hour")
        } else {
          Link(destination: add) {
            Label("Add", systemImage: "plus")
              .font(.system(size: 13, design: serif))
              .foregroundStyle(Color("$accent"))
          }
        }
      }
      if let top {
        HourCard(item: top, lines: small ? 3 : listed.isEmpty ? 2 : 1, note: note(top, under: under, listed: 0, others: others, on: small))
        if !listed.isEmpty {
          VStack(alignment: .leading, spacing: 2) {
            ForEach(listed) { item in
              LineRow(item: item, outdent: 1)
            }
          }
          .padding(.leading, 6)
        }
        if !small, let more = note(top, under: under, listed: listed.count, others: others, on: true) {
          Text(more).font(.system(size: 12, design: serif)).italic().foregroundStyle(Color("inkMute")).lineLimit(1)
            .padding(.leading, 6)
        }
      } else {
        Text(entry.ready ? "Nothing in this hour." : "Open the app once and this fills in.")
          .font(.system(size: 15, design: serif)).italic().foregroundStyle(Color("inkMute"))
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    // A tap anywhere but a bullet or the + opens Hours on the hour it is now. A small widget
    // is one tap target, and there it adds: the card opens over Hours.
    .widgetURL(small ? add : appURL("hours"))
  }

  // What is not drawn, in words: the lines under the first item that are not listed, and
  // the hour's other items. On a small widget it goes in the card; else under the list.
  private func note(_ top: WidgetItem, under: [WidgetItem], listed: Int, others: Int, on: Bool) -> String? {
    guard on else { return nil }
    // `subs` counts every line under the item; a collapsed item lists none of them.
    let hidden = max(top.subs, under.count) - listed
    var parts: [String] = []
    if hidden > 0 { parts.append(listed > 0 ? "+\(hidden) more under it" : small ? "+\(hidden) under" : "+\(hidden) under it") }
    if others > 0 { parts.append(small ? "+\(others) more" : "+\(others) more in this hour") }
    return parts.isEmpty ? nil : parts.joined(separator: small ? ", " : " · ")
  }
}

// The hour's first item, as a card: its state at the left (tap: open, doing, done), its
// words, and a note of what is under it when that is not listed.
struct HourCard: View {
  let item: WidgetItem
  let lines: Int
  let note: String?

  var body: some View {
    HStack(alignment: .top, spacing: 4) {
      Bullet(item: item, big: true)
      VStack(alignment: .leading, spacing: 1) {
        Text(item.text.isEmpty ? "(blank line)" : item.text)
          .font(.system(size: 17, design: serif))
          .strikethrough(item.isDone)
          .foregroundStyle(Color(item.isDone ? "inkMute" : "ink"))
          .lineLimit(lines)
        if let note {
          Text(note).font(.system(size: 12, design: serif)).foregroundStyle(Color("inkMute")).lineLimit(1).minimumScaleFactor(0.8)
        }
      }
      .padding(.top, 3)
      Spacer(minLength: 0)
    }
    .padding(.vertical, 6).padding(.leading, 4).padding(.trailing, 10)
    .background(Color("paperRaised"), in: RoundedRectangle(cornerRadius: 8))
    .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color("rule"), lineWidth: 1))
  }
}

struct HourWidget: Widget {
  let kind = "HissyPadHour"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: HourProvider()) { entry in
      HourView(entry: entry)
        .containerBackground(for: .widget) { Color("$widgetBackground") }
    }
    .configurationDisplayName("Current hour")
    .description("The hour it is now and its first item, with what is under it. Tap the bullet: open, doing, done.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
