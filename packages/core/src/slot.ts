// A line can be assigned to an hour of one day (NodeRow.slot), which is how the pad's
// items show up in Hours, or to a run of hours from there. The slot is a calendar day and
// hour in the device's local time, 'YYYY-MM-DDTHH', the same slot an hour's own row is
// stored under: never a day as drawn on a screen whose day starts at 6am. A run of hours
// adds how many: 'YYYY-MM-DDTHH+3' is that hour and the two after it, and may run past
// midnight into the next day. A single hour never carries '+1'. Hours that do not touch
// are runs with commas between them, earliest first: 'YYYY-MM-DDT09,YYYY-MM-DDT14+2'
// (Kevin, 2026-11-25: tap hours that are apart). slotOfHours writes that form.
import { sameRow, type NodeRow, type Rows } from './types'
import { buildIndex, byOutline, childrenOf, isBlank, isLive, rowsByOutline, sameOutline } from './tree'
import { listPads } from './pads'
import { between, ranksBetween } from './rank'
import { offLater } from './boomerang'

export const MAX_SLOT_HOURS = 24

// The day the lines under a recurring item's template keep their hours on (repeat.ts): a
// day that never comes, so no hour of Hours ever holds them and none is ever late. A run
// past midnight carries on into the day after it, so "in the year 9999" is the test.
export const REPEAT_DAY = '9999-01-01'
export function onRepeatDay(slot: string | null | undefined): boolean {
  return !!slot && slot.startsWith('9999-')
}

export function slotKey(day: string, hour: number, hours = 1): string {
  const base = `${day}T${String(hour).padStart(2, '0')}`
  return hours > 1 ? `${base}+${Math.min(hours, MAX_SLOT_HOURS)}` : base
}

export interface SlotRun {
  day: string
  hour: number
  hours: number
}

// One hour or one run of hours. A slot of several runs is not one: see slotRuns.
export function parseSlot(slot: string | null | undefined): SlotRun | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})(?:\+(\d{1,2}))?$/.exec(slot ?? '')
  if (!m) return null
  const hour = Number(m[2])
  const hours = m[3] === undefined ? 1 : Number(m[3])
  if (hour < 0 || hour > 23 || hours < 1 || hours > MAX_SLOT_HOURS) return null
  return { day: m[1]!, hour, hours }
}

// A day key moved by whole days, on the calendar (not by 24h, which a DST day breaks).
export function addDays(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d + n)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// The runs of a slot, as written: one for an hour or a run, several for hours apart.
// Nothing for a slot with a part that does not read.
export function slotRuns(slot: string | null | undefined): SlotRun[] {
  if (!slot) return []
  const runs = slot.split(',').map(parseSlot)
  return runs.every((r) => r !== null) ? (runs as SlotRun[]) : []
}

// The hour after a single hour, over midnight too.
function hourAfter(day: string, hour: number): string {
  return hour === 23 ? slotKey(addDays(day, 1), 0) : slotKey(day, hour + 1)
}

// Every single-hour slot a slot covers, in order: one for an hour, several for a run or
// for hours apart. An hour two runs share is listed once.
export function slotHours(slot: string | null | undefined): string[] {
  const out: string[] = []
  for (const p of slotRuns(slot)) {
    for (let i = 0; i < p.hours; i++) {
      const h = p.hour + i
      const key = slotKey(addDays(p.day, Math.floor(h / 24)), h % 24)
      if (!out.includes(key)) out.push(key)
    }
  }
  return out
}

// The slot of a set of single hours, however they were picked: sorted, each hour once,
// hours that follow one another joined into a run. Null for none.
export function slotOfHours(keys: readonly string[]): string | null {
  const runs: string[] = []
  let run: SlotRun | null = null
  let next = ''
  for (const key of [...new Set(keys)].sort()) {
    const p = parseSlot(key)
    if (!p || p.hours !== 1) continue
    if (run && key === next && run.hours < MAX_SLOT_HOURS) run.hours++
    else {
      if (run) runs.push(slotKey(run.day, run.hour, run.hours))
      run = p
    }
    next = hourAfter(p.day, p.hour)
  }
  if (run) runs.push(slotKey(run.day, run.hour, run.hours))
  return runs.length ? runs.join(',') : null
}

// ---- a day with no hour, and a day as a view ---------------------------------------------------
// A line can be given to a day with no hour (Kevin, 2026-11-29): its slot is the day alone,
// 'YYYY-MM-DD', the day as Hours draws it (the one that starts at the day start, like a
// boomerang's `due`). It parses as no hours, so everything that reads hours leaves it alone.
//
// Today is a view, not a pad: every line given to the day, from every pad. The view is the
// hour's view (scopeSlot below) asked for a day: its key is the day and the hour it starts
// at, 'YYYY-MM-DD@6', with ':own' or ':scheduled' after it for one of its two parts. A line
// is in the day's view when
//   - its slot is that day (part 'own'), or has an hour in it (part 'scheduled');
//   - or it is late: all of its slot is before the day, it is still open (or was crossed
//     out during the day), and it is not archived. It is one of the day's own, and the row
//     says how late ("Yesterday");
//   - or it is to come: its slot is after the day (part 'upcoming'). The whole day's view
//     lists those last, earliest first, so that a line with a day or an hour always has a
//     place to be seen: the Inbox leaves out what Today holds (Kevin, 2026-11-30);
//   - or it is the template of a recurring item (part 'recurring'): in no day, listed under
//     every other line, in the whole day and in its part with hours (Kevin, 2026-12-01: the
//     Recurring section is Today's and Hours' Schedule's, not the Inbox's).
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/
export function daySlot(slot: string | null | undefined): string | null {
  return slot && DAY_ONLY.test(slot) ? slot : null
}

