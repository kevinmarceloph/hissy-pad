import AppKit
import Carbon.HIToolbox
import HissyPadKit

// Quick capture (PLAN.md, "Capture", step 4): a key pressed in any app opens one line over
// whatever is in front, and Return puts it at the top of the Inbox and opens its card in
// the app's window (Kevin, 2026-12-11: straight to the editor, like the bookmarklet; that
// was Command-Return's before). The tool for a thought, though a pasted link works too.
// The page does the adding (window.hissypadCapture, apps/web/src/platform/mac.ts): the
// capture function when signed in and online, a line made here otherwise. Command-Return
// only adds it, and the app in front stays in front.

// A key that works while another app is in front. Carbon's hot keys need no permission
// (an event tap would want Accessibility).
final class HotKey {
  private var key: EventHotKeyRef?
  private var handler: EventHandlerRef?
  private let action: () -> Void

  init?(keyCode: Int, modifiers: Int, action: @escaping () -> Void) {
    self.action = action
    var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    let me = Unmanaged.passUnretained(self).toOpaque()
    let installed = InstallEventHandler(GetApplicationEventTarget(), { _, _, user in
      if let user { Unmanaged<HotKey>.fromOpaque(user).takeUnretainedValue().action() }
      return noErr
    }, 1, &spec, me, &handler)
    guard installed == noErr else { return nil }
    // 'HPQC'
    let id = EventHotKeyID(signature: OSType(0x4850_5143), id: 1)
    // Taken by another app: there is no key, and the menu item still opens the line.
    guard RegisterEventHotKey(UInt32(keyCode), UInt32(modifiers), id, GetApplicationEventTarget(), 0, &key) == noErr else {
      if let handler { RemoveEventHandler(handler) }
      return nil
    }
  }

  deinit {
    if let key { UnregisterEventHotKey(key) }
    if let handler { RemoveEventHandler(handler) }
  }
}

// A panel with no title bar does not take the keys unless it says it can.
private final class KeyPanel: NSPanel {
  var onCommandReturn: (() -> Void)?
  override var canBecomeKey: Bool { true }

  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    if event.keyCode == UInt16(kVK_Return), event.modifierFlags.contains(.command) {
      onCommandReturn?()
      return true
    }
    return super.performKeyEquivalent(with: event)
  }
}

final class QuickCapture: NSObject, NSTextFieldDelegate, NSWindowDelegate {
  // Adds the line; `card` asks for its card after. Answers how it went: QuickText.said.
  var send: ((_ text: String, _ card: Bool, _ done: @escaping (String?) -> Void) -> Void)?
  // The app's window, for the card.
  var showApp: (() -> Void)?

  private var panel: KeyPanel?
  private let field = NSTextField()
  private let hint = NSTextField(labelWithString: "")
  private var sending = false
  private static let rest = "Return adds it to the Inbox and opens it to edit.  ⌘Return only adds it.  Esc closes."

  var isShown: Bool { panel?.isVisible ?? false }
  var view: NSView? { panel?.contentView }

  func toggle() {
    if isShown { close() } else { show() }
  }

  func show() {
    let panel = self.panel ?? build()
    self.panel = panel
    hint.stringValue = Self.rest
    // Over the screen the pointer is on, a third of the way down, like Spotlight.
    let screen = NSScreen.screens.first { NSMouseInRect(NSEvent.mouseLocation, $0.frame, false) } ?? NSScreen.main
    if let frame = screen?.visibleFrame {
      let size = panel.frame.size
      panel.setFrameOrigin(NSPoint(x: frame.midX - size.width / 2, y: frame.minY + frame.height * 0.66 - size.height / 2))
    }
    panel.makeKeyAndOrderFront(nil)
    panel.makeFirstResponder(field)
    // What was left unsent is there again, selected: typing replaces it.
    field.currentEditor()?.selectAll(nil)
  }

  func close() {
    panel?.orderOut(nil)
  }

  // For the probe (main.swift): the words as if typed.
  func type(_ text: String) {
    field.stringValue = text
  }

