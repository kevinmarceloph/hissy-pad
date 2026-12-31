// The app's state: every row of the table (`all`), the pad being shown as a pad of its own
// (`rows`, see scopePad in core), what is selected or being edited, and the undo stack.
// Every edit goes through `apply`, which runs a core op on the shown pad, pushes undo
// history, and writes the changed rows to the LocalStore as dirty. Undo and redo are in
// history.ts; selection and the editing caret are in selection.ts.
import { create } from 'zustand'
import type { Session } from '@supabase/supabase-js'
import {
  buildIndex, changedRows, childrenOf, descendantIds, flatten, dayPlace, daySection, daySections, formatFolded, FOLDED_DEFAULT, createClock, createMemoryStore, isPadNode, isScreen, shelveTimed, shelfSections, laterSections, laterFolded, type InboxSection, dayKey, parseDayKey, slotChip, todayKey, settleRepeats, keepUnread, scopeLater, unscopeLater, hideAway, type LaterView, type LaterPart, spawnUpcoming, settleFixedPads, settlePins, settleHomes,
  sameOutline, wordsOnly, slotArchived, keepSlotView, kindByPrefix, typedKind,
  insertAt, insertOutline, isLive, newUuid, normalizeRow, parseOutline, parseSlot, sameRow, scopeArchive, unscopeArchive, type ArchiveView, scopeEverything, unscopeEverything, groupSections, type EverythingView, scopeNode, scopeFocus, unscopeFocus, focusRoots, doingRoots, focusAfter, scopePad, scopeSlot, unscopeRow, unscopeSlot,
  NOW, type Placement, type When, type LocalStore, type NodeRow, type OpCtx, type PadId, type Rows, type SyncStatus, type TodayPart, type DayAsk, type DaySection, type SectionHead,
  slotPast, settleLoops, retireDividers,
} from '@hissypad/core'
import { log, rowBrief } from './log'
import { seedSample } from './sample'
import { takeLegacyHiddenCounts } from './prefs'

export type Caret = number | 'end'

export interface Editing {
  id: string
  caret: Caret
  rev: number // bumped whenever focus should be (re)applied
}

export type LoadState = 'loading' | 'ready' | 'error'

// One undoable step: only the rows the op touched, as they were and as they became. Undo
// puts the `before` values back (a row that did not exist becomes a tombstone) with a
// fresh updatedAt, so the undo itself syncs and never reverts another device's rows.
export interface HistoryEntry {
  label: string
  at: number
  before: Record<string, NodeRow | undefined>
  after: Record<string, NodeRow>
}

export interface PadState {
  all: Rows                 // the whole table, every pad, tombstones included
  rows: Rows                // the current pad, live rows only, scoped (scopePad)
  padId: PadId              // null = the main pad
  zoomId: string | null     // a line shown as a pad of its own: `rows` is what is under it (the new item's card)
  // Focus (Kevin, 2026-12-16): a few lines and what is under them, alone on the screen. `rows`
  // is those lines at the top level, each with its sub items (scopeFocus). It stands where a
  // zoom does, so `zoomId` is its first line while it is on: ask focusShown(), never this alone.
  focused: readonly string[] | null
  // The Focus view (Kevin, 2026-12-23): the focus is every line being done and follows them
  // (followDoing), so `focused` is null while there is none. Set by openDoing and closeDoing.
  doing: boolean
  slotId: string | null     // an hour shown as a pad of its own: `rows` is the lines put in it and what is under them (scopeSlot)
  dayId: string | null      // a day shown in place of the pad: Today, every line given to the day (scopeSlot with a day key, 'YYYY-MM-DD@6'), or one part of it
  partId: TodayPart | null  // the part of the day `dayId` shows, from Hours: its own lines, or its lines with an hour; null for the whole day (the Today tab) and for no day
  folded: readonly DaySection[] // the sections of a day's view that are folded away (Hourly Items, Tonight, Leftovers, Future Dates, Recurring); follows the account, through Hours' settings
  archivedShown: boolean    // whether an hour's view lists its archived lines (a toggle, kept per device)
  dayArchivedShown: boolean // the same for Today, a toggle of its own (Kevin, 2026-12-04)
  archive: boolean          // the Archive shown in place of the pad: `rows` is the archived lines, alive, the newest archive first (scopeArchive)
  archiveOlder: boolean     // whether the Archive shows the archives from before its first 30 days too
  laterTurned: readonly string[] // Later's groups (NOW, or a day) whose fold was turned from how it starts: a day ahead starts folded, Now open. This device's, while the app is open
  laterPart: LaterPart      // which of Later's two tabs `rows` is while `later` is on (Kevin, 2026-12-11): Remind, the lines with a reminder, or Future, the lines given to a later day and the recurring items
  later: boolean            // Later shown in place of the pad: `rows` is every line with a reminder, from every pad, Now first (scopeLater)
  // All Items shown in place of the pad (Kevin, 2026-12-24): `rows` is every line of every pad,
  // the Inbox's first, each pad's top-level lines at the top level (scopeEverything).
  everything: boolean
  everythingFolded: readonly string[] // its groups (padGroup) that are folded away. This device's, while the app is open
  load: LoadState
  storageError: string | null
  editing: Editing | null
  selection: string[] // in visible order
  anchorId: string | null
  focusId: string | null // the end of a shift-extended range
  // The keyboard's place among the lines (selection.ts, "Normal mode"): one line, selected or
  // not, that the arrows move and a command acts on when nothing is selected. This device's.
  cursorId: string | null
  reveal: { id: string; n: number; soft?: boolean } | null // a row to scroll to (a jump to a sub-pad); n makes each ask new; soft: only when it is off screen (keepInView)
  past: HistoryEntry[]
  future: HistoryEntry[]
  session: Session | null   // Supabase auth; null = local only
  sync: SyncStatus | null   // null until the engine runs
  // A sign-in on a device that has not yet read the account whole: the first sync is running
  // (or failed and waits), and the apps draw nothing but a note until it is over (sync.ts).
  joining: boolean
  // While joining: how many of the account's rows the first sync has read so far.
  pulled: number
}

export const SEED_KEY = 'seed.rows'
// The welcome sample's rows on this device, each id with the stamp it was made with; null
// once the sample is dealt with (cleared, or dropped for an account's lines) or was never
// here. `firstRun` is true for the session that made it: the apps open on the Inbox then.
let seed: Record<string, string> | null = null
let firstRun = false
export const seedRows = () => seed
export const isFirstRun = () => firstRun
export async function forgetSeed() {
  seed = null
  await local.setMeta(SEED_KEY, '').catch(() => {})
}
export function readSeed(raw: string | null | undefined): Record<string, string> | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return null
  }
}
export const PAD_KEY = 'pad.current' // which pad this device had open

// Sort deals the pad that is open (Kevin, 2026-12-04: its button is beside the pads'; from
// 2026-11-27 until then Sort kept a pad of its own, picked in its title). `sortMode` says
// Sort is on screen: the Inbox is whole then (see padView), and nothing else stands where
// the pad does.
let sortMode = false
export const inSortMode = () => sortMode
// What Sort deals (Kevin, 2026-12-10: "a sort button per later date too", and on Today's
// tab): the open pad, or today's lines, or one of Later's groups (NOW, or a day). Said
// before Sort comes on screen (cmdSortBegin in sort.ts), and the pad's again once it is off.
// Since 2026-12-16 (Kevin: "make Sort work through all Today's tabs and the sections under
// them"): each of the three tabs whole (the day; Future, the lines given to a later day;
// Remind, a 'later' with no group), and one section alone: of the day (Hourly Items, Tonight,
// Leftovers) or of the open pad (its Scheduled or its Later section at the bottom).
// Since 2026-12-23 (Kevin: "Take 5") a few of the open pad's lines, picked at random: `take`
// has their ids, in the order they are dealt (cmdTake in sort.ts).
export type SortScope =
  | { kind: 'pad'; section?: 'timed' | 'away'; take?: readonly string[] }
  | { kind: 'day'; section?: 'scheduled' | 'tonight' | 'stale' }
  | { kind: 'future' }
  | { kind: 'later'; group?: string }
  // All Items (Kevin, 2026-12-24): every pad's lines, pad after pad.
  | { kind: 'everything' }
  // The Sort view's own deal (Kevin, 2026-12-31: "bring back the dedicated Sort view" and "a
  // Random Sort mode"): lines of every pad or of the pads picked, in the pads' order or at
  // random. `take` has their ids in the order they are dealt (cmdSortMix in sort.ts).
  | { kind: 'mix'; take: readonly string[] }
  // Since 2026-12-24 (Kevin: "jump into a line with sub-items"): the lines under one card,
  // stepped into from the scope it was dealt in (`from`), which the way out goes back to.
  | { kind: 'under'; id: string; from: SortScope }
const SORT_PAD: SortScope = { kind: 'pad' }
let scopeOfSort: SortScope = SORT_PAD
export const sortScope = () => scopeOfSort
// What Sort was opened on, whatever card it has stepped into since.
export function sortRootScope(): Exclude<SortScope, { kind: 'under' }> {
  let scope = scopeOfSort
  while (scope.kind === 'under') scope = scope.from
  return scope
}
export function setSortScope(scope: SortScope) {
  scopeOfSort = scope
}
export function setSortMode(on: boolean) {
  if (on === sortMode || get().load !== 'ready') return
  sortMode = on
  if (!on) scopeOfSort = SORT_PAD
  // Sort deals a pad's lines: the Archive, or a day on screen (Hours' Today), gives way to it.
  if (on && (get().archive || get().later || get().everything || get().dayId !== null)) {
    todayTab = false
    set({ archive: false, later: false, everything: false, dayId: null, partId: null, rows: view(get().all, get().padId, null, null, null, false, false, false), editing: null, selection: [], anchorId: null, focusId: null })
  }
  // The Inbox's view differs in and out of Sort (what Today holds is left out of it outside).
  const st = get()
  if (st.padId === null && st.dayId === null && !st.archive && st.zoomId === null && st.slotId === null && !st.later && !st.everything) set({ rows: view(st.all, null) })
}

