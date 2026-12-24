// swift-tools-version:5.9
import PackageDescription

// The watch's row logic (targets/watch/Rows.swift, with the shapes it shares with the
// widgets), as a package of its own so it can be tested: the two files are Foundation only
// and are linked here, not copied. `swift test` runs on a Mac and on Linux.
let package = Package(
  name: "WatchRows",
  targets: [
    .target(name: "WatchRows"),
    .testTarget(name: "WatchRowsTests", dependencies: ["WatchRows"], resources: [.copy("cases.json")]),
  ],
  swiftLanguageVersions: [.v5]
)
