// Several pads in one table. The main pad is the root level, exactly as before. Any other
// pad is a root-level row with `pad: true`; everything under it is that pad's content.
// Nothing migrates when a second pad appears, and a build that does not know the flag
// still shows a pad as a heading with its lines under it.
//
// The app edits one pad at a time through a *scoped* view: the pad's rows with its
// direct children lifted to parentId null, so every op in ops.ts (indent, dedent,
// insert at top, Delete done, select all) works unchanged inside the pad. The store
// turns the changed rows back (parentId null -> the pad id) before saving them.
import type { NodeRow, OpCtx, Rows } from './types'
import { buildIndex, childrenOf, countLines, descendantIds, flatten, isBlank, isLive, topmost, type TreeIndex } from './tree'
import { insertAt, moveNodes, remove, type Placement } from './ops'
import { FOREVER, isAway } from './boomerang'
import { byPadType, padTypeOf, type PadType } from './padtype'

// null is the main pad (the root level).
export type PadId = string | null

export function isPadNode(r: NodeRow | undefined): r is NodeRow {
  return isLive(r) && r.pad && r.parentId === null
}

// A sub-pad is a row that is listed and is no pad's own row: lines can be sent to it and the
// lists of pads show it under the pad it is in, and it is still a line where it is, at any
// depth (2026-12-31, the pads as one tree, step 2: listing is a flag and moves nothing).
// `listed` on the row says it (setListed). A row that says nothing is one from before, which
// was a sub-pad for being a header at the top level of the Inbox or of a pad; a header made
// since says false (ops.ts), so the type alone lists nothing any more.
export function isSubPad(all: Rows, r: NodeRow | undefined): boolean {
  if (!isLive(r) || (r.pad && r.parentId === null)) return false
  if (r.listed === true) return true
  if (r.listed === false) return false
  return r.header && !r.pad && (r.parentId === null || isPadNode(all[r.parentId]))
}

// A row that opens as a screen of its own (2026-12-31, the pads as one tree, step 3): a pad's
// row, or a sub-pad wherever it is. Its lines are what is under it (scopePad), so the store's
// `padId` is such a row's id, or null for the Inbox.
export function isScreen(all: Rows, r: NodeRow | undefined): boolean {
  return isPadNode(r) || isSubPad(all, r)
}

// The pad a row is in: the pad's row at the top of its parents, null for the Inbox (and for
// a row whose parents end at one that is gone).
export function padOver(all: Rows, r: NodeRow | undefined): PadId {
  let cur = r
  for (let n = 0; cur && cur.parentId !== null && n < 256; n++) cur = all[cur.parentId]
  return cur && r && cur.id !== r.id && isPadNode(cur) ? cur.id : null
}

// A pad's sub-pads, in the order its lines are in, whatever their depth.
export function listSubPads(all: Rows, padId: PadId): NodeRow[] {
  const index = buildIndex(all)
  const out: NodeRow[] = []
  const walk = (id: string | null) => {
    for (const r of childrenOf(index, id)) {
      if (r.pad && r.parentId === null) continue
      if (isSubPad(all, r)) out.push(r)
      walk(r.id)
    }
  }
  walk(padId)
  return out
}

// A place lines can be sent to: a pad (null is main), or one of its sub-pads.
export interface Place {
  padId: PadId
  subId: string | null
}

export const MAIN_PLACE: Place = { padId: null, subId: null }

// The place a row id names: a pad node, or a sub-pad. null for anything else.
export function placeOf(all: Rows, id: string): Place | null {
  const r = all[id]
  if (!r) return null
  if (isSubPad(all, r)) return { padId: padOver(all, r), subId: id }
  return isPadNode(r) ? { padId: id, subId: null } : null
}

// True while the place is still there (a pad can be deleted, a line taken off the lists).
export function isPlace(all: Rows, place: Place): boolean {
  if (place.padId !== null && !isPadNode(all[place.padId])) return false
  return place.subId === null || (isSubPad(all, all[place.subId]) && padOver(all, all[place.subId]) === place.padId)
}