export const clock = createClock()
export const ctx: OpCtx = { now: () => clock.tick(), newId: newUuid }

let local: LocalStore = createMemoryStore()
export function configureLocalStore(store: LocalStore) {
  local = store
  seed = null
  firstRun = false
}
export function getLocalStore(): LocalStore {
  return local
}

// The sync layer registers itself here so the store never imports it.
let onLocalChange: (() => void) | null = null
export function setOnLocalChange(fn: (() => void) | null) {
  onLocalChange = fn
}

const UNDO_LIMIT = 200

export const usePad = create<PadState>(() => ({
  all: {},
  rows: {},
  padId: null,
  zoomId: null,
  focused: null,
  doing: false,
  slotId: null,
  dayId: null,
  partId: null,
  folded: FOLDED_DEFAULT,
  archivedShown: true,
  dayArchivedShown: true,
  archive: false,
  archiveOlder: false,
  later: false,
  everything: false,
  everythingFolded: [],
  laterPart: 'remind',
  laterTurned: [],
  load: 'loading',
  storageError: null,
  editing: null,
  selection: [],
  anchorId: null,
  focusId: null,
  cursorId: null,
  reveal: null,
  past: [],
  future: [],
  session: null,
  sync: null,
  joining: false,
  pulled: 0,
}))

const get = usePad.getState
const set = usePad.setState

// The Inbox keeps a line that has a day or an hour for as long as it is selected or typed
// in. When that ends, the Inbox's view is made again, and the line leaves for Today.
usePad.subscribe((s, prev) => {
  if (s.selection === prev.selection && s.editing === prev.editing) return
  // The Archive keeps a line whose words were all taken out for as long as it is typed in.
  if (s.load === 'ready' && archiveShown(s)) {
    set({ rows: archiveView(s.all).rows })
    return
  }
  // All Items too: a blank line is on screen only while it is under the hand.
  if (s.load === 'ready' && everythingShown(s)) {
    const rows = everythingView(s.all).rows
    if (rows !== s.rows) set({ rows })
    return
  }
  if (s.load !== 'ready' || s.dayId !== null || s.slotId !== null || s.zoomId !== null || s.archive || s.later || s.everything) return
  // Any pad keeps a line a move took out of it (or to another part of it) until it is let go of: `holds`.
  const had = holds.size
  const was = shelf
  const rows = padView(s.all, s.padId)
  const shelved = (shelf.size !== was.size || [...shelf].some(([id, sec]) => was.get(id) !== sec))
  if (Object.keys(rows).length !== Object.keys(s.rows).length || holds.size !== had || shelved) {
    set({ rows })
    if (Object.keys(rows).length === 0) onEmptied?.()
  }
})
// A pad the last held line just left is empty: the pads side gives it its blank first line.
let onEmptied: (() => void) | null = null
export function setOnEmptied(fn: (() => void) | null) {
  onEmptied = fn
}

// What `rows` holds: the pad shown, or, while zoomed, the lines under the zoomed one, or,
// while an hour is open, that hour's lines. One of the three at a time: a zoom and an open
// hour each end the other.
// A day (Today, or one of its parts from Hours) stands where the pad does too.
// The Archive stands where the pad does as well (Kevin, 2026-12-01).
// Later stands where the pad does too (Kevin, 2026-12-09).
function view(all: Rows, padId: PadId, zoomId: string | null = get().zoomId, slotId: string | null = get().slotId, dayId: string | null = get().dayId, archive: boolean = get().archive, later: boolean = get().later, everything: boolean = get().everything): Rows {
  if (slotId !== null) return slotRows(all, slotId)
  // Focus stands where the zoom does (its first line is the zoom's id while it is on).
  const focused = get().focused
  if (zoomId !== null && focused && focused[0] === zoomId) {
    const lines = scopeFocus(all, focused)
    if (lines.roots.length > 0) return lines.rows
  }
  if (zoomId !== null && isLive(all[zoomId])) return scopeNode(all, zoomId)
  if (dayId !== null) return slotRows(all, dayId)
  if (archive) return archiveView(all).rows
  if (later) return laterView(all).rows
  if (everything) return everythingView(all).rows
  return padView(all, padId)
}

// The Archive as the store shows it: its first ARCHIVE_DAYS days, or all of it, and the line
// being typed in or selected even when it is blank. `shownArchive` is the view `rows` was
// last made from: what apply hands back to unscopeArchive.
export const ARCHIVE_DAYS = 30
let shownArchive: ArchiveView | null = null
function archiveView(all: Rows): ArchiveView {
  const { editing, selection, archiveOlder } = get()
  const hour = 60 * 60 * 1000
  const since = archiveOlder ? null : Math.floor(Date.now() / hour) * hour - ARCHIVE_DAYS * 24 * hour
  shownArchive = scopeArchive(all, since, new Set(editing ? [...selection, editing.id] : selection))
  return shownArchive
}
// Later as the store shows it. `shownLater` is the view `rows` was last made from: what
// apply hands back to unscopeLater.
let shownLater: LaterView | null = null
function laterView(all: Rows): LaterView {
  // (One of its two tabs: Remind is Later's own lines, Future the later days' and the templates.)
  shownLater = scopeLater(all, dayClock().day, dayKeyNow(), get().laterPart)
  return shownLater
}
// Later's view as it is on screen (its headings); null when Later is not what is shown.
export function laterOnScreen(s: Pick<PadState, 'later' | 'zoomId' | 'slotId' | 'dayId' | 'rows'> = get()): LaterView | null {
  return laterShown(s) && shownLater && shownLater.rows === s.rows ? shownLater : null
}
// Whether Later is on screen as itself (not under a zoom, an open hour or a day).
export function laterShown(s: Pick<PadState, 'later' | 'zoomId' | 'slotId' | 'dayId'> = get()): boolean {
  return s.later && s.zoomId === null && s.slotId === null && s.dayId === null
}
// All Items as the store shows it. `shownEverything` is the view `rows` was last made from:
// what apply hands back to unscopeEverything.
let shownEverything: EverythingView | null = null
function everythingView(all: Rows): EverythingView {
  // (A blank line is left out of it, but not the one being typed in or selected.)
  const { editing, selection } = get()
  shownEverything = scopeEverything(all, new Set(editing ? [...selection, editing.id] : selection))
  return shownEverything
}
// Whether All Items is on screen as itself (not under a zoom, an open hour or a day).
export function everythingShown(s: Pick<PadState, 'everything' | 'zoomId' | 'slotId' | 'dayId'> = get()): boolean {
  return s.everything && s.zoomId === null && s.slotId === null && s.dayId === null
}
// Its view as it is on screen (the pad each line is listed under); null when it is not what is shown.
export function everythingOnScreen(s: Pick<PadState, 'everything' | 'zoomId' | 'slotId' | 'dayId' | 'rows'> = get()): EverythingView | null {
  return everythingShown(s) && shownEverything && shownEverything.rows === s.rows ? shownEverything : null
}
// The hour's or the day's view an op's rows are written back through. With the archived
// lines hidden, the ones at its top level are no neighbors of a new line: one made over the
// first line on screen was put after a hidden archived line and took its hour (Kevin,
// 2026-12-04: the + in Today copied a schedule).
function slotViewFor(all: Rows, key: string): ReturnType<typeof scopeSlot> {
  const v = scopeSlot(all, key)
  if (archivedOn(key) || v.archived.size === 0) return v
  const homes = new Map([...v.homes].filter(([id]) => !v.archived.has(id)))
  return homes.size === v.homes.size ? v : { ...v, homes }
}
// The Archive's view as it is on screen: its day headings, the pad each line was in, and
// whether older archives are left out. Null when the Archive is not what is shown.
export function archiveOnScreen(s: Pick<PadState, 'archive' | 'zoomId' | 'slotId' | 'dayId' | 'rows'> = get()): ArchiveView | null {
  return archiveShown(s) && shownArchive && shownArchive.rows === s.rows ? shownArchive : null
}
// Whether the Archive is on screen as itself (not under a zoom, an open hour or a day).
export function archiveShown(s: Pick<PadState, 'archive' | 'zoomId' | 'slotId' | 'dayId'> = get()): boolean {
  return s.archive && s.zoomId === null && s.slotId === null && s.dayId === null
}

// An hour's or a day's lines as the store shows them: with the archived ones (alive, with
// their mark), or without them when the toggle hides them (Kevin, 2026-11-30).
function slotRows(all: Rows, key: string): Rows {
  const v = scopeSlot(all, key)
  if (archivedOn(key) || v.archived.size === 0) return v.rows
  const out: Record<string, NodeRow> = {}
  const hidden = (r: NodeRow): boolean => {
    let cur: NodeRow | undefined = r
    for (let n = 0; cur && n < 1000; n++) {
      if (v.archived.has(cur.id)) return true
      cur = cur.parentId === null ? undefined : v.rows[cur.parentId]
    }
    return false
  }
  for (const id in v.rows) if (!hidden(v.rows[id]!)) out[id] = v.rows[id]!
  return out
}

