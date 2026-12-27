import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOREVER, idOf, moveNodes, parseRepeat, shape } from '@hissypad/core'
import { cmdRemindNow, cmdPickBoomerang, deliverBoomerangs, setBoomerangPickerOpener, stopBoomerangTimer, targetDue } from './boomerang'
import { cmdMoveToPad, cmdNewPad } from './pads'
import { cmdToggleCancelled, cmdToggleDone } from './commands'
import { undo } from './history'
import { resetHours } from './hours'
import { cmdApplySlot, cmdPickSlot, cmdSetSlot, setSlotPickerOpener, slotPickerLines, targetSlot } from './hours/slots'
import { cmdMakeRepeat, cmdOpenTemplate, cmdSetRepeat, cmdStopRepeat, cmdUnlinkRepeat, repeatMark, repeatOf, repeatWords } from './repeat'
import { select } from './selection'
import { applyAll, inboxShelf, loadPad, openLater, openPad, openToday, setDayClock, usePad } from './store'
import { resetStore, tableShape } from './testing'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)
// Tuesday 2026-12-01, 10am.
const NOW = new Date(2026, 11, 1, 10)
const weekly = { mode: 'every', n: 1, unit: 'w', keep: 'reuse' } as const

beforeEach(async () => {
  resetHours()
  resetStore('A\n  a1\nB')
  await loadPad()
})
afterEach(() => {
  vi.useRealTimers()
  stopBoomerangTimer()
  setBoomerangPickerOpener(null)
  setSlotPickerOpener(null)
})

