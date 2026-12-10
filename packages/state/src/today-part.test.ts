// Today in the store: a view of every line given to the day, from every pad (a pad of its
// own until 2026-11-29), and its two parts as Hours opens them.
import { beforeEach, describe, expect, it } from 'vitest'
import { dayKey, idOf, insertAt, setSlot, shape, slotKey, togglePinned, unscheduledCount } from '@hissypad/core'
import { isPadItemOpen, cmdNewPad, padList } from './pads'

import { resetStore, tableShape } from './testing'
import { apply, applyAll, closePart, dayNow, lastOwn, loadPad, openPad, openPart, openSlot, openToday, shownSlot, todayShown, usePad, zoomTo } from './store'
import { undo } from './history'
import { cmdAppendAtEnd, cmdEnter, cmdSetText, cmdToggleDone } from './commands'
import { cmdSetSlot } from './hours'
import { edit, select } from './selection'

const all = () => usePad.getState().all
const view = () => shape(usePad.getState().rows)
const id = (text: string) => idOf(all(), text)
// The day Hours is in (the calendar's here: the day start is midnight), and two of its hours.
const day = () => dayNow().day
const key = () => dayKey(day(), dayNow().start)
// What the Today screen asks for: the day and nothing after it.
const shown = () => dayKey(day(), dayNow().start, 'today')
const H9 = () => slotKey(day(), 9)
const H14 = () => slotKey(day(), 14)
let work = ''

// The Inbox holds P (pinned), A and T. The pad Work holds U, M and N.
// Given to today with no hour: P, T and U. With an hour today: N (9am) and M (2pm). A has no day.
beforeEach(async () => {
  resetStore('A\nP\nT')
  await loadPad()
  // Pinned as the pad does it, in the Inbox, while the Inbox still shows it: once it is
  // given to the day it is Today's to show.
  apply((rows, ctx) => togglePinned(rows, ctx, [idOf(rows, 'P')]))
  work = cmdNewPad('Work')
  applyAll((rows, ctx) => {
    let out = rows
    // After the blank line a new pad starts with.
    let after: string | null = Object.values(rows).find((r) => r.parentId === work)?.id ?? null
    for (const text of ['U', 'M', 'N']) {
      const made = insertAt(out, ctx, { parentId: work, afterId: after }, text)
      out = made.rows
      after = made.newId
    }
    out = setSlot(out, ctx, [idOf(out, 'M')], H14())
    out = setSlot(out, ctx, [idOf(out, 'N')], H9())
    return setSlot(out, ctx, [idOf(out, 'P'), idOf(out, 'T'), idOf(out, 'U')], day())
  })
  openPad(null)
  usePad.setState({ past: [], future: [] })
})

