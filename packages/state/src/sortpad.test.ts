// Sort keeps a pad of its own, apart from the Pads tab's.
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf } from '@hissypad/core'
import { resetStore } from './testing'
import { loadPad, openPad, openToday, PAD_KEY, setSortMode, SORT_PAD_KEY, TODAY_TAB, todayShown, usePad } from './store'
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

  it('the Today tab is the Pads side\'s: Sort opens on the pad under it, and the tab is remembered and back after', async () => {
    openPad(home)
    openToday()
    expect(await mem.getMeta(PAD_KEY)).toBe(TODAY_TAB)
    setSortMode(true)
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(home)
    openPad(work)
    expect(await mem.getMeta(PAD_KEY)).toBe(TODAY_TAB)
    expect(await mem.getMeta(SORT_PAD_KEY)).toBe(work)
    setSortMode(false)
    expect(todayShown()).toBe(true)
    expect(shown()).toBe(home)
    // After a reload the Today tab is open again, and Sort has its own pad.
    await loadPad()
    expect(todayShown()).toBe(true)
    setSortMode(true)
    expect(todayShown()).toBe(false)
    expect(shown()).toBe(work)
    setSortMode(false)
    expect(todayShown()).toBe(true)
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
