// The Archive as a view of the store (Kevin, 2026-12-01): every archived line, from every
// pad, the newest archive first, each with what was archived under it. It is "All Mail":
// a place lines are in, not a bin. The store shows it the way it shows a category
// (scopeCategory), so the pad's own editor draws it and its lines can be edited: their
// words, their state, their category. What cannot change here is where a line is: the
// order is the order things were archived in, so a move is undone on the way back
// (unscopeArchive). A line leaves the Archive by being moved to a pad or given a day, which
// are the store's commands, not this file's. Removing a line here deletes it (`trashed`).
//
// A row is archived when it has `deletedAt` and is not `trashed`. A deleted row is in no
// view but the Deleted screen's list (state/archive.ts), which reads the same batches.
import { sameRow, type NodeRow, type Rows } from './types'
import { compareSiblings, isBlank } from './tree'
import { isPadNode, moveToPlace, type PadId, type Place } from './pads'
import { restore } from './ops'
import type { OpCtx } from './types'
import { between, ranksBetween } from './rank'

// Rows archived this close together count as one archive. `remove` stamps a whole call
// with one timestamp; rows from builds before that are a millisecond or so apart.
export const ARCHIVE_GAP_MS = 1000

export type ArchivedRow = NodeRow & { deletedAt: string }
const ms = (iso: string) => Date.parse(iso)
// isPadNode is for live rows only; an archived pad is still a root row with `pad` set.
const padRow = (r: NodeRow): boolean => r.pad && r.parentId === null

// The archived rows (or, with `trashed`, the deleted ones) cut into archives: oldest
// first, a gap wider than ARCHIVE_GAP_MS starts the next.
export function archiveBatches(all: Rows, trashed = false): ArchivedRow[][] {
  const dead = Object.values(all)
    .filter((r): r is ArchivedRow => r.deletedAt !== null && r.trashed === trashed)
    .sort((a, b) => ms(a.deletedAt) - ms(b.deletedAt) || compareSiblings(a, b))
  const out: ArchivedRow[][] = []
  for (const r of dead) {
    const g = out.at(-1)
    if (g && ms(r.deletedAt) - ms(g.at(-1)!.deletedAt) <= ARCHIVE_GAP_MS) g.push(r)
    else out.push([r])
  }
  return out
}

// The pad a row was in: the pad row at the top of its parent chain, archived lines on the
// way included. A chain that ends at the root, or breaks, is the Inbox (null).
export function archiveSource(all: Rows, id: string): { padId: PadId; live: boolean } {
  let cur = all[id]
  for (let hops = 0; cur && cur.parentId !== null && hops < 1000; hops++) {
    const p = all[cur.parentId]
    if (!p) break
    if (padRow(p)) return { padId: p.id, live: p.deletedAt === null }
    cur = p
  }
  return { padId: null, live: true }
}

export interface ArchiveView {
  rows: Rows
  // The top-level lines, in order: each archive's own top lines, the newest archive first.
  tops: readonly string[]
  // The first top-level line archived on each day (the device's days), with the moment:
  // where a day's heading is drawn.
  heads: ReadonlyMap<string, string>
  // The pad each top-level line was in (null: the Inbox), and whether that pad is still
  // there. An archived pad's own row is not in it.
  sources: ReadonlyMap<string, { padId: PadId; live: boolean }>
  // Whether archives from before `since` were left out.
  older: boolean
}

// A lifted line is the same object for as long as its row and its place in the view are,
// so an unchanged view redraws nothing.
const raised = new WeakMap<NodeRow, NodeRow>()
function raise(r: NodeRow, parentId: string | null, rank: string): NodeRow {
  let l = raised.get(r)
  if (!l || l.rank !== rank || l.parentId !== parentId) {
    // An archived pad's row is drawn as a header line: `pad` would hide it (unscopeArchive
    // puts both back).
    l = padRow(r) ? { ...r, deletedAt: null, parentId, rank, pad: false, header: true, numbered: false, divider: false, checkbox: false } : { ...r, deletedAt: null, parentId, rank }
    raised.set(r, l)
  }
  return l
}

