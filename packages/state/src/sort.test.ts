import { resetStore, tableShape } from './testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { idOf, listPads, shape, testCtx } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { dayNow, loadPad, openPad, openToday, setSortMode, todayShown, usePad, zoomTo } from './store'
import { cmdApplyBoomerang, loadBoomerangDistance, stopBoomerangTimer } from './boomerang'
import { select } from './selection'
import { undo } from './history'
import { cmdLineToPad, cmdNewPad, cmdUnlist } from './pads'
import { cmdAppendAtEnd, cmdSetKind, cmdSetText } from './commands'
import { cmdOpenHit } from './search'
import {
  cmdSortAddSub, cmdSortBack, cmdSortNewTarget, sendToTarget, SORT_DEFAULT_NAME, sortSessionBack, sortSessionProgress, sortSessionSendLeftTo, sortSessionSendLeftToNew, sortSessionSendTo, sortSessionCard, sortSessionSend, sortSessionStart, sortSummary, swipeDir, cmdSortRemoveSub, cmdSortSend, cmdSortSetText, loadSortTargets, setSortSlot, setSortTarget, sortQueue, sortSlotNow, sortTarget, useSort,
} from './sort'

const reset = resetStore

describe("the right side's setting", () => {
  it('keeps the pick with the day it was made and moves it with the days', async () => {
    reset('A')
    const d = today()
    const at = (day: string, h: number) => `${day}T${String(h).padStart(2, '0')}`
    // Picked yesterday as "tomorrow, 3pm": today it still means tomorrow, 3pm.
    setSortSlot(at(d, 15), inDays(-1))
    expect(sortSlotNow()).toBe(at(inDays(1), 15))
    setSortSlot(at(d, 15), d)
    expect(sortTarget(all(), 'right', null)).toMatchObject({ name: 'Today', act: 'today', day: d, slot: at(d, 15) })
    // A day alone, tomorrow: the side is named for it and puts no hour.
    setSortSlot(inDays(1), d)
    expect(sortTarget(all(), 'right', null)).toMatchObject({ name: 'Tomorrow', day: inDays(1), slot: null })
    await loadSortTargets()
    expect(sortSlotNow()).toBe(inDays(1))
    setSortSlot(null)
    expect(sortTarget(all(), 'right', null)).toMatchObject({ name: 'Today', day: d, slot: null })
  })
})

const all = () => usePad.getState().all
const whole = () => tableShape()
const id = (text: string) => idOf(all(), text)
// The day Hours is in, and the days after it.
const today = () => dayNow().day
const inDays = (n: number) => shiftDay(today(), n)

