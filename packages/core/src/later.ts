// Later as a view of the store (Kevin, 2026-12-09): every line with a reminder, from every
// pad, each with what is under it. Now first (the lines whose day has come), then the days
// ahead, earliest first. The store shows it the way it shows the Archive (scopeArchive),
// so the pad's own editor draws it and every edit to a line works.
//
// A line stays in its pad: the view keeps no place for it, only an order of its own
// (`laterRank`, boomerang.ts). So a move among the top-level lines here changes that order
// and nothing else, and it stays within the line's group: a line dragged out of its day is
// back at that day's near edge. Giving a line another day is the picker's, not a drag's.
import { sameRow, type NodeRow, type Rows } from './types'
import { buildIndex, childrenOf, compareSiblings, descendantIds } from './tree'
import { between, ranksBetween } from './rank'
import { FOREVER, NOW, isBoomeranged, laterGroup, laterOrder } from './boomerang'
import { dayKey, dayPlace, parseDayKey, scopeSlot, type DayKey, type When } from './slot'

export interface LaterView {
  rows: Rows
  // The top-level lines, in order: Now's, then each day's.
  tops: readonly string[]
  // The first top-level line of each group, with NOW or the day: where a heading is drawn.
  heads: ReadonlyMap<string, string>
  // The group of each top-level line of Later's own (NOW or its day): the groups fold.
  groups: ReadonlyMap<string, string>
  // What else is ahead (Kevin, 2026-12-10: Later is a tab of Today, and Future Dates and
  // Recurring are there with it): the top-level lines given to a later day, earliest first,
  // and the templates of the recurring items; each with its section. The lines of the later
  // days come first, over Later's own (Kevin, 2026-12-10, later the same day: "Future Dates
  // should be at the top"), the templates last.
  // They are in the view to be read and edited where they are: nothing here moves one.
  extra: ReadonlyMap<string, LaterExtra>
  // The day the view was asked for, when it holds what else is ahead.
  day: DayKey | null
}
export type LaterExtra = 'upcoming' | 'recurring'
// Later is two tabs since 2026-12-11 (Kevin: "Today/Future/Remind"): Remind is Later's own
// lines (the reminders, Now and each day ahead), Future the lines given to a later day and
// the recurring items' templates. A view asked for with no part holds both, as before.
export type LaterPart = 'future' | 'remind'

// A lifted line is the same object for as long as its row and its place in the view are.
const raised = new WeakMap<NodeRow, NodeRow>()
function raise(r: NodeRow, rank: string): NodeRow {
  let l = raised.get(r)
  if (!l || l.rank !== rank) raised.set(r, (l = { ...r, parentId: null, rank }))
  return l
}

const views = new WeakMap<Rows, Map<string, LaterView>>()
// `key` is the day's key (its day and the hour it starts at): with it the view also holds
// the lines given to a later day and the templates (`extra`); without, Later's own only.
// `part`: one of the two tabs alone (Remind needs no key; Future is empty without one).
export function scopeLater(all: Rows, today: string, key: string | null = null, part: LaterPart | null = null): LaterView {
  let byDay = views.get(all)
  if (!byDay) views.set(all, (byDay = new Map()))
  if (part === 'remind') key = null
  const cached = `${today}|${key ?? ''}|${part ?? ''}`
  const had = byDay.get(cached)
  if (had) return had
  const index = buildIndex(all)
  // A line under one that is in Later is listed under it, not on its own; a line under a
  // template is the template's.
  const covered = (id: string): boolean => {
    let p = index.parentOf.get(id) ?? null
    for (let hops = 0; p !== null && hops < 1000; hops++) {
      const r = all[p]
      if (r && !r.pad && r.due) return true
      p = index.parentOf.get(p) ?? null
    }
    return false
  }
  let tops = laterOrder(all, today).filter((r) => !covered(r.id))
  // What else is ahead, as the day's view lists it; a line Later already holds is left out.
  const extra = new Map<string, LaterExtra>()
  const ahead: NodeRow[] = []
  const templates: NodeRow[] = []
  const day = parseDayKey(key)
  if (day) {
    const mine = new Set(tops.map((r) => r.id))
    for (const part of ['upcoming', 'recurring'] as const) {
      const shown = scopeSlot(all, dayKey(day.day, day.start, part))
      const list = [...shown.homes.keys()].map((id) => shown.rows[id]!).sort(compareSiblings)
      for (const v of list) {
        const r = all[v.id]
        if (!r || r.deletedAt !== null || mine.has(r.id) || covered(r.id)) continue
        extra.set(r.id, part)
        ;(part === 'upcoming' ? ahead : templates).push(r)
      }
    }
  }
  // (Future leaves Later's own lines out; a line with a reminder is still Remind's alone.)
  if (part === 'future') tops = []
  const ranks = ranksBetween(null, null, ahead.length + tops.length + templates.length)
  const rows: Record<string, NodeRow> = {}
  const heads = new Map<string, string>()
  const groups = new Map<string, string>()
  const aside = (r: NodeRow, rank: string) => {
    rows[r.id] = raise(r, rank)
    for (const id of descendantIds(index, r.id)) {
      const d = all[id]!
      if (d.deletedAt !== null) continue
      const p = index.parentOf.get(id) ?? null
      rows[id] = d.parentId === p ? d : { ...d, parentId: p }
    }
  }
  ahead.forEach((r, i) => aside(r, ranks[i]!))
  let group = ''
  tops.forEach((r, i) => {
    rows[r.id] = raise(r, ranks[ahead.length + i]!)
    const g = laterGroup(r.due!, today)
    groups.set(r.id, g)
    if (g !== group) heads.set(r.id, g)
    group = g
    for (const id of descendantIds(index, r.id)) {
      const d = all[id]!
      const p = index.parentOf.get(id) ?? null
      rows[id] = d.parentId === p ? d : { ...d, parentId: p }
    }
  })
  templates.forEach((r, i) => aside(r, ranks[ahead.length + tops.length + i]!))
  const view: LaterView = { rows, tops: tops.map((r) => r.id), heads, groups, extra, day }
  byDay.set(cached, view)
  return view
}