// Put a line on the lists of pads, or take it off, where it is: nothing moves and nothing
// else of the row changes (Kevin, 2026-12-31: "No move, listing is a flag"). It is then a
// sub-pad of the pad it is in, of the Inbox for a line there. A pad's own row is not taken
// off this way: it is folded into a place (padToLine). Returns `all` itself when nothing
// changes.
export function setListed(all: Rows, ctx: OpCtx, id: string, on: boolean): Rows {
  const r = all[id]
  if (!isLive(r)) return all
  const pad: boolean = isPadNode(r)   // (a type guard: asked in the if, it would narrow `r` away)
  if (pad || r.trashed || isSubPad(all, r) === on) return all
  return { ...all, [id]: { ...r, listed: on, updatedAt: ctx.now() } }
}

// The pads other than the main one, grouped by type (padtype.ts: Projects, Lists, Habits),
// each type's in root order. Each pad's name is its node's text.
export function listPads(all: Rows): NodeRow[] {
  return byPadType<NodeRow>(childrenOf(buildIndex(all), null).filter((r) => r.pad && !isLegacyPad(r)), padTypeOf)
}

// Today was a pad until 2026-11-29 too: it is a view of every line given to the day now
// (schedule.ts), and its row is kept the same way; what is put under it goes to the Inbox,
// given to the day.
// Later was a pad until 2026-11-29: the lines out on a boomerang were kept under it. They
// are the Inbox's now (boomerang.ts), and the row is left where it is, alive and out of
// sight: a build from before then makes a new Later whenever it finds none, so removing it
// would have the two builds make and remove one for as long as both are open. Whatever such
// a build still puts under it is moved to the Inbox (settleFixedPads).
const LEGACY_PADS = ['later', 'today']
// A name no pad can be given: a pad row of that name would be out of sight and emptied.
export function isLegacyName(name: string): boolean {
  return LEGACY_PADS.includes(name.trim().toLowerCase())
}
export function isLegacyPad(r: NodeRow | undefined): r is NodeRow {
  return isLive(r) && r.pad && r.parentId === null && LEGACY_PADS.includes(r.text.trim().toLowerCase())
}

// A pad's top-level lines that hold something: text, or sub items under a blank line.
// Blank spacers are left out (the counting rule, see isBlank). `open` also leaves out
// crossed-out lines: that is the list the Sort queue, the widgets and the watch show.
// A line that is away (a reminder for a day still ahead, boomerang.ts) is not waiting: never
// one of these, nor is a recurring item's template. With no `today` every reminder counts
// as ahead.
export function padLines(index: TreeIndex, padId: PadId, open = false, today?: string): NodeRow[] {
  return childrenOf(index, padId).filter((r) => !r.pad && !isAway(r, today) && !(open && r.done) && (!isBlank(r) || childrenOf(index, r.id).length > 0))
}

// The number each pad shows: its open top-level lines, pinned ones left out (Kevin,
// 2026-12-04: a pin is kept, not waiting). Main is under the key null.
// Today's is its unscheduled lines only (unscheduledCount in schedule.ts, the number Hours
// shows too): a line with an hour has its place already and a pin is kept, not waiting, so
// the number is what is still waiting for an hour (Kevin, 2026-11-29).
export function padCounts(all: Rows, today?: string): Map<PadId, number> {
  const index = buildIndex(all)
  const count = (id: PadId) => padLines(index, id, true, today).filter((r) => !r.pinned).length
  const out = new Map<PadId, number>([[null, count(null)]])
  for (const p of listPads(all)) out.set(p.id, count(p.id))
  return out
}

// Lifted copies are cached per source row, so the scoped view of an unchanged pad row
// is the same object each time it is derived (cheap re-renders, exact change diffs).
const lifted = new WeakMap<NodeRow, NodeRow>()
function lift(r: NodeRow): NodeRow {
  let l = lifted.get(r)
  if (!l) lifted.set(r, (l = { ...r, parentId: null }))
  return l
}

