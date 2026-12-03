// Sort keeps a pad of its own, apart from the Pads tab's.
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf } from '@hissypad/core'
import { resetStore } from './testing'
import { loadPad, openPad, openToday, PAD_KEY, setSortMode, SORT_PAD_KEY, todayShown, usePad } from './store'
import { cmdOpenHit } from './search'
import { cmdNewPad } from './pads'

const shown = () => usePad.getState().padId

describe('a pad for Sort and one for the Pads tab', () => {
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

  it('starts on the same pad, then each side keeps its own', () => {
    openPad(home)
    setSortMode(true)
    expect(shown()).toBe(home)
    openPad(work)
    setSortMode(false)
    expect(shown()).toBe(home)
    openPad(null)
    setSortMode(true)
    expect(shown()).toBe(work)
    setSortMode(false)
    expect(shown()).toBeNull()
  })

  it('remembers each under its own key', async () => {
    openPad(home)
    setSortMode(true)
    openPad(work)
    expect(await mem.getMeta(PAD_KEY)).toBe(home)
    expect(await mem.getMeta(SORT_PAD_KEY)).toBe(work)
    // After a reload, Sort opens on its own pad again.
    setSortMode(false)
    await loadPad()
    expect(shown()).toBe(home)
    setSortMode(true)
    expect(shown()).toBe(work)
  })

  it('Today (Hours\' screen) is over the Pads side\'s pad: Sort opens on that pad, and neither the day nor its key is kept', async () => {
    openPad(home)
    openToday()
    expect(await mem.getMeta(PAD_KEY)).toBe(home)
    setSortMode(true)
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(home)
    openPad(work)
    expect(await mem.getMeta(PAD_KEY)).toBe(home)
    expect(await mem.getMeta(SORT_PAD_KEY)).toBe(work)
    setSortMode(false)
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(home)
    // After a reload the pad is open again, and Sort has its own pad.
    await loadPad()
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(home)
    setSortMode(true)
    expect(shown()).toBe(work)
  })

  it('a jump to a line from Sort lands in the Pads tab on the line’s pad', () => {
    setSortMode(true)
    const a = idOf(usePad.getState().all, 'A')
    openPad(work)
    cmdOpenHit(a)
    expect(shown()).toBeNull()
    setSortMode(false) // the app's own switch afterwards changes nothing
    expect(shown()).toBeNull()
    expect(usePad.getState().selection).toEqual([a])
  })
})