  func submit(card: Bool) {
    let text = QuickText.clean(field.stringValue)
    guard !sending, !text.isEmpty else { return }
    guard let send else { return }
    sending = true
    field.isEnabled = false
    hint.stringValue = "Adding…"
    send(text, card) { [weak self] outcome in
      guard let self else { return }
      self.sending = false
      self.field.isEnabled = true
      guard let outcome, outcome != "nothing" else {
        // The words stay, to send again.
        self.hint.stringValue = "Not added: HissyPad is still opening. Return tries again."
        self.panel?.makeFirstResponder(self.field)
        return
      }
      self.field.stringValue = ""
      if card {
        self.close()
        self.showApp?()
        return
      }
      self.hint.stringValue = QuickText.said(outcome)
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in
        guard let self, !self.sending, self.field.stringValue.isEmpty else { return }
        self.close()
      }
    }
  }

  // Return and Escape in the field.
  func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
    if selector == #selector(NSResponder.insertNewline(_:)) {
      submit(card: !(NSApp.currentEvent?.modifierFlags.contains(.command) ?? false))
      return true
    }
    if selector == #selector(NSResponder.cancelOperation(_:)) {
      close()
      return true
    }
    return false
  }

  // A click anywhere else puts it away. The words are kept for the next time.
  func windowDidResignKey(_ notification: Notification) {
    if !sending { close() }
  }

  private func build() -> KeyPanel {
    let panel = KeyPanel(contentRect: NSRect(x: 0, y: 0, width: 620, height: 104), styleMask: [.nonactivatingPanel, .fullSizeContentView, .titled], backing: .buffered, defer: false)
    panel.titleVisibility = .hidden
    panel.titlebarAppearsTransparent = true
    panel.standardWindowButton(.closeButton)?.isHidden = true
    panel.standardWindowButton(.miniaturizeButton)?.isHidden = true
    panel.standardWindowButton(.zoomButton)?.isHidden = true
    panel.isFloatingPanel = true
    panel.level = .floating
    panel.hidesOnDeactivate = false
    panel.isMovableByWindowBackground = true
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    panel.isReleasedWhenClosed = false
    panel.delegate = self
    panel.onCommandReturn = { [weak self] in self?.submit(card: false) }
    // The app's paper and inks (packages/core/src/look.ts), light and dark.
    let paperColor = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? paperDark : paper }
    let ink = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 0xeb / 255, green: 0xe6 / 255, blue: 0xdb / 255, alpha: 1) : NSColor(srgbRed: 0x1f / 255, green: 0x1c / 255, blue: 0x17 / 255, alpha: 1) }
    panel.backgroundColor = paperColor

    let serif = { (size: CGFloat) -> NSFont in
      let base = NSFont.systemFont(ofSize: size)
      return base.fontDescriptor.withDesign(.serif).flatMap { NSFont(descriptor: $0, size: size) } ?? base
    }
    field.font = serif(22)
    field.textColor = ink
    field.isBordered = false
    field.drawsBackground = false
    field.focusRingType = .none
    field.placeholderString = "A thought for the Inbox"
    field.lineBreakMode = .byTruncatingHead
    field.usesSingleLineMode = true
    field.cell?.isScrollable = true
    field.delegate = self
    field.setAccessibilityLabel("A line for the Inbox")
    hint.font = serif(12)
    hint.textColor = ink.withAlphaComponent(0.62)
    hint.lineBreakMode = .byTruncatingTail

    let stack = NSStackView(views: [field, hint])
    stack.orientation = .vertical
    stack.alignment = .leading
    stack.spacing = 10
    stack.translatesAutoresizingMaskIntoConstraints = false
    let content = NSView()
    content.addSubview(stack)
    panel.contentView = content
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
      stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24),
      stack.centerYAnchor.constraint(equalTo: content.centerYAnchor),
      field.widthAnchor.constraint(equalTo: stack.widthAnchor),
    ])
    return panel
  }
}