// The live rows of one pad as a pad of their own. For the main pad: every root row that
// is not a pad, with its subtree. For another pad: its subtree, children lifted to the
// root. Orphans (a parent missing or deleted, including a deleted pad) sit at the root of
// the main pad, as buildIndex already places them.
// `out` says what becomes of the top-level lines with a reminder (boomerang.ts):
//   false    the ones that are away are left out, templates too: what Sort, the cards and
//            the counts read (with no `today`, every reminder counts as away);
//   'shown'  a pad as it is on screen: every line but the templates, whose place is Today's
//            Recurring section. (The Inbox then leaves its away lines out: hideAway.)
//   true     every row.
export function scopePad(all: Rows, padId: PadId, out: boolean | 'shown' = false, today?: string): Rows {
  const index = buildIndex(all)
  const res: Record<string, NodeRow> = {}
  const skip = (r: NodeRow) => (out === true ? false : out === 'shown' ? r.due === FOREVER : isAway(r, today))
  const take = (r: NodeRow) => {
    for (const id of descendantIds(index, r.id)) {
      const d = all[id]!
      // A row whose stored parent was repaired by buildIndex keeps its effective parent.
      const p = index.parentOf.get(id) ?? null
      res[id] = d.parentId === p ? d : { ...d, parentId: p }
    }
  }
  if (padId === null) {
    for (const r of childrenOf(index, null)) {
      if (r.pad || skip(r)) continue
      res[r.id] = r.parentId === null ? r : lift(r)
      take(r)
    }
  } else {
    if (!isScreen(all, all[padId])) return {}
    for (const r of childrenOf(index, padId)) {
      if (skip(r)) continue
      res[r.id] = lift(r)
      take(r)
    }
  }
  return res
}

// The live rows under any one line as a pad of their own, its children lifted to the root:
// the store's zoom (the card of a new item edits its sub items this way). The line itself
// is left out, as a pad's row is.
export function scopeNode(all: Rows, id: string): Rows {
  const index = buildIndex(all)
  const out: Record<string, NodeRow> = {}
  if (!isLive(all[id])) return out
  for (const r of childrenOf(index, id)) {
    out[r.id] = lift(r)
    for (const d of descendantIds(index, r.id)) {
      const row = all[d]!
      const p = index.parentOf.get(d) ?? null
      out[d] = row.parentId === p ? row : { ...row, parentId: p }
    }
  }
  return out
}

// A changed scoped row back in table terms: a root row of pad P has parentId P.
export function unscopeRow(r: NodeRow, padId: PadId): NodeRow {
  return padId !== null && r.parentId === null ? { ...r, parentId: padId } : r
}

// A new pad at the end of the root, so the last of its type. Returns the new rows and the
// pad's id.
export function createPad(all: Rows, ctx: OpCtx, name: string, type: PadType = 'project'): { rows: Rows; padId: string } {
  const last = childrenOf(buildIndex(all), null).at(-1)
  const res = insertAt(all, ctx, { parentId: null, afterId: last?.id ?? null }, name)
  const node = res.rows[res.newId]!
  return { rows: { ...res.rows, [node.id]: { ...node, pad: true, listed: true, padType: stored(type) } }, padId: node.id }
}

// A type as the row holds it: a Project is no word at all, as every pad from before is.
const stored = (type: PadType): string | null => (type === 'project' ? null : type)

// Make a pad a Project, a List or a Habit. It goes to the end of the root, so it is the last
// of its new group. Returns `all` itself when nothing changes.
export function setPadType(all: Rows, ctx: OpCtx, padId: string, type: PadType): Rows {
  const r = all[padId]
  if (!isPadNode(r) || isLegacyPad(r) || padTypeOf(r) === type) return all
  const last = childrenOf(buildIndex(all), null).filter((x) => x.id !== padId).at(-1)
  const moved = moveNodes(all, ctx, [padId], { parentId: null, afterId: last?.id ?? null })
  return { ...moved, [padId]: { ...moved[padId]!, padType: stored(type), updatedAt: ctx.now() } }
}