// The rows an op changed in Later's view, back in table terms:
//   - a top-level line of the view stays where it is in its pad. Moved among the top-level
//     lines, it takes a new place in Later's order, within its own group.
//   - a line made at the top level (Enter, a paste) goes to the top of the Inbox, with the
//     day of the top-level line above it (the one below, with none above; today, with no
//     line in the view at all): a new line has no pad (Kevin, 2026-12-10). One brought up to
//     the top level goes beside that line, in its pad, with its day.
//   - everything else (a line's words and state, a line under another, a line put under
//     another) is stored as the op left it.
// A row that ends up as the table has it is left out. `now` stamps the rows that only take
// a new place in the order.
// `give`: the reminder's day a line made at the top level is to take, by its id, in place of
// the one the line beside it would hand it (the floating + dropped at the top of a group:
// the group's day).
export function unscopeLater(all: Rows, view: LaterView, changed: readonly NodeRow[], today: string, now: () => string, give: ReadonlyMap<string, When> | null = null): NodeRow[] {
  const byId = new Map(changed.map((r) => [r.id, r]))
  const cur = (id: string): NodeRow | undefined => byId.get(id) ?? view.rows[id]
  const wasTop = new Set(view.tops)
  const ids = new Set([...Object.keys(view.rows), ...byId.keys()])
  // (What else is ahead is no line of Later's order: each stays where it is, see below.)
  const aside = (id: string) => view.extra.has(id) && cur(id)?.parentId === null
  const tops: NodeRow[] = []
  for (const id of ids) {
    const r = cur(id)
    if (r && r.parentId === null && r.deletedAt === null && !aside(id)) tops.push(r)
  }
  tops.sort(compareSiblings)
  // A line that is a top-level line of the view before and after is "kept": it has a place
  // in its pad and a day. The others at the top level are placed beside one of those.
  const kept = (r: NodeRow) => wasTop.has(r.id) && !!r.due && r.due !== FOREVER && !!all[r.id]
  const index = buildIndex(all)
  const placed = new Map<string, NodeRow>()
  const last = new Map<string, string>() // per anchor, the rank the last line placed after it took
  const firstKept = tops.find(kept)
  // The top-level lines as they are drawn after the op, the ones that are no part of Later's
  // order too: a line made at the top level is for the line right above it (the one below,
  // with none above).
  const drawn = [...ids].map((id) => cur(id)).filter((r): r is NodeRow => !!r && r.parentId === null && r.deletedAt === null).sort(compareSiblings)
  const fixed = (r: NodeRow) => kept(r) || aside(r.id)
  const near = (r: NodeRow): NodeRow | undefined => {
    const at = drawn.indexOf(r)
    for (let i = at - 1; i >= 0; i--) if (fixed(drawn[i]!)) return drawn[i]
    for (let i = at + 1; i < drawn.length; i++) if (fixed(drawn[i]!)) return drawn[i]
    return undefined
  }
  // The lines made beside one given to a later day, which they share.
  const joined = new Set<string>()
  let anchor: NodeRow | undefined
  for (const r of tops) {
    if (kept(r)) {
      anchor = r
      continue
    }
    // Made for a day it was told (the top of a group): the Inbox's, with that day.
    const told = all[r.id] ? undefined : give?.get(r.id)?.due
    if (told) {
      const first = childrenOf(index, null)[0]
      const rank = between(last.get('') ?? null, first?.rank ?? null)
      last.set('', rank)
      placed.set(r.id, { ...r, parentId: null, rank, due: told, laterRank: null })
      continue
    }
    // A line of Later an op took the reminder off (an hour typed in front of it): it has no
    // place here any more and stays where it is in its pad.
    if (wasTop.has(r.id) && all[r.id] && !r.due) continue
    // Made beside a line given to a later day: the Inbox's, for that line's day and hours.
    // (Beside a template it is for now: a template has no day to share.)
    const beside = near(r)
    const over = beside && aside(beside.id) ? beside : undefined
    if (over && !all[r.id]) {
      const first = childrenOf(index, null)[0]
      const rank = between(last.get('') ?? null, first?.rank ?? null)
      last.set('', rank)
      const shares = view.extra.get(over.id) === 'upcoming' && !!over.slot
      placed.set(r.id, { ...r, parentId: null, rank, due: shares || r.slot ? null : today, slot: shares ? over.slot : r.slot, laterRank: null })
      if (shares) joined.add(r.id)
      continue
    }
    // Brought up from under a line given to a later day: beside it in its pad, with its day.
    if (over && all[over.id] && view.extra.get(over.id) === 'upcoming') {
      const parent = index.parentOf.get(over.id) ?? null
      const sibs = childrenOf(index, parent)
      const at = sibs.findIndex((x) => x.id === over.id)
      const rank = between(last.get(over.id) ?? all[over.id]!.rank, sibs[at + 1]?.rank ?? null)
      last.set(over.id, rank)
      placed.set(r.id, { ...r, parentId: parent, rank, due: null, slot: over.slot, laterRank: null })
      continue
    }
    const by = anchor ?? firstKept
    // (A new line has no pad: it is the Inbox's, with the day of the line it was made beside.)
    if (!by || !all[r.id]) {
      const first = childrenOf(index, null)[0]
      const rank = between(last.get('') ?? null, first?.rank ?? null)
      last.set('', rank)
      // (One typed with an hour in front is for that hour, not for Later.)
      placed.set(r.id, { ...r, parentId: null, rank, due: r.slot ? null : (by?.due ?? today), laterRank: null })
      continue
    }
    const home = all[by.id]!
    const parent = index.parentOf.get(by.id) ?? null
    const sibs = childrenOf(index, parent)
    const at = sibs.findIndex((s) => s.id === by.id)
    let rank: string
    if (anchor) {
      rank = between(last.get(by.id) ?? home.rank, sibs[at + 1]?.rank ?? null)
      last.set(by.id, rank)
    } else {
      rank = between(last.get(`<${by.id}`) ?? sibs[at - 1]?.rank ?? null, home.rank)
      last.set(`<${by.id}`, rank)
    }
    // It takes that line's day in place of a day or an hour of its own.
    placed.set(r.id, { ...r, parentId: parent, rank, due: by.due, slot: null, slotRank: null, laterRank: null })
  }
  // Later's order, as the ranks have to run: the furthest day first, Now last, each group
  // in the order it is drawn in after the op.
  const groups = new Map<string, NodeRow[]>()
  for (const r of tops) {
    const due = (placed.get(r.id) ?? r).due
    if (!due || due === FOREVER) continue
    const g = laterGroup(due, today)
    const list = groups.get(g)
    if (list) list.push(r)
    else groups.set(g, [r])
  }
  const order = [...groups.keys()].sort((a, b) => (a === NOW ? 1 : b === NOW ? -1 : a > b ? -1 : 1)).flatMap((g) => groups.get(g)!)
  const moved = (r: NodeRow) => placed.has(r.id) || r.rank !== view.rows[r.id]?.rank
  const ranked = new Map<string, string>()
  if (order.some(moved)) {
    // The ranks as they stand hold when every line that did not move has one and they run
    // in order; else every line of Later is given a new one.
    let ok = true
    let prev: string | null = null
    for (const r of order) {
      if (moved(r)) continue
      if (r.laterRank === null || (prev !== null && r.laterRank <= prev)) {
        ok = false
        break
      }
      prev = r.laterRank
    }
    if (!ok) ranksBetween(null, null, order.length).forEach((rank, i) => ranked.set(order[i]!.id, rank))
    else {
      let i = 0
      let lo: string | null = null
      while (i < order.length) {
        if (!moved(order[i]!)) {
          lo = order[i]!.laterRank
          i++
          continue
        }
        let j = i
        while (j < order.length && moved(order[j]!)) j++
        const hi = j < order.length ? order[j]!.laterRank : null
        ranksBetween(lo, hi, j - i).forEach((rank, k) => ranked.set(order[i + k]!.id, rank))
        i = j
      }
    }
  }
  // A line made beside one given to a later day keeps the place it was made at among the
  // lines of that day and hour: the order a day's view has of its own (`slotRank`, as
  // unscopeSlot gives it). The others of its group have theirs when they run in order as
  // they are drawn; else each line of the group is given its place.
  const slotRanked = new Map<string, string>()
  if (joined.size > 0 && view.day) {
    const firstOf = (r: NodeRow) => dayPlace(placed.get(r.id) ?? r, view.day!)?.first ?? ''
    const ahead = drawn.filter((r) => joined.has(r.id) || (view.extra.get(r.id) === 'upcoming' && !!all[r.id]))
    const byFirst = new Map<string, NodeRow[]>()
    for (const r of ahead) {
      const f = firstOf(r)
      const list = byFirst.get(f)
      if (list) list.push(r)
      else byFirst.set(f, [r])
    }
    for (const list of byFirst.values()) {
      if (!list.some((r) => joined.has(r.id))) continue
      const had = (r: NodeRow) => all[r.id]?.slotRank ?? null
      const fixed = list.filter((r) => !joined.has(r.id))
      if (fixed.every((r, i) => had(r) !== null && (i === 0 || had(fixed[i - 1]!)! < had(r)!))) {
        let lo: string | null = null
        list.forEach((r, i) => {
          if (!joined.has(r.id)) return void (lo = had(r))
          const next = list.slice(i + 1).find((o) => !joined.has(o.id))
          lo = between(lo, next ? had(next) : null)
          slotRanked.set(r.id, lo)
        })
      } else ranksBetween(null, null, list.length).forEach((rank, i) => slotRanked.set(list[i]!.id, rank))
    }
    for (const [id, slotRank] of slotRanked) {
      const put = placed.get(id)
      if (put) placed.set(id, { ...put, slotRank })
    }
  }
  const out: NodeRow[] = []
  const done = new Set<string>()
  const push = (back: NodeRow) => {
    done.add(back.id)
    const was = all[back.id]
    if (was && sameRow({ ...back, updatedAt: was.updatedAt }, was)) return
    out.push(back)
  }
  for (const r of changed) {
    const put = placed.get(r.id)
    // A line given to a later day, or a template: its words and state as the op left them,
    // its place in its pad as it was.
    if (aside(r.id) && all[r.id]) push({ ...r, parentId: all[r.id]!.parentId, rank: all[r.id]!.rank, slotRank: slotRanked.get(r.id) ?? r.slotRank })
    else if (put) push({ ...put, laterRank: ranked.get(r.id) ?? put.laterRank })
    else if (wasTop.has(r.id) && r.parentId === null && all[r.id]) {
      const was = all[r.id]!
      // (A line whose reminder an op took off has no place in the order.)
      push({ ...r, parentId: was.parentId, rank: was.rank, laterRank: r.due ? (ranked.get(r.id) ?? r.laterRank) : null })
    } else push(r)
  }
  // The lines that only took a new place in the order.
  for (const [id, laterRank] of ranked) {
    if (done.has(id)) continue
    const was = all[id]
    const put = placed.get(id)
    if (put) push({ ...put, laterRank })
    else if (was && was.laterRank !== laterRank) push({ ...was, laterRank, updatedAt: now() })
  }
  // And the lines of a later day that were given their place with a new one.
  for (const [id, slotRank] of slotRanked) {
    const was = all[id]
    if (done.has(id) || !was || was.slotRank === slotRank) continue
    push({ ...was, slotRank, updatedAt: now() })
  }
  return out
}

// Whether a row is one Later lists (a reminder that is not a template's).
export function inLater(r: NodeRow | undefined): boolean {
  return isBoomeranged(r) && r.due !== FOREVER
}
