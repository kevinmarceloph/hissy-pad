import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { idOf, NOW, shape } from '@hissypad/core'
import {
  boomerangChoices, boomerangList, cmdApplyBoomerang, cmdBoomerang, cmdClearFresh, cmdClearLater, cmdPickBoomerang, cmdRemindNow, deliverBoomerangs,
  setBoomerangPickerOpener, stopBoomerangTimer, targetDue, targetsOut,
} from './boomerang'
import { cmdEnter, cmdMoveToBottom, cmdMoveToTop, cmdSetText, cmdToggleDone } from './commands'
import { undo } from './history'
import { resetHours } from './hours'
import { edit, select, clearSelection } from './selection'
import { dayNow, inboxShelf, laterOnScreen, laterShown, loadPad, openLater, openPad, usePad } from './store'
import { cmdMoveTo, cmdNewPad, isPadItemOpen, moveList, padKey, placeList, tabList } from './pads'
import { resetStore, tableShape } from './testing'
import { LINE_ACTIONS } from './actions'

const id = (text: string) => idOf(usePad.getState().all, text)
const view = () => shape(usePad.getState().rows)
// Days well ahead of whenever this runs, and the day it runs on.
const D1 = '2099-12-01'
const D2 = '2099-12-05'
const today = () => dayNow().day

beforeEach(async () => {
  resetHours()
  resetStore('A\n  a1\nB\nC')
  await loadPad()
})
afterEach(() => {
  stopBoomerangTimer()
  setBoomerangPickerOpener(null)
})

describe('reminder commands', () => {
  it('gives the selection a day and lets go of it; it goes to the bottom section of the Inbox, and undo brings it back', () => {
    select([id('A')], id('A'))
    expect(cmdBoomerang(D1)).toBe(1)
    expect(tableShape()).toBe(`B\nC\n>${D1} A`)
    expect(usePad.getState().all[id('A')]!.parentId).toBeNull()
    expect(usePad.getState().selection).toEqual([])
    expect(view()).toBe(`B\nC\n>${D1} A\n  a1`)
    expect([...inboxShelf()!.keys()]).toEqual([id('A')])
    undo()
    expect(view()).toBe('A\n  a1\nB\nC')
  })

  it('ends the edit of a line that was given a day', () => {
    edit(id('B'))
    cmdBoomerang(D1)
    expect(usePad.getState().editing).toBeNull()
  })

  it('in a pad of its own the line stays on screen, with its day', () => {
    select([id('B')], id('B'))
    const work = cmdNewPad('Work')!
    openPad(null)
    select([id('B')], id('B'))
    cmdMoveTo({ padId: work, subId: null })
    openPad(work)
    cmdBoomerang(D1, [id('B')])
    expect(view()).toContain(`>${D1} B`)
    expect(usePad.getState().all[id('B')]!.parentId).toBe(work)
  })

  it('is a floating action that opens the picker with the lines, and the answer says what it did', () => {
    const action = LINE_ACTIONS.find((a) => a.id === 'boomerang')!
    expect(action.floats && action.icon).toBe('boomerang')
    let asked: readonly string[] = []
    setBoomerangPickerOpener((ids) => { asked = ids })
    select([id('B'), id('C')], id('B'))
    cmdPickBoomerang()
    expect(asked).toEqual([id('B'), id('C')])
    expect(cmdApplyBoomerang('2099-11-26', '2099-11-25')).toBe('2 lines are in Later until tomorrow.')
    expect(boomerangList().map((g) => g.lines.map((r) => r.text))).toEqual([['B', 'C']])
    expect(targetDue([id('B'), id('C')])).toBe('2099-11-26')
  })

  it('the picker\'s Now puts the lines in Later\'s Now, where they are; No reminder takes it off', () => {
    setBoomerangPickerOpener(() => {})
    cmdBoomerang(D1, [id('C')])
    cmdPickBoomerang([id('C')])
    expect(cmdApplyBoomerang(NOW, today())).toBe('1 line is in Later, under Now.')
    expect(usePad.getState().all[id('C')]!.due).toBe(today())
    // Back: a line of the Inbox again, where it was.
    expect(view()).toBe(`A\n  a1\nB\n>${today()} C`)
    cmdPickBoomerang([id('C')])
    expect(cmdApplyBoomerang(null, today())).toBe('No reminder.')
    expect(boomerangList()).toEqual([])
    expect(view()).toBe('A\n  a1\nB\nC')
  })

  it('says whether any of the lines has a reminder, and the day they share', () => {
    cmdBoomerang(D1, [id('B')])
    cmdBoomerang(D2, [id('C')])
    expect(targetDue([id('B'), id('C')])).toBeNull()
    expect(targetsOut([id('B'), id('C')])).toBe(true)
    expect(targetsOut([id('A'), id('C')])).toBe(true)
    expect(targetsOut([id('A')])).toBe(false)
    expect(cmdClearLater([id('A'), id('B'), id('C')])).toBe(2)
    expect(boomerangList()).toEqual([])
  })

  it('Now by hand', () => {
    expect(cmdRemindNow([id('C')])).toBe(1)
    expect(tableShape()).toBe(`A\n  a1\nB\n>${today()} C`)
    expect(usePad.getState().all[id('C')]!.due).toBe(today())
  })

  it('offers the days lines wait for, each with how many, leaving out days not ahead', () => {
    expect(boomerangChoices('2099-11-25')).toEqual([])
    cmdBoomerang(D1, [id('A'), id('C')])
    cmdBoomerang('2099-11-26', [id('B')])
    expect(boomerangChoices('2099-11-25')).toEqual([{ due: '2099-11-26', count: 1 }, { due: D1, count: 2 }])
    expect(boomerangChoices('2099-11-26')).toEqual([{ due: D1, count: 2 }])
  })
})