describe('Today as a view of the store', () => {
  it('shows the lines given to the day from every pad: its own first, in pad order, then the ones with an hour, earliest first', () => {
    expect(tableShape()).toBe('^P\nA\nT\n@Work\n  \n  U\n  M\n  N')
    openPad(work)
    openToday()
    expect(view()).toBe('^P\nT\nU\nN\nM')
    expect(todayShown()).toBe(true)
    expect(usePad.getState().dayId).toBe(shown())
    expect(usePad.getState().partId).toBeNull()
    expect(shownSlot()).toBe(shown())
    // The pad that was open stays the one under it.
    expect(usePad.getState().padId).toBe(work)
    const [today, inbox] = padList(all())
    expect(isPadItemOpen(today!)).toBe(true)
    expect(isPadItemOpen(inbox!)).toBe(false)
    // The last of its own lines: the end of the day, above the ones with an hour.
    expect(lastOwn(usePad.getState().rows)?.text).toBe('U')
  })

  it('a line typed after one of its own lines is a line of the Inbox, drawn right after that one, given to the day', () => {
    openToday()
    const type = (afterId: string | null, text: string) => {
      let made = ''
      apply((rows, ctx) => {
        const res = insertAt(rows, ctx, { parentId: null, afterId }, text)
        made = res.newId
        return res.rows
      })
      return made
    }
    // After T: a line of the Inbox, at its top (under the pin), drawn right after T in the day.
    const v = type(id('T'), 'V')
    expect(all()[v]).toMatchObject({ slot: day(), parentId: null })
    expect(tableShape()).toBe('^P\nV\nA\nT\n@Work\n  \n  U\n  M\n  N')
    expect(view()).toBe('^P\nT\nV\nU\nN\nM')
    // At the end of its own lines, after U, a line of Work: the Inbox's too, drawn right after U.
    expect(lastOwn(usePad.getState().rows)?.text).toBe('U')
    const w = type(lastOwn(usePad.getState().rows)!.id, 'W')
    expect(all()[w]).toMatchObject({ slot: day(), parentId: null })
    expect(tableShape()).toBe('^P\nW\nV\nA\nT\n@Work\n  \n  U\n  M\n  N')
    expect(view()).toBe('^P\nT\nV\nU\nW\nN\nM')
    // Above every line of the day: before the first one, in its pad. The pin stays first there.
    const first = type(null, 'First')
    expect(all()[first]).toMatchObject({ slot: day(), parentId: null })
    expect(view().split('\n').slice(0, 2).sort()).toEqual(['First', '^P'])
    // Two undos take the last two back.
    undo()
    undo()
    expect(view()).toBe('^P\nT\nV\nU\nN\nM')
  })

  it('a line added at the end of the day is given to the day with no hour, and stays above the ones with an hour', () => {
    openToday()
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    cmdSetText(made, 'V')
    // After U, the last of its own lines; it has no pad, so it is the Inbox's.
    expect(all()[made]).toMatchObject({ slot: day(), parentId: null, deletedAt: null })
    expect(view()).toBe('^P\nT\nU\nV\nN\nM')
  })

  it('a line typed into an empty day goes to the top of the Inbox, under its pins, whichever pad is under the view', () => {
    applyAll((rows, ctx) => setSlot(rows, ctx, ['P', 'T', 'U', 'M', 'N'].map((t) => idOf(rows, t)), null))
    openPad(work)
    openToday()
    expect(view()).toBe('')
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    cmdSetText(made, 'V')
    expect(all()[made]).toMatchObject({ parentId: null, slot: day() })
    expect(tableShape()).toBe('^P\nV\nA\nT\n@Work\n  \n  U\n  M\n  N')
    expect(view()).toBe('V')
  })

  it('a line made after one with an hour shares that hour, and is the Inbox\'s', () => {
    openToday()
    edit(id('N'), 'end')
    cmdEnter(id('N'), 1)
    const made = usePad.getState().editing!.id
    cmdSetText(made, 'N2')
    expect(all()[made]).toMatchObject({ parentId: null, slot: H9() })
    expect(view()).toBe('^P\nT\nU\nN\nN2\nM')
    expect(tableShape()).toBe('^P\nN2\nA\nT\n@Work\n  \n  U\n  M\n  N')
  })

  it('edits a line where it lives, and one undo takes the edit back', () => {
    openToday()
    cmdSetText(id('U'), 'You')
    expect(view()).toBe('^P\nT\nYou\nN\nM')
    expect(all()[id('You')]).toMatchObject({ parentId: work, slot: day() })
    expect(tableShape()).toBe('^P\nA\nT\n@Work\n  \n  You\n  M\n  N')
    expect(usePad.getState().past).toHaveLength(1)
    undo()
    expect(view()).toBe('^P\nT\nU\nN\nM')
    expect(tableShape()).toBe('^P\nA\nT\n@Work\n  \n  U\n  M\n  N')
    expect(todayShown()).toBe(true)
  })

  it('keeps a line that is crossed out, and lets go of one taken out of the day', () => {
    openToday()
    select([id('T')], id('T'))
    cmdToggleDone()
    expect(view()).toBe('^P\n~T\nU\nN\nM')
    expect(all()[id('T')]).toMatchObject({ done: true, slot: day(), parentId: null })
    expect(cmdSetSlot(null, [id('T')])).toBe(1)
    expect(view()).toBe('^P\nU\nN\nM')
    // It is still in its pad, crossed out, with no day.
    expect(all()[id('T')]).toMatchObject({ done: true, slot: null, parentId: null, deletedAt: null })
    cmdSetSlot(null, [id('N')])
    expect(view()).toBe('^P\nU\nM')
    undo()
    expect(view()).toBe('^P\nU\nN\nM')
  })

  it('moves a line among the ones with an hour when it gets one, and back when it loses it', () => {
    openToday()
    cmdSetSlot(H14(), [id('T')])
    // Lines in the same hour go by pad: the Inbox's first.
    expect(view()).toBe('^P\nU\nN\nT\nM')
    cmdSetSlot(day(), [id('N')])
    expect(view()).toBe('^P\nU\nN\nT\nM')
    expect(lastOwn(usePad.getState().rows)?.text).toBe('N')
  })

  it('counts its own open lines on its tab: not the pins, not the ones with an hour, not the done ones', () => {
    const count = () => padList(all()).find((p) => p.fixed === 'Today')!.count
    expect(count()).toBe(2) // T, U; not the pin P, not N or M
    expect(count()).toBe(unscheduledCount(all(), key()))
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('U')], H9()))
    expect(count()).toBe(1)
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('U')], day()))
    expect(count()).toBe(2)
    // T is crossed out where it is shown: in Today, not in the Inbox.
    openToday()
    select([id('T')], id('T'))
    cmdToggleDone()
    expect(count()).toBe(1)
    // A line given to the day counts, whichever pad it is in.
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('A')], day()))
    expect(count()).toBe(2)
  })

  it('ends when a pad is opened, and stands behind an open hour and a zoom', () => {
    openToday()
    openSlot(H9())
    expect(view()).toBe('N')
    expect(todayShown()).toBe(false)
    expect(shownSlot()).toBe(H9())
    openSlot(null)
    expect(todayShown()).toBe(true)
    expect(view()).toBe('^P\nT\nU\nN\nM')
    zoomTo(id('T'))
    expect(todayShown()).toBe(false)
    expect(shownSlot()).toBeNull()
    zoomTo(null)
    expect(todayShown()).toBe(true)
    openPad(null)
    expect(todayShown()).toBe(false)
    expect(usePad.getState().dayId).toBeNull()
    // The Inbox shows what has no day first: P and T, Today's, are in its bottom section.
    expect(view()).toBe('A\n^P\nT')
  })
})

