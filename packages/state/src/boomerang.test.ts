import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dayStartAt, idOf, shape } from '@hissypad/core'
import {
  boomerangChoices, boomerangList, cmdApplyBoomerang, cmdBoomerang, cmdClearFresh, cmdComeBack, cmdPickBoomerang, deliverBoomerangs,
  setBoomerangPickerOpener, stopBoomerangTimer, targetDue, targetsOut,
} from './boomerang'
import { cmdAppendAtEnd, cmdEnter, cmdIndent, cmdMoveToBottom, cmdMoveToTop, cmdSetText, cmdToggleDone } from './commands'
import { undo } from './history'
import { openHours, resetHours } from './hours'
import { edit, select } from './selection'
import { loadPad, openPad, usePad } from './store'
import { resetStore, tableShape } from './testing'
import { LINE_ACTIONS } from './actions'

const id = (text: string) => idOf(usePad.getState().all, text)

beforeEach(async () => {
  resetHours()
  resetStore('A\n  a1\nB\nC')
  await loadPad()
})
afterEach(() => {
  stopBoomerangTimer()
  setBoomerangPickerOpener(null)
})

describe('boomerang commands', () => {
  it('sends the selection out of the pad, and undo brings it back', () => {
    select([id('A')], id('A'))
    expect(cmdBoomerang('2026-12-01')).toBe(1)
    expect(tableShape()).toBe('B\nC\n>2026-12-01 A')
    expect(usePad.getState().selection).toEqual([])
    undo()
    expect(tableShape()).toBe('A\n  a1\nB\nC')
  })

  it('ends the edit of a line that left', () => {
    edit(id('B'))
    cmdBoomerang('2026-12-01')
    expect(usePad.getState().editing).toBeNull()
  })

  it('is a floating action that opens the picker with the lines, and the answer says what it did', () => {
    const action = LINE_ACTIONS.find((a) => a.id === 'boomerang')!
    expect(action.floats && action.icon).toBe('boomerang')
    let asked: readonly string[] = []
    setBoomerangPickerOpener((ids) => { asked = ids })
    select([id('B'), id('C')], id('B'))
    cmdPickBoomerang()
    expect(asked).toEqual([id('B'), id('C')])
    expect(cmdApplyBoomerang('2026-11-26', '2026-11-25')).toBe('2 lines are out until tomorrow.')
    expect(boomerangList().map((g) => g.lines.map((r) => r.text))).toEqual([['B', 'C']])
    expect(targetDue([id('B'), id('C')])).toBe('2026-11-26')
  })

  it('the picker\'s Back now brings the lines it was opened for back', () => {
    setBoomerangPickerOpener(() => {})
    cmdBoomerang('2026-12-01', [id('C')])
    cmdPickBoomerang([id('C')])
    expect(cmdApplyBoomerang(null, '2026-11-25')).toBe('Back in the Inbox.')
    expect(tableShape()).toBe('C\nA\n  a1\nB')
  })

  it('offers Back now for lines out until different days, and with a line that is not out', () => {
    setBoomerangPickerOpener(() => {})
    cmdBoomerang('2026-12-01', [id('B')])
    cmdBoomerang('2026-12-05', [id('C')])
    expect(targetDue([id('B'), id('C')])).toBeNull()
    expect(targetsOut([id('B'), id('C')])).toBe(true)
    expect(targetsOut([id('A'), id('C')])).toBe(true)
    expect(targetsOut([id('A')])).toBe(false)
    cmdPickBoomerang([id('B'), id('C')])
    expect(cmdApplyBoomerang(null, '2026-11-25')).toBe('Back in the Inbox.')
    expect(boomerangList()).toEqual([])
  })

  it('comes back by hand', () => {
    cmdBoomerang('2026-12-01', [id('C')])
    expect(cmdComeBack([id('C')])).toBe(1)
    expect(tableShape()).toBe('C\nA\n  a1\nB')
  })

  it('offers the days lines are out until, each with how many, leaving out templates and days not ahead', () => {
    expect(boomerangChoices('2026-11-25')).toEqual([])
    cmdBoomerang('2026-12-01', [id('A'), id('C')])
    cmdBoomerang('2026-11-26', [id('B')])
    expect(boomerangChoices('2026-11-25')).toEqual([{ due: '2026-11-26', count: 1 }, { due: '2026-12-01', count: 2 }])
    // The day that has come is the delivery's, not a choice.
    expect(boomerangChoices('2026-11-26')).toEqual([{ due: '2026-12-01', count: 2 }])
  })
})