// A line can also be given to a day's night (Kevin, 2026-12-10, as Things has This Evening):
// its slot is the day and an N, 'YYYY-MM-DDN'. It is no hour: nothing moves it by the clock.
// The day lists it after every hour (part 'tonight'), and left open it is late the day after,
// like a line given to the day alone. It reads as no hours and as no day-only slot, so a
// build from before sees a line in no day.
const NIGHT = /^(\d{4}-\d{2}-\d{2})N$/
export function nightKey(day: string): string {
  return `${day}N`
}
// The day whose night a slot is, or null.
export function nightSlot(slot: string | null | undefined): string | null {
  return (slot && NIGHT.exec(slot)?.[1]) || null
}

export type DayPart = 'own' | 'scheduled' | 'tonight' | 'upcoming' | 'recurring'
// What of a day a key asks for: one part, or 'today', the day and nothing after it (its own
// lines, its hours and its night: what the Today screen lists since 2026-12-10, when the lines
// given to a later day and the templates went to Later, later.ts). No part is every part.
export type DayAsk = DayPart | 'today'
export interface DayKey {
  day: string
  start: number
  part: DayAsk | null
}
export function dayKey(day: string, start: number, part: DayAsk | null = null): string {
  return `${day}@${start}${part ? `:${part}` : ''}`
}
const dayKeys = new Map<string, DayKey | null>()
export function parseDayKey(key: string | null | undefined): DayKey | null {
  if (!key) return null
  let k = dayKeys.get(key)
  if (k === undefined) {
    const m = /^(\d{4}-\d{2}-\d{2})@(\d{1,2})(?::(own|scheduled|tonight|upcoming|recurring|today))?$/.exec(key)
    k = m ? { day: m[1]!, start: Number(m[2]), part: (m[3] as DayAsk | undefined) ?? null } : null
    if (dayKeys.size > 64) dayKeys.clear()
    dayKeys.set(key, k)
  }
  return k
}

// The day, as drawn, that an hour belongs to: an hour before the day start is the day before's.
function drawnDay(hourKey: string, start: number): string {
  const day = hourKey.slice(0, 10)
  return Number(hourKey.slice(11, 13)) < start ? addDays(day, -1) : day
}
function daysApart(a: string, b: string): number {
  const at = (d: string) => {
    const [y = 1970, m = 1, n = 1] = d.split('-').map(Number)
    return Date.UTC(y, m - 1, n)
  }
  return Math.round((at(b) - at(a)) / 86_400_000)
}

export interface DayPlace {
  part: DayPart
  late: number  // days late; 0 for a line given to the day itself
  first: string // what it is ordered by: '' for one of the day's own, the first hour it has in the day, '{' for the night's, '|' for a late one (Leftovers, under the hours and the night), '~' and its day or hour for one to come, '~~' for a template
}
// Where a line sits in a day's view; null when it is not in it.
export function dayPlace(r: NodeRow | undefined, k: DayKey): DayPlace | null {
  if (!r || r.pad) return null
  // A template (repeat.ts keeps it at the top level of its pad, in no hour): the same in every day.
  if (r.repeat) return r.deletedAt === null ? { part: 'recurring', late: 0, first: '~~' } : null
  if (!r.slot) return null
  const only = daySlot(r.slot)
  const night = nightSlot(r.slot)
  let was: string
  if (only) {
    if (only === k.day) return { part: 'own', late: 0, first: '' }
    if (only > k.day) return { part: 'upcoming', late: 0, first: `~${only}` }
    was = only
  } else if (night) {
    if (night === k.day) return { part: 'tonight', late: 0, first: '{' }
    // (After that day's hours: 'U' follows the 'T' of an hour key.)
    if (night > k.day) return { part: 'upcoming', late: 0, first: `~${night}U` }
    was = night
  } else {
    if (onRepeatDay(r.slot)) return null
    const hours = slotHours(r.slot)
    if (hours.length === 0) return null
    const from = slotKey(k.day, k.start)
    const to = slotKey(addDays(k.day, 1), k.start)
    const first = hours.find((h) => h >= from && h < to)
    if (first) return { part: 'scheduled', late: 0, first }
    const next = hours.find((h) => h >= to)
    if (next) return { part: 'upcoming', late: 0, first: `~${next}` }
    was = drawnDay(hours.at(-1)!, k.start)
  }
  if (r.deletedAt !== null) return null
  if (r.done) {
    const [y = 1970, m = 1, d = 1] = k.day.split('-').map(Number)
    if (!r.doneAt || r.doneAt < new Date(y, m - 1, d, k.start).toISOString()) return null
  }
  const late = daysApart(was, k.day)
  return { part: 'own', late, first: late > 0 ? '|' : '' }
}

// How late a line is, as its row says it: "Yesterday", "2 days late". '' when it is not.
export function lateLabel(r: NodeRow | undefined, key: string | null | undefined): string {
  const k = parseDayKey(key)
  const late = k ? (dayPlace(r, k)?.late ?? 0) : 0
  return late === 0 ? '' : late === 1 ? 'Yesterday' : `${late} days late`
}

// Whether a view holds a line: an hour's (a single-hour key) the lines put in it, a day's
// (a day key) the lines of that day.
export function slotHolds(r: NodeRow, key: string): boolean {
  const k = parseDayKey(key)
  if (!k) return slotCovers(r.slot, key)
  const p = dayPlace(r, k)
  // (The part with hours lists the templates too, under its own.)
  if (p === null) return false
  if (k.part === null) return true
  if (k.part === 'today') return p.part !== 'upcoming' && p.part !== 'recurring'
  return p.part === k.part || (k.part === 'scheduled' && p.part === 'recurring')
}

// Whether a line's slot takes in one hour (a single-hour key, as Hours asks for its rows).
export function slotCovers(slot: string | null | undefined, hourKey: string): boolean {
  if (!slot) return false
  if (slot === hourKey) return true
  return (slot.includes('+') || slot.includes(',')) && slotHours(slot).includes(hourKey)
}

export interface SlotCount {
  done: number
  open: number
}