describe('recurring items', () => {
  it('makes a line recurring: a template at the end of the root, the line its first instance, one undo step', () => {
    const a = id('A')
    const t = cmdMakeRepeat(a, weekly, NOW)
    expect(tableShape()).toBe(`A\n  a1\nB\n>${FOREVER} A`)
    expect(all()[t]!.parentId).toBeNull()
    // The Inbox leaves it out; Future lists it (a tab of the Today screen), not Today or Remind.
    expect(shape(usePad.getState().rows)).toBe('A\n  a1\nB')
    openToday()
    expect(shape(usePad.getState().rows)).toBe('')
    openLater()
    expect(shape(usePad.getState().rows)).toBe('')
    openLater('future')
    expect(shape(usePad.getState().rows)).toBe(`>${FOREVER} A\n  a1`)
    openPad(null)
    expect(repeatOf(a)).toMatchObject({ role: 'instance', templateId: t })
    expect(repeatOf(t)?.role).toBe('template')
    expect(repeatWords(t, NOW)).toBe('Every week, next Tue, Dec 8')
    expect(repeatMark(all(), t, NOW)).toBe('↻ Every week, next Tue, Dec 8')
    expect(repeatMark(all(), a, NOW)).toBe('↻')
    expect(repeatMark(all(), id('B'), NOW)).toBe('')
    undo()
    expect(tableShape()).toBe('A\n  a1\nB')
    expect(repeatOf(a)).toBeNull()
  })

  it('changes the rule from an instance, and stops from the template', () => {
    const a = id('A')
    const t = cmdMakeRepeat(a, weekly, NOW)
    cmdSetRepeat(a, { mode: 'every', n: 3, unit: 'd', keep: 'add' }, NOW)
    expect(parseRepeat(all()[t]!.repeat)).toMatchObject({ n: 3, unit: 'd', keep: 'add', next: '2026-12-04' })
    cmdStopRepeat(t)
    expect(tableShape()).toBe('A\n  a1\nA\n  a1\nB')
    expect(repeatOf(a)).toBeNull()
    expect(repeatMark(all(), a, NOW)).toBe('')
  })

  it('unlinks an instance and goes to the template', () => {
    const a = id('A')
    const t = cmdMakeRepeat(a, weekly, NOW)
    expect(cmdOpenTemplate(a)).toBe(true)
    expect(usePad.getState().padId).toBeNull()
    expect(usePad.getState().selection).toEqual([t])
    cmdUnlinkRepeat([a], NOW)
    expect(repeatOf(a)).toBeNull()
    expect(cmdOpenTemplate(a)).toBe(false)
    expect(repeatOf(t)?.role).toBe('template')
  })

  it('makes the next instance as soon as the last is done, given to its day, in the same undo step', () => {
    setDayClock(() => ({ day: '2026-12-01', start: 0 }))
    try {
      const a = id('A')
      const t = cmdMakeRepeat(a, weekly, NOW)
      select([a], a)
      cmdToggleDone()
      const next = Object.values(all()).filter((r) => r.origin === t && r.id !== a && r.deletedAt === null && r.parentId === null)
      expect(next).toHaveLength(1)
      expect(next[0]).toMatchObject({ slot: '2026-12-08', fresh: false, done: false })
      // In the Inbox's bottom section (it is scheduled), and listed in Future.
      expect(shape(usePad.getState().rows)).toBe('~A\n  a1\nB\nA\n  a1')
      expect([...inboxShelf()!.keys()]).toEqual([next[0]!.id])
      openLater('future')
      expect(Object.keys(usePad.getState().rows)).toContain(next[0]!.id)
      openPad(null)
      undo()
      expect(all()[next[0]!.id]!.deletedAt).not.toBeNull()
      expect(all()[a]!.done).toBe(false)
      // Done again by hand: the row the undo left deleted is made again.
      select([a], a)
      cmdToggleDone()
      expect(all()[next[0]!.id]).toMatchObject({ deletedAt: null, trashed: false, slot: '2026-12-08', done: false })
    } finally {
      setDayClock(null)
    }
  })

  it('the one made ahead, cancelled before its day, makes the one after it, in the same undo step', () => {
    setDayClock(() => ({ day: '2026-12-01', start: 0 }))
    try {
      const a = id('A')
      const t = cmdMakeRepeat(a, weekly, NOW)
      select([a], a)
      cmdToggleDone()
      const open = () => Object.values(all()).filter((r) => r.origin === t && r.deletedAt === null && !r.done && r.parentId === null)
      const first = open()[0]!.id
      expect(all()[first]!.slot).toBe('2026-12-08')
      select([first], first)
      cmdToggleCancelled()
      expect(all()[first]).toMatchObject({ done: true, cancelled: true, slot: '2026-12-08' })
      expect(open().map((r) => r.slot)).toEqual(['2026-12-15'])
      const second = open()[0]!.id
      undo()
      expect(all()[first]).toMatchObject({ done: false, cancelled: false })
      expect(all()[second]!.deletedAt).not.toBeNull()
    } finally {
      setDayClock(null)
    }
  })

  it('the delivery makes the next one ahead once the last is done, and takes it as its day\'s, outside undo', async () => {
    const a = id('A')
    const t = cmdMakeRepeat(a, weekly, NOW)
    select([a], a)
    cmdToggleDone()
    await deliverBoomerangs(new Date(2026, 11, 7, 23))
    const depth = usePad.getState().past.length
    const made = () => Object.values(all()).filter((r) => r.origin === t && r.id !== a && r.deletedAt === null)
    expect(made()).toHaveLength(1)
    expect(made()[0]).toMatchObject({ parentId: null, slot: '2026-12-08', done: false })
    const shapeBefore = tableShape()
    await deliverBoomerangs(new Date(2026, 11, 8, 0, 1))
    expect(made()).toHaveLength(1)
    expect(tableShape()).toBe(shapeBefore)
    expect(Object.values(all()).some((r) => r.pad)).toBe(false)
    expect(usePad.getState().past.length).toBe(depth)
    expect(parseRepeat(all()[t]!.repeat)!.next).toBe('2026-12-15')
    await deliverBoomerangs(new Date(2026, 11, 8, 9))
    expect(tableShape()).toBe(shapeBefore)
  })

  it('a template moved to a pad is still a template there; put under another line, or stopped, it is an ordinary line again', () => {
    const t = cmdMakeRepeat(id('A'), weekly, NOW)
    const work = cmdNewPad('Work')
    openLater('future')
    select([t], t)
    cmdMoveToPad(work)
    expect([all()[t]!.parentId, all()[t]!.due, repeatOf(t)?.role]).toEqual([work, FOREVER, 'template'])
    // A reminder for now, or none, leaves it a template.
    expect(cmdRemindNow([t])).toBe(0)
    expect(repeatOf(t)?.role).toBe('template')
    // Under another line it is no template.
    applyAll((rows, ctx) => moveNodes(rows, ctx, [t], { parentId: id('B'), afterId: null }))
    expect([all()[t]!.repeat, all()[t]!.due]).toEqual([null, null])
  })

  it('the hour picker on a template sets the hours of its instances, and the day picker opens on no day', () => {
    // The picker reads the day off the clock, so the clock is the day the item was made on:
    // run on a day past the rule's next one, it would open on that day instead.
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(NOW)
    const a = id('A')
    const t = cmdMakeRepeat(a, weekly, NOW)
    cmdSetSlot('2020-01-01T09', [t])
    expect(all()[t]!.slot).toBeNull()
    expect(targetSlot([t])).toBe('2026-12-08T09')
    expect(targetDue([t])).toBeNull()
    let opened: readonly string[] = []
    setSlotPickerOpener((ids) => (opened = ids))
    cmdPickSlot([t])
    expect(opened).toEqual([t])
    expect(slotPickerLines()).toEqual([t])
    cmdApplySlot(null)
    expect(targetSlot([t])).toBeNull()
    setBoomerangPickerOpener(() => {})
    cmdPickBoomerang([t])
  })
})