describe('Today\'s two parts as views of the store', () => {
  it('shows the day\'s own lines, pins included, or its lines with an hour in hour order', () => {
    openPart('own')
    expect(view()).toBe('^P\nT\nU')
    expect(usePad.getState()).toMatchObject({ partId: 'own', dayId: dayKey(day(), dayNow().start, 'own') })
    // A part is not the Today tab.
    expect(todayShown()).toBe(false)
    openPart('scheduled')
    expect(view()).toBe('N\nM')
    expect(usePad.getState()).toMatchObject({ partId: 'scheduled', dayId: dayKey(day(), dayNow().start, 'scheduled') })
    // The pad open in the Pads tab is left as it was, and is back when the part closes.
    expect(usePad.getState().padId).toBeNull()
    closePart()
    // The Inbox, the lines given to the day last.
    expect(view()).toBe('A\n^P\nT')
    expect(usePad.getState()).toMatchObject({ partId: null, dayId: null })
  })

  it('closes back to the whole day when the Today tab was under it', () => {
    openToday()
    openPart('scheduled')
    expect(view()).toBe('N\nM')
    closePart()
    expect(todayShown()).toBe(true)
    expect(usePad.getState()).toMatchObject({ partId: null, dayId: shown() })
    expect(view()).toBe('^P\nT\nU\nN\nM')
    // And to the pad once a pad was opened.
    openPad(work)
    openPart('own')
    closePart()
    expect(usePad.getState().dayId).toBeNull()
    expect(view()).toBe('\nU\nM\nN')
  })

  it('counts the lines waiting for an hour: not the pins, not the done ones', () => {
    expect(unscheduledCount(all(), key())).toBe(2)
    expect(unscheduledCount(all(), dayKey(day(), dayNow().start, 'scheduled'))).toBe(2)
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('U')], H9()))
    expect(unscheduledCount(all(), key())).toBe(1)
  })

  it('a new line at the end of its own lines is given to the day, with no hour', () => {
    openPart('own')
    cmdAppendAtEnd()
    const made = usePad.getState().editing!.id
    cmdSetText(made, 'V')
    expect(all()[made]).toMatchObject({ slot: day(), parentId: null })
    expect(view()).toBe('^P\nT\nU\nV')
    openPart('scheduled')
    expect(view()).toBe('N\nM')
    undo()
  })

  it('gives a line made in the schedule the hour of the line above it', () => {
    openPart('scheduled')
    edit(id('N'), 'end')
    cmdEnter(id('N'), 1)
    const made = usePad.getState().editing!.id
    cmdSetText(made, 'N2')
    expect(all()[made]).toMatchObject({ parentId: null, slot: H9() })
    expect(view()).toBe('N\nN2\nM')
  })

  it('moves a line to the other part when it gets an hour or loses it', () => {
    openPart('own')
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('T')], H14()))
    expect(view()).toBe('^P\nU')
    openPart('scheduled')
    // Lines in the same hour keep the order of their pads.
    expect(view()).toBe('N\nT\nM')
    applyAll((rows, ctx) => setSlot(rows, ctx, [id('M')], day()))
    expect(view()).toBe('N\nT')
  })

  it('gives way to an open hour and to a pad, and comes back after the hour', () => {
    openPart('own')
    openSlot(H9())
    expect(view()).toBe('N')
    openSlot(null)
    expect(view()).toBe('^P\nT\nU')
    openPad(work)
    expect(usePad.getState().partId).toBeNull()
    expect(usePad.getState().dayId).toBeNull()
  })
})

