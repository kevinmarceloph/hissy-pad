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
  row({ id: 'link', parentId: 'dump', rank: 'a1' }),
  row({ id: 'inbox', rank: 'a0' }),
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
  it('a header of the Inbox carries no look, even one it was given before, and takes none', () => {
    const more = { ...all, head: row({ id: 'head', header: true, icon: '🏷️', color: 'moss', rank: 'a000' }), under: row({ id: 'under', parentId: 'head', rank: 'a1' }), plain: row({ id: 'plain', header: true, rank: 'a0000' }) }
    expect(lookRow(more, 'head')).toBeNull()
    expect(lookKey(more, 'under')).toBeNull()
    expect(padLooks(more).map((l) => l.id)).not.toContain('head')
    expect(setLook(more, ctx, 'plain', { icon: '🧪' })).toBe(more)
  })
  it('a line that finds none has no category', () => {
    expect(lookKey(all, 'link')).toBeNull()
    expect(lookKey(all, 'inbox')).toBeNull()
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

describe('a pad\'s emoji in front of a line', () => {
  it('moves the line to that pad or sub-pad, with a reminder for now, and takes the emoji off', async () => {
    const { moveByEmoji, createPad, insertAt, setKind, setListed, isBack, childrenOf, buildIndex } = await import('./index')
    let n = 0
    const ctx = { now: () => `2026-12-09T00:00:00.${String(++n).padStart(3, '0')}Z`, newId: () => `id${++n}` }
    const made = createPad({}, ctx, 'Cook')
    let all = setLook(made.rows, ctx, made.padId, { icon: '🍳', color: 'cobalt' })
    const cook = made.padId
    let res = insertAt(all, ctx, { parentId: cook, afterId: null }, 'Sweets')
    all = setLook(setListed(setKind(res.rows, ctx, [res.newId], 'header'), ctx, res.newId, true), ctx, res.newId, { icon: '🍰' })
    const sweets = res.newId
    res = insertAt(all, ctx, { parentId: null, afterId: null }, '🍳 adobo')
    const a = res.newId
    res = insertAt(res.rows, ctx, { parentId: null, afterId: a }, '🍰 leche flan')
    const b = res.newId
    res = insertAt(res.rows, ctx, { parentId: null, afterId: b }, '🍳still typing')
    const c = res.newId
    res = insertAt(res.rows, ctx, { parentId: cook, afterId: null }, '🍳 sinigang')
    const d = res.newId
    const out = moveByEmoji(res.rows, ctx, [a, b, c, d], '2026-12-09')
    expect(out[a]).toMatchObject({ text: 'adobo', parentId: cook, due: '2026-12-09' })
    expect(isBack(out[a]!, '2026-12-09')).toBe(true)
    expect(childrenOf(buildIndex(out), cook)[0]!.id).toBe(a)
    expect(out[b]).toMatchObject({ text: 'leche flan', parentId: sweets, due: '2026-12-09' })
    // No space yet: left alone. Already there: only the emoji goes.
    expect(out[c]).toBe(res.rows[c])
    expect(out[d]).toMatchObject({ text: 'sinigang', parentId: cook, due: null })
    expect(moveByEmoji(out, ctx, [a, b, c, d], '2026-12-09')).toBe(out)
  })
})