// How many assigned lines are crossed out and how many are still open, per hour. Every pad
// counts, blank lines never do, and a line counts for itself only (not for what is under it).
// A line in a run of hours counts in each hour of it. An archived line still counts: it was
// planned for that hour, and archiving it from the pad does not take it out of the day.
export function slotCounts(all: Rows): Record<string, SlotCount> {
  const out: Record<string, SlotCount> = {}
  for (const id in all) {
    const r = all[id]!
    if (r.slot === null || isBlank(r) || r.pad) continue
    for (const key of slotHours(r.slot)) {
      const c = (out[key] ??= { done: 0, open: 0 })
      if (r.done) c.done++
      else c.open++
    }
  }
  return out
}

// The hours that have something planned: a line put in the hour, still to do or crossed out
// (Kevin, 2026-12-10: an hour whose line is done was still planned). An archived line counts,
// as in `slotCounts`; a deleted one does not, nor a cancelled one (Kevin, 2026-12-27: an hour
// whose lines were all cancelled has nothing in it).
// (Kept by the table's outline, tree.ts: words typed in a line change none of it. Shared: never changed in place.)
export function slotsPlanned(all: Rows): ReadonlySet<string> {
  return byOutline(all, 'slotsPlanned', () => {
    const out = new Set<string>()
    for (const id in all) {
      const r = all[id]!
      if (r.slot === null || r.trashed || r.cancelled || isBlank(r) || r.pad) continue
      for (const key of slotHours(r.slot)) out.add(key)
    }
    return out
  })
}

// The hours that have a line still to do: a live line put in the hour and not crossed out.
// Unlike `slotCounts`, an archived line does not count: it is out of the way, so the hour's
// box in the strip shows no dot for it.
// (Kept by the table's outline, tree.ts: words typed in a line change none of it. Shared: never changed in place.)
export function slotsOpen(all: Rows): ReadonlySet<string> {
  return byOutline(all, 'slotsOpen', () => {
    const out = new Set<string>()
    for (const id in all) {
      const r = all[id]!
      if (r.slot === null || r.done || r.deletedAt !== null || isBlank(r) || r.pad) continue
      for (const key of slotHours(r.slot)) out.add(key)
    }
    return out
  })
}

// The hours with a line left behind: like `slotsOpen`, but a line being worked on (doing)
// does not count (Kevin, 2026-12-10: the strip's dot is for an hour that has passed with a
// line nobody took up; whether the hour has passed is the caller's to ask).
// (Kept by the table's outline, tree.ts: words typed in a line change none of it. Shared: never changed in place.)
export function slotsUndone(all: Rows): ReadonlySet<string> {
  return byOutline(all, 'slotsUndone', () => {
    const out = new Set<string>()
    for (const id in all) {
      const r = all[id]!
      if (r.slot === null || r.done || r.doing || r.deletedAt !== null || isBlank(r) || r.pad) continue
      for (const key of slotHours(r.slot)) out.add(key)
    }
    return out
  })
}

// The lines crossed out during each hour (by doneAt, device local time) beyond the ones
// assigned to that hour, which slotCounts already has, in the order they were crossed out.
// A line cleared or deleted since still counts: the work was done then. Blank lines and pad
// rows never count, nor a line crossed out before doneAt existed.
export function slotDoneElsewhere(all: Rows): Record<string, NodeRow[]> {
  const out: Record<string, NodeRow[]> = {}
  for (const id in all) {
    const r = all[id]!
    if (!r.done || !r.doneAt || isBlank(r) || r.pad) continue
    const at = new Date(r.doneAt)
    if (Number.isNaN(at.getTime())) continue
    const key = slotKey(todayKey(at), at.getHours())
    if (slotCovers(r.slot, key)) continue
    // Nor one that sits under a line of that hour: the hour lists it there already.
    let up = r.parentId ? all[r.parentId] : undefined
    let inside = false
    for (let n = 0; up && n < 64 && !inside; n++) {
      inside = slotCovers(up.slot, key)
      up = up.parentId ? all[up.parentId] : undefined
    }
    if (inside) continue
    ;(out[key] ??= []).push(r)
  }
  for (const key in out) out[key]!.sort((a, b) => (a.doneAt! < b.doneAt! ? -1 : a.doneAt! > b.doneAt! ? 1 : 0))
  return out
}

// The same for one hour, with the lines found by the table's outline (tree.ts): what an open
// hour lists, asked for again at every key typed in it.
export function slotDoneIn(all: Rows, slot: string): NodeRow[] {
  const ids = byOutline(all, 'slotDoneElsewhere', () => {
    const lines = slotDoneElsewhere(all)
    return new Map(Object.keys(lines).map((key) => [key, lines[key]!.map((r) => r.id)]))
  })
  return (ids.get(slot) ?? []).map((id) => all[id]!)
}

// How many of those each hour has.
export function slotDoneExtra(all: Rows): Record<string, number> {
  const out: Record<string, number> = {}
  const lines = slotDoneElsewhere(all)
  for (const key in lines) out[key] = lines[key]!.length
  return out
}

// Where every live line stands in the whole table, as one number: pad order first (Today,
// the Inbox, then the other pads as their tabs run), then down the pad as it reads.
// It is how an hour orders its lines, which may come from several pads (Kevin, 2026-11-25:
// an hour keeps no order of its own). Kept per table: the same rows give the same map.
// (And by its outline, tree.ts: words typed in a line change no order.)
export function lineOrder(all: Rows): Map<string, number> {
  return byOutline(all, 'lineOrder', () => {
    const order = new Map<string, number>()
    const index = buildIndex(all)
    let n = 0
    const walk = (parentId: string | null, root: boolean) => {
      for (const r of childrenOf(index, parentId)) {
        // The root holds the Inbox's lines and the pads' own rows, which are walked as pads.
        if (root && r.pad) continue
        order.set(r.id, n++)
        walk(r.id, false)
      }
    }
    walk(null, true)
    for (const p of listPads(all)) walk(p.id, false)
    return order
  })
}