describe('sort', () => {
  let mem: ReturnType<typeof reset>
  beforeEach(async () => {
    mem = reset('A\nB\n  B1\n\nC\nD')
    await loadPad()
    // How far the boomerang picker last sent a line is kept per device: back to one day.
    await loadBoomerangDistance()
  })
  afterEach(() => stopBoomerangTimer())

  it('queues the top-level lines, without spacers, crossed-out lines and lines that have a day or an hour', () => {
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['A', 'B', 'C', 'D'])
    cmdSortSend(id('C'), 'up')
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['A', 'B', 'D'])
    // A line given to today is sorted already: it stays in its pad and out of the queue.
    cmdSortSend(id('A'), 'right')
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['B', 'D'])
    // So is one put in an hour.
    usePad.setState({ all: { ...all(), [id('B')]: { ...all()[id('B')]!, slot: `${inDays(2)}T09` } } })
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['D'])
  })

  it('leaves pinned lines out of the queue', () => {
    usePad.setState({ all: { ...all(), [id('B')]: { ...all()[id('B')]!, pinned: true } } })
    openPad(null)
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['A', 'C', 'D'])
  })

  it('the defaults are actions, not pads: left is a boomerang until tomorrow, right gives the line to today', () => {
    expect(SORT_DEFAULT_NAME).toEqual({ left: 'Later', right: 'Today' })
    expect(sortTarget(all(), 'left')).toEqual({ padId: null, subId: null, name: 'Later', exists: true, isDefault: true, act: 'boomerang', day: inDays(1) })
    expect(sortTarget(all(), 'right')).toEqual({ padId: null, subId: null, name: 'Today', exists: true, isDefault: true, act: 'today', day: today(), slot: null })
    expect(sortTarget(all(), 'left', 'main')).toMatchObject({ name: 'Inbox', act: 'pad', isDefault: false })
  })

  it('left sends the card out until tomorrow, right gives it to today where it is, up gives it to today crossed out; no pad is made', () => {
    expect(cmdSortSend(id('A'), 'left')).toMatchObject({ pad: 'Later', moved: true })
    expect(cmdSortSend(id('B'), 'right')).toMatchObject({ pad: 'Today', moved: true })
    cmdSortSend(id('C'), 'up')
    cmdSortSend(id('D'), 'right')
    // B, C and D are where they were, in the Inbox; A is out.
    expect(whole()).toBe(`B\n  B1\n\n~C\nD\n>${inDays(1)} A`)
    expect(all()[id('A')]).toMatchObject({ parentId: null, due: inDays(1), slot: null })
    expect(all()[id('B')]).toMatchObject({ parentId: null, slot: today(), due: null, done: false })
    expect(all()[id('B1')]).toMatchObject({ parentId: id('B'), slot: null })
    expect(all()[id('C')]).toMatchObject({ parentId: null, slot: today(), done: true })
    expect(all()[id('C')]!.doneAt).not.toBeNull()
    expect(all()[id('D')]).toMatchObject({ parentId: null, slot: today() })
    expect(listPads(all())).toHaveLength(0)
    expect(Object.values(all()).some((r) => r.pad)).toBe(false)
    // The day's view holds the three, the crossed-out one included.
    openToday()
    expect(shape(usePad.getState().rows)).toBe('B\n  B1\n~C\nD')
  })

  it('the left default goes as far as the boomerang picker last sent a line', () => {
    select([id('D')], id('D'))
    expect(cmdApplyBoomerang(inDays(3), today())).toContain('1 line is in Later until')
    expect(sortTarget(all(), 'left')).toMatchObject({ act: 'boomerang', day: inDays(3) })
    expect(cmdSortSend(id('A'), 'left')).toMatchObject({ pad: 'Later', moved: true })
    expect(all()[id('A')]).toMatchObject({ due: inDays(3), parentId: null })
    expect(whole()).toBe(`B\n  B1\n\nC\n>${inDays(3)} D\n>${inDays(3)} A`)
  })

  it('right from inside a pad leaves the card in that pad, given to today, and a new session leaves it out', () => {
    const work = cmdNewPad('Work')
    openPad(null)
    setSortTarget(work, 'right')
    cmdSortSend(id('A'), 'right')
    cmdSortSend(id('C'), 'right')
    setSortTarget(null, 'right')
    openPad(work)
    expect(sortSessionStart().queue).toEqual([id('C'), id('A')])
    expect(cmdSortSend(id('A'), 'right')).toMatchObject({ pad: 'Today', moved: true })
    expect(all()[id('A')]).toMatchObject({ parentId: work, slot: today() })
    expect(whole()).toBe('B\n  B1\n\nD\n@Work\n  C\n  A\n  ')
    expect(sortSessionStart().queue).toEqual([id('C')])
    // A line already given to today is not given again: nothing moved.
    expect(cmdSortSend(id('A'), 'right')).toMatchObject({ pad: 'Today', moved: false })
    // One with an hour in the day keeps the hour.
    usePad.setState({ all: { ...all(), [id('C')]: { ...all()[id('C')]!, slot: `${today()}T23` } } })
    openPad(work)
    expect(cmdSortSend(id('C'), 'right')).toMatchObject({ moved: false })
    expect(all()[id('C')]!.slot).toBe(`${today()}T23`)
    // Left from inside a pad gives the line its day and leaves it in the pad.
    cmdSortSend(id('A'), 'left')
    expect(all()[id('A')]).toMatchObject({ parentId: work, due: inDays(1) })
  })

  it('a boomerang target crosses a line out on the way up and does not send it out', () => {
    const res = sendToTarget(all(), testCtx(), id('A'), 'up', sortTarget(all(), 'left'), null)
    expect(res.moved).toBe(false)
    expect(res.rows[id('A')]).toMatchObject({ done: true, due: null, parentId: null })
  })

  it('Sort deals a pad: the Today view gives way to it, and does not come back by itself', () => {
    setSortMode(false)
    cmdSortSend(id('A'), 'right')
    openToday()
    expect(todayShown()).toBe(true)
    setSortMode(true)
    expect(todayShown()).toBe(false)
    expect(usePad.getState().dayId).toBeNull()
    expect(usePad.getState().padId).toBeNull()
    // The Inbox is back, whole: while Sort deals it nothing is left out of it (a card given an
    // hour is still the card on screen). The queue leaves A out: it has a day.
    expect(shape(usePad.getState().rows)).toBe('A\nB\n  B1\n\nC\nD')
    expect(whole()).toBe('A\nB\n  B1\n\nC\nD')
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['B', 'C', 'D'])
    // Today is Hours' screen (2026-12-04): leaving Sort lands on the pad, not on the day.
    setSortMode(false)
    expect(todayShown()).toBe(false)
    expect(usePad.getState().padId).toBeNull()
  })

  it('each send is one undo step, pad creation included, and Back also drops edits made since', () => {
    const first = cmdSortSend(id('A'), 'right')!
    expect(usePad.getState().past).toHaveLength(1)
    cmdSortSetText(id('B'), 'B!')
    cmdSortBack(first)
    expect(whole()).toBe('A\nB\n  B1\n\nC\nD')
    cmdSortSend(id('A'), 'left')
    undo()
    expect(whole()).toBe('A\nB\n  B1\n\nC\nD')
  })

  it('the left side can point at a sub-pad: the line goes to the top of its lines, and the header is not sent into itself', () => {
    const b = id('B')
    usePad.setState({ selection: [b] })
    cmdSetKind('header')
    cmdLineToPad()
    usePad.setState({ selection: [] })
    setSortTarget(b)
    expect(sortTarget(all(), 'left')).toMatchObject({ padId: null, subId: b, name: 'Inbox → B', exists: true })
    expect(cmdSortSend(id('A'), 'left')).toMatchObject({ pad: 'Inbox → B', moved: true })
    expect(cmdSortSend(id('C'), 'left')).toMatchObject({ moved: true })
    expect(cmdSortSend(b, 'left')).toMatchObject({ moved: false })
    expect(whole()).toBe('#B\n  C\n  A\n  B1\n\nD')
    // Its type is not what lists it: a plain line, it is still the target.
    usePad.setState({ selection: [b] })
    cmdSetKind('plain')
    expect(sortTarget(all(), 'left')).toMatchObject({ subId: b, exists: true })
    // Taken off the lists, the choice falls back to the default.
    cmdUnlist()
    expect(sortTarget(all(), 'left')).toMatchObject({ name: 'Later', isDefault: true })
  })

  it('a chosen pad or the Inbox is the target, remembered on the device; a deleted choice falls back', async () => {
    const work = cmdNewPad('Work')
    setSortTarget(work)
    cmdSortAddSub(Object.keys(usePad.getState().rows)[0]!, 'x') // nothing: blank parent still takes a sub item
    openPad(null)
    cmdSortSend(id('A'), 'left')
    expect(all()[id('A')]!.parentId).toBe(work)
    // 'main' is the Inbox (the root); a line already there stays put.
    setSortTarget('main')
    expect(cmdSortSend(id('C'), 'left')).toMatchObject({ moved: false, pad: 'Inbox' })
    expect(all()[id('C')]).toMatchObject({ parentId: null })
    setSortTarget(work)
    useSort.setState({ left: null })
    await loadSortTargets()
    expect(useSort.getState()).toEqual({ left: work, right: null })
    expect(await mem.getMeta('sort.left')).toBe(work)
    expect(sortTarget(all(), 'left', 'gone')).toMatchObject({ name: 'Later', isDefault: true })
  })

  it('sorting from inside a pad sends lines out of it: to the Inbox when the side points there, on top', () => {
    const work = cmdNewPad('Work')
    openPad(null)
    setSortTarget(work, 'right')
    cmdSortSend(id('A'), 'right')
    openPad(work)
    expect(sortQueue()).toHaveLength(1)
    setSortTarget('main')
    expect(cmdSortSend(id('A'), 'left')).toMatchObject({ pad: 'Inbox', moved: true })
    expect(whole()).toBe('A\nB\n  B1\n\nC\nD\n@Work\n  ')
  })

  it('the card edits: text, a sub item at the bottom, removing one', () => {
    cmdSortSetText(id('B'), 'Bee')
    const sub = cmdSortAddSub(id('Bee'), ' B2 ')
    expect(cmdSortAddSub(id('Bee'), '   ')).toBe('')
    expect(whole()).toBe('A\nBee\n  B1\n  B2\n\nC\nD')
    cmdSortRemoveSub(sub)
    expect(whole()).toBe('A\nBee\n  B1\n\nC\nD')
    // Right gives it to today: the card and what is under it stay where they are.
    cmdSortSend(id('Bee'), 'right')
    expect(whole()).toBe('A\nBee\n  B1\n\nC\nD')
    expect(all()[id('Bee')]!.slot).toBe(today())
  })

  it('the card on screen is zoomed into: its sub items are the pad\'s rows, and the sort goes on from the pad', () => {
    let session = sortSessionStart()
    zoomTo(sortSessionCard(session).id) // A
    expect(usePad.getState().rows).toEqual({})
    cmdAppendAtEnd()
    cmdSetText(usePad.getState().editing!.id, 'A1')
    cmdSortSetText(id('A'), 'Ay')
    expect(whole()).toBe('Ay\n  A1\nB\n  B1\n\nC\nD')
    expect(sortSessionProgress(session)).toEqual({ at: 1, total: 4, left: 4 })
    session = sortSessionSend(session, 'right')
    expect(usePad.getState().zoomId).toBeNull()
    expect(sortSessionCard(session).id).toBe(id('B'))
    zoomTo(id('B'))
    session = sortSessionBack(session)
    expect(usePad.getState().zoomId).toBeNull()
    expect(whole()).toBe('Ay\n  A1\nB\n  B1\n\nC\nD') // the send is taken back, the edits before it stay
    expect(sortSessionCard(session).id).toBe(id('Ay'))
    zoomTo(id('B'))
    expect(cmdOpenHit(id('B1'))).toBe(true)
    expect(usePad.getState().zoomId).toBeNull()
    expect(usePad.getState().selection).toEqual([id('B1')])
  })

  it('a new pad made from the sort screen becomes the target and the pad being sorted stays open', () => {
    expect(cmdSortNewTarget('  ')).toBe('')
    const someday = cmdSortNewTarget(' Someday ')
    expect(usePad.getState().padId).toBeNull()
    expect(sortTarget(all(), 'left')).toMatchObject({ padId: someday, name: 'Someday', isDefault: false })
    cmdSortSend(id('A'), 'left')
    expect(all()[id('A')]!.parentId).toBe(someday)
    expect(listPads(all()).map((p) => p.text)).toEqual(['Someday'])
  })

  it('a session walks the queue, skips a card that left mid-sort, steps back, and sums up', () => {
    let session = sortSessionStart()
    expect(session.queue).toHaveLength(4)
    expect(sortSessionCard(session)).toEqual({ id: id('A'), index: 0 })
    session = sortSessionSend(session, 'left')
    session = sortSessionSend(session, 'up')
    expect(sortSessionCard(session)).toEqual({ id: id('C'), index: 2 })
    cmdSortSend(id('C'), 'left') // C leaves by another route (a sync, another screen): out on a boomerang
    expect(sortSessionCard(session)).toEqual({ id: id('D'), index: 3 })
    session = sortSessionSend(session, 'skip')
    expect(sortSessionCard(session)).toEqual({ id: null, index: 4 })
    expect(sortSessionSend(session, 'left')).toBe(session) // no card: nothing happens
    expect(sortSummary(session)).toBe('1 done, 1 to Later, 1 skipped')
    session = sortSessionBack(session)
    expect(sortSessionCard(session).id).toBe(id('D'))
    expect(sortSessionBack(sortSessionStart())).toEqual(sortSessionStart())
    expect(sortSummary(sortSessionStart())).toBe('')
  })

  it('down deletes the card: the line and its children go to the Archive, and Back brings them back', () => {
    let session = sortSessionStart()
    const a = id('A')
    session = sortSessionSend(session, 'archive')
    expect(all()[a]!.deletedAt).not.toBeNull()
    expect(session.sent.at(-1)).toMatchObject({ dir: 'archive', moved: false })
    expect(listPads(all())).toHaveLength(0) // no pad is made for a delete
    expect(sortSummary(session)).toBe('1 archived')
    session = sortSessionBack(session)
    expect(all()[a]!.deletedAt).toBeNull()
    expect(sortSessionCard(session).id).toBe(a)
  })

  it('right goes to Today unless picked otherwise, apart from the left side', async () => {
    setSortTarget('main')
    expect(sortTarget(all(), 'right')).toMatchObject({ name: 'Today', isDefault: true })
    expect(cmdSortSend(id('A'), 'right')).toMatchObject({ pad: 'Today', moved: true })
    const work = cmdSortNewTarget('Work', 'right')
    expect(useSort.getState()).toEqual({ left: 'main', right: work })
    expect(sortTarget(all(), 'right')).toMatchObject({ padId: work, name: 'Work', isDefault: false })
    useSort.setState({ left: null, right: null })
    await loadSortTargets()
    expect(useSort.getState()).toEqual({ left: 'main', right: work })
  })

  it('picking a right pad sends the card there; up goes to the right pad, crossed out', () => {
    const work = cmdNewPad('Work')
    openPad(null)
    let session = sortSessionStart()
    const b = id('B')
    session = sortSessionSendTo(session, 'right', 'main')
    expect(session.sent.at(-1)).toMatchObject({ dir: 'right', pad: 'Inbox' })
    setSortTarget(work, 'right')
    session = sortSessionSend(session, 'up')
    expect(session.sent.at(-1)).toMatchObject({ dir: 'up', pad: 'Work' })
    expect(all()[b]!.parentId).toBe(work)
    expect(all()[b]!.done).toBe(true)
  })

  it('cycle moves the card to the bottom of the pad and deals it again at the end, still counted as one to go', () => {
    let session = sortSessionStart()
    expect(sortSessionProgress(session)).toEqual({ at: 1, total: 4, left: 4 })
    session = sortSessionSend(session, 'cycle')
    expect(whole()).toBe('B\n  B1\n\nC\nD\nA')
    expect(sortSessionCard(session).id).toBe(id('B'))
    expect(sortSessionProgress(session)).toEqual({ at: 1, total: 4, left: 4 })
    session = sortSessionSend(session, 'left')
    expect(sortSessionProgress(session)).toEqual({ at: 2, total: 4, left: 3 })
    session = sortSessionSend(session, 'skip')
    session = sortSessionSend(session, 'skip')
    expect(sortSessionCard(session).id).toBe(id('A')) // round again
    // The last line cycled stays where it is, and comes round once more.
    session = sortSessionSend(session, 'cycle')
    expect(sortSessionCard(session).id).toBe(id('A'))
    expect(whole()).toBe(`\nC\nD\nA\n>${inDays(1)} B`) // left is the boomerang: B is out until tomorrow
    session = sortSessionSend(session, 'right')
    expect(sortSessionCard(session).id).toBeNull()
    expect(sortSessionProgress(session)).toEqual({ at: 5, total: 4, left: 0 })
    expect(all()[id('A')]!.slot).toBe(today())
    expect(sortSummary(session)).toBe('1 to Today, 1 to Later, 2 skipped')
    // Back unwinds in order: the send, then each cycle, which also takes its copy off the queue.
    session = sortSessionBack(session)
    session = sortSessionBack(session)
    expect(session.queue).toHaveLength(5)
    session = sortSessionBack(session)
    session = sortSessionBack(session)
    session = sortSessionBack(session)
    session = sortSessionBack(session)
    expect(session.queue).toHaveLength(4)
    expect(sortSessionCard(session).id).toBe(id('A'))
    expect(whole()).toBe('A\nB\n  B1\n\nC\nD')
  })

  it('picking a left pad sends the card there; the tally names each pad a card went to', () => {
    const work = cmdNewPad('Work')
    openPad(null)
    let session = sortSessionStart()
    session = sortSessionSend(session, 'left')
    session = sortSessionSendLeftTo(session, work)
    expect(useSort.getState().left).toBe(work)
    expect(all()[id('B')]!.parentId).toBe(work)
    expect(sortSessionCard(session).id).toBe(id('C'))
    expect(sortSessionSendLeftToNew(session, '  ')).toBe(session)
    session = sortSessionSendLeftToNew(session, 'Someday')
    expect(sortTarget(all(), 'left').name).toBe('Someday')
    session = sortSessionSend(session, 'left')
    expect(sortSummary(session)).toBe('1 to Later, 1 to Work, 2 to Someday')
    // With nothing left to sort, picking only sets the target.
    expect(sortSessionSendLeftTo(session, 'main')).toEqual(session)
    expect(useSort.getState().left).toBe('main')
  })

  it('a drag is a swipe only past the threshold, and up needs to be more vertical than sideways', () => {
    expect(swipeDir(40, 0)).toBeNull()
    expect(swipeDir(120, 30)).toBe('right')
    expect(swipeDir(-120, -30)).toBe('left')
    expect(swipeDir(30, -120)).toBe('up')
    expect(swipeDir(130, -120)).toBe('right')
    expect(swipeDir(0, 200)).toBe('cycle')
    expect(swipeDir(130, 120)).toBe('right')
    expect(swipeDir(-10, 60)).toBeNull()
    expect(swipeDir(40, 0, 30)).toBe('right')
  })
})

