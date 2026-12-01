// Today is a view (Kevin, 2026-11-29; a pad until then): every line given to the day, from
// every pad, as slot.ts makes it (scopeSlot with a day key). It has two parts: the day's own
// lines, in the order of their pads, and under them "Scheduled": the lines with an hour in
// the day, earliest first. The day's own lines that are late (given to an earlier day, or to
// hours of one, and still open) are its own too, but listed under a heading of their own,
// "Stale", between the two (Kevin, 2026-12-01). The order is the
// view's, made when it is drawn: nothing is kept by rank any more (settleSchedule is gone).
import type { NodeRow, Rows } from './types'
import { isBlank, type FlatRow } from './tree'
import { addDays, dayKey, dayPlace, daySlot, onRepeatDay, parseDayKey, scopeSlot, slotHours, slotKey, type DayPart } from './slot'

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
  return part === 'scheduled' || part === 'upcoming' || part === 'recurring'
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
    if (r.parentId === null && !kept(id) && (r.due ? r.repeat : true) && dayPlace(r, day) !== null) gone.add(id)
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
export function overdueHours(all: Rows, day: string, start: number, now: string): { count: number; first: string | null } {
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