// Show or hide the archived lines of an hour's view, or of Today's: two toggles since
// 2026-12-04 (Kevin; one for both before), each kept per device. `where` says which; left
// out, it is the one for what is on screen.
export const ARCHIVED_KEY = 'view.archived'
export const DAY_ARCHIVED_KEY = 'view.archived.day'
// Whether the view of this key (an hour's, or a day's) lists its archived lines.
function archivedOn(key: string): boolean {
  return parseDayKey(key) ? get().dayArchivedShown : get().archivedShown
}
export function setArchivedShown(on: boolean, where?: 'hour' | 'day') {
  const key = shownSlot()
  const day = where ? where === 'day' : key !== null && parseDayKey(key) !== null
  if (on === (day ? get().dayArchivedShown : get().archivedShown)) return
  set(day ? { dayArchivedShown: on } : { archivedShown: on })
  const { all, padId, selection, anchorId, focusId, editing } = get()
  const rows = view(all, padId)
  const live = (id: string | null) => (id !== null && id in rows ? id : null)
  set({ rows, selection: selection.filter((id) => id in rows), anchorId: live(anchorId), focusId: live(focusId), editing: editing && editing.id in rows ? editing : null })
  void local.setMeta(day ? DAY_ARCHIVED_KEY : ARCHIVED_KEY, on ? '1' : '0').catch(() => {})
}
// How many archived lines the hour or day on screen has, shown or not: what the toggle says.
export function archivedInView(s: Pick<PadState, 'all' | 'slotId' | 'zoomId' | 'dayId'> = get()): number {
  const key = shownSlot(s)
  return key === null ? 0 : slotArchived(s.all, key).size
}
// How many crossed-out lines the hour or day on screen has left to archive: what "Archive N
// completed" says there. Its archived lines are rows of the view too, and are left out.
export function doneInView(s: Pick<PadState, 'all' | 'rows' | 'slotId' | 'zoomId' | 'dayId'> = get()): number {
  const key = shownSlot(s)
  if (key === null) return 0
  const gone = slotArchived(s.all, key)
  return Object.values(s.rows).filter((r) => r.deletedAt === null && r.done && !gone.has(r.id)).length
}

// The day Hours is in, and the hour its days start at: handed in by the hours side, which
// has the setting. Until then a day is the calendar's.
let dayClock: () => { day: string; start: number } = () => ({ day: todayKey(), start: 0 })
export function setDayClock(fn: (() => { day: string; start: number }) | null) {
  dayClock = fn ?? (() => ({ day: todayKey(), start: 0 }))
  refreshDay()
}
export const dayNow = () => dayClock()
// A slot in words, by the day Hours is in: the one way every screen says it.
// (With "Now" for the hour the clock is in: slotChip.)
export function slotWords(slot: string): string {
  const { day, start } = dayClock()
  return slotChip(slot, day, new Date(), start)
}
const dayKeyNow = (part: DayAsk | null = null) => {
  const { day, start } = dayClock()
  return dayKey(day, start, part)
}
// Whether the Today tab is what the Pads side shows (a part opened from Hours comes and goes
// over it).
let todayTab = false
let lastDay = ''

// The hour or the day whose lines are on screen in place of a pad's: what scopeSlot was asked for.
export function shownSlot(s: Pick<PadState, 'slotId' | 'zoomId' | 'dayId'> = get()): string | null {
  return s.slotId ?? (s.zoomId === null ? s.dayId : null)
}

// A pad as the store shows it: every line, the ones with a reminder too, but not the
// templates of the recurring items, whose place is Today (scopePad's 'shown').
// A pad draws its lines that have a time under the others, in two sections at its bottom
// (shelveTimed; Kevin, 2026-12-10: the Inbox first, hidden there before, then every pad the
// same day, which had them in place until then): the ones Today holds and the
// ones that wait for a reminder's day. A line that gets a time while it is typed in or
// selected stays in place until it is let go of (the watcher under the store's making moves
// it then); one that is already down there stays there when it is picked up. `shelf` is the
// lines the pad's view last drew in those sections.
// (The held lines are put back before the sections are made, so the sections start after
// them: a line moved away from the end of the pad was drawn under the last heading, as if it
// had a reminder, when the sections were ranked from the last line the pad still had.)
function padView(all: Rows, padId: PadId): Rows {
  const rows = withHolds(all, padId, scopePad(all, padId, 'shown'))
  const { editing, selection } = get()
  const keep = new Set(editing ? [...selection, editing.id] : selection)
  // (Not while Sort deals the Inbox: a card given an hour is still the card on screen, and
  // the lines that are away are no cards.)
  if (sortMode) {
    shelf = new Map()
    return padId === null ? hideAway(rows, dayClock().day, keep) : rows
  }
  for (const id of shelf.keys()) keep.delete(id)
  const out = shelveTimed(rows, dayKeyNow(), dayClock().day, keep)
  shelf = out.shelved
  return out.rows
}
let shelf: ReadonlyMap<string, InboxSection> = new Map()
// The lines of the bottom sections of the pad on screen (the Inbox or any other; the name is
// from when only the Inbox had them); null when what is on screen is not a pad as itself.
type Shelf = Pick<PadState, 'padId' | 'zoomId' | 'slotId' | 'dayId' | 'archive' | 'later'> & Partial<Pick<PadState, 'everything'>>
// The sections under a view that is not a day: the Inbox's two (inboxShelf), or under
// Later's own lines the ones given to a later day and the templates (Future Dates and
// Recurring, which Later lists since 2026-12-10). By top-level row; null with none.
function underSections(s: Shelf & Pick<PadState, 'rows'>): ReadonlyMap<string, DaySection> | null {
  if (s.later) return laterShown(s) && shownLater && shownLater.rows === s.rows && shownLater.extra.size > 0 ? shownLater.extra : null
  const down = inboxShelf(s)
  return down && down.size > 0 ? down : null
}
export function inboxShelf(s: Shelf = get()): ReadonlyMap<string, InboxSection> | null {
  return s.zoomId !== null || s.slotId !== null || s.dayId !== null || s.archive || s.later || (s.everything ?? get().everything) || sortMode ? null : shelf
}

// A move waits for the focus to leave (Kevin, 2026-12-09, as in Things): a line that Move
// to… or a pad's emoji sent somewhere else while it was typed in or selected is written
// there at once, and is still drawn where it was, with a chip that says where it went
// (heldTo), until it is let go of. `holds` is those lines: the place each is drawn at, in
// the view's terms, and the parent the move gave it (`to`: once the table says otherwise,
// an undo or another device, the hold is over). They are of one pad, `holdsPad`.
let holds = new Map<string, { parentId: string | null; rank: string; to: string | null }>()
let holdsPad: PadId = null
function withHolds(all: Rows, padId: PadId, rows: Rows): Rows {
  if (holds.size === 0) return rows
  if (padId !== holdsPad || sortMode) {
    holds = new Map()
    return rows
  }
  const { editing, selection } = get()
  const focus = new Set(editing ? [...selection, editing.id] : selection)
  let out: Record<string, NodeRow> | null = null
  let index: ReturnType<typeof buildIndex> | null = null
  for (const [id, at] of [...holds]) {
    const r = all[id]
    if (!focus.has(id) || !isLive(r) || r.parentId !== at.to || (at.parentId !== null && !(at.parentId in rows))) {
      holds.delete(id)
      continue
    }
    out ??= { ...rows }
    out[id] = { ...r, parentId: at.parentId, rank: at.rank }
    // What is under it went with it: drawn under it still.
    if (!(id in rows)) for (const d of descendantIds((index ??= buildIndex(all)), id)) out[d] = all[d]!
  }
  return out ?? rows
}
// Where a held line went, for its chip: the pad's name (and the sub-pad's), then "Later"
// when it has a reminder. null for a line that is not held.
export function heldTo(s: Pick<PadState, 'all' | 'rows'>, id: string): string | null {
  const at = holds.get(id)
  const r = s.all[id]
  if (!at || !r || !(id in s.rows) || r.parentId !== at.to) return null
  const parent = r.parentId === null ? null : s.all[r.parentId]
  const place = !parent ? 'Inbox' : parent.pad && parent.parentId === null ? parent.text || 'Untitled pad' : `${(parent.parentId && s.all[parent.parentId]?.text) || 'Inbox'} → ${parent.text}`
  return r.due && !r.repeat ? `${place} · Later` : place
}
export const isHeld = (id: string) => holds.has(id)
// For tests, and for anything that replaces the table: nothing is held.
export function dropHolds() {
  holds = new Map()
}

// A table as the store may hold it: with no line under itself (core's loops.ts; two devices'
// moves, merged, can leave one). Whatever takes rows that no op of this device made (a load, a
// sync merge, an undo or a redo over rows another device has moved since) passes them through
// here before they are set, and writes what comes back: the row that was cut is an edit.
export function unlooped(all: Rows): Rows {
  const next = settleLoops(all, ctx)
  if (next !== all) log('pad:loop', { cut: changedRows(all, next).map((r) => rowBrief(r)) })
  return next
}

// Told of every edit this device makes (not of what a sync brings): the table before it and
// the rows it changed. The Diary logs what was done to the lines it names. It runs on every
// key typed, so it has to be cheap.
let editWatch: ((prev: Rows, changed: readonly NodeRow[]) => void) | null = null
export function setEditWatch(fn: ((prev: Rows, changed: readonly NodeRow[]) => void) | null) {
  editWatch = fn
}

// Write whatever differs between two versions of the table to local storage as dirty.
// `known`: the rows that differ, from a caller that has them and whose `next` has every row
// of `prev` (commit); the two tables are not read then.
export function persist(prev: Rows, next: Rows, known?: readonly NodeRow[]) {
  const changed = known ? [...known] : changedRows(prev, next)
  // Undoing an insert leaves the row out of `next` entirely; storage still has it, so
  // write a tombstone (a redo brings it back with a newer updatedAt).
  if (!known) for (const id in prev) {
    if (!(id in next)) {
      const now = clock.tick()
      changed.push({ ...prev[id]!, deletedAt: now, trashed: true, updatedAt: now })
    }
  }
  if (changed.length === 0) return
  for (const r of changed) clock.observe(r.updatedAt)
  editWatch?.(prev, changed)
  local.upsertMany(changed, { dirty: true }).then(
    () => onLocalChange?.(),
    (e: unknown) => set({ storageError: `Could not save: ${(e as Error).message}` }),
  )
}

