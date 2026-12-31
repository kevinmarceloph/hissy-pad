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
import { isPadNode, isSubPad, moveToPlace, padOver, placeOf } from './pads'
import { boomerang } from './boomerang'
import { byOutline, isLive } from './tree'
import { homeRow, isSubItem, setHome } from './home'

export interface PadLook {
  id: string            // the pad's or the sub-pad's row
  label: string
  icon: string          // '' for none
  color: string | null  // a palette key
}

// Whether a row can carry a look: a pad, or a sub-pad of a pad. Not a sub-pad of the Inbox
// (Kevin, 2026-12-10): the Inbox is what has no category, so its headers are plain, and an
// icon or a color one was given before is neither drawn nor handed on to its lines.
export function canHaveLook(all: Rows, r: NodeRow | undefined): boolean {
  return isPadNode(r) || (isSubPad(all, r) && padOver(all, r) !== null)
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
// else the nearest sub-pad over it that has one, else its pad when that has one. A sub item
// given a pad of its own (home.ts) is of that pad, with what is under it, whatever line it
// is under. Read from the whole table, never from a view: a view lifts its lines to the top
// level.
export function lookRow(all: Rows, id: string): NodeRow | null {
  let cur: NodeRow | undefined = all[id]
  for (let n = 0; cur && n < 64; n++) {
    if (hasLook(cur) && canHaveLook(all, cur)) return cur
    if (cur.home) {
      const to = homeRow(all, cur)
      if (to === null) return null
      if (to) {
        cur = to
        continue
      }
    }
    if (cur.parentId === null) return null
    cur = all[cur.parentId]
  }
  return null
}

// What a line's category is looked up by: the id of the row that gives it its look, or
// null while it finds none.
export function lookKey(all: Rows, id: string): string | null {
  return lookRow(all, id)?.id ?? null
}

// Every pad and sub-pad that has a look, as the app's lists draw a category.
// (Kept by the table's outline: it reads the pads' and the sub-pads' rows only, and a key
// typed in a line changes none of them.)
export function padLooks(all: Rows): PadLook[] {
  return byOutline(all, 'padLooks', () => {
    const out: PadLook[] = []
    for (const id in all) {
      const r = all[id]!
      if (r.deletedAt === null && hasLook(r) && (r.pad || r.listed === true || (r.header && r.parentId !== null))) out.push(lookOfRow(r))
    }
    return out
  })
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

// A pad's emoji typed in front of a line moves the line to that pad (Kevin, 2026-12-09; it
// gave the line a category before): "🛒 oat milk" becomes "oat milk" at the top of the pad
// or sub-pad whose icon is 🛒, with a reminder for now, so it is in Later too. A sub item is
// given the pad and stays under its line (home.ts, 2026-12-27). The emoji has
// to be followed by a space, so one still being typed is left alone. A line that already
// lives there only loses the emoji. Pads, sub-pads and templates are left alone.
// `today` is Hours' day. Returns `all` itself when nothing changes.
const VS16 = /\uFE0F/g
export function moveByEmoji(all: Rows, ctx: OpCtx, ids: Iterable<string>, today: string): Rows {
  const looks = padLooks(all)
  if (looks.length === 0) return all
  let icons: Map<string, string> | null = null
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (!isLive(r) || r.repeat || canHaveLook(out, r)) continue
    const m = /^(\S+)\s+/u.exec(r.text)
    if (!m) continue
    if (!icons) {
      icons = new Map()
      for (const l of looks) if (l.icon && !icons.has(l.icon.replace(VS16, ''))) icons.set(l.icon.replace(VS16, ''), l.id)
    }
    const to = icons.get(m[1]!.replace(VS16, ''))
    const place = to ? placeOf(out, to) : null
    if (!to || !place) continue
    out = { ...out, [id]: { ...r, text: r.text.slice(m[0].length), updatedAt: ctx.now() } }
    if (lookRow(out, id)?.id === to) continue
    // (A line with a day or an hour keeps it and gets no reminder: scheduled or in Later,
    // never both, and a move is no reason to take a line out of its hour.)
    out = isSubItem(out, out[id]) ? setHome(out, ctx, [id], place) : moveToPlace(out, ctx, [id], place)
    if (!out[id]?.slot) out = boomerang(out, ctx, [id], today, today)
  }
  return out
}
