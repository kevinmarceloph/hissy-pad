// The sections of Today fold away (core/schedule.ts): the store holds which, leaves their
// rows out of what the keys and the drawing go by, lets go of a line a fold hides, and
// hands a change to whoever saves it for the account (the hours side).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { boomerang, idOf, nightKey, remove, setSlot, setText, slotKey } from '@hissypad/core'

import { resetStore } from './testing'
import { adoptFolded, apply, applyAll, cmdFoldSection, cmdFoldLater, closeLater, closeToday, laterShown, openLater, todayScreenShown, dayHeads, dayNow, lastOwn, loadPad, openPad, openToday, setArchivedShown, setFoldSaver, todayShown, unfoldFor, usePad } from './store'
import { cmdAppendAtEnd, cmdMove } from './commands'
import { cmdSetSlot } from './hours'
import { clearSelection, cursorFold, cursorHead, cursorSide, cursorStops, cursorTo, cursorToEdge, edit, moveCursor, select, setCursorMode, stopEditing, targets, toggleCursor, visibleIds } from './selection'
import { cmdOpenHit } from './search'
import { undo } from './history'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)
const seen = () => visibleIds().map((i) => usePad.getState().rows[i]!.text).join(' ')
const heads = () =>
  [...(dayHeads() ?? new Map())].map(([before, list]) => `${before === null ? 'end' : all()[before]!.text}:${list.map((h: { section: string; folded: boolean }) => h.section + (h.folded ? '-' : '')).join(',')}`).join(' ')

// The Inbox: A and B given to today, C tonight (with C1 under it), D tomorrow, E no day.
beforeEach(async () => {
  resetStore('A\nB\nC\n  C1\nD\nE')
  await loadPad()
  const { day } = dayNow()
  const next = new Date(`${day}T12:00:00`)
  next.setDate(next.getDate() + 1)
  const tomorrow = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
  applyAll((rows, ctx) => {
    let out = setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B')], day)
    out = setSlot(out, ctx, [idOf(out, 'C')], nightKey(day))
    return setSlot(out, ctx, [idOf(out, 'D')], tomorrow)
  })
  usePad.setState({ past: [], future: [] })
  setFoldSaver(null)
})

