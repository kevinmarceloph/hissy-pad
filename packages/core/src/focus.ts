// Focus (Kevin, 2026-12-16): a few lines and what is under them, alone on the screen, to
// buckle down on. A view of the store like an hour's: the focused lines are lifted to the
// top level, each with its sub items, and every op of the pad works on them (scopeFocus).
// Their rows are written back where they live (unscopeFocus): a focused line keeps its place
// in its pad whatever moved it here, and a line made or brought up beside one goes right
// after it in its pad, and is focused too.
import { sameRow, type NodeRow, type Rows } from './types'
import { buildIndex, byOutline, childrenOf, compareSiblings, descendantIds, isLive, topmost } from './tree'
import { between, ranksBetween } from './rank'
import type { CardPlace } from './slot'

export interface FocusView {
  rows: Rows
  // The focused lines that are there, the ones under another of them left out, in the order
  // they have in the table.
  roots: string[]
}

// The lines over `id`, outermost first (a pad's row among them).
function chain(all: Rows, id: string): NodeRow[] {
  const index = buildIndex(all)
  const out: NodeRow[] = []
  let cur = index.parentOf.get(id) ?? null
  for (let hops = 0; cur !== null && hops < 1000; hops++) {
    const r = all[cur]
    if (!r) break
    out.unshift(r)
    cur = index.parentOf.get(cur) ?? null
  }
  return out
}

// The focused lines in the order the table has them: by the lines over each, level by level.
function inOrder(all: Rows, ids: readonly string[]): string[] {
  const paths = new Map(ids.map((id) => [id, [...chain(all, id), all[id]!]]))
  return [...ids].sort((a, b) => {
    const pa = paths.get(a)!
    const pb = paths.get(b)!
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      if (pa[i]!.id !== pb[i]!.id) return compareSiblings(pa[i]!, pb[i]!)
    }
    return pa.length - pb.length
  })
}

// The ones of `ids` that can be focused: live lines, none under another of them, in order.
export function focusRoots(all: Rows, ids: readonly string[]): string[] {
  const live = ids.filter((id) => isLive(all[id]))
  return inOrder(all, topmost(buildIndex(all), live))
}

// The Focus view (Kevin, 2026-12-23): every line that is being done, in any pad, as the lines
// to focus on. The ones under another of them come along with it, so they are left out.
// Marking one done or open again takes it out; a pad's row and a divider are never doing.
export function doingRoots(all: Rows): string[] {
  return byOutline(all, 'doing', () => focusRoots(all, Object.values(all).filter((r) => r.doing && !r.done && !r.pad && isLive(r)).map((r) => r.id)))
}

// What is over the focused lines, outermost first: the lines every one of them is under (a
// pad's row among them). Lines of two places share none, or only the top of the way down.
export function focusTrail(all: Rows, ids: readonly string[]): NodeRow[] {
  const roots = focusRoots(all, ids)
  if (roots.length === 0) return []
  let trail = chain(all, roots[0]!)
  for (const id of roots.slice(1)) {
    const other = chain(all, id)
    let n = 0
    while (n < trail.length && n < other.length && trail[n]!.id === other[n]!.id) n++
    trail = trail.slice(0, n)
  }
  return trail
}

// A focused line as the view has it: at the top level, with the view's own rank. Kept per
// source row, so a line that did not change is the same object each time the view is made.
const lifted = new WeakMap<NodeRow, NodeRow>()
function lift(r: NodeRow, rank: string): NodeRow {
  let l = lifted.get(r)
  if (!l || l.rank !== rank) lifted.set(r, (l = { ...r, parentId: null, rank }))
  return l
}

export function scopeFocus(all: Rows, ids: readonly string[]): FocusView {
  const index = buildIndex(all)
  const roots = focusRoots(all, ids)
  const ranks = ranksBetween(null, null, roots.length)
  const rows: Record<string, NodeRow> = {}
  roots.forEach((id, i) => {
    rows[id] = lift(all[id]!, ranks[i]!)
    for (const d of descendantIds(index, id)) {
      const row = all[d]!
      // A row whose stored parent was repaired by buildIndex keeps its effective parent.
      const p = index.parentOf.get(d) ?? null
      rows[d] = row.parentId === p ? row : { ...row, parentId: p }
    }
  })
  return { rows, roots }
}