// ---- archived lines stay in their hour -------------------------------------------------------
// Archiving a line takes it out of its pad, not out of the hour it was put in: the hour
// still lists it, where it was among the others, and the open hour draws it with an
// archived mark that brings it back (Kevin, 2026-11-27). So an hour is read from a table
// in which its archived lines are alive again: each one with what was archived under it in
// the same archive (rows stamped within a second of it). A blank one with nothing to read
// under it is left out: a spacer, or the tombstone an undone Enter leaves. A deleted line
// (`trashed`) is gone from its hour too.
const BATCH_GAP_MS = 1000
export interface SlotShown {
  table: Rows                    // `all` itself when the hour has no archived line
  archived: ReadonlySet<string>  // the rows alive in `table` and archived in `all`
}
const NONE: ReadonlySet<string> = new Set()
const shownOf = new WeakMap<Rows, Map<string, SlotShown>>()
// The same object for as long as the stored row is, so an unchanged hour redraws nothing.
const revived = new WeakMap<NodeRow, NodeRow>()
function revive(r: NodeRow): NodeRow {
  let l = revived.get(r)
  if (!l) revived.set(r, (l = { ...r, deletedAt: null }))
  return l
}

export function slotShown(all: Rows, slot: string): SlotShown {
  let bySlot = shownOf.get(all)
  if (!bySlot) shownOf.set(all, (bySlot = new Map()))
  const had = bySlot.get(slot)
  if (had) return had
  // Which lines those are is kept by the table's outline (tree.ts): words typed in a line
  // archive nothing, so a key typed does not have the whole table read for it.
  const archived = byOutline(all, `slotArchived ${slot}`, () => archivedIn(all, slot))
  let shown: SlotShown = { table: all, archived: NONE }
  if (archived.size > 0) {
    const table: Record<string, NodeRow> = { ...all }
    for (const id of archived) table[id] = revive(all[id]!)
    // (The table made here has the outline of the one made for the last key.)
    const first = byOutline(all, `slotTable ${slot}`, () => table as Rows)
    if (first !== table) sameOutline(table, first)
    shown = { table, archived }
  }
  bySlot.set(slot, shown)
  return shown
}
function archivedIn(all: Rows, slot: string): ReadonlySet<string> {
  const tops: NodeRow[] = []
  for (const id in all) {
    const r = all[id]!
    if (r.deletedAt !== null && !r.trashed && !r.pad && slotHolds(r, slot)) tops.push(r)
  }
  if (tops.length === 0) return NONE
  const kids = new Map<string, NodeRow[]>()
  for (const id in all) {
    const r = all[id]!
    if (r.deletedAt === null || r.trashed || r.parentId === null) continue
    const list = kids.get(r.parentId)
    if (list) list.push(r)
    else kids.set(r.parentId, [r])
  }
  const archived = new Set<string>()
  for (const top of tops) {
    if (archived.has(top.id)) continue
    const at = Date.parse(top.deletedAt!)
    const taken: NodeRow[] = []
    const take = (r: NodeRow) => {
      taken.push(r)
      for (const c of kids.get(r.id) ?? []) if (!archived.has(c.id) && Math.abs(Date.parse(c.deletedAt!) - at) <= BATCH_GAP_MS) take(c)
    }
    take(top)
    if (taken.every(isBlank)) continue
    for (const r of taken) archived.add(r.id)
  }
  return archived.size > 0 ? archived : NONE
}

// The lines in one hour (a single-hour key), a run of hours that takes it in included, in
// the order above. An archived line stays listed, where it was in its pad. The rows are the
// stored ones: an archived line still has its deletedAt.
// `blank` keeps the empty ones too: the hour's view needs the line that is about to be typed.
// (Which lines, and in what order, is kept by the table's outline: tree.ts.)
export function slotLines(all: Rows, slot: string, blank = false): NodeRow[] {
  return rowsByOutline(all, `slotLines ${slot} ${blank}`, () => linesIn(all, slot, blank))
}
function linesIn(all: Rows, slot: string, blank: boolean): NodeRow[] {
  const { table } = slotShown(all, slot)
  const list: NodeRow[] = []
  for (const id in table) {
    const r = table[id]!
    if (isLive(r) && slotHolds(r, slot) && (blank || !isBlank(r)) && !r.pad) list.push(all[id]!)
  }
  const order = lineOrder(table)
  const at = (r: NodeRow) => order.get(r.id) ?? Infinity
  // The view's own order first (Kevin, 2026-12-09: an hour and Today keep their own order):
  // the lines that were placed there by `slotRank`, then the ones that never were, as the
  // pads have them.
  const placed = (a: NodeRow, b: NodeRow) =>
    a.slotRank !== null && b.slotRank !== null ? (a.slotRank < b.slotRank ? -1 : a.slotRank > b.slotRank ? 1 : 0) : a.slotRank !== null ? -1 : b.slotRank !== null ? 1 : 0
  return list.sort((a, b) => placed(a, b) || at(a) - at(b) || (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0) || (a.id < b.id ? -1 : 1))
}

// The lines an hour lists at its top level: the ones put in it, less any that sits under
// another line of the same hour, which shows it as one of its children instead.
export function slotTops(all: Rows, slot: string, blank = false): NodeRow[] {
  return rowsByOutline(all, `slotTops ${slot} ${blank}`, () => topsIn(all, slot, blank))
}
function topsIn(all: Rows, slot: string, blank: boolean): NodeRow[] {
  const { table } = slotShown(all, slot)
  return slotLines(all, slot, blank).filter((r) => {
    let up = r.parentId ? table[r.parentId] : undefined
    for (let n = 0; up && n < 64; n++) {
      if (isLive(up) && !up.pad && (blank || !isBlank(up)) && slotHolds(up, slot)) return false
      up = up.parentId ? table[up.parentId] : undefined
    }
    return true
  })
}

