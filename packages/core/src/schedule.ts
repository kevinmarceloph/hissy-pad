// Today is a view (Kevin, 2026-11-29; a pad until then): every line given to the day, from
// every pad, as slot.ts makes it (scopeSlot with a day key). First the day's own lines, with
// no heading; then, each with a heading that folds: Hourly Items (the lines with an hour in
// the day, earliest first; one list with the day's own for a few hours of 2026-12-10, and
// Hourly Schedule before), Tonight (the lines given to the day's night), Leftovers (Stale
// until 2026-12-10: the day's own lines that are late, given to an earlier day, or to hours
// of one, and still open), Future Dates and Recurring. Within the day's own lines, an hour's and the night's, the order is the view's
// own, kept on each line as `slotRank` (slot.ts).
import type { NodeRow, Rows } from './types'
import { byOutline, isBlank, compareSiblings, type FlatRow } from './tree'
import { ranksBetween } from './rank'
import { NOW, isAway } from './boomerang'
import { addDays, dayKey, dayPlace, daySlot, onRepeatDay, parseDayKey, scopeSlot, slotHours, slotKey, type DayKey, type DayPart } from './slot'

export type TodayPart = DayPart

// Where the section's heading goes in the day's view: the id of the first top-level row
// with an hour in the day, or null. `flat` is the rows as drawn, `key` the day's key.
export function scheduleHead(flat: readonly Pick<FlatRow, 'id' | 'depth'>[], rows: Rows, key: string | null): string | null {
  const day = parseDayKey(key)
  if (!day) return null
  for (const f of flat) if (f.depth === 0 && dayPlace(rows[f.id], day)?.part === 'scheduled') return f.id
  return null
}

// Where the Stale heading goes: the first top-level row of the day's own that is late. In the
// whole day and in its own part (Unscheduled), not in the part with hours.
export function staleHead(flat: readonly Pick<FlatRow, 'id' | 'depth'>[], rows: Rows, key: string | null): string | null {
  const day = parseDayKey(key)
  if (!day || day.part === 'scheduled' || day.part === 'upcoming') return null
  for (const f of flat) {
    if (f.depth !== 0) continue
    const p = dayPlace(rows[f.id], day)
    if (p?.part === 'own' && p.late > 0) return f.id
  }
  return null
}

// Where the heading of what is to come goes: the first top-level row given to a later day.
export function upcomingHead(flat: readonly Pick<FlatRow, 'id' | 'depth'>[], rows: Rows, key: string | null): string | null {
  const day = parseDayKey(key)
  if (!day) return null
  for (const f of flat) if (f.depth === 0 && dayPlace(rows[f.id], day)?.part === 'upcoming') return f.id
  return null
}

// Where the Recurring heading goes: the first top-level row that is a template. They come
// last in the whole day and in its part with hours.
export function recurringHead(flat: readonly Pick<FlatRow, 'id' | 'depth'>[], rows: Rows, key: string | null): string | null {
  const day = parseDayKey(key)
  if (!day) return null
  for (const f of flat) if (f.depth === 0 && dayPlace(rows[f.id], day)?.part === 'recurring') return f.id
  return null
}

// Whether a top-level row of the day's view is under one of its headings (it has an hour in
// the day, or is to come): not one of the day's own.
export function isScheduled(r: NodeRow | undefined, key: string | null): boolean {
  const day = parseDayKey(key)
  const part = day ? dayPlace(r, day)?.part : undefined
  return part === 'scheduled' || part === 'tonight' || part === 'upcoming' || part === 'recurring'
}