// The rows an op changed in the view (`viewed`, out of `next`, the view it answered with),
// as the table is to have them. `before` is the view the op was given.
export function unscopeFocus(all: Rows, before: FocusView, viewed: readonly NodeRow[], next: Rows): NodeRow[] {
  const wasRoot = (id: string) => before.rows[id]?.parentId === null && all[id] !== undefined
  const tops = Object.values(next).filter((r) => r.parentId === null).sort(compareSiblings)
  const at = new Map(tops.map((r, i) => [r.id, i]))
  const index = buildIndex(all)
  // The rank a line gets beside a focused one: after it and whatever was put there before in
  // this same step, under the line that follows it in its pad (or the other way, before it).
  const last = new Map<string, string>()
  const beside = (anchorId: string, after: boolean): { parentId: string | null; rank: string } => {
    const anchor = all[anchorId]!
    const parentId = index.parentOf.get(anchorId) ?? anchor.parentId
    const sibs = childrenOf(index, parentId)
    const i = sibs.findIndex((s) => s.id === anchorId)
    const key = `${anchorId}${after ? '>' : '<'}`
    const rank = after
      ? between(last.get(key) ?? anchor.rank, sibs[i + 1]?.rank ?? null)
      : between(last.get(key) ?? (i > 0 ? sibs[i - 1]!.rank : null), anchor.rank)
    last.set(key, rank)
    return { parentId, rank }
  }
  const placed = new Map<string, { parentId: string | null; rank: string }>()
  for (const r of tops) {
    if (wasRoot(r.id) || !viewed.some((v) => v.id === r.id)) continue
    const i = at.get(r.id)!
    let anchor: string | null = null
    for (let j = i - 1; j >= 0 && anchor === null; j--) if (wasRoot(tops[j]!.id)) anchor = tops[j]!.id
    if (anchor !== null) { placed.set(r.id, beside(anchor, true)); continue }
    for (let j = i + 1; j < tops.length && anchor === null; j++) if (wasRoot(tops[j]!.id)) anchor = tops[j]!.id
    if (anchor !== null) placed.set(r.id, beside(anchor, false))
    // (No focused line left to go beside: where the first one was.)
    else if (before.roots[0] !== undefined && all[before.roots[0]]) placed.set(r.id, beside(before.roots[0], true))
  }
  const out: NodeRow[] = []
  for (const r of viewed) {
    if (r.parentId !== null) { out.push(r); continue }
    const home = all[r.id]
    if (wasRoot(r.id) && home) {
      // A focused line stays where it is in its pad: a move among the focused lines is the view's alone.
      const back = { ...r, parentId: home.parentId, rank: home.rank }
      if (!sameRow({ ...back, updatedAt: home.updatedAt }, home)) out.push(back)
      continue
    }
    const to = placed.get(r.id)
    out.push(to ? { ...r, parentId: to.parentId, rank: to.rank } : r)
  }
  return out
}

// The focus after an op: the lines at the top of the view it answered with.
export function focusAfter(next: Rows): string[] {
  return Object.values(next).filter((r) => r.parentId === null && r.deletedAt === null).sort(compareSiblings).map((r) => r.id)
}

// The focused lines are drawn as cards (Kevin, 2026-12-23): every top-level line of the view,
// done or not, with what is shown under it, as an open hour draws its current item
// (hourCard). Given the lines as drawn, top down, with their depths: where each sits in its card.
export function focusCards(visible: readonly { id: string; depth: number }[]): Map<string, CardPlace> {
  const out = new Map<string, CardPlace>()
  for (let at = 0; at < visible.length; ) {
    let end = at + 1
    while (end < visible.length && visible[end]!.depth > 0) end++
    for (let i = at; i < end; i++) out.set(visible[i]!.id, end === at + 1 ? 'only' : i === at ? 'first' : i === end - 1 ? 'last' : 'mid')
    at = end
  }
  return out
}
