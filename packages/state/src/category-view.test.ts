import { beforeEach, describe, expect, it } from 'vitest'
import { buildIndex, categoryCounts, categoryTails, flatten, NO_CATEGORY, createPad, dedent, idOf, insertAfter, insertAt, insertAtTop, insertOutline, moveNodes, parseOutline, remove, scopeCategory, setCategory, setText, shape } from '@hissypad/core'

import { resetStore, tableShape } from './testing'
import { apply, applyAll, categoryShown, closeCategory, lastCategory, loadPad, openCategory, openPad, todayShown, usePad, zoomTo } from './store'
import { adoptLineCategories, cmdOpenCategories } from './hours/line-categories'
import { undo } from './history'

const W = 'cat-work'
const all = () => usePad.getState().all
const view = () => shape(usePad.getState().rows)
const id = (text: string) => idOf(all(), text)
let main = ''
const heads = () => [...scopeCategory(all(), W).heads].map(([top, pad]) => `${all()[top]!.text}:${pad === null ? 'Inbox' : all()[pad]!.text}`)

// The Inbox holds T and U. A pad "Main" holds A (A1, A2 under it), B (B1 > B11, and B2), C,
// and is the pad that is open. A pad "Work" holds W1 and W2. In the category: A1, B11, U, W2.
beforeEach(async () => {
  resetStore('T\nU')
  await loadPad()
  applyAll((rows, ctx) => {
    const m = createPad(rows, ctx, 'Main')
    main = m.padId
    // Ids m1, m2, ... in line order, as the test helper pad() makes n1, n2, ...
    let n = 0
    const named = { now: ctx.now, newId: () => `m${++n}` }
    const lines = insertOutline(m.rows, named, parseOutline('A\n  A1\n    A1x\n  A2\nB\n  B1\n    B11\n  B2\nC'), { parentId: main, afterId: null })
    const w = createPad(lines.rows, ctx, 'Work')
    const w1 = insertAt(w.rows, ctx, { parentId: w.padId, afterId: null }, 'W1')
    const w2 = insertAfter(w1.rows, ctx, w1.newId, 'W2')
    return setCategory(w2.rows, ctx, [idOf(w2.rows, 'U'), w2.newId, idOf(w2.rows, 'A1'), idOf(w2.rows, 'B11')], W)
  })
  openPad(main)
})

