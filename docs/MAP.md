# Where everything is

A map of the HissyPad code: what each folder and file holds, how an edit travels through it, and where to put the next thing. The design and its history are in [PLAN.md](../PLAN.md); run commands and keys are in [README.md](../README.md).

## The shape

Three layers, each only knowing the one below it.

```
apps/web, apps/mobile   draw the pad, catch keys, pointers and gestures
apps/mac                the web app in a Mac window (Swift): serves it from disk, keeps it current, signs in by link
packages/ui             screens both apps draw from one source (React Native): Hours
        |  call commands, read the store
packages/state          the store, commands, undo, sync wiring: no DOM, no React Native
        |  run ops on rows
packages/core           pure functions over rows: no React, no storage, no clock of its own
```

One edit, start to finish:

1. A key or a button calls a **command** in `packages/state` (`cmdIndent`, `cmdSortSend`).
2. The command picks its targets from the store and runs a **core op** through `apply` (the pad shown) or `applyAll` (the whole table, for anything that crosses pads).
3. `apply` diffs the rows, pushes one **undo entry** holding only the rows that changed, and writes those rows to the **LocalStore** as dirty.
4. The **sync engine** pushes dirty rows and pulls newer ones. The server keeps whichever row has the later `updated_at`.

A rule that follows from this: if web and the phone would both need a piece of logic, it goes in a package, not in an app.

## packages/core

Pure TypeScript. Every op takes the rows and returns new rows, with only the changed ones replaced.

