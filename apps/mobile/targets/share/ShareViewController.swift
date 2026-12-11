// HissyPad in the iPhone's share sheet: a link, or some text, from any app to the top of
// the Inbox, and then straight to that line's card in HissyPad (PLAN.md, "Capture").
//
// It sends to the capture function itself (supabase/functions/capture), which gives a bare
// link its title and keeps a link caught twice as one line. It signs in with a capture
// token, not a session: the app makes one for the signed-in account and leaves it in the
// shared storage (apps/mobile/src/capture.ts), and a token can add lines and nothing else.
//   capture.token   {url, token, user} as JSON; removed here when the server refuses it,
//                   so the app makes another
// With no token (signed out), no network or a refusal, the line is queued the way Siri's
// is (widget.actions, QueuedAction in targets/_shared/Models.swift) and the app adds it
// the next time it is in front.
//
// The line is saved first. Then, with no stop here (Kevin, 2026-12-11; an Edit button for
// three seconds before, and the sheet closed by itself), the app is opened at
// hissypad://card?id=<the line's id>, where the line's own card is (its words, its pad,
// its hour, the lines under it; apps/mobile/src/capture.ts). A queued line's id is the
// queued action's, which the app keeps as the row's. Only if the app cannot be opened does
// the sheet say how it went, with the Edit button to try again, and close after a moment.
import UIKit
import UniformTypeIdentifiers

private let appGroup = "group.ph.marcelo.hissypad"
private let tokenKey = "capture.token"
private let actionsKey = "widget.actions"

private struct Grant: Decodable {
  let url: String
  let token: String
}

private struct Answer: Decodable {
  let id: String?
  let duplicate: Bool?
}

// What was shared, as the capture function takes it.
struct Capture: Equatable {
  var text = ""  // words: a page's title, or what was typed or selected
  var url: String?
  var note = ""  // text that came along with a link: a line under it

  var isEmpty: Bool { text.isEmpty && url == nil }

  // title: what the sharing app called it. links: the web links among the attachments.
  // texts: the plain text ones.
  init(title: String?, links: [String], texts: [String]) {
    let clean = { (s: String) in s.trimmingCharacters(in: .whitespacesAndNewlines) }
    let title = clean(title ?? "")
    let plain = clean(texts.map(clean).filter { !$0.isEmpty }.joined(separator: "\n"))
    if let link = links.first(where: { $0.lowercased().hasPrefix("http://") || $0.lowercased().hasPrefix("https://") }) {
      url = link
      text = title == link ? "" : title
      if !plain.isEmpty && plain != title && plain != link {
        if text.isEmpty { text = plain } else { note = plain }
      }
    } else {
      text = plain.isEmpty ? title : plain
    }
  }

  var body: [String: String] {
    var out: [String: String] = [:]
    if !text.isEmpty { out["text"] = text }
    if let url { out["url"] = url }
    if !note.isEmpty { out["note"] = note }
    return out
  }

  // The line the app makes when this had to wait: the words, then the link.
  var line: String {
    var out = text
    if let url, !text.contains(url) { out = out.isEmpty ? url : "\(out) \(url)" }
    return note.isEmpty ? out : "\(out)\n\(note)"
  }
}

private enum Outcome {
  case added, duplicate, queued, nothing

  var title: String {
    switch self {
    case .added: return "Added to Inbox"
    case .duplicate: return "Already in your pad"
    case .queued: return "Saved for the Inbox"
    case .nothing: return "Nothing to add"
    }
  }

  var detail: String {
    switch self {
    case .queued: return "HissyPad adds it the next time you open it."
    case .nothing: return "HissyPad takes links and text."
    default: return ""
    }
  }
}

final class ShareViewController: UIViewController {
  private let card = UIView()
  private let titleLabel = UILabel()
  private let detailLabel = UILabel()
  private let editButton = UIButton(type: .system)
  private var lineId: String?
  private var finished = false

  override func viewDidLoad() {
    super.viewDidLoad()
    draw()
    Task { @MainActor in
      let capture = await gather()
      let (outcome, id) = capture.isEmpty ? (Outcome.nothing, nil) : await send(capture)
      lineId = id
      // Saved: on to its card in the app.
      if id != nil, openCard() { return finish() }
      show(outcome)
      // Long enough to reach Edit; a queued line's words take longer to read.
      try? await Task.sleep(nanoseconds: outcome == .added || outcome == .duplicate ? 3_000_000_000 : 3_500_000_000)
      finish()
    }
  }

  private func finish() {
    if finished { return }
    finished = true
    extensionContext?.completeRequest(returningItems: nil)
  }

  // The app, at the line's card. An extension is not handed a way to open its app, so the
  // application object is found up the responder chain and asked by name. False when
  // there was nobody to ask.
  private func openCard() -> Bool {
    guard let id = lineId, let url = URL(string: "hissypad://card?id=\(id)") else { return false }
    let selector = NSSelectorFromString("openURL:options:completionHandler:")
    var responder: UIResponder? = self
    while let here = responder {
      if let kind = NSClassFromString("UIApplication"), here.isKind(of: kind), here.responds(to: selector) {
        typealias Open = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
        let open = unsafeBitCast(here.method(for: selector), to: Open.self)
        open(here, selector, url as NSURL, NSDictionary(), nil)
        return true
      }
      responder = here.next
    }
    return false
  }

  // Edit, on the sheet that stayed because the app did not open: once more.
  @objc private func edit() {
    _ = openCard()
    finish()
  }

  // MARK: what was shared

