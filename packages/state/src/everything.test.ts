// All Items (Kevin, 2026-12-24): every pad's lines on one screen, grouped by pad, and Sort over all of them.
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, padGroup, shape } from '@hissypad/core'
import { resetStore, tableShape } from './testing'
import { archiveShown, cmdFoldEverything, dayHeads, dayNow, everythingShown, loadPad, openArchive, openEverything, openPad, setSortMode, sortScope, unfoldedIds, usePad } from './store'
import { cmdDeleteSelection, cmdEnter, cmdMove, cmdSetText, cmdToggleDone, cmdTogglePin } from './commands'
import { edit, select, clearSelection, visibleIds } from './selection'
import { cmdMoveToPad, cmdNewPad, ensureLine, isPadItemOpen, moveList, padList } from './pads'
import { cmdBoomerang } from './boomerang'
import { cmdSetSlot } from './hours/slots'
import { lineAbilities } from './actions'
import { undo } from './history'
import { cmdSortBegin, cmdSortClose, setSortOpener, sortQueue, sortRows, sortScopeName, sortSessionCard, sortSessionSend, sortSessionStart, sortTarget } from './sort'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)
// The table without the blank line a new pad starts with.
const table = () => tableShape().split('\n').filter((l) => l.trim() !== '').join('\n')

