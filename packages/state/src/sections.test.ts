// The sections of Today fold away (core/schedule.ts): the store holds which, leaves their
// rows out of what the keys and the drawing go by, lets go of a line a fold hides, and
// hands a change to whoever saves it for the account (the hours side).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { idOf, remove, setSlot, slotKey } from '@hissypad/core'

import { resetStore } from './testing'
import { adoptFolded, applyAll, cmdFoldSection, closeToday, dayHeads, dayNow, lastOwn, loadPad, openPad, openToday, setArchivedShown, setFoldSaver, todayShown, unfoldFor, usePad } from './store'
import { cmdAppendAtEnd, cmdMove } from './commands'
import { cmdSetSlot } from './hours'
import { clearSelection, edit, select, stopEditing, visibleIds } from './selection'
import { cmdOpenHit } from './search'
import { undo } from './history'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)
const seen = () => visibleIds().map((i) => usePad.getState().rows[i]!.text).join(' ')
const heads = () =>
  [...(dayHeads() ?? new Map())].map(([before, list]) => `${before === null ? 'end' : all()[before]!.text}:${list.map((h: { section: string; folded: boolean }) => h.section + (h.folded ? '-' : '')).join(',')}`).join(' ')

// The Inbox: A and B given to today, C at 3pm today (with C1 under it), D tomorrow, E no day.
beforeEach(async () => {
  resetStore('A\nB\nC\n  C1\nD\nE')
  await loadPad()
  const { day } = dayNow()
  const next = new Date(`${day}T12:00:00`)
  next.setDate(next.getDate() + 1)
  const tomorrow = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
  applyAll((rows, ctx) => {
    let out = setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B')], day)
    out = setSlot(out, ctx, [idOf(out, 'C')], slotKey(day, 15))
    return setSlot(out, ctx, [idOf(out, 'D')], tomorrow)
  })
  usePad.setState({ past: [], future: [] })
  setFoldSaver(null)
})

