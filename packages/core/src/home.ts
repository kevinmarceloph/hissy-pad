// A sub item can be of another pad than the line it is under (Kevin, 2026-12-27; until then
// a line's category was always the place it lives in, so giving a sub item a pad took it out
// from under its line). `home` on the row is that pad: the id of a pad's or a sub-pad's row,
// or HOME_INBOX for the Inbox, which is no category. The line stays where it is: only its
// look (padlook.ts) and what is under it follow the home. Only a sub item, a line under an
// ordinary line, has one: a line at the top level of a place is of that place, and its home
// is taken off when it gets there (settleHomes).
import type { NodeRow, OpCtx, Rows } from './types'
import { isPadNode, isSubPad, placeOf, type Place } from './pads'
import { isLive } from './tree'

export const HOME_INBOX = 'inbox'
// No pad at all (Kevin, 2027-01-01: "set-null ... without moving it to the inbox"): a line
// that stays where it is and is of no pad, so it has no category, with what is under it.
// Unlike a pad as a home, any line can say it, one at the top level of a pad too; a pad's
// row and a sub-pad cannot, nor a line at the top level of the Inbox, which has none anyway.
export const HOME_NONE = 'none'

// Whether a row itself says it is of no pad.
export function homeNone(all: Rows, r: NodeRow | undefined): boolean {
  return !!r && r.home === HOME_NONE && !r.pad && r.parentId !== null && !isSubPad(all, r)
}

// A line under an ordinary line: not at the root, nor right under a pad or a sub-pad.
export function isSubItem(all: Rows, r: NodeRow | undefined): boolean {
  if (!r || r.pad || r.parentId === null) return false
  const parent = all[r.parentId]
  return !!parent && !parent.pad && !isSubPad(all, parent)
}

// What a row's home names: the pad's or the sub-pad's row, null for the Inbox, and undefined
// with no home, on a line that is no sub item, or when the place is gone.
export function homeRow(all: Rows, r: NodeRow | undefined): NodeRow | null | undefined {
  if (homeNone(all, r)) return null
  if (!r?.home || !isSubItem(all, r)) return undefined
  if (r.home === HOME_INBOX) return null
  const to = all[r.home]
  return isPadNode(to) || isSubPad(all, to) ? to : undefined
}

// The place a sub item was given, or null with none.
export function homePlace(all: Rows, r: NodeRow | undefined): Place | null {
  if (homeNone(all, r)) return null
  const to = homeRow(all, r)
  return to === undefined ? null : to === null ? { padId: null, subId: null } : placeOf(all, to.id)
}

const keyOf = (place: Place) => place.subId ?? place.padId ?? HOME_INBOX

// The place a line is of with no home of its own, as a home would name it: the nearest home
// over it, else the sub-pad or the pad it lives in, else the Inbox.
function belongs(all: Rows, id: string | null): string {
  let cur = id === null ? undefined : all[id]
  for (let n = 0; cur && n < 64; n++) {
    if (homeNone(all, cur)) return HOME_NONE
    const to = homeRow(all, cur)
    if (to !== undefined) return to?.id ?? HOME_INBOX
    if (cur.pad || isSubPad(all, cur)) return cur.id
    cur = cur.parentId === null ? undefined : all[cur.parentId]
  }
  return HOME_INBOX
}

// Give sub items a place as their home. They stay under their lines. A place a line would
// be of anyway (its line's) is no home: the one it had is taken off. Anything that is no
// live sub item is left alone (`archived`: archived ones too, as moveNodes has it). Returns
// `all` itself when nothing changes.
export function setHome(all: Rows, ctx: OpCtx, ids: Iterable<string>, place: Place, archived = false): Rows {
  const key = keyOf(place)
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (!r || !(archived || isLive(r)) || !isSubItem(out, r)) continue
    const home = belongs(out, r.parentId) === key ? null : key
    if (home !== r.home) out = { ...out, [id]: { ...r, home, updatedAt: ctx.now() } }
  }
  return out
}

// Make lines of no pad, where they are. A line that is of none already (the Inbox's, or under
// a line that says so) only loses a home of its own. Pad rows, sub-pads and anything that is
// not alive are left alone (`archived`: archived ones too). Returns `all` itself when nothing
// changes.
export function setNone(all: Rows, ctx: OpCtx, ids: Iterable<string>, archived = false): Rows {
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (!r || !(archived || isLive(r)) || r.pad || r.parentId === null || isSubPad(out, r)) continue
    const over = belongs(out, r.parentId)
    const home = over === HOME_INBOX || over === HOME_NONE ? null : HOME_NONE
    if (home !== r.home) out = { ...out, [id]: { ...r, home, updatedAt: ctx.now() } }
  }
  return out
}

// Take "no pad" off lines, so each is of the place it is in again. Returns `all` itself when
// nothing changes.
export function clearNone(all: Rows, ctx: OpCtx, ids: Iterable<string>): Rows {
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (r?.home === HOME_NONE) out = { ...out, [id]: { ...r, home: null, updatedAt: ctx.now() } }
  }
  return out
}

// Only a sub item has a home (but "no pad", which any line in a pad can say): one left on a line that was brought to the top level of a
// place (outdented, dragged, moved to a pad) is taken off, since the line is of that place
// now. `touched` limits the work to those rows (a commit passes the ones it placed); left
// out, every row is checked. Returns `all` itself when nothing needed fixing.
export function settleHomes(all: Rows, ctx: OpCtx, touched?: Iterable<string>): Rows {
  let out = all
  for (const id of touched ?? Object.keys(all)) {
    const r = out[id]
    if (r?.home && r.parentId !== null && !all[r.parentId]) continue // its line is not here yet (half a table)
    if (r?.home && !isSubItem(out, r) && !homeNone(out, r)) out = { ...out, [id]: { ...r, home: null, updatedAt: ctx.now() } }
  }
  return out
}