  private func gather() async -> Capture {
    var title: String?
    var links: [String] = []
    var texts: [String] = []
    for item in (extensionContext?.inputItems as? [NSExtensionItem]) ?? [] {
      if title == nil, let said = item.attributedContentText?.string, !said.isEmpty { title = said }
      for provider in item.attachments ?? [] {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
          if let link = await string(from: provider, UTType.url) { links.append(link) }
        } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
          if let text = await string(from: provider, UTType.plainText) { texts.append(text) }
        }
      }
    }
    return Capture(title: title, links: links, texts: texts)
  }

  private func string(from provider: NSItemProvider, _ type: UTType) async -> String? {
    await withCheckedContinuation { (done: CheckedContinuation<String?, Never>) in
      provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { item, _ in
        if let url = item as? URL { done.resume(returning: url.absoluteString) }
        else if let text = item as? String { done.resume(returning: text) }
        else if let text = item as? NSAttributedString { done.resume(returning: text.string) }
        else { done.resume(returning: nil) }
      }
    }
  }

  // MARK: sending

  private func send(_ capture: Capture) async -> (Outcome, String?) {
    let defaults = UserDefaults(suiteName: appGroup)
    if let stored = defaults?.string(forKey: tokenKey), let data = stored.data(using: .utf8),
      let grant = try? JSONDecoder().decode(Grant.self, from: data), let target = URL(string: grant.url + "/functions/v1/capture") {
      var request = URLRequest(url: target, timeoutInterval: 8)
      request.httpMethod = "POST"
      request.setValue("Bearer \(grant.token)", forHTTPHeaderField: "Authorization")
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try? JSONSerialization.data(withJSONObject: capture.body)
      if let (data, response) = try? await URLSession.shared.data(for: request), let http = response as? HTTPURLResponse {
        if http.statusCode == 200 {
          let answer = try? JSONDecoder().decode(Answer.self, from: data)
          return (answer?.duplicate == true ? .duplicate : .added, answer?.id)
        }
        // The token was revoked: forget it, and the app makes another.
        if http.statusCode == 401, defaults?.string(forKey: tokenKey) == stored { defaults?.removeObject(forKey: tokenKey) }
      }
    }
    let id = UUID().uuidString.lowercased()
    queue(capture.line, id: id, in: defaults)
    return (.queued, id)
  }

  // For the app to add when it is next in front (Shared.enqueue in targets/widget/Shared.swift,
  // which this target does not have).
  private func queue(_ line: String, id: String, in defaults: UserDefaults?) {
    var waiting: [QueuedAction] = []
    if let text = defaults?.string(forKey: actionsKey), let data = text.data(using: .utf8) {
      waiting = (try? JSONDecoder().decode([QueuedAction].self, from: data)) ?? []
    }
    waiting.append(QueuedAction(id: id, dir: "add", pad: inboxKey, text: line))
    guard let data = try? JSONEncoder().encode(waiting), let text = String(data: data, encoding: .utf8) else { return }
    defaults?.set(text, forKey: actionsKey)
  }

  // MARK: the card

  // The app's paper and inks (packages/core/src/look.ts), light and dark.
  private static func color(_ light: UInt32, _ dark: UInt32) -> UIColor {
    UIColor { traits in
      let hex = traits.userInterfaceStyle == .dark ? dark : light
      return UIColor(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
    }
  }

  private static func serif(_ size: CGFloat) -> UIFont {
    let base = UIFont.systemFont(ofSize: size)
    return UIFont(descriptor: base.fontDescriptor.withDesign(.serif) ?? base.fontDescriptor, size: size)
  }

  private func draw() {
    view.backgroundColor = UIColor.black.withAlphaComponent(0.25)
    card.backgroundColor = Self.color(0xf7f4ec, 0x24221e)
    card.layer.cornerRadius = 14
    card.translatesAutoresizingMaskIntoConstraints = false
    titleLabel.font = Self.serif(19)
    titleLabel.textColor = Self.color(0x1f1c17, 0xebe6db)
    titleLabel.textAlignment = .center
    titleLabel.text = "Adding to Inbox…"
    detailLabel.font = Self.serif(15)
    detailLabel.textColor = Self.color(0x4d4842, 0xc9c3b6)
    detailLabel.textAlignment = .center
    detailLabel.numberOfLines = 0
    detailLabel.isHidden = true
    editButton.setTitle("Edit", for: .normal)
    editButton.titleLabel?.font = Self.serif(17)
    editButton.setTitleColor(Self.color(0x1f1c17, 0xebe6db), for: .normal)
    editButton.layer.borderWidth = 1
    editButton.layer.borderColor = Self.color(0xcfc8b8, 0x4a463f).cgColor
    editButton.layer.cornerRadius = 8
    editButton.heightAnchor.constraint(equalToConstant: 44).isActive = true
    editButton.accessibilityHint = "Opens HissyPad at this line's card"
    editButton.addTarget(self, action: #selector(edit), for: .touchUpInside)
    editButton.isHidden = true
    let stack = UIStackView(arrangedSubviews: [titleLabel, detailLabel, editButton])
    stack.axis = .vertical
    stack.spacing = 6
    stack.setCustomSpacing(14, after: titleLabel)
    stack.setCustomSpacing(14, after: detailLabel)
    stack.translatesAutoresizingMaskIntoConstraints = false
    card.addSubview(stack)
    view.addSubview(card)
    NSLayoutConstraint.activate([
      card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      card.widthAnchor.constraint(equalToConstant: 280),
      stack.topAnchor.constraint(equalTo: card.topAnchor, constant: 22),
      stack.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -22),
      stack.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 18),
      stack.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -18),
    ])
  }

  private func show(_ outcome: Outcome) {
    titleLabel.text = outcome.title
    detailLabel.text = outcome.detail
    detailLabel.isHidden = outcome.detail.isEmpty
    editButton.isHidden = lineId == nil
    UIAccessibility.post(notification: .announcement, argument: outcome.title)
  }
}