// ---- an hour as a view of the store ----------------------------------------------------------
// The lines of one hour as a pad of their own, the way scopePad and scopeNode make one
// (pads.ts): the hour's own lines (slotTops) at the root, each with everything under it.
// The store shows this while an hour is open, so the pad's own ops, keys and toolbar edit
// it (PLAN.md, "Hours joins the pad"). An archived line of the hour is in the view too,
// alive (slotShown), so every op works on it; `archived` says which rows those are, and
// unscopeSlot keeps them archived.
//
// The hour's lines come from different pads, so at the root each gets a rank made up for
// the view, in the hour's order. `homes` remembers where each one really is.
export interface SlotHome {
  parentId: string | null
  rank: string
}
// A when for a line that is being made: an hour, a day or a night (`slot`), or a reminder's
// day (`due`).
export interface When {
  slot?: string
  due?: string
}
export interface SlotView {
  rows: Rows
  homes: ReadonlyMap<string, SlotHome>
  archived: ReadonlySet<string>
}

// A lifted line is the same object for as long as its row and its place in the hour are,
// so an unchanged hour redraws nothing.
const raised = new WeakMap<NodeRow, NodeRow>()
function raise(r: NodeRow, rank: string): NodeRow {
  let l = raised.get(r)
  if (!l || l.rank !== rank) raised.set(r, (l = { ...r, parentId: null, rank }))
  return l
}

const views = new WeakMap<Rows, Map<string, SlotView>>()
export function scopeSlot(all: Rows, slot: string): SlotView {
  let bySlot = views.get(all)
  if (!bySlot) views.set(all, (bySlot = new Map()))
  const had = bySlot.get(slot)
  if (had) return had
  const { table, archived } = slotShown(all, slot)
  // Empty lines too: one just made is empty until it is typed in.
  let tops = slotTops(all, slot, true)
  // A day lists its own lines first, then the ones with an hour, earliest first, then the
  // night's, then the late ones (Leftovers), then the ones to come.
  const day = parseDayKey(slot)
  if (day) {
    const first = new Map(tops.map((t) => [t.id, dayPlace(table[t.id], day)?.first ?? '']))
    tops = tops.map((t, i) => ({ t, i })).sort((a, b) => (first.get(a.t.id)! < first.get(b.t.id)! ? -1 : first.get(a.t.id)! > first.get(b.t.id)! ? 1 : a.i - b.i)).map((x) => x.t)
  }
  const out: Record<string, NodeRow> = {}
  const homes = new Map<string, SlotHome>()
  const shown = new Set<string>()
  if (tops.length > 0) {
    const index = buildIndex(table)
    const ranks = ranksBetween(null, null, tops.length)
    tops.forEach((top, i) => {
      homes.set(top.id, { parentId: top.parentId, rank: top.rank })
      out[top.id] = raise(table[top.id]!, ranks[i]!)
      if (archived.has(top.id)) shown.add(top.id)
      const take = (parentId: string) => {
        for (const child of childrenOf(index, parentId)) {
          // A row whose stored parent was repaired by buildIndex keeps its effective parent.
          out[child.id] = child.parentId === parentId ? child : { ...child, parentId }
          if (archived.has(child.id)) shown.add(child.id)
          take(child.id)
        }
      }
      take(top.id)
    })
  }
  const view: SlotView = { rows: out, homes, archived: shown }
  bySlot.set(slot, view)
  return view
}

// Hand over the view of a table that differs from the one `view` was made for only in the
// words of its lines, with those lines' rows as they now are: the store has it after a key
// typed in an hour or a day, and scopeSlot answers with it and does not read the table again.
export function keepSlotView(all: Rows, slot: string, view: SlotView): void {
  let bySlot = views.get(all)
  if (!bySlot) views.set(all, (bySlot = new Map()))
  bySlot.set(slot, view)
}