describe('folding a section of Today', () => {
  it('leaves its rows out of the visible ones, and keeps its heading', () => {
    openToday()
    expect(seen()).toBe('A B C C1 D')
    expect(heads()).toBe('C:scheduled D:upcoming')
    cmdFoldSection('scheduled')
    expect(usePad.getState().folded).toEqual(['scheduled'])
    expect(seen()).toBe('A B D')
    // The folded one's heading waits for the next row drawn, with that row's own.
    expect(heads()).toBe('D:scheduled-,upcoming')
    cmdFoldSection('upcoming', true)
    expect(seen()).toBe('A B')
    expect(heads()).toBe('end:scheduled-,upcoming-')
    cmdFoldSection('scheduled')
    expect(seen()).toBe('A B C C1')
    // The rows are all still the view's: only what is drawn changed.
    expect(Object.keys(usePad.getState().rows)).toHaveLength(5)
  })

  it('folds nothing anywhere else: a pad shows all of its rows', () => {
    cmdFoldSection('scheduled', true)
    openPad(null)
    expect(dayHeads()).toBeNull()
    expect(seen()).toBe('E')
  })

  it('lets go of a line the fold hides, selected or being typed in', () => {
    openToday()
    select([id('A'), id('C')], id('A'), id('C'))
    cmdFoldSection('scheduled', true)
    expect(usePad.getState()).toMatchObject({ selection: [id('A')], anchorId: id('A'), focusId: null })
    cmdFoldSection('scheduled', false)
    edit(id('C1'))
    cmdFoldSection('scheduled', true)
    expect(usePad.getState().editing).toBeNull()
  })

  it('a line that an edit puts in a folded section stays under the hand, and is gone once it is let go of', () => {
    openToday()
    cmdFoldSection('scheduled', true)
    select([id('A')], id('A'))
    cmdSetSlot(slotKey(dayNow().day, 16))
    // Still drawn, with what is under it, in its new place; the section's other lines are not.
    expect(seen()).toBe('B A D')
    expect(usePad.getState().selection).toEqual([id('A')])
    expect(heads()).toBe('A:scheduled- D:upcoming')
    clearSelection()
    expect(seen()).toBe('B D')
    // The same for a line being typed in: an hour typed at its front does not take it away mid-word.
    edit(id('B'))
    cmdSetSlot(slotKey(dayNow().day, 17), [id('B')])
    expect(seen()).toBe('B D')
    expect(usePad.getState().editing?.id).toBe(id('B'))
    stopEditing()
    expect(seen()).toBe('D')
    undo()
    undo()
    expect(seen()).toBe('A B D')
  })

  it('a line added at the end of Today goes above every section, Stale too', () => {
    const { day } = dayNow()
    const before = new Date(`${day}T12:00:00`)
    before.setDate(before.getDate() - 1)
    const yesterday = `${before.getFullYear()}-${String(before.getMonth() + 1).padStart(2, '0')}-${String(before.getDate()).padStart(2, '0')}`
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'E')], yesterday))
    openToday()
    expect(seen()).toBe('A B E C C1 D')
    cmdFoldSection('stale', true)
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    expect(all()[made]).toMatchObject({ slot: day, parentId: null })
    expect(visibleIds().indexOf(made)).toBe(2)
    expect(lastOwn(usePad.getState().rows)?.id).toBe(made)
  })

  it('the first line added to a Today that has only late and hourly lines is given to the day, with no hour', () => {
    const { day } = dayNow()
    const before = new Date(`${day}T12:00:00`)
    before.setDate(before.getDate() - 1)
    const yesterday = `${before.getFullYear()}-${String(before.getMonth() + 1).padStart(2, '0')}-${String(before.getDate()).padStart(2, '0')}`
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'A')], `${yesterday}T09`))
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'B')], yesterday))
    openToday()
    expect(seen()).toBe('A B C C1 D')
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    expect(all()[made]).toMatchObject({ slot: day, parentId: null })
    expect(visibleIds().indexOf(made)).toBe(0)
  })

  it('a line added over an hourly line is the day\'s, though archived lines with an hour are hidden above it', () => {
    const { day } = dayNow()
    // A, B and E had 9am and are archived; C at 3pm is the first line on screen.
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B'), idOf(rows, 'E')], slotKey(day, 9)))
    applyAll((rows, ctx) => remove(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B'), idOf(rows, 'E')]))
    setArchivedShown(false, 'day')
    openToday()
    expect(seen()).toBe('C C1 D')
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    expect(all()[made]).toMatchObject({ slot: day, parentId: null, deletedAt: null })
    expect(visibleIds().indexOf(made)).toBe(0)
    setArchivedShown(true, 'day')
  })

  it('the arrows that move a selection skip a folded section', () => {
    openToday()
    cmdFoldSection('scheduled', true)
    select([id('B')], id('B'))
    cmdMove('down')
    // B is still the last of the day's own lines: there is no line under it to pass.
    expect(seen()).toBe('A B D')
  })

  it('a change made here is handed to the saver; one adopted from the account is not', () => {
    const saved = vi.fn()
    setFoldSaver(saved)
    cmdFoldSection('stale', true)
    expect(saved).toHaveBeenLastCalledWith(['stale'])
    cmdFoldSection('stale', true)
    expect(saved).toHaveBeenCalledTimes(1)
    adoptFolded(['recurring', 'upcoming'])
    expect(usePad.getState().folded).toEqual(['recurring', 'upcoming'])
    expect(saved).toHaveBeenCalledTimes(1)
    openToday()
    expect(seen()).toBe('A B C C1')
  })

  it('a jump to a line in a folded section opens it', () => {
    openToday()
    cmdFoldSection('scheduled', true)
    closeToday()
    expect(todayShown()).toBe(false)
    // C has an hour, so the Inbox leaves it out: the jump lands in Today, on the line.
    expect(cmdOpenHit(id('C1'))).toBe(true)
    expect(todayShown()).toBe(true)
    expect(usePad.getState().folded).toEqual([])
    expect(usePad.getState().selection).toEqual([id('C1')])
    // And unfoldFor by itself: the section of the line's top-level ancestor.
    cmdFoldSection('upcoming', true)
    unfoldFor(id('D'))
    expect(usePad.getState().folded).toEqual([])
  })
})
