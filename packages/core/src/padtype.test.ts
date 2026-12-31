import { describe, expect, it } from 'vitest'
import { pad, testCtx } from './testing'
import { createPad, listPads, movePad, padToLine, setPadType } from './pads'
import { PAD_TYPES, PAD_TYPE_TITLE, padTypeGroups, padTypeOf } from './padtype'
import { changedRows } from './sync/store'
import { fromWire, toWire } from './sync/wire'
import { normalizeRow } from './types'

// The Inbox with a line, and four pads made in this order: Work, Groceries, Run, Trip.
function table() {
  const ctx = testCtx()
  let rows = pad('A', ctx)
  const ids: Record<string, string> = {}
  for (const name of ['Work', 'Groceries', 'Run', 'Trip']) {
    const made = createPad(rows, ctx, name)
    rows = made.rows
    ids[name] = made.padId
  }
  return { ctx, rows, ids }
}
const names = (rows: Parameters<typeof listPads>[0]) => listPads(rows).map((p) => p.text)

describe('pad types', () => {
  it('there are three, in the order Projects, Lists, Habits', () => {
    expect(PAD_TYPES.map((t) => PAD_TYPE_TITLE[t])).toEqual(['Projects', 'Lists', 'Habits'])
  })

  it('every pad from before is a Project, with nothing written on its row', () => {
    const t = table()
    expect(listPads(t.rows).map((p) => [p.padType, padTypeOf(p)])).toEqual(Array(4).fill([null, 'project']))
    expect(padTypeOf(normalizeRow({ id: 'old', pad: true }))).toBe('project')
    expect(padTypeOf(undefined)).toBe('project')
  })

  it('the pads are listed by type, each type in the order its pads have', () => {
    const t = table()
    let rows = setPadType(t.rows, t.ctx, t.ids.Run!, 'habit')
    rows = setPadType(rows, t.ctx, t.ids.Groceries!, 'list')
    expect(names(rows)).toEqual(['Work', 'Trip', 'Groceries', 'Run'])
    expect(padTypeGroups(listPads(rows), padTypeOf).map((g) => [g.title, g.pads.map((p) => p.text)])).toEqual([
      ['Projects', ['Work', 'Trip']],
      ['Lists', ['Groceries']],
      ['Habits', ['Run']],
    ])
    // A type with no pad has no group.
    expect(padTypeGroups(listPads(t.rows), padTypeOf).map((g) => g.title)).toEqual(['Projects'])
  })

  it('a pad given a type is the last of that group, only its row is written, and the same type again changes nothing', () => {
    const t = table()
    const lists = setPadType(setPadType(t.rows, t.ctx, t.ids.Trip!, 'list'), t.ctx, t.ids.Work!, 'list')
    expect(names(lists)).toEqual(['Groceries', 'Run', 'Trip', 'Work'])
    expect(changedRows(t.rows, setPadType(t.rows, t.ctx, t.ids.Work!, 'list')).map((r) => r.text)).toEqual(['Work'])
    expect(setPadType(lists, t.ctx, t.ids.Work!, 'list')).toBe(lists)
    // Back to a Project: the word is taken off the row.
    const back = setPadType(lists, t.ctx, t.ids.Work!, 'project')
    expect(back[t.ids.Work!]!.padType).toBeNull()
    expect(names(back)).toEqual(['Groceries', 'Run', 'Work', 'Trip'])
    // Not a line, and not a row that is gone.
    expect(setPadType(t.rows, t.ctx, Object.values(t.rows).find((r) => r.text === 'A')!.id, 'list')).toBe(t.rows)
    expect(setPadType(t.rows, t.ctx, 'nope', 'list')).toBe(t.rows)
  })

  it('a new pad can be made with its type', () => {
    const t = table()
    const made = createPad(t.rows, t.ctx, 'Stretch', 'habit')
    expect(made.rows[made.padId]!.padType).toBe('habit')
    expect(createPad(t.rows, t.ctx, 'Plain').rows[createPad(t.rows, t.ctx, 'Plain').padId]?.padType ?? null).toBeNull()
  })

  it('a pad moves among the pads of its type and never passes one of another', () => {
    const t = table()
    // Root order: Work, Groceries (a list), Run, Trip.
    const rows = setPadType(t.rows, t.ctx, t.ids.Groceries!, 'list')
    expect(names(rows)).toEqual(['Work', 'Run', 'Trip', 'Groceries'])
    const up = movePad(rows, t.ctx, t.ids.Trip!, -1)
    expect(names(up)).toEqual(['Work', 'Trip', 'Run', 'Groceries'])
    const top = movePad(up, t.ctx, t.ids.Trip!, -1)
    expect(names(top)).toEqual(['Trip', 'Work', 'Run', 'Groceries'])
    expect(movePad(top, t.ctx, t.ids.Trip!, -1)).toBe(top)
    // The last project stops there, and the only list has nowhere to go.
    expect(movePad(rows, t.ctx, t.ids.Trip!, 1)).toBe(rows)
    expect(movePad(rows, t.ctx, t.ids.Groceries!, -1)).toBe(rows)
    expect(movePad(rows, t.ctx, t.ids.Groceries!, 1)).toBe(rows)
  })

  it('only a pad row has a type: a pad folded into a line loses it', () => {
    const t = table()
    const rows = setPadType(t.rows, t.ctx, t.ids.Run!, 'habit')
    const folded = padToLine(rows, t.ctx, t.ids.Run!, { padId: t.ids.Work!, subId: null })!
    expect(folded[t.ids.Run!]!.padType).toBeNull()
    expect(normalizeRow({ id: 'x', pad: false, padType: 'habit' }).padType).toBeNull()
  })

  it('the type travels as pad_type, and a word this build does not know is kept and read as a Project', () => {
    const t = table()
    const row = setPadType(t.rows, t.ctx, t.ids.Run!, 'habit')[t.ids.Run!]!
    expect(toWire(row).pad_type).toBe('habit')
    expect(fromWire(toWire(row)).row.padType).toBe('habit')
    expect(toWire(t.rows[t.ids.Work!]!).pad_type).toBeNull()
    const later = fromWire({ ...toWire(row), pad_type: 'ritual' }).row
    expect(later.padType).toBe('ritual')
    expect(padTypeOf(later)).toBe('project')
    expect(toWire(later).pad_type).toBe('ritual')
    // A row written before the column, and a line that carries one by mistake.
    const { pad_type: _gone, ...old } = toWire(row)
    void _gone
    expect(fromWire(old).row.padType).toBeNull()
    expect(fromWire({ ...toWire(row), pad: false }).row.padType).toBeNull()
  })
})