// The Inbox leaves out what Today holds (Kevin, 2026-11-30: anything scheduled is hidden
// from the Inbox): its top-level lines that are in the day's view, each with what is under
// it. The templates of the recurring items go the same way: their section is Today's
// (Kevin, 2026-12-01). The rows stay the Inbox's; they are only not drawn there. `keep` is the lines that
// stay whatever their slot: the one being typed in (an hour typed at its front would take
// it away) and the ones selected (a line marked doing, or given an hour, stays under the
// hand until it is let go of).
export function hideScheduled(rows: Rows, key: string, keep: string | null | ReadonlySet<string> = null): Rows {
  const day = parseDayKey(key)
  if (!day) return rows
  const kept = (id: string) => (typeof keep === 'string' ? id === keep : keep !== null && keep.has(id))
  const gone = new Set<string>()
  for (const id in rows) {
    const r = rows[id]!
    if (r.parentId === null && !kept(id) && dayPlace(r, day) !== null) gone.add(id)
  }
  if (gone.size === 0) return rows
  const out: Record<string, NodeRow> = {}
  const under = (r: NodeRow): boolean => {
    let cur: NodeRow | undefined = r
    for (let n = 0; cur && n < 1000; n++) {
      if (gone.has(cur.id)) return true
      cur = cur.parentId === null ? undefined : rows[cur.parentId]
    }
    return false
  }
  for (const id in rows) if (!under(rows[id]!)) out[id] = rows[id]!
  return out
}

// How many of the day's own lines are waiting: its top-level lines with no hour in the day,
// open, with something to read. Pins are not counted (they are kept, not waiting), nor
// dividers. `key` is the day's key, with or without a part.
export function unscheduledCount(all: Rows, key: string): number {
  const day = parseDayKey(key)
  if (!day) return 0
  const { rows, archived } = scopeSlot(all, dayKey(day.day, day.start, 'own'))
  let n = 0
  for (const id in rows) {
    const r = rows[id]!
    if (r.parentId === null && !archived.has(id) && !r.pinned && !r.done && !r.divider && !isBlank(r)) n++
  }
  return n
}

// How many of the day's lines have an hour in it and are still open: what Hours' Schedule
// button says (Kevin, 2026-12-01). Counted like the waiting ones: top-level lines of that
// part, with something to read; archived, done and divider lines never are.
export function scheduledCount(all: Rows, key: string): number {
  const day = parseDayKey(key)
  if (!day) return 0
  const { rows, archived } = scopeSlot(all, dayKey(day.day, day.start, 'scheduled'))
  let n = 0
  for (const id in rows) {
    const r = rows[id]!
    if (r.parentId === null && !archived.has(id) && !r.repeat && !r.done && !r.divider && !isBlank(r)) n++
  }
  return n
}

// The lines left behind in today's earlier hours (Kevin, 2026-12-01: a hint in the hour it is
// now, no list of its own): open lines with an hour in the day before `now` (an hour key) and
// none from `now` on. `first` is the earliest hour one of them starts in that day, so the hint
// can go there and the hours after it can be swept one by one. A line counts for itself; pad
// rows, dividers, blank, archived and done lines never do. `day` and `start` are the day as
// Hours draws it.
// (Kept by the table's outline, tree.ts: words typed in a line change none of it.)
export function overdueHours(all: Rows, day: string, start: number, now: string): { count: number; first: string | null } {
  return byOutline(all, `overdueHours ${day} ${start} ${now}`, () => overdueIn(all, day, start, now))
}
function overdueIn(all: Rows, day: string, start: number, now: string): { count: number; first: string | null } {
  const from = slotKey(day, start)
  const to = slotKey(addDays(day, 1), start)
  let count = 0
  let first: string | null = null
  for (const id in all) {
    const r = all[id]!
    if (!r.slot || daySlot(r.slot) || onRepeatDay(r.slot) || r.deletedAt !== null || r.done || r.pad || r.divider || isBlank(r)) continue
    const hours = slotHours(r.slot).filter((h) => h >= from && h < to)
    if (hours.length === 0 || hours.some((h) => h >= now)) continue
    count++
    if (first === null || hours[0]! < first) first = hours[0]!
  }
  return { count, first }
}