describe('a category as a view of the store', () => {
  it('shows its lines from every pad in pad order, with the lines over and under them', () => {
    openCategory(W)
    // The Inbox, then the pads as their tabs run. A2, B2, C, T and W1 have nothing to do with the category.
    expect(view()).toBe('U\nA\n  A1\n    A1x\nB\n  B1\n    B11\nW2')
    expect(heads()).toEqual(['U:Inbox', 'A:Main', 'W2:Work'])
    expect(categoryShown()).toBe(W)
    expect(todayShown()).toBe(false)
    expect(categoryCounts(all()).get(W)).toBe(4)
    // A pinned line is not counted.
    const u = idOf(all(), 'U')
    expect(categoryCounts({ ...all(), [u]: { ...all()[u]!, pinned: true } }).get(W)).toBe(3)
  })

  it('ends when a pad is opened or it is closed, and stands behind a zoom', () => {
    openCategory(W)
    zoomTo(id('A'))
    expect(view()).toBe('A1\n  A1x\nA2')
    expect(categoryShown()).toBeNull()
    zoomTo(null)
    expect(view()).toContain('U\nA\n  A1')
    closeCategory()
    expect(usePad.getState().catId).toBeNull()
    expect(view()).toContain('A2')
    openCategory(W)
    openPad(main)
    expect(usePad.getState().catId).toBeNull()
    expect(view()).toContain('A2')
  })

  it('opens the category it had last on the way into the mode, or the first one', () => {
    const cat = (id: string, position: number) => ({ id, label: id, icon: id.slice(-1).toUpperCase(), color: 'blue' as const, position, archived: false, updatedAt: 1 })
    adoptLineCategories([cat('cat-home', 0), cat(W, 1)])
    openPad(null)
    expect(cmdOpenCategories()).toBe(lastCategory() === W ? W : 'cat-home')
    openCategory(W)
    closeCategory()
    expect(cmdOpenCategories()).toBe(W)
    expect(usePad.getState().catId).toBe(W)
    // Open already: left as it is.
    openCategory('cat-home')
    expect(cmdOpenCategories()).toBe('cat-home')
    // No category is remembered like any other.
    openCategory(NO_CATEGORY)
    closeCategory()
    expect(cmdOpenCategories()).toBe(NO_CATEGORY)
    adoptLineCategories([])
  })

  it('edits a line where it lives', () => {
    openCategory(W)
    const before = all()[id('U')]!
    apply((rows, ctx) => setText(rows, ctx, before.id, 'U!'))
    expect(all()[before.id]).toMatchObject({ text: 'U!', parentId: null, rank: before.rank })
    const a = all()[id('A')]!
    apply((rows, ctx) => setText(rows, ctx, a.id, 'A!'))
    expect(all()[a.id]).toMatchObject({ text: 'A!', parentId: main, rank: a.rank })
  })

  it('gives a new line the category unless it is under one of its lines', () => {
    openCategory(W)
    // After A, at the top level: in Main, right after A, in the category.
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: null, afterId: id('A') }, 'A and a half').rows)
    expect(all()[id('A and a half')]).toMatchObject({ parentId: main, category: W })
    expect(tableShape()).toContain('    A2\n  A and a half\n  B\n')
    // Beside B1, under B, which is only here for B11: it takes the category to stay.
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: id('B'), afterId: id('B1') }, 'B1 and a half').rows)
    expect(all()[id('B1 and a half')]).toMatchObject({ parentId: id('B'), category: W })
    expect(tableShape()).toContain('      B11\n    B1 and a half\n    B2')
    // Under A1, a line of the category: nothing to add.
    apply((rows, ctx) => insertAfter(rows, ctx, id('A1x'), 'A1y').rows)
    expect(all()[id('A1y')]).toMatchObject({ parentId: id('A1'), category: null })
    expect(view()).toContain('    A1x\n    A1y')
  })

  it('puts a line added first in the view before the first line, in its pad', () => {
    openCategory(W)
    apply((rows, ctx) => insertAtTop(rows, ctx, 'first').rows)
    expect(all()[id('first')]).toMatchObject({ parentId: null, category: W })
    expect(tableShape().startsWith('T\nfirst\nU\n')).toBe(true)
    expect(view().startsWith('first\nU\n')).toBe(true)
  })

  it('puts a new line in the pad behind the view when the view is empty', () => {
    openCategory('cat-none')
    expect(view()).toBe('')
    apply((rows, ctx) => insertAtTop(rows, ctx, 'only').rows)
    expect(all()[id('only')]).toMatchObject({ parentId: main, category: 'cat-none' })
    expect(view()).toBe('only')
    expect(tableShape()).toContain('@Main\n  only\n  A\n')
  })

  it('moves a line dragged to another pad\'s group into that pad', () => {
    openCategory(W)
    // W2 dropped after U: it is a line of the Inbox now, after U.
    apply((rows, ctx) => moveNodes(rows, ctx, [id('W2')], { parentId: null, afterId: id('U') }))
    expect(all()[id('W2')]!.parentId).toBeNull()
    expect(view().startsWith('U\nW2\nA\n')).toBe(true)
    expect(tableShape().startsWith('T\nU\nW2\n@Main')).toBe(true)
    // B dropped before A stays in Main, before A (not at the end of the Inbox).
    apply((rows, ctx) => moveNodes(rows, ctx, [id('B')], { parentId: null, afterId: id('W2') }))
    expect(all()[id('B')]!.parentId).toBe(main)
    expect(tableShape()).toContain('@Main\n  B\n    B1\n      B11\n    B2\n  A\n')
  })

  it('moves a line out from under one to the top level of that pad', () => {
    openCategory(W)
    apply((rows, ctx) => dedent(rows, ctx, [id('A1')]))
    expect(all()[id('A1')]).toMatchObject({ parentId: main })
    expect(tableShape()).toContain('  A\n    A2\n  A1\n    A1x\n  B')
    expect(view()).toContain('U\nA1\n  A1x\nB')
  })

  it('gives a line moved out from under one the category when the view would lose it', () => {
    openCategory(W)
    // A1x is under A1, a line of the category, and has no category of its own. A step out
    // it is under A, which is only there for A1: it takes the category and stays.
    apply((rows, ctx) => dedent(rows, ctx, [id('A1x')]))
    expect(all()[id('A1x')]).toMatchObject({ parentId: id('A'), category: W })
    apply((rows, ctx) => dedent(rows, ctx, [id('A1x')]))
    expect(all()[id('A1x')]).toMatchObject({ parentId: main, category: W })
    expect(view()).toContain('A\n  A1\nA1x\nB')
    // B1 is over B11, a line of the category: out at the top level it is still held, and left as it is.
    apply((rows, ctx) => dedent(rows, ctx, [id('B1')]))
    expect(all()[id('B1')]).toMatchObject({ parentId: main, category: null })
  })

  it('in No category, a line of a category moved out to where it would vanish loses it', () => {
    openCategory(NO_CATEGORY)
    expect(view()).toContain('A\n  A1\n    A1x')
    // A1 is in the category, with A1x under it, which has none: A1 stays as it is.
    apply((rows, ctx) => dedent(rows, ctx, [id('A1')]))
    expect(all()[id('A1')]).toMatchObject({ parentId: main, category: W })
    // B11 has nothing under it; a step out it is under B, which has no category, so it is held as it is.
    apply((rows, ctx) => dedent(rows, ctx, [id('B11')]))
    expect(all()[id('B11')]).toMatchObject({ parentId: id('B'), category: W })
    // Out at the top level nothing holds it: it would vanish, so it has no category now.
    apply((rows, ctx) => dedent(rows, ctx, [id('B11')]))
    expect(all()[id('B11')]).toMatchObject({ parentId: main, category: null })
  })

  it('says where each pad\'s group ends, and a line added there goes to that pad, in the category', () => {
    openCategory(W)
    const tails = () => {
      const rows = usePad.getState().rows
      return [...categoryTails(flatten(buildIndex(rows), true), scopeCategory(all(), W))].map(([last, top]) => `${rows[last]!.text}>${rows[top]!.text}`)
    }
    expect(tails()).toEqual(['U>U', 'B11>B', 'W2>W2'])
    // Under Main's group: after B, its last top-level line there.
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: null, afterId: id('B') }, 'new in main').rows)
    expect(all()[id('new in main')]).toMatchObject({ parentId: main, category: W })
    expect(tableShape()).toContain('    B2\n  new in main\n  C')
    expect(tails()).toEqual(['U>U', 'new in main>new in main', 'W2>W2'])
  })

  it('archives the lines the view left out along with the line over them, in one step', () => {
    openCategory(W)
    apply((rows, ctx) => remove(rows, ctx, [id('B')]))
    for (const t of ['B', 'B1', 'B11', 'B2']) expect(Object.values(all()).find((r) => r.text === t)!.deletedAt).not.toBeNull()
    expect(view()).toBe('U\nA\n  A1\n    A1x\nW2')
    undo()
    expect(tableShape()).toContain('  B\n    B1\n      B11\n    B2\n  C')
  })

  it('shows the lines with no category, with the lines over and under them, as No category', () => {
    openCategory(NO_CATEGORY)
    // Everything but U and W2, which are in the category and have no line of the other kind beside them.
    expect(view()).toBe('T\nA\n  A1\n    A1x\n  A2\nB\n  B1\n    B11\n  B2\nC\nW1')
    expect(categoryCounts(all()).get(NO_CATEGORY)).toBe(9)
    // A new line there has no category and stays; one given a category leaves.
    apply((rows, ctx) => insertAt(rows, ctx, { parentId: null, afterId: id('C') }, 'D').rows)
    expect(all()[id('D')]).toMatchObject({ parentId: main, category: null })
    expect(view()).toContain('C\nD\nW1')
    applyAll((rows, ctx) => setCategory(rows, ctx, [id('C')], W))
    expect(view()).toContain('B2\nD\nW1')
    closeCategory()
    expect(cmdOpenCategories()).toBeNull() // no categories on this device: nothing to open
  })

  it('lets a line go once it and its lines are out of the category', () => {
    openCategory(W)
    applyAll((rows, ctx) => setCategory(rows, ctx, [id('A1')], null))
    expect(view()).toBe('U\nB\n  B1\n    B11\nW2')
  })
})
