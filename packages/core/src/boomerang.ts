// Later: a line with a reminder. It carries the day in `due` ('YYYY-MM-DD', no hour) and
// stays where it is, in its pad, with everything under it (Kevin, 2026-12-09; from
// 2026-11-25 until then a line sent out left its pad for the root and was delivered back).
// The apps call it Later; the code keeps the name boomerang.
//
// While the day is ahead the line is "away": its pad still shows it, with a flag that says
// the day, but the Inbox leaves its own away lines out, and no count, Sort or widget takes
// an away line for one that is waiting. From the day on the line is "back": underlined in
// its pad and listed in Later's Now. Nothing is written when the day comes: whether a line
// is away or back is read off its day and today's. "Now" is a reminder for today.
//
// Later is a view of its own (later.ts): Now on top, then the days ahead, each in an order
// of its own kept in `laterRank`. The ranks run against the days: a later day's lines rank
// before an earlier day's, and those before Now's. So within a day a new line goes to the
// end, and when a day comes its lines are at the top of Now with no write.
//
// A day here is Hours' day: it starts at the day start setting.
import type { NodeRow, OpCtx, Rows } from './types'
import { buildIndex, isLive, topmost, type FlatRow } from './tree'
import { between } from './rank'

const DAY = /^\d{4}-\d{2}-\d{2}$/

// The day of a line that never comes back: a recurring item's template (repeat.ts).
export const FOREVER = '9999-12-31'

// What a group of Later that is not a day ahead is called: the lines whose day has come.
export const NOW = 'now'

// Whether the row has a reminder, come or not (a template has one that never comes).
export function isBoomeranged(r: NodeRow | undefined): r is NodeRow {
  return isLive(r) && !!r.due && !r.pad
}

// Away: its day is still ahead (a template's always is). With no `today` every reminder
// counts as ahead, which is the safe reading for a caller that cannot say the day.
export function isAway(r: NodeRow | undefined, today?: string): boolean {
  return !!r && !!r.due && !r.pad && (today === undefined || r.due > today)
}

// Back: its day has come, and the reminder is still on.
export function isBack(r: NodeRow | undefined, today: string): boolean {
  return !!r && !!r.due && !r.pad && r.due <= today
}

// The group of Later a reminder is in: NOW, or its day.
export function laterGroup(due: string, today: string): string {
  return due <= today ? NOW : due
}