// The day's view in sections (Kevin, 2026-12-04): under the day's own lines, which have no
// heading, come Hourly Items, Tonight, Leftovers, Future Dates and Recurring, each with a
// heading that folds it away. Which ones are folded follows the account (an hour_settings
// row, kept by the hours side); Recurring starts folded.
// (Kevin, 2026-12-10, later: "separate the day tasks and Hourly Items again, and put the
// Leftovers after that". The lines with an hour are a section again, 'scheduled', and the
// late ones, still 'stale' in the code and in the kept setting, are called Leftovers.)
// ('timed' and 'away' are no sections of a day: they are the Inbox's two, Scheduled and
// Later, see shelveTimed. They fold and are kept the same way, so they are named here.)
export type DaySection = 'scheduled' | 'tonight' | 'stale' | 'upcoming' | 'recurring' | 'timed' | 'away'
export const DAY_SECTIONS: readonly DaySection[] = ['scheduled', 'tonight', 'stale', 'upcoming', 'recurring', 'timed', 'away']
export const SECTION_TITLE: Record<DaySection, string> = { scheduled: 'Hourly Items', tonight: 'Tonight', stale: 'Leftovers', upcoming: 'Future Dates', recurring: 'Recurring', timed: 'Scheduled', away: 'Later' }
// (The Inbox's two start folded: Kevin, 2026-12-10.)
export const INBOX_SECTIONS: readonly DaySection[] = ['timed', 'away']
export const FOLDED_DEFAULT: readonly DaySection[] = ['recurring', 'timed', 'away']
// A setting kept since the Inbox has sections says so with this word; one kept before
// knows nothing of them, and they are folded for it as they are to start with.
const KNOWS_INBOX = 'inbox'

// The setting as it is kept: the folded sections' names with commas between them ('' for
// none). Nothing kept yet is the default.
export function parseFolded(value: string | null | undefined): DaySection[] {
  if (value === null || value === undefined) return [...FOLDED_DEFAULT]
  const names = value.split(',').map((n) => n.trim())
  return DAY_SECTIONS.filter((s) => names.includes(s) || (INBOX_SECTIONS.includes(s) && !names.includes(KNOWS_INBOX)))
}
export function formatFolded(folded: readonly DaySection[]): string {
  return [...DAY_SECTIONS.filter((s) => folded.includes(s)), KNOWS_INBOX].join(',')
}

// The section a top-level row of a day's view is in; null for one of the day's own.
export function daySection(r: NodeRow | undefined, day: DayKey): DaySection | null {
  const p = dayPlace(r, day)
  if (!p) return null
  if (p.part === 'own') return p.late > 0 ? 'stale' : null
  return p.part
}

export interface SectionHead {
  section: DaySection
  folded: boolean
  count: number // its top-level lines
  // One of Later's own groups (NOW, or a day), on Later's tab: `section` is 'away' then, and
  // the heading says the day.
  group?: string
}
// A day's view as it is drawn: `shown` is `flat` without the rows of the folded sections,
// and `heads` says which headings go before which row (under the key null: after the last
// row, where the heading of a folded section with nothing shown after it goes). `flat` is
// the rows in order with their depths; a row under a top-level one is in that one's section.
// `keep` is the top-level rows that stay whatever is folded, each with what is under it: the
// line under the hand (typed in, or selected), which an hour typed at its front would
// otherwise take off the screen mid-word. Its section's heading still says folded.
// With no day key (the view is not a day's) everything is shown and there are no headings.
export function daySections<T extends Pick<FlatRow, 'id' | 'depth'>>(
  flat: readonly T[],
  rows: Rows,
  key: string | null,
  folded: readonly DaySection[],
  keep: ReadonlySet<string> | null = null,
): { shown: T[]; heads: Map<string | null, SectionHead[]> } {
  const day = parseDayKey(key)
  if (!day) return { shown: [...flat], heads: new Map() }
  return sectionsBy(flat, (id) => (rows[id] ? daySection(rows[id], day) : undefined), folded, keep)
}
// The same for any way of saying which section a top-level row is in (null: none; undefined:
// the row is not in the table and stays where it is drawn, in the section of the row before).
function sectionsBy<T extends Pick<FlatRow, 'id' | 'depth'>>(
  flat: readonly T[],
  sectionOf: (id: string) => DaySection | null | undefined,
  folded: readonly DaySection[],
  keep: ReadonlySet<string> | null,
): { shown: T[]; heads: Map<string | null, SectionHead[]> } {
  return headsBy(flat, sectionOf, (section) => ({ section: section as DaySection, folded: folded.includes(section as DaySection), count: 0 }), keep)
}
// And for sections of any name: `make` is the heading of one, as it starts.
function headsBy<T extends Pick<FlatRow, 'id' | 'depth'>>(
  flat: readonly T[],
  sectionOf: (id: string) => string | null | undefined,
  make: (name: string) => SectionHead,
  keep: ReadonlySet<string> | null,
): { shown: T[]; heads: Map<string | null, SectionHead[]> } {
  const heads = new Map<string | null, SectionHead[]>()
  const shown: T[] = []
  const made = new Map<string, SectionHead>()
  let waiting: SectionHead[] = []
  let at: string | null = null
  let kept = false
  for (const f of flat) {
    const sec = f.depth === 0 ? sectionOf(f.id) : undefined
    if (sec !== undefined) {
      at = sec
      kept = keep !== null && keep.has(f.id)
      if (at !== null) {
        let head = made.get(at)
        if (!head) {
          head = make(at)
          made.set(at, head)
          waiting.push(head)
        }
        head.count++
      }
    }
    if (at !== null && made.get(at)!.folded && !kept) continue
    if (waiting.length > 0) {
      heads.set(f.id, waiting)
      waiting = []
    }
    shown.push(f)
  }
  if (waiting.length > 0) heads.set(null, waiting)
  return { shown, heads }
}

