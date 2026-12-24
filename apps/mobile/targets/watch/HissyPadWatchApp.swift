import SwiftUI
import WatchKit

@main
struct HissyPadWatchApp: App {
  @StateObject private var store = WatchStore.shared

  var body: some Scene {
    WindowGroup {
      PadListView()
        .environmentObject(store)
    }
    // Time the system gives now and then while the app is away (WatchStore.rest asks for it).
    .backgroundTask(.appRefresh(WatchStore.refreshTask)) {
      await WatchStore.shared.background()
    }
  }
}

private let serif = Font.Design.serif

// The first screen: Today, the hour it is now, the Inbox and the pads, each with how many
// lines it has left to do.
struct PadListView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.scenePhase) private var phase

  var body: some View {
    NavigationStack {
      Group {
        if store.pads.isEmpty {
          VStack(spacing: 6) {
            Text("HissyPad").font(.system(.headline, design: serif)).italic()
            Text("Open HissyPad on your iPhone once and your pads appear here. After that the watch syncs on its own.")
              .font(.system(.footnote, design: serif))
              .foregroundStyle(.secondary)
              .multilineTextAlignment(.center)
          }
          .padding()
        } else {
          List {
            ForEach(store.pads) { pad in
              NavigationLink(value: pad.id) {
                HStack {
                  Text(pad.name).font(.system(.body, design: serif)).lineLimit(1)
                  Spacer(minLength: 4)
                  if pad.count > 0 {
                    Text("\(pad.count)").font(.system(.footnote, design: serif)).foregroundStyle(.secondary)
                  }
                }
              }
            }
            if !store.footer.isEmpty {
              // Where the lines came from and when. A tap syncs now.
              Button {
                store.wake()
              } label: {
                Text(store.footer)
                  .font(.system(.caption2, design: serif))
                  .foregroundStyle(.secondary)
              }
              .buttonStyle(.plain)
              .listRowBackground(Color.clear)
            }
          }
        }
      }
      .navigationTitle("HissyPad")
      .navigationDestination(for: String.self) { PadView(padId: $0) }
    }
    .onChange(of: phase, initial: true) { _, now in
      if now == .active { store.wake() } else { store.rest() }
      if now == .background { store.letGo() }
    }
  }
}

// One list of the first screen: Today, the hour it is now, or a pad's top-level lines.
struct PadView: View {
  @EnvironmentObject private var store: WatchStore
  let padId: String

  var body: some View {
    let pad = store.pad(padId)
    LineList(lines: pad, title: pad?.name ?? "Pad", addTo: padId, empty: padId == hourKeyNow ? "Nothing in this hour." : padId == todayPadId ? "Nothing for today." : "Nothing open here.")
  }
}

// A line that was opened, for the navigation: its sub-items are the next screen.
struct LineRef: Hashable {
  let id: String
}

// What is under one line: its open sub-items, under the line's own words (the title has
// room for a word or two of them). Each can be opened the same way.
struct SubLinesView: View {
  @EnvironmentObject private var store: WatchStore
  let lineId: String

  var body: some View {
    let lines = store.lines(under: lineId)
    LineList(lines: lines, title: lines?.name ?? "Line", heading: lines?.name)
  }
}

// A list of lines: Today's, an hour's, a pad's, or the ones under a line. The circle crosses
// a line out; so does a swipe. A line crossed out stays where it is, crossed out, until the
// watch is put down, and its circle takes the Done back (2026-12-24). A tap on a line that
// has lines under it opens them (Kevin, 2026-12-24); on any other it edits the text, which a
// swipe the other way does for every line.
// "New line" (not for the lines under a line) opens the watch's own text entry (dictation,
// scribble or its keyboard) and puts what was said at the top of the pad; in Today and in
// the hour it is now, at the top of the Inbox with that day or that hour.
struct LineList: View {
  @EnvironmentObject private var store: WatchStore
  let lines: WatchList?
  let title: String
  var heading: String? = nil // the line these are under, said in full over them
  var addTo: String? = nil   // the pad a new line goes to; nil for a list with no "New line"
  var empty = "Nothing open here."
  @State private var editing: WatchLine? // the line whose text is being changed
  @State private var opened: LineRef?    // the line whose sub-items are shown

  private func finish(_ item: WatchLine) {
    WKInterfaceDevice.current().play(.success)
    withAnimation { store.done(item) }
  }

  private func undo(_ item: WatchLine) {
    WKInterfaceDevice.current().play(.click)
    withAnimation { store.reopen(item) }
  }

  // Only the watch's own copy has what is under a line, and can take an edit: the phone's
  // snapshot lists top-level lines and cannot take an edit back.
  private func opens(_ item: WatchLine) -> Bool { store.onItsOwn && item.subs > 0 }

  private func tap(_ item: WatchLine) {
    guard store.onItsOwn else { return }
    if opens(item) { opened = LineRef(id: item.id) } else if !item.done { editing = item }
  }

  // The mark a line is crossed out with: a circle, a box for a checkbox; half filled while
  // the line is being done, ticked once it is. The shape says it, not the color.
  private func mark(_ item: WatchLine) -> String {
    let box = item.kind == .checkbox
    if item.done { return box ? "checkmark.square.fill" : "checkmark.circle.fill" }
    if item.doing { return box ? "square.lefthalf.filled" : "circle.lefthalf.filled" }
    return box ? "square" : "circle"
  }

