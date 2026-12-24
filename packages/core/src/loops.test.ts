import { describe, expect, it } from 'vitest'
import { settleLoops } from './loops'
import { flatten, buildIndex } from './tree'
import { idOf, pad, testCtx } from './testing'
import { formatRepeat } from './repeat'
import { DATA_VERSION } from './version'
import type { Rows } from './types'

// Two rows of a table, each put under the other, as two devices' moves leave them.
function looped(rows: Rows, pairs: [string, string, string?][]): Rows {
  let out = rows
  for (const [id, parentId, updatedAt] of pairs) out = { ...out, [id]: { ...out[id]!, parentId, ...(updatedAt ? { updatedAt } : null) } }
  return out
}
// Every row's way up ends: at the root, at a row that is not there, or the test fails.
function ends(rows: Rows): boolean {
  for (const r of Object.values(rows)) {
    let cur: string | null = r.id
    for (let n = 0; cur !== null && rows[cur]; n++) {
      if (n > Object.keys(rows).length) return false
      cur = rows[cur]!.parentId
    }
  }
  return true
}

describe('settleLoops', () => {
  it('answers with the same table when there is no loop', () => {
    const rows = pad('a\n  b\n    c\nd')
    expect(settleLoops(rows, testCtx())).toBe(rows)
  })

  it('puts the row written last at the root, as an edit', () => {
    const rows = pad('x\ny\nz')
    const [x, y] = [idOf(rows, 'x'), idOf(rows, 'y')]
    const table = looped(rows, [[y, x, '2026-12-24T01:00:00.000Z'], [x, y, '2026-12-24T02:00:00.000Z']])
    const ctx = testCtx()
    const out = settleLoops(table, ctx)
    expect(out[x]!.parentId).toBeNull()
    expect(out[x]!.updatedAt).not.toBe(table[x]!.updatedAt)
    expect(out[y]).toBe(table[y])
    expect(out[idOf(rows, 'z')]).toBe(table[idOf(rows, 'z')])
    expect(ends(out)).toBe(true)
    expect(flatten(buildIndex(out), false).map((r) => out[r.id]!.text).sort()).toEqual(['x', 'y', 'z'])
  })

  it('cuts the same row whatever order the table lists its rows in', () => {
    const rows = pad('x\ny')
    const [x, y] = [idOf(rows, 'x'), idOf(rows, 'y')]
    const stamp = '2026-12-24T01:00:00.000Z'
    const table = looped(rows, [[y, x, stamp], [x, y, stamp]])
    const turned = Object.fromEntries(Object.entries(table).reverse())
    const cut = (t: Rows) => Object.values(settleLoops(t, testCtx())).filter((r) => r.parentId === null).map((r) => r.id)
    expect(cut(table)).toEqual([x > y ? x : y])
    expect(cut(turned)).toEqual(cut(table))
  })

  it('cuts a loop of three once, and leaves what hangs from it under it', () => {
    const rows = pad('a\nb\nc\n  under c')
    const [a, b, c] = [idOf(rows, 'a'), idOf(rows, 'b'), idOf(rows, 'c')]
    const table = looped(rows, [[a, b, '2026-12-24T01:00:00.000Z'], [b, c, '2026-12-24T02:00:00.000Z'], [c, a, '2026-12-24T03:00:00.000Z']])
    const out = settleLoops(table, testCtx())
    expect(out[c]!.parentId).toBeNull()
    expect(out[b]!.parentId).toBe(c)
    expect(out[a]!.parentId).toBe(b)
    expect(out[idOf(rows, 'under c')]!.parentId).toBe(c)
    expect(ends(out)).toBe(true)
  })

  it('cuts each of two loops', () => {
    const rows = pad('a\nb\nc\nd')
    const [a, b, c, d] = [idOf(rows, 'a'), idOf(rows, 'b'), idOf(rows, 'c'), idOf(rows, 'd')]
    const out = settleLoops(looped(rows, [[a, b], [b, a], [c, d], [d, c]]), testCtx())
    expect(ends(out)).toBe(true)
    expect(Object.values(out).filter((r) => r.parentId === null)).toHaveLength(2)
  })

  it('counts a tombstone: a walk upward does not stop at one', () => {
    const rows = pad('x\ny')
    const [x, y] = [idOf(rows, 'x'), idOf(rows, 'y')]
    const table = looped({ ...rows, [y]: { ...rows[y]!, deletedAt: '2026-12-24T00:00:00.000Z' } }, [[y, x], [x, y]])
    expect(ends(settleLoops(table, testCtx()))).toBe(true)
  })

  it('passes over a row this build cannot read while the loop has another', () => {
    const rows = pad('x\ny')
    const [x, y] = [idOf(rows, 'x'), idOf(rows, 'y')]
    const newer = JSON.stringify({ ...JSON.parse(formatRepeat({ mode: 'every', n: 1, unit: 'd', keep: 'reuse', on: [], weeks: [], days: [], from: '2026-12-01', next: '2026-12-25', slot: null, at: '2026-12-24' })), v: DATA_VERSION + 1 })
    const table = looped({ ...rows, [x]: { ...rows[x]!, repeat: newer } }, [[y, x, '2026-12-24T01:00:00.000Z'], [x, y, '2026-12-24T02:00:00.000Z']])
    const out = settleLoops(table, testCtx())
    expect(out[x]).toBe(table[x])
    expect(out[y]!.parentId).toBeNull()
  })
})
