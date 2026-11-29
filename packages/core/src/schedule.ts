// Today is a view (Kevin, 2026-11-29; a pad until then): every line given to the day, from
// every pad, as slot.ts makes it (scopeSlot with a day key). It has two parts: the day's own
// lines (given to the day with no hour, and the late ones), in the order of their pads, and
// under them "Scheduled": the lines with an hour in the day, earliest first. The order is the
// view's, made when it is drawn: nothing is kept by rank any more (settleSchedule is gone).
import type { NodeRow, Rows } from './types'
import { isBlank, type FlatRow } from './tree'
import { dayKey, dayPlace, parseDayKey, scopeSlot, type DayPart } from './slot'

export type TodayPart = DayPart

// Where the section's heading goes in the day's view: the id of the first top-level row
// with an hour in the day, or null. `flat` is the rows as drawn, `key` the day's key.
export function scheduleHead(flat: readonly Pick<FlatRow, 'id' | 'depth'>[], rows: Rows, key: string | null): string | null {
  const day = parseDayKey(key)
  if (!day) return null
  for (const f of flat) if (f.depth === 0 && dayPlace(rows[f.id], day)?.part === 'scheduled') return f.id
  return null
}

// Whether a top-level row of the day's view is one of its scheduled ones.
export function isScheduled(r: NodeRow | undefined, key: string | null): boolean {
  const day = parseDayKey(key)
  return !!day && dayPlace(r, day)?.part === 'scheduled'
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
