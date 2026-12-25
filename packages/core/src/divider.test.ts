// The section divider is retired: a row that still is one becomes a bullet, and nothing makes one.
import { describe, expect, it } from 'vitest'
import { retireDividers, retiredText } from './divider'
import { insertOutline, parseOutline, toOutline } from './paste'
import { DATA_VERSION } from './version'
import { kindOf, normalizeRow, type Rows } from './types'
import { fromWire, toWire } from './sync/wire'
import { idOf, pad, shape, testCtx } from './testing'

describe('the retired section divider', () => {
  it('a row that is one becomes a plain bullet whose words start with "--- ", where it stood', () => {
    const ctx = testCtx()
    const made = pad('A\nPart\n  Under\nB\nBlank', ctx)
    const part = idOf(made, 'Part')
    const blank = idOf(made, 'Blank')
    const rows: Rows = { ...made, [part]: { ...made[part]!, divider: true }, [blank]: { ...made[blank]!, divider: true, text: ' ' } }
    const out = retireDividers(rows, ctx)
    expect(shape(out)).toBe('A\n--- Part\n  Under\nB\n---')
    expect(out[part]).toMatchObject({ divider: false, text: '--- Part', rank: rows[part]!.rank, parentId: null })
    expect(kindOf(out[part]!)).toBe('plain')
    // Stamped, so the change is synced; the rows beside it are the same objects.
    expect(out[part]!.updatedAt > rows[part]!.updatedAt).toBe(true)
    expect(out[idOf(made, 'A')]).toBe(rows[idOf(made, 'A')])
    // Once is enough: nothing is prefixed twice.
    expect(retireDividers(out, ctx)).toBe(out)
  })

  it('answers with the table itself when no row is one', () => {
    const rows = pad('A\n--- already a bullet\nB')
    expect(retireDividers(rows, testCtx())).toBe(rows)
  })

  it('reaches archived and deleted rows, and leaves a row this build cannot read', () => {
    const ctx = testCtx()
    const made = pad('Gone\nNewer', ctx)
    const gone = idOf(made, 'Gone')
    const newer = idOf(made, 'Newer')
    const later = JSON.stringify({ v: DATA_VERSION + 1 })
    const rows: Rows = {
      ...made,
      [gone]: { ...made[gone]!, divider: true, deletedAt: '2026-12-01T00:00:00.000Z', trashed: true },
      [newer]: { ...made[newer]!, divider: true, repeat: later },
    }
    const out = retireDividers(rows, ctx)
    expect(out[gone]).toMatchObject({ divider: false, text: '--- Gone', trashed: true })
    expect(out[newer]).toBe(rows[newer])
  })

  it('says a rule with no words as "---"', () => {
    expect(retiredText('')).toBe('---')
    expect(retiredText('Ideas')).toBe('--- Ideas')
  })

  it('a pasted rule is an ordinary line, and so it is copied', () => {
    expect(parseOutline('---\n--- Part one ---\n- --- a bullet')).toEqual([
      { text: '---', depth: 0 },
      { text: '--- Part one ---', depth: 0 },
      { text: '--- a bullet', depth: 0 },
    ])
    const ctx = testCtx()
    const res = insertOutline({}, ctx, parseOutline('--- Part\n  B'), { parentId: null, afterId: null })
    expect(shape(res.rows)).toBe('--- Part\n  B')
    expect(Object.values(res.rows).some((r) => r.divider)).toBe(false)
    expect(toOutline(res.rows, [res.ids[0]!])).toBe('- --- Part\n  - B')
  })

  it('the column still travels on the wire, so a build from before is read and the server is told', () => {
    const rows = pad('Part')
    const row = { ...rows[idOf(rows, 'Part')]!, divider: true }
    expect(toWire(row).divider).toBe(true)
    expect(fromWire(toWire(row)).row.divider).toBe(true)
    expect(toWire(retireDividers({ [row.id]: row }, testCtx())[row.id]!).divider).toBe(false)
    expect(normalizeRow({ id: 'x' }).divider).toBe(false)
  })
})