describe('the card\'s Move to…', () => {
  it('moves the card\'s line to any pad, out of the zoom, and the session deals the next card', async () => {
    resetStore('A\n  a1\nB')
    await loadPad()
    const { cmdSortMoveTo, sortSessionCard, sortSessionStart } = await import('./sort')
    const session = sortSessionStart()
    const a = idOf(usePad.getState().all, 'A')
    zoomTo(a)
    const work = cmdNewPad('Work')!
    openPad(null)
    zoomTo(a)
    expect(cmdSortMoveTo(a, { padId: work, subId: null })).toBe(true)
    expect(usePad.getState().zoomId).toBeNull()
    // (A new pad starts with one blank line.)
    expect(tableShape()).toBe('B\n@Work\n  A\n    a1\n  ')
    expect(sortSessionCard(session).id).toBe(idOf(usePad.getState().all, 'B'))
    undo()
    expect(tableShape()).toBe('A\n  a1\nB\n@Work\n  ')
  })
})

// Kevin, 2026-12-10: "Add a sort button per later date too. Actually implement sort on the
// Today tab too."
describe('Sort on Today\'s tab and on one of Later\'s days', () => {
  const day = () => dayNow().day
  const next = (n: number) => shiftDay(day(), n)
  beforeEach(async () => {
    resetStore('A\nB\n  b1\nC\nD\nE\nF')
    await loadPad()
    const { applyAll } = await import('./store')
    const { boomerang, setDone, setSlot } = await import('@hissypad/core')
    applyAll((rows, ctx) => {
      // A and B are today's (B in an hour), C is done today, D and E wait for a day, F has nothing.
      let out = setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'C')], day())
      out = setSlot(out, ctx, [idOf(out, 'B')], `${day()}T23`)
      out = setDone(out, ctx, [idOf(out, 'C')], true)
      out = boomerang(out, ctx, [idOf(out, 'D')], next(3), day())
      return boomerang(out, ctx, [idOf(out, 'E')], next(5), day())
    })
    usePad.setState({ past: [], future: [] })
  })

  it('deals today\'s open lines from Today, and Close goes back to Today', async () => {
    const { cmdSortBegin, cmdSortClose, setSortOpener, sortScopeName } = await import('./sort')
    openToday()
    let asked = 0
    setSortOpener(() => { asked++; setSortMode(true) })
    cmdSortBegin({ kind: 'day' })
    expect(asked).toBe(1)
    expect(sortScopeName()).toBe('Today')
    let session = sortSessionStart()
    expect(session.queue.map((i) => all()[i]!.text)).toEqual(['A', 'B'])
    // Right keeps a line that is today's already; left sends it to Later, out of the day.
    session = sortSessionSend(session, 'right')
    expect(all()[id('A')]!.slot).toBe(day())
    expect(sortSessionCard(session).id).toBe(id('B'))
    session = sortSessionSend(session, 'left')
    expect(all()[id('B')]).toMatchObject({ slot: null })
    expect(all()[id('B')]!.due).not.toBeNull()
    expect(sortSessionCard(session).id).toBeNull()
    // Back shows the card again, as it was.
    session = sortSessionBack(session)
    expect(sortSessionCard(session).id).toBe(id('B'))
    expect(all()[id('B')]).toMatchObject({ slot: `${day()}T23`, due: null })
    // Archive takes a line of another view's out, whatever pad is open.
    const b = id('B')
    session = sortSessionSend(session, 'archive')
    expect(all()[b]!.deletedAt).not.toBeNull()
    cmdSortClose()
    expect(todayShown()).toBe(true)
    setSortOpener(null)
  })

  it('deals one day of Later, and right gives the line to today in place of its reminder', async () => {
    const { cmdSortBegin, cmdSortClose, sortScopeName } = await import('./sort')
    const { laterShown, openLater } = await import('./store')
    openLater()
    cmdSortBegin({ kind: 'later', group: next(3) })
    setSortMode(true)
    expect(sortScopeName()).toMatch(/^Later, /)
    let session = sortSessionStart()
    expect(session.queue.map((i) => all()[i]!.text)).toEqual(['D'])
    session = sortSessionSend(session, 'right')
    expect(all()[id('D')]).toMatchObject({ due: null, slot: day() })
    expect(sortSessionCard(session).id).toBeNull()
    // The other day's line was not dealt.
    expect(all()[id('E')]!.due).toBe(next(5))
    cmdSortClose()
    expect(laterShown()).toBe(true)
    // And Sort is the pad's again.
    setSortMode(true)
    expect(sortQueue().map((i) => all()[i]!.text)).toEqual(['F'])
    setSortMode(false)
  })
})

