// The full tree (Kevin, 2027-01-01: "access to the root view / full tree view from the
// settings"): the root as one outline, the Inbox and every pad as its top-level lines, each
// with everything under it, whatever is folded in its pad. It is a way to see and to go: a
// line opens where it lives. Editing the root as an outline is the last step of "The pads as
// one tree"; nothing is written from here.
import { buildIndex, childrenOf, isBlank, isLive, isSubPad, listPads, type NodeRow, type Rows } from '@hissypad/core'
import { MAIN_PAD_NAME } from './pads'

export const FULL_TREE = 'Full tree'
export const TREE_INBOX = 'inbox'

// One drawn line: `top` is the Inbox's heading or a pad's row, `sub` a listed line (a sub-pad).
export interface TreeLine { id: string; row: NodeRow | null; text: string; depth: number; top: boolean; sub: boolean; kids: number }

// Every live line, in the order the pads have them: the Inbox first, then the pads as the
// lists have them. A blank line with nothing under it is left out, as are the kept rows of
// the old Today and Later pads. `folded`: ids (or TREE_INBOX) whose lines are not listed.
export function treeLines(all: Rows, folded: ReadonlySet<string> = new Set()): TreeLine[] {
  const index = buildIndex(all)
  const out: TreeLine[] = []
  const kidsOf = (id: string | null) => childrenOf(index, id).filter((r) => isLive(r) && !r.pad && (!isBlank(r) || childrenOf(index, r.id).some(isLive)))
  const walk = (id: string | null, depth: number) => {
    for (const r of kidsOf(id)) {
      const kids = kidsOf(r.id).length
      out.push({ id: r.id, row: r, text: r.text, depth, top: false, sub: isSubPad(all, r), kids })
      if (kids > 0 && !folded.has(r.id)) walk(r.id, depth + 1)
    }
  }
  out.push({ id: TREE_INBOX, row: null, text: MAIN_PAD_NAME, depth: 0, top: true, sub: false, kids: kidsOf(null).length })
  if (!folded.has(TREE_INBOX)) walk(null, 1)
  for (const p of listPads(all)) {
    out.push({ id: p.id, row: p, text: p.text, depth: 0, top: true, sub: false, kids: kidsOf(p.id).length })
    if (!folded.has(p.id)) walk(p.id, 1)
  }
  return out
}
