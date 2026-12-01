import Foundation

// The words of the quick capture line (Sources/HissyPad/QuickCapture.swift), with no window
// in them so they can be tested.
public enum QuickText {
  // One line: what was pasted over several is joined by spaces.
  public static func clean(_ typed: String) -> String {
    typed.split(whereSeparator: { $0.isNewline }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
  }

  // What the line says once the page has answered (cmdCapture's outcomes).
  public static func said(_ outcome: String) -> String {
    switch outcome {
    case "duplicate": return "Already in your pad"
    case "local": return "Added to the Inbox on this Mac. It syncs when it can."
    default: return "Added to Inbox"
    }
  }
}
