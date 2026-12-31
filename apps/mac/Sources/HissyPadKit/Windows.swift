import Foundation

// The app's windows (since 2026-12-28). The first is the one the app has always had: it is
// never closed, only hidden, and its page is the one that syncs and rings. Any other is
// either the whole app again, at a place of its own, or the new item's card and nothing
// else. The others that are open when the app quits are opened again when it starts; this
// file is what is kept of them, and what a window is called.
public enum WindowKind: String {
  case app
  case card
}

public struct SavedWindow: Equatable {
  public var kind: WindowKind
  // The page's place as the address has it after the #, with the #: "#focus", "#sort/inbox".
  public var place: String
  // The window's frame as AppKit writes one (NSWindow.frameDescriptor).
  public var frame: String

  public init(kind: WindowKind, place: String, frame: String) {
    self.kind = kind
    self.place = cleanPlace(place)
    self.frame = frame
  }
}

// The most windows opened again at a start: each is a page of its own.
public let maxSavedWindows = 8

// A place is the page's own words (packages/core/src/spot.ts): letters, digits and a few
// marks. Anything else is no place, and the window opens where the app starts.
public func cleanPlace(_ fragment: String?) -> String {
  guard var text = fragment, !text.isEmpty else { return "" }
  if text.hasPrefix("#") { text.removeFirst() }
  let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-/,:.")
  guard !text.isEmpty, text.count <= 2000, text.unicodeScalars.allSatisfy(allowed.contains) else { return "" }
  return "#" + text
}

// What UserDefaults holds: a list of { kind, place, frame }. What cannot be read is left out.
public func savedWindows(from raw: Any?) -> [SavedWindow] {
  guard let list = raw as? [[String: Any]] else { return [] }
  let read: [SavedWindow] = list.compactMap { item in
    guard let kind = (item["kind"] as? String).flatMap(WindowKind.init(rawValue:)) else { return nil }
    return SavedWindow(kind: kind, place: item["place"] as? String ?? "", frame: item["frame"] as? String ?? "")
  }
  return Array(read.prefix(maxSavedWindows))
}

public func windowsToSave(_ windows: [SavedWindow]) -> [[String: String]] {
  windows.prefix(maxSavedWindows).map { ["kind": $0.kind.rawValue, "place": $0.place, "frame": $0.frame] }
}

// A window's name, in the Window menu and Mission Control: the page's title without the
// app's name after it ("Sort · HissyPad" is Sort), and the card's own for a card.
public func windowTitle(page: String?, card: Bool = false) -> String {
  if card { return "New Item" }
  let title = (page ?? "").trimmingCharacters(in: .whitespaces)
  let tail = " · HissyPad"
  if title.hasSuffix(tail) {
    let name = String(title.dropLast(tail.count)).trimmingCharacters(in: .whitespaces)
    if !name.isEmpty { return name }
  }
  return "HissyPad"
}
