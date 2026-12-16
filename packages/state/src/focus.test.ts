import { resetStore, tableShape } from './testing'
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, shape } from '@hissypad/core'
import { closeFocus, focusShown, loadPad, openArchive, openToday, todayShown, usePad } from './store'
import { undo } from './history'
import { cmdDedent, cmdDeleteSelection, cmdEnter, cmdIndent, cmdMove, cmdSetText, cmdToggleDone } from './commands'
import { edit, select } from './selection'
import { cmdNewPad, cmdMoveToPad } from './pads'
import { cmdFocus, cmdToggleFocus, focusCrumbs } from './focus'
import { lineAbilities, lineActions, actionFace, LINE_ACTIONS } from './actions'
import { cmdSetSlot } from './hours/slots'
import { dayNow } from './store'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)

describe('focus', () => {
  beforeEach(async () => {
    resetStore('A\n  A1\n    A1a\n  A2\nB\n  B1\nC')
    await loadPad()
  })

  it('shows one line with what is under it, and leaves back to the pad', () => {
    select([id('A')], id('A'))
    expect(cmdFocus()).toBeUndefined()
    expect(focusShown()).toBe(true)
    expect(shape(st().rows)).toBe('A\n  A1\n    A1a\n  A2')
    expect(st().selection).toEqual([])
    closeFocus()
    expect(focusShown()).toBe(false)
    expect(st().zoomId).toBeNull()
    expect(shape(st().rows)).toBe('A\n  A1\n    A1a\n  A2\nB\n  B1\nC')
  })

  it('shows several lines, a line under another of them coming along with it', () => {
    cmdFocus([id('B'), id('A1'), id('A1a')])
    expect(shape(st().rows)).toBe('A1\n  A1a\nB\n  B1')
    expect(st().focused).toEqual([id('A1'), id('B')])
  })

  it('says what is over a sub item, and a crumb widens the focus', () => {
    cmdFocus([id('A1a')])
    expect(shape(st().rows)).toBe('A1a')
    const crumbs = focusCrumbs(st().all, st().focused!)
    expect(crumbs.map((c) => c.label)).toEqual(['Inbox', 'A', 'A1'])
    expect(crumbs[0]!.id).toBeNull()
    cmdFocus([crumbs[2]!.id!])
    expect(shape(st().rows)).toBe('A1\n  A1a')
  })

  it('names the pad the lines are in', () => {
    const work = cmdNewPad('Work')
    cmdSetText(Object.keys(st().rows)[0]!, 'W1')
    cmdFocus([id('W1')])
    expect(focusCrumbs(st().all, st().focused!)).toEqual([{ key: work, label: 'Work', id: null }])
  })

  it('edits are written where the lines live', () => {
    cmdFocus([id('A1')])
    cmdSetText(id('A1'), 'A1!')
    edit(id('A1a'))
    cmdToggleDone()
    expect(tableShape()).toBe('A\n  A1!\n    ~A1a\n  A2\nB\n  B1\nC')
    expect(shape(st().rows)).toBe('A1!\n  ~A1a')
  })

  it('a line made beside a focused one goes right after it in its pad, and is focused too', () => {
    cmdFocus([id('A2')])
    cmdEnter(id('A2'), 2)
    const made = st().editing!.id
    cmdSetText(made, 'A3')
    expect(tableShape()).toBe('A\n  A1\n    A1a\n  A2\n  A3\nB\n  B1\nC')
    expect(shape(st().rows)).toBe('A2\nA3')
    expect(st().focused).toEqual([id('A2'), id('A3')])
    // Under the focused line with a Tab.
    cmdIndent()
    expect(tableShape()).toBe('A\n  A1\n    A1a\n  A2\n    A3\nB\n  B1\nC')
    expect(st().focused).toEqual([id('A2')])
    // And an undo takes each step back.
    undo()
    expect(tableShape()).toBe('A\n  A1\n    A1a\n  A2\n  A3\nB\n  B1\nC')
    expect(shape(st().rows)).toBe('A2\nA3')
  })

  it('a line made after a focused one lands before the line that follows it in the pad', () => {
    cmdFocus([id('B'), id('C')])
    edit(id('C'))
    cmdEnter(id('C'), 1)
    cmdSetText(st().editing!.id, 'D')
    cmdFocus([id('A')])
    edit(id('A2'))
    cmdDedent()
    expect(tableShape()).toBe('A\n  A1\n    A1a\nA2\nB\n  B1\nC\nD')
    expect(shape(st().rows)).toBe('A\n  A1\n    A1a\nA2')
  })

  it('a move among the focused lines leaves them where they are in their pads', () => {
    cmdFocus([id('A1'), id('B')])
    select([id('B')], id('B'))
    const depth = st().past.length
    cmdMove('up')
    expect(tableShape()).toBe('A\n  A1\n    A1a\n  A2\nB\n  B1\nC')
    expect(st().past.length).toBe(depth)
  })

  it('ends when its last line is archived, and an undo does not bring it back', () => {
    cmdFocus([id('C')])
    select([id('C')], id('C'))
    cmdDeleteSelection()
    expect(focusShown()).toBe(false)
    expect(shape(st().rows)).toBe('A\n  A1\n    A1a\n  A2\nB\n  B1')
    undo()
    expect(focusShown()).toBe(false)
    expect(shape(st().rows)).toBe('A\n  A1\n    A1a\n  A2\nB\n  B1\nC')
  })

  it('keeps the other lines when one of them is archived', () => {
    cmdFocus([id('A'), id('C')])
    select([id('A')], id('A'))
    cmdDeleteSelection()
    expect(focusShown()).toBe(true)
    expect(shape(st().rows)).toBe('C')
    expect(st().zoomId).toBe(id('C'))
  })

  it('a line moved to another pad stays focused', () => {
    const work = cmdNewPad('Work')
    cmdFocus([id('C')])
    select([id('C')], id('C'))
    cmdMoveToPad(work)
    expect(st().all[id('C')]!.parentId).toBe(work)
    expect(focusShown()).toBe(true)
    expect(shape(st().rows)).toBe('C')
  })

  it('stands over Today and gives the day back', () => {
    cmdSetSlot(dayNow().day, [id('B')])
    openToday()
    expect(todayShown()).toBe(true)
    cmdFocus([id('B')])
    expect(todayShown()).toBe(false)
    expect(shape(st().rows)).toBe('B\n  B1')
    closeFocus()
    expect(todayShown()).toBe(true)
    expect(shape(st().rows)).toBe('B\n  B1')
  })

  it('keeps the caret in the line being typed in', () => {
    edit(id('B1'), 1)
    cmdFocus()
    expect(st().editing?.id).toBe(id('B1'))
    expect(shape(st().rows)).toBe('B1')
  })

  it('is one button of the toolbar that leaves while it is on, and is not offered in the Archive', () => {
    const focus = LINE_ACTIONS.find((a) => a.id === 'focus')!
    select([id('A')], id('A'))
    expect(actionFace(focus, lineAbilities(st().rows, st().selection))).toMatchObject({ label: 'Focus', icon: 'focus' })
    void focus.run()
    expect(focusShown()).toBe(true)
    select([id('A1')], id('A1'))
    expect(actionFace(focus, lineAbilities(st().rows, st().selection))).toMatchObject({ label: 'Leave focus', icon: 'unfocus' })
    cmdToggleFocus()
    expect(focusShown()).toBe(false)
    select([id('C')], id('C'))
    cmdDeleteSelection()
    openArchive()
    const archived = Object.keys(st().rows)
    expect(lineActions(lineAbilities(st().rows, archived)).some((a) => a.id === 'focus')).toBe(false)
    expect(cmdFocus(archived)).toMatch(/Nothing to focus on/)
  })
})