// The rows an op changed in an hour's view (`view`, as scopeSlot gave it), back in table terms:
//   - one of the hour's own lines still at the root goes back to its pad, where it was.
//     Moved up or down among the others, it stays put in its pad and takes its place in
//     the view's own order (`slotRank`), past lines of any pad (Kevin, 2026-12-09; from
//     2026-11-27 until then it moved in its pad, among the lines that shared its parent).
//   - a line moved out to the root joins the hour, and in its pad becomes the line after
//     the one it came out from under (the hour's line above it in the view).
//   - a line made at the root is new, and in this hour: it goes to the top of the Inbox,
//     whatever pad the line it was typed under lives in, and keeps its place in the view
//     through `slotRank` (Kevin, 2026-12-10: time and pad are two things, and a new line
//     has no pad until it is given one; until then it went beside the hour's line above it,
//     in that line's pad).
// Anything else (a line under another, one of the hour's own moved in under a line) is
// stored as the op left it. A row that ends up as the table has it is left out.
// An archived line the view shows stays archived whatever the op did to it, and a line put
// under one is archived with it: it would have no live line over it in its pad.
// `give`: the when a line made at the root is to take, by its id, in place of the one the
// line above it would hand it (the floating + dropped at the top of a section: the section's).
export function unscopeSlot(all: Rows, slot: string, view: SlotView, changed: readonly NodeRow[], fallbackPad: string | null = null, give: ReadonlyMap<string, When> | null = null): NodeRow[] {
  const { homes, rows } = view
  // The lowest rank among the live lines right under `parentId` that is above `after`.
  const nextRank = (parentId: string | null, after: string | null) => {
    let found: string | null = null
    for (const id in all) {
      const r = all[id]!
      if (isLive(r) && r.parentId === parentId && (after === null || r.rank > after) && (found === null || r.rank < found)) found = r.rank
    }
    return found
  }
  // New lines keep the order the view had them in, above what Today already holds.
  const made = changed.filter((r) => r.parentId === null && !homes.has(r.id) && !all[r.id])
  // The Inbox (the root), since 2026-11-29; the Today pad before that.
  void fallbackPad
  const into = null
  // (Read only when a line was made: it reads the whole table.)
  let first = made.length > 0 ? nextRank(into, null) : null
  const fresh = new Map<string, string>()
  for (const r of [...made].sort((a, b) => (a.rank < b.rank ? 1 : a.rank > b.rank ? -1 : 0))) {
    first = between(null, first)
    fresh.set(r.id, first)
  }
  // The hour's own line right above a rank at the root of the view, or right below it.
  const beside = (rank: string, dir: 'above' | 'below') => {
    let best: NodeRow | undefined
    for (const id of homes.keys()) {
      const top = rows[id]
      if (!top) continue
      if (dir === 'above' ? top.rank < rank && (!best || top.rank > best.rank) : top.rank > rank && (!best || top.rank < best.rank)) best = top
    }
    return best
  }
  // The highest rank among the live lines right under `parentId` that is below `before`.
  const prevRank = (parentId: string | null, before: string) => {
    let found: string | null = null
    for (const id in all) {
      const r = all[id]!
      if (isLive(r) && r.parentId === parentId && r.rank < before && (found === null || r.rank > found)) found = r.rank
    }
    return found
  }
  // Where a line at the root lands in the table: after the hour's line above it, in that
  // line's pad. Several after the same line keep the order the view had them in.
  const last = new Map<string, string>()
  const after = (r: NodeRow): SlotHome | null => {
    const from = beside(r.rank, 'above')
    const at = from && homes.get(from.id)
    if (from && at) {
      const rank = between(last.get(from.id) ?? at.rank, nextRank(at.parentId, at.rank))
      last.set(from.id, rank)
      return { parentId: at.parentId, rank }
    }
    const next = beside(r.rank, 'below')
    const to = next && homes.get(next.id)
    if (!next || !to) return null
    const rank = between(last.get(`<${next.id}`) ?? prevRank(to.parentId, to.rank), to.rank)
    last.set(`<${next.id}`, rank)
    return { parentId: to.parentId, rank }
  }
  // What a line that joins the view is given: the hour, or for a day the day alone, unless
  // the line above it there has an hour in the day, which it then shares.
  const dayOf = parseDayKey(slot)
  const tag = (r: NodeRow): string => {
    if (!dayOf) return slot
    const given = all[r.id] ? undefined : give?.get(r.id)?.slot
    if (given) return given
    const above = beside(r.rank, 'above')
    // (A line to come is shared with the same way: a line typed under it is for its day.
    // So is a late one: a line typed in Leftovers stays there, beside it. One typed under a
    // template is the day's: a template has no day to share.)
    const place = above ? dayPlace(above, dayOf) : null
    return above && above.slot && place && (place.part !== 'own' || place.late > 0) ? above.slot : dayOf.day
  }
  // The view's own order (Kevin, 2026-12-09: an hour, and Today, keep their own order, so any
  // line can be moved past any other whatever pad it lives in). A line moved among the
  // view's top-level lines stays where it is in its pad and takes a `slotRank` there; so
  // does one that joins the view. The lines it is ordered among are its group: all of an
  // hour's; in a day, the day's own, each hour's, the night's, and each section's.
  const byRank = (a: NodeRow, b: NodeRow) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)
  const now = new Map(changed.map((r) => [r.id, r]))
  const topIds = new Set<string>(homes.keys())
  for (const r of changed) if (r.parentId === null) topIds.add(r.id)
  // The top-level lines as the op left them, top down, and as they were.
  const tops = [...topIds].map((id) => now.get(id) ?? rows[id]).filter((r): r is NodeRow => r !== undefined && r.parentId === null && r.deletedAt === null).sort(byRank)
  const wasAt = new Map([...homes.keys()].map((id) => rows[id]).filter((r): r is NodeRow => r !== undefined).sort(byRank).map((r, i) => [r.id, i]))
  const touched = new Set(tops.filter((r) => !homes.has(r.id) || rows[r.id]?.rank !== r.rank).map((r) => r.id))
  const slots = new Map<string, string | null>()
  const ranked = new Map<string, string>()
  if (touched.size > 0) {
    for (const r of tops) slots.set(r.id, homes.has(r.id) ? r.slot : tag(r))
    const groupOf = (r: NodeRow): string => {
      if (!dayOf) return 'hour'
      const p = dayPlace({ ...r, slot: slots.get(r.id) ?? null }, dayOf)
      if (!p) return '?'
      return p.part === 'own' ? (p.late > 0 ? 'stale' : 'own') : p.part === 'tonight' ? 'night' : p.first
    }
    // In a day the list is one: its own lines, the hours' and the night's. A line moved past
    // one of another of those groups joins it (Kevin: a Tonight line is dragged up to be done
    // now): moved up, the group of the line now right under it; moved down, of the one right
    // over it. It takes that group's day, hour or night. The sections under the list
    // (Leftovers, Future Dates, Recurring) are not joined by a move.
    const inList = (g: string) => g === 'own' || g === 'night' || /^\d/.test(g)
    if (dayOf) {
      tops.forEach((r, i) => {
        if (!touched.has(r.id) || !homes.has(r.id)) return
        const at = wasAt.get(r.id) ?? 0
        const next = tops.slice(i + 1).find((o) => !touched.has(o.id) && wasAt.has(o.id))
        const prev = tops.slice(0, i).reverse().find((o) => !touched.has(o.id) && wasAt.has(o.id))
        const to = next && wasAt.get(next.id)! < at ? next : prev && wasAt.get(prev.id)! > at ? prev : null
        if (!to) return
        const g = groupOf(to)
        if (g !== groupOf(r) && inList(g) && inList(groupOf(r))) slots.set(r.id, g === 'own' ? dayOf.day : g === 'night' ? nightKey(dayOf.day) : g)
      })
    }
    const groups = new Map<string, NodeRow[]>()
    for (const r of tops) {
      const g = groupOf(r)
      const list = groups.get(g)
      if (list) list.push(r)
      else groups.set(g, [r])
    }
    for (const list of groups.values()) {
      if (!list.some((r) => touched.has(r.id))) continue
      const kept = (r: NodeRow) => all[r.id]?.slotRank ?? null
      const fixed = list.filter((r) => !touched.has(r.id))
      // The others already have an order of their own that says what is drawn: the moved ones
      // go between. Else every line of the group is given its place as drawn.
      if (fixed.every((r, i) => kept(r) !== null && (i === 0 || kept(fixed[i - 1]!)! < kept(r)!))) {
        let last: string | null = null
        list.forEach((r, i) => {
          if (!touched.has(r.id)) return void (last = kept(r))
          const next = list.slice(i + 1).find((o) => !touched.has(o.id))
          last = between(last, next ? kept(next) : null)
          ranked.set(r.id, last)
        })
      } else {
        const ranks = ranksBetween(null, null, list.length)
        list.forEach((r, i) => ranked.set(r.id, ranks[i]!))
      }
    }
  }
  const out: NodeRow[] = []
  for (const r of [...changed].sort(byRank)) {
    let back = r
    if (r.parentId === null) {
      const home = homes.get(r.id)
      const stored = all[r.id]
      if (home) back = { ...r, parentId: home.parentId, rank: home.rank, slot: r.deletedAt === null && slots.has(r.id) ? slots.get(r.id)! : r.slot }
      else {
        // (A new line has no pad: it is the Inbox's, whatever line it was typed under.)
        const place = stored ? after(r) : null
        if (place) back = { ...r, ...place, slot: tag(r) }
        else if (stored) back = { ...r, parentId: stored.parentId, rank: stored.rank, slot: tag(r) }
        else back = { ...r, parentId: into, rank: fresh.get(r.id)!, slot: tag(r) }
      }
      const rank = ranked.get(r.id)
      if (rank !== undefined) back = { ...back, slotRank: rank }
      // A line the view gave a slot (one that joined it, or moved to another of a day's
      // groups) is out of Later: scheduled or in Later, never both.
      if (back.slot && back.slot !== (stored?.slot ?? null)) back = offLater(back)
    }
    const was = all[r.id]
    if (was && view.archived.has(r.id) && back.deletedAt === null) back = { ...back, deletedAt: was.deletedAt }
    if (was && sameRow({ ...back, updatedAt: was.updatedAt }, was)) continue
    out.push(back)
  }
  // The lines of a group that were given their place with the moved one.
  const stamp = changed.reduce((max, r) => (r.updatedAt > max ? r.updatedAt : max), '')
  for (const [id, rank] of ranked) {
    const was = all[id]
    if (now.has(id) || !was || was.slotRank === rank) continue
    out.push({ ...was, slotRank: rank, updatedAt: stamp })
  }
  if (view.archived.size === 0) return out
  // What the view holds after the op: a live line with an archived one over it goes with it.
  const held: Record<string, NodeRow> = { ...rows }
  for (const r of changed) held[r.id] = r
  for (const id in held) {
    const r = held[id]!
    if (view.archived.has(id) || r.deletedAt !== null) continue
    let over: string | null = null
    let up = r.parentId ? held[r.parentId] : undefined
    for (let n = 0; up && n < 64 && over === null; n++) {
      if (view.archived.has(up.id)) over = all[up.id]!.deletedAt
      up = up.parentId ? held[up.parentId] : undefined
    }
    if (over === null) continue
    const at = out.findIndex((o) => o.id === id)
    if (at >= 0) out[at] = { ...out[at]!, deletedAt: over }
    else out.push({ ...r, deletedAt: over, updatedAt: stamp })
  }
  return out
}

