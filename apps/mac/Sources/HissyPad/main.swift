import AppKit
import Carbon.HIToolbox
import HissyPadKit
import UserNotifications
import WebKit

// HissyPad for the Mac. Windows around the web app, served from a folder on this Mac
// under the app's own scheme (app://hissypad/), so it opens with no network. What the shell
// adds: the menu bar, a link scheme for sign-in (hissypad://), notifications for chimes, a
// copy of the live site's build fetched in the background (HissyPadKit's Updater), and
// quick capture: a line for the Inbox from any app (QuickCapture.swift).
//
// The first window is the app as it always was: closing it hides it, and its page is the
// one that syncs and rings. Since 2026-12-28 there can be others (File > New Window, New
// Item Window), each a page of its own at a place of its own, so a focus, a sort and a new
// item can be up side by side. The pages share what is stored, and what one writes it says
// to the others through here (`peers`; apps/web/src/platform/peers.ts).
//
// The page knows it is here by `window.hissypadMac` (apps/web/src/platform/os.ts) and talks
// back through `window.webkit.messageHandlers.hissypad`.

let scheme = "app"
let home = URL(string: "app://hissypad/")!
let paper = NSColor(srgbRed: 0xf7 / 255, green: 0xf4 / 255, blue: 0xec / 255, alpha: 1)
let paperDark = NSColor(srgbRed: 0x1b / 255, green: 0x1a / 255, blue: 0x17 / 255, alpha: 1)