// Run an op on the pad being shown. `label` names it in the log and the undo history;
// `coalesce` lets a run of keystrokes on one node share a single undo entry. The op sees
// the scoped pad; its changed rows are put back in table terms before they are saved.
let lastCoalesce: { key: string; at: number } | null = null
// The time of day the store goes by for "has this hour passed": the device's, unless a test says.
let wallClock: () => Date = () => new Date()
export function setWallClock(fn: (() => Date) | null) {
  wallClock = fn ?? (() => new Date())
}
// The next edit starts a new undo entry even if it would have merged (after an undo or redo).
export function breakCoalesce() {
  lastCoalesce = null
}
// `give`: the when each line the op makes at the top of a day's view or of Later is to take,
// by its id (filled by the op itself: the floating + dropped at the top of a section).
export function apply(fn: (rows: Rows, ctx: OpCtx) => Rows, opts: { label?: string; coalesce?: string; give?: ReadonlyMap<string, When> } = {}): Rows {
  const { rows, all, padId, zoomId, slotId, dayId, archive, later, everything } = get()
  if (focusShown()) return applyFocused(fn, opts)
  const zoomed = zoomId !== null && isLive(all[zoomId])
  const root = zoomed ? zoomId : padId
  // An hour, or a day: both are lines from every pad.
  const key = slotId ?? (zoomed ? null : dayId)
  const next = fn(rows, ctx)
  const label = opts.label ?? 'op'
  if (next === rows) {
    log(`op:${label}`, { changed: 0 })
    return rows
  }
  const viewed = changedRows(rows, next)
  // An hour's lines go back to the pads they came from; a pad's or a zoom's to their one root.
  const changed = key !== null
    ? unscopeSlot(all, key, slotViewFor(all, key), viewed, padId, opts.give ?? null)
    : archive && !zoomed
      // The Archive's lines stay where they are, archived; a removed one is deleted.
      ? unscopeArchive(all, shownArchive && shownArchive.rows === rows ? shownArchive : archiveView(all), viewed)
    : later && !zoomed
      // Later's lines stay in their pads; a move among them changes Later's own order.
      ? unscopeLater(all, shownLater && shownLater.rows === rows ? shownLater : laterView(all), viewed, dayClock().day, ctx.now, opts.give ?? null)
    : everything && !zoomed
      // All Items' lines stay in their pads; one made or moved at the top level goes beside the line over it.
      ? unscopeEverything(all, shownEverything && shownEverything.rows === rows ? shownEverything : everythingView(all), viewed, next)
      // (A held line stays where its move put it, whatever the op did to its place here.)
      // (And a line of the Inbox's bottom section keeps its real place in the Inbox: its rank there is the view's.)
      : viewed.map((r) =>
          !zoomed && holds.has(r.id) && all[r.id] ? { ...r, parentId: all[r.id]!.parentId, rank: all[r.id]!.rank }
          : !zoomed && r.parentId === null && all[r.id] && rows[r.id]?.parentId === null && inboxShelf()?.has(r.id) ? { ...unscopeRow(r, root), rank: all[r.id]!.rank }
          : unscopeRow(r, root))
  // A line typed into an hour that is over is done as it is made (Kevin, 2026-12-15: an hour
  // that has passed is a record of what was done in it). Only as it is made: reopened, it
  // stays open, and a line found for the hour or moved into it is left as it is.
  if (slotId !== null && slotPast(slotId, wallClock())) {
    // (A line made under one that is still to do is left to do with it. Top down, so a
    // pasted outline's lines are read after the line over them.)
    const made = new Map<string, NodeRow>()
    const order = changed.map((_, i) => i).filter((i) => !all[changed[i]!.id])
    const depth = (r: NodeRow): number => (r.parentId !== null && made.has(r.parentId) ? 1 + depth(made.get(r.parentId)!) : 0)
    for (const i of order) made.set(changed[i]!.id, changed[i]!)
    order.sort((a, b) => depth(changed[a]!) - depth(changed[b]!))
    for (const i of order) {
      const r = changed[i]!
      const over = r.parentId === null ? null : made.get(r.parentId) ?? all[r.parentId]
      // (A line at the top of the hour is under nothing there, whatever it is under in its pad.)
      const top = viewed.some((v) => v.id === r.id && v.parentId === null)
      if (r.done || r.deletedAt !== null || (!top && over && !over.done)) continue
      const done = { ...r, done: true, doneAt: r.updatedAt, doing: false }
      changed[i] = done
      made.set(r.id, done)
    }
  }
  for (const id in rows) if (!(id in next)) changed.push(tombstone(all[id]!))
  // (Or the Archive's: a move there is not kept.)
  // An hour's view can leave nothing to write (a move among its lines: it keeps no order).
  if (changed.length === 0) return rows
  const nextAll: Record<string, NodeRow> = { ...all }
  for (const r of changed) nextAll[r.id] = r
  commit(all, nextAll, label, opts.coalesce, false, { changed, viewed, rows, next })
  return get().rows
}

// The same while a few lines are focused: the op sees them at the top level, and its rows go
// back where they live (unscopeFocus). A line it left at the top level is focused with them.
function applyFocused(fn: (rows: Rows, ctx: OpCtx) => Rows, opts: { label?: string; coalesce?: string }): Rows {
  const { rows, all, focused } = get()
  const next = fn(rows, ctx)
  const label = opts.label ?? 'op'
  if (next === rows) {
    log(`op:${label}`, { changed: 0 })
    return rows
  }
  const viewed = changedRows(rows, next)
  const changed = unscopeFocus(all, { rows, roots: focusRoots(all, focused!) }, viewed, next)
  for (const id in rows) if (!(id in next)) changed.push(tombstone(all[id]!))
  const following = get().doing
  if (following) {
    // In the Focus view a line made at the top level, or brought up there, is being done too:
    // that is what keeps it on screen. One that was there and is no longer doing leaves.
    changed.forEach((r, i) => {
      const top = next[r.id]?.parentId === null && rows[r.id]?.parentId !== null
      if (top && !r.doing && !r.done && r.deletedAt === null) changed[i] = { ...r, doing: true }
    })
  } else {
    const tops = focusAfter(next)
    if (tops.length > 0 && (tops.length !== focused!.length || tops.some((id, i) => id !== focused![i]))) set({ focused: tops, zoomId: tops[0]! })
  }
  if (changed.length === 0) return rows
  const nextAll: Record<string, NodeRow> = { ...all }
  for (const r of changed) nextAll[r.id] = r
  commit(all, nextAll, label, opts.coalesce, false, { changed, viewed, rows, next })
  // Nothing of it is left (its last line was archived): the focus is over.
  if (!following && focusShown() && focusRoots(get().all, get().focused!).length === 0) closeFocus()
  return get().rows
}

// The same for an op that spans pads (move to another pad, a new pad, a fresh start): it
// sees and returns the whole table.
// `hold`: the op is a move, and the lines it takes out of their place on screen while they
// are typed in or selected are drawn there until they are let go of (see `holds`).
export function applyAll(fn: (all: Rows, ctx: OpCtx) => Rows, opts: { label?: string; coalesce?: string; hold?: boolean } = {}): Rows {
  const { all } = get()
  const next = fn(all, ctx)
  const label = opts.label ?? 'op'
  if (next === all) {
    log(`op:${label}`, { changed: 0 })
    return all
  }
  const nextAll: Record<string, NodeRow> = { ...next }
  for (const id in all) if (!(id in next)) nextAll[id] = tombstone(all[id]!)
  commit(all, nextAll, label, opts.coalesce, opts.hold)
  return get().all
}

// An op never drops a row, but if one did, storage still has it: write a tombstone.
function tombstone(r: NodeRow): NodeRow {
  const now = clock.tick()
  return { ...r, deletedAt: now, trashed: true, updatedAt: now }
}

// The rows an edit placed somewhere (new, moved, pinned or unpinned, made or unmade a pad,
// archived): the ones whose sibling groups settlePins has to look at. A text edit has none.
function placed(all: Rows, changed: readonly NodeRow[]): string[] {
  const out: string[] = []
  for (const r of changed) {
    const b = all[r.id]
    if (!b || b.parentId !== r.parentId || b.rank !== r.rank || b.pinned !== r.pinned || b.pad !== r.pad || b.deletedAt !== r.deletedAt) out.push(r.id)
  }
  return out
}

// What reads the front of a typed line: a leading emoji into a category, a leading hour into
// a slot. Set by the hours side, which has the categories and the day start; one per `key`.
type Classifier = (all: Rows, ctx: OpCtx, ids: string[]) => Rows
const classifiers = new Map<string, Classifier>()
export function setClassifier(fn: Classifier | null, key = 'emoji') {
  if (fn) classifiers.set(key, fn)
  else classifiers.delete(key)
}

