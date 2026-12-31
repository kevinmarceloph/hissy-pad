// One row of the `nodes` table. Flat on purpose: the tree is derived from parentId + rank
// (see tree.ts), and every edit is a change to one or more rows, which is what makes
// per-row sync possible (PLAN.md, "Data model").
export interface NodeRow {
  id: string
  parentId: string | null   // null = top level of the pad
  rank: string              // fractional index among siblings (rank.ts); tiebreak by id
  text: string              // plain text, may contain newlines
  done: boolean
  doneAt: string | null     // when `done` last flipped on; null when not done or done before the column existed
  doing: boolean            // being worked on: the middle of open, doing, done; never true on a done line
  cancelled: boolean        // done as dropped, not finished: drawn with its own mark; only ever true on a done line
  collapsed: boolean        // synced across devices on purpose
  numbered: boolean         // shown as "1." within its run of consecutive numbered siblings
  header: boolean           // bold, with a "#" for a bullet; never numbered at the same time
  divider: boolean          // retired, 2026-12-25: a section divider, from 2026-11-27 until then. Always false in the store: retireDividers (divider.ts) makes a row that still has it a bullet whose words start with "--- ". Kept because the server has the column and a build from before still writes it
  checkbox: boolean         // a bullet with a box beside it that one click ticks: ticked is `done` (2026-12-23); never numbered or a header at the same time
  pad: boolean              // a root-level node that is a pad of its own (pads.ts); its subtree is that pad
  slot: string | null       // the hour this line is assigned to in Hours, 'YYYY-MM-DDTHH' (a calendar day and hour, device local time; slot.ts)
  pinned: boolean           // kept at the top of its pad, above a divider (pins.ts); only ever true on a pad's top-level line
  countHidden: boolean      // a pad row whose tab leaves out its count of open lines (set from the pad's sheet; synced)
  icon: string | null       // a pad's or a sub-pad's own icon, one emoji (look.ts, 2026-12-09): the pad is the category; null for none, and on any other row
  color: string | null      // a pad's or a sub-pad's own color, a palette key, never a hex; null for none, and on any other row
  hidden: boolean           // a pad row left out of the list of pads; only ever true on a pad row
  padType: string | null    // a pad row's type, a word of PAD_TYPES (padtype.ts, 2026-12-27): the list of pads is grouped by it. null on a Project, which is what every pad from before is, and on any other row; read it through padTypeOf
  listed: boolean | null    // whether the row is shown in the lists of pads and is a place lines can be moved to (listed.ts, 2026-12-31): true or false once it was said, null while it was not, which is every row from before: such a row is listed when it is a pad or a sub-pad. Read it through isListed. Nothing writes it yet
  home: string | null       // a sub item's own pad (home.ts, 2026-12-27): the id of a pad's or a sub-pad's row, or 'inbox'; the line stays under its line and takes that pad's look. null on a line that is of the place it lives in, which is every line at the top level of one
  due: string | null        // a reminder: the day the line is in Later until, 'YYYY-MM-DD' (boomerang.ts); from that day on it is in Later's Now. The line stays in its pad
  slotRank: string | null   // the line's place among the lines of its hour and of its day (slot.ts: an hour and Today keep their own order); null until it is moved there, and with no slot
  laterRank: string | null  // the line's place in Later's own order (later.ts): among Now's lines, or among its day's; null with no reminder
  fresh: boolean            // came back to Later from a boomerang and has not been touched since: drawn with a dot
  repeat: string | null     // a recurring item's template: its rule as JSON (repeat.ts); kept under Later for good, with `due` set to FOREVER
  origin: string | null     // an instance of a recurring item: the id of the template it was made from
  updatedAt: string         // ISO timestamp from the client that made the change (clock.ts)
  deletedAt: string | null  // out of the pads since then: archived, or deleted (`trashed`); clients never hard-delete
  trashed: boolean          // deleted, not archived (2026-12-01): out of the Archive and of Search, listed under Deleted; only ever true with `deletedAt`
}