// Serves the build's files for app://hissypad/….
final class Files: NSObject, WKURLSchemeHandler {
  var folder: URL?

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, let folder,
          let file = fileFor(path: url.path, in: folder),
          let data = try? Data(contentsOf: file) else {
      let gone = HTTPURLResponse(url: task.request.url ?? home, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Length": "0"])!
      task.didReceive(gone)
      task.didFinish()
      return
    }
    let headers = ["Content-Type": mimeType(file), "Content-Length": String(data.count), "Cache-Control": "no-cache"]
    task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
    task.didReceive(data)
    task.didFinish()
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// The page fills the window, title bar and all, and a web view never moves its window. So
// a press where the page says a title bar would be (DragRegions) moves the window here, as
// a title bar's would: dragged to a screen's edge it tiles, and a double click fills it.
final class PageView: WKWebView {
  var regions = DragRegions()

  override func mouseDown(with event: NSEvent) {
    let at = convert(event.locationInWindow, from: nil)
    let y = isFlipped ? at.y : bounds.height - at.y
    guard let window, regions.moves(x: at.x, y: y, zoom: pageZoom) else { return super.mouseDown(with: event) }
    if event.clickCount == 2 { return titleDoubleClick(window) }
    window.performDrag(with: event)
  }
}

// What System Settings says a double click on a title bar does: fill, minimize, nothing.
func titleDoubleClick(_ window: NSWindow) {
  let action = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize"
  if action == "Minimize" { window.performMiniaturize(nil) } else if action != "None" { window.zoom(nil) }
}

// One window and its page.
final class Pane {
  let window: NSWindow
  let web: PageView
  // nil for the first window.
  let kind: WindowKind?
  var loaded = false
  var titleWatch: NSKeyValueObservation?

  init(window: NSWindow, web: PageView, kind: WindowKind?) {
    self.window = window
    self.web = web
    self.kind = kind
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
  // The first window, and the others in the order they were opened.
  private var main: Pane!
  private var extras: [Pane] = []
  private var panes: [Pane] { main == nil ? extras : [main!] + extras }
  private var window: NSWindow { main.window }
  private var web: PageView { main.web }
  // The window a menu command is for: the one in front.
  private var current: Pane {
    let front = NSApp.keyWindow ?? NSApp.mainWindow
    return panes.first { $0.window === front } ?? main!
  }
  // The same for a command that goes somewhere or acts on lines: a window that is only the
  // new item's card has no places, so the first window takes it.
  private var page: Pane { current.kind == .card ? main! : current }
  private func paneOf(_ view: WKWebView?) -> Pane? { panes.first { $0.web === view } }
  // What every page keeps its data in: the app's own, or one that is gone at quit for a probe.
  private lazy var dataStore: WKWebsiteDataStore = probe != nil ? .nonPersistent() : .default()
  // The other windows that were open at the last quit are opened once the first has its rows.
  private var restored = false
  private var quitting = false
  private let files = Files()
  private var showing: WebBundle?
  private var waiting: WebBundle?
  private var updater: Updater?
  private var checkedAt = Date.distantPast
  private var loaded: Bool { main?.loaded ?? false }
  // Quick capture: Control-Option-Space in any app, or File > Quick Capture.
  private let quick = QuickCapture()
  private var hotKey: HotKey?
  // Links that arrived before the page was up.
  private var links: [URL] = []
  private let env = ProcessInfo.processInfo.environment
  // A check run from the command line (see apps/mac/README.md): no update, no saved data.
  private var probe: String? { env["HISSYPAD_PROBE"] }
  // Notifications need a real app bundle; `swift run` has none.
  private var canNotify: Bool { Bundle.main.bundleIdentifier != nil && probe == nil }

  // ---- launch ----------------------------------------------------------------------------

  func applicationDidFinishLaunching(_ note: Notification) {
    // Before any web view: the data of the app under its identifier of before (CarryOver.swift).
    if probe == nil, let id = Bundle.main.bundleIdentifier,
       let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first {
      switch carryOverWebData(to: id, library: library) {
      case .copied(let old):
        // Its zoom too, the one setting the shell keeps.
        if let zoom = UserDefaults(suiteName: old)?.object(forKey: "zoom") as? Double { UserDefaults.standard.set(zoom, forKey: "zoom") }
      case .failed(let why): NSLog("HissyPad: the data of the app before was not carried over: %@", why)
      case .nothing: break
      }
    }
    let shipped = (env["HISSYPAD_WEB"].map { URL(fileURLWithPath: $0) } ?? Bundle.main.resourceURL?.appendingPathComponent("web")).flatMap(WebBundle.at)
    if probe == nil, env["HISSYPAD_WEB"] == nil,
       let site = (Bundle.main.object(forInfoDictionaryKey: "HissyPadSite") as? String).flatMap(URL.init(string:)) {
      updater = Updater(site: site, store: Updater.defaultStore())
    }
    showing = WebBundle.pick(shipped: shipped, fetched: updater?.fetched())
    files.folder = showing?.folder

    NSApp.mainMenu = buildMenu()
    main = buildPane(kind: nil)
    if canNotify { UNUserNotificationCenter.current().delegate = self }
    quick.send = { [weak self] text, card, done in
      guard let self, self.loaded else { return done(nil) }
      self.web.callAsyncJavaScript("return window.hissypadCapture ? await window.hissypadCapture(text, card) : null", arguments: ["text": text, "card": card], in: nil, in: .page) { result in
        if case .success(let value) = result { done(value as? String) } else { done(nil) }
      }
    }
    quick.showApp = { [weak self] in
      self?.window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
    }
    if probe == nil { hotKey = HotKey(keyCode: kVK_Space, modifiers: controlKey | optionKey) { [weak self] in self?.quick.toggle() } }

    if showing == nil {
      web.loadHTMLString("<body style='font: 17px Charter, Georgia, serif; padding: 3rem; background: #f7f4ec; color: #1f1c17'><p>HissyPad has no copy of itself to open yet. It fetches one when this Mac is online: connect, then choose Reload from the View menu.</p></body>", baseURL: nil)
    } else {
      web.load(URLRequest(url: home))
    }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    checkForUpdate(force: showing == nil)
    if probe != nil { runProbe() }
  }

  // A window and its page. `kind` is nil for the first window; another is the whole app
  // again or the new item's card (HissyPadKit's Windows.swift). The page is told which it
  // is before it runs: `window` is 'main' for the one that syncs and rings, 'extra' for the
  // rest, and `card` for a window that is the card and nothing else.
  private func buildPane(kind: WindowKind?) -> Pane {
    let config = WKWebViewConfiguration()
    // Tab goes to every control of the page, links too, as in a browser with full keyboard access.
    config.preferences.tabFocusesLinks = true
    // The first window rings the chimes whichever window is being worked in, so its sound
    // cannot wait for a press on its own page.
    config.mediaTypesRequiringUserActionForPlayback = []
    config.setURLSchemeHandler(files, forURLScheme: scheme)
    config.websiteDataStore = dataStore
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev"
    let hello = "window.hissypadMac = { version: \(json(version)), notifications: \(canNotify), windows: true, window: \(json(kind == nil ? "main" : "extra")), card: \(kind == .card) }; document.documentElement.classList.add('is-mac');"
    config.userContentController.addUserScript(WKUserScript(source: hello, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "hissypad")

    let web = PageView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = false
    web.setValue(false, forKey: "drawsBackground")
    if #available(macOS 13.3, *) { web.isInspectable = true }
    let zoom = UserDefaults.standard.double(forKey: "zoom")
    if zoom > 0 { web.pageZoom = zoom }

    // The page draws under the title bar and says where its empty title places are, which
    // move the window (PageView); it keeps its top 28pt free of anything to press.
    let size = kind == .card ? NSSize(width: 520, height: 600) : kind == .app ? NSSize(width: 1040, height: 760) : NSSize(width: 1180, height: 820)
    let window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    window.title = windowTitle(page: nil, card: kind == .card)
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    // Each window is one of the app's own, not a tab of another.
    window.tabbingMode = .disallowed
    if let first = main {
      window.appearance = first.window.appearance
      window.backgroundColor = first.window.backgroundColor
    } else {
      window.backgroundColor = paper
    }
    window.minSize = kind == .card ? NSSize(width: 360, height: 320) : kind == .app ? NSSize(width: 560, height: 400) : NSSize(width: 760, height: 480)
    window.isReleasedWhenClosed = false
    window.delegate = self
    window.contentView = web
    window.center()
    if kind == nil { window.setFrameAutosaveName("HissyPad") }
    let pane = Pane(window: window, web: web, kind: kind)
    // The window is named for where its page is, for the Window menu and Mission Control.
    if kind != .card {
      pane.titleWatch = web.observe(\.title, options: [.new]) { [weak pane] _, change in
        let title = change.newValue ?? nil
        DispatchQueue.main.async { pane?.window.title = windowTitle(page: title) }
      }
    }
    return pane
  }

  // Another window: the whole app at `place` ("#focus"; where the app starts when empty),
  // or the new item's card. `frame` is where it was when the app last quit.
  @discardableResult
  private func openWindow(kind: WindowKind, place: String, frame: String = "") -> Pane? {
    guard showing != nil else { return nil }
    let from = current.window
    let pane = buildPane(kind: kind)
    extras.append(pane)
    if frame.isEmpty {
      // Beside the window it was opened from, a step down and to the right.
      let at = from.isVisible ? from.frame : pane.window.frame
      pane.window.setFrameTopLeftPoint(NSPoint(x: at.minX + 28, y: at.maxY - 28))
    } else {
      pane.window.setFrame(from: frame)
    }
    pane.web.load(URLRequest(url: URL(string: home.absoluteString + cleanPlace(place)) ?? home))
    pane.window.makeKeyAndOrderFront(nil)
    saveWindows()
    return pane
  }

  // The other windows as they are now, kept for the next start.
  private func saveWindows() {
    guard probe == nil else { return }
    let open = extras.compactMap { pane -> SavedWindow? in
      guard let kind = pane.kind else { return nil }
      return SavedWindow(kind: kind, place: kind == .card ? "#pad/inbox" : cleanPlace(pane.web.url?.fragment), frame: pane.window.frameDescriptor)
    }
    UserDefaults.standard.set(windowsToSave(open), forKey: "windows")
  }

  // Once, when the first window's page has its rows (its `ready`; a build of the page from
  // before says nothing, so a little after it has loaded): a first run's welcome is made
  // by the first window alone.
  private func restoreWindows() {
    guard !restored else { return }
    restored = true
    if let place = env["HISSYPAD_PROBE_WINDOW"] {
      openWindow(kind: place == "card" ? .card : .app, place: place == "card" ? "#pad/inbox" : place)
      return
    }
    guard probe == nil else { return }
    for saved in savedWindows(from: UserDefaults.standard.array(forKey: "windows")) {
      openWindow(kind: saved.kind, place: saved.place, frame: saved.frame)
    }
    main.window.makeKeyAndOrderFront(nil)
  }

  // ---- the window stays the app --------------------------------------------------------------

  // Closing the first window hides it: the page keeps syncing and ringing its chimes, and
  // the Dock brings it back. Any other window is closed for good, with its page.
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    if probe != nil || sender !== main.window { return true }
    sender.orderOut(nil)
    return false
  }

  func windowWillClose(_ note: Notification) {
    guard let closed = note.object as? NSWindow, let at = extras.firstIndex(where: { $0.window === closed }) else { return }
    let pane = extras.remove(at: at)
    pane.titleWatch = nil
    pane.web.configuration.userContentController.removeScriptMessageHandler(forName: "hissypad", contentWorld: .page)
    pane.web.navigationDelegate = nil
    pane.web.uiDelegate = nil
    pane.web.stopLoading()
    if !quitting { saveWindows() }
  }

  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    // The windows that are open now are the ones the next start opens, each where it is.
    saveWindows()
    quitting = true
    return .terminateNow
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    if !hasVisibleWindows { window.makeKeyAndOrderFront(nil) }
    return true
  }

  func applicationDidBecomeActive(_ note: Notification) {
    checkForUpdate(force: false)
  }

  // A newer build is put in while nobody is looking at the page.
  func applicationDidResignActive(_ note: Notification) {
    applyWaiting()
  }

  // ---- links ---------------------------------------------------------------------------------

  // hissypad://auth#access_token=…: the way back in from a sign-in in the browser.
  func application(_ application: NSApplication, open urls: [URL]) {
    main?.window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    for url in urls where url.scheme == "hissypad" {
      if loaded { hand(url) } else { links.append(url) }
    }
  }

  private func hand(_ url: URL) {
    web.evaluateJavaScript("window.hissypadOpen && window.hissypadOpen(\(json(linkParams(url))))", completionHandler: nil)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard let pane = paneOf(webView) else { return }
    pane.loaded = true
    guard pane === main else { return }
    links.forEach(hand)
    links = []
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.restoreWindows() }
  }

  // Only the app's own pages open in the window. Anything else (a link in a line, the
  // sign-in page of Google) goes to the browser.
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url else { return decisionHandler(.cancel) }
    if url.scheme == scheme || url.scheme == "about" || action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
    if ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
    decisionHandler(.cancel)
  }

  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url, ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
    return nil
  }

  // A file picked on the page (Import): the system's own panel.
  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = false
    panel.beginSheetModal(for: paneOf(webView)?.window ?? window) { answer in completionHandler(answer == .OK ? panel.urls : nil) }
  }

  // The web process can be put down under memory pressure: bring the page back.
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.reload()
  }

  // ---- the page talks back -------------------------------------------------------------------

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == scheme,
          let body = message.body as? [String: Any], let type = body["type"] as? String else { return replyHandler(nil, "not understood") }
    // The window whose page is asking.
    let from = paneOf(message.webView) ?? main!
    let window = from.window
    switch type {
    case "theme":
      // "light", "dark", or anything else for the system's. The theme is the device's, so
      // every window follows.
      let theme = body["theme"] as? String
      for pane in panes {
        pane.window.appearance = theme == "dark" ? NSAppearance(named: .darkAqua) : theme == "light" ? NSAppearance(named: .aqua) : nil
        let dark = pane.window.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        pane.window.backgroundColor = dark ? paperDark : paper
      }
      replyHandler(nil, nil)
    case "titleDoubleClick":
      // A double click where a title bar would be, from a page that says no drag regions.
      titleDoubleClick(window)
      replyHandler(nil, nil)
    case "dragRegions":
      from.web.regions = DragRegions(message: body)
      replyHandler(nil, nil)
    case "peers":
      // What one window's page says to the others (apps/web/src/platform/peers.ts): the rows
      // it wrote, how its sync stands. Passed on as it came, to every other page that is up.
      if let said = body["message"] {
        let script = "window.hissypadPeer && window.hissypadPeer(\(json(said)))"
        for pane in panes where pane !== from && pane.loaded { pane.web.evaluateJavaScript(script, completionHandler: nil) }
      }
      replyHandler(nil, nil)
    case "ready":
      // The first window's page has its rows: the other windows can open.
      if from === main { restoreWindows() }
      replyHandler(nil, nil)
    case "notifyState":
      notifyState(replyHandler)
    case "notifyAsk":
      guard canNotify else { return replyHandler("denied", nil) }
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { _, _ in self.notifyState(replyHandler) }
    case "notify":
      guard canNotify else { return replyHandler(nil, nil) }
      let content = UNMutableNotificationContent()
      content.title = body["title"] as? String ?? "HissyPad"
      content.body = body["body"] as? String ?? ""
      // One chime replaces the last instead of stacking up.
      let id = body["tag"] as? String ?? UUID().uuidString
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
      replyHandler(nil, nil)
    case "save":
      // Export (Settings > Export…): a file the page made, saved where the person picks.
      // Answers "saved" or "cancelled"; a build from before answers "not understood", and
      // the page says to update the app.
      guard let name = body["name"] as? String, let text = body["body"] as? String else { return replyHandler(nil, "not understood") }
      let panel = NSSavePanel()
      panel.nameFieldStringValue = name
      panel.canCreateDirectories = true
      panel.beginSheetModal(for: window) { answer in
        guard answer == .OK, let url = panel.url else { return replyHandler("cancelled", nil) }
        do {
          try text.write(to: url, atomically: true, encoding: .utf8)
          replyHandler("saved", nil)
        } catch {
          replyHandler(nil, error.localizedDescription)
        }
      }
    case "update":
      // Settings' "Restart to update": fetch the site's build now and swap it in.
      checkForUpdate(force: true)
      replyHandler(true, nil)
    default:
      replyHandler(nil, "not understood")
    }
  }

  private func notifyState(_ reply: @escaping (Any?, String?) -> Void) {
    guard canNotify else { return reply("denied", nil) }
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      let state = settings.authorizationStatus == .notDetermined ? "default" : settings.authorizationStatus == .denied ? "denied" : "granted"
      DispatchQueue.main.async { reply(state, nil) }
    }
  }

  // A chime shows while the app is in front too: the page plays the sound itself.
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
    done([.banner, .list])
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    DispatchQueue.main.async {
      self.window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
      self.web.evaluateJavaScript("location.hash = '#hours'", completionHandler: nil)
    }
    done()
  }

  // ---- updates -------------------------------------------------------------------------------

  private func checkForUpdate(force: Bool, said: Bool = false) {
    guard let updater else {
      if said { say("This copy does not check for updates.", "It was started for a test, or it has no site to ask.") }
      return
    }
    if !force && Date().timeIntervalSince(checkedAt) < 600 { return }
    checkedAt = Date()
    let showingNow = showing?.manifest
    Task { @MainActor in
      do {
        if let next = try await updater.check(showing: showingNow) {
          self.waiting = next
          if force || !NSApp.isActive { self.applyWaiting() }
        } else if said {
          self.say("HissyPad is up to date.", "This is the build the site has.")
        }
      } catch {
        if said { self.say("The update did not come through.", error.localizedDescription) }
      }
    }
  }

  private func applyWaiting() {
    guard let next = waiting else { return }
    waiting = nil
    showing = next
    files.folder = next.folder
    updater?.prune(keeping: [next.manifest.version])
    // Every window gets the new build, each where it is.
    for pane in panes {
      pane.loaded = false
      if pane.web.url?.scheme == scheme { pane.web.reload() } else { pane.web.load(URLRequest(url: home)) }
    }
  }

  private func say(_ title: String, _ text: String) {
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    alert.beginSheetModal(for: current.window.isVisible ? current.window : window)
  }

  // ---- menus ---------------------------------------------------------------------------------

  private func buildMenu() -> NSMenu {
    let bar = NSMenu()
    func menu(_ title: String, _ fill: (NSMenu) -> Void) {
      let item = NSMenuItem()
      let sub = NSMenu(title: title)
      fill(sub)
      item.submenu = sub
      bar.addItem(item)
    }
    func add(_ menu: NSMenu, _ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, tag: Int = 0) {
      let item = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
      item.keyEquivalentModifierMask = mods
      item.tag = tag
    }

    menu("HissyPad") { m in
      add(m, "About HissyPad", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
      add(m, "Check for Updates…", #selector(checkNow))
      m.addItem(.separator())
      add(m, "Settings…", #selector(showSettings), ",")
      m.addItem(.separator())
      add(m, "Hide HissyPad", #selector(NSApplication.hide(_:)), "h")
      add(m, "Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option])
      add(m, "Show All", #selector(NSApplication.unhideAllApplications(_:)))
      m.addItem(.separator())
      add(m, "Quit HissyPad", #selector(NSApplication.terminate(_:)), "q")
    }
    menu("File") { m in
      add(m, "New Item", #selector(pageCommand(_:)), "n", tag: 0)
      // Another window on the app, where the one in front is; and one that is only the new
      // item's card, which opens the next card when one is added.
      add(m, "New Window", #selector(newWindow), "n", [.command, .shift])
      add(m, "New Item Window", #selector(newCardWindow), "n", [.command, .option])
      m.addItem(.separator())
      add(m, "Search…", #selector(pageCommand(_:)), "k", tag: 1)
      // The same key works from any other app (HotKey).
      add(m, "Quick Capture", #selector(quickCapture), " ", [.control, .option])
      m.addItem(.separator())
      add(m, "Close Window", #selector(NSWindow.performClose(_:)), "w")
    }
    // The page takes its own keys first (its undo is not the text field's), and these act
    // on what it leaves.
    menu("Edit") { m in
      add(m, "Undo", Selector(("undo:")), "z")
      add(m, "Redo", Selector(("redo:")), "z", [.command, .shift])
      m.addItem(.separator())
      add(m, "Cut", #selector(NSText.cut(_:)), "x")
      add(m, "Copy", #selector(NSText.copy(_:)), "c")
      add(m, "Paste", #selector(NSText.paste(_:)), "v")
      add(m, "Select All", #selector(NSText.selectAll(_:)), "a")
    }
    menu("View") { m in
      // The nav's screens, in its order: Command and a digit.
      for (i, mode) in modes.enumerated() { add(m, mode.title, #selector(showMode(_:)), String(i + 1), tag: i) }
      m.addItem(.separator())
      add(m, "Actual Size", #selector(zoom(_:)), "0", tag: 0)
      add(m, "Zoom In", #selector(zoom(_:)), "+", tag: 1)
      add(m, "Zoom Out", #selector(zoom(_:)), "-", tag: -1)
      m.addItem(.separator())
      add(m, "Reload", #selector(reload), "r")
      add(m, "Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])
    }
    // The other places, by the page's own addresses (its letters after G do the same).
    menu("Go") { m in
      for (i, place) in places.enumerated() { add(m, place.title, #selector(showPlace(_:)), tag: i) }
      m.addItem(.separator())
      add(m, "Find on This Screen", #selector(pageCommand(_:)), "f", tag: 2)
    }
    // What the toolbar does, for the line the keyboard is on or the selected lines. No keys
    // here: the page's own letters (D, H, M…) are typed with no modifier, and a menu's key
    // with none would take the letter from a line being typed in.
    menu("Line") { m in
      for (i, action) in lineActions.enumerated() {
        if action.id.isEmpty { m.addItem(.separator()) } else { add(m, action.title, #selector(lineCommand(_:)), tag: i) }
      }
    }
    menu("Window") { m in
      add(m, "Minimize", #selector(NSWindow.performMiniaturize(_:)), "m")
      add(m, "Zoom", #selector(NSWindow.performZoom(_:)))
      m.addItem(.separator())
      // The first window, which closing only hides; the others are listed under it by name.
      add(m, "Main Window", #selector(showWindow), "0", [.command, .option])
      NSApp.windowsMenu = m
    }
    menu("Help") { m in
      add(m, "Keyboard Shortcuts", #selector(pageCommand(_:)), "/", tag: 3)
    }
    return bar
  }

  private let modes: [(title: String, hash: String)] = [("Hours", "#hours"), ("Today", "#today"), ("Focus", "#focus"), ("Pads", "#pads")]
  private let places: [(title: String, hash: String)] = [("Future", "#future"), ("Remind", "#remind"), ("Inbox", "#pad/inbox"), ("Archive", "#archive"), ("Sort", "#sort")]
  // The page's line actions by their ids (packages/state/src/actions.ts), `move` and `type`
  // for its two lists; an empty id is a rule between groups.
  private let lineActions: [(title: String, id: String)] = [
    ("Done", "done"), ("Mark as Cancelled", "cancel"), ("", ""),
    ("Hour…", "slot"), ("Later…", "boomerang"), ("Move to…", "move"), ("Type…", "type"), ("", ""),
    ("New Line Below", "addBelow"), ("New Line Above", "addAbove"), ("New Sub Item", "addChild"), ("", ""),
    ("Focus", "focus"), ("Share as an Image", "shareImage"), ("Copy Link", "copyLink"), ("", ""),
    ("Archive", "delete"), ("Delete", "trash"),
  ]

  // The commands below are for the window in front (`page`), which they also bring up when
  // it is the first window and was closed.
  private func go(_ hash: String) {
    let to = page
    to.window.makeKeyAndOrderFront(nil)
    to.web.evaluateJavaScript("location.hash = \(json(hash))", completionHandler: nil)
  }

  private func tell(_ name: String) {
    let to = page
    to.window.makeKeyAndOrderFront(nil)
    to.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: \(json(name)) }))", completionHandler: nil)
  }

  @objc private func showMode(_ sender: NSMenuItem) {
    go(modes[sender.tag].hash)
  }

  @objc private func showPlace(_ sender: NSMenuItem) {
    go(places[sender.tag].hash)
  }

  @objc private func lineCommand(_ sender: NSMenuItem) {
    tell("line:" + lineActions[sender.tag].id)
  }

  @objc private func showSettings() {
    go("#settings")
  }

  // New Item, Search, Find and the shortcuts sheet are the page's own: it hears them as an
  // event (app/TopBar.tsx, pad/Pad.tsx).
  @objc private func pageCommand(_ sender: NSMenuItem) {
    tell(["new", "search", "find", "shortcuts"][sender.tag])
  }

  // Another window on the app, at the place the one in front is at.
  @objc private func newWindow() {
    openWindow(kind: .app, place: cleanPlace(page.web.url?.fragment))
  }

  @objc private func newCardWindow() {
    openWindow(kind: .card, place: "#pad/inbox")
  }

  @objc private func quickCapture() {
    quick.show()
  }

  // The zoom is one setting: every window takes it.
  @objc private func zoom(_ sender: NSMenuItem) {
    let next = sender.tag == 0 ? 1 : min(2, max(0.6, current.web.pageZoom + CGFloat(sender.tag) * 0.1))
    for pane in panes { pane.web.pageZoom = next }
    UserDefaults.standard.set(Double(next), forKey: "zoom")
  }

  @objc private func reload() {
    let web = current.web
    if showing == nil { checkForUpdate(force: true) } else if web.url?.scheme == scheme { web.reload() } else { web.load(URLRequest(url: home)) }
  }

  @objc private func checkNow() {
    checkForUpdate(force: true, said: true)
  }

  @objc private func showWindow() {
    window.makeKeyAndOrderFront(nil)
  }

  // ---- a check from the command line -------------------------------------------------------

  // HISSYPAD_PROBE=<folder> opens the app with no saved data, waits, runs HISSYPAD_PROBE_JS
  // (the body of an async function) in the page, writes what it returned to probe.json and
  // the window to shot.png, and quits. HISSYPAD_PROBE_QUICK=<words> first opens the quick
  // capture line, types the words, writes the line to quick.png and presses Return (or
  // Command-Return, which only adds the line, with HISSYPAD_PROBE_QUICK_ONLY set).
  // HISSYPAD_PROBE_WINDOW=<place> ("#focus", or "card" for the new item's card) opens a
  // second window once the first is up; see probeSecond.
  private func runProbe() {
    guard let folder = probe.map({ URL(fileURLWithPath: $0, isDirectory: true) }) else { return }
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    if let size = env["HISSYPAD_PROBE_SIZE"]?.split(separator: "x").compactMap({ Double($0) }), size.count == 2 {
      window.setContentSize(NSSize(width: size[0], height: size[1]))
    }
    let wait = Double(env["HISSYPAD_PROBE_WAIT"] ?? "") ?? 3
    let script = env["HISSYPAD_PROBE_JS"] ?? "return { secure: window.isSecureContext, uuid: typeof crypto.randomUUID, idb: typeof indexedDB, title: document.title, text: document.body.innerText.slice(0, 400) }"
    if let words = env["HISSYPAD_PROBE_QUICK"] {
      DispatchQueue.main.asyncAfter(deadline: .now() + wait * 0.6) {
        self.quick.show()
        self.quick.type(words)
        if let view = self.quick.view, let shot = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
          view.cacheDisplay(in: view.bounds, to: shot)
          try? shot.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent("quick.png"))
        }
        self.quick.submit(card: self.env["HISSYPAD_PROBE_QUICK_ONLY"] == nil)
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
      self.web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
        var out: Any = NSNull()
        switch result {
        case .success(let value): out = ["ok": value]
        case .failure(let error): out = ["error": "\(error)"]
        }
        let data = (try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .fragmentsAllowed])) ?? Data("{\"error\":\"not json\"}".utf8)
        try? data.write(to: folder.appendingPathComponent("probe.json"))
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
          self.web.takeSnapshot(with: nil) { image, _ in
            if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
              try? png.write(to: folder.appendingPathComponent("shot.png"))
            }
            self.probeSecond(folder)
          }
        }
      }
    }
  }

  // The second window, when HISSYPAD_PROBE_WINDOW opened one: HISSYPAD_PROBE_JS2 is run in
  // its page after the first window's script, so it can say what reached it from there.
  private func probeSecond(_ folder: URL) {
    guard let second = extras.first else { return NSApp.terminate(nil) }
    let script = env["HISSYPAD_PROBE_JS2"] ?? "return { shell: window.hissypadMac, text: document.body.innerText.slice(0, 400) }"
    second.web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
      var out: Any = NSNull()
      switch result {
      case .success(let value): out = ["ok": value]
      case .failure(let error): out = ["error": "\(error)"]
      }
      let data = (try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .fragmentsAllowed])) ?? Data("{\"error\":\"not json\"}".utf8)
      try? data.write(to: folder.appendingPathComponent("probe-2.json"))
      second.web.takeSnapshot(with: nil) { image, _ in
        if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
          try? png.write(to: folder.appendingPathComponent("shot-2.png"))
        }
        NSApp.terminate(nil)
      }
    }
  }
}

func json(_ value: Any) -> String {
  let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])
  return data.flatMap { String(data: $0, encoding: .utf8) } ?? "null"
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
