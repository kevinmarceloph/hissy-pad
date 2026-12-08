// A pad is a category (Kevin, 2026-12-09): the pad carries the name, the icon and the color,
// and a line's category is the pad it lives in. A pad row can hold an icon (one emoji) and a
// color (a palette key, never a hex), and so can a sub-pad (a header line at the top level
// of a pad). Either may have none: a pad of bookmarks stays plain.
//
// A line's look is derived, never stored: the nearest sub-pad over it that has one, else its
// pad's. Until an account's lines have been moved to their pads, a line that finds none
// still says its old category (`category`, an id of Hours' list): `lookKey` hands back
// either, and the app looks both up in one list (state/hours/line-categories.ts).
import type { NodeRow, OpCtx, Rows } from './types'
import { isPadNode, isSubPad } from './pads'

export interface PadLook {
  id: string            // the pad's or the sub-pad's row
  label: string
  icon: string          // '' for none
  color: string | null  // a palette key
}

// Whether a row can carry a look: a pad, or a sub-pad.
export function canHaveLook(all: Rows, r: NodeRow | undefined): boolean {
  return isPadNode(r) || isSubPad(all, r)
}

export function hasLook(r: NodeRow | undefined): boolean {
  return !!r && (!!r.icon || !!r.color)
}

// A header's words without the '#' it may be typed with.
const bare = (text: string) => text.replace(/^#+\s*/, '').trim()

export function lookOfRow(r: NodeRow): PadLook {
  return { id: r.id, label: bare(r.text), icon: r.icon ?? '', color: r.color }
}

// The pad or sub-pad row a line takes its look from: itself when it is one that has a look,
// else the nearest sub-pad over it that has one, else its pad when that has one. Read from
// the whole table, never from a view: a view lifts its lines to the top level.
export function lookRow(all: Rows, id: string): NodeRow | null {
  let cur: NodeRow | undefined = all[id]
  for (let n = 0; cur && n < 64; n++) {
    if (hasLook(cur) && canHaveLook(all, cur)) return cur
    if (cur.parentId === null) return null
    cur = all[cur.parentId]
  }
  return null
}

// What a line's category is looked up by: the id of the row that gives it its look, or,
// while it finds none, its own old category.
export function lookKey(all: Rows, id: string): string | null {
  return lookRow(all, id)?.id ?? all[id]?.category ?? null
}

// Every pad and sub-pad that has a look, as the app's lists draw a category.
const looks = new WeakMap<Rows, PadLook[]>()
export function padLooks(all: Rows): PadLook[] {
  let out = looks.get(all)
  if (!out) {
    out = []
    for (const id in all) {
      const r = all[id]!
      if (r.deletedAt === null && hasLook(r) && (r.pad || r.header)) out.push(lookOfRow(r))
    }
    looks.set(all, out)
  }
  return out
}

// Give a pad or a sub-pad its icon and color; null or '' takes one away. Anything else is
// left alone. Returns `all` itself when nothing changes.
export function setLook(all: Rows, ctx: OpCtx, id: string, look: { icon?: string | null; color?: string | null }): Rows {
  const r = all[id]
  if (!r || !canHaveLook(all, r)) return all
  const icon = look.icon === undefined ? r.icon : look.icon?.trim() || null
  const color = look.color === undefined ? r.color : look.color || null
  if (icon === r.icon && color === r.color) return all
  return { ...all, [id]: { ...r, icon, color, updatedAt: ctx.now() } }
}

// Leave a pad out of the list of pads, or list it again.
export function setHidden(all: Rows, ctx: OpCtx, padId: string, hidden: boolean): Rows {
  const r = all[padId]
  if (!isPadNode(r) || r.hidden === hidden) return all
  return { ...all, [padId]: { ...r, hidden, updatedAt: ctx.now() } }
}
