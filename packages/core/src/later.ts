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

export interface LaterView {
  rows: Rows
  // The top-level lines, in order: Now's, then each day's.
  tops: readonly string[]
  // The first top-level line of each group, with NOW or the day: where a heading is drawn.
  heads: ReadonlyMap<string, string>
}

// A lifted line is the same object for as long as its row and its place in the view are.
const raised = new WeakMap<NodeRow, NodeRow>()
function raise(r: NodeRow, rank: string): NodeRow {
  let l = raised.get(r)
  if (!l || l.rank !== rank) raised.set(r, (l = { ...r, parentId: null, rank }))
  return l
}

const views = new WeakMap<Rows, Map<string, LaterView>>()
export function scopeLater(all: Rows, today: string): LaterView {
  let byDay = views.get(all)
  if (!byDay) views.set(all, (byDay = new Map()))
  const had = byDay.get(today)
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
  const tops = laterOrder(all, today).filter((r) => !covered(r.id))
  const ranks = ranksBetween(null, null, tops.length)
  const rows: Record<string, NodeRow> = {}
  const heads = new Map<string, string>()
  let group = ''
  tops.forEach((r, i) => {
    rows[r.id] = raise(r, ranks[i]!)
    const g = laterGroup(r.due!, today)
    if (g !== group) heads.set(r.id, g)
    group = g
    for (const id of descendantIds(index, r.id)) {
      const d = all[id]!
      const p = index.parentOf.get(id) ?? null
      rows[id] = d.parentId === p ? d : { ...d, parentId: p }
    }
  })
  const view: LaterView = { rows, tops: tops.map((r) => r.id), heads }
  byDay.set(today, view)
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
export function unscopeLater(all: Rows, view: LaterView, changed: readonly NodeRow[], today: string, now: () => string): NodeRow[] {
  const byId = new Map(changed.map((r) => [r.id, r]))
  const cur = (id: string): NodeRow | undefined => byId.get(id) ?? view.rows[id]
  const wasTop = new Set(view.tops)
  const ids = new Set([...Object.keys(view.rows), ...byId.keys()])
  const tops: NodeRow[] = []
  for (const id of ids) {
    const r = cur(id)
    if (r && r.parentId === null && r.deletedAt === null) tops.push(r)
  }
  tops.sort(compareSiblings)
  // A line that is a top-level line of the view before and after is "kept": it has a place
  // in its pad and a day. The others at the top level are placed beside one of those.
  const kept = (r: NodeRow) => wasTop.has(r.id) && !!r.due && r.due !== FOREVER && !!all[r.id]
  const index = buildIndex(all)
  const placed = new Map<string, NodeRow>()
  const last = new Map<string, string>() // per anchor, the rank the last line placed after it took
  const firstKept = tops.find(kept)
  let anchor: NodeRow | undefined
  for (const r of tops) {
    if (kept(r)) {
      anchor = r
      continue
    }
    const by = anchor ?? firstKept
    // (A new line has no pad: it is the Inbox's, with the day of the line it was made beside.)
    if (!by || !all[r.id]) {
      const first = childrenOf(index, null)[0]
      const rank = between(last.get('') ?? null, first?.rank ?? null)
      last.set('', rank)
      placed.set(r.id, { ...r, parentId: null, rank, due: by?.due ?? today, laterRank: null })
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
    placed.set(r.id, { ...r, parentId: parent, rank, due: by.due, laterRank: null })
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
    if (put) push({ ...put, laterRank: ranked.get(r.id) ?? put.laterRank })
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
  return out
}

// Whether a row is one Later lists (a reminder that is not a template's).
export function inLater(r: NodeRow | undefined): boolean {
  return isBoomeranged(r) && r.due !== FOREVER
}
