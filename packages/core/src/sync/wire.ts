// The row as it travels to and from the `nodes` table (snake_case). Shared by every
// platform's Remote adapter so the mapping lives in one place.
import { normalizeRow, type NodeRow } from '../types'

export interface WireNode {
  id: string
  user_id?: string
  parent_id: string | null
  rank: string
  text: string
  done: boolean
  done_at?: string | null // optional on the wire: rows written before the column existed
  doing?: boolean  // same: added 2026-11-24
  collapsed: boolean
  numbered: boolean
  header?: boolean // optional on the wire: rows written before the column existed
  pad?: boolean    // same: added 2026-11-02
  slot?: string | null // same: added 2026-11-23
  pinned?: boolean // same: added 2026-11-25
  count_hidden?: boolean // same: added 2026-11-25
  icon?: string | null // same: added 2026-12-09
  color?: string | null // same: added 2026-12-09
  hidden?: boolean // same: added 2026-12-09
  // `due` and `repeat` are kept in the two columns under them since 2026-11-29, when the
  // lines that are out moved from under Later to the root. A build from before then takes
  // the day off a line that is out anywhere but under Later, and the rule off a template:
  // it reads `due` and `repeat`, finds nothing there, and leaves the lines alone. The
  // server moves what such a build writes there into the new columns (the migration).
  due?: string | null // same: added 2026-11-25; not written since 2026-11-29
  out_until?: string | null // where the day was from 2026-11-29 to 2026-12-09; not written since
  repeat_rule?: string | null // the same for a template's rule
  // Since 2026-12-09 a line with a reminder stays in its pad, and a template too. A build from
  // before takes the day off a line that is out anywhere but the root, and the rule off such a
  // template, so the two moved again, to columns it does not read. The server moves what such
  // a build writes to the old ones (the migration).
  later_until?: string | null // the reminder's day (`due` on the row)
  slot_rank?: string | null // the line's place in its hour and its day (`slotRank` on the row), added 2026-12-10
  later_rank?: string | null // the line's place in Later (`laterRank` on the row)
  repeat_plan?: string | null // a template's rule (`repeat` on the row)
  fresh?: boolean // same: added 2026-11-25
  divider?: boolean // same: added 2026-11-27
  repeat?: string | null // same: added 2026-11-27
  origin?: string | null // same: added 2026-11-27
  cancelled?: boolean // same: added 2026-12-01
  trashed?: boolean // same: added 2026-12-01
  checkbox?: boolean // same: added 2026-12-23
  pad_type?: string | null // same: added 2026-12-27
  home?: string | null // same: added 2026-12-27
  listed?: boolean | null // same: added 2026-12-31
  updated_at: string
  deleted_at: string | null
  synced_at?: string
}

export function toWire(raw: NodeRow): WireNode {
  const r = normalizeRow(raw)
  return {
    id: r.id,
    parent_id: r.parentId,
    rank: r.rank,
    text: r.text,
    done: r.done,
    done_at: r.doneAt,
    doing: r.doing,
    collapsed: r.collapsed,
    numbered: r.numbered,
    header: r.header,
    divider: r.divider,
    checkbox: r.checkbox,
    pad: r.pad,
    slot: r.slot,
    slot_rank: r.slotRank,
    pinned: r.pinned,
    count_hidden: r.countHidden,
    icon: r.icon,
    color: r.color,
    hidden: r.hidden,
    pad_type: r.padType,
    home: r.home,
    listed: r.listed,
    later_until: r.due,
    later_rank: r.laterRank,
    fresh: r.fresh,
    repeat_plan: r.repeat,
    origin: r.origin,
    cancelled: r.cancelled,
    updated_at: r.updatedAt,
    deleted_at: r.deletedAt,
    trashed: r.trashed,
  }
}

export function fromWire(w: WireNode): { row: NodeRow; syncedAt: string } {
  return {
    row: {
      id: w.id,
      parentId: w.parent_id,
      rank: w.rank,
      text: w.text,
      done: w.done,
      doneAt: w.done && w.done_at ? new Date(w.done_at).toISOString() : null,
      // The watch crosses a line out without knowing this column, so done wins over doing.
      doing: w.doing === true && !w.done,
      collapsed: w.collapsed,
      numbered: w.numbered,
      header: w.header === true && !w.numbered,
      divider: w.divider === true && !w.numbered && w.header !== true,
      checkbox: w.checkbox === true && !w.numbered && w.header !== true && w.divider !== true,
      pad: w.pad === true,
      slot: w.slot ?? null,
      slotRank: (w.slot ?? null) === null ? null : (w.slot_rank ?? null),
      pinned: w.pinned === true,
      countHidden: w.count_hidden === true,
      icon: w.icon || null,
      color: w.color || null,
      // The server clears it on a row that is not a pad; an old row may lack it.
      hidden: w.hidden === true && w.pad === true,
      // The same: only a pad row has a type, and one from before has none (a Project).
      padType: w.pad === true ? (w.pad_type || null) : null,
      // A sub item's own pad: no pad row has one, and a row from before has none.
      home: w.pad === true ? null : (w.home || null),
      listed: w.listed ?? null,
      due: w.later_until ?? w.out_until ?? w.due ?? null,
      laterRank: (w.later_until ?? w.out_until ?? w.due ?? null) === null ? null : (w.later_rank ?? null),
      fresh: w.fresh === true,
      repeat: w.repeat_plan ?? w.repeat_rule ?? w.repeat ?? null,
      origin: w.origin ?? null,
      // Like doing: a build that does not know the column can take a line's done away.
      cancelled: w.cancelled === true && w.done,
      updatedAt: new Date(w.updated_at).toISOString(),
      deletedAt: w.deleted_at === null ? null : new Date(w.deleted_at).toISOString(),
      // A build that does not know the column can bring a line back and leave this true.
      trashed: w.trashed === true && w.deleted_at !== null,
    },
    syncedAt: w.synced_at ?? '',
  }
}