describe('a template\'s hours', () => {
  it('are set from the hour picker, said back in words about its items, and shown on its row', () => {
    const t = cmdMakeRepeat(id('A'), weekly, NOW)
    setSlotPickerOpener(() => {})
    cmdPickSlot([t])
    expect(cmdApplySlot('2020-01-01T09+2')).toBe('Each copy goes in 9am-11am of its day.')
    expect(all()[t]!.slot).toBeNull()
    expect(parseRepeat(all()[t]!.repeat)!.slot).toBe('2020-01-01T09+2')
    expect(repeatMark(all(), t, NOW)).toBe('↻ Every week, next Tue, Dec 8 at 9am-11am')
    cmdPickSlot([t])
    expect(cmdApplySlot(null)).toBe('Its copies come with no hour.')
    expect(repeatMark(all(), t, NOW)).toBe('↻ Every week, next Tue, Dec 8')
    // An ordinary line is still said the old way.
    cmdPickSlot([id('B')])
    expect(cmdApplySlot(null)).toBe('Took 1 line out of its hour.')
  })
})

describe('hours on a line under a template', () => {
  it('are kept with no day, shown on today in the picker, and said as the copies\'', () => {
    const t = cmdMakeRepeat(id('A'), weekly, NOW)
    const a1 = Object.values(all()).find((r) => r.parentId === t)!.id
    setSlotPickerOpener(() => {})
    cmdPickSlot([a1])
    expect(cmdApplySlot('2026-12-20T15')).toBe('Each copy goes in 3pm of its day.')
    expect(all()[a1]!.slot).toBe('9999-01-01T15')
    expect(targetSlot([a1])).toMatch(/^\d{4}-\d{2}-\d{2}T15$/)
    expect(targetSlot([a1])!.startsWith('9999')).toBe(false)
    undo()
    expect(all()[a1]!.slot).toBeNull()
  })
})

describe('hours set on an instance', () => {
  it('are that one\'s alone: the template keeps its hours (Kevin, 2026-12-03)', () => {
    const a = id('A')
    const t = cmdMakeRepeat(a, weekly, NOW)
    const a1 = Object.values(all()).find((r) => r.parentId === a)!.id
    const t1 = Object.values(all()).find((r) => r.parentId === t)!.id
    const before = parseRepeat(all()[t]!.repeat)!.slot
    cmdSetSlot('2026-12-01T14', [a1])
    expect(all()[a1]!.slot).toBe('2026-12-01T14')
    expect(all()[t1]!.slot).toBe(null)
    cmdSetSlot('2026-12-01T09', [a])
    expect(all()[a]!.slot).toBe('2026-12-01T09')
    expect(parseRepeat(all()[t]!.repeat)!.slot).toBe(before)
  })
})