// `from`: what `apply` knows of the edit, so a key typed in a line does not have the whole
// table read over and over (2026-12-14: with 10,000 rows every step below that asked "what
// changed" took a few ms of each key). `changed` is every row of `edited` that is not `all`'s;
// `rows` and `next` are the view the op was given and the one it answered with, and `viewed`
// the rows of `next` that are not `rows`'s.
function commit(all: Rows, edited: Rows, label: string, coalesce?: string, hold = false, from?: { changed: readonly NodeRow[]; viewed: readonly NodeRow[]; rows: Rows; next: Rows }) {
  const { past, padId } = get()
  // The rows that differ from `all`'s, read off `from` while the table is still the one it
  // was made for, and off the two tables once a step below has made another.
  let diffOf: Rows | null = null
  let diffRows: NodeRow[] = []
  const diff = (table: Rows): NodeRow[] => {
    if (table !== diffOf) {
      diffRows = from && table === edited ? from.changed.filter((r) => all[r.id] !== r) : changedRows(all, table)
      diffOf = table
    }
    return diffRows
  }
  // A line that carries a rule from a later build is shown and never changed (core's
  // keepUnread): whatever the op did to one is taken back before anything is made of it.
  // A line's type typed in front of its words ("# ", "- ", "[ ] ", "[x] ") is its type, and
  // out of its words, in the same step (core's kindByPrefix).
  const retyped = diff(edited).filter((r) => r.text !== all[r.id]?.text && typedKind(r.text) !== null).map((r) => r.id)
  if (retyped.length) {
    const kinded = kindByPrefix(edited, ctx, retyped, all)
    if (kinded !== edited) {
      edited = kinded
      from = undefined
    }
  }
  const kept = keepUnread(all, edited, diff(edited))
  if (kept !== edited) {
    edited = kept
    from = undefined
  }
  // Words typed in a line and nothing else: the table keeps its outline (core's sameOutline),
  // so what the steps below and the screens make from the whole table is not made again.
  if (from && from.changed.length > 0 && from.changed.every((r) => wordsOnly(all[r.id], r))) sameOutline(edited, all)
  // Pins stay first in their pad, and only a pad's top-level line stays pinned (pins.ts):
  // a drag or a paste that breaks that is put right in the same step, so one undo takes it back.
  const moved = placed(all, diff(edited))
  let nextAll = moved.length ? settlePins(edited, ctx, moved) : edited
  // Only a sub item has a pad of its own (core's home.ts): one brought to the top level of a
  // place is of that place, in the same step.
  if (moved.length) nextAll = settleHomes(nextAll, ctx, moved)
  // A line typed (or made) with a pad's emoji in front goes to that pad, and one
  // with an hour in front in that hour, in the same step (moveByEmoji in core, handed in from the hours side).
  if (classifiers.size) {
    const typed = diff(nextAll).filter((r) => r.text !== all[r.id]?.text).map((r) => r.id)
    // Twice, so either one can come first: "3pm 💻 call" and "💻 3pm call" both read.
    if (typed.length) {
      const before = nextAll
      for (let pass = 0; pass < 2; pass++) for (const fn of classifiers.values()) nextAll = fn(nextAll, ctx, typed)
      // A pad's emoji moves the line to that pad: it waits for the focus to leave, as a move does.
      if (typed.some((id) => nextAll[id]?.parentId !== before[id]?.parentId)) hold = true
    }
  }
  const dued = diff(nextAll).filter((r) => r.due || all[r.id]?.due).map((r) => r.id)
  // A recurring item's template is out for good at the top level of its pad, or it is no template (repeat.ts).
  // (A line whose hour changed is looked at too: under a template its hours are kept with no day.)
  const houred = diff(nextAll).filter((r) => r.slot !== (all[r.id]?.slot ?? null)).map((r) => r.id)
  if (moved.length || dued.length || houred.length) nextAll = settleRepeats(nextAll, ctx, [...moved, ...dued, ...houred])
  // A recurring item's instance crossed out (or archived): the next one is made now, given
  // to its day, so Today lists it under Upcoming; one undo takes both back (repeat.ts).
  const ended = diff(nextAll).filter((r) => r.origin && (r.done !== (all[r.id]?.done ?? false) || r.deletedAt !== (all[r.id]?.deletedAt ?? null))).map((r) => r.origin!)
  if (ended.length) {
    const { day, start } = dayClock()
    nextAll = spawnUpcoming(nextAll, ctx, day, start, ended, true)
  }
  // A line that came back from a boomerang keeps its dot until it is touched: any edit to
  // the row takes the dot off, in the same step.
  for (const r of diff(nextAll)) {
    if (r.fresh && all[r.id]?.fresh) nextAll = { ...nextAll, [r.id]: { ...r, fresh: false } }
  }
  const now = Date.now()
  const changed = diff(nextAll)
  const merge = coalesce !== undefined && lastCoalesce?.key === coalesce && now - lastCoalesce.at < 1500 && past.length > 0
  lastCoalesce = coalesce !== undefined ? { key: coalesce, at: now } : null
  let entry: HistoryEntry
  if (merge) {
    const last = past.at(-1)!
    entry = { ...last, at: now, after: { ...last.after } }
    for (const r of changed) {
      if (!(r.id in entry.before)) entry.before[r.id] = all[r.id]
      entry.after[r.id] = r
    }
  } else {
    entry = { label, at: now, before: {}, after: {} }
    for (const r of changed) {
      entry.before[r.id] = all[r.id]
      entry.after[r.id] = r
    }
  }
  const newPast = merge ? [...past.slice(0, -1), entry] : [...past.slice(-UNDO_LIMIT + 1), entry]
  if (hold) holdMoved(all, nextAll)
  // Words typed in a line and nothing else: the table keeps its outline (the lists of pads and
  // the counts are not made again), and what is on screen is what the op answered with, so the
  // view is not made again from the whole table either.
  const words = changed.length > 0 && changed.every((r) => wordsOnly(all[r.id], r))
  if (words) sameOutline(nextAll, all)
  const asTyped = words && !hold && from !== undefined && from.rows === get().rows && from.viewed.length === changed.length && sameWords(from.viewed, from.rows, nextAll)
  if (asTyped) {
    // (The Archive's and Later's views are known by the rows they were made with.)
    if (shownArchive && shownArchive.rows === from!.rows) shownArchive = { ...shownArchive, rows: from!.next }
    if (shownLater && shownLater.rows === from!.rows) shownLater = { ...shownLater, rows: from!.next }
    if (shownEverything && shownEverything.rows === from!.rows) shownEverything = { ...shownEverything, rows: from!.next }
    // (An hour's or a day's view, when what is on screen is all of it: the next key's rows are
    // written back through it.)
    const key = shownSlot()
    const was = key !== null ? scopeSlot(all, key) : null
    if (key !== null && was!.rows === from!.rows) keepSlotView(nextAll, key, { ...was!, rows: from!.next })
  }
  if (!asTyped) followDoing(nextAll)
  // A sub-pad on screen as itself can be taken off the lists or out of the pads by the edit
  // (2026-12-31): the Inbox is on screen then, as after a sync that took the open pad away.
  const open = asTyped || padId === null || isScreen(nextAll, nextAll[padId]) ? padId : null
  const shown = asTyped ? from!.next : view(nextAll, open)
  // A line an edit took out of the view (given a day in the Inbox, say) is let go of.
  const { selection, anchorId, focusId, editing, doing } = get()
  const gone = selection.some((id) => !(id in shown))
  // (In the Focus view the line being typed in too: marked done or open, it has left the screen.)
  const left = doing && editing !== null && !(editing.id in shown)
  if (open !== padId) void local.setMeta(PAD_KEY, '').catch(() => {})
  set({ all: nextAll, ...(open !== padId ? { padId: open } : null), rows: shown, past: newPast, future: [], ...(left ? { editing: null } : null), ...(gone ? { selection: selection.filter((id) => id in shown), anchorId: anchorId && anchorId in shown ? anchorId : null, focusId: focusId && focusId in shown ? focusId : null } : null) })
  log(`op:${label}`, {
    changed: changed.map((r) => ({ before: rowBrief(all[r.id]), after: rowBrief(nextAll[r.id]) })),
    merged: merge,
    undoDepth: newPast.length,
  })
  persist(all, nextAll, from && nextAll === edited ? changed : undefined)
}

// Whether the rows a view changed are, word for word, the rows the table now has for them.
// (And in the view too they differ from what was on screen by their words alone: a move among
// the lines of a pad's bottom sections changes the view and leaves the table as it was.)
function sameWords(viewed: readonly NodeRow[], before: Rows, table: Rows): boolean {
  return viewed.every((v) => wordsOnly(before[v.id], v) && table[v.id] !== undefined && table[v.id]!.text === v.text && table[v.id]!.updatedAt === v.updatedAt)
}

// The lines under the hand that a move just gave another parent, in a pad shown as itself:
// each is held at the place it is drawn at now.
function holdMoved(all: Rows, nextAll: Rows) {
  const s = get()
  if (s.load !== 'ready' || s.zoomId !== null || s.slotId !== null || s.dayId !== null || s.archive || s.later || s.everything || sortMode) return
  if (holdsPad !== s.padId) holds = new Map()
  holdsPad = s.padId
  for (const id of s.editing ? [...s.selection, s.editing.id] : s.selection) {
    const at = s.rows[id]
    const now = nextAll[id]
    if (!at || !now || now.deletedAt !== null || (now.pad && now.parentId === null) || all[id]?.parentId === now.parentId) continue
    const was = holds.get(id)
    holds.set(id, { parentId: was?.parentId ?? at.parentId, rank: was?.rank ?? at.rank, to: now.parentId })
  }
}

// Idempotent: StrictMode runs effects twice in dev, and two early callers must never both
// decide the pad is empty and each create "the first line".
let loading: Promise<void> | null = null
export function loadPad(): Promise<void> {
  return (loading ??= loadPadOnce().finally(() => {
    loading = null
  }))
}

