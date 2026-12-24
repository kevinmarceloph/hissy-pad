// A loop in the outline: a line under a line that is, further up, under it. No op makes one
// (`moveNodes` refuses), but two devices can, each with a move the other has not seen: Y
// under X on one, X under Y on the other, and the merge holds both rows. The tree index
// draws such a table (it cuts the loop for what it shows), but whatever follows a row's own
// `parentId` upward never comes out of it (2026-12-24: a browser that merged the second
// move stopped answering, and again every time it was opened).
//
// So a table with a loop is never handed to the store: one row of each loop is put at the
// root (the Inbox), as an edit, so it is sent and every device ends with the same outline.
// Which row is the same on every device: the one written last, since its move is the one
// that closed the loop (by id when two were written in the same instant); a row this build
// cannot read (`unread`) is passed over while the loop has another. Tombstones count: a walk
// upward does not stop at one. The table itself is answered when it has no loop.
import type { NodeRow, OpCtx, Rows } from './types'
import { unread } from './repeat'

export function settleLoops(rows: Rows, ctx: OpCtx): Rows {
  let out = rows
  const settled = new Set<string>()
  for (const start of Object.keys(rows)) {
    if (settled.has(start)) continue
    const path: string[] = []
    const at = new Map<string, number>()
    let cur: string | null = start
    while (cur !== null && out[cur] !== undefined && !settled.has(cur) && !at.has(cur)) {
      at.set(cur, path.length)
      path.push(cur)
      cur = out[cur]!.parentId
    }
    if (cur !== null && at.has(cur)) {
      const loop = path.slice(at.get(cur)!).map((id) => out[id]!)
      const cut = last(loop.some((r) => !unread(r)) ? loop.filter((r) => !unread(r)) : loop)
      out = { ...out, [cut.id]: { ...cut, parentId: null, updatedAt: ctx.now() } }
    }
    for (const id of path) settled.add(id)
  }
  return out
}

// The row written last; the greater id of two written in the same instant.
function last(rows: readonly NodeRow[]): NodeRow {
  return rows.reduce((a, b) => (b.updatedAt > a.updatedAt || (b.updatedAt === a.updatedAt && b.id > a.id) ? b : a))
}
