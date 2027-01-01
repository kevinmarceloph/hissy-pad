// Pull a line in (Kevin, 2027-01-01: "lookup/pull a line from elsewhere and put it as a
// child of the current line"): the toolbar's button opens each app's own Search for the one
// target, and the line picked there moves under it, after its last sub item, with what is
// under it. It is a move like a drag's: the line leaves where it was, in whatever pad, and
// is of its new line's pad from then on. Its day, hour or reminder stay its own.
import { buildIndex, childrenOf, isLive, isSubPad, isTemplate, moveNodes, setCollapsed, topmost } from '@hissypad/core'
import { holdEditing, targets } from './selection'
import { applyAll, archiveShown, usePad } from './store'

// The apps set the opener (their Search, asked to pull); the toolbar only asks.
let openFinder: ((under: string) => void) | null = null
export function setPullFinder(open: ((under: string) => void) | null) {
  openFinder = open
}

// The toolbar's button: Search, for the one target. False when there is not exactly one, or
// where nothing moves (the Archive).
export function cmdPullBegin(ids: readonly string[] = targets()): boolean {
  const { rows, all } = usePad.getState()
  const tops = topmost(buildIndex(rows), ids).filter((id) => isLive(all[id]))
  if (tops.length !== 1 || archiveShown() || !openFinder) return false
  holdEditing()
  openFinder(tops[0]!)
  return true
}

// Whether a line can be pulled under another: a live, ordinary line (no pad, no sub-pad, no
// recurring item's template) that is not the line itself, not a line it is under (a line is
// never under itself) and not one of its sub items already.
export function pullable(id: string, under: string, all = usePad.getState().all): boolean {
  const r = all[id]
  const to = all[under]
  if (!r || !to || id === under || !isLive(r) || !isLive(to)) return false
  if (r.pad || isSubPad(all, r) || isTemplate(r) || r.parentId === under) return false
  for (let cur = to.parentId, n = 0; cur !== null && n < 1000; cur = all[cur]?.parentId ?? null, n++) if (cur === id) return false
  return true
}

// The line picked in Search: it goes under the line, last, and a folded line opens so it is
// seen to arrive. One undo step. Returns whether it moved.
export function cmdPullUnder(id: string, under: string): boolean {
  if (!pullable(id, under)) return false
  const before = usePad.getState().all
  const after = applyAll((all, ctx) => {
    const last = childrenOf(buildIndex(all), under).at(-1)?.id ?? null
    const moved = moveNodes(all, ctx, [id], { parentId: under, afterId: last })
    return moved !== all && moved[under]!.collapsed ? setCollapsed(moved, ctx, under, false) : moved
  }, { label: 'cmdPullUnder' })
  return after[id] !== before[id]
}
