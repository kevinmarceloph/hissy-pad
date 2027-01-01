# HissyPad

HissyPad is an outline that stays open: one page for what is on your mind, with Sort to decide what is today and Hours to give lines an hour. It works offline on the web, iPhone, Android and the Mac. Sign in and it syncs, with every device keeping a full copy. Live at https://hissypad.com. Your data: [privacy](apps/web/public/privacy.html), and Settings > Export… or Delete account… in the app.

Licensed under the [GNU AGPL v3](LICENSE): you can use, change and host it, and a hosted copy has to share its code too.

One freeform outline, always open. The top of the page is what needs attention next. Drag things around in a hierarchy, multi-select, cross things out. Nothing else. Design and roadmap in [PLAN.md](PLAN.md); a map of the code in [docs/MAP.md](docs/MAP.md).

```
packages/core   pure TS: node rows, tree, ops, ranks, pads, drop resolver, outline paste/copy, LocalStore, sync engine
packages/state  the app without a screen: Zustand store, undo, selection, commands, the toolbar registry, pads, sort, lists, sync binding
apps/web        Vite + React 19, IndexedDB, PWA, drag, Playwright
apps/mobile     Expo (SDK 58), expo-sqlite, same state package, EAS profiles
supabase/       migrations (nodes table, RLS, last-write-wins trigger), pgTAP tests
docs/MAP.md     where everything is, file by file, and where each kind of change goes
```

## Run

```bash
corepack enable          # pnpm ships with Node's corepack
pnpm install
pnpm --filter @hissypad/web dev     # http://localhost:5180
pnpm test                # every package
pnpm coverage            # the same, with a coverage table per file
pnpm typecheck
pnpm --filter @hissypad/web build   # apps/web/dist
pnpm --filter @hissypad/web e2e     # Playwright drag and swipe tests (desktop + phone profiles)
```

### Mobile

```bash
cp apps/mobile/.env.example apps/mobile/.env.local    # EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY
cd apps/mobile && npx expo start                       # Expo Go, or a dev client
npx expo run:ios                                       # native build into the simulator
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
npx expo run:android                                   # debug build into the emulator or a plugged-in phone (needs Metro)
npx expo run:android --variant release --device <name> # standalone app on a plugged-in phone (USB debugging on)
npx eas-cli build --profile development --platform ios # dev client for a registered iPhone (needs Metro or an update)
npx eas-cli build --profile preview --platform ios     # standalone app for the same phone, runs on its own
npx expo start --dev-client                            # then the phone loads code from this Mac
npx eas-cli update --channel development --environment development --message "..."   # JS-only OTA update
```

`npx eas-cli env:pull --environment development` writes the hosted Supabase values into `apps/mobile/.env.local` for Metro (the phone cannot reach a local stack); `.env.local.localstack` keeps the local-stack copy. EAS project `@kevinmarceloph/hissy-pad`. The Supabase URL and publishable key live as EAS environment variables (development, preview, production), not in the repo. Profiles: `development` (phone), `development-simulator`, `preview`, `production`, each on its own EAS Update channel.

The iPhone app has a home-screen widget ("Inbox", medium and large, iOS 17+): one pad's top line with Later, Done and Today buttons, and a + that opens the app on a new item's card, set to that pad. Long-press the widget and choose Edit Widget to pick the pad. A second widget, "Any pad" (small, medium and large), lists the lines of a pad you pick (Today until you do); a tap on a line's bullet moves it on through open, doing and done, and a line marked done stays, crossed out. A third, "Current hour" (the same sizes), shows the hour the clock is in and its first item as a card with its state to tap, what is under that item below it where there is room, and a + that opens the app on a new item for the hour. "Add to Inbox" is a Control (iOS 18+) for the Lock Screen, Control Center or the Action button: it opens the app on a new item's card, set to the Inbox. Siri takes "HissyPad inbox" (also "Jot in HissyPad", "Capture in HissyPad", "Write in HissyPad", "New HissyPad line"), on the phone and on the watch, and asks what to add; the same command is in the Shortcuts app as "Add to Inbox". On the phone Siri also takes a time ("HissyPad today", "HissyPad tonight", "HissyPad tomorrow", "HissyPad this hour", "HissyPad 3 PM") or a pad by its name ("HissyPad Work"), which are "Add for a Time" and "Add to a Pad" in the Shortcuts app, where one shortcut can set both. On the phone it sends the line to the server itself, without opening the app (with no network, or signed out, the line waits for the app to be opened). Both add to the pad named Inbox, made the first time. There is also an Apple Watch app: your pads and their open lines, with a circle to cross one out. It syncs by itself, on the watch's own Wi-Fi or cellular, with the phone left behind: open the iPhone app once while signed in and it signs the watch in. With no network at all it shows what it last had and sends what was crossed out when it is back. (It needs the `watch-token` Edge Function on the Supabase project: `supabase functions deploy watch-token`.) The Swift is in `apps/mobile/targets` (`widget`, `watch`, `_shared`) and `apps/mobile/native`, and it all needs a build, not an update.