  // Under a line's words: when it is for, and how many lines are under it.
  @ViewBuilder private func notes(_ item: WatchLine) -> some View {
    if !item.when.isEmpty || item.subs > 0 || item.doing {
      HStack(spacing: 3) {
        if item.doing { Text("Doing") }
        if !item.when.isEmpty { Text(item.when) }
        if item.subs > 0 {
          Text("+\(item.subs) under it")
          if opens(item) { Image(systemName: "chevron.right").imageScale(.small) }
        }
      }
      .font(.system(.caption2, design: serif))
      .foregroundStyle(.secondary)
    }
  }

  @ViewBuilder private func row(_ item: WatchLine) -> some View {
    switch item.kind {
    case .section:
      // A heading the list makes: "Hourly Items", "Scheduled".
      Text(item.text.uppercased())
        .font(.system(.caption2, design: serif)).fontWeight(.semibold)
        .foregroundStyle(.secondary)
        .frame(maxWidth: .infinity, alignment: .leading)
        .listRowBackground(Color.clear)
        .accessibilityAddTraits(.isHeader)
    case .divider:
      // A section divider: a rule with its words in the middle. Never an item.
      HStack(spacing: 6) {
        Rectangle().fill(.secondary.opacity(0.5)).frame(height: 1)
        if !item.text.isEmpty {
          Text(item.text).font(.system(.caption2, design: serif)).foregroundStyle(.secondary).lineLimit(1).fixedSize()
        }
        Rectangle().fill(.secondary.opacity(0.5)).frame(height: 1)
      }
      .listRowBackground(Color.clear)
      .accessibilityElement(children: .combine)
    case .heading:
      // A header line: a sub-pad at a pad's top level. It is opened, not crossed out.
      Button {
        tap(item)
      } label: {
        HStack(spacing: 4) {
          Text(item.text.isEmpty ? "(blank header)" : item.text)
            .font(.system(.body, design: serif)).fontWeight(.semibold)
            .frame(maxWidth: .infinity, alignment: .leading)
          if item.subs > 0 {
            Text("\(item.subs)").font(.system(.footnote, design: serif)).foregroundStyle(.secondary)
            if opens(item) { Image(systemName: "chevron.right").imageScale(.small).foregroundStyle(.secondary) }
          }
        }
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(.isHeader)
      .accessibilityHint(opens(item) ? "Opens the lines under it" : "")
    case .line, .checkbox:
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Button {
          if item.done { undo(item) } else { finish(item) }
        } label: {
          Image(systemName: mark(item)).font(.system(size: 20)).foregroundStyle(Color.accentColor)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.done ? "Done. Mark not done" : "Mark done")
        VStack(alignment: .leading, spacing: 2) {
          Text(item.text.isEmpty ? "(blank line)" : item.text)
            .font(.system(.body, design: serif))
            .strikethrough(item.done)
            .foregroundStyle(item.done ? .secondary : .primary)
          notes(item)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture { tap(item) }
        .accessibilityAddTraits(.isButton)
        .accessibilityHint(opens(item) ? "Opens the lines under it" : store.onItsOwn && !item.done ? "Edits the line" : "")
      }
      .swipeActions(edge: .leading) {
        if store.onItsOwn && !item.done {
          Button {
            editing = item
          } label: {
            Label("Edit", systemImage: "pencil")
          }
        }
      }
      .swipeActions(edge: .trailing) {
        if item.done {
          Button {
            undo(item)
          } label: {
            Label("Undo", systemImage: "arrow.uturn.backward")
          }
        } else {
          Button {
            finish(item)
          } label: {
            Label("Done", systemImage: "checkmark")
          }
          .tint(.accentColor)
        }
      }
    }
  }

  var body: some View {
    List {
      if let heading, !heading.isEmpty {
        Text(heading)
          .font(.system(.footnote, design: serif))
          .foregroundStyle(.secondary)
          .lineLimit(4)
          .listRowBackground(Color.clear)
      }
      if lines != nil, let addTo {
        TextFieldLink(prompt: Text("New line")) {
          Label("New line", systemImage: "plus")
            .font(.system(.body, design: serif))
            .foregroundStyle(Color.accentColor)
        } onSubmit: { text in
          let added = withAnimation { store.add(text, to: addTo) }
          if added { WKInterfaceDevice.current().play(.click) }
        }
      }
      if let lines, !lines.items.isEmpty {
        ForEach(lines.items) { item in
          row(item)
        }
        // (The phone's snapshot holds a pad's first lines only.)
        if !store.onItsOwn, lines.count > lines.items.count {
          Text("and \(lines.count - lines.items.count) more on your iPhone")
            .font(.system(.caption2, design: serif)).italic()
            .foregroundStyle(.secondary)
            .listRowBackground(Color.clear)
        }
      } else {
        Text(empty)
          .font(.system(.body, design: serif)).italic()
          .foregroundStyle(.secondary)
          .listRowBackground(Color.clear)
      }
    }
    .navigationTitle(title)
    .navigationDestination(item: $opened) { SubLinesView(lineId: $0.id) }
    .sheet(item: $editing) { item in
      EditLineView(item: item) { text in
        if store.edit(item, text: text) { WKInterfaceDevice.current().play(.click) }
        editing = nil
      }
    }
  }
}

// A line's text, to change: the field starts with it, and Save keeps what is there.
struct EditLineView: View {
  let item: WatchLine
  let save: (String) -> Void
  @State private var draft: String

  init(item: WatchLine, save: @escaping (String) -> Void) {
    self.item = item
    self.save = save
    _draft = State(initialValue: item.text)
  }

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        TextField("Line", text: $draft)
          .font(.system(.body, design: serif))
        Button("Save") { save(draft) }
          .tint(.accentColor)
      }
    }
  }
}