// Kevin, 2026-12-16: "make Sort work through all Today's tabs and the sections under them.
// (Same as pad sections)"
describe('Sort on each of Today\'s tabs and on one section', () => {
  const day = () => dayNow().day
  const next = (n: number) => shiftDay(day(), n)
  const names = (ids: readonly string[]) => ids.map((i) => all()[i]!.text)
  beforeEach(async () => {
    resetStore('A\nB\nC\nD\nE\nF\nG\nH')
    await loadPad()
    const { applyAll } = await import('./store')
    const { boomerang, nightKey, setSlot } = await import('@hissypad/core')
    applyAll((rows, ctx) => {
      // A is today's own, B has an hour, C the night, D is late, E is tomorrow's, F and G
      // wait for a reminder (G's has come), H has nothing.
      let out = setSlot(rows, ctx, [idOf(rows, 'A')], day())
      out = setSlot(out, ctx, [idOf(out, 'B')], `${day()}T23`)
      out = setSlot(out, ctx, [idOf(out, 'C')], nightKey(day()))
      out = setSlot(out, ctx, [idOf(out, 'D')], next(-1))
      out = setSlot(out, ctx, [idOf(out, 'E')], next(1))
      out = boomerang(out, ctx, [idOf(out, 'F')], next(3), day())
      return boomerang(out, ctx, [idOf(out, 'G')], day(), day())
    })
    usePad.setState({ past: [], future: [] })
  })
  afterEach(() => setSortMode(false))

  it('deals one section of the day alone', async () => {
    const { cmdSortBegin, cmdSortClose, sortScopeName } = await import('./sort')
    openToday()
    cmdSortBegin({ kind: 'day' })
    setSortMode(true)
    expect(names(sortQueue()).sort()).toEqual(['A', 'B', 'C', 'D'])
    setSortMode(false)
    for (const [section, line, title] of [['scheduled', 'B', 'Hourly Items'], ['tonight', 'C', 'Tonight'], ['stale', 'D', 'Leftovers']] as const) {
      cmdSortBegin({ kind: 'day', section })
      setSortMode(true)
      expect(sortScopeName()).toBe(`Today, ${title}`)
      expect(names(sortQueue())).toEqual([line])
      cmdSortClose()
      expect(todayShown()).toBe(true)
    }
  })

  it('deals Future\'s lines, and Close goes back to Future', async () => {
    const { cmdSortBegin, cmdSortClose, sortScopeName, sectionSortScope } = await import('./sort')
    const { laterShown } = await import('./store')
    expect(sectionSortScope({ section: 'upcoming' })).toEqual({ kind: 'future' })
    expect(sectionSortScope({ section: 'recurring' })).toBeNull()
    cmdSortBegin({ kind: 'future' })
    setSortMode(true)
    expect(sortScopeName()).toBe('Future')
    let session = sortSessionStart()
    expect(names(session.queue)).toEqual(['E'])
    // Left sends it to Remind in place of its day.
    session = sortSessionSend(session, 'left')
    expect(all()[id('E')]!.slot).toBeNull()
    expect(all()[id('E')]!.due).not.toBeNull()
    cmdSortClose()
    expect(laterShown()).toBe(true)
    expect(usePad.getState().laterPart).toBe('future')
  })

  it('deals all of Remind, every group', async () => {
    const { cmdSortBegin, cmdSortClose, sortScopeName } = await import('./sort')
    const { laterShown } = await import('./store')
    cmdSortBegin({ kind: 'later' })
    setSortMode(true)
    expect(sortScopeName()).toBe('Later')
    expect(names(sortQueue()).sort()).toEqual(['F', 'G'])
    cmdSortClose()
    expect(laterShown()).toBe(true)
    expect(usePad.getState().laterPart).toBe('remind')
  })

  it('deals a pad\'s Scheduled section or its Later section', async () => {
    const { cmdSortBegin, cmdSortClose, sortScopeName, sectionSortScope } = await import('./sort')
    expect(sectionSortScope({ section: 'timed' })).toEqual({ kind: 'pad', section: 'timed' })
    cmdSortBegin({ kind: 'pad', section: 'timed' })
    setSortMode(true)
    expect(sortScopeName()).toBe('Inbox, Scheduled')
    expect(names(sortQueue())).toEqual(['A', 'B', 'C', 'D', 'E'])
    cmdSortClose()
    cmdSortBegin({ kind: 'pad', section: 'away' })
    setSortMode(true)
    expect(sortScopeName()).toBe('Inbox, Later')
    let session = sortSessionStart()
    expect(names(session.queue)).toEqual(['F'])
    // Right gives the line to today in place of its reminder, where it is in its pad.
    session = sortSessionSend(session, 'right')
    expect(all()[id('F')]).toMatchObject({ due: null, slot: day() })
    cmdSortClose()
    // And Sort is the pad's again: what has no time.
    setSortMode(true)
    expect(names(sortQueue())).toEqual(['G', 'H'])
  })
})