const dayOf = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

const views = new WeakMap<Rows, Map<string, ArchiveView>>()
// `since`: leave out the archives from before that moment (ms), null for all of them.
// `keep`: rows to hold even when blank (the line being typed in, with its words taken out).
export function scopeArchive(all: Rows, since: number | null = null, keep: ReadonlySet<string> = new Set()): ArchiveView {
  const key = keep.size === 0 ? String(since) : null
  let bySince = views.get(all)
  if (key !== null) {
    if (!bySince) views.set(all, (bySince = new Map()))
    const had = bySince.get(key)
    if (had) return had
  }
  const picked: { row: ArchivedRow; kids: Map<string, ArchivedRow[]> }[] = []
  let older = false
  for (const g of archiveBatches(all).reverse()) {
    if (since !== null && ms(g.at(-1)!.deletedAt) < since) {
      older = true
      break
    }
    const inBatch = new Set(g.map((r) => r.id))
    const kids = new Map<string, ArchivedRow[]>()
    const tops: ArchivedRow[] = []
    for (const r of g) {
      if (r.parentId !== null && inBatch.has(r.parentId)) {
        const list = kids.get(r.parentId)
        if (list) list.push(r)
        else kids.set(r.parentId, [r])
      } else tops.push(r)
    }
    // Something to read in the row or anywhere under it.
    const worth = (r: ArchivedRow): boolean => !isBlank(r) || keep.has(r.id) || (kids.get(r.id) ?? []).some(worth)
    for (const r of tops) if (worth(r)) picked.push({ row: r, kids })
  }
  const out: Record<string, NodeRow> = {}
  const heads = new Map<string, string>()
  const sources = new Map<string, { padId: PadId; live: boolean }>()
  const ranks = ranksBetween(null, null, picked.length)
  let day = ''
  picked.forEach(({ row, kids }, i) => {
    out[row.id] = raise(row, null, ranks[i]!)
    const d = dayOf(row.deletedAt)
    if (d !== day) heads.set(row.id, row.deletedAt)
    day = d
    if (!padRow(row)) sources.set(row.id, archiveSource(all, row.id))
    const take = (parent: ArchivedRow) => {
      // A blank line under one is kept: it was a spacer among lines that are read.
      for (const c of [...(kids.get(parent.id) ?? [])].sort(compareSiblings)) {
        out[c.id] = raise(c, parent.id, c.rank)
        take(c)
      }
    }
    take(row)
  })
  const view: ArchiveView = { rows: out, tops: picked.map((p) => p.row.id), heads, sources, older }
  if (key !== null) bySince!.set(key, view)
  return view
}