// Later's tab in sections (Kevin, 2026-12-10): first the lines given to a later day, with no
// heading, since they are the top of the tab; then Later's own groups, Now and each day
// ahead, each under a heading that says the day and how many lines it has and folds it; then
// Recurring. A day ahead is folded until it is opened, and Now is open until it is folded:
// `turned` is the groups whose fold was turned the other way (kept by the store, per
// device, for as long as the app is open). `groups` and `extra` are the view's (later.ts).
export function laterFolded(group: string, turned: ReadonlySet<string>): boolean {
  return (group !== NOW) !== turned.has(group)
}
export function laterSections<T extends Pick<FlatRow, 'id' | 'depth'>>(
  flat: readonly T[],
  groups: ReadonlyMap<string, string>,
  extra: ReadonlyMap<string, DaySection>,
  folded: readonly DaySection[],
  turned: ReadonlySet<string>,
  keep: ReadonlySet<string> | null = null,
): { shown: T[]; heads: Map<string | null, SectionHead[]> } {
  const sectionOf = (id: string): string | null | undefined => {
    const group = groups.get(id)
    if (group !== undefined) return `group:${group}`
    const part = extra.get(id)
    if (part === 'recurring') return part
    return part === undefined ? undefined : null
  }
  const make = (name: string): SectionHead => {
    if (!name.startsWith('group:')) return { section: 'recurring', folded: folded.includes('recurring'), count: 0 }
    const group = name.slice(6)
    return { section: 'away', folded: laterFolded(group, turned), count: 0, group }
  }
  return headsBy(flat, sectionOf, make, keep)
}

// All Items in sections (Kevin, 2026-12-24): each pad's lines under a heading that says the
// pad and how many lines it has, and folds it. `groups` is the pad's group of each top-level
// line (padGroup in everything.ts) and `folded` the groups folded away; every one starts open.
// The count is the lines that hold something: a blank spacer is not counted.
export function groupSections<T extends Pick<FlatRow, 'id' | 'depth'>>(
  flat: readonly T[],
  rows: Rows,
  groups: ReadonlyMap<string, string>,
  folded: ReadonlySet<string>,
  keep: ReadonlySet<string> | null = null,
): { shown: T[]; heads: Map<string | null, SectionHead[]> } {
  const made = new Map<string, SectionHead>()
  const out = headsBy(flat, (id) => groups.get(id), (group) => {
    const head: SectionHead = { section: 'away', folded: folded.has(group), count: 0, group }
    made.set(group, head)
    return head
  }, keep)
  const under = new Set<string>()
  for (const id in rows) if (rows[id]!.parentId !== null) under.add(rows[id]!.parentId!)
  for (const head of made.values()) head.count = 0
  for (const [id, group] of groups) {
    const r = rows[id]
    if (r && !r.divider && (!isBlank(r) || under.has(id))) made.get(group)!.count++
  }
  return out
}