// Kevin, 2026-12-19: "I tried to Cycle items in Today > Leftovers > Sort but it didn't really
// move the item to the bottom."
describe('Cycle where Sort deals a view', () => {
  const day = () => dayNow().day
  const next = (n: number) => shiftDay(day(), n)
  const names = (ids: readonly string[]) => ids.map((i) => all()[i]!.text)
  beforeEach(async () => {
    resetStore('A\nB\nC\nD\nE\nF\nG\nH\nI')
    await loadPad()
    const { applyAll } = await import('./store')
    const { boomerang, setSlot } = await import('@hissypad/core')
    applyAll((rows, ctx) => {
      // A, B and C are late (C from another day), D and E are today's own, F and G have
      // the same hour, H and I wait for the same day.
      let out = setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B')], next(-1))
      out = setSlot(out, ctx, [idOf(out, 'C')], next(-2))
      out = setSlot(out, ctx, [idOf(out, 'D'), idOf(out, 'E')], day())
      out = setSlot(out, ctx, [idOf(out, 'F'), idOf(out, 'G')], `${day()}T23`)
      return boomerang(out, ctx, [idOf(out, 'H'), idOf(out, 'I')], next(3), day())
    })
    usePad.setState({ past: [], future: [] })
  })
  afterEach(() => setSortMode(false))

  it('puts a late line last in Leftovers, with its day, and Back puts it back', async () => {
    const { cmdSortBegin } = await import('./sort')
    cmdSortBegin({ kind: 'day', section: 'stale' })
    setSortMode(true)
    let session = sortSessionStart()
    const was = names(session.queue)
    expect([...was].sort()).toEqual(['A', 'B', 'C'])
    const first = session.queue[0]!
    const slot = all()[first]!.slot
    session = sortSessionSend(session, 'cycle')
    expect(names(sortQueue())).toEqual([...was.slice(1), was[0]])
    expect(all()[first]!.slot).toBe(slot)
    // It comes round again after the others.
    expect(names(session.queue)).toEqual([...was, was[0]])
    session = sortSessionBack(session)
    expect(names(sortQueue())).toEqual(was)
  })

  it('puts one of the day\'s own last of those, and a line with an hour last of its hour', async () => {
    const { cmdSortBegin, cmdSortClose } = await import('./sort')
    cmdSortBegin({ kind: 'day' })
    setSortMode(true)
    expect(names(sortQueue()).slice(0, 4)).toEqual(['D', 'E', 'F', 'G'])
    sortSessionSend(sortSessionStart(), 'cycle')
    expect(names(sortQueue()).slice(0, 4)).toEqual(['E', 'D', 'F', 'G'])
    expect(all()[id('D')]!.slot).toBe(day())
    cmdSortClose()
    cmdSortBegin({ kind: 'day', section: 'scheduled' })
    setSortMode(true)
    sortSessionSend(sortSessionStart(), 'cycle')
    expect(names(sortQueue())).toEqual(['G', 'F'])
    expect(all()[id('F')]!.slot).toBe(`${day()}T23`)
  })

  it('puts a reminder last of its day in Remind, and a line last in a pad\'s section', async () => {
    const { cmdSortBegin, cmdSortClose } = await import('./sort')
    cmdSortBegin({ kind: 'later', group: next(3) })
    setSortMode(true)
    const was = names(sortQueue())
    expect([...was].sort()).toEqual(['H', 'I'])
    sortSessionSend(sortSessionStart(), 'cycle')
    expect(names(sortQueue())).toEqual([was[1], was[0]])
    cmdSortClose()
    cmdSortBegin({ kind: 'pad', section: 'timed' })
    setSortMode(true)
    expect(names(sortQueue())).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G'])
    sortSessionSend(sortSessionStart(), 'cycle')
    expect(names(sortQueue())).toEqual(['B', 'C', 'D', 'E', 'F', 'G', 'A'])
  })
})