describe('delivery', () => {
  it('brings back what is due once its day has started, by the day start, with a dot and no undo step', async () => {
    const stores = await openHours()
    stores.day.getState().adoptStart(6)
    // A day that is still ahead: one that has started already comes back at once.
    cmdBoomerang('2027-03-01', [id('B')])
    const undoDepth = usePad.getState().past.length
    // 5am on the day: with a day that starts at 6 it is still the day before.
    expect(await deliverBoomerangs(new Date(2027, 2, 1, 5))).toBe(0)
    expect(await deliverBoomerangs(new Date(2027, 2, 1, 6))).toBe(1)
    expect(tableShape()).toBe('*B\nA\n  a1\nC')
    expect(usePad.getState().past.length).toBe(undoDepth)
    expect(usePad.getState().all[id('B')]!.updatedAt).toBe(dayStartAt('2027-03-01', 6).toISOString())
  })

  it('the dot goes when the line is touched, or pressed', async () => {
    cmdBoomerang('2026-12-01', [id('B'), id('C')])
    await deliverBoomerangs(new Date(2026, 11, 2, 12))
    expect(tableShape()).toBe('*B\n*C\nA\n  a1')
    edit(id('B'))
    cmdSetText(id('B'), 'B!')
    cmdClearFresh(id('C'))
    expect(tableShape()).toBe('B!\nC\nA\n  a1')
  })

  it('crossing it out counts as touching it', async () => {
    cmdBoomerang('2026-12-01', [id('B')])
    await deliverBoomerangs(new Date(2026, 11, 2, 12))
    select([id('B')], id('B'))
    cmdToggleDone()
    expect(usePad.getState().all[id('B')]!.fresh).toBe(false)
  })
})

// The Inbox shows what is out as rows under its own lines: the pad's commands work on them, and
// a line stays in its day's group.
describe('the Inbox\'s view', () => {
  const view = () => shape(usePad.getState().rows)
  beforeEach(() => {
    cmdBoomerang('2026-12-05', [id('C')])
    cmdBoomerang('2026-12-01', [id('A')])
    cmdBoomerang('2026-12-01', [id('B')])
    openPad(null)
  })

  it('holds the lines that are out, by day, and Sort\'s rows do not', async () => {
    expect(view()).toBe('>2026-12-01 A\n  a1\n>2026-12-01 B\n>2026-12-05 C')
    const { sortRows } = await import('./sort')
    expect(shape(sortRows())).toBe('')
  })

  it('Top and Bottom stop at the edges of the day, and one undo takes a move back', () => {
    select([id('A')], id('A'))
    cmdMoveToBottom()
    expect(view()).toBe('>2026-12-01 B\n>2026-12-01 A\n  a1\n>2026-12-05 C')
    select([id('C')], id('C'))
    cmdMoveToTop()
    expect(view()).toBe('>2026-12-01 B\n>2026-12-01 A\n  a1\n>2026-12-05 C')
    select([id('A')], id('A'))
    cmdMoveToTop()
    expect(view()).toBe('>2026-12-01 A\n  a1\n>2026-12-01 B\n>2026-12-05 C')
    undo()
    expect(view()).toBe('>2026-12-01 B\n>2026-12-01 A\n  a1\n>2026-12-05 C')
  })

  it('Enter in a group makes a line of that day; a line at the end is the Inbox\'s own', () => {
    cmdEnter(id('B'), 1)
    cmdSetText(usePad.getState().editing!.id, 'new')
    expect(view()).toBe('>2026-12-01 A\n  a1\n>2026-12-01 B\n>2026-12-01 new\n>2026-12-05 C')
    cmdAppendAtEnd()
    cmdSetText(usePad.getState().editing!.id, 'own')
    expect(view()).toBe('own\n>2026-12-01 A\n  a1\n>2026-12-01 B\n>2026-12-01 new\n>2026-12-05 C')
  })

  it('a line nested under another rides with it and has no day of its own', () => {
    select([id('B')], id('B'))
    cmdIndent()
    expect(view()).toBe('>2026-12-01 A\n  a1\n  B\n>2026-12-05 C')
  })
})