async function loadPadOnce() {
  try {
    const list = await local.getAll()
    const rows: Record<string, NodeRow> = {}
    const upgraded: NodeRow[] = []
    for (const raw of list) {
      const r = normalizeRow(raw)
      if (!sameRow(r, raw)) upgraded.push(r)
      rows[r.id] = r
      clock.observe(r.updatedAt)
    }
    // Rows from an older build get their missing columns written back. Not as rows to push
    // (they were until 2026-12-24): the stamp is the one the server has, so it would drop the
    // write, and a row that waits to be pushed is one the pull will not repair. A build that
    // learns a column is the build that reads everything again (PULL_EPOCH), and with every
    // row dirty that re-read took nothing. A row that was already waiting still is.
    if (upgraded.length) await local.upsertMany(upgraded, { dirty: false })
    // A device that stored a loop before it could be told (it froze there) opens without it.
    let state: Rows = unlooped(rows)
    if (state !== rows) await local.upsertMany(changedRows(rows, state), { dirty: true })
    const live = Object.values(rows).some((r) => r.deletedAt === null)
    if (!live) {
      // First visit on this device: a welcome pad. Its rows are remembered with their
      // stamps so sync can drop the untouched ones if a real pad arrives from the account.
      const res = seedSample(rows, ctx, { day: dayClock().day, now: new Date() })
      state = res.rows
      await local.upsertMany(changedRows(rows, state), { dirty: true })
      seed = Object.fromEntries(res.ids.map((id) => [id, state[id]!.updatedAt]))
      firstRun = true
      await local.setMeta(SEED_KEY, JSON.stringify(seed))
      log('seed', { n: res.ids.length })
    } else {
      seed = readSeed(await local.getMeta(SEED_KEY))
      firstRun = false
    }
    // Reopen the pad this device had open, if it still exists; else the Inbox (the root).
    const remembered = await local.getMeta(PAD_KEY)
    const padId = remembered && isScreen(state, state[remembered]) ? remembered : null
    sortMode = false
    const archivedShown = (await local.getMeta(ARCHIVED_KEY)) !== '0'
    // (A device that never set Today's own starts from the one it had for both.)
    const dayStored = await local.getMeta(DAY_ARCHIVED_KEY)
    const dayArchivedShown = dayStored === '1' || dayStored === '0' ? dayStored === '1' : archivedShown
    todayTab = false
    set({ all: state, archivedShown, dayArchivedShown, rows: padView(state, padId), padId, dayId: null, partId: null, load: 'ready' })
    settleFixed()
    adoptLegacyCounts()
  } catch (e) {
    // Keep working in memory so the pad is still usable; the banner says edits won't stick.
    local = createMemoryStore()
    const res = insertAt({}, ctx, { parentId: null, afterId: null }, '')
    set({ all: res.rows, rows: scopePad(res.rows, null), padId: null, load: 'ready', storageError: `Local storage is unavailable (${(e as Error).message}). Edits will be lost when you close this tab.` })
    settleFixed()
  }
}

// Keep Today and Later there once each and no pad named Inbox beside the root (see
// settleFixedPads in core), and pins first in their pads (settlePins: a line another device
// added at the top lands under them), and no row a section divider (retireDividers: the type
// is retired, and a build from before can still send one). Run after load and after every sync merge, never inside an op,
// and left out of the undo history: undoing it would only bring back a duplicate. If the pad
// shown was folded away, the Inbox (the root) opens.
export function settleFixed() {
  const { all, padId, load } = get()
  if (load !== 'ready') return
  const next = settleRepeats(settleHomes(settlePins(settleFixedPads(retireDividers(all, ctx), ctx, dayClock().day), ctx), ctx), ctx)
  refreshDay()
  if (next === all) return afterSettle?.()
  log('pad:settle', { changed: changedRows(all, next).length })
  const shown = padId === null || isScreen(next, next[padId]) ? padId : null
  set({ all: next, padId: shown, rows: view(next, shown) })
  if (shown !== padId) void local.setMeta(PAD_KEY, '').catch(() => {})
  persist(all, next)
  afterSettle?.()
}

// A change to the table that is the app's own doing, not an edit (a boomerang coming back
// when its day starts): written and synced like settleFixed's, and left out of undo.
export function applyQuiet(fn: (all: Rows, ctx: OpCtx) => Rows, label: string): boolean {
  const { all, padId, load } = get()
  if (load !== 'ready') return false
  const next = fn(all, ctx)
  if (next === all) return false
  log(label, { changed: changedRows(all, next).map((r) => rowBrief(r)) })
  set({ all: next, rows: view(next, padId) })
  persist(all, next)
  return true
}

// Called after every settleFixed (after load and after each sync merge), whether or not it
// changed anything: boomerang.ts hangs its delivery here so the store never imports it.
let afterSettle: (() => void) | null = null
export function setAfterSettle(fn: (() => void) | null) {
  afterSettle = fn
}

// The pads this device hid the count of before the choice synced (kept in its prefs until
// 2026-11-25) become `countHidden` on their rows, once. Like settleFixed, left out of undo.
function adoptLegacyCounts() {
  const ids = takeLegacyHiddenCounts()
  const { all, padId } = get()
  let next = all
  for (const id of ids) {
    const r = next[id]
    if (isPadNode(r) && !r.countHidden) next = { ...next, [id]: { ...r, countHidden: true, updatedAt: clock.tick() } }
  }
  if (next === all) return
  log('pad:adopt-counts', { changed: changedRows(all, next).length })
  set({ all: next, rows: view(next, padId) })
  persist(all, next)
}

// Show another pad. Selection and editing belong to the pad they were in, so they clear.
// The choice is remembered per device. Returns false when the pad does not exist.
export function openPad(padId: PadId): boolean {
  const { all } = get()
  if (padId !== null && !isScreen(all, all[padId])) return false
  log('pad:open', { padId: padId?.slice(0, 8) ?? 'main' })
  todayTab = false
  set({ padId, zoomId: null, slotId: null, dayId: null, partId: null, archive: false, later: false, everything: false, rows: padView(all, padId), editing: null, selection: [], anchorId: null, focusId: null })
  void local.setMeta(PAD_KEY, padId ?? '').catch(() => {})
  return true
}

// Show Today in place of the pad: every line given to the day Hours is in, from every pad,
// its own lines first and the ones with an hour under them (core/schedule.ts). It is a view
// like an open hour, and the pad's own commands edit it: a line typed there is a line of
// the Inbox given to the day. The pad that was open stays the one under it.
// It is Hours' Today screen since 2026-12-04 (a tab of the Pads side until then): that
// screen asks for it and gives it back (closeToday), and the apps follow a call from anywhere
// else (a search hit, a widget) to Hours. So it is not remembered: the app opens on a pad.
// TODAY_TAB is what PAD_KEY held for it before; a device that still has it opens the Inbox.
export const TODAY_TAB = '@today'
export function openToday() {
  const { all, padId } = get()
  if (todayTab && todayShown()) return
  log('pad:open', { padId: 'today' })
  todayTab = true
  // (The day and nothing after it: the later days and the templates are Later's, its tab.)
  const dayId = dayKeyNow('today')
  set({ dayId, partId: null, zoomId: null, slotId: null, archive: false, later: false, everything: false, rows: view(all, padId, null, null, dayId, false, false, false), editing: null, selection: [], anchorId: null, focusId: null })
}
// Back to the pad that was under it.
export function closeToday() {
  const { all, padId, dayId, partId } = get()
  todayTab = false
  if (dayId === null || partId !== null) return
  log('pad:close', { padId: 'today' })
  set({ dayId: null, zoomId: null, slotId: null, rows: view(all, padId, null, null, null), editing: null, selection: [], anchorId: null, focusId: null })
}