describe('Take 5', () => {
  const names = (ids: readonly string[]) => ids.map((i) => all()[i]!.text)
  // A random source that always draws the first line left.
  const first = () => 0
  beforeEach(async () => {
    resetStore('A\nFolder\n  B\n  Deeper\n    C\n    D\n  E\n# Head\nF\n  F1\nG\n\nH')
    await loadPad()
    await loadBoomerangDistance()
  })
  afterEach(() => {
    setSortMode(false)
    stopBoomerangTimer()
  })

  it('what can be taken is the open lines with nothing left to take under them, however deep', async () => {
    const { takeable } = await import('./sort')
    expect(names(takeable())).toEqual(['A', 'B', 'C', 'D', 'E', 'F1', 'G', 'H'])
    // A line whose sub items are all done is an item itself; a done line's are not taken.
    const { applyAll } = await import('./store')
    const { setDone, setSlot } = await import('@hissypad/core')
    applyAll((rows, ctx) => setDone(rows, ctx, [idOf(rows, 'F1'), idOf(rows, 'Deeper')], true))
    expect(names(takeable())).toEqual(['A', 'B', 'E', 'F', 'G', 'H'])
    // A line with a day is sorted already, with what is under it; a pinned one stays put.
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'Folder')], dayNow().day))
    usePad.setState({ all: { ...all(), [id('G')]: { ...all()[id('G')]!, pinned: true } } })
    openPad(null)
    expect(names(takeable())).toEqual(['A', 'F', 'H'])
  })

  it('draws without repeats, and all of them when there are fewer', async () => {
    const { takeSome } = await import('./sort')
    expect(takeSome(['a', 'b', 'c'], 5, first)).toEqual(['a', 'b', 'c'])
    expect(takeSome(['a', 'b', 'c', 'd'], 2, () => 0.99)).toEqual(['d', 'c'])
    const drawn = takeSome(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 5)
    expect(new Set(drawn).size).toBe(5)
  })

  it('Sort deals the five taken, a line under another included, and Back takes one back', async () => {
    const { cmdTake, setSortOpener, sortScopeName } = await import('./sort')
    let opened = 0
    setSortOpener(() => { opened++; setSortMode(true) })
    expect(cmdTake(first)).toBe(5)
    expect(opened).toBe(1)
    expect(sortScopeName()).toBe('Inbox, Take 5')
    let session = sortSessionStart()
    expect(names(session.queue)).toEqual(['A', 'B', 'C', 'D', 'E'])
    session = sortSessionSend(session, 'skip')
    // B is under Folder: it is the card, and right gives it to today where it is.
    expect(sortSessionCard(session).id).toBe(id('B'))
    session = sortSessionSend(session, 'right')
    expect(all()[id('B')]!.slot).toBe(dayNow().day)
    expect(all()[id('B')]!.parentId).toBe(id('Folder'))
    // Up crosses C out, Archive takes D out of the pad.
    session = sortSessionSend(session, 'up')
    expect(all()[id('C')]!.done).toBe(true)
    const d = id('D')
    session = sortSessionSend(session, 'archive')
    expect(all()[d]!.deletedAt).not.toBeNull()
    session = sortSessionBack(session)
    expect(all()[d]!.deletedAt).toBeNull()
    expect(sortSessionCard(session).id).toBe(d)
    session = sortSessionSend(session, 'skip')
    expect(sortSessionCard(session).id).toBe(id('E'))
    expect(sortSessionProgress(session)).toEqual({ at: 5, total: 5, left: 1 })
    setSortOpener(null)
  })

  it('cycles a taken line to the bottom of the lines it is under', async () => {
    const { cmdTake, setSortOpener } = await import('./sort')
    setSortOpener(() => setSortMode(true))
    cmdTake(() => 0.2) // B first: the second of eight
    const session = sortSessionStart()
    expect(sortSessionCard(session).id).toBe(id('B'))
    sortSessionSend(session, 'cycle')
    const kids = Object.values(all()).filter((r) => r.parentId === id('Folder')).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.text)
    expect(kids).toEqual(['Deeper', 'E', 'B'])
    setSortOpener(null)
  })

  it('taking again while Sort is up deals another five, and closing Sort forgets them', async () => {
    const { cmdTake, cmdSortClose, setSortOpener, sortScopeName } = await import('./sort')
    setSortOpener(() => setSortMode(true))
    cmdTake(first)
    cmdSortSend(id('A'), 'up')
    expect(cmdTake(first)).toBe(5)
    expect(names(sortSessionStart().queue)).toEqual(['B', 'C', 'D', 'E', 'F1'])
    cmdSortClose()
    expect(sortScopeName()).toBe('Inbox')
    expect(names(sortQueue())).toEqual(['Folder', 'Head', 'F', 'G', 'H'])
    setSortOpener(null)
  })
})

