import AppKit
import Carbon.HIToolbox
import HissyPadKit
import UserNotifications
import WebKit

// HissyPad for the Mac. One window around the web app, served from a folder on this Mac
// under the app's own scheme (app://hissypad/), so it opens with no network. What the shell
// adds: the menu bar, a link scheme for sign-in (hissypad://), notifications for chimes, a
// copy of the live site's build fetched in the background (HissyPadKit's Updater), and
// quick capture: a line for the Inbox from any app (QuickCapture.swift).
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

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
  private var window: NSWindow!
  private var web: PageView!
  private let files = Files()
  private var showing: WebBundle?
  private var waiting: WebBundle?
  private var updater: Updater?
  private var checkedAt = Date.distantPast
  private var loaded = false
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
    buildWindow()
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

  private func buildWindow() {
    let config = WKWebViewConfiguration()
    // Tab goes to every control of the page, links too, as in a browser with full keyboard access.
    config.preferences.tabFocusesLinks = true
    config.setURLSchemeHandler(files, forURLScheme: scheme)
    if probe != nil { config.websiteDataStore = .nonPersistent() }
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev"
    let hello = "window.hissypadMac = { version: \(json(version)), notifications: \(canNotify) }; document.documentElement.classList.add('is-mac');"
    config.userContentController.addUserScript(WKUserScript(source: hello, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "hissypad")

    web = PageView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = false
    web.setValue(false, forKey: "drawsBackground")
    if #available(macOS 13.3, *) { web.isInspectable = true }
    let zoom = UserDefaults.standard.double(forKey: "zoom")
    if zoom > 0 { web.pageZoom = zoom }

    // The page draws under the title bar and says where its empty title places are, which
    // move the window (PageView); it keeps its top 28pt free of anything to press.
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1180, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    window.title = "HissyPad"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.backgroundColor = paper
    window.minSize = NSSize(width: 760, height: 480)
    window.isReleasedWhenClosed = false
    window.delegate = self
    window.contentView = web
    window.center()
    window.setFrameAutosaveName("HissyPad")
  }

  // ---- the window stays the app --------------------------------------------------------------

  // Closing the window hides it: the page keeps ringing its chimes, and the Dock brings it back.
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    if probe != nil { return true }
    sender.orderOut(nil)
    return false
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    window.makeKeyAndOrderFront(nil)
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
    window?.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    for url in urls where url.scheme == "hissypad" {
      if loaded { hand(url) } else { links.append(url) }
    }
  }

  private func hand(_ url: URL) {
    web.evaluateJavaScript("window.hissypadOpen && window.hissypadOpen(\(json(linkParams(url))))", completionHandler: nil)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    loaded = true
    links.forEach(hand)
    links = []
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
    panel.beginSheetModal(for: window) { answer in completionHandler(answer == .OK ? panel.urls : nil) }
  }

  // The web process can be put down under memory pressure: bring the page back.
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.reload()
  }

  // ---- the page talks back -------------------------------------------------------------------

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == scheme,
          let body = message.body as? [String: Any], let type = body["type"] as? String else { return replyHandler(nil, "not understood") }
    switch type {
    case "theme":
      // "light", "dark", or anything else for the system's.
      let theme = body["theme"] as? String
      window.appearance = theme == "dark" ? NSAppearance(named: .darkAqua) : theme == "light" ? NSAppearance(named: .aqua) : nil
      let dark = window.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
      window.backgroundColor = dark ? paperDark : paper
      replyHandler(nil, nil)
    case "titleDoubleClick":
      // A double click where a title bar would be, from a page that says no drag regions.
      titleDoubleClick(window)
      replyHandler(nil, nil)
    case "dragRegions":
      web.regions = DragRegions(message: body)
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
    if web.url?.scheme == scheme { web.reload() } else { web.load(URLRequest(url: home)) }
  }

  private func say(_ title: String, _ text: String) {
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    alert.beginSheetModal(for: window)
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
      add(m, "HissyPad", #selector(showWindow))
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

  @objc private func showMode(_ sender: NSMenuItem) {
    window.makeKeyAndOrderFront(nil)
    web.evaluateJavaScript("location.hash = \(json(modes[sender.tag].hash))", completionHandler: nil)
  }

  @objc private func showPlace(_ sender: NSMenuItem) {
    window.makeKeyAndOrderFront(nil)
    web.evaluateJavaScript("location.hash = \(json(places[sender.tag].hash))", completionHandler: nil)
  }

  @objc private func lineCommand(_ sender: NSMenuItem) {
    window.makeKeyAndOrderFront(nil)
    let name = "line:" + lineActions[sender.tag].id
    web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: \(json(name)) }))", completionHandler: nil)
  }

  @objc private func showSettings() {
    window.makeKeyAndOrderFront(nil)
    web.evaluateJavaScript("location.hash = '#settings'", completionHandler: nil)
  }

  // New Item, Search, Find and the shortcuts sheet are the page's own: it hears them as an
  // event (app/TopBar.tsx, pad/Pad.tsx).
  @objc private func pageCommand(_ sender: NSMenuItem) {
    window.makeKeyAndOrderFront(nil)
    let name = ["new", "search", "find", "shortcuts"][sender.tag]
    web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: \(json(name)) }))", completionHandler: nil)
  }

  @objc private func quickCapture() {
    quick.show()
  }

  @objc private func zoom(_ sender: NSMenuItem) {
    let next = sender.tag == 0 ? 1 : min(2, max(0.6, web.pageZoom + CGFloat(sender.tag) * 0.1))
    web.pageZoom = next
    UserDefaults.standard.set(Double(next), forKey: "zoom")
  }

  @objc private func reload() {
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
            NSApp.terminate(nil)
          }
        }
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