// What an hour's row shows: the line on top of its list, and how many more of its own
// lines follow it (the row says "+2"). Only the lines put in the hour count; what is under
// them is theirs (Kevin, 2026-11-25: a few items picked for the hour). An archived line
// counts where it was. A cancelled line does not (Kevin, 2026-12-27): the hour's box and row
// say nothing of it, so an hour with only cancelled lines is drawn as an empty one.
export function slotProgress(all: Rows, slot: string): { top: NodeRow | undefined; more: number; count: SlotCount } {
  const tops = slotTops(all, slot).filter((r) => !r.cancelled)
  const done = tops.filter((r) => r.done).length
  return { top: tops[0], more: Math.max(0, tops.length - 1), count: { done, open: tops.length - done } }
}

// The hour's current item, as the open hour draws its card (hourCard): the first of its own
// lines that is not done or archived. `left` is how many such lines it has, the
// current one among them. The Mac app's sidebar says it without opening the hour.
export function slotCurrent(all: Rows, slot: string): { line: NodeRow | undefined; left: number } {
  const open = slotOpenTops(all, slot)
  return { line: open[0], left: open.length }
}

// An hour's own lines that are left to do, in its order: what its card goes through, and
// what the hour's notification lists (hours/chime.ts).
export function slotOpenTops(all: Rows, slot: string): NodeRow[] {
  return rowsByOutline(all, `slotOpenTops ${slot}`, () => {
    const { archived } = slotShown(all, slot)
    return slotTops(all, slot).filter((r) => !r.done && r.deletedAt === null && !archived.has(r.id))
  })
}

// The archived lines an hour's or a day's view draws alive (scopeSlot's `archived`), for what
// asks only that: kept by the table's outline, so the view is not made for each key typed.
export function slotArchived(all: Rows, slot: string): ReadonlySet<string> {
  return byOutline(all, `viewArchived ${slot}`, () => scopeSlot(all, slot).archived)
}

// What "Fresh start" on an hour does (Kevin, 2026-11-27): every line put in the hour that
// is not crossed out, archived ones left alone, with the slot it has once this hour is
// taken off it. A line in a run of hours keeps the others. With `start` (the hour days start
// at), a line in no other hour keeps the hour's day, with no hour: it leaves the hour, not
// the day, and is still in that day's Today (2026-11-29).
export function slotLeftovers(all: Rows, slot: string, start?: number): { id: string; slot: string | null }[] {
  return slotLines(all, slot, true)
    .filter((r) => r.deletedAt === null && !r.done)
    .map((r) => ({ id: r.id, slot: slotWithout(r.slot, slot, start) }))
}