describe("a card's sub items", () => {
  const names = (ids: readonly string[]) => ids.map((i) => all()[i]!.text)
  beforeEach(async () => {
    reset('A\nB\n  B1\n  B2\n    B2a\n    B2b\n  B3\nC')
    await loadPad()
    await loadBoomerangDistance()
    setSortMode(true)
  })
  afterEach(() => { setSortMode(false); stopBoomerangTimer() })

  it('counts the lines under a card that there are to sort', async () => {
    const { sortSubCount, sortableUnder } = await import('./sort')
    expect(sortSubCount(id('A'))).toBe(0)
    expect(sortSubCount(id('B'))).toBe(3)
    expect(sortSubCount(null)).toBe(0)
    // One crossed out and one given to today are sorted already.
    cmdSortSend(id('B1'), 'up')
    cmdSortSend(id('B3'), 'right')
    expect(names(sortableUnder(all(), id('B')))).toEqual(['B2'])
  })

  it('steps into the card, deals what is under it and comes back to the card', async () => {
    const { sortSessionInto, sortSessionOut, sortScopeName, sortOuterName } = await import('./sort')
    let session = sortSessionStart()
    // A has nothing under it: there is nothing to step into.
    expect(sortSessionInto(session)).toBe(session)
    session = sortSessionSend(session, 'skip')
    expect(sortOuterName()).toBeNull()
    session = sortSessionInto(session)
    expect(names(session.queue)).toEqual(['B1', 'B2', 'B3'])
    expect(sortScopeName()).toBe('B')
    expect(sortOuterName()).toBe('Inbox')
    // Up crosses B1 out where it is; right gives B2 to today, under B still.
    session = sortSessionSend(session, 'up')
    expect(all()[id('B1')]!.done).toBe(true)
    expect(sortSessionCard(session).id).toBe(id('B2'))
    session = sortSessionSend(session, 'right')
    expect(all()[id('B2')]).toMatchObject({ slot: today(), parentId: id('B') })
    // Back takes B2 back, in the sub items' own session.
    session = sortSessionBack(session)
    expect(all()[id('B2')]!.slot).toBeNull()
    expect(sortSessionCard(session).id).toBe(id('B2'))
    expect(sortSessionProgress(session)).toEqual({ at: 2, total: 3, left: 2 })
    // The way out: the pad's session as it was, on B.
    session = sortSessionOut(session)
    expect(sortScopeName()).toBe('Inbox')
    expect(sortSessionCard(session).id).toBe(id('B'))
    expect(session.sent.map((s) => s.dir)).toEqual(['skip'])
    expect(sortSessionOut(session)).toBe(session)
  })

  it('steps into a sub item in turn, and cycles one to the bottom of the lines it is under', async () => {
    const { sortSessionInto, sortSessionOut, sortOuterName } = await import('./sort')
    let session = sortSessionInto(sortSessionSend(sortSessionStart(), 'skip'))
    session = sortSessionSend(session, 'cycle')
    const under = (text: string) => Object.values(all()).filter((r) => r.parentId === id(text) && r.deletedAt === null).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.text)
    expect(under('B')).toEqual(['B2', 'B3', 'B1'])
    expect(names(session.queue)).toEqual(['B1', 'B2', 'B3', 'B1'])
    session = sortSessionInto(session)
    expect(names(session.queue)).toEqual(['B2a', 'B2b'])
    expect(sortOuterName()).toBe('B')
    const b2a = id('B2a')
    session = sortSessionSend(session, 'archive')
    expect(all()[b2a]!.deletedAt).not.toBeNull()
    session = sortSessionOut(session)
    expect(sortSessionCard(session).id).toBe(id('B2'))
    session = sortSessionOut(session)
    expect(sortSessionCard(session).id).toBe(id('B'))
    expect(session.outer).toBeUndefined()
  })

  it('steps in from today\'s lines, and closing Sort goes back to Today', async () => {
    const { cmdSortBegin, cmdSortClose, sortSessionInto, setSortOpener } = await import('./sort')
    setSortMode(false)
    cmdSortSend(id('B'), 'right')
    setSortOpener(() => setSortMode(true))
    cmdSortBegin({ kind: 'day' })
    let session = sortSessionStart()
    expect(names(session.queue)).toEqual(['B'])
    session = sortSessionInto(session)
    expect(names(session.queue)).toEqual(['B1', 'B2', 'B3'])
    cmdSortClose()
    expect(todayShown()).toBe(true)
    setSortOpener(null)
  })
})

