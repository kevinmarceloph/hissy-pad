// The floating + dropped in Today or in Later (Kevin, 2026-12-11): the new line takes the
// when of the line before it, or, dropped under a section's heading, that section's when.
// It is the Inbox's either way: a new line has no pad.
import { beforeEach, describe, expect, it } from 'vitest'
import { boomerang, idOf, nightKey, setSlot, slotKey, NOW } from '@hissypad/core'

import { resetStore } from './testing'
import { applyAll, cmdFoldLater, cmdFoldSection, dayNow, loadPad, openLater, openPad, openToday, sectionTop, setFoldSaver, usePad } from './store'
import { cmdAddAt, cmdAddAtTop, cmdInvertOrder, cmdSetText } from './commands'
import { stopEditing, visibleIds } from './selection'
import { undo } from './history'
import { cmdMoveTo, cmdNewPad } from './pads'
import { clearSelection, select } from './selection'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)
const seen = () => visibleIds().map((i) => usePad.getState().rows[i]!.text || '_').join(' ')
// Drop the + after a line (null: at the very top), or under a heading, and type a word in.
const drop = (after: string | null, text: string, into?: Parameters<typeof cmdAddAt>[1]) => {
  const made = cmdAddAt({ parentId: null, afterId: after === null ? null : id(after) }, into)
  cmdSetText(made, text)
  stopEditing()
  return all()[made]!
}
const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T12:00:00`)
  t.setDate(t.getDate() + n)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
const D1 = '2099-12-01'
const D2 = '2099-12-05'

describe('the + dropped in Today', () => {
  let day = ''
  let late = ''
  // A and B are the day's, H9 and H9b at nine, H14 at two (in a pad of its own), N tonight,
  // L left over from yesterday, E has no day.
  beforeEach(async () => {
    resetStore('A\nB\nH9\nH9b\nH14\nN\nL\nE')
    await loadPad()
    setFoldSaver(null)
    day = dayNow().day
    late = addDays(day, -1)
    select([id('H14')], id('H14'))
    const work = cmdNewPad('Work')
    openPad(null)
    select([id('H14')], id('H14'))
    cmdMoveTo({ padId: work, subId: null })
    clearSelection()
    applyAll((rows, ctx) => {
      let out = setSlot(rows, ctx, [idOf(rows, 'A'), idOf(rows, 'B')], day)
      out = setSlot(out, ctx, [idOf(out, 'H9'), idOf(out, 'H9b')], slotKey(day, 9))
      out = setSlot(out, ctx, [idOf(out, 'H14')], slotKey(day, 14))
      out = setSlot(out, ctx, [idOf(out, 'N')], nightKey(day))
      return setSlot(out, ctx, [idOf(out, 'L')], late)
    })
    usePad.setState({ past: [], future: [], folded: [] })
    openToday()
  })

  it('starts as its own lines, the hours, the night, the leftovers', () => {
    expect(seen()).toBe('A B H9 H9b H14 N L')
  })

  // More > Invert order: lines trade places within their section only, so none gets another
  // line's day, hour or night.
  it('Invert order keeps each line in its section, with its own when', () => {
    const slots = () => ['A', 'B', 'H9', 'H9b', 'H14', 'N', 'L'].map((t) => all()[id(t)]!.slot)
    const before = slots()
    const picked = ['A', 'B', 'H9', 'N'].map(id)
    select(picked, picked[0]!)
    expect(cmdInvertOrder()).toBe(true)
    expect(seen()).toBe('B A H9 H9b H14 N L')
    expect(slots()).toEqual(before)
    undo()
    expect(seen()).toBe('A B H9 H9b H14 N L')
  })

  it('after a line of the day it is the day\'s, with no hour', () => {
    const made = drop('A', 'X')
    expect(made).toMatchObject({ slot: day, parentId: null, due: null })
    expect(seen()).toBe('A X B H9 H9b H14 N L')
  })

  it('after a line with an hour it takes that hour, and is a line of the Inbox whatever pad that line is in', () => {
    expect(all()[id('H14')]!.parentId).not.toBeNull()
    const made = drop('H14', 'X')
    expect(made).toMatchObject({ slot: slotKey(day, 14), parentId: null })
    expect(seen()).toBe('A B H9 H9b H14 X N L')
    const mid = drop('H9', 'Y')
    expect(mid.slot).toBe(slotKey(day, 9))
    expect(seen()).toBe('A B H9 Y H9b H14 X N L')
  })

  it('after a line of the night it is tonight\'s, and after a leftover it is left over from the same day', () => {
    expect(drop('N', 'X').slot).toBe(nightKey(day))
    expect(drop('L', 'Y').slot).toBe(late)
    expect(seen()).toBe('A B H9 H9b H14 N X L Y')
  })

  it('at the end of the day\'s own lines, over the Hourly Items heading, it is the day\'s', () => {
    expect(drop('B', 'X').slot).toBe(day)
    expect(seen()).toBe('A B X H9 H9b H14 N L')
  })

  it('under the Hourly Items heading it takes the first hour there, and is the first line of it', () => {
    const made = drop('B', 'X', { section: 'scheduled' })
    expect(made).toMatchObject({ slot: slotKey(day, 9), parentId: null })
    expect(seen()).toBe('A B X H9 H9b H14 N L')
    // One more: it goes over the last one.
    expect(drop('B', 'Y', { section: 'scheduled' }).slot).toBe(slotKey(day, 9))
    expect(seen()).toBe('A B Y X H9 H9b H14 N L')
  })

  it('under Tonight it is tonight\'s, under Leftovers a leftover, each at the section\'s top', () => {
    expect(drop('H14', 'X', { section: 'tonight' }).slot).toBe(nightKey(day))
    expect(drop('N', 'Y', { section: 'stale' }).slot).toBe(late)
    expect(seen()).toBe('A B H9 H9b H14 X N Y L')
  })

  it('under a folded section\'s heading the line joins it all the same, and is on screen while it is typed in', () => {
    cmdFoldSection('scheduled', true)
    cmdFoldSection('tonight', true)
    expect(seen()).toBe('A B L')
    // (The spot the drag found is after B: the section's top is where it goes.)
    const made = cmdAddAt({ parentId: null, afterId: id('B') }, { section: 'tonight' })
    expect(seen()).toBe('A B _ L')
    cmdSetText(made, 'X')
    stopEditing()
    expect(all()[made]!.slot).toBe(nightKey(day))
    expect(seen()).toBe('A B L')
    cmdFoldSection('tonight', false)
    cmdFoldSection('scheduled', false)
    expect(seen()).toBe('A B H9 H9b H14 X N L')
  })

  it('one undo takes the line away', () => {
    cmdAddAt({ parentId: null, afterId: id('B') }, { section: 'tonight' })
    stopEditing()
    expect(seen()).toBe('A B H9 H9b H14 N L')
    drop('H14', 'X', { section: 'tonight' })
    undo()
    undo()
    expect(seen()).toBe('A B H9 H9b H14 N L')
  })

  it('a heading the day does not have is no place: the line goes where the drag found', () => {
    expect(sectionTop({ section: 'upcoming' })).toBeNull()
    expect(drop('A', 'X', { section: 'upcoming' }).slot).toBe(day)
  })
})

describe('the + dropped in Later', () => {
  let day = ''
  let tomorrow = ''
  // F is given to tomorrow (Future's); R is a reminder that came (Now); A and B wait
  // for D1, C for D2 (Remind's); E is plain. The tests start on Remind.
  beforeEach(async () => {
    resetStore('F\nR\nA\nB\nC\nE')
    await loadPad()
    day = dayNow().day
    tomorrow = addDays(day, 1)
    applyAll((rows, ctx) => {
      let out = setSlot(rows, ctx, [idOf(rows, 'F')], tomorrow)
      out = boomerang(out, ctx, [idOf(out, 'R')], day, day)
      out = boomerang(out, ctx, [idOf(out, 'C')], D2, day)
      out = boomerang(out, ctx, [idOf(out, 'A')], D1, day)
      return boomerang(out, ctx, [idOf(out, 'B')], D1, day)
    })
    usePad.setState({ past: [], future: [], laterTurned: [] })
    openLater()
  })

  it('starts as Now, and each day ahead folded; the later days are Future\'s', () => {
    expect(seen()).toBe('R')
    cmdFoldLater(D1, false)
    cmdFoldLater(D2, false)
    expect(seen()).toBe('R A B C')
    openLater('future')
    expect(seen()).toBe('F')
  })

  it('after a line of a day\'s group it is a reminder for that day', () => {
    cmdFoldLater(D1, false)
    const made = drop('A', 'X')
    expect(made).toMatchObject({ due: D1, parentId: null, slot: null })
    expect(seen()).toBe('R A X B')
  })

  it('in Future, after a line given to a later day it is given to that day; a tap on the + is a line for tomorrow', () => {
    openLater('future')
    expect(drop('F', 'X')).toMatchObject({ slot: tomorrow, due: null })
    expect(seen()).toBe('F X')
    const made = cmdAddAtTop()
    cmdSetText(made, 'Y')
    stopEditing()
    expect(all()[made]!).toMatchObject({ slot: tomorrow, due: null, parentId: null })
    expect(seen()).toContain('Y')
    openLater()
    expect(seen()).toBe('R')
  })

  it('under a group\'s heading it is a reminder for the group\'s day, first in it', () => {
    cmdFoldLater(D1, false)
    cmdFoldLater(D2, false)
    expect(drop('R', 'X', { section: 'away', group: D1 }).due).toBe(D1)
    expect(drop('B', 'Y', { section: 'away', group: D2 }).due).toBe(D2)
    expect(drop('R', 'Z', { section: 'away', group: NOW }).due).toBe(day)
    expect(seen()).toBe('Z R X A B Y C')
  })

  it('under a folded group\'s heading it joins the group, which stays folded', () => {
    const made = cmdAddAt({ parentId: null, afterId: id('R') }, { section: 'away', group: D2 })
    expect(seen()).toBe('R _')
    cmdSetText(made, 'X')
    stopEditing()
    expect(all()[made]!).toMatchObject({ due: D2, parentId: null })
    expect(seen()).toBe('R')
    cmdFoldLater(D1, false)
    cmdFoldLater(D2, false)
    expect(seen()).toBe('R A B X C')
  })

  it('a tap on the + is a reminder for now, at the top of Now, with a Now or without', () => {
    const made = cmdAddAtTop()
    cmdSetText(made, 'X')
    stopEditing()
    expect(all()[made]!).toMatchObject({ due: day, parentId: null })
    expect(seen()).toBe('X R')
    applyAll((rows, ctx) => boomerang(rows, ctx, [idOf(rows, 'X'), idOf(rows, 'R')], D1, day))
    expect(seen()).toBe('')
    const next = cmdAddAtTop()
    cmdSetText(next, 'Y')
    stopEditing()
    expect(all()[next]!.due).toBe(day)
    expect(seen()).toBe('Y')
  })
})