// Later's lines in the order Later lists them: Now first, then the days ahead, earliest
// first; within a group by `laterRank`, a line with none after those that have one (by
// day, newest first, then id: what a build from before left). Templates are not Later's.
export function laterOrder(all: Rows, today: string): NodeRow[] {
  const out: NodeRow[] = []
  for (const id in all) {
    const r = all[id]!
    if (isBoomeranged(r) && r.due !== FOREVER) out.push(r)
  }
  const group = (r: NodeRow) => (r.due! <= today ? '' : r.due!)
  return out.sort((a, b) => {
    const ga = group(a)
    const gb = group(b)
    if (ga !== gb) return ga < gb ? -1 : 1
    if (a.laterRank !== b.laterRank) {
      if (a.laterRank === null) return 1
      if (b.laterRank === null) return -1
      return a.laterRank < b.laterRank ? -1 : 1
    }
    if (a.due !== b.due) return a.due! > b.due! ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

// A rank for a line that joins `due`'s group: at the top of Now, or at the end of a day
// ahead. The ranks run against the days (see the top of the file), so it is one after every
// rank of that day and the days after it, and before every rank of the days before it. When
// the ranks at hand do not allow that (a drag put them out of step), the day's own end wins.
export function laterRankFor(all: Rows, due: string, today: string, skip: ReadonlySet<string> = new Set()): string {
  const now = due <= today
  let lo: string | null = null // the last rank that has to stay before it
  let hi: string | null = null // the first rank that has to stay after it
  for (const id in all) {
    const r = all[id]!
    if (skip.has(id) || !isBoomeranged(r) || r.due === FOREVER || r.laterRank === null) continue
    const before = now ? r.due! > today : r.due! >= due
    if (before) {
      if (lo === null || r.laterRank > lo) lo = r.laterRank
    } else if (hi === null || r.laterRank < hi) hi = r.laterRank
  }
  if (lo !== null && hi !== null && lo >= hi) hi = null
  return between(lo, hi)
}

// A line is scheduled or in Later, never both (Kevin, 2026-12-11): a line that is given a
// day, an hour or a night loses its reminder, and one given a reminder loses its slot (see
// `boomerang`). This is the first half, for whatever writes a slot: the row as it is to be
// stored once it has one. A template's day is no reminder and stays. Lines that had both
// before that day are left as they are until one of the two is set again.
export function offLater<R extends NodeRow>(r: R): R {
  if (!r.due || r.due === FOREVER || r.repeat) return r
  return { ...r, due: null, laterRank: null }
}

// Give lines (each with what is under it) a reminder for `due`. They stay where they are. A
// reminder takes the line out of its day, hour or night, since Later is where it waits
// (Kevin, 2026-12-11: scheduled or in Later, never both; until then Now, a reminder for a
// day that has come, left the hour alone). A line that has the day already
// is left as it is, a pad row and a template are never given one. Returns `all` itself for
// a day that is not one, or when nothing changes.
export function boomerang(all: Rows, ctx: OpCtx, ids: Iterable<string>, due: string, today?: string): Rows {
  if (!DAY.test(due) || due === FOREVER) return all
  const tops = topmost(buildIndex(all), ids).filter((id) => isLive(all[id]) && !all[id]!.pad && !all[id]!.repeat)
  let out = all
  const at = today ?? ''
  for (const id of tops) {
    const r = out[id]!
    const same = r.due !== null && laterGroup(r.due, at) === laterGroup(due, at)
    if (r.due === due && r.laterRank !== null && r.slot === null) continue
    const laterRank = same && r.laterRank !== null ? r.laterRank : laterRankFor(out, due, at, new Set([id]))
    out = { ...out, [id]: { ...r, due, laterRank, slot: null, slotRank: null, fresh: false, updatedAt: ctx.now() } }
  }
  return out
}

// Take the reminder off lines: each is only in its pad again. A template keeps its rule.
export function clearLater(all: Rows, ctx: OpCtx, ids: Iterable<string>): Rows {
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (!r || !r.due || r.due === FOREVER || r.repeat) continue
    out = { ...out, [id]: { ...r, due: null, laterRank: null, updatedAt: ctx.now() } }
  }
  return out
}

// The Inbox leaves out its own top-level lines that are away, each with what is under it:
// a line with no pad that waits for a day is seen in Later until then (Kevin, 2026-12-09).
// `keep` is the lines that stay whatever their day: the ones typed in or selected, until
// they are let go of. `rows` is the Inbox's view (parentId null at its top level).
export function hideAway(rows: Rows, today: string, keep: ReadonlySet<string> = new Set()): Rows {
  const gone = new Set<string>()
  for (const id in rows) {
    const r = rows[id]!
    if (r.parentId === null && !keep.has(id) && isAway(r, today)) gone.add(id)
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

// Where a group's heading goes in Later's view: the id of the first top-level row of each
// group, with NOW or its day. `flat` is the rows as drawn.
export function dueHeads(flat: readonly Pick<FlatRow, 'id' | 'depth'>[], rows: Rows, today?: string): Map<string, string> {
  const out = new Map<string, string>()
  let group: string | null = null
  for (const f of flat) {
    if (f.depth !== 0) continue
    // (A template's day is no day: it has no group.)
    const due = rows[f.id]?.due === FOREVER ? null : (rows[f.id]?.due ?? null)
    const g = due === null ? null : today === undefined ? due : laterGroup(due, today)
    if (g && g !== group) out.set(f.id, g)
    group = g
  }
  return out
}

export interface BoomerangGroup {
  due: string
  lines: NodeRow[]
}

// The lines with a reminder by day, earliest first, templates (FOREVER) last: what the
// picker's one-tap days and the timers read.
export function boomerangGroups(all: Rows): BoomerangGroup[] {
  const list: NodeRow[] = []
  for (const id in all) if (isBoomeranged(all[id])) list.push(all[id]!)
  list.sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : (a.laterRank ?? '~') < (b.laterRank ?? '~') ? -1 : (a.laterRank ?? '~') > (b.laterRank ?? '~') ? 1 : a.id < b.id ? -1 : 1))
  const out: BoomerangGroup[] = []
  for (const r of list) {
    const last = out.at(-1)
    if (last && last.due === r.due) last.lines.push(r)
    else out.push({ due: r.due!, lines: [r] })
  }
  return out
}

// The moment a day starts, in the device's local time.
export function dayStartAt(day: string, start: number): Date {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(y, m - 1, d, start)
}

// The mark on a line that just arrived (a captured line) goes: the line has been seen.
export function clearFresh(all: Rows, ctx: OpCtx, ids: Iterable<string>): Rows {
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (r && r.fresh) out = { ...out, [id]: { ...r, fresh: false, updatedAt: ctx.now() } }
  }
  return out
}

// A day as a heading, a flag and the toast say it: "Now", "Today", "Tomorrow", else
// "Fri, Nov 28" (with the year when it is not this one).
export function dueLabel(due: string, today: string): string {
  if (due === FOREVER) return 'Recurring'
  if (due === NOW) return 'Now'
  const [y = 1970, m = 1, d = 1] = due.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const [ty = 1970, tm = 1, td = 1] = today.split('-').map(Number)
  const next = new Date(ty, tm - 1, td + 1)
  if (date.getTime() === next.getTime()) return 'Tomorrow'
  if (due === today) return 'Today'
  return date.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric', ...(y !== ty ? { year: 'numeric' } : {}) })
}