// A day's view folds its sections away one by one (core/schedule.ts). The rows on screen in
// order, without the ones a folded section hides: what the keys, the selection and the
// drawing go by. Any other view has nothing folded.
// A line under the hand (typed in, or selected) stays on screen with what is under it until
// it is let go of, the way the Inbox keeps a line that was just given a day: `held` is those
// lines' top-level ones. Folding a section by hand lets go first (letGoOfFolded).
type Folds = Pick<PadState, 'rows' | 'zoomId' | 'slotId' | 'dayId' | 'folded' | 'editing' | 'selection' | 'padId' | 'archive' | 'later' | 'laterTurned' | 'everything' | 'everythingFolded'>
function held(s: Folds): Set<string> {
  const out = new Set<string>()
  for (const id of s.editing ? [s.editing.id, ...s.selection] : s.selection) {
    let r = s.rows[id]
    for (let n = 0; r && r.parentId !== null && n < 1000; n++) r = s.rows[r.parentId]
    if (r) out.add(r.id)
  }
  return out
}
// Later's tab as it is drawn (core's laterSections): null when Later is not on screen as itself.
function laterDrawn(s: Folds, hold: boolean) {
  const view = laterOnScreen(s)
  if (!view) return null
  return laterSections(flatten(buildIndex(s.rows), true), view.groups, view.extra, s.folded, new Set(s.laterTurned), hold ? held(s) : null)
}
// All Items as it is drawn (core's groupSections): null when it is not on screen as itself.
function everythingDrawn(s: Folds, hold: boolean) {
  const view = everythingOnScreen(s)
  if (!view) return null
  return groupSections(flatten(buildIndex(s.rows), true), s.rows, view.groups, new Set(s.everythingFolded), hold ? held(s) : null)
}
export function unfoldedIds(s: Folds = get(), hold = true): string[] {
  const later = s.zoomId === null && s.slotId === null && s.dayId === null ? laterDrawn(s, hold) : null
  if (later) return later.shown.map((r) => r.id)
  const every = everythingDrawn(s, hold)
  if (every) return every.shown.map((r) => r.id)
  const flat = flatten(buildIndex(s.rows), true)
  if (s.zoomId !== null || s.slotId !== null || s.folded.length === 0) return flat.map((r) => r.id)
  if (s.dayId === null) {
    // (The Inbox's bottom section folds the same way.)
    const down = underSections(s)
    return down ? shelfSections(flat, down, s.folded, hold ? held(s) : null).shown.map((r) => r.id) : flat.map((r) => r.id)
  }
  return daySections(flat, s.rows, s.dayId, s.folded, hold ? held(s) : null).shown.map((r) => r.id)
}
// The headings of the day on screen, by the row each is drawn before (null: after the last
// row); null when what is on screen is not a day as itself.
export function dayHeads(s: Folds = get()): Map<string | null, SectionHead[]> | null {
  if (s.zoomId !== null || s.slotId !== null) return null
  if (s.dayId === null) {
    // Later's tab: its groups, and Recurring.
    const later = laterDrawn(s, true)
    if (later) return later.heads
    // All Items: a heading for each pad.
    const every = everythingDrawn(s, true)
    if (every) return every.heads
    // The Inbox as itself: the heading of its bottom section, when it has one.
    const down = underSections(s)
    return down ? shelfSections(flatten(buildIndex(s.rows), true), down, s.folded, held(s)).heads : null
  }
  return daySections(flatten(buildIndex(s.rows), true), s.rows, s.dayId, s.folded, held(s)).heads
}
// A section folded by hand takes its lines off the screen, the one under the hand too: it is let go of.
function letGoOfFolded() {
  const s = get()
  if (s.editing === null && s.selection.length === 0) return
  if (!laterOnScreen(s) && !everythingOnScreen(s) && ((s.dayId === null && !underSections(s)) || s.folded.length === 0)) return
  const seen = new Set(unfoldedIds(s, false))
  const live = (id: string | null) => (id !== null && seen.has(id) ? id : null)
  if ((s.editing === null || seen.has(s.editing.id)) && s.selection.every((id) => seen.has(id))) return
  set({ selection: s.selection.filter((id) => seen.has(id)), anchorId: live(s.anchorId), focusId: live(s.focusId), editing: s.editing && seen.has(s.editing.id) ? s.editing : null })
}
// Fold one of Later's groups away, or open it (no `on`: the other way round).
export function cmdFoldLater(group: string, on: boolean = !laterFolded(group, new Set(get().laterTurned))) {
  const was = get().laterTurned
  if (laterFolded(group, new Set(was)) === on) return
  log('later:fold', { group, on })
  set({ laterTurned: was.includes(group) ? was.filter((g) => g !== group) : [...was, group] })
  letGoOfFolded()
}
// Fold one of All Items' pads away, or open it (no `on`: the other way round).
export function cmdFoldEverything(group: string, on: boolean = !get().everythingFolded.includes(group)) {
  const was = get().everythingFolded
  if (was.includes(group) === on) return
  log('everything:fold', { on })
  set({ everythingFolded: on ? [...was, group] : was.filter((g) => g !== group) })
  letGoOfFolded()
}
// Which sections are folded follows the account: the hours side keeps it as one of its
// settings, hands the saved list in (adoptFolded: at open, and when a sync brings another
// device's) and is told of a change made here (setFoldSaver).
let saveFolded: ((folded: readonly DaySection[]) => void) | null = null
export function setFoldSaver(fn: ((folded: readonly DaySection[]) => void) | null) {
  saveFolded = fn
}
export function adoptFolded(folded: readonly DaySection[]) {
  if (formatFolded(folded) === formatFolded(get().folded)) return
  set({ folded: [...folded] })
  letGoOfFolded()
}
// Fold a section of the day's view away, or open it (no `on`: the other way round).
export function cmdFoldSection(section: DaySection, on: boolean = !get().folded.includes(section)) {
  const was = get().folded
  if (was.includes(section) === on) return
  const folded = on ? [...was, section] : was.filter((x) => x !== section)
  log('section:fold', { section, on })
  set({ folded })
  letGoOfFolded()
  saveFolded?.(folded)
}
// A jump to a line of the day's view (a search hit) opens the section it is in.
export function unfoldFor(id: string) {
  const { rows, dayId } = get()
  const day = parseDayKey(dayId)
  let r = rows[id]
  for (let n = 0; r && r.parentId !== null && n < 1000; n++) r = rows[r.parentId]
  if (!day) {
    // (In Later: the line's group.)
    const group = r && laterOnScreen()?.groups.get(r.id)
    if (group !== undefined && group !== '') return cmdFoldLater(group, false)
    const pad = r && everythingOnScreen()?.groups.get(r.id)
    if (pad !== undefined) return cmdFoldEverything(pad, false)
    const sec = r && underSections(get())?.get(r.id)
    if (sec) cmdFoldSection(sec, false)
    return
  }
  const section = daySection(r, day)
  if (section) cmdFoldSection(section, false)
}

// A heading of the view on screen, as a drop names it: a section of the day, or one of
// Later's groups (NOW, or a day). `headKey` is the same in one word, for an element or a key.
export interface SectionRef {
  section: DaySection
  group?: string
}
export function headKey(h: SectionRef): string {
  return h.group === undefined ? h.section : `group:${h.group}`
}
export function parseHeadKey(key: string): SectionRef {
  return key.startsWith('group:') ? { section: 'away', group: key.slice(6) } : { section: key as DaySection }
}
// The top of a section of Today or of Later, for a line made there (the floating + dropped
// under its heading; Kevin, 2026-12-11): where it goes, over the section's first line
// whether the section is folded or not, and the when it takes, which is the section's. In
// Today that is the first line's: its hour, the night, the day it was left over from. In
// Later it is the group's day. null when the view on screen has no such section (Later's
// Now is the exception: with nothing in it yet, its top is over the first group there is).
export function sectionTop(into: SectionRef, s: PadState = get()): { placement: Placement; when: When | null } | null {
  if (s.zoomId !== null || s.slotId !== null) return null
  const tops = childrenOf(buildIndex(s.rows), null)
  const before = (first: NodeRow | undefined): Placement => {
    const at = first ? tops.indexOf(first) : tops.length
    return { parentId: null, afterId: tops[at - 1]?.id ?? null }
  }
  const day = parseDayKey(s.dayId)
  if (day) {
    if (into.group !== undefined) return null
    const first = tops.find((r) => daySection(r, day) === into.section)
    if (!first) return null
    return { placement: before(first), when: first.slot && !first.repeat ? { slot: first.slot } : null }
  }
  const view = laterOnScreen(s)
  if (!view) return null
  if (into.group === undefined) {
    const first = tops.find((r) => view.extra.get(r.id) === into.section)
    return first ? { placement: before(first), when: null } : null
  }
  const today = dayClock().day
  const first = tops.find((r) => view.groups.get(r.id) === into.group)
  if (first) return { placement: before(first), when: { due: into.group === NOW ? today : into.group } }
  if (into.group !== NOW) return null
  return { placement: before(tops.find((r) => view.groups.has(r.id) || view.extra.get(r.id) === 'recurring')), when: { due: today } }
}

// The day moved on (its start passed, or the setting changed): the day on screen follows.
export function refreshDay() {
  const { dayId, partId, all, padId, load } = get()
  if (load !== 'ready') return
  const now = dayKeyNow()
  const moved = now !== lastDay
  lastDay = now
  if (dayId === null) {
    // The Inbox leaves out what the day holds, and Later's Now takes the day's lines: they follow the day too.
    if (moved && (padId === null || get().later)) set({ rows: view(all, padId) })
    return
  }
  const next = dayKeyNow(partId ?? 'today')
  if (next !== dayId) set({ dayId: next, rows: view(all, padId, undefined, undefined, next) })
}

// Show the Archive in place of the pad: every archived line, the newest archive first
// (scopeArchive in core). It is a tab of the Pads side, like Today: the pad's own editor
// draws it and its commands edit the lines, which stay archived and stay where they are.
// A line leaves it by being moved to a pad or given a day (unarchiveTo). Opening a pad,
// Today or Later ends it. Not remembered: the app opens on a pad.
export function openArchive() {
  const { all, padId } = get()
  if (archiveShown()) return
  log('pad:open', { padId: 'archive' })
  todayTab = false
  set({ archive: true, later: false, everything: false, archiveOlder: false, editing: null, selection: [], anchorId: null, focusId: null, zoomId: null, slotId: null, dayId: null, partId: null })
  set({ rows: view(all, padId, null, null, null, true, false) })
}

// Show Later in place of the pad: every line with a reminder, from every pad, Now first and
// then the days ahead (scopeLater in core). A fixed tab of the Pads side, after the Inbox:
// the pad's own editor draws it and its commands edit the lines, which stay in their pads.
// Opening a pad, Today or the Archive ends it. Not remembered: the app opens on a pad.
// `part` is which of its two tabs (Kevin, 2026-12-11): Remind, the lines with a reminder, or
// Future, the lines given to a later day and the recurring items.
export function openLater(part: LaterPart = 'remind') {
  const { all, padId } = get()
  if (laterShown() && get().laterPart === part) return
  log('pad:open', { padId: part })
  todayTab = false
  set({ later: true, laterPart: part, archive: false, everything: false, editing: null, selection: [], anchorId: null, focusId: null, zoomId: null, slotId: null, dayId: null, partId: null })
  set({ rows: view(all, padId, null, null, null, false, true) })
}
// Show All Items in place of the pad (Kevin, 2026-12-24): every line of every pad under its
// pad's heading (scopeEverything in core). An entry of the list of pads, like the Archive: the
// pad's own editor draws it and its commands edit the lines, which stay in their pads.
// Opening a pad, Today, Later or the Archive ends it. Not remembered: the app opens on a pad.
export function openEverything() {
  const { all, padId } = get()
  if (everythingShown()) return
  log('pad:open', { padId: 'everything' })
  todayTab = false
  set({ everything: true, later: false, archive: false, editing: null, selection: [], anchorId: null, focusId: null, zoomId: null, slotId: null, dayId: null, partId: null })
  set({ rows: view(all, padId, null, null, null, false, false, true) })
}
// Back from Later to the pad that was under it (Later is a tab of the Today screen, which
// asks for it and gives it back).
export function closeLater() {
  if (!get().later) return
  log('pad:close', { padId: 'later' })
  set({ later: false, editing: null, selection: [], anchorId: null, focusId: null })
  set({ rows: view(get().all, get().padId) })
}
// The archives from before the first 30 days too (or not).
export function setArchiveOlder(on: boolean) {
  if (on === get().archiveOlder) return
  set({ archiveOlder: on })
  if (archiveShown()) set({ rows: view(get().all, get().padId) })
}

// Show the lines under one line as if it were a pad (null: back to the pad). Editing and
// selection belong to what was shown, so they clear. The pad that is open stays the same.
export function zoomTo(id: string | null) {
  const { all, padId } = get()
  const zoomId = id !== null && isLive(all[id]) ? id : null
  set({ focused: null })
  // (A card closed over the Focus view: the lines being done are on screen again.)
  if (zoomId === null && get().doing) {
    set({ zoomId: null })
    followDoing(all)
  }
  const at = zoomId === null && get().doing ? get().zoomId : zoomId
  set({ zoomId: at, slotId: null, rows: view(all, padId, at, null), editing: null, selection: [], anchorId: null, focusId: null })
}

