// Timeblock (Kevin, 2026-12-28: "a Timeblock view that assumes I only want to focus on a
// specific pad per hour"): an hour of a day can be given to a pad, and hours in a row that
// are given to the same pad are one block, as long as they run. It is a plan, beside Hours:
// nothing is recorded, no line moves, and a block shows the top of its pad as it is now.
//
// Storage: one row of Hours' settings per hour (`hour_settings`, which syncs one key at a
// time, last write wins), under `block.<calendar day>T<hour>`, the same slot a line's `slot`
// names. The value is the pad's row id, 'inbox', or '' for an hour that was given back.
// Nothing is kept of a block's length: it is read off its hours, so two devices that each
// give an hour away never have a length to disagree on.
import { padLines } from './pads'
import { slotDoneIn, slotKey, slotTops } from './slot'
import { buildIndex } from './tree'
import type { PadId } from './pads'
import type { NodeRow, Rows } from './types'

export const BLOCK_KEY = 'block.'
// The Inbox has no row, so no id: its word here, as an address has it.
export const BLOCK_INBOX = 'inbox'
const SLOT = /^\d{4}-\d{2}-\d{2}T\d{2}$/
const ID = /^[\w-]{1,64}$/

// The setting's key for an hour: the calendar's day and hour, never the day as drawn.
export function blockKey(day: string, hour: number): string {
  return BLOCK_KEY + slotKey(day, hour)
}

// What one setting says: the hour's slot and the place it is given to, null for a key that
// is no block's. `place` is null for an hour given back.
export function readBlock(key: string, value: string): { slot: string; place: string | null } | null {
  if (!key.startsWith(BLOCK_KEY)) return null
  const slot = key.slice(BLOCK_KEY.length)
  if (!SLOT.test(slot)) return null
  return { slot, place: ID.test(value) ? value : null }
}

// Every hour that is given to a place, by its slot.
export type BlockMap = Readonly<Record<string, string>>
export function blockMap(settings: readonly { key: string; value: string }[]): BlockMap {
  const out: Record<string, string> = {}
  for (const s of settings) {
    const b = readBlock(s.key, s.value)
    if (b?.place) out[b.slot] = b.place
  }
  return out
}

// The pad a place's word names: null is the Inbox.
export function blockPad(place: string): PadId {
  return place === BLOCK_INBOX ? null : place
}
export function blockPlace(pad: PadId): string {
  return pad ?? BLOCK_INBOX
}
// Whether the place is still there: the Inbox always, a pad while its row is a live pad.
export function blockKnown(all: Rows, place: string): boolean {
  if (place === BLOCK_INBOX) return true
  const r = all[place]
  return !!r && r.pad && r.deletedAt === null
}

export interface BlockSlot { day: string; hour: number }
// A run of hours given to one place, or one hour given to none (`place` null).
export interface TimeBlock { place: string | null; slots: BlockSlot[] }

// A day's hours as blocks, in the order given (the day's slots, from its start): hours in a
// row with the same place are one block, an hour with none stands alone. A place that is
// gone (a pad deleted since) reads as none.
export function dayBlocks(blocks: BlockMap, slots: readonly BlockSlot[], known: (place: string) => boolean = () => true): TimeBlock[] {
  const out: TimeBlock[] = []
  for (const slot of slots) {
    const said = blocks[slotKey(slot.day, slot.hour)]
    const place = said !== undefined && known(said) ? said : null
    const last = out[out.length - 1]
    if (place !== null && last && last.place === place) last.slots.push(slot)
    else out.push({ place, slots: [slot] })
  }
  return out
}

// What a block shows of its lines.
//   scheduled  the lines given to one of its hours, of any pad, done or not, in the hours' order
//   lines      the top of its pad: the open top-level lines that wait for no time of their own
//   done       its pad's lines crossed out while one of its hours ran, beyond the scheduled ones
export interface BlockPreview { scheduled: NodeRow[]; lines: NodeRow[]; done: NodeRow[] }
export function blockPreview(all: Rows, block: TimeBlock, today?: string): BlockPreview {
  const seen = new Set<string>()
  const scheduled: NodeRow[] = []
  const done: NodeRow[] = []
  const pad = block.place === null ? undefined : blockPad(block.place)
  for (const s of block.slots) {
    const key = slotKey(s.day, s.hour)
    for (const r of slotTops(all, key)) {
      if (r.deletedAt !== null || seen.has(r.id)) continue
      seen.add(r.id)
      scheduled.push(r)
    }
    if (pad === undefined) continue
    for (const r of slotDoneIn(all, key)) {
      if (r.deletedAt !== null && r.trashed) continue
      if (!seen.has(r.id) && padOfRow(all, r) === pad) done.push(r)
    }
  }
  const lines = pad === undefined ? [] : padLines(buildIndex(all), pad, true, today).filter((r) => !r.slot && !seen.has(r.id))
  return { scheduled, lines, done }
}

// The pad a row is in: the pad row at the top of its parents, else the Inbox.
function padOfRow(all: Rows, row: NodeRow): PadId {
  let cur: NodeRow | undefined = row
  for (let n = 0; cur && cur.parentId !== null && n < 64; n++) cur = all[cur.parentId]
  return cur && cur.pad && cur.id !== row.id ? cur.id : null
}

// How a block's hours read: "9am", "9am to 12pm" (the hour it ends at, not its last hour).
export function blockSpan(block: TimeBlock, label: (hour: number) => string): { from: string; to: string | null; hours: number } {
  const first = block.slots[0]!
  const last = block.slots[block.slots.length - 1]!
  const hours = block.slots.length
  return { from: label(first.hour), to: hours > 1 ? label((last.hour + 1) % 24) : null, hours }
}