describe('All Items', () => {
  let work = ''
  beforeEach(async () => {
    resetStore('A\n  A1\nB\nW1\nW2')
    await loadPad()
    setSortMode(false)
    work = cmdNewPad('Work')
    openPad(null)
    select([id('W1'), id('W2')], id('W1'))
    cmdMoveToPad(work)
    clearSelection()
    openEverything()
  })

  it('shows every pad\'s lines under a heading for each pad', () => {
    expect(everythingShown()).toBe(true)
    expect(shape(st().rows)).toBe('A\n  A1\nB\nW1\nW2')
    const heads = dayHeads()!
    expect(heads.get(id('A'))).toEqual([{ section: 'away', folded: false, count: 2, group: padGroup(null) }])
    expect(heads.get(id('W1'))).toEqual([{ section: 'away', folded: false, count: 2, group: padGroup(work) }])
    // No pad is the one on screen, and a line can be moved to any pad.
    expect(padList(st().all).some((p) => isPadItemOpen(p))).toBe(false)
    expect(moveList().map((p) => p.label)).toEqual(['No pad', 'Inbox', 'Work'])
  })

  it('a pad opened, or the Archive, ends it', () => {
    openPad(work)
    expect(everythingShown()).toBe(false)
    // (The pad itself has the blank line it started with; All Items leaves it out.)
    expect(shape(st().rows)).toBe('W1\nW2\n')
    openEverything()
    openArchive()
    expect(everythingShown()).toBe(false)
    expect(archiveShown()).toBe(true)
    openEverything()
    expect(archiveShown()).toBe(false)
    expect(shape(st().rows)).toBe('A\n  A1\nB\nW1\nW2')
  })

  it('folds a pad\'s lines away', () => {
    cmdFoldEverything(padGroup(null))
    expect(unfoldedIds()).toEqual([id('W1'), id('W2')])
    expect(visibleIds()).toEqual([id('W1'), id('W2')])
    expect(dayHeads()!.get(id('W1'))!.map((h) => h.folded)).toEqual([true, false])
    cmdFoldEverything(padGroup(null))
    expect(unfoldedIds().length).toBe(5)
  })

  it('typing, crossing out and Enter work on the lines where they live', () => {
    cmdSetText(id('W1'), 'W1!')
    expect(everythingShown()).toBe(true)
    expect(table()).toBe('A\n  A1\nB\n@Work\n  W1!\n  W2')
    // (The next key is written back through the same view.)
    cmdSetText(id('W1!'), 'W1')
    select([id('B')], id('B'))
    cmdToggleDone()
    edit(id('W1'), 2)
    cmdEnter(id('W1'), 2)
    cmdSetText(st().editing!.id, 'N')
    expect(table()).toBe('A\n  A1\n~B\n@Work\n  W1\n  N\n  W2')
    expect(shape(st().rows)).toBe('A\n  A1\n~B\nW1\nN\nW2')
    undo()
  })

  it('a line moved past the last of its pad has moved to the next pad', () => {
    select([id('B')], id('B'))
    cmdMove('down')
    expect(table()).toBe('A\n  A1\n@Work\n  B\n  W1\n  W2')
    expect(st().selection).toEqual([id('B')])
    cmdMove('down')
    expect(table()).toBe('A\n  A1\n@Work\n  W1\n  B\n  W2')
    cmdMove('up')
    cmdMove('up')
    expect(table()).toBe('A\n  A1\nB\n@Work\n  W1\n  W2')
    cmdMove('up')
    expect(table()).toBe('B\nA\n  A1\n@Work\n  W1\n  W2')
  })

  it('archives a line where it is, and gives no line to an emptied screen', () => {
    select([id('W1')], id('W1'))
    cmdDeleteSelection()
    expect(table()).toBe('A\n  A1\nB\n@Work\n  W2')
    expect(ensureLine()).toBeNull()
  })

  it('leaves a blank line out, but not the one being typed in', () => {
    const blank = Object.values(st().all).find((r) => r.parentId === work && r.text === '')!
    expect(blank.id in st().rows).toBe(false)
    edit(id('W2'), 2)
    cmdEnter(id('W2'), 2)
    const made = st().editing!.id
    expect(made in st().rows).toBe(true)
    expect(st().all[made]!.parentId).toBe(work)
    edit(id('A'), 0)
    expect(made in st().rows).toBe(false)
  })

  it('has no Pin: a pin is a pad\'s own', () => {
    expect(lineAbilities(st().rows, [id('A')]).pads).toBe(false)
    select([id('B')], id('B'))
    cmdTogglePin()
    expect(st().all[id('B')]!.pinned).toBe(false)
  })

  it('Sort deals every pad\'s lines that are not sorted yet, and comes back to All Items', () => {
    const { day } = dayNow()
    select([id('A')], id('A'))
    cmdSetSlot(day)
    select([id('W2')], id('W2'))
    cmdBoomerang('2999-01-01')
    clearSelection()
    let asked = 0
    setSortOpener(() => { asked++; setSortMode(true) })
    cmdSortBegin({ kind: 'everything' })
    expect(asked).toBe(1)
    expect(sortScope()).toEqual({ kind: 'everything' })
    expect(sortScopeName()).toBe('All Items')
    expect(everythingShown()).toBe(false)
    expect(sortQueue().map((i) => sortRows()[i]!.text)).toEqual(['B', 'W1'])
    // Right gives a card to today; left sends it to Later; each stays in its pad.
    let session = sortSessionStart()
    session = sortSessionSend(session, 'right')
    expect(st().all[id('B')]!.slot).toBe(day)
    expect(sortRows()[sortSessionCard(session).id!]!.text).toBe('W1')
    session = sortSessionSend(session, 'left')
    expect(st().all[id('W1')]!.due).toBe(sortTarget(st().all, 'left').day)
    expect(st().all[id('W1')]!.parentId).toBe(work)
    expect(sortSessionCard(session).id).toBeNull()
    cmdSortClose()
    setSortOpener(null)
    expect(everythingShown()).toBe(true)
    expect(sortScope()).toEqual({ kind: 'pad' })
  })

  it('Sort\'s Cycle puts a card last in its own pad', () => {
    setSortOpener(() => setSortMode(true))
    cmdSortBegin({ kind: 'everything' })
    sortSessionSend(sortSessionStart(), 'cycle')
    expect(table()).toBe('B\nA\n  A1\n@Work\n  W1\n  W2')
    cmdSortClose()
    setSortOpener(null)
  })
})