// Whether a few lines are focused: on screen alone, with what is under them.
export function focusShown(s: Pick<PadState, 'focused' | 'zoomId'> = get()): boolean {
  return s.focused !== null && s.zoomId !== null && s.focused[0] === s.zoomId
}
// Focus on these lines (the ones under another of them come along with it): they are shown
// alone, at the top level, each with its sub items, and the pad's own commands edit them.
// It stands over whatever was on screen, as a zoom does: an open hour ends, and its screen
// takes the view back when the focus is over. The line being typed in keeps the caret when
// it is one of them. Returns false when none of the lines is there.
export function openFocus(ids: readonly string[]): boolean {
  const { all, padId, editing } = get()
  const focused = focusRoots(all, ids)
  if (focused.length === 0) return false
  log('focus:open', { n: focused.length })
  // (From the Focus view this narrows it: the view asks for its lines again when this ends.)
  set({ doing: false, focused, zoomId: focused[0]!, slotId: null })
  const rows = view(all, padId, focused[0]!, null)
  set({ rows, editing: editing && editing.id in rows ? { ...editing, rev: editing.rev + 1 } : null, selection: [], anchorId: null, focusId: null })
  return true
}
// Leave the focus: back to what it stood over (the pad, a day, Later, the Archive). The line
// being typed in keeps the caret when it is on screen there too.
export function closeFocus() {
  // (The Focus view's lines are its own to give back: closeDoing.)
  if (get().focused === null || get().doing) return
  const on = focusShown()
  set({ focused: null })
  if (!on) return
  log('focus:close')
  const { all, padId, editing } = get()
  set({ zoomId: null })
  const rows = view(all, padId, null, null)
  set({ rows, editing: editing && editing.id in rows ? { ...editing, rev: editing.rev + 1 } : null, selection: [], anchorId: null, focusId: null })
}

// The Focus view (Kevin, 2026-12-23): every line being done, from any pad, each a focused
// line with what is under it. The focus follows them while this is on: a line marked doing
// anywhere joins, and one crossed out or opened again leaves. With none, nothing is focused
// and the screen says so. Not while a card is zoomed into over the view: zoomTo asks again.
function followDoing(all: Rows) {
  const s = get()
  if (!s.doing || (s.zoomId !== null && !focusShown(s))) return
  const focused = doingRoots(all)
  if (focused.length === (s.focused?.length ?? 0) && focused.every((id, i) => id === s.focused![i]) && (s.zoomId ?? undefined) === focused[0]) return
  set({ focused: focused.length > 0 ? focused : null, zoomId: focused[0] ?? null })
  // The last one left: nothing is on screen to be typed in or selected (the rows are the pad's again, undrawn).
  if (focused.length === 0) set({ editing: null, selection: [], anchorId: null, focusId: null })
}
// Whether the lines being done are what is on screen, or would be if there were any.
export function doingShown(s: Pick<PadState, 'doing' | 'focused' | 'zoomId'> = get()): boolean {
  return s.doing && (s.zoomId === null || focusShown(s))
}
export function openDoing() {
  const { all, padId } = get()
  log('doing:open')
  set({ doing: true, focused: null, zoomId: null, slotId: null })
  followDoing(all)
  set({ rows: view(all, padId, get().zoomId, null), editing: null, selection: [], anchorId: null, focusId: null })
}
// Leave it: back to what it stood over.
export function closeDoing() {
  if (!get().doing) return
  const on = focusShown()
  set({ doing: false, focused: null })
  log('doing:close')
  if (!on) return
  const { all, padId } = get()
  set({ zoomId: null })
  set({ rows: view(all, padId, null, null), editing: null, selection: [], anchorId: null, focusId: null })
}

// Show one hour's lines as if the hour were a pad (null: back to the pad): the lines put in
// it, from whichever pads, each with what is under it. The pad's own commands then edit
// them. `slot` is one hour, 'YYYY-MM-DDTHH'; a run of hours is not a view. Editing and
// selection belong to what was shown, so they clear, and a zoom ends. The pad that is open
// stays the same. Returns false for a slot that is not one hour.
export function openSlot(slot: string | null): boolean {
  const { all, padId } = get()
  if (slot !== null && parseSlot(slot)?.hours !== 1) return false
  if (slot === get().slotId) return true
  log('slot:open', { slot: slot ?? 'none' })
  set({ slotId: slot, zoomId: null, rows: view(all, padId, null, slot), editing: null, selection: [], anchorId: null, focusId: null })
  return true
}
export const closeSlot = () => void openSlot(null)

// Show one of Today's two sections as a pad of its own (null: back to what was shown):
// 'own' is its own lines, pins included; 'scheduled' its lines with an hour. Hours' focus
// screen opens them ("Unscheduled", "Schedule"). The pad's own commands edit them. An open
// hour and a zoom end; the pad that is open in the Pads tab stays the same.
export function openPart(part: TodayPart | null) {
  const { all, padId } = get()
  if (part === get().partId && get().slotId === null && get().zoomId === null) return
  log('part:open', { part: part ?? 'none' })
  // Back to the whole day when the Today tab is what was under it, else to the pad.
  const dayId = part !== null ? dayKeyNow(part) : todayTab ? dayKeyNow('today') : null
  set({ dayId, partId: part, zoomId: null, slotId: null, rows: view(all, padId, null, null, dayId), editing: null, selection: [], anchorId: null, focusId: null })
}
export const closePart = () => void openPart(null)

// Ask the pad on screen to scroll to a row. The apps watch `reveal` and do the scrolling.
export function revealRow(id: string) {
  set({ reveal: { id, n: (get().reveal?.n ?? 0) + 1 } })
}
// The same for a line an edit moved (a dedent puts it under its old siblings): the apps
// scroll only when it ended off screen, to the middle, with no flash.
export function keepInView(id: string) {
  set({ reveal: { id, n: (get().reveal?.n ?? 0) + 1, soft: true } })
}

// Rows shown as `rows` again after `all` changed from outside an op (a sync merge).
export function setAll(all: Rows, extra: Partial<PadState> = {}) {
  const { padId } = get()
  // The open pad may have been deleted on another device: fall back to the Inbox.
  const stillThere = padId === null || isScreen(all, all[padId])
  const nextPad = stillThere ? padId : null
  // The same for a zoomed line (an undo can take a new item away while its card is open).
  // The focused lines that are still there stay focused; with none left the focus is over.
  if (get().doing) followDoing(all)
  else if (focusShown()) {
    const focused = focusRoots(all, get().focused!)
    set({ focused: focused.length > 0 ? focused : null, zoomId: focused[0] ?? null })
  }
  const zoomId = get().zoomId !== null && isLive(all[get().zoomId!]) ? get().zoomId : null
  set({ all, padId: nextPad, zoomId, rows: view(all, nextPad, zoomId), ...extra })
  if (!stillThere) void local.setMeta(PAD_KEY, '').catch(() => {})
}

// Whether the pad on screen is Today as itself (not a line zoomed into, not an open hour):
// the view that has the Scheduled section.
// Whether what is on screen is the Today screen's to draw: the whole day, or Later, its
// other tab since 2026-12-10. The apps go to the Today mode when this turns true.
export function todayScreenShown(s: Pick<PadState, 'zoomId' | 'slotId' | 'dayId' | 'partId' | 'later'> = get()): boolean {
  return todayShown(s) || laterShown(s)
}
export function todayShown(s: Pick<PadState, 'zoomId' | 'slotId' | 'dayId' | 'partId'> = get()): boolean {
  return s.zoomId === null && s.slotId === null && s.dayId !== null && s.partId === null
}

// Whether the day's own lines are on screen as themselves: the whole day (the Today tab) or
// its own part (Hours' Unscheduled). Those are the views with the Leftovers section (the late lines, 'stale').
export function dayOwnShown(s: Pick<PadState, 'zoomId' | 'slotId' | 'dayId' | 'partId'> = get()): boolean {
  return s.zoomId === null && s.slotId === null && s.dayId !== null && (s.partId === null || s.partId === 'own')
}

// The last of the shown pad's own top-level lines: in Today, above the Scheduled section.
// "At the end of the pad" means after this one, or a new line there would join an hour.
export function lastOwn(rows: Rows): NodeRow | undefined {
  // (In a day, above every section, Leftovers too: a line added at the end is the day's, not a
  // late one's neighbor.)
  const day = parseDayKey(shownSlot())
  const own = (r: NodeRow) => { const p = dayPlace(r, day!); return p?.part === 'own' && p.late === 0 }
  // (In a pad, above its bottom sections.)
  const down = day === null ? inboxShelf() : null
  return childrenOf(buildIndex(rows), null).filter((r) => (day === null ? !down?.has(r.id) : own(r))).at(-1)
}

// Multi-line paste or the Import dialog: lines land after `afterId` at its depth, or at the
// top/bottom of the pad. Returns the ids created.
export function importOutline(text: string, where: { afterId: string } | { parentId: string | null; afterId: string | null } | 'top' | 'bottom'): string[] {
  const lines = parseOutline(text)
  if (lines.length === 0) return []
  let ids: string[] = []
  apply((rows, ctx) => {
    const index = buildIndex(rows)
    let placement
    if (where === 'top') placement = { parentId: null, afterId: null }
    else if (where === 'bottom') placement = { parentId: null, afterId: lastOwn(rows)?.id ?? null }
    else if ('parentId' in where) placement = where
    else placement = { parentId: index.parentOf.get(where.afterId) ?? null, afterId: where.afterId }
    const res = insertOutline(rows, ctx, lines, placement)
    ids = res.ids
    return res.rows
  }, { label: 'importOutline' })
  return ids
}

export function dismissStorageError() {
  set({ storageError: null })
}