// A toggle for a day's archived lines, apart from the hours' (Kevin, 2026-12-04; one for both before).
describe('showing and hiding the archived lines of a day', () => {
  it('leaves them out of the view when hidden, still counts them, and brings them back', async () => {
    const { resetStore } = await import('./testing')
    const { loadPad, openToday, setArchivedShown, archivedInView, usePad, dayNow, applyAll } = await import('./store')
    const { remove, setSlot, idOf, shape } = await import('@hissypad/core')
    resetStore('A\nB\n  B1\nC')
    await loadPad()
    const { day } = dayNow()
    const all = () => usePad.getState().all
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B')], day))
    const b = idOf(all(), 'B')
    applyAll((rows, ctx) => remove(rows, ctx, [b]))
    openToday()
    setArchivedShown(true)
    expect(shape(usePad.getState().rows)).toBe('A\nB\n  B1')
    expect(archivedInView()).toBe(2)
    setArchivedShown(false)
    expect(shape(usePad.getState().rows)).toBe('A')
    expect(archivedInView()).toBe(2)
    // Nothing is written: the rows are as they were.
    expect(all()[b]!.deletedAt).not.toBeNull()
    setArchivedShown(true)
    expect(shape(usePad.getState().rows)).toBe('A\nB\n  B1')
  })

  it('is Today\'s own: an hour keeps its archived lines when the day hides its, and the other way', async () => {
    const { resetStore } = await import('./testing')
    const { loadPad, openToday, closeToday, openSlot, closeSlot, setArchivedShown, usePad, dayNow, applyAll } = await import('./store')
    const { remove, setSlot, slotKey, idOf, shape } = await import('@hissypad/core')
    resetStore('A\nB\nC\nD')
    await loadPad()
    const { day } = dayNow()
    const hour = slotKey(day, 15)
    const all = () => usePad.getState().all
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B')], hour))
    applyAll((rows, ctx) => remove(rows, ctx, [idOf(all(), 'B')]))
    const seen = () => shape(usePad.getState().rows)
    openToday()
    expect(seen()).toBe('A\nB')
    setArchivedShown(false)
    expect(seen()).toBe('A')
    expect(usePad.getState()).toMatchObject({ dayArchivedShown: false, archivedShown: true })
    closeToday()
    openSlot(hour)
    expect(seen()).toBe('A\nB')
    setArchivedShown(false)
    expect(seen()).toBe('A')
    closeSlot()
    // Said by name, whatever is on screen.
    setArchivedShown(true, 'day')
    openSlot(hour)
    expect(seen()).toBe('A')
    closeSlot()
    openToday()
    expect(seen()).toBe('A\nB')
    setArchivedShown(true, 'hour')
  })
})
