# HissyPad for the Mac

The web app in windows of its own. A small Swift shell (AppKit + WKWebView, no dependencies) serves a build of `apps/web` from a folder on the Mac under its own scheme, `app://hissypad/`, so it opens offline. Inside it the page draws a sidebar in place of the top bar (see "The Mac app" in `PLAN.md`).

## Build and install

```bash
apps/mac/build.sh --install
```

That fetches the live site's web build (so the app has the hosted Supabase keys, whatever `apps/web/.env.local` points at; `--local-web` builds the web app from the checkout instead, to try a change), builds the shell (`swift build -c release`), puts both in `apps/mac/build/HissyPad.app`, signs it and copies it to `/Applications`. It signs with the Developer ID Application certificate in this Mac's keychain (hardened runtime, timestamped; since 2026-12-03), or ad hoc on a Mac without one, where the app then runs only on that Mac. A `--local-web` build made with `.env.local` on the local Supabase stack talks to that stack: the script warns, and refuses to notarize it.

For another Mac the app also has to be notarized, or Gatekeeper turns it away ("Unnotarized Developer ID"):

```bash
xcrun notarytool store-credentials hissypad-notary --apple-id <Apple ID> --team-id 22M56484D3   # once; asks for an app-specific password
apps/mac/build.sh --notarize   # signs, has Apple check it, staples the ticket, leaves build/HissyPad.zip
```

The certificate was made in the developer portal from a request made in Keychain Access, and needed Apple's "Developer ID Certification Authority" (G2) certificate imported into the login keychain before it counted as valid.

```bash
cd apps/mac && swift test    # the shell's logic (paths, the build list, links)
```

## What the shell does

| | |
|---|---|
| Serves the page | `Files` in `main.swift` answers `app://hissypad/…` from a build's folder. Paths never leave it (`safePath`). |
| Windows | The first window is the app as it always was: closing it hides it (Window > Main Window, ⌥⌘0, or the Dock brings it back), and its page is the one that syncs and rings. File > New Window (⇧⌘N) opens the whole app again where the window in front is; File > New Item Window (⌥⌘N) opens the new item's card alone, which opens the next card when one is added. Each is a page of its own (`Pane` in `main.swift`) on the same stored data, told which it is by `window.hissypadMac` (`window: 'main'` or `'extra'`, `card`). What one page writes it says to the others through the shell (`peers`, `window.hissypadPeer`; `apps/web/src/platform/peers.ts`). The windows open at a quit are opened again at the next start, where they were (`Windows.swift`), once the first page says `ready`. |
| Keeps it current | `Updater` asks the live site for `files.json` (written by the web build) on launch and when the app comes to the front, at most every 10 minutes. A newer build is fetched whole into `~/Library/Application Support/HissyPad/web/<version>` and swapped in when the app is not in front. So a push to `main` reaches the Mac app with no rebuild. HissyPad > Check for Updates… does it now. |
| Signs in | The page sends the email link and Google's page to `hissypad://auth`. The system hands that link to the app, the app hands its tokens to the page (`window.hissypadOpen`, `apps/web/src/platform/mac.ts`). Anything that is not the app's own page opens in the browser. |
| Chimes | The page asks the app to show a notification (`macAsk` in `apps/web/src/platform/os.ts`). The sound is still the page's. Closing the window hides it, so chimes keep ringing; the Dock icon brings it back. |
| Menus | HissyPad: Settings… (⌘,). File: New Item (⌘N), New Window (⇧⌘N), New Item Window (⌥⌘N), Search (⌘K), Quick Capture (⌃⌥Space). The commands are for the window in front. View: the nav's screens, Hours, Today, Focus and Pads (⌘1-4), zoom, Reload. Go: Future, Remind, Inbox, Archive, Sort, and Find on This Screen (⌘F). Line: what the toolbar does for the line the keyboard is on or the selected lines (Done, Hour…, Move to…, and the rest), with no keys of its own, since the page's letters are typed with no modifier. Help: Keyboard Shortcuts (⌘/). The page gets its keys first, so ⌘Z is still its own undo. Places are set as `location.hash`; the rest is the page's `hissypad:menu` event (`new`, `search`, `find`, `shortcuts`, `line:<action id>`). Tab goes to every control (`tabFocusesLinks`). |
| Quick capture | ⌃⌥Space in any app (while HissyPad is running) opens one line over whatever is in front (`QuickCapture.swift`). Return puts it at the top of the Inbox and opens the line's card in the app's window (since 2026-12-11); ⌘Return only adds it and leaves the app in front where it is; Esc, or a click elsewhere, puts the line away with its words kept. The page does the adding (`window.hissypadCapture`, `apps/web/src/platform/mac.ts`): the capture function when signed in and online, a line made on this Mac otherwise. If another app has the key, only the menu item opens it. |
| File inputs | A file picked on the page (More > Import…) opens the system's panel. |
| Double click | The window has no title bar of its own, so a double click on the top of the sidebar or on the column's title asks the app (`titleDoubleClick`) to do what System Settings says a title bar does: fill and restore, minimize, or nothing. |
| Theme | The page tells the app Light, Dark or System, and the window follows. |

The page knows it is in the app by `window.hissypadMac`, set before it runs.

A shell change (anything under `apps/mac`) needs `build.sh --install` again. A web change does not.

## Checking it without a screen

```bash
HISSYPAD_PROBE=/tmp/probe apps/mac/build/HissyPad.app/Contents/MacOS/HissyPad
```

Opens the app with no saved data and no update check, waits `HISSYPAD_PROBE_WAIT` seconds (3), runs `HISSYPAD_PROBE_JS` (the body of an async function) in the page, writes what it returned to `probe.json` and the window to `shot.png`, and quits. `HISSYPAD_PROBE_SIZE=1180x780` sizes the window. `HISSYPAD_WEB=<folder>` serves another build, with updates off. `HISSYPAD_PROBE_QUICK="some words"` opens the quick capture line first, types the words, writes the line to `quick.png` and presses Return (⌘Return with `HISSYPAD_PROBE_QUICK_ONLY=1`). `HISSYPAD_PROBE_WINDOW=#focus` (or `card`) opens a second window once the first is up; `HISSYPAD_PROBE_JS2` is then run in its page after the first window's script, and what it returned and the window are written to `probe-2.json` and `shot-2.png`: a line added by the first script (`await window.hissypadCapture('words', false)`) should be in the second window's text.