describe('the Sort view', () => {
  const names = (ids: readonly string[]) => ids.map((i) => all()[i]!.text)
  const first = () => 0
  let work = ''
  let home = ''
  // Lines put in a pad, top to bottom; "Parent>Child" is a line under another.
  async function fill(padId: string, lines: string[]) {
    const { applyAll } = await import('./store')
    const { insertAt, buildIndex, childrenOf } = await import('@hissypad/core')
    applyAll((rows, ctx) => {
      let out = rows
      for (const line of lines) {
        const [parent, child] = line.split('>')
        const parentId = child ? idOf(out, parent!) : padId
        const last = childrenOf(buildIndex(out), parentId).at(-1)
        out = insertAt(out, ctx, { parentId, afterId: last?.id ?? null }, child ?? parent!).rows
      }
      return out
    })
  }
  beforeEach(async () => {
    resetStore('A\nB')
    await loadPad()
    await loadBoomerangDistance()
    work = cmdNewPad('Work')!
    home = cmdNewPad('Home')!
    await fill(work, ['W1', 'Folder', 'Folder>W2', 'Folder>W3'])
    await fill(home, ['H1'])
    openPad(null)
    const { setSortSource } = await import('./sort')
    setSortSource({ pads: null, random: false })
  })
  afterEach(() => {
    setSortMode(false)
    stopBoomerangTimer()
  })

  it('deals every pad in order, pad after pad, as each pad\'s own Sort would', async () => {
    const { cmdSortMix, setSortOpener, sortScopeName, sortMixing } = await import('./sort')
    let opened = 0
    setSortOpener(() => { opened++; setSortMode(true) })
    expect(cmdSortMix()).toBe(5)
    expect(opened).toBe(1)
    expect(sortMixing()).toBe(true)
    expect(sortScopeName()).toBe('Everywhere')
    expect(names(sortSessionStart().queue)).toEqual(['A', 'B', 'W1', 'Folder', 'H1'])
    setSortOpener(null)
  })

  it('deals only the pads picked, and says which', async () => {
    const { cmdSortSource, toggleSourcePad, useSortSource, sortScopeName, sortSourceName, SOURCE_INBOX, loadSortTargets } = await import('./sort')
    setSortMode(true)
    expect(cmdSortSource(toggleSourcePad(useSortSource.getState(), work))).toBe(2)
    expect(sortScopeName()).toBe('Work')
    expect(names(sortSessionStart().queue)).toEqual(['W1', 'Folder'])
    cmdSortSource(toggleSourcePad(useSortSource.getState(), SOURCE_INBOX))
    expect(sortSourceName()).toBe('Inbox and Work')
    expect(names(sortSessionStart().queue)).toEqual(['A', 'B', 'W1', 'Folder'])
    // Kept for the device: read back as it was set.
    expect(await loadSortTargets()).toBe(false)
    useSortSource.setState({ pads: null, random: false }, true)
    expect(await loadSortTargets()).toBe(true)
    expect(useSortSource.getState().pads).toEqual([work, SOURCE_INBOX])
    // The last pad unticked is everywhere again, and so is a source whose pads are gone.
    expect(toggleSourcePad({ pads: [work], random: false }, work).pads).toBeNull()
    expect(sortSourceName(all(), { pads: ['gone'], random: false })).toBe('Everywhere')
  })

  it('at random deals what can be taken of the pads, the lines in folders too, each once', async () => {
    const { cmdSortSource, sortScopeName, sortCardUnder } = await import('./sort')
    setSortMode(true)
    expect(cmdSortSource({ pads: null, random: true }, first)).toBe(6)
    expect(sortScopeName()).toBe('Everywhere, random')
    let session = sortSessionStart()
    expect(names(session.queue)).toEqual(['A', 'B', 'W1', 'W2', 'W3', 'H1'])
    // Another draw is another order of the same lines.
    cmdSortSource(undefined, () => 0.99)
    session = sortSessionStart()
    expect(names(session.queue)).toEqual(['H1', 'W3', 'W2', 'W1', 'B', 'A'])
    cmdSortSource({ pads: [work], random: true }, first)
    session = sortSessionStart()
    expect(names(session.queue)).toEqual(['W1', 'W2', 'W3'])
    // A card says its pad, and what it is under.
    expect(sortCardUnder(id('W1'))).toBe('Work')
    expect(sortCardUnder(id('W2'))).toBe('Work › Folder')
  })

  it('sends a card of any pad where it is, and Back takes it back', async () => {
    const { cmdSortSource } = await import('./sort')
    setSortMode(true)
    cmdSortSource({ pads: [work, home], random: true }, first)
    let session = sortSessionStart()
    // Right gives W1 to today in its pad; up crosses W2 out under its folder.
    session = sortSessionSend(session, 'right')
    expect(all()[id('W1')]).toMatchObject({ slot: dayNow().day, parentId: work })
    session = sortSessionSend(session, 'up')
    expect(all()[id('W2')]).toMatchObject({ done: true, parentId: id('Folder') })
    session = sortSessionBack(session)
    expect(all()[id('W2')]!.done).toBe(false)
    expect(sortSessionCard(session).id).toBe(id('W2'))
    // Cycle puts it last of the lines it is under, and it comes round again.
    session = sortSessionSend(session, 'cycle')
    const kids = Object.values(all()).filter((r) => r.parentId === id('Folder')).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.text)
    expect(kids).toEqual(['W3', 'W2'])
    expect(names(session.queue.slice(session.pos))).toEqual(['W3', 'H1', 'W2'])
    expect(sortSessionProgress(session)).toEqual({ at: 2, total: 4, left: 3 })
  })

  it('closing it leaves Sort as a pad\'s again', async () => {
    const { cmdSortMix, cmdSortClose, setSortOpener, sortMixing, sortScopeName } = await import('./sort')
    setSortOpener(() => setSortMode(true))
    cmdSortMix()
    cmdSortClose()
    expect(sortMixing()).toBe(false)
    expect(sortScopeName()).toBe('Inbox')
    setSortOpener(null)
  })
})
