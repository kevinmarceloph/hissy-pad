import { describe, expect, it } from 'vitest'
import { pad, idOf, testCtx } from './testing'
import { insertAt, setDone, setSlot } from './ops'
import { createPad } from './pads'
import { slotKey } from './slot'
import { blockKey, blockKnown, blockMap, blockPlace, blockPreview, blockSpan, dayBlocks, readBlock, BLOCK_INBOX, type BlockSlot } from './timeblock'

const DAY = '2026-12-28'
const hours = (...list: number[]): BlockSlot[] => list.map((hour) => ({ day: DAY, hour }))
const label = (h: number) => `${h}h`

// The Inbox (A, B, C) and a pad, Work (W1, W2 with a line under it, W3).
function table() {
  const ctx = testCtx()
  let rows = pad('A\nB\nC', ctx)
  const made = createPad(rows, ctx, 'Work')
  rows = made.rows
  const w = made.padId
  rows = insertAt(rows, ctx, { parentId: w, afterId: null }, 'W1').rows
  const w2 = insertAt(rows, ctx, { parentId: w, afterId: idOf(rows, 'W1') }, 'W2')
  rows = insertAt(w2.rows, ctx, { parentId: w2.newId, afterId: null }, 'W2a').rows
  rows = insertAt(rows, ctx, { parentId: w, afterId: w2.newId }, 'W3').rows
  return { rows, ctx, w }
}

describe('timeblock', () => {
  it('an hour is a setting under its calendar slot', () => {
    expect(blockKey(DAY, 9)).toBe('block.2026-12-28T09')
    expect(blockKey(DAY, 9).length).toBeLessThanOrEqual(32)
    expect(readBlock('block.2026-12-28T09', 'abc')).toEqual({ slot: '2026-12-28T09', place: 'abc' })
    expect(readBlock('block.2026-12-28T09', '')).toEqual({ slot: '2026-12-28T09', place: null })
    expect(readBlock('block.2026-12-28T09', 'not an id')).toEqual({ slot: '2026-12-28T09', place: null })
    expect(readBlock('day.start', '6')).toBeNull()
    expect(readBlock('block.tomorrow', 'abc')).toBeNull()
  })

  it('the map holds the hours that are given to a place, and no others', () => {
    const map = blockMap([
      { key: 'day.start', value: '6' },
      { key: blockKey(DAY, 9), value: 'p1' },
      { key: blockKey(DAY, 10), value: '' },
      { key: blockKey(DAY, 11), value: BLOCK_INBOX },
    ])
    expect(map).toEqual({ '2026-12-28T09': 'p1', '2026-12-28T11': 'inbox' })
  })

  it('hours in a row with the same pad are one block; an hour with none stands alone', () => {
    const map = { [slotKey(DAY, 9)]: 'p1', [slotKey(DAY, 10)]: 'p1', [slotKey(DAY, 11)]: 'p1', [slotKey(DAY, 13)]: 'p2', [slotKey(DAY, 14)]: 'p1' }
    const blocks = dayBlocks(map, hours(8, 9, 10, 11, 12, 13, 14))
    expect(blocks.map((b) => [b.place, b.slots.map((s) => s.hour)])).toEqual([
      [null, [8]], ['p1', [9, 10, 11]], [null, [12]], ['p2', [13]], ['p1', [14]],
    ])
    expect(blockSpan(blocks[1]!, label)).toEqual({ from: '9h', to: '12h', hours: 3 })
    expect(blockSpan(blocks[3]!, label)).toEqual({ from: '13h', to: null, hours: 1 })
  })

  it('a block runs over midnight within a day that starts later', () => {
    const slots: BlockSlot[] = [{ day: DAY, hour: 23 }, { day: '2026-12-29', hour: 0 }]
    const map = { [slotKey(DAY, 23)]: 'p1', [slotKey('2026-12-29', 0)]: 'p1' }
    const [block] = dayBlocks(map, slots)
    expect(block!.slots).toHaveLength(2)
    expect(blockSpan(block!, label)).toEqual({ from: '23h', to: '1h', hours: 2 })
  })

  it('a pad that is gone reads as no block', () => {
    const { rows, w } = table()
    expect(blockKnown(rows, w)).toBe(true)
    expect(blockKnown(rows, BLOCK_INBOX)).toBe(true)
    expect(blockKnown(rows, 'nope')).toBe(false)
    expect(blockKnown(rows, idOf(rows, 'A'))).toBe(false)
    const blocks = dayBlocks({ [slotKey(DAY, 9)]: 'nope', [slotKey(DAY, 10)]: w }, hours(9, 10), (p) => blockKnown(rows, p))
    expect(blocks.map((b) => b.place)).toEqual([null, w])
  })

  it('a block previews the top of its pad: open top-level lines that wait for no time', () => {
    const { rows: before, ctx, w } = table()
    let rows = setDone(before, ctx, [idOf(before, 'W1')], true)
    const block = { place: blockPlace(w), slots: hours(9, 10) }
    expect(blockPreview(rows, block).lines.map((r) => r.text)).toEqual(['W2', 'W3'])
    // A line of the pad given another hour has its time already.
    rows = setSlot(rows, ctx, [idOf(rows, 'W3')], slotKey(DAY, 15))
    expect(blockPreview(rows, block).lines.map((r) => r.text)).toEqual(['W2'])
    expect(blockPreview(rows, { place: BLOCK_INBOX, slots: hours(9) }).lines.map((r) => r.text)).toEqual(['A', 'B', 'C'])
  })

  it('the lines given to its hours are inside the block, whichever pad they are of', () => {
    const { rows: before, ctx, w } = table()
    let rows = setSlot(before, ctx, [idOf(before, 'B')], slotKey(DAY, 10))
    rows = setSlot(rows, ctx, [idOf(rows, 'W3')], slotKey(DAY, 9, 2))
    const got = blockPreview(rows, { place: blockPlace(w), slots: hours(9, 10) })
    expect(got.scheduled.map((r) => r.text)).toEqual(['W3', 'B'])
    expect(got.lines.map((r) => r.text)).toEqual(['W1', 'W2'])
    // An hour with no block still lists what was put in it.
    const none = blockPreview(rows, { place: null, slots: hours(10) })
    expect(none.scheduled.map((r) => r.text)).toEqual(['B', 'W3'])
    expect(none.lines).toEqual([])
  })
})