// The Inbox with its lines that have a time at the bottom (Kevin, 2026-12-10: "a bottom
// section for scheduled or boomeranged Inbox items (not hidden anymore)"; hidden from
// 2026-11-30 until then, hideScheduled and hideAway). The Inbox's top is what has no pad and
// no time; under it, two sections that fold: Scheduled, its top-level lines that Today holds
// (a day, an hour, a night, late ones too), then Later, the ones that wait for a reminder's
// day; each line with what is under it, each section in the order the Inbox has its lines.
// The rows stay where they are: in the view such a line only takes a rank after the last of
// the others (`shelved` says which and in which section, so what writes an op's rows back
// can leave their real rank alone). Every other pad has the two sections too (Kevin,
// 2026-12-10, later: the store hands any pad's view here). `keep` is the lines that stay in place whatever their
// time: the ones typed in or selected, until they are let go of.
export type InboxSection = 'timed' | 'away'
const shelvedRow = new WeakMap<NodeRow, NodeRow>()
export function shelveTimed(rows: Rows, key: string, today: string, keep: ReadonlySet<string> = new Set()): { rows: Rows; shelved: ReadonlyMap<string, InboxSection> } {
  const day = parseDayKey(key)
  const tops: NodeRow[] = []
  for (const id in rows) if (rows[id]!.parentId === null) tops.push(rows[id]!)
  tops.sort(compareSiblings)
  const sectionOf = (r: NodeRow): InboxSection | null => (keep.has(r.id) ? null : isAway(r, today) ? 'away' : day !== null && dayPlace(r, day) !== null ? 'timed' : null)
  const timed = [...tops.filter((r) => sectionOf(r) === 'timed'), ...tops.filter((r) => sectionOf(r) === 'away')]
  if (timed.length === 0) return { rows, shelved: new Map() }
  const gone = new Map(timed.map((r) => [r.id, sectionOf(r)!]))
  const free = tops.filter((r) => !gone.has(r.id))
  const ranks = ranksBetween(free[free.length - 1]?.rank ?? null, null, timed.length)
  const out: Record<string, NodeRow> = { ...rows }
  timed.forEach((r, i) => {
    let l = shelvedRow.get(r)
    if (!l || l.rank !== ranks[i]) shelvedRow.set(r, (l = { ...r, rank: ranks[i]! }))
    out[r.id] = l
  })
  return { rows: out, shelved: gone }
}
// (Later's view too, with what else is ahead under its own lines: later.ts.)
// The Inbox's view in sections: each heading before the first row of its section, and
// `shown` without the rows of a folded one (daySections' shape).
export function shelfSections<T extends Pick<FlatRow, 'id' | 'depth'>>(
  flat: readonly T[],
  shelved: ReadonlyMap<string, DaySection>,
  folded: readonly DaySection[],
  keep: ReadonlySet<string> | null = null,
): { shown: T[]; heads: Map<string | null, SectionHead[]> } {
  if (shelved.size === 0) return { shown: [...flat], heads: new Map() }
  return sectionsBy(flat, (id) => shelved.get(id) ?? null, folded, keep)
}

// How much of what is left of a day has something in it (Kevin, 2026-12-04: Hours' Today
// button says "x/y hours planned"): of its hours from `now` on (hour keys), the ones with a
// line, still to do or done (done counts since 2026-12-10). `open` is slotsPlanned's answer.
export function hoursPlanned(hours: readonly string[], open: ReadonlySet<string>, now: string): { planned: number; left: number } {
  const left = hours.filter((h) => h >= now)
  return { planned: left.filter((h) => open.has(h)).length, left: left.length }
}