// Make a line a pad of its own, at the top level (Kevin, 2027-01-01: "turn a sub-list into a
// top-level pad"; what Make pad did until 2026-12-31): it goes to the end of the root with
// the flag set, its words (on one line) are the pad's name and everything under it is the
// pad's content. Line-only marks (crossed out, numbered, header, folded) and a home are
// dropped. Refused for a pad's row, a missing row or a name the old fixed pads own.
export function raisePad(all: Rows, ctx: OpCtx, id: string): { rows: Rows; name: string } | null {
  const row = all[id]
  if (!isLive(row) || (row.pad && row.parentId === null)) return null
  const name = row.text.replace(/\s*\n\s*/g, ' ').trim() || 'Untitled pad'
  if (isLegacyName(name) || isFixedName(name)) return null
  const last = childrenOf(buildIndex(all), null).filter((r) => r.id !== id).at(-1)
  const moved = moveNodes(all, ctx, [id], { parentId: null, afterId: last?.id ?? null })
  const pad: NodeRow = { ...moved[id]!, parentId: null, text: name, pad: true, listed: true, home: null, done: false, doneAt: null, cancelled: false, doing: false, numbered: false, header: false, checkbox: false, collapsed: false, updatedAt: ctx.now() }
  return { rows: { ...moved, [id]: pad }, name }
}

// The opposite of what Make pad was until 2026-12-31 (a line moved to the root as a pad): fold a pad back into another place (a pad or a sub-pad) as a
// line at its top. The pad's name is the line's text and its lines become the sub items. Only
// that one row is written. Refused for a row that is not a pad, or a target that is the
// pad itself, one of its own sub-pads, or gone.
export function padToLine(all: Rows, ctx: OpCtx, padId: string, into: Place): Rows | null {
  if (!isPadNode(all[padId]) || into.padId === padId || !isPlace(all, into)) return null
  const parentId = into.subId ?? into.padId
  const moved = moveNodes(all, ctx, [padId], { parentId, afterId: null })
  return { ...moved, [padId]: { ...moved[padId]!, parentId, pad: false, padType: null, listed: false, updatedAt: ctx.now() } }
}

// ---- Fixed pads ----------------------------------------------------------------------
//
// Since 2026-11-24 the tabs start with ones that are always there and never move: Today
// and Inbox (and Later, until 2026-11-29: see isLegacyPad). Inbox is the root level itself (the old Main, renamed), so it cannot be made
// twice and whatever reaches the root (the watch, an older build, an orphan) is already in
// it. Today is an ordinary pad row found by its name, the first in root order, so
// every device picks the same one. A pad named Inbox (the widget made one, and for a few hours
// the Inbox was such a pad) is folded into the root.

export const FIXED_PADS = ['Today', 'Inbox'] as const
export type FixedPad = (typeof FIXED_PADS)[number]
// The fixed pads that are pad rows.
export type RowPad = never
export const ROW_PADS: readonly RowPad[] = []

const nameKey = (s: string) => s.trim().toLowerCase()

// A name the fixed pads own: a new pad or a rename to it is refused.
export function isFixedName(name: string): boolean {
  return FIXED_PADS.some((n) => nameKey(n) === nameKey(name)) || LEGACY_PADS.includes(nameKey(name))
}

// Which fixed pad this is: null (the root) is Inbox; a row is Today when it is the
// first pad of that name. null for anything else.
export function fixedPadOf(all: Rows, id: string | null): FixedPad | null {
  void all
  return id === null ? 'Inbox' : null
}

// Bring the table in line with the rule above, in one pass: make Today when missing,
// fold a second pad of either name into the first, and fold every pad named Inbox into the
// root. Folding moves the pad's lines to the bottom of the other one, in order, and deletes
// the emptied pad row. Returns `all` itself when there was nothing to do.
export function settleFixedPads(all: Rows, ctx: OpCtx, today?: string): Rows {
  let out = all
  const fold = (from: string, into: PadId) => {
    const index = buildIndex(out)
    const lines = childrenOf(index, from).map((r) => r.id)
    const last = childrenOf(index, into).filter((r) => !r.pad).at(-1)?.id ?? null
    if (lines.length) out = moveNodes(out, ctx, lines, { parentId: into, afterId: last })
    out = remove(out, ctx, [from], true)
  }
  for (const p of listPads(out).filter((r) => nameKey(r.text) === 'inbox')) fold(p.id, null)
  return drainLater(drainToday(out, ctx, today), ctx)
}

