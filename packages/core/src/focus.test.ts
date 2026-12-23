import { describe, expect, it } from 'vitest'
import { focusAfter, focusRoots, focusCards, focusTrail, scopeFocus, unscopeFocus } from './focus'
import { insertAfter, moveSibling } from './ops'
import { changedRows } from './sync/store'
import { createPad, moveToPlace } from './pads'
import { idOf, pad, shape, testCtx } from './testing'

const ctx = testCtx()

describe('focus', () => {
  it('lifts the lines to the top level in the order the table has them', () => {
    const all = pad('A\n  A1\n  A2\nB\n  B1', ctx)
    const view = scopeFocus(all, [idOf(all, 'B'), idOf(all, 'A2'), idOf(all, 'B1')])
    expect(view.roots).toEqual([idOf(all, 'A2'), idOf(all, 'B')])
    expect(shape(view.rows)).toBe('A2\nB\n  B1')
    // A line that did not change is the same object the next time the view is made.
    expect(scopeFocus({ ...all }, view.roots).rows[idOf(all, 'B')]).toBe(view.rows[idOf(all, 'B')])
  })

  it('leaves out a line that is gone', () => {
    const all = pad('A\nB', ctx)
    expect(focusRoots(all, ['nope', idOf(all, 'B')])).toEqual([idOf(all, 'B')])
  })

  it('the trail is what every focused line is under', () => {
    let all = pad('A\n  A1\n    A1a\n    A1b\n  A2\nB', ctx)
    expect(focusTrail(all, [idOf(all, 'A1a'), idOf(all, 'A1b')]).map((r) => r.text)).toEqual(['A', 'A1'])
    expect(focusTrail(all, [idOf(all, 'A1a'), idOf(all, 'A2')]).map((r) => r.text)).toEqual(['A'])
    expect(focusTrail(all, [idOf(all, 'A1a'), idOf(all, 'B')])).toEqual([])
    const made = createPad(all, ctx, 'Work')
    all = moveToPlace(made.rows, ctx, [idOf(all, 'B')], { padId: made.padId, subId: null })
    expect(focusTrail(all, [idOf(all, 'B')]).map((r) => r.text)).toEqual(['Work'])
  })

  it('a line made between two focused lines of different places goes after the first, in its place', () => {
    const all = pad('A\n  A1\n  A2\nB', ctx)
    const view = scopeFocus(all, [idOf(all, 'A1'), idOf(all, 'B')])
    const res = insertAfter(view.rows, ctx, idOf(all, 'A1'), 'N')
    const back = unscopeFocus(all, view, changedRows(view.rows, res.rows), res.rows)
    const next = { ...all }
    for (const r of back) next[r.id] = r
    expect(shape(next)).toBe('A\n  A1\n  N\n  A2\nB')
    expect(focusAfter(res.rows)).toEqual([idOf(all, 'A1'), res.newId, idOf(all, 'B')])
  })

  it('a move among the focused lines writes nothing', () => {
    const all = pad('A\nB\nC', ctx)
    const view = scopeFocus(all, [idOf(all, 'A'), idOf(all, 'C')])
    const next = moveSibling(view.rows, ctx, [idOf(all, 'C')], 'up')
    expect(next).not.toBe(view.rows)
    expect(unscopeFocus(all, view, changedRows(view.rows, next), next)).toEqual([])
  })

  it('every focused line is a card, with what is under it', () => {
    const drawn = [{ id: 'a', depth: 0 }, { id: 'a1', depth: 1 }, { id: 'a1a', depth: 2 }, { id: 'a2', depth: 1 }, { id: 'b', depth: 0 }, { id: 'c', depth: 0 }, { id: 'c1', depth: 1 }]
    expect([...focusCards(drawn)].map(([id, place]) => `${id}:${place}`)).toEqual(['a:first', 'a1:mid', 'a1a:mid', 'a2:last', 'b:only', 'c:first', 'c1:last'])
    expect(focusCards([]).size).toBe(0)
  })
})