| file | what is in it |
|---|---|
| `export.ts` | Export: `exportText` (every pad as an indented outline, the Inbox first, its Later and Recurring lines after) and `exportJson` (every row, archived and deleted ones too, plus Hours' `snapshot()`), `exportName` |
| `types.ts` | `NodeRow` (one row of the `nodes` table), `normalizeRow` for rows from an older build, `ROW_KEYS` and `sameRow`, `kindOf` (plain, numbered, header, divider) |
| `tree.ts` | the tree derived from `parentId` + `rank`: `buildIndex` (one index kept per table), what is kept by a table's outline so a key typed makes none of it again (`outlineOf`, `sameOutline`, `wordsOnly`, `byOutline`, `rowsByOutline`), `childrenOf`, `flatten`, `descendantIds`, `topmost`, list numbers (`listNumbers` for a view, `homeNumbers` for a line's number where it lives, used by an open hour), and the counting rule (`isBlank`, `countLines`: a blank line is never counted) |
| `rank.ts` | fractional ranks: a rank between two others, re-ranking a run |
| `ops.ts` | every edit to lines: insert, split, set text, done, the three states (open, doing, done: `setState`, `sharedState`), kind (`setKind`: a section divider's sub items come out beside it, and nothing is moved or indented under one), fold, remove, restore, move, move to top, indent, dedent, ungroup, split off open (`splitOpen`: a copy below takes the open sub items), merge, delete done |
| `inline.ts` | inline marks drawn from the text, never stored: `inlineSpans` (bold, italic, underline, strikethrough, highlight, code, backslash escapes, symbols kept) and the shared `URL_RE` |
| `pads.ts` | several pads in one table: the scoped view (`scopePad`), the same view under any one line (`scopeNode`), create, reorder (`movePad`), move lines across, line to pad, pad to line, the open lines and count of a pad (`padLines`, `padCounts`), sub-pads and places (`isSubPad`, `listSubPads`, `Place`, `moveToPlace`), a pad's category for the lines moved into it (`inheritPadCategory`), the fixed tabs (`FIXED_PADS`: Today and Later are pad rows, `findFixedPad`; Inbox is the root; `settleFixedPads` keeps them so), Fresh start |
| `pins.ts` | pinned lines: the two rules (only a pad's top-level line is pinned, pins rank first) and `settlePins` that keeps them over the table, the Pin action (`togglePinned`), where the rule under the pins goes (`pinDivider`). The ops in `ops.ts` that place lines (move to top, up and down, dedent, a new line at the top, Return beside a pin) know the divider through `lastPinned` |
| `drop.ts` | `resolveDrop`: where a dragged line lands, from pointer position and row layout |
| `paste.ts` | text to outline and back: `parseOutline`, `insertOutline`, `toOutline`, `toOutlineHtml` |
| `bookmarks.ts` | a browser's exported bookmarks file as an outline, read as text with no DOM: `parseBookmarks` (a folder is a line, a bookmark its name then its link; what is no web link is counted and left out), `isBookmarksFile` |
| `ops.ts` (again) | `setCategory`: a line's category, one of Hours' (`NodeRow.category`) |
| `slot.ts` | a line in an hour of a day: the slot's key (`slotKey`, `parseSlot`), the count of done and open lines per slot (`slotCounts`), the lines crossed out during each hour that were not put in it (`slotDoneElsewhere`, `slotDoneExtra`), the lines of one slot in the hour's order (`slotRank` on the row, the view's own order, then `lineOrder`: by pad, then down the pad), a day's night (`nightKey`, `nightSlot`), the hour's own lines, its top line and how many more (`slotTops`, `slotProgress`), its archived lines read as alive so they stay where they were (`slotShown`), what Fresh start takes out (`slotLeftovers`), an hour as a view of the store and the way back (`scopeSlot`, `unscopeSlot`), how a slot reads in the pad (`slotLabel`), whether its hours are over (`slotPast`) |
| `padlook.ts` | a pad's emoji in front of a line moves it to that pad with a reminder for now (`moveByEmoji`); a pad is a category (2026-12-09): a pad's or a sub-pad's own icon and color (`setLook`), the row a line takes its look from (`lookRow`: the nearest sub-pad with one, else its pad), what its category is looked up by (`lookKey`: that row's id, or the line's old `category` while it finds none), every look as a list (`padLooks`), and a pad left out of the list of pads (`setHidden`) |
| `archive.ts` | the Archive as a view of the store (2026-12-01): the archived rows cut into archives (`archiveBatches`; with `trashed`, the deleted ones), the view itself, newest archive first, with its day headings and the pad each line was in (`scopeArchive`), an edit in it back in table terms (`unscopeArchive`: a line stays where it is and stays archived, a new line is archived with the one beside it, a removal is a delete), a row with what went with it (`batchSubtree`) and the way out (`unarchiveTo`: alive again at the top of a place, or of the pad it was in) |
| `hourprefix.ts` | an hour typed in front of a line ("3pm ", "10-11pm ") read into a slot of Hours' day and taken off the text (`hourPrefix`, `slotByPrefix`) |
| `hours/` | the Hours mode's logic, from Oras-oras, exported as `@hissypad/core/hours`: `day.ts` (days, hour slots, the day start), `entry.ts` (what an hour's row says: its first line's words, category and state, `hourShown`; the stored row, which nothing on screen writes since 2026-11-27), `categories.ts`, `flags.ts`, `recurring.ts`, `chime.ts`, `chime-log.ts` (the list of the chimes that rang: read and unread, a phone's schedule read back), `summary.ts`, `store.ts` (the store interfaces, `HoursBackend`, `HoursStore`, the synced `Setting` rows) |
| `boomerang.ts` | Later's reminders: a day on a line that stays in its pad (`due`): give one (`boomerang`), take it off (`clearLater`), whether it is still ahead or has come (`isAway`, `isBack`), the Inbox leaving its away lines out (`hideAway`), Later's own order (`laterRank`: `laterOrder`, `laterRankFor`), the headings (`dueHeads`, `NOW`), the days in use (`boomerangGroups`), the dot on a line that just arrived (`fresh`, `clearFresh`), a day in words (`dueLabel`) |
| `later.ts` | Later as a view: every line with a reminder, from every pad, Now first (`scopeLater`; given the day's key, also the lines given to a later day and the templates, as `extra`: the Today screen's Later tab), and an op's rows back in table terms (`unscopeLater`: a line stays in its pad, a move changes Later's own order) |
| `repeat.ts` | recurring items: the rule on a template (`Repeat`, `parseRepeat`, `formatRepeat`), making a line recurring (`makeRepeat`: a template under Later, the line its first instance), changing the rule, its hours, stopping and unlinking (`setRepeat`, `setRepeatSlot`, `stopRepeat`, `unlinkRepeat`), what keeps a template a top-level line of Later that is out for good (`settleRepeats`; `FOREVER` is in `boomerang.ts`), the delivery when a day starts (`deliverRepeats`: ids from `derivedId`, stamped with that moment; `nextRepeatDay` for the timer), how a row stands (`repeatLink`), the rule in words (`repeatLabel`, `repeatNote`), the day math (`addUnits`, `onOrAfter`, `nextAfter`, `shiftSlot`; a schedule's chosen weekdays or days of the month, `on`, `WEEKDAYS`), and the hours of the lines under a template (`inTemplate`, `slotOnDay`; kept on `REPEAT_DAY` from `slot.ts`) |
| `schedule.ts` | A pad's two bottom sections (the Inbox's and every other pad's), its lines with a time (`shelveTimed`, `shelfSections`). Today's sections under the day's own lines, which fold (Hourly Items, Tonight, Leftovers, Future Dates, Recurring; `daySections`: the lines left on screen and each heading with its count; `SECTION_TITLE`, `FOLDED_DEFAULT`, `parseFolded`, `formatFolded`; tests in `sections.test.ts`); how many of the hours left today have an open line (`hoursPlanned`); the old headings nothing draws any more (`staleHead`, `scheduleHead`, `upcomingHead`); `isScheduled`; the Inbox without what Today holds (`hideScheduled`); the count of lines waiting for an hour (`unscheduledCount`); the open lines today's earlier hours left (`overdueHours`, the hint in the hour it is now) |
| `clock.ts` | the monotonic clock every edit stamps `updated_at` with, and `newUuid` |
| `site.ts` | the site's address (`SITE`), the hosts it was at before and `movedUrl`, the same page on the new address |
| `report.ts` | what a crash report may hold: `scrubEvent` (an allowlist over a Sentry event), `scrubMessage`, `scrubUrl`, and `isNoise` for what is no report. No import: the functions read it by path |
| `spot.ts` | a place in the app as an address (`Spot`, `parseSpot`, `spotHash`, `spotUrl`): what the web keeps after the `#`, and a line's link |
| `look.ts` | the sizes a line of text is drawn in, for the web's pad, the phone's pad and the shared screens: type 17, a line of 25.5px on the web and 26pt on a phone; and the paper, inks and accent, light and dark (`PAPER_LIGHT`, `PAPER_DARK`) |
| `sync/store.ts` | the `LocalStore` interface, an in-memory one, `changedRows` |
| `sync/engine.ts` | the sync loop: push dirty rows, pull by cursor, merge, status |
| `sync/wire.ts` | a row to and from the table's snake_case columns |
| `sync/fakeRemote.ts` | an in-memory server with last-write-wins, for tests |
| `testing.ts` | `pad('A\n  B')` builds rows from an outline, `shape(rows)` prints them back, `idOf`, `testCtx` |
| `index.ts` | the package's public surface. Export new things here |

## packages/state

The app without a screen. Zustand for the store, plain functions for everything else.

| file | what is in it |
|---|---|
| `account.ts` | Delete my account: `cmdDeleteAccount` (the server's `delete_my_account()`, then the app's sign-out, then `configureWipe`'s emptying of the device), `deleteConfirmed` |
| `export.ts` | `cmdExport`: the two export files from `all` and the Hours snapshot the app hands in |
| `store.ts` | the state (`all` rows, the scoped `rows` of the pad shown, `padId`, `zoomId`: one line shown as a pad, `slotId`: one hour shown as a pad (`openSlot`, `closeSlot`), `dayId`: Today shown as a pad, for Hours' Today screen (`openToday`, `closeToday`), its folded sections (`folded`, `cmdFoldSection`, `dayHeads`, `unfoldedIds`, `unfoldFor`; tests in `sections.test.ts`), `partId`: one part of Today shown as a pad (`openPart`, `closePart`; no screen opens one since 2026-12-04), selection, editing, undo stacks), `apply` and `applyAll` (each edit runs `settlePins` and `inheritPadCategory` on the rows it placed, in the same undo step), Sort on screen (`setSortMode`: Sort deals the open pad, and the Inbox is whole while it does), loading, `openPad`, `zoomTo`, `setAll`, `importOutline` |
| `history.ts` | `undo` and `redo` |
| `selection.ts` | selecting and editing: `select`, `clickSelect`, `selectRange`, `paintSelect` (a swipe down the bullets), `selectWithSibling` (Shift+Up/Down off a line being edited), `stepSelection`, `edit`, `targets`, `neighbor` |
| `commands.ts` | the editor commands (`cmd…`): what a key or button does to lines, and where the caret or selection goes after |
| `actions.ts` | the line toolbar as data: `LINE_ACTIONS` (each with its icon, `offered` for the ones that belong only in an open hour or only outside one: the toolbars draw `lineActions(can)`, `more` for the ones in the dropdown, `floats` for the ones drawn as floating buttons), `actionFace` (Fold reads Unfold), `LINE_KINDS`, `lineAbilities`. Web and the phone both draw from it |
| `pads.ts` | pad commands: new, rename, delete, reorder, a pad's own icon and color (`cmdSetLook`) and its old category (`cmdSetPadCategory`), a hidden pad (`cmdSetPadHidden`), move to, make pad from a line, fold a pad back into a line, the list of places (`placeList`: pads and "Pad → Sub-pad"), move to a place (out of an hour or a day it clears the slot), the toolbars' Move to… list with Today first (`moveList`, `cmdMoveToToday`), jump to a sub-pad, Fresh start; `padList` puts Today, Inbox (the root) and Later first (the store's `settleFixed` keeps Today and Later there and folds a pad named Inbox into the root; tested in `fixed.test.ts`) |
| `lists.ts` | the Recently done panel: entries, un-done; day grouping and a row's pad for the other lists |
| `archive.ts` | the Deleted screen's list (the Archive's until 2026-12-01): every deleted line (`trashed`), newest first, with its depth, its number and the pad it was in (`archiveLines`, `sourcePad`), the screen's own selection (`archiveTap`, `archiveCovered`), `cmdUnarchive` (Restore: each line to the top of its pad, with what went with it; a pad back as a tab) and `cmdLeaveArchive` |
| `search.ts` | Search across every pad: the lines found, grouped by pad with the words marked (`search`), archived lines last in a group of their own when asked (or alone, with `'only'`, which no screen asks for since 2026-12-04; deleted lines never), the jump to a live one (`cmdOpenHit`) and to an archived one, which opens the Archive on it (`cmdOpenArchiveHit`). A hit carries its `kind` (plain, numbered, header, divider), `category`, `children` (the lines right under it), `slot` and `repeat`; `hitChips` is what both apps draw after its text for when it is for (the row's chip for its hour, day or night, late or not, and the recurring mark; since 2026-12-10); `hitNote` is the line both apps draw under a hit and `hitKids` the `+N` after its text; `lineHit` reads any line as a hit, for the lines done in an hour (`HostedLines`) |
| `create.ts` | a new item on its card: make the line at the top of a place and zoom into it, set its text, move it to another place, and close the card keeping it or taking it all back. `cmdCreateEditBegin` opens the same card on a line that is there already (one just captured): Cancel then takes back what the card changed, not the line |
| `sort.ts` | Sort: the pad being sorted whatever the zoom (`sortRows`), the queue, the two targets (each picked from a cog beside its button), sending a card, the card's Move to… (`cmdSortMoveTo`), the session a sort screen holds, the swipe rule |
| `shake.ts` | shake detection from accelerometer samples |
| `widget.ts` | the home-screen widgets' data: the snapshot they draw from (every pad's lines with their state, each coming hour's lines), applying the buttons pressed on them, adding a line to a pad, and following a widget's link to its screen (`widgetLink`, `cmdWidgetGo`) |
| `capture.ts` | capture from a share sheet: `cmdCapture` (the capture function when signed in and online, else a line added to the Inbox here), `sharedFrom` and `sharedLine` (what was shared, as a line), `shareTokenDue` (when the iPhone's share extension needs a capture token). `cmdCapture` answers with the line's id, `whenLineHere` waits for that line to be in the table (at once when added here, after a sync when the server took it) and `cardIdFrom` reads the id out of `hissypad://card?id=` or `?card=`: together they open a captured line's card. `splitLink` and `joinLink`: a line that ends in a link as a name and a link, and back |
| `linkFields.ts` | the two fields of a captured line's card: `linkFieldsOf` (what the card opens with), `linkLine` (the line they make), `linkFieldsFollow` (after an undo) |
| `import.ts` | Import: `cmdImportBookmarks` makes a pad of its own from a browser's exported bookmarks (core's `parseBookmarks`) in one op and opens it, folders inside folders folded; `freePadName` |
| `watch.ts` | when the phone should hand the Apple Watch a sign-in, and how long to wait before trying again |
| `moved.ts` | when a page at the site's old address may send its visitor on: `moveAnswer` (signed in and synced, or signed out with only the welcome sample), `MOVED_NOTE` |
| `sync.ts` | wires the engine to the store and to Supabase auth; `refresh`, `forceSync`, the status line (`syncLine`); the welcome sample forgotten on a sign-in (`dropUntouchedSeed`) and `joining`, the wait for a sign-in's first sync (drawn by the web's `app/Joining.tsx` and the phone's `ui/Joining.tsx`) |
| `remote.ts` | the `Remote` the engine talks to, over Supabase |
| `log.ts` | the debug log (`?debug=1`) |
| `report.ts` | crash reports' gate: `configureReports`, `setReportsOn` (only a signed-in device sends), `reportError` |
| `prefs.ts` | per-device preferences, not synced (empty now; it hands over the pad counts a device hid before they synced, `takeLegacyHiddenCounts`): `usePrefs`; each app hands in its storage with `initPrefs` |
| `hours/` | the Hours mode's state, exported as `@hissypad/state/hours`: `index.ts` (opens the store, wires the stores, starts and stops hours sync, `configureHoursBackend`, which `openHours` waits for, `configureChimes`), `test-setup.ts` (the in-memory backend the package's tests open on), the day, flag and chime stores, `chime-log.ts` (the chimes that rang on this device, kept in its meta), `engine.ts` and `remote.ts` (sync for `hour_entries`, `hour_flags` and `hour_settings`), `followSettings` and `adoptDeviceSettings` in `index.ts` (settings from another device take effect; settings kept on the device before they synced become rows), `slots.ts` (lines in an hour: assign, cross out, take out, add, find one to put in, the picker's opener), `line-categories.ts` (a line's category: `lineCategories`, the pads and sub-pads with a look as the list the apps draw icons from, the classifier that moves a line by its pad's emoji, `categoryPrefix`, `useLineCategory`, `useLook`) |
| `boomerang.ts` | Later's commands (`cmdBoomerang`, `cmdRemindNow`, `cmdClearLater`, `cmdClearFresh`), the day picker's opener and answer (a day, `NOW`, or null for no reminder), the picker's one-tap days (`boomerangChoices`), and the day's turn (`deliverBoomerangs`: the views follow the day and the recurring items' instances are made; after load and each merge, on refresh, and by a timer) |
| `repeat.ts` | recurring items' commands (`cmdMakeRepeat`, `cmdSetRepeat`, `cmdStopRepeat`, `cmdUnlinkRepeat`, `cmdOpenTemplate`), how a line stands (`repeatOf`), and what a row says after its text (`repeatMark`, `repeatWords`). The delivery is `deliverBoomerangs` in `boomerang.ts`, which makes the instances too and arms one timer for both |
| `sample.ts` | the welcome pad a new device starts with, and what its lines say (`SAMPLE_TEXTS`: how sync knows a row is still the sample's) |
| `testing.ts` | `resetStore(outline)` for tests here and in the apps (the outline lands in the Inbox, the root), and `tableShape()`: the whole table as one outline, Inbox first, then each pad as `@Name`, an empty Today or Later left out |

## packages/ui

Screens written once in React Native. The phone draws them natively; the web app draws them through react-native-web (an alias in its Vite config). Only what needs nothing from the DOM belongs here.

| file | what is in it |
|---|---|
| `src/hours/HoursApp.tsx` | the Hours mode, whole: opens the stores, holds which screen is up (the focus screen, Today's two sections) and which hour the focus screen is on (or takes it from the host: `at` and `onAt`, the web's address) |
| `src/hours/FocusScreen.tsx` | Hours' home: one hour alone on the screen (`FocusScreen`: the hour line with a day back, the calendar and a day on at the right of its day, the hours before and after, the strip of hours (a tap on a box or a scrub along it goes to an hour; a dot under a box is an hour with lines left to do), the hour's pad, the floating + and find buttons, and pinned at the bottom the sync line; the Today button with its two counts was there until 2026-12-10, and the counts are the nav's now, `navCounts` in `state/pads.ts`) and the Today mode's screen (`TodayScreen`; `HoursApp` draws one or the other by its `screen` prop) |
| `src/hours/DayPicker.tsx` | the calendar (`DayPicker`: a month of days, with `from` for no day before one) and the icons it shares (`Chevron`, `CalendarIcon`), used by the focus screen, the hour picker and the Later picker. It was part of the list of a day's hours (`DayScreen.tsx`, deleted 2026-12-03 with `HourRow.tsx`) |
| `src/hours/HoursSettings.tsx` | Hours' settings (`Settings`: the hour a day starts at, the chimes and their sleeping time), opened from the web's Settings and the phone's menu through `HoursApp.tsx` |
| `src/hours/HostedLines.tsx` | (also `TodayLines` and `LaterLines`: the Today screen's two tabs, each asking the store for its view) an open hour as a pad scoped to it, drawn by the host's own pad editor: `LinesContext` (the `renderLines` prop of `HoursApp`), opening and closing the store's view of the hour, the empty space under the lines that takes a tap for a new line (`cmdAppendAtEnd`), or the empty card when no line of the hour is left to do (`useHourCurrent`; `FindAddIcon` is its find button and the focus screen's), and the foot: the text toggle for the lines done in the hour that were not put in it, the archived lines' toggle and Close (the search button is the focus screen's, floating; Fresh start is gone since 2026-12-01). Both apps use it: the web hands in `<Pad embedded />`, the phone `SubRows`. An archived line of the hour is one of the rows the host draws, with its archived mark (each app's `Row`) |
| `src/hours/StateMark.tsx` | the three bullets (open, doing, done) as Hours draws them: an hour's row draws its first line's |
| `src/hours/drawn.ts` | `drawHours`: each hour of a day as a screen draws it (its top line and how many more, what it says through `hourShown`, its box in a strip with its category's icon, which `Mark` draws where the box is wide enough: `iconSize`), for the strip of hours and the hour picker |
| `src/hours/SlotPicker.tsx` | the hour picker the pad's toolbar opens: the day on one line (earlier, the day, a calendar, later: `DayPicker`) over the strip of hours, Right Now over the days, and the question before a day or an hour that has passed |
| `src/hours/RepeatSection.tsx` | the hour picker's Repeat section, for one line: how often a new one is made (on a schedule or after it is done, every n days, weeks, months or years, what becomes of one still open), a draft until confirmed on a line that does not repeat, written tap by tap on an instance or a template; "Go to the template", "Unlink this one", "Stop repeating" |
| `src/hours/BoomerangPicker.tsx` | the day picker the pad's floating Boomerang button opens: a few days one tap away over the calendar (`DayPicker` with `from`: no day up to today) |
| `src/hours/FlagsScreen.tsx` | the user's own flags, with no way in for now (the Categories screen and the category picker were deleted on 2026-12-09: a pad is the category) |
| `src/hours/provider.tsx` | the stores as React context, and `useSync` (signed in or not, the sync line) |
| `src/hours/theme.ts` | paper and ink tokens with the 12 label colors searched for a deuteranope; `SchemeContext` lets the host force light or dark |
| `src/hours/palette.ts` | the 12 label colors' values per scheme and `inkOn` (black or white text on one), with no React Native: the web pad imports it as `@hissypad/ui/palette` |
| `src/hours/CategoryBadge.tsx` | a category as its icon in a squircle of its color (its name in a pill where it has no icon): the phone's row prefix, its pad chips and cards |
| `src/hours/host.tsx` | `BrandContext`: the app's name a host hands the Hours screens for the left of their first row (the phone); with it the day's own menu is left out. `HoursSettingsApp` (`HoursApp.tsx`) is the settings on their own, for the host's menu |
| `src/hours/Mark.tsx`, `FlagMark.tsx`, `DayStrip.tsx`, `Tap.tsx`, `MoveButtons.tsx`, `ColorField.tsx`, `FlagOptions.tsx`, `PullRefresh.tsx` | the parts |
| `src/testing/` | `rntl.ts` (the tests' events over React Testing Library), `setup.ts` |

## apps/mac

The Mac app: `apps/web` in a WKWebView. Its README says how to build and check it.

| file | what is in it |
|---|---|
| `Sources/HissyPad/main.swift` | the window, the `app://hissypad/` scheme (`Files`), the menus, the `hissypad://` sign-in link, notifications, the update check, the probe, the file panel for a file input on the page |
| `Sources/HissyPad/QuickCapture.swift` | quick capture: `HotKey` (Control-Option-Space from any app, a Carbon hot key, no permission asked) and `QuickCapture`, a one-line panel over whatever is in front; Return hands the words to the page (`window.hissypadCapture`) and opens the line's card in the app's window, Command-Return only adds the line |
| `Sources/HissyPadKit/QuickText.swift` | the quick line's words: one line out of what was typed or pasted, and what it says after |
| `Sources/HissyPadKit/WebBundle.swift` | a build on disk and its `files.json`, which of two builds is shown (`pick`), `safePath`, `fileFor`, `linkParams` |
| `Sources/HissyPadKit/Updater.swift` | fetches the live site's build into Application Support, whole or not at all |
| `Sources/HissyPadKit/CarryOver.swift` | the first launch under the identifier `com.hissypad.mac` copies the web view's data of the app under its old one (`carryOverWebData`) |
| `Tests/HissyPadKitTests` | XCTest for the three above (`swift test`) |
| `build.sh`, `Info.plist` | the app bundle: web build + shell + icon, ad hoc signed |

On the web side: `apps/web/src/platform/os.ts` (`isMacApp`, `macAsk`, `authRedirect`), `platform/mac.ts` (the sign-in link, and `bindMacCapture`: quick capture's way into the page, with `CARD_EVENT` for the card), `app/TopBar.tsx` with `side` (the sidebar), `app/DeskHead.tsx` (the column's title, with Sort's button after a pad's name), `app/NowCard.tsx` (the current task's card over Hours: `slotCurrent` in core, `cmdDoneLine` in state), `app/deskSide.ts` (`useDesk`: whether the sidebar is drawn, which is always in the Mac app and in a browser at `DESK_MIN`, 900px, and wider; the sidebar's width and whether it is folded to a rail, kept per device; `SideGrip` in `TopBar.tsx` is the edge that drags), `PadTabs` with `side` (the list in the sidebar), the `.is-desk` block at the end of `styles.css`, and `fileList` in `vite.config.ts` (`files.json`). Tests: `app/Side.test.tsx`. The e2e tests find a pad through `e2e/nav.ts`, since the desktop profile has the sidebar and the phone profile the top bar, where Pads is the list of pads and then a pad.

## apps/chrome

The Chrome extension: a thin client of the web's capture page. Plain JavaScript, no build, no package; loaded as it is. Its README says how.

| file | what is in it |
|---|---|
| `manifest.json` | Manifest V3: the button and its popup, its key, the permissions (`activeTab`, `scripting`, `contextMenus`, the site), the content script on the site |
| `popup.html`, `popup.js` | the button's popup: the site's capture page in a frame, handed the tab the button was pressed on or what a right click chose; closes itself when `done.js` says the card was closed |
| `background.js` | the worker: the right click's "Add to HissyPad" opens the popup with what was chosen (a window of its own where the browser cannot); closes that window when `done.js` says the card was closed |
| `link.js` | `captureUrl`: the fragment the capture page is handed (the bookmarklet's, plus `window=1`), `SITE`, the window's size. No chrome API; `apps/web/src/capture/share.test.ts` runs it (`link.d.ts` is its types) |
| `done.js` | on the site's pages, in the popup's frame too: passes the app's `CAPTURE_DONE` event to the popup and the worker |
| `pack.sh` | zips what the browser loads into `build/hissypad-chrome-<version>.zip`, the file the Chrome Web Store takes |
| `STORE.md` | the store listing: its words, the answers to the dashboard's forms (purpose, permissions, data), the steps to publish and to update |
| `store/` | the listing's pictures: the 1280 by 800 screenshot and the 440 by 280 promo tile |

## apps/web

Vite, React 19, a PWA. `src/main.tsx` wires the platform (IndexedDB, clipboard, sync wake-ups) into the state package and mounts the app. `src/styles.css` is all the CSS, with the look's dials in its header.

| folder | what is in it |
|---|---|
| `src/app/` | the shell: `App.tsx` (which view is open: pad, Fresh start, Sort, Hours, Today, Future and Remind (Later's two halves) or Deleted; it keeps the address and the app in step both ways, `here()` and `follow`, with core's `spot.ts`: the pad, the hour, the tab and the Archive are in the address, and each place is a step of the browser's history), `icons.tsx` (every icon as SVG: the top bar's and the line toolbar's `LineIcon`), `TopBar.tsx` (the mode switcher: Hours, Today, Pad; the + for a new item, Search, which starts with the archived lines in when the Archive is on screen, the menu with Done, Deleted, Log, Fresh start, Sign in or out and the theme, the pad tabs, "Archive N completed", and in the Archive "Show older lines"), `Account.tsx` (the footer's sync line, the sign-in dialog and sign out for the menu), `PullToRefresh.tsx`, `toast.ts` |
| `src/capture/`, `capture.html` | the capture page, a second page of the build: `main.ts` sends what it was handed to the capture function with the browser's session and goes straight on to the line's card; `share.ts` reads the fragment or query it was handed and builds the bookmarklet. `app/Capture.tsx` is Settings > Capture…, where the bookmarklet is picked up. `cardUrl` is the app asked for the card (`/?card=<id>`, read in `app/App.tsx`), `CAPTURE_WINDOW` names the bookmarklet's window (and the Chrome extension's, which says `window=1`: `ownWindow`), which the card's Done closes, and `CAPTURE_DONE` is the event that tells the extension to close its own |
| `src/app/Import.tsx` | Settings > Import…: picks a browser's exported bookmarks file, says what is in it and imports it into a pad of its own (`cmdImportBookmarks`) |
| `src/app/Data.tsx` | Settings > Export… (`cmdExport`, saved through `platform/download.ts`: a download in a browser, a save panel in the Mac app) and Settings > Delete account… (`cmdDeleteAccount`, behind a typed "delete") |
| `index.html`, `src/boot.ts`, `public/lander/` | the lander and the app in one page: `index.html` holds the lander's markup and styles and decides before the first paint which a visit gets (`is-lander`); `boot.ts` starts the app (`main.tsx`) at once or on the lander's button; `public/lander/` has its pictures and the link preview image; `e2e/lander.spec.ts` |
| `src/platform/report.ts`, `sentry.ts` | crash reports on the web and in the Mac app: Sentry started on sign-in, the page's own error listeners, a queue for what breaks first; `sentry.ts` names the part of the SDK that is used, a chunk of its own |
| `src/platform/moved.ts` | the old address sends its visitor on to hissypad.com: `watchMove` for the app (asks `moveAnswer`), `leaveIfMoved` for the capture and sign-in pages |
| `src/signin/`, `signin.html` | the sign-in page, a third page of the build: the email sign-in with Turnstile (`platform/turnstile.ts`), for the phone (in its browser sheet) and the Mac app (in the browser); `target.ts` allows only `hissypad://auth` or the site as where the link goes back to |
| `src/admin/`, `admin.html` | the admin page, a fourth page of the build that nothing links to: the list of accounts (email, sign-up and sign-in days, subscription, row counts) for an account in the server's `admins` table, read through `admin_accounts()`; `accounts.ts` reads the answer and has the totals and the words, `main.ts` draws it; no React, no store |
| `public/privacy.html`, `public/terms.html`, `public/legal.css` | the privacy and terms pages, static, linked from Settings, the sign-in dialog, the sign-in page and the phone's menu |
| `src/panels/Settings.tsx` | Settings, the gear's screen (`#settings`): groups of rows like the phone's menu screen (Recently done, Deleted, Day start and chimes, Fresh start, Theme, Capture, Import, Export, the account, Delete account, the debug log; the privacy, terms and source links at its foot, and under them which build this is: `platform/build.ts`, from `__BUILD__` in `vite.config.ts` and the Mac shell's version, in the words of core's `build.ts`). A row with a dialog asks the top bar for it (`MENU_EVENT`) |
| `src/app/theme.ts` | the theme picked (system, light, dark), kept per device: `useTheme`, `setTheme`, `applyTheme` |
| `src/panels/useLinkFields.ts` | a captured line's card as two fields, its name and its link (the rules are `state/linkFields.ts`); the phone has the same hook in `src/ui/useLinkFields.ts` |
| `src/pad/` | the editor: `Pad.tsx` (the list and the selection-mode keys), `CardFab.tsx` (a card's row of round buttons, hour, Later and Move to…, over Sort's card, the new item's and an open hour's current item), `Row.tsx` (one line and its keys while editing), `SelectionBar.tsx` (the toolbar: icons, the ⋯ menu, and floating above its right end Hour…, Later, the Move to… menu, the open / doing / done switch and "done editing"; at phone width two rows that do not scroll), `CatMark.tsx` (a pad's or sub-pad's category in a menu), `useDrag.ts` (pointer drag, of rows and of the floating +, never while editing; a touch swipe down the bullets selecting; scrolling while held at an edge), `categoryColors.ts` (the label palette as `.cat-<key>` CSS variables for the category badge before a line). The floating + itself is in `Pad.tsx`; Today's and Later's is the shared screen's, and reaches this drag through `addHandle.ts` (`addDragHost`, handed to `HoursApp`), where a drop under a section's heading is `into` on the drag. `Boomerangs.tsx`: the heading before each group of Later's view, Now and then each day (`DueHead`) and the Scheduled heading in Today (`ScheduledHead`); the lines themselves are the pad's rows. The group of the day `FOREVER` gets the heading "Recurring": the templates of the recurring items |
| `src/pads/` | `PadTabs.tsx` (the list of pads: with `side`, down the sidebar or the page, every pad with its sub-pads under it, then the hidden pads' entry, the Archive and a new pad; with `head`, a pad's first row where there is no sidebar: the way back to the list, the pad's name, its sheet's button, Search and Sort; the pad sheet, with the box that hides a pad), `PadsPage.tsx` (the list as the Pads mode's first screen where there is no sidebar), `LookFields.tsx` and `FreshStart.tsx` |
| `src/panels/` | `Lists.tsx` (Recently done), `Deleted.tsx` (the Deleted screen, `#deleted`: deleted lines drawn with the pad's row styles, a chip for the pad each was in, click to select, Restore), `Search.tsx` (Cmd+K, the top bar's Search, archived lines always searched too, last; an archived hit opens the Archive at it; with `assign`, an hour from Hours' search button through `setSlotFinder` in `TopBar.tsx`, the line picked is put in that hour), `Sort.tsx` (Sort: a screen of the open pad, `#sort`, opened from the tabs' Sort button and closed back to the pad), `Create.tsx` (the new item's card: Sort's card in a dialog over the page, with the pad's rows and toolbar for its sub items) and `Hours.tsx` (mounts the shared Hours screens, loaded on first use; the hour picker's and the boomerang day picker's dialogs; the page's light or dark scheme) |
| `src/platform/` | what only a browser has: `idb.ts` (LocalStore on IndexedDB), `clipboard.ts`, `supabase.ts`, `os.ts` (Mac or not, shortcut hints), `chimes.ts` (Hours' chimes in a browser: a timer, a sound, a notification) |
| `e2e/` | Playwright with real pointers and touches: `chime-filled.spec.ts` (an hour with a line in it does not chime and lists its items on the hour, and Settings lists the chimes that rang, on the test's clock), `divider.spec.ts` (a section divider is centered, holds nothing, and the line under it does not indent), `drag.spec.ts`, `sort.spec.ts`, `toolbar.spec.ts` (the Move to… menu is really on screen; at phone width the bar does not scroll and the floating buttons work), `boomerang.spec.ts` (the floating buttons all fit, a line is given a reminder and Later lists it), `clear-buttons.spec.ts` (Hour… and Later… are two halves on a line that has one, and the × takes it off), `search.spec.ts` (Search's chips for a line given to today or tonight and for a recurring item) |
| `test/setup.ts` | jsdom gaps filled in (dialogs); the tests start on a pad (`#pad`) |
| `test/pads.ts` | the unit tests' way round the Pads mode's two screens: `openPad`, `toList`, `onList`, `newPad`, `editPad`, `openName` |

## apps/mobile

Expo. `App.tsx` mounts the pad; `src/setup.ts` wires the platform (SQLite, clipboard, AsyncStorage) into the state package.

| file | what is in it |
|---|---|
| `src/ui/Data.ts` | the menu's Export… (the share sheet) and Delete account… (`menu` and `askText`, then `cmdDeleteAccount` and a reload), and the privacy and terms links |
| `src/ui/Pad.tsx` | the screen: the first row (the app's name, and at its right the mode's control: the list of pads' Search; Hours and Sort draw theirs with the same name), a pad's first row (`PadHead`) or the list of pads (`PadList`, the Pads mode's first screen: `listing`), the menu's screen (`MenuScreen.tsx`) and the sheets it opens (no top bar since 2026-11-27: the modes and the menu are the bottom nav, at the foot, away while the keyboard is up), "Archive N completed", then the pad's list (long-press drag, pull to sync: the web's line of words on iOS, the platform spinner on Android), or Hours by mode; Sort is a screen over the Pad mode (`sorting`), opened from the pad's tools |
| `src/ui/TopIcons.tsx` | the nav's icons, drawn with Views (no icon font, no SVG module), and `Brand` (the app's name at the left of a screen's first row), and `BottomNav`: Hours, Today, + (a new item), Pads and the menu, four cells across the foot of the screen |
| `src/ui/MenuScreen.tsx` | Settings as a screen: Search as a tile, then Recently done, Hours settings, Deleted, the debug log, Export, the account with Delete account, the privacy and terms links, and under them the app's version and the update it runs (`src/build.ts`, from expo-updates; the commit comes through `app.config.js`, which adds it to `app.json`'s `extra`) |
| `src/ui/Menu.tsx` | `menu()` (a list of choices, Alert.alert's arguments) and `askText()` (a line of text): the system's alert and prompt on iOS, a sheet of our own on Android drawn by `MenuHost` at the root |
| `src/ui/LineIcons.tsx` | the line toolbar's icons, drawn with Views: the same set as the web's `icons.tsx`, change both together |
| `src/ui/Row.tsx` | one line |
| `src/ui/Toolbar.tsx` | the line toolbar above the keyboard, drawn from `LINE_ACTIONS` as two rows (no sideways scroll); the three dots the actions marked `more` |
| `src/ui/FloatingButtons.tsx` | the round buttons at the bottom right: + when nothing is targeted (tap for a line at the top, drag it onto the pad for a line where it is dropped; the drag itself is `addDrag` in `Pad.tsx`); while editing or selecting, Hour… and Later (the actions marked `floats`), Move to… (the tray icon: the pads to move to), a switch of three sides, each a button for its state (• open, a dot in a ring for doing, × crossed out) and a chevron (done editing) |
| `src/ui/Boomerangs.tsx` | the headings of Later's view (Now, then each day), of the Archive and of a day's sections |
| `src/ui/PadList.tsx` | the Pads mode's two screens (2026-12-10; chips under the title before): `PadList`, the list of pads as the whole screen (the Inbox, each pad with its sub-pads under it, the hidden pads' entry, the Archive, a new pad; press and hold a pad for rename, reorder, look, hide, fold in and archive), `PadListTools` (Search, at the list's top right) and `PadHead`, a pad's first row (the way back to the list, the pad's name, which opens the same menu, then Search and Sort) |
| `src/ui/Lists.tsx` | the Recently done sheet |
| `src/ui/Deleted.tsx` | the Deleted screen (no mode lit in the switcher): deleted lines as the pad draws them, a chip for the pad each was in, tap to select, Restore |
| `src/ui/Search.tsx` | the Search sheet, archived lines always in as on the web; with `assign` (an hour, from Hours' search button through `setSlotFinder`) the line picked is put in that hour |
| `src/ui/Sort.tsx` | the Sort screen (PanResponder swipe), which deals the pad it was opened from, with the card's round buttons at its top right and Close after its title; the card's sub items are `SubRows` |
| `src/ui/CardButtons.tsx` | a card's row of round buttons (hour, Later, Move to) over Sort's card, the new item's and an open hour's current item; the web's is `pad/CardFab.tsx` |
| `src/ui/SubRows.tsx` | the sub items of one line as the pad's own rows, while the store is zoomed into it: Sort's card and the new item's sheet |
| `src/ui/Create.tsx` | the new item's sheet: Sort's card with the place, the hour and the pad icon, and the pad's rows, toolbar and floating buttons for its sub items. The menu's New item opens it, and so do the widget's + and the Add control (`openCreate`). `openCard(id)` opens it on a line that is there already (a captured one), under "Captured" |
| `src/keyboard.ts` | the keyboard's height, for a toolbar that sits right above it |
| `src/ui/Joining.tsx` | all that is drawn from a sign-in until the first sync is through (`joining` in the store): one line, or why it failed with Try again and Sign out |
| `src/ui/Account.tsx` | sign in and out with the sync line (the menu screen), or the sync line alone (`statusOnly`: the pad's foot) |
| `src/report.ts` | crash reports on the phone: Sentry started on sign-in, closed on sign-out |
| `src/chimes.ts` | Hours' chimes on the phone: local notifications with a text reply (needs a build with `expo-notifications`) |
| `src/shake.ts` | shake to undo (needs a build with `expo-sensors`) |
| `src/local/sqlite.ts` | LocalStore on expo-sqlite, one transaction at a time; adds new columns on open; also the Hours rows (`hours_rows`, JSON) |
| `src/theme.ts` | the paper and ink tokens |
| `src/widget.ts` | the app's end of the widget: writes the snapshot, applies queued presses, handles the widget's links (`handleWidgetUrl`, and `useWidgetScreen` for the shell's mode); also signs the watch in and out (`signInWatch`, `signOutWatch`) |
| `src/capture.ts` | the share sheets: on Android, takes what was shared to the app (`expo-sharing`, loaded only when the build has it) and calls `cmdCapture`; on the iPhone, keeps a capture token for the signed-in account in the shared storage for the share extension, and revokes it on sign-out. After an Android share it opens the line's card (`openCard` in `ui/Create.tsx`); `handleShareUrl` also takes `hissypad://card?id=`, the share extension's Edit |
| `targets/widget/` | the iOS widget itself, in Swift (WidgetKit + App Intents): `Shared.swift` (the shared storage and the queue), `Intents.swift` (the pad setting, the send buttons, the bullet's tap), `InboxWidget.swift` (the Inbox widget, the Add control, the bundle), `PadWidget.swift` (Any pad: one pad's lines, Today until one is picked), `HourWidget.swift` (the Current hour: the hour, its first item as a card and what is under it; and the line behind its bullet that Any pad draws too), `AddControlIntent.swift` (what the Add control runs; also compiled into the app), `expo-target.config.js` (target settings and colors) |
| `targets/watch/` | the Apple Watch app (SwiftUI), which syncs by itself: `Rows.swift` (its copy of the rows, which lines are open in which pad, the merge, a new line and its rank), `Remote.swift` (Supabase over plain HTTPS: session, fetch, cross out, add a line), `PadSync.swift` (sign in, send, fetch, one round at a time), `WatchStore.swift` (what is shown, the file and the keychain, the phone's messages), `HissyPadWatchApp.swift` (pad list and pad screens); `WatchShortcuts.swift` (the watch's own Siri command, "HissyPad inbox": Siri on a watch does not know the phone app's) |
| `targets/share/` | HissyPad in the iPhone's share sheet: `ShareViewController.swift` reads the link, title and text another app shared, sends them to the capture function with the capture token in the shared storage, and opens the app at `hissypad://card?id=<the line's id>`, the line's card; with no token or no network it queues the line in `widget.actions` for the app first. Its own small card with an Edit button is only what is left when the app could not be opened |
| `targets/_shared/Models.swift` | the JSON shapes (snapshot, pad, item, queued action), compiled into the app, the widget and the watch |
| `native/AppShortcuts.swift` | the Siri / Shortcuts command "Add to Inbox" and the phrases Siri takes for it ("HissyPad inbox" first; an App Intent). Compiled into the app, not the widget |
| `native/SiriSync.swift` | what sends that line to the server from Siri itself: a session of its own in the keychain (the app hands it a sign-in, as it does the watch), a post through the watch's `Remote.swift`, eight seconds at most, the queue when it cannot |
| `native/WatchBridge.swift` | the phone's end of the watch app: passes it the sign-in, notes which account it is on; for a watch with no account, sends the snapshot and queues the lines crossed out or typed on it |
| `plugins/withNativeSources.js` | config plugin: compiles `native/*.swift`, the widget's `Shared.swift` and `AddControlIntent.swift` and the watch's `Remote.swift` and `Rows.swift` into the app target, and starts the watch bridge and Siri's sync from the AppDelegate |
| `plugins/withNoShakeToEdit.js` | config plugin: turns off iOS's own shake prompt |

### The widget and the app

The widget runs in its own process and cannot run any of the JavaScript. The two share an App Group (`group.com.hissypad.app`) and pass two JSON strings through its UserDefaults:

- `widget.snapshot`: every pad with its top-level lines (the Inbox without the ones Today holds, as in the app), each with its state (open, doing, done: a crossed-out line stays listed, and the watch and the Inbox widget's top line take the open ones), and `hours`: each hour from this one on, a week ahead, that has lines put in it, by slot key, with those lines, what is under them (`depth`) and the first line's category as a name and two hex colors. The Current hour widget picks the hour the clock is in, draws its first item and what is under it, and has a timeline entry for the start of each of the next 24, since the app cannot run when the hour turns. The app writes it when the pads or the categories change and tells the widget to redraw. A button on the widget edits it in place, so the widget redraws at once.
- `widget.actions`: what happened outside the app since it was last in front: buttons pressed on the widget (a send, or `{dir: 'state'}` from a bullet, which moves a line on through open, doing and done where it is), and lines added through Siri that Siri could not send itself (which carry the id they were given, so the widget can show the line and act on it before the app has run). The app applies them (`cmdWidgetActions`) and clears the list when it comes to the front. So a press reaches the pad, and sync, only when the app next opens. A Siri add goes to the server at once (`native/SiriSync.swift`) and is taken back out of this list; the app gets the line with its next sync.
- `siri.state`, `siri.handoff`: the account Siri's sender is signed in to, and a sign-in (or `signout`) the app leaves for it. The same pair the watch has (`watch.state`, `watch.handoff`), by the same rule (`state/watch.ts`).

- `widget.open`: a link the Add control leaves for the app to follow as it opens (`add?pad=inbox`). The app clears it.

A tap on a widget opens the app on the screen the widget was showing (2026-12-10). The links: `hissypad://pad?pad=…` for the Inbox and Any pad widgets (the pad, or the Today mode for Today), `hissypad://hours` for the Current hour (Hours, back on the hour it is now), and `hissypad://line?id=…&pad=…` for a line's words in the Inbox and Any pad lists on a medium or large widget (the line, selected, where Search would take it; a Today line stays in Today). A small widget is one tap target, so its lines have no link of their own. `widgetLink` reads a link and `cmdWidgetGo` shows the pad, the day or the line in the store and answers with the screen (`'hours'`, `'today'`, `'pad'`); the phone's shell keeps the mode, so `handleWidgetUrl` hands it that answer through `useWidgetScreen` (mounted in `Pad.tsx`, kept until the shell is up when the link started the app). A + does the same and then opens its card over that screen; the Add control leaves the screen alone. A new kind of link is a new name in `widgetLink`'s pattern, or the sign-in handler takes it for a broken sign-in.

A widget cannot take typing, so its + opens the app at `hissypad://add?pad=…` on the new item's sheet (`ui/Create.tsx`), set to that pad. `pad=today` makes the item for today and `pad=hour` (the Current hour's +) for the hour it is now. The Add control (iOS 18+) does the same through `widget.open`, since a control's intent opens the app and runs inside it. The shapes are defined once in `packages/state/src/widget.ts` and mirrored by the Codable structs in `targets/_shared/Models.swift`: change both together.

### The watch

The watch is a sync client of its own, like the web app and the phone, in Swift. Signed in, it keeps every row in a file, fetches what changed straight from PostgREST (`synced_at` past its cursor, the newer `updated_at` wins) and crosses a line out with a three-column `PATCH` (`done`, `done_at`, `updated_at`), which the server's last-write-wins trigger judges like any other write. It does this on its own network, with the phone nowhere near; with no network, a Done is held in the file and sent on the next sync. A line typed on the watch ("New line" at the top of a pad) is a plain insert of a new row at the top of that pad, held and sent the same way, before any Done. `Rows.swift` repeats four rules from the packages (the tree in `core/tree.ts`, the open lines and the counting rule in `core/pads.ts` and `core/tree.ts`, the merge in `core/sync/engine.ts`, a rank above the first line in `core/rank.ts`): change them together.

It cannot share the phone's session (a refresh token works once) and it has no keyboard for an email, so the phone signs it in:

1. The watch tells the phone which account it is on, `{user}` with `""` for none, as its WatchConnectivity application context. `WatchBridge.swift` keeps that under `watch.state` in the App Group.
2. The app sees it is not its own account (`watchHandoffDue` in `state/watch.ts`, checked when the app comes to the front and every few seconds while it is there) and asks the `watch-token` Edge Function for a one-time sign-in token for the same account.
3. It leaves `{url, key, token, user}` under `watch.handoff`; the bridge sends it to the watch and takes it out.
4. The watch trades the token for a session of its own at `/auth/v1/verify` and keeps it in its keychain.

Signing out on the phone leaves `signout` under `watch.handoff`, and the watch forgets the account and its lines.

A watch whose phone app is not signed in has no server to talk to. It falls back to what it did before: the bridge sends it the widget snapshot over WatchConnectivity, and a line crossed out comes back as `{id, dir: "done"}`, a line typed as `{id, dir: "add", pad, text}`, which the bridge puts in the widget queue.

## supabase

`migrations/` (one file per schema change), `tests/nodes.test.sql` (pgTAP: row-level security and last-write-wins) and one test file per hours table, `config.toml` (local stack on ports 54421-54429), `functions/watch-token/` (the Edge Function that gives a signed-in caller a one-time sign-in token for their own account, for the watch; `supabase functions serve` runs it locally, `supabase functions deploy watch-token` puts it on the hosted project). `functions/capture/` is the capture endpoint (PLAN.md, "Capture"): `index.ts` checks who is asking (a session or a capture token), fetches a title when a link came with no words and writes the line at the top of the Inbox; `shape.ts` holds its rules (reading the request, the line's text, the link's id, the rank) with nothing of Deno's in it, tested from `apps/web/src/capture.test.ts`. `migrations/20261129000000_capture_tokens.sql` and `tests/capture_tokens.test.sql` are its tokens. `migrations/20261129010000_node_history.sql` and `tests/node_history.test.sql` are the history of `nodes`: what each write replaced, kept 30 days, and `nodes_as_of(moment)` (PLAN.md, "Sync"). `functions/telegram/` is the Telegram bot (PLAN.md, "The Telegram bot"): `index.ts` is the webhook (who is asking, the commands, one Managed Agents session a chat, answering the agent's tool calls, the demo pad kept current), `agent.ts` the agent as it is kept on Claude's side (model, prompt, tools), `lines.ts` what the tools answer with (search, a line, the pads, a pad's lines, a day), `demo.ts` the demo account's pad, `shape.ts` reading an update and shaping an answer, `eval.ts` the eval's questions and its grader; all but `index.ts` have nothing of Deno's in them and are tested from `apps/web/src/telegram.test.ts`. `migrations/20261208000000_telegram.sql` and `tests/telegram.test.sql` are its chats, link codes and `telegram_take`; `migrations/20261210010000_telegram_day_start.sql` and `tests/telegram_day_start.test.sql` let it read the day start. `scripts/telegram.mjs` (at the repo's root) sets it up and tests it: `agent`, `demo`, `webhook`, `eval`. The apps' side, Settings > Telegram (a link code, the chats linked, unlink), is `packages/state/src/telegram.ts`, drawn by `apps/web/src/app/Telegram.tsx` and the phone's `apps/mobile/src/ui/Telegram.ts`; both read the bot's name from `TELEGRAM_BOT` there (empty hides them). `functions/paddle/` is paid sync's two ends on Paddle's side (PLAN.md, "Paid sync, the plumbing"): `index.ts` takes Paddle's signed webhook and writes the account's `subscriptions` row, and gives the app the address of the account's page on Paddle's portal; `shape.ts` holds its rules (the signature, reading an event) with nothing of Deno's in it, tested from `apps/web/src/paddle.test.ts`. `migrations/20261214000000_subscriptions.sql` and `tests/subscriptions.test.sql` are its tables, the switch (`billing`), `sync_status()` and `apply_paddle_subscription`. The apps' side, Settings > Sync… (the state in words, the checkout's order, the portal's link), is `packages/state/src/billing.ts`, drawn by `apps/web/src/app/Billing.tsx` with `apps/web/src/platform/paddle.ts` (Paddle.js, loaded on Subscribe; the build's two keys). `functions/_shared/report.ts` is the functions' crash reports (PLAN.md, "Crash reports and monitoring"): `watched(name, handler)` around each function's `Deno.serve`, and `report()` for an error a function caught itself; off without the `SENTRY_DSN` secret. `migrations/20261208010000_delete_my_account.sql` and `tests/delete_my_account.test.sql` are Delete account (`delete_my_account()`, the one hard delete: the auth user, and every table cascades from it); `migrations/20261208020000_row_cap.sql` and `tests/row_cap.test.sql` the per-account row cap (`enforce_row_cap`).

## Adding things

**A toolbar action.** Write the command in `packages/state/src/commands.ts` (or `pads.ts` if it is about pads). Add one entry to `LINE_ACTIONS` in `actions.ts`: id, group, label, name, hint, `run`, `enabled` if it can be impossible, an `icon` (add it to `LineIcon` in `actions.ts`, then draw it twice: `apps/web/src/app/icons.tsx` and `apps/mobile/src/ui/LineIcons.tsx`), `flip` if it reads as its opposite for some targets, and `more: true` if it is rare enough to sit in the ⋯ dropdown. It appears on web and the phone. If "can it run" needs a new fact about the selection, add a field to `LineAbilities`. Test it in `actions.test.ts`.

**A new edit to lines.** A pure function in `packages/core/src/ops.ts` (rows in, rows out, `ctx.now()` on every row it changes), exported from `index.ts`, tested in `ops.test.ts` with `pad()` and `shape()`. Then a `cmd…` in state that calls it through `apply`. Anything that moves rows between pads goes through `applyAll` and lives in `pads.ts`.

**A keyboard shortcut (web).** While editing a line: `onKeyDown` in `apps/web/src/pad/Row.tsx`. With lines selected: the window handler in `apps/web/src/pad/Pad.tsx`. Both call the same command. Add it to the keys table in the README, to the action's `keys` if it has a button, and to `Keys.test.tsx`.

**Something that edits the lines under one line.** Zoom the store into it (`zoomTo(id)`, `zoomTo(null)` to leave) and draw the pad's rows and toolbar: every command then works on that subtree only. Write to the line itself through `applyAll`, since it is outside the view. See `state/create.ts`.

**A top-bar panel or view.** A panel is a `<dialog>` opened from `TopBar.tsx` (see `Lists.tsx`). A view that replaces the pad adds a value to the `view` state in `App.tsx` and, if it is a mode, an icon to `MODES` in `TopBar.tsx` and in the phone's `TopIcons.tsx`. A screen of the open pad (see `Sort.tsx`) is a view with a button beside the pads' (`PadTabs.tsx`, `DeskHead.tsx`, the phone's `PadTools`), and the switcher still says Pad. What is looked at now and then goes in the menu, not on the bar. Its data and commands go in a file of their own in `packages/state/src`, so the phone can draw the same thing from `apps/mobile/src/ui`.

**Something in Hours.** A rule about hours, categories, flags or plans: `core/src/hours`. A new synced column there goes in four places: the type in `core/src/hours`, the wire mapping in `state/src/hours/remote.ts`, a migration with a pgTAP case, and nothing on the device (rows are stored as JSON). A screen change: `packages/ui/src/hours`, once, for both apps.

**A column on a row.** In this order:
1. `NodeRow`, `normalizeRow` and `ROW_FIELDS` in `core/types.ts` (the compiler refuses a `NodeRow` field that is missing from `ROW_FIELDS`).
2. `WireNode`, `toWire` and `fromWire` in `core/sync/wire.ts`, optional on the wire.
3. A new file in `supabase/migrations/` and a pgTAP case in `supabase/tests/`. The hosted project needs `supabase db push`.
4. `apps/mobile/src/local/sqlite.ts`: the `Row` type, `toRow`, the `create table`, an `alter table` for databases made before it, and the upsert.
5. `rowBrief` in `state/log.ts` if the log should show it.
6. If the watch should read it: `WireRow` (and its `columns`) and `Row` in `apps/mobile/targets/watch/Rows.swift`. The watch only ever writes `done`, `done_at` and `updated_at` on a row it did not make, so a column it does not know is safe from it; a row it makes gets the column's default.
The web's IndexedDB store keeps rows as objects and needs nothing.

**Something native on iOS (a widget, an extension).** A folder under `apps/mobile/targets/` with an `expo-target.config.js` (the `@bacons/apple-targets` plugin turns it into an Xcode target on prebuild). Its data rules go in `packages/state` as plain functions with tests; the Swift side only draws and records. It needs a new build, not an update, and anything the app calls from JS must tolerate a build that does not have it.

**Something only one platform has.** Web: `apps/web/src/platform/`. Phone: `apps/mobile/src/`. Register it with the state package the way `main.tsx` and `setup.ts` register the clipboard and the LocalStore.

## Tests

```bash
pnpm test                           # Vitest, every package
pnpm coverage                       # the same with a coverage table per file
pnpm typecheck
pnpm --filter @hissypad/web e2e     # Playwright, desktop and phone profiles
supabase test db                    # pgTAP against the local stack
```

| where | what it covers | lines covered (2026-11-17) |
|---|---|---|
| `packages/core/src/*.test.ts` | every op, ranks, the tree, paste, pads, the sync engine against a fake server, property tests | 98% |
| `packages/state/src/*.test.ts` | commands, the toolbar registry, selection, undo, pads, sort, search, lists, the archive, sync wiring, the remote, the log | 96% |
| `apps/web/src/**/*.test.tsx` | the app in jsdom: editing, keys, toolbar, pads, Fresh start, Sort, Search, the Archive tab, Deleted, top bar, clipboard | 76% |
| `packages/ui/src/**/*.test.tsx` | the Hours screens in jsdom through react-native-web: the day, the lists, lines in an hour, the hour picker, the palette's contrast numbers | not measured |
| `apps/web/e2e` | drag and swipe with real pointer and touch input | not counted |

Tests sit next to the file they test. State and web tests start from `resetStore('A\n  B')` and assert the whole pad as one string with `shape()`. The phone app has no tests of its own: its logic is in the packages, and the screens are checked on a device.

Not covered by unit tests: pointer drag (`useDrag.ts`, covered by Playwright), the IndexedDB and SQLite stores, sign-in, and every phone screen.