describe('folding a section of Today', () => {
  it('leaves its rows out of the visible ones, and keeps its heading', () => {
    openToday()
    // (D, for tomorrow, is not the day's: it is in Later, the screen's other tab.)
    expect(seen()).toBe('A B C C1')
    expect(heads()).toBe('C:tonight')
    cmdFoldSection('tonight')
    expect(usePad.getState().folded).toEqual(['tonight'])
    expect(seen()).toBe('A B')
    // The folded one's heading waits for the next row drawn, or the end.
    expect(heads()).toBe('end:tonight-')
    cmdFoldSection('tonight')
    expect(seen()).toBe('A B C C1')
    // The rows are all still the view's: only what is drawn changed.
    cmdFoldSection('tonight', true)
    expect(Object.keys(usePad.getState().rows)).toHaveLength(4)
  })

  it('Future lists the later days, with no heading; Remind has its own groups, each folded with its count until it is opened', () => {
    applyAll((rows, ctx) => boomerang(rows, ctx, [idOf(rows, 'E')], '2099-01-01', dayNow().day))
    openLater('future')
    expect(laterShown()).toBe(true)
    expect(todayScreenShown()).toBe(true)
    // D, given to tomorrow, is Future's; E, with a reminder, is not there.
    expect(seen()).toBe('D')
    expect(Object.keys(usePad.getState().rows)).toEqual([id('D')])
    // An edit to a line given to a later day leaves it where it is in its pad.
    const was = all()[id('D')]!
    apply((rows, ctx) => setText(rows, ctx, was.id, 'D2'))
    expect(all()[was.id]).toMatchObject({ text: 'D2', parentId: was.parentId, rank: was.rank, slot: was.slot })
    // Remind: E's day is folded away under its heading, and D is not there.
    openLater()
    expect(usePad.getState().laterPart).toBe('remind')
    expect(seen()).toBe('')
    expect(Object.keys(usePad.getState().rows)).toEqual([id('E')])
    const head = () => [...dayHeads()!].map(([at, hs]) => hs.map((h) => `${at === null ? 'end' : usePad.getState().rows[at]!.text}:${h.group ?? h.section}${h.folded ? '-' : ''}:${h.count}`).join(',')).join(' ')
    expect(head()).toBe('end:2099-01-01-:1')
    cmdFoldLater('2099-01-01')
    expect(seen()).toBe('E')
    expect(head()).toBe('E:2099-01-01:1')
    cmdFoldLater('2099-01-01')
    expect(seen()).toBe('')
    // A jump to a line a folded group holds opens it.
    unfoldFor(id('E'))
    expect(seen()).toBe('E')
    // Now is open until it is folded.
    applyAll((rows, ctx) => boomerang(rows, ctx, [idOf(rows, 'E')], dayNow().day, dayNow().day))
    expect(head()).toBe('E:now:1')
    cmdFoldLater('now')
    expect(head()).toBe('end:now-:1')
    expect(seen()).toBe('')
    closeLater()
    expect(laterShown()).toBe(false)
    expect(usePad.getState().laterTurned).toEqual(['2099-01-01', 'now'])
    // (E's day has come: it is no line of the Inbox's bottom sections any more.)
    expect(seen()).toBe('E A B C C1 D2')
  })

  it('folds nothing of the day anywhere else; the Inbox has one section of its own, the lines with a time, at its bottom', () => {
    cmdFoldSection('tonight', true)
    openPad(null)
    expect(seen()).toBe('E A B C C1 D')
    expect(heads()).toBe('A:timed')
    expect(dayHeads()!.get(id('A'))![0]).toMatchObject({ section: 'timed', count: 4, folded: false })
    cmdFoldSection('timed', true)
    expect(seen()).toBe('E')
    expect(heads()).toBe('end:timed-')
    // A line that gets a time while it is selected stays in place until it is let go of.
    cmdFoldSection('timed', false)
    select([id('E')], id('E'))
    cmdSetSlot(dayNow().day)
    expect(seen()).toBe('E A B C C1 D')
    expect(dayHeads()!.get(id('A'))![0]!.count).toBe(4)
    clearSelection()
    expect(dayHeads()!.get(id('A'))![0]!.count).toBe(5)
    // One picked up down there stays down there, and a move leaves its place in the Inbox alone.
    const was = all()[id('A')]!.rank
    select([id('B')], id('B'))
    expect(seen()).toBe('A B C C1 D E')
    select([id('A')], id('A'))
    cmdMove('down')
    expect(all()[id('A')]!.rank).toBe(was)
    // Without its time it is back among the others, where it always was.
    cmdSetSlot(null)
    clearSelection()
    expect(seen()).toBe('A B C C1 D E')
    expect(heads()).toBe('B:timed')
  })

  it('lets go of a line the fold hides, selected or being typed in', () => {
    openToday()
    select([id('A'), id('C')], id('A'), id('C'))
    cmdFoldSection('tonight', true)
    expect(usePad.getState()).toMatchObject({ selection: [id('A')], anchorId: id('A'), focusId: null })
    cmdFoldSection('tonight', false)
    edit(id('C1'))
    cmdFoldSection('tonight', true)
    expect(usePad.getState().editing).toBeNull()
  })

  it('a line that an edit puts in a folded section stays under the hand, and is gone once it is let go of', () => {
    openToday()
    cmdFoldSection('tonight', true)
    select([id('A')], id('A'))
    cmdSetSlot(nightKey(dayNow().day))
    // Still drawn, with what is under it, in its new place; the section's other lines are not.
    expect(seen()).toBe('B A')
    expect(usePad.getState().selection).toEqual([id('A')])
    expect(heads()).toBe('A:tonight-')
    clearSelection()
    expect(seen()).toBe('B')
    // The same for a line being typed in: a night given to it does not take it away mid-word.
    edit(id('B'))
    cmdSetSlot(nightKey(dayNow().day), [id('B')])
    expect(seen()).toBe('B')
    expect(usePad.getState().editing?.id).toBe(id('B'))
    stopEditing()
    expect(seen()).toBe('')
    undo()
    undo()
    expect(seen()).toBe('A B')
  })

  it('a line added at the end of Today goes above every section, Leftovers too', () => {
    const { day } = dayNow()
    const before = new Date(`${day}T12:00:00`)
    before.setDate(before.getDate() - 1)
    const yesterday = `${before.getFullYear()}-${String(before.getMonth() + 1).padStart(2, '0')}-${String(before.getDate()).padStart(2, '0')}`
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'E')], yesterday))
    openToday()
    expect(seen()).toBe('A B C C1 E')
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
    expect(seen()).toBe('C C1 A B')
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
    expect(seen()).toBe('C C1')
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    expect(all()[made]).toMatchObject({ slot: day, parentId: null, deletedAt: null })
    expect(visibleIds().indexOf(made)).toBe(0)
    setArchivedShown(true, 'day')
  })

  it('the arrows that move a selection skip a folded section', () => {
    openToday()
    cmdFoldSection('tonight', true)
    select([id('B')], id('B'))
    cmdMove('down')
    // B is still the last of the day's own lines: there is no line under it to pass.
    expect(seen()).toBe('A B')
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
    cmdFoldSection('tonight', true)
    closeToday()
    expect(todayShown()).toBe(false)
    // C has a night and is the Inbox's: the jump lands in the Inbox, and opens its bottom section.
    cmdFoldSection('timed', true)
    expect(cmdOpenHit(id('C1'))).toBe(true)
    expect(todayShown()).toBe(false)
    expect(usePad.getState().folded).toEqual(['tonight'])
    expect(usePad.getState().selection).toEqual([id('C1')])
    // And unfoldFor by itself, in Today: the section of the line's top-level ancestor.
    openToday()
    unfoldFor(id('C1'))
    expect(usePad.getState().folded).toEqual([])
  })
})

