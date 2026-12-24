// All Items as a view of the store (Kevin, 2026-12-24: "a single screen I can hit Sort on"):
// every line of every pad, the Inbox's first and then each pad's in the order the pads have,
// each pad's lines as the pad has them, with what is under each. The apps call it All Items;
// the code says everything, since `all` is the table. The store shows it the way it shows
// Later (scopeLater), so the pad's own editor draws it and every edit to a line works.
//
// A pad's top-level lines are lifted to the top level of the view, under a heading that says
// the pad (`groups`: the group of each, `padGroup`). What a line is for (its day, its hour,
// its reminder) is said by the line itself, as in its pad. A recurring item's template is
// left out, as a pad on screen leaves it out: its place is Future. So is a blank line with
// nothing under it (a pad's spacer, or the empty line a new pad starts with), unless it is the
// one being typed in.
//
// The lines stay where they live. One made or moved at the top level of the view goes beside
// the line over it there, in that line's pad (unscopeEverything), so a line dragged from one
// pad's lines into another's has moved to that pad.
import { sameRow, type NodeRow, type Rows } from './types'
import { buildIndex, childrenOf, compareSiblings, descendantIds, isBlank } from './tree'
import { between, ranksBetween } from './rank'
import { FOREVER } from './boomerang'
import { listPads, type PadId } from './pads'

export interface EverythingView {
  rows: Rows
  // The top-level lines, in order: the Inbox's, then each pad's.
  tops: readonly string[]
  // The group of each top-level line: its pad's (padGroup).
  groups: ReadonlyMap<string, string>
}

// A pad as a group of the view, in one word: what its heading is known by and folds by.
const GROUP = 'pad:'
export const padGroup = (padId: PadId): string => `${GROUP}${padId ?? ''}`
// The pad a group names (null: the Inbox), or undefined for a word that is no pad's group.
export function groupPad(group: string): PadId | undefined {
  if (!group.startsWith(GROUP)) return undefined
  return group.length === GROUP.length ? null : group.slice(GROUP.length)
}

// A lifted line is the same object for as long as its row and its place in the view are.
const raised = new WeakMap<NodeRow, NodeRow>()
function raise(r: NodeRow, rank: string): NodeRow {
  let l = raised.get(r)
  if (!l || l.rank !== rank) raised.set(r, (l = { ...r, parentId: null, rank }))
  return l
}

const views = new WeakMap<Rows, EverythingView>()
// `keep`: rows to hold even when blank (the line being typed in, or selected).
export function scopeEverything(all: Rows, keep: ReadonlySet<string> = new Set()): EverythingView {
  const index = buildIndex(all)
  const spacer = (r: NodeRow | undefined): boolean => !!r && r.deletedAt === null && !r.pad && isBlank(r) && childrenOf(index, r.id).length === 0
  // (Only a blank line that is kept makes the view another one.)
  let plain = true
  for (const id of keep) if (spacer(all[id])) plain = false
  const had = plain ? views.get(all) : undefined
  if (had) return had
  const tops: NodeRow[] = []
  const groups = new Map<string, string>()
  for (const padId of [null, ...listPads(all).map((p) => p.id)]) {
    for (const r of childrenOf(index, padId)) {
      if (r.pad || r.due === FOREVER || (spacer(r) && !keep.has(r.id))) continue
      tops.push(r)
      groups.set(r.id, padGroup(padId))
    }
  }
  const ranks = ranksBetween(null, null, tops.length)
  const rows: Record<string, NodeRow> = {}
  tops.forEach((r, i) => {
    rows[r.id] = raise(r, ranks[i]!)
    for (const id of descendantIds(index, r.id)) {
      const d = all[id]!
      // A row whose stored parent was repaired by buildIndex keeps its effective parent.
      const p = index.parentOf.get(id) ?? null
      rows[id] = d.parentId === p ? d : { ...d, parentId: p }
    }
  })
  const view: EverythingView = { rows, tops: tops.map((r) => r.id), groups }
  if (plain) views.set(all, view)
  return view
}

