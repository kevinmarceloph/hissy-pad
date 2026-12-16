// Typing in a line (2026-12-14: slow with thousands of rows, because every key had the whole
// table read a dozen times over). A key that changes a line's words and nothing else takes
// the short way: the view is the one the op answered with, and the lists of pads and the
// counts are not made again. These hold the short way to what the long way gives.
import { beforeEach, describe, expect, it } from 'vitest'
import { boomerang, idOf, outlineOf, remove, scopePad, scopeSlot, setSlot, slotKey } from '@hissypad/core'

import { resetStore } from './testing'
import { applyAll, archiveOnScreen, dayNow, getLocalStore, laterOnScreen, loadPad, openArchive, openLater, openPad, openSlot, openToday, shownSlot, usePad, zoomTo } from './store'
import { cmdMove, cmdSetText } from './commands'
import { cmdNewPad, navCounts, padList, placeList } from './pads'
import { edit, select } from './selection'
import { undo } from './history'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)
// The view as it is on screen, and the same view asked for again from the whole table.
const drawn = () => Object.values(st().rows).map((r) => `${r.parentId ?? '-'} ${r.rank} ${r.text}`).sort()
function type(text: string, into: string) {
  const line = Object.values(st().all).find((r) => r.text === text)!.id
  edit(line, 'end')
  for (let n = into.length - 1; n >= 0; n--) cmdSetText(line, into.slice(0, into.length - n))
}

beforeEach(async () => {
  resetStore('A\n  A1\nB\nC\nD')
  await loadPad()
  const { day } = dayNow()
  const hour = slotKey(day, 9)
  applyAll((rows, ctx) => {
    let out = setSlot(rows, ctx, [idOf(rows, 'B')], hour)
    out = boomerang(out, ctx, [idOf(out, 'C')], '2099-01-01', day)
    return remove(out, ctx, [idOf(out, 'D')])
  })
  usePad.setState({ past: [], future: [] })
})

describe('a key typed in a line', () => {
  it('keeps the table\'s outline, so the lists of pads and the counts are the ones already made', () => {
    cmdNewPad('Work')
    openPad(null)
    const before = st().all
    const pads = padList(before)
    const places = placeList(before)
    type('A', 'A typed')
    expect(st().all).not.toBe(before)
    expect(outlineOf(st().all)).toBe(outlineOf(before))
    expect(padList(st().all)).toBe(pads)
    expect(placeList(st().all)).toEqual(places)
    expect(navCounts(st().all)).toEqual(navCounts(before))
    expect(st().all[id('A typed')]!.text).toBe('A typed')
  })

  it('is no longer the same outline once it changes what a list or a count reads', () => {
    cmdNewPad('Work')
    openPad(null)
    // (What is kept is always what the whole table gives when it is read afresh.)
    const fresh = () => expect(padList(st().all)).toEqual(padList({ ...st().all }))
    // A line emptied is not counted any more; written again, it is: an outline of its own each time.
    const line = id('A')
    edit(line, 'end')
    let was = outlineOf(st().all)
    cmdSetText(line, '')
    expect(outlineOf(st().all)).not.toBe(was)
    fresh()
    was = outlineOf(st().all)
    cmdSetText(line, 'A again')
    expect(outlineOf(st().all)).not.toBe(was)
    fresh()
    was = outlineOf(st().all)
    cmdSetText(line, 'A again!')
    expect(outlineOf(st().all)).toBe(was)
    fresh()
    // A pad renamed is a new name in the list.
    const work = padList(st().all).find((p) => p.name === 'Work')!.id!
    applyAll((rows, ctx) => ({ ...rows, [work]: { ...rows[work]!, text: 'Play', updatedAt: ctx.now() } }))
    expect(padList(st().all).map((p) => p.name)).toContain('Play')
    fresh()
    // An undo is a table of its own.
    type('B', 'B typed')
    const typed = padList(st().all)
    undo()
    expect(padList(st().all)).not.toBe(typed)
  })

  it('draws what the whole table would give, in a pad, a zoom, an hour, Today, Later and the Archive', () => {
    const { day } = dayNow()
    const again: Record<string, () => void> = {
      pad: () => openPad(null),
      hour: () => { openSlot(null); openSlot(slotKey(day, 9)) },
      today: () => openToday(),
      later: () => openLater('remind'),
      archive: () => openArchive(),
    }
    const line: Record<string, string> = { pad: id('A'), hour: id('B'), today: id('B'), later: id('C'), archive: Object.values(st().all).find((r) => r.text === 'D')!.id }
    for (const where of Object.keys(again)) {
      again[where]!()
      const text = st().rows[line[where]!]!.text
      type(text, `${text} ${where}`)
      const short = drawn()
      expect(short.some((l) => l.endsWith(`${text} ${where}`))).toBe(true)
      // (The views that are known by their rows still are.)
      if (where === 'later') expect(laterOnScreen()).not.toBeNull()
      if (where === 'archive') expect(archiveOnScreen()).not.toBeNull()
      if (where === 'hour' || where === 'today') expect(scopeSlot(st().all, shownSlot()!).rows).toBe(st().rows)
      usePad.setState({ editing: null })
      again[where]!()
      expect(drawn()).toEqual(short)
      openSlot(null)
      openPad(null)
    }
    // Zoomed into a line (the new item's card): what is under it.
    zoomTo(id('A pad'))
    type('A1', 'A1 zoom')
    expect(drawn()).toEqual(Object.values(st().rows).map((r) => `${r.parentId ?? '-'} ${r.rank} ${r.text}`).sort())
    expect(st().all[id('A1 zoom')]!.parentId).toBe(id('A pad'))
    zoomTo(null)
    expect(Object.values(scopePad(st().all, null)).map((r) => r.text)).toContain('A1 zoom')
  })

  it('writes each key to the device, and one undo takes the run of them back', async () => {
    type('A', 'A typed')
    await Promise.resolve()
    const kept = (await getLocalStore().getAll()).find((r) => r.id === id('A typed'))
    expect(kept?.text).toBe('A typed')
    expect(await getLocalStore().dirtyIds()).toContain(id('A typed'))
    undo()
    expect(st().all[id('A')]!.text).toBe('A')
  })

  it('a move among the lines of a pad\'s bottom section, which changes no row of the table, still draws the move', () => {
    openPad(null)
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'A')], slotKey(dayNow().day, 10)))
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'B')], slotKey(dayNow().day, 10)))
    select([id('A')], id('A'))
    const was = st().all[id('A')]!.rank
    cmdMove('down')
    // (The table keeps the line where it was, and the view is made from the table again:
    // the rank the op gave the line in the view is not what is drawn.)
    expect(st().all[id('A')]!.rank).toBe(was)
    const short = drawn()
    openPad(id('A'))
    openPad(null)
    select([id('A')], id('A'))
    expect(drawn()).toEqual(short)
  })
})
