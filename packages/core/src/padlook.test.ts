import { describe, expect, it } from 'vitest'
import { lookKey, lookRow, padLooks, setHidden, setLook } from './padlook'
import { normalizeRow, type NodeRow, type Rows } from './types'

const ctx = { now: () => '2026-12-09T00:00:00.000Z', newId: () => 'new' }
const row = (r: Partial<NodeRow> & { id: string }): NodeRow => normalizeRow({ text: r.id, ...r })
const table = (...rows: NodeRow[]): Rows => Object.fromEntries(rows.map((r) => [r.id, r]))

// A pad with a look, a sub-pad with its own, a sub-pad with none, and a plain pad.
const all = table(
  row({ id: 'igs', pad: true, icon: '🍚', color: 'moss', rank: 'a1' }),
  row({ id: 'office', parentId: 'igs', header: true, icon: '🧾', color: 'ochre', rank: 'a1' }),
  row({ id: 'receipt', parentId: 'office', rank: 'a1' }),
  row({ id: 'deep', parentId: 'receipt', rank: 'a1' }),
  row({ id: 'misc', parentId: 'igs', header: true, rank: 'a2' }),
  row({ id: 'loose', parentId: 'misc', rank: 'a1' }),
  row({ id: 'top', parentId: 'igs', rank: 'a3' }),
  row({ id: 'dump', pad: true, rank: 'a2' }),
  row({ id: 'link', parentId: 'dump', rank: 'a1', category: 'old' }),
  row({ id: 'inbox', rank: 'a0', category: 'old' }),
  row({ id: 'bare', rank: 'a00' }),
)

describe('a line takes its look from its pad', () => {
  it('the nearest sub-pad with a look, else the pad', () => {
    expect(lookRow(all, 'receipt')?.id).toBe('office')
    expect(lookRow(all, 'deep')?.id).toBe('office')
    expect(lookRow(all, 'loose')?.id).toBe('igs')
    expect(lookRow(all, 'top')?.id).toBe('igs')
  })
  it('a pad and a sub-pad say their own', () => {
    expect(lookRow(all, 'igs')?.id).toBe('igs')
    expect(lookRow(all, 'office')?.id).toBe('office')
    expect(lookRow(all, 'misc')?.id).toBe('igs')
  })
  it('none in a pad with no look, or in the Inbox', () => {
    expect(lookRow(all, 'link')).toBeNull()
    expect(lookRow(all, 'inbox')).toBeNull()
  })
  it('a line that finds none still says its old category', () => {
    expect(lookKey(all, 'link')).toBe('old')
    expect(lookKey(all, 'inbox')).toBe('old')
    expect(lookKey(all, 'bare')).toBeNull()
    expect(lookKey(all, 'top')).toBe('igs')
  })
  it('a header deeper than the top level of a pad is not a sub-pad', () => {
    const t = table(...Object.values(all), row({ id: 'h', parentId: 'top', header: true, icon: '⭐', rank: 'a1' }), row({ id: 'under', parentId: 'h', rank: 'a1' }))
    expect(lookRow(t, 'under')?.id).toBe('igs')
  })
  it('an archived line says the pad it was archived from', () => {
    const t = { ...all, top: { ...all.top!, deletedAt: '2026-12-01T00:00:00.000Z' } }
    expect(lookRow(t, 'top')?.id).toBe('igs')
  })
})

describe('the looks as a list', () => {
  it('every pad and sub-pad that has one', () => {
    expect(padLooks(all).map((l) => l.id).sort()).toEqual(['igs', 'office'])
    expect(padLooks(all).find((l) => l.id === 'office')).toEqual({ id: 'office', label: 'office', icon: '🧾', color: 'ochre' })
  })
})

describe('setting a look', () => {
  it('on a pad and a sub-pad, and taking it away', () => {
    let t = setLook(all, ctx, 'dump', { icon: ' 🔖 ', color: 'stone' })
    expect([t.dump!.icon, t.dump!.color]).toEqual(['🔖', 'stone'])
    t = setLook(t, ctx, 'dump', { icon: '' })
    expect([t.dump!.icon, t.dump!.color]).toEqual([null, 'stone'])
    expect(setLook(all, ctx, 'misc', { color: 'rose' }).misc!.color).toBe('rose')
  })
  it('never on a plain line, and nothing for no change', () => {
    expect(setLook(all, ctx, 'top', { icon: '⭐' })).toBe(all)
    expect(setLook(all, ctx, 'igs', { icon: '🍚' })).toBe(all)
  })
  it('a pad can be hidden, a line cannot', () => {
    expect(setHidden(all, ctx, 'dump', true).dump!.hidden).toBe(true)
    expect(setHidden(all, ctx, 'top', true)).toBe(all)
  })
})