// The rows an op changed in the Archive's view, back in table terms:
//   - a line of the view stays where it is in the table and stays archived, whatever the op
//     did to its place: the Archive keeps no order of its own. Its words, state, kind,
//     category and the rest are stored as the op left them.
//   - a line the op removed is deleted (`trashed`), with the op's stamp.
//   - a new line (Enter, a paste, a copy) is archived with the line it was made beside: under
//     a line of the view, with that line's stamp; at the top level, beside the top-level
//     line above it (or below it), in that line's place in the table, with its stamp.
// A row that ends up as the table has it is left out.
export function unscopeArchive(all: Rows, view: ArchiveView, changed: readonly NodeRow[]): NodeRow[] {
  const made = new Map<string, NodeRow>()
  for (const r of changed) if (!all[r.id]) made.set(r.id, r)
  const gone = new Set(changed.filter((c) => c.deletedAt !== null).map((c) => c.id))
  // The top-level lines that are still there, in the view's order.
  const tops = view.tops.filter((id) => !gone.has(id)).map((id) => view.rows[id]!)
  const placed = new Map<string, NodeRow>()
  const place = (r: NodeRow): NodeRow => {
    const had = placed.get(r.id)
    if (had) return had
    let back: NodeRow
    if (r.parentId !== null) {
      const over = all[r.parentId] ?? (made.has(r.parentId) ? place(made.get(r.parentId)!) : undefined)
      back = { ...r, deletedAt: over?.deletedAt ?? r.updatedAt, trashed: false }
    } else {
      let above: NodeRow | undefined
      let below: NodeRow | undefined
      for (const t of tops) {
        if (t.rank < r.rank) above = t
        else if (!below) below = t
      }
      const home = all[(above ?? below)?.id ?? '']
      if (!home) back = { ...r, deletedAt: r.updatedAt, trashed: false }
      else back = { ...r, parentId: home.parentId, rank: above ? between(home.rank, null) : between(null, home.rank), deletedAt: home.deletedAt, trashed: false }
    }
    // Made and removed in one op: deleted, where it would have been.
    if (r.deletedAt !== null) back = { ...back, deletedAt: r.deletedAt, trashed: true }
    placed.set(r.id, back)
    return back
  }
  const out: NodeRow[] = []
  for (const r of changed) {
    const was = all[r.id]
    if (!was) {
      out.push(place(r))
      continue
    }
    if (!(r.id in view.rows)) continue
    const fixed = { parentId: was.parentId, rank: was.rank, pad: was.pad, ...(padRow(was) ? { header: was.header, numbered: was.numbered, divider: was.divider, checkbox: was.checkbox } : null) }
    const back: NodeRow = r.deletedAt !== null ? { ...r, ...fixed, trashed: true } : { ...r, ...fixed, deletedAt: was.deletedAt, trashed: false }
    if (sameRow({ ...back, updatedAt: was.updatedAt }, was)) continue
    out.push(back)
  }
  return out
}

// A row plus every row under it from the same archive (or the same delete). A sub item
// archived earlier on its own is not part of it and stays archived.
export function batchSubtree(all: Rows, id: string): string[] {
  const root = all[id]
  if (!root || root.deletedAt === null) return []
  const at = ms(root.deletedAt)
  const byParent = new Map<string | null, NodeRow[]>()
  for (const r of Object.values(all)) {
    if (r.deletedAt === null || r.trashed !== root.trashed || Math.abs(ms(r.deletedAt) - at) > ARCHIVE_GAP_MS) continue
    const list = byParent.get(r.parentId)
    if (list) list.push(r)
    else byParent.set(r.parentId, [r])
  }
  const out: string[] = []
  const walk = (pid: string) => {
    out.push(pid)
    for (const c of byParent.get(pid) ?? []) walk(c.id)
  }
  walk(id)
  return out
}

// Take lines out of the Archive (or bring deleted ones back): each comes back alive with
// what went with it, at the top of `place`, or with no place at the top of the pad it was
// in (the Inbox when that pad is gone). A pad's own row comes back as a tab, wherever the
// lines were sent. A line under another one asked for comes with it, where it is.
export function unarchiveTo(all: Rows, ctx: OpCtx, ids: readonly string[], place: Place | null = null): Rows {
  const asked = ids.filter((id) => all[id] && all[id]!.deletedAt !== null)
  const carried = new Set<string>()
  for (const id of asked) for (const d of batchSubtree(all, id)) if (d !== id) carried.add(d)
  const tops = asked.filter((id) => !carried.has(id))
  let next = all
  // Pads first, so a line of one that is asked for too finds it back.
  for (const id of tops) if (padRow(next[id]!)) next = restore(next, ctx, batchSubtree(next, id))
  // Last to first, each to the top: they end in the order they were listed.
  for (const id of [...tops].reverse()) {
    if (padRow(all[id]!)) continue
    const src = archiveSource(next, id)
    const padId = src.live && (src.padId === null || isPadNode(next[src.padId])) ? src.padId : null
    next = restore(next, ctx, batchSubtree(next, id))
    next = moveToPlace(next, ctx, [id], place ?? { padId, subId: null })
  }
  return next
}