// The rows an op changed in the view (`viewed`, out of `next`, the view it answered with), as
// the table is to have them:
//   - a top-level line the op left in place stays where it is in its pad, with whatever else
//     the op did to it (its words, its state, its day);
//   - a line the op made at the top level, brought up there or moved among the top-level
//     lines goes right after the line over it that stayed in place, in that line's pad (with
//     none over it: right before the first one under it; with none at all: the Inbox's top).
//     A line moved to the top of its own pad's lines goes before the first of them: it has
//     not left its pad for the one drawn over it;
//   - everything else (a line under another, a line put under another) is stored as the op
//     left it.
// A row that ends up as the table has it is left out.
export function unscopeEverything(all: Rows, view: EverythingView, viewed: readonly NodeRow[], next: Rows): NodeRow[] {
  const changed = new Map(viewed.map((r) => [r.id, r]))
  // In place: a top-level line of the view before and after, with the rank the view gave it.
  const stays = (r: NodeRow) => r.parentId === null && all[r.id] !== undefined && view.rows[r.id]?.parentId === null && view.rows[r.id]!.rank === r.rank
  const tops = Object.values(next).filter((r) => r.parentId === null && r.deletedAt === null).sort(compareSiblings)
  const index = buildIndex(all)
  // The rank a line gets beside one that stayed: after it and whatever was put there before
  // in this same step, or the other way, before it.
  const last = new Map<string, string>()
  const beside = (anchorId: string, after: boolean): { parentId: string | null; rank: string } => {
    const anchor = all[anchorId]!
    const parentId = index.parentOf.get(anchorId) ?? null
    const sibs = childrenOf(index, parentId)
    const i = sibs.findIndex((s) => s.id === anchorId)
    const key = `${anchorId}${after ? '>' : '<'}`
    const rank = after
      ? between(last.get(key) ?? anchor.rank, sibs[i + 1]?.rank ?? null)
      : between(i > 0 ? sibs[i - 1]!.rank : null, last.get(key) ?? anchor.rank)
    last.set(key, rank)
    return { parentId, rank }
  }
  const placed = new Map<string, { parentId: string | null; rank: string }>()
  const padOf = (id: string) => index.parentOf.get(id) ?? null
  // Each line to place, with the line it goes after or before. A line of the table that was
  // moved to the edge of its own pad's lines stays in its pad: the line on that side is its
  // neighbor, not the last line of the pad over it.
  const after: [NodeRow, string][] = []
  const before: [NodeRow, string][] = []
  const adrift: NodeRow[] = []
  tops.forEach((r, i) => {
    if (stays(r) || !changed.has(r.id)) return
    let prev: string | null = null
    let next: string | null = null
    for (let j = i - 1; j >= 0 && prev === null; j--) if (stays(tops[j]!)) prev = tops[j]!.id
    for (let j = i + 1; j < tops.length && next === null; j++) if (stays(tops[j]!)) next = tops[j]!.id
    const own = all[r.id] && view.rows[r.id]?.parentId === null ? padOf(r.id) : undefined
    if (prev !== null && (own === undefined || next === null || padOf(prev) === own || padOf(next) !== own)) after.push([r, prev])
    else if (next !== null) before.push([r, next])
    else adrift.push(r)
  })
  for (const [r, anchor] of after) placed.set(r.id, beside(anchor, true))
  // (Before a line, bottom up, so they end in the order they are drawn.)
  for (const [r, anchor] of before.reverse()) placed.set(r.id, beside(anchor, false))
  // No line of the view stayed: the Inbox's top.
  if (adrift.length > 0) {
    let hi = childrenOf(index, null)[0]?.rank ?? null
    for (const r of adrift.reverse()) {
      hi = between(null, hi)
      placed.set(r.id, { parentId: null, rank: hi })
    }
  }
  const out: NodeRow[] = []
  for (const r of viewed) {
    if (r.parentId !== null) {
      out.push(r)
      continue
    }
    const home = all[r.id]
    const to = placed.get(r.id)
    const back = to ? { ...r, parentId: to.parentId, rank: to.rank } : home ? { ...r, parentId: home.parentId, rank: home.rank } : r
    if (home && sameRow({ ...back, updatedAt: home.updatedAt }, home)) continue
    out.push(back)
  }
  return out
}
