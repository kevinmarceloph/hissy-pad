import Foundation

// The app's identifier was ph.marcelo.hissypad.mac until 2026-12-13 and is com.hissypad.mac
// since. macOS keeps what a web view stores (the pad's rows, the sign-in) in a folder named
// by the identifier, ~/Library/WebKit/<identifier>, so under a new name the app would open
// empty with the old data left behind. On its first launch under the new name it takes a
// copy of the old folder. The old one is left where it is: nothing is deleted.
public let formerIdentifiers = ["ph.marcelo.hissypad.mac"]

public enum CarryOver: Equatable {
  case copied(from: String)  // the old app's data is now this one's
  case nothing               // this app has data of its own, or there was none to take
  case failed(String)        // the copy did not finish; what there was of it is removed
}

// `library` is ~/Library. Call it before the first web view is made, with the old app closed.
public func carryOverWebData(to identifier: String, from former: [String] = formerIdentifiers, library: URL, fm: FileManager = .default) -> CarryOver {
  let webkit = library.appendingPathComponent("WebKit", isDirectory: true)
  let mine = webkit.appendingPathComponent(identifier, isDirectory: true)
  // A folder of its own means this app has run before: what it holds is never written over.
  if fm.fileExists(atPath: mine.path) { return .nothing }
  for old in former where old != identifier {
    let theirs = webkit.appendingPathComponent(old, isDirectory: true)
    var isDir: ObjCBool = false
    guard fm.fileExists(atPath: theirs.path, isDirectory: &isDir), isDir.boolValue else { continue }
    // Copied beside it and renamed last, so a copy cut short is never taken for the data.
    let work = webkit.appendingPathComponent(identifier + ".part", isDirectory: true)
    try? fm.removeItem(at: work)
    do {
      try fm.copyItem(at: theirs, to: work)
      try fm.moveItem(at: work, to: mine)
      return .copied(from: old)
    } catch {
      try? fm.removeItem(at: work)
      return .failed(error.localizedDescription)
    }
  }
  return .nothing
}