// Fill in fields a row written by an older build may lack (a column added later). Any
// row read from local storage goes through this before it is used or pushed.
export function normalizeRow(r: Partial<NodeRow> & { id: string }): NodeRow {
  return {
    id: r.id,
    parentId: r.parentId ?? null,
    rank: r.rank ?? 'a0',
    text: r.text ?? '',
    done: r.done === true,
    doneAt: r.done === true ? (r.doneAt ?? null) : null,
    doing: r.doing === true && r.done !== true,
    cancelled: r.cancelled === true && r.done === true,
    collapsed: r.collapsed === true,
    numbered: r.numbered === true,
    header: r.header === true && r.numbered !== true,
    divider: r.divider === true && r.numbered !== true && r.header !== true,
    checkbox: r.checkbox === true && r.numbered !== true && r.header !== true && r.divider !== true,
    pad: r.pad === true,
    slot: r.slot ?? null,
    slotRank: (r.slot ?? null) === null ? null : (r.slotRank ?? null),
    pinned: r.pinned === true,
    countHidden: r.countHidden === true,
    icon: r.icon || null,
    color: r.color || null,
    hidden: r.hidden === true && r.pad === true,
    padType: r.pad === true ? (r.padType || null) : null,
    listed: r.listed === true ? true : r.listed === false ? false : null,
    home: r.pad === true ? null : (r.home || null),
    due: r.due ?? null,
    laterRank: (r.due ?? null) === null ? null : (r.laterRank ?? null),
    fresh: r.fresh === true,
    repeat: r.repeat ?? null,
    origin: r.origin ?? null,
    updatedAt: r.updatedAt ?? new Date(0).toISOString(),
    deletedAt: r.deletedAt ?? null,
    trashed: r.trashed === true && (r.deletedAt ?? null) !== null,
  }
}

// Every column of a row, listed once. The Record type makes the compiler insist that a
// new NodeRow field is added here too, which is what keeps sameRow honest.
const ROW_FIELDS: Record<keyof NodeRow, true> = {
  id: true, parentId: true, rank: true, text: true, done: true, doneAt: true, doing: true, cancelled: true, collapsed: true,
  numbered: true, header: true, divider: true, checkbox: true, pad: true, slot: true, slotRank: true, pinned: true, countHidden: true, icon: true, color: true, hidden: true, padType: true, listed: true, home: true, due: true, laterRank: true, fresh: true, repeat: true, origin: true, updatedAt: true, deletedAt: true, trashed: true,
}
export const ROW_KEYS = Object.keys(ROW_FIELDS) as (keyof NodeRow)[]

// True when two rows hold the same value in every column.
export function sameRow(a: Partial<NodeRow>, b: Partial<NodeRow>): boolean {
  return ROW_KEYS.every((k) => a[k] === b[k])
}

// The four ways a line can look. Stored as booleans (numbered, header, checkbox) so the column
// set only ever grows; kindOf/setKind keep them exclusive. A fifth, the section divider, was
// retired on 2026-12-25 (divider.ts).
export type NodeKind = 'plain' | 'numbered' | 'header' | 'checkbox'

// The states a line goes through: open (•), doing (a dot in a ring), done (×), and cancelled
// (−), a way of being done: dropped rather than finished. Stored as three booleans (done,
// doing, cancelled) so `done` keeps meaning what it always has everywhere else: a cancelled
// line is done, so it is crossed out, counted and cleared like any other (2026-12-01).
export type LineState = 'open' | 'doing' | 'done' | 'cancelled'

export function stateOf(r: Pick<NodeRow, 'done' | 'doing'> & { cancelled?: boolean }): LineState {
  return r.done ? (r.cancelled ? 'cancelled' : 'done') : r.doing ? 'doing' : 'open'
}

export function kindOf(r: Pick<NodeRow, 'numbered' | 'header'> & { checkbox?: boolean }): NodeKind {
  return r.numbered ? 'numbered' : r.header ? 'header' : r.checkbox ? 'checkbox' : 'plain'
}

// The client's whole local copy, keyed by id. Ops take one and return a new one with
// structural sharing: only the changed rows are new objects.
export type Rows = Readonly<Record<string, NodeRow>>

// What an op needs from the outside world. Kept injectable so tests are deterministic.
export interface OpCtx {
  now: () => string   // monotonic ISO timestamp, see createClock
  newId: () => string // uuid
}