// A line's slot once one hour is taken off it: its other hours, or with `start` the hour's
// day alone, else nothing.
export function slotWithout(slot: string | null | undefined, hourKey: string, start?: number): string | null {
  return slotOfHours(slotHours(slot).filter((h) => h !== hourKey)) ?? (start === undefined ? null : drawnDay(hourKey, start))
}

function hourWord(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12
  return `${h}${hour < 12 ? 'am' : 'pm'}`
}

// "Mon 23 Nov, 2pm": how a line's hour reads in the pad; a run reads "Mon 23 Nov, 2pm-5pm",
// to the hour it ends at. `today` (a day key) turns its own day into "Today", and the days
// on either side into "Yesterday" and "Tomorrow" (Kevin, 2026-11-27). Hours apart
// read "Today 9am, 2pm-5pm": the day once, and a semicolon before another day.
// The hours of a slot with no day: "9am", "9am-11am, 3pm". A recurring item's template says
// its instances' hours this way (repeat.ts).
export function slotHoursLabel(slot: string | null | undefined): string {
  return slotRuns(slot)
    .map((p) => (p.hours > 1 ? `${hourWord(p.hour)}-${hourWord((p.hour + p.hours) % 24)}` : hourWord(p.hour)))
    .join(', ')
}

// `today` is the day as Hours draws it, and `start` the hour its days start at: an hour
// before the day start belongs to the day before, so at 1am, with days that start at 6am,
// 1am is "Today 1am" and not tomorrow's (Kevin, 2026-11-30).
// `nowHour` (an hour key) says "Now" in place of the day when that day's only run of hours
// covers it: "Now 3pm", "Now 2pm-5pm" (Kevin, 2026-11-30). Chips get it through slotChip.
export function slotLabel(slot: string, today?: string, start = 0, nowHour?: string): string {
  const only = daySlot(slot)
  if (only) {
    if (today && only === today) return 'Today'
    if (today && only === shiftDay(today, -1)) return 'Yesterday'
    if (today && only === shiftDay(today, 1)) return 'Tomorrow'
    const [y = 1970, m = 1, d = 1] = only.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' })
  }
  const night = nightSlot(slot)
  if (night) {
    if (today && night === today) return 'Tonight'
    if (today && night === shiftDay(today, -1)) return 'Last night'
    if (today && night === shiftDay(today, 1)) return 'Tomorrow night'
    const [y = 1970, m = 1, d = 1] = night.split('-').map(Number)
    return `${new Date(y, m - 1, d).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' })}, night`
  }
  const days: { day: string; hours: string[]; now: boolean }[] = []
  for (const p of slotRuns(slot)) {
    const hour = p.hours > 1 ? `${hourWord(p.hour)}-${hourWord((p.hour + p.hours) % 24)}` : hourWord(p.hour)
    const now = nowHour !== undefined && slotCovers(slotKey(p.day, p.hour, p.hours), nowHour)
    const day = p.hour < start ? shiftDay(p.day, -1) : p.day
    const last = days[days.length - 1]
    if (last?.day === day) {
      last.hours.push(hour)
      last.now = false
    } else days.push({ day, hours: [hour], now })
  }
  // Hours kept for the copies of a template's line have no day to say.
  if (onRepeatDay(slot)) return slotHoursLabel(slot)
  const near = today ? { [shiftDay(today, -1)]: 'Yesterday', [today]: 'Today', [shiftDay(today, 1)]: 'Tomorrow' } : {}
  return days
    .map(({ day, hours, now }) => {
      const word = now ? 'Now' : near[day]
      if (word) return `${word} ${hours.join(', ')}`
      const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
      const name = new Date(y, m - 1, d).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' })
      return `${name}, ${hours.join(', ')}`
    })
    .join('; ')
}

// How a line's chip reads at this moment: slotLabel with "Now" for the hour the clock is in.
// `day` is Hours' day (the calendar's by default) and `start` the hour its days start at:
// every day word is read against them (slotLabel).
export function slotChip(slot: string, day?: string, now: Date = new Date(), start = 0): string {
  return slotLabel(slot, day ?? todayKey(now), start, slotKey(todayKey(now), now.getHours()))
}

// True once every hour a slot covers has ended, device local time: a line still open in it
// is overdue, and its hour chip says so (Kevin, 2026-11-27).
export function slotPast(slot: string | null | undefined, now: Date = new Date(), start = 0): boolean {
  // A day with no hour is over once the day after it has started.
  // (A night too: nothing makes it late by the clock before that.)
  const only = daySlot(slot) ?? nightSlot(slot)
  if (only) return slotKey(shiftDay(only, 1), start) <= slotKey(todayKey(now), now.getHours())
  const last = slotHours(slot).at(-1)
  return last !== undefined && last < slotKey(todayKey(now), now.getHours())
}

// The day key `n` days from a day key, by the calendar (month and year ends included).
function shiftDay(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return todayKey(new Date(y, m - 1, d + n))
}

// Today's calendar day as a day key, device local time.
export function todayKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// The current item of an open hour is drawn as a card (Kevin, 2026-12-01, rounds 5 and 6):
// the first top-level line that is not done, with what is shown under it. A done
// or cancelled line and an archived one (`skip`) are never it, so an hour with everything
// done has no card. Given the lines as drawn, top down, with their depths: where each of the
// card's lines sits in it.
export type CardPlace = 'only' | 'first' | 'mid' | 'last'
export function hourCard(visible: readonly { id: string; depth: number }[], rows: Rows, skip?: ReadonlySet<string>): Map<string, CardPlace> {
  const out = new Map<string, CardPlace>()
  const at = visible.findIndex(({ id, depth }) => {
    const r = rows[id]
    return depth === 0 && r !== undefined && !r.done && !skip?.has(id)
  })
  if (at < 0) return out
  let end = at + 1
  while (end < visible.length && visible[end]!.depth > 0) end++
  for (let i = at; i < end; i++) out.set(visible[i]!.id, end === at + 1 ? 'only' : i === at ? 'first' : i === end - 1 ? 'last' : 'mid')
  return out
}
