import { describe, expect, it } from 'vitest'
import { groupPad, padGroup, scopeEverything, unscopeEverything } from './everything'
import { insertAfter, insertAtTop, moveNodes, moveSibling, dedent, remove, setDone } from './ops'
import { changedRows } from './sync/store'
import { createPad, moveToPlace, scopePad } from './pads'
import { makeRepeat, REPEAT_DEFAULT } from './repeat'
import { groupSections } from './schedule'
import { buildIndex, flatten } from './tree'
import { idOf, pad, shape, testCtx } from './testing'
import type { NodeRow, Rows } from './types'

const ctx = testCtx()

// The Inbox holds A (with A1) and B; the pad Work holds W1 and W2 (with W2a); Home holds H1.
function table(): { all: Rows; work: string; home: string } {
  let all = pad('A\n  A1\nB\nW1\nW2\n  W2a\nH1', ctx)
  const w = createPad(all, ctx, 'Work')
  all = moveToPlace(w.rows, ctx, [idOf(all, 'W2'), idOf(all, 'W1')], { padId: w.padId, subId: null })
  const h = createPad(all, ctx, 'Home')
  all = moveToPlace(h.rows, ctx, [idOf(all, 'H1')], { padId: h.padId, subId: null })
  return { all, work: w.padId, home: h.padId }
}
const write = (all: Rows, back: readonly NodeRow[]): Rows => {
  const next = { ...all }
  for (const r of back) next[r.id] = r
  return next
}
// An op on the view, written back to the table.
function run(all: Rows, op: (rows: Rows) => Rows): Rows {
  const view = scopeEverything(all)
  const next = op(view.rows)
  return write(all, unscopeEverything(all, view, changedRows(view.rows, next), next))
}
const pads = (all: Rows, work: string, home: string) => [shape(scopePad(all, null, true)), shape(scopePad(all, work, true)), shape(scopePad(all, home, true))]

describe('All Items', () => {
  it('lists every pad\'s lines, the Inbox\'s first, each under its pad\'s group', () => {
    const { all, work, home } = table()
    const view = scopeEverything(all)
    expect(shape(view.rows)).toBe('A\n  A1\nB\nW1\nW2\n  W2a\nH1')
    expect(view.tops.map((id) => view.groups.get(id))).toEqual([padGroup(null), padGroup(null), padGroup(work), padGroup(work), padGroup(home)])
    expect(groupPad(padGroup(null))).toBeNull()
    expect(groupPad(padGroup(work))).toBe(work)
    expect(groupPad('2026-12-24')).toBeUndefined()
    // The same view for the same table, and the same row for a line that did not change.
    expect(scopeEverything(all)).toBe(view)
    expect(scopeEverything({ ...all }).rows[idOf(all, 'W1')]).toBe(view.rows[idOf(all, 'W1')])
  })

  it('leaves out a recurring item\'s template', () => {
    const { all } = table()
    const next = makeRepeat(all, ctx, idOf(all, 'B'), REPEAT_DEFAULT, '2026-12-24', 0).rows
    const texts = scopeEverything(next).tops.map((id) => next[id]!.text)
    expect(texts.filter((t) => t === 'B').length).toBe(1)
    expect(scopeEverything(next).tops.every((id) => next[id]!.repeat === null)).toBe(true)
  })

  it('an edit to a line is written where the line lives', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => setDone(rows, ctx, [idOf(all, 'W1')], true))
    expect(next[idOf(all, 'W1')]!.done).toBe(true)
    expect(next[idOf(all, 'W1')]!.parentId).toBe(work)
    expect(next[idOf(all, 'W1')]!.rank).toBe(all[idOf(all, 'W1')]!.rank)
    expect(pads(next, work, home)).toEqual(['A\n  A1\nB', '~W1\nW2\n  W2a', 'H1'])
  })

  it('a line made under one goes after it, in its pad', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => insertAfter(rows, ctx, idOf(all, 'W1'), 'N').rows)
    expect(pads(next, work, home)).toEqual(['A\n  A1\nB', 'W1\nN\nW2\n  W2a', 'H1'])
  })

  it('a line made at the very top is the Inbox\'s first', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => insertAtTop(rows, ctx, 'N').rows)
    expect(pads(next, work, home)).toEqual(['N\nA\n  A1\nB', 'W1\nW2\n  W2a', 'H1'])
  })

  it('a move among a pad\'s lines is a move in the pad', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => moveSibling(rows, ctx, [idOf(all, 'W2')], 'up'))
    expect(pads(next, work, home)).toEqual(['A\n  A1\nB', 'W2\n  W2a\nW1', 'H1'])
  })

  it('a line moved among another pad\'s lines has moved to that pad, with what is under it', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => moveNodes(rows, ctx, [idOf(all, 'W2')], { parentId: null, afterId: idOf(all, 'A') }))
    expect(pads(next, work, home)).toEqual(['A\n  A1\nW2\n  W2a\nB', 'W1', 'H1'])
    expect(shape(scopeEverything(next).rows)).toBe('A\n  A1\nW2\n  W2a\nB\nW1\nH1')
  })

  it('a line moved down past the last of its pad joins the next pad', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => moveSibling(rows, ctx, [idOf(all, 'B')], 'down'))
    expect(pads(next, work, home)).toEqual(['A\n  A1', 'W1\nB\nW2\n  W2a', 'H1'])
  })

  it('a line brought up from under one goes beside it, in its pad', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => dedent(rows, ctx, [idOf(all, 'W2a')]))
    expect(pads(next, work, home)).toEqual(['A\n  A1\nB', 'W1\nW2\nW2a', 'H1'])
  })

  it('an archived line is archived where it is', () => {
    const { all, work, home } = table()
    const next = run(all, (rows) => remove(rows, ctx, [idOf(all, 'W1')]))
    expect(next[idOf(all, 'W1')]!.deletedAt).not.toBeNull()
    expect(next[idOf(all, 'W1')]!.parentId).toBe(work)
    expect(pads(next, work, home)).toEqual(['A\n  A1\nB', 'W2\n  W2a', 'H1'])
  })

  it('draws a heading over each pad\'s lines, which folds them away', () => {
    const { all, work, home } = table()
    const view = scopeEverything(all)
    const flat = flatten(buildIndex(view.rows), true)
    const open = groupSections(flat, view.rows, view.groups, new Set())
    expect(open.shown.length).toBe(flat.length)
    expect(open.heads.get(idOf(all, 'A'))).toEqual([{ section: 'away', folded: false, count: 2, group: padGroup(null) }])
    expect(open.heads.get(idOf(all, 'W1'))).toEqual([{ section: 'away', folded: false, count: 2, group: padGroup(work) }])
    const folded = groupSections(flat, view.rows, view.groups, new Set([padGroup(work)]))
    expect(folded.shown.map((f) => view.rows[f.id]!.text)).toEqual(['A', 'A1', 'B', 'H1'])
    // A folded pad's heading is drawn over the next pad's.
    expect(folded.heads.get(idOf(all, 'H1'))!.map((h) => [h.group, h.folded])).toEqual([[padGroup(work), true], [padGroup(home), false]])
  })
})
