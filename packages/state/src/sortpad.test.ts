// Sort deals the pad that is open: it has no pad of its own (it had one from 2026-11-27 to 2026-12-04).
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf } from '@hissypad/core'
import { resetStore } from './testing'
import { archiveShown, loadPad, openArchive, openPad, openToday, PAD_KEY, setSortMode, todayShown, usePad } from './store'
import { cmdOpenHit } from './search'
import { cmdNewPad } from './pads'

const shown = () => usePad.getState().padId

describe('Sort and the open pad', () => {
  let mem: ReturnType<typeof resetStore>
  let work = ''
  let home = ''
  beforeEach(async () => {
    mem = resetStore('A\nB')
    await loadPad()
    setSortMode(false)
    work = cmdNewPad('Work')
    home = cmdNewPad('Home')
    openPad(null)
  })

  it('opens on the open pad and leaves it open on the way out', () => {
    openPad(home)
    setSortMode(true)
    expect(shown()).toBe(home)
    setSortMode(false)
    expect(shown()).toBe(home)
    openPad(work)
    setSortMode(true)
    expect(shown()).toBe(work)
    setSortMode(false)
    expect(shown()).toBe(work)
  })

  it('keeps no pad of its own: after a reload Sort is on the pad that was open', async () => {
    openPad(home)
    setSortMode(true)
    expect(await mem.getMeta(PAD_KEY)).toBe(home)
    setSortMode(false)
    openPad(work)
    await loadPad()
    setSortMode(true)
    expect(shown()).toBe(work)
  })

  it("Today (Hours' screen) is over the open pad: Sort opens on that pad, and the day does not come back", () => {
    openPad(home)
    openToday()
    setSortMode(true)
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(home)
    setSortMode(false)
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(home)
  })

  it('the Archive gives way too: Sort deals the pad it was opened over, and its rows are that pad\'s again', () => {
    openPad(home)
    const before = usePad.getState().rows
    openArchive()
    expect(archiveShown()).toBe(true)
    setSortMode(true)
    expect(archiveShown()).toBe(false)
    expect(shown()).toBe(home)
    expect(Object.keys(usePad.getState().rows)).toEqual(Object.keys(before))
  })

  it('a jump to a line from Sort lands on the line’s pad', () => {
    openPad(work)
    setSortMode(true)
    const a = idOf(usePad.getState().all, 'A')
    cmdOpenHit(a)
    expect(shown()).toBeNull()
    setSortMode(false) // the app's own switch afterwards changes nothing
    expect(shown()).toBeNull()
    expect(usePad.getState().selection).toEqual([a])
  })
})