// The keyboard's cursor stops on a heading too (the keyboard plan, phase 5).
it('the cursor stops on a heading: Left folds its section, Right opens it, and nothing is selected there', () => {
  setCursorMode(true)
  try {
    openPad(null)
    const stop = () => { const c = usePad.getState().cursorId; return c === null ? null : c.startsWith('head:') ? c : usePad.getState().rows[c]!.text }
    expect(cursorStops().map((c) => (c.startsWith('head:') ? c : usePad.getState().rows[c]!.text)).join(' ')).toBe('E head:timed A B C C1 D')
    cursorTo(id('E'))
    moveCursor(1)
    expect(stop()).toBe('head:timed')
    expect(cursorHead()).toMatchObject({ section: 'timed', folded: false })
    // Nothing to act on or select on a heading.
    expect(targets()).toEqual([])
    toggleCursor()
    expect(usePad.getState().selection).toEqual([])
    cursorSide(-1)
    expect(usePad.getState().folded).toContain('timed')
    expect(stop()).toBe('head:timed')
    expect(seen()).toBe('E')
    // Folded, the heading is the last stop; End reaches it.
    cursorTo(id('E'))
    cursorToEdge(1)
    expect(stop()).toBe('head:timed')
    cursorSide(1)
    expect(usePad.getState().folded).not.toContain('timed')
    // Right on an open heading goes on to its first line.
    cursorSide(1)
    expect(stop()).toBe('A')
    // With Shift the heading is passed over: only lines are selected.
    cursorTo(id('E'))
    moveCursor(1, true)
    expect(usePad.getState().selection.map((i) => usePad.getState().rows[i]!.text)).toEqual(['E', 'A'])
    clearSelection()
    // A section folded with the cursor on one of its lines leaves the cursor on screen.
    cursorTo(id('B'))
    cmdFoldSection('timed', true)
    expect(cursorStops()).toContain(usePad.getState().cursorId)
    cursorTo('head:timed')
    cursorFold()
    expect(usePad.getState().folded).not.toContain('timed')
  } finally {
    setCursorMode(false)
  }
})