describe('when the day comes', () => {
  it('nothing is written: the line is back in the Inbox and in Later\'s Now by the day alone', async () => {
    cmdBoomerang(D1, [id('B')])
    clearSelection()
    const undoDepth = usePad.getState().past.length
    const before = usePad.getState().all
    expect(await deliverBoomerangs()).toBe(0)
    expect(usePad.getState().all).toBe(before)
    expect(usePad.getState().past.length).toBe(undoDepth)
  })

  it('the dot on a line that just arrived goes when it is touched, or pressed', () => {
    const fresh = (t: string) => usePad.setState((s) => ({ all: { ...s.all, [id(t)]: { ...s.all[id(t)]!, fresh: true } } }))
    fresh('B')
    fresh('C')
    edit(id('B'))
    cmdSetText(id('B'), 'B!')
    cmdClearFresh(id('C'))
    select([id('A')], id('A'))
    cmdToggleDone()
    expect([usePad.getState().all[id('B!')]!.fresh, usePad.getState().all[id('C')]!.fresh]).toEqual([false, false])
  })
})

// Later lists the lines with a reminder, from every pad: the pad's commands work on them,
// and a line stays in its pad and in its day's group.
describe('Later\'s view', () => {
  beforeEach(() => {
    cmdBoomerang(D2, [id('C')])
    cmdBoomerang(D1, [id('A')])
    cmdBoomerang(D1, [id('B')])
    openLater()
  })

  it('is a fixed tab after the Inbox, no place to move a line to, and holds the lines by day', async () => {
    expect(tabList(usePad.getState().all).map((p) => padKey(p))).toEqual(['main', 'later'])
    const tab = tabList(usePad.getState().all)[1]!
    expect([isPadItemOpen(tab), laterShown()]).toEqual([true, true])
    expect(placeList(usePad.getState().all).map((p) => p.label)).toEqual(['Inbox'])
    // Lines from any pad: the Inbox is a place to move one to.
    expect(moveList().map((p) => p.label)).toEqual(['Today', 'Inbox'])
    expect(view()).toBe(`>${D1} A\n  a1\n>${D1} B\n>${D2} C`)
    expect([...laterOnScreen()!.heads.values()]).toEqual([D1, D2])
    const { sortRows } = await import('./sort')
    expect(shape(sortRows())).toBe('')
    openPad(null)
    // The Inbox has them too, all in its bottom section.
    expect([laterShown(), view()]).toEqual([false, `>${D1} A\n  a1\n>${D1} B\n>${D2} C`])
    expect(inboxShelf()!.size).toBe(3)
  })

  it('Top and Bottom stop at the edges of the day, and one undo takes a move back', () => {
    select([id('A')], id('A'))
    cmdMoveToBottom()
    expect(view()).toBe(`>${D1} B\n>${D1} A\n  a1\n>${D2} C`)
    select([id('C')], id('C'))
    cmdMoveToTop()
    expect(view()).toBe(`>${D1} B\n>${D1} A\n  a1\n>${D2} C`)
    select([id('A')], id('A'))
    cmdMoveToTop()
    expect(view()).toBe(`>${D1} A\n  a1\n>${D1} B\n>${D2} C`)
    undo()
    expect(view()).toBe(`>${D1} B\n>${D1} A\n  a1\n>${D2} C`)
    // Nothing moved in the Inbox.
    expect(usePad.getState().all[id('A')]!.rank < usePad.getState().all[id('B')]!.rank).toBe(true)
  })

  it('Enter makes a line of that day, in the pad of the line above', () => {
    cmdEnter(id('B'), 1)
    cmdSetText(usePad.getState().editing!.id, 'new')
    expect(view()).toBe(`>${D1} A\n  a1\n>${D1} B\n>${D1} new\n>${D2} C`)
    expect(usePad.getState().all[id('new')]!.parentId).toBeNull()
  })

  it('a line whose day has come is under Now, first', () => {
    cmdRemindNow([id('C')])
    expect(view()).toBe(`>${today()} C\n>${D1} A\n  a1\n>${D1} B`)
    expect([...laterOnScreen()!.heads.values()]).toEqual([NOW, D1])
    expect(tabList(usePad.getState().all)[1]!.count).toBe(1)
  })
})

describe('Also remind me', () => {
  it('a move with it puts the lines in the pad and in Later\'s Now', () => {
    select([id('B')], id('B'))
    const work = cmdNewPad('Work')!
    openPad(null)
    select([id('C')], id('C'))
    expect(cmdMoveTo({ padId: work, subId: null }, true)).toBe(1)
    const c = usePad.getState().all[id('C')]!
    expect([c.parentId, c.due]).toEqual([work, today()])
    openLater()
    expect(view()).toBe(`>${today()} C`)
  })
})