Sign-in on the phone returns through the `hissypad://auth` deep link, which must be in Supabase's redirect URL list. Press and hold a bullet to drag; Return splits the line; the toolbar sits above the keyboard in two rows. Round buttons float at the top right: + for a new line at the top, and while editing a check (cross out) and a chevron (done editing).

### Mac

```bash
apps/mac/build.sh --install   # builds HissyPad.app (the web app in a Swift shell) and copies it to /Applications
```

It needs Xcode's command line tools. The app opens offline, keeps itself current from the live site, and has a sidebar in place of the top bar. More in [apps/mac/README.md](apps/mac/README.md).

### Sync (optional)

Without `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` the app is local-only. For local sync:

```bash
supabase start                      # local stack on ports 54421-54429 (beside Doorstep's 543xx)
supabase test db                    # pgTAP: RLS + last-write-wins
cp apps/web/.env.example apps/web/.env.local   # paste the anon key `supabase status` prints
```

Sign in from the footer (magic link lands in Mailpit at http://127.0.0.1:54424, or Google once the provider is configured). Every device keeps a full copy; rows sync one by one, newest `updated_at` wins, deletes are tombstones. See PLAN.md, "Sync".

## Keys

| in a line | |
|---|---|
| Enter / Shift+Enter | new line / newline inside the line |
| Alt+Enter (Option on a Mac) | new sub item under the line, after its last one; with the caret in the middle of the words, the ones after it go to the sub item |
| Alt+Shift+Enter | new line one level out, after the line this one is under |
| Tab / Shift+Tab | nest / unnest |
| Alt+Up / Alt+Down, Cmd+Shift+Up / Cmd+Shift+Down | move among siblings |
| Cmd+Enter (or Ctrl) | cross out |
| Cmd+. | fold / unfold |
| Cmd+Shift+7 | numbered list on / off (a run of numbered siblings counts 1, 2, 3) |
| `**bold**`, `*italic*` or `_italic_`, `__underline__`, `~~strike~~` | typed as text and drawn as such once the caret leaves the line, symbols left in. Marks must hug their words, so `2 * 3 * 4` and `snake_case` stay plain |
| `==highlight==`, `` `code` `` | the same way. Nothing inside backticks is a mark or a link; `` `` a ` b `` `` holds a backtick |
| `\*` | a backslash before a symbol keeps it plain: `\*not italic\*`. The backslash stays visible |
| toolbar · / # / 1. | line type: bullet, header (bold, # bullet) or numbered |
| Backspace at the start | join with the line above |
| Cmd+Shift+Backspace | delete the line (children too) |
| Esc | stop typing: Normal mode, the cursor on the line (not selected) |
| paste multi-line text | becomes nested lines (indentation kept) |

| not typing: the cursor on a line (Normal mode), or lines selected (Select mode) | |
|---|---|
| Up / Down, Home / End | move the cursor; the selection stays |
| Space | select the line under the cursor, or let go of it |
| D, C, H, L, M, T, F, S | with no caret in a line: done, cancelled, Hour…, Later…, Move to…, type, focus, share, for the line under the cursor or the selected lines |
| O / Shift+O | a new line below, or above |
| Arrows in a dialog | the nearest button that way: the hour picker's hours, a calendar's days; Cmd+Enter in a picker says yes |
| N | a new item, on its card |
| G then H, T, U, R, F, P, I, A or , | go to Hours, Today, Future, Later, Focus, Pads, the Inbox, the Archive or Settings |
| Shift+S | Sort what is on screen |
| [ ] and { } | in Hours: an hour back or on, a day back or on |
| Shift+Backspace | delete (Backspace alone archives) |
| F6 / Shift+F6 | the next area of the window, or the one before (lines, toolbar, sidebar, the screen's buttons); there the arrows go through the buttons and Esc goes back to the lines |
| Left / Right | fold what is under the line or go to the line it is under; open it or go to its first sub item (on a section's heading: fold it, open it) |
| / | find a line on this screen (Enter stays on it, Esc goes back) |
| Cmd+G / Cmd+Shift+G | the next or the last line found |
| Shift+Up / Shift+Down | select lines as the cursor moves |
| Enter | type in the line under the cursor |
| Tab, Alt+Enter, Alt+Shift+Enter, Alt+arrows, Cmd+Enter, Cmd+., Cmd+Shift+7 | as above, on the selection, or on the line under the cursor with none |
| Backspace / Delete | archive (to the Archive panel) |
| Cmd+C / Cmd+X / Cmd+V | copy as outline / cut / paste after |
| Cmd+A | select all |
| Esc | let go of the selection; the cursor stays |

| top bar | |
|---|---|
| Hours, Pad, Categories (three icons in one box) | the mode switcher. The open mode is the raised cell with the accent line under it. On the phone the same three are a bottom nav, with the menu (a screen: New item, Search, the lists and the settings) as its fourth cell, and every screen starts with the app's name at the left and the mode's control at the right |
| Pad | the outline |
| Hours | the day, one row per hour: what the hour was for and what happened (words and a category each), your own flags, a day that can start at any hour, chimes. It is Oras-oras rebuilt inside HissyPad. Its top line is the day: earlier, the date, a calendar to jump to any day, later, and a menu (Settings); under it the 24-cell strip of the day stays in view, and today opens with the current hour at the top. Lines of the pad can be put in an hour (select them, then Hour… in the toolbar, or type a line into an open hour); each hour shows how many lines were crossed out while it ran (`✕3`) and lists them when opened, and a line shows its hour as a small chip |
| Sort (the button at the right of the pad tabs, before the Archive's; on the phone at the pad's top right, between Search and the Archive; in the Mac app beside the pad's name) | the open pad's top-level lines one card at a time: left for Later, right for Today, up for Today and crossed out, down to cycle it (to the bottom of the pad, dealt again at the end). Swipe, arrow keys or buttons; Skip (S) leaves a line where it is, Archive (A) sends it to the Archive. The card's text and sub items can be edited first. Each side can point at any pad or a new one, from the cog beside its button, and picking one sends the card on screen there too; up follows the right side. It deals the pad it was opened from, named in its title; Close, Escape or the Pad mode goes back to that pad |
| the + | A new item, on a card: type the line, pick the pad or sub-pad it goes to (the open pad to start), put it in an hour with the clock, and add sub items with the pad's own keys and toolbar. Return or Add keeps it, the pad icon keeps it and goes to it, Cancel takes it all back |
| the magnifier (Cmd+K) | Search: find a line in any pad: every word of what you type, in any order, case and accents ignored. Results are grouped by pad, the open pad first; Up / Down pick one, Enter or a click goes to it (the app comes back to the pad, its pad opens, folds over it open, the line is selected). Pad names are found too |
| the three lines | a menu: Done ("Recently done": crossed-out lines, newest first, with an Undone button each), Archive (a screen of its own: every archived line drawn like a pad's, the newest first, each with the pad it was in; select lines and Unarchive), Log (with `?debug=1`), and on the web Fresh start… (two panes: send across what stays, and everything left behind moves to a new pad) and the theme |
| Archive 3 completed | under the pad tabs, only while the open pad has crossed-out lines: moves them all to the Archive (undo brings them back) |

| toolbar (a line being edited, or lines selected) | |
|---|---|
| Done, · / # / 1. | cross out, line type |
| + above / + below | a new line beside the selection |
| ← → ↑ ↓ | outdent, indent, move among siblings |
| Fold / Ungroup | fold the line, or bring its sub items out to its own level |
| Copy / Move to… | copy as an outline, send to another pad |
| Make pad | the line is listed with the pads, where it is: a sub-pad of its pad, which lines can be moved to. Not a pad takes it off |
| Archive | archive, children too (the Archive panel brings it back) |

| pads (the tabs under the title) | |
|---|---|
| the small number on a tab | the pad's open top-level lines; nothing at zero. Blank lines are never counted, here or in any other count |
| the chevron beside a tab | the pad's sub-pads: its lines made a pad (and its top-level header lines from before 2026-12-31). Pick one to open it as a screen of its own, with the way up before its name. Sub-pads also show as "Pad → Sub-pad" wherever pads are listed (Move to…, Sort…, Fold into). A header with an em dash in it is listed by the text before the dash, so the rest can be a description |
| + (after the last pad) | a new pad; also the last choice of the list of every pad |
| click the open tab | rename it, move it left or right, fold it into another pad (it becomes a line there, its lines under it), or archive it with its lines (Restore in the Archive panel brings the pad back and opens it). Today, Inbox and Later stay first and have no sheet |

Cmd+S syncs right now (and never opens the browser's save dialog); on a phone, pull down at the top of the page to do the same, in the web app and the Expo app alike. Drag a bullet to move a line (press and hold on a phone); move right to nest under the line above, left to climb out. If the dragged line is part of a selection, the whole selection moves. Cmd+Z / Shift+Cmd+Z undo and redo anywhere; on the phone, shake to undo. Tap a bullet to select it; once something is selected, tapping other bullets toggles them (no modifier, so it works on a phone). Shift+click selects a range. Blank lines show no bullet, done lines show a × like a bullet journal, and "Archive 3 completed" under the pad tabs moves every crossed-out line to the Archive (undo brings them back).

Archiving is soft everywhere (the code still calls it delete): an archived line is a tombstone (`deleted_at`) that keeps syncing, so the Archive screen can list it and put it back on any device: at the top of the pad it was in, with what was archived under it, whatever it sat under before. The screen opens on the last 30 days, with the older lines behind a link. Crossing a line out stamps `done_at`, which is what the Done panel sorts by (lines crossed out before that column existed sort by their last edit). Nothing is purged from the server yet.

## Capture

One endpoint puts a line at the top of the Inbox from anything that can send a POST (the `capture` Edge Function, `supabase/functions/capture`; the design is in PLAN.md under "Capture"):

```bash
curl https://<project>.supabase.co/functions/v1/capture \
  -H "Authorization: Bearer $HISSYPAD_TOKEN" -H "Content-Type: application/json" \
  -d '{"title": "A page", "url": "https://example.com/a", "note": "what was selected"}'
```

`text` (or `title`) or `url`, or both; `note` becomes a line under it. A link with no words gets its page's title. The same link caught twice is one line. The token is a session's access token or a capture token: `select create_capture_token('my script')` as a signed-in user gives one, shown once (`hp_...`), and `revoke_capture_token(id)` ends it. It needs the function on the Supabase project: `supabase functions deploy capture`.

On the web, Settings (the gear) > Capture… has a bookmarklet to drag to the bookmarks bar: pressed on a page, it sends the page's title, its link and what is selected. On Android, the app installed from the browser is in the share sheet. In Chrome there is an extension too (`apps/chrome`; its README says how to load it): a toolbar button, Alt+Shift+H and a right click's "Add to HissyPad". All three open `capture.html`, which sends as the account signed in to that browser.

Every one of these saves the line first, then offers its card (the new item's card, on the line that was caught) to change its words, its pad, its hour or the lines under it (a link's name and its link are two fields there, with a box to leave the link out; the line is still the two together): the bookmarklet's and the extension's window go straight to it and stay until it is closed, the iPhone's share sheet opens the app on it, and straight away after a share on Android, where the app is in front anyway.

On the Mac, Control-Option-Space in any app opens one line for the Inbox (the Mac app has to be running): Return adds it and opens the line's card in the app, Command-Return only adds it.

Settings > Import… on the web and the Mac takes a browser's exported bookmarks (the HTML file Chrome, Firefox, Safari and Edge write) and makes a pad of its own from them: a folder is a line, its bookmarks under it.

The phone apps are in the share sheet too: share a link or text from any app and pick HissyPad. On an iPhone a share extension sends it (`apps/mobile/targets/share`) and then opens HissyPad on the line's card; on Android the share opens HissyPad, which does the same. Signed out or offline, the line is added on the phone and syncs like any other. Both need a build, not an update.

## Telegram bot

A bot that answers questions about a pad's lines ("what is on today?", "find the line about the dentist") with Claude (`supabase/functions/telegram`; the design is in PLAN.md under "The Telegram bot"). It only reads. A chat that is linked to no account asks about a made-up demo pad.

Setting it up, once (each script step prints the `supabase secrets set` line for what it made):

```bash
supabase db push
supabase functions deploy telegram
supabase functions deploy suggest   # Suggestions: uses the same ANTHROPIC_API_KEY
supabase functions deploy chat      # The chat: the same key; CHAT_MODEL, CHAT_DAILY_CAP are optional
supabase secrets set TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... ANTHROPIC_API_KEY=...
ANTHROPIC_API_KEY=... node scripts/telegram.mjs agent
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/telegram.mjs demo
TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... SUPABASE_URL=... node scripts/telegram.mjs webhook
```

The bot token is BotFather's; the webhook secret is any long random string of letters and digits. After a change to `agent.ts` (the model, the prompt, a tool), run `agent` again with `TELEGRAM_AGENT_ID` and `TELEGRAM_ENVIRONMENT_ID` set, so it updates the agent it made. `node scripts/telegram.mjs eval` (same three variables) asks the agent the eval's questions about the demo pad, held in memory, and grades the answers. Once the bot has a name, put it in `TELEGRAM_BOT` (`packages/state/src/telegram.ts`): that shows Settings > Telegram in both apps.

## Connect an AI (MCP)

An AI app that takes an MCP connector (Claude, Cursor and others) can read your pads as context, add a line to the Inbox or a pad (with a day, an hour or a reminder), and cross out, cancel, mark as doing, archive, move or reword lines when asked (`supabase/functions/mcp`; the design is in PLAN.md under "The MCP connector"). On the web, Settings > Connect an AI… makes a connection for every pad or the ones you pick and shows its address once. Paste the address where the app asks for a connector, or for Claude Code:

```sh
claude mcp add --transport http hissypad https://<project>.supabase.co/functions/v1/mcp --header "Authorization: Bearer hp_..."
```

The tools: `list_pads`, `read_pad`, `search_lines`, `get_line`, `list_lines`, `lines_on_day`, `add_line`, `mark_done`, `mark_doing`, `archive_lines`, `mark_cancelled`, `move_lines`, `edit_line`. It needs two functions on the Supabase project: `supabase functions deploy mcp` and `supabase functions deploy capture`, which does the adding.

## The API

A site or a script can read the pads you pick, add a line, and cross out, archive or move one: `docs/API.md` has the requests and how a site connects (`supabase/functions/api`, and the page `/connect.html`). It needs `supabase functions deploy api`.

## Debugging

Open the app with `?debug=1` (sticks until `?debug=0`). Log appears in the top bar's menu with every op (label, before/after of each touched row, undo depth), undo and redo, selection and editing changes, drag begin/target/drop, and sync status. `window.hissypad.log()` returns the same text. Undo is per op: it restores only the rows that op touched, stamped fresh so the undo syncs, and never reverts rows that arrived from another device in between.

## Deploy

Live at https://hissypad.com (`hissypad.marcelo.ph` until 2026-12-12; it serves the same build, and a page opened there goes on to the new address: `packages/core/src/site.ts`, `apps/web/src/platform/moved.ts`) (Render static site `hissypad`, both domains on it, auto-deploys from `main`; `render.yaml` is the blueprint, built from the repo root). The two `VITE_SUPABASE_*` env vars on the service point at the hosted Supabase project. A new migration needs `supabase db push` against that project; Auth settings carry the site URL and the Google provider. The app icon is a placeholder (the letter H in the body serif).

## Status

Phases 1-5 and 7 built, plus Sort, Archive, Recently done, shake to undo on the phone, and Hours (2026-11-23: web and phone from one set of screens in `packages/ui`). Web is deployed and syncing against the hosted Supabase project; the Expo app runs on Kevin's iPhone from EAS builds. See [PLAN.md](PLAN.md) for what is pending.