// What is still under a Today pad row goes to the top of the Inbox, given to the day: a
// line with an hour keeps it, one with none is given `today` with no hour (the day as Hours
// draws it; the calendar's when none is handed in). The row stays, as Later's does.
function drainToday(all: Rows, ctx: OpCtx, today?: string): Rows {
  let out = all
  const index = buildIndex(all)
  for (const pad of childrenOf(index, null).filter((r) => isLegacyPad(r) && nameKey(r.text) === 'today')) {
    const lines = childrenOf(index, pad.id).map((r) => r.id)
    if (lines.length === 0) continue
    out = moveNodes(out, ctx, lines, { parentId: null, afterId: null })
    const at = new Date(ctx.now())
    const day = today ?? `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
    for (const id of lines) {
      const r = out[id]!
      if (!r.slot && !r.pad && !r.due) out = { ...out, [id]: { ...r, slot: day, updatedAt: ctx.now() } }
    }
  }
  return out
}

// What is still under a Later pad row goes to the Inbox: a line that is out keeps its day
// (a template its rule), and one of Later's own lines, which has none, is sent out for a
// week from now, so it comes back to be looked at instead of landing in the Inbox today.
function drainLater(all: Rows, ctx: OpCtx): Rows {
  let out = all
  const index = buildIndex(all)
  for (const pad of childrenOf(index, null).filter((r) => isLegacyPad(r) && nameKey(r.text) === 'later')) {
    const lines = childrenOf(index, pad.id).map((r) => r.id)
    if (lines.length === 0) continue
    const last = childrenOf(buildIndex(out), null).at(-1)?.id ?? null
    out = moveNodes(out, ctx, lines, { parentId: null, afterId: last })
    const at = new Date(ctx.now())
    const week = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7)
    const due = `${week.getFullYear()}-${String(week.getMonth() + 1).padStart(2, '0')}-${String(week.getDate()).padStart(2, '0')}`
    for (const id of lines) {
      const r = out[id]!
      if (!r.due && !r.pad) out = { ...out, [id]: { ...r, due, slot: null, pinned: false, updatedAt: ctx.now() } }
    }
  }
  return out
}

// Move a pad one place left (-1) or right (1) among the pads of its type (the list is
// grouped by type, so a pad never passes one of another). The fixed pads are always
// first and are not in this order. Only the moved pad's rank changes.
export function movePad(all: Rows, ctx: OpCtx, padId: string, dir: -1 | 1): Rows {
  const root = childrenOf(buildIndex(all), null)
  // The fixed pads keep their places at the front of the tabs, wherever their rows sit.
  // The rows kept out of sight (the old Today and Later) are not tabs: not a step on the way.
  const pads = root.filter((r) => r.pad && !isLegacyName(r.text) && padTypeOf(r) === padTypeOf(all[padId]))
  const i = pads.findIndex((r) => r.id === padId)
  const other = pads[i + dir]
  if (i < 0 || !other) return all
  if (dir === 1) return moveNodes(all, ctx, [padId], { parentId: null, afterId: other.id })
  const before = root.filter((r) => r.id !== padId)
  const j = before.findIndex((r) => r.id === other.id)
  return moveNodes(all, ctx, [padId], { parentId: null, afterId: before[j - 1]?.id ?? null })
}

// Move lines (with their subtrees) to the top of another pad, keeping their order.
export function moveToPad(all: Rows, ctx: OpCtx, ids: Iterable<string>, padId: PadId): Rows {
  return moveToPlace(all, ctx, ids, { padId, subId: null })
}

// The same for any place: the lines go to the top of the pad, or to the top of the
// sub-pad's own lines. A sub-pad is never moved into itself.
export function moveToPlace(all: Rows, ctx: OpCtx, ids: Iterable<string>, place: Place, archived = false): Rows {
  if (!isPlace(all, place)) return all
  const index = buildIndex(all)
  const moving = topmost(index, ids).filter((id) => id !== place.subId)
  if (moving.length === 0) return all
  return moveNodes(all, ctx, moving, { parentId: place.subId ?? place.padId, afterId: null }, archived)
}

// ---- Fresh start -------------------------------------------------------------------
//
// Two panes: the pad as it is (left) and the fresh pad (right). Lines are sent across one
// at a time or as a block; a line follows its nearest ancestor that was sent explicitly,
// unless it was itself sent the other way. `right` and `left` hold the explicit choices.

export type Side = 'left' | 'right'

export interface Sides {
  right: ReadonlySet<string>
  left: ReadonlySet<string>
}

// Every row's side, resolved top-down over a scoped pad.
export function resolveSides(scoped: Rows, sides: Sides): Map<string, Side> {
  const index = buildIndex(scoped)
  const out = new Map<string, Side>()
  for (const r of flatten(index, false)) {
    const parent = index.parentOf.get(r.id) ?? null
    const inherited: Side = parent === null ? 'left' : out.get(parent)!
    out.set(r.id, sides.right.has(r.id) ? 'right' : sides.left.has(r.id) ? 'left' : inherited)
  }
  return out
}

// Send rows to a side: they become explicit there, and any explicit choice under them is
// cleared so the subtree follows.
export function sendTo(scoped: Rows, sides: Sides, ids: Iterable<string>, side: Side): Sides {
  const index = buildIndex(scoped)
  const right = new Set(sides.right)
  const left = new Set(sides.left)
  for (const id of ids) {
    if (!isLive(scoped[id])) continue
    for (const d of descendantIds(index, id)) {
      right.delete(d)
      left.delete(d)
    }
    right.delete(id)
    left.delete(id)
    ;(side === 'right' ? right : left).add(id)
  }
  return { right, left }
}

// One side of a split as a pad of its own: each row's depth is counted from its nearest
// ancestor on the same side, in document order.
export function sideRows(scoped: Rows, resolved: ReadonlyMap<string, Side>, side: Side): { id: string; depth: number; parentId: string | null }[] {
  const index = buildIndex(scoped)
  const out: { id: string; depth: number; parentId: string | null }[] = []
  const walk = (parentId: string | null, nearest: string | null, depth: number) => {
    for (const r of childrenOf(index, parentId)) {
      if (resolved.get(r.id) === side) {
        out.push({ id: r.id, depth, parentId: nearest })
        walk(r.id, r.id, depth + 1)
      } else {
        walk(r.id, nearest, depth)
      }
    }
  }
  walk(null, null, 0)
  return out
}

// Commit a fresh start on pad `padId`: the right side stays in the pad, the left side
// moves to a new pad named `archiveName`, each side keeping its order and rebuilt so a
// line hangs under its nearest ancestor on the same side. Returns the new rows, the
// archive pad's id and how many lines moved (blank ones not counted). A row whose parent does not change stays
// untouched, so the common case (a few top lines kept, the rest archived) writes only the
// archived roots and the new pad.
export function freshStart(
  all: Rows,
  ctx: OpCtx,
  padId: PadId,
  sides: Sides,
  archiveName: string,
): { rows: Rows; archiveId: string; moved: number } {
  const scoped = scopePad(all, padId)
  const resolved = resolveSides(scoped, sides)
  const made = createPad(all, ctx, archiveName)
  let out = made.rows
  const rootOf = (side: Side): PadId => (side === 'right' ? padId : made.padId)
  // The right side first: a kept line under an archived parent leaves before the parent
  // goes, so it never rides along into the archive.
  const lastUnder = new Map<string | null, string | null>() // new parent -> last row placed under it
  for (const side of ['right', 'left'] as const) {
    for (const r of sideRows(scoped, resolved, side)) {
      const parent = r.parentId ?? rootOf(side)
      const prev = lastUnder.get(parent) ?? null
      lastUnder.set(parent, r.id)
      if (out[r.id]!.parentId === parent) continue
      const p: Placement = { parentId: parent, afterId: prev }
      out = moveNodes(out, ctx, [r.id], p)
    }
  }
  const moved = countLines(descendantIds(buildIndex(out), made.padId).map((id) => out[id]))
  return { rows: out, archiveId: made.padId, moved }
}

// Show or leave out a pad's count of open lines on its tab. Only a pad row carries it.
export function setCountHidden(all: Rows, ctx: OpCtx, padId: string, hidden: boolean): Rows {
  const r = all[padId]
  if (!isPadNode(r) || r.countHidden === hidden) return all
  return { ...all, [padId]: { ...r, countHidden: hidden, updatedAt: ctx.now() } }
}

