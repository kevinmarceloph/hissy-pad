// Sort keeps a pad of its own, apart from the Pads tab's.
import { beforeEach, describe, expect, it } from 'vitest'
import { findFixedPad, idOf } from '@hissypad/core'
import { resetStore } from './testing'
import { loadPad, openPad, PAD_KEY, setSortMode, SORT_PAD_KEY, usePad } from './store'
import { cmdOpenHit } from './search'
import { cmdNewPad } from './pads'

const today = () => findFixedPad(usePad.getState().all, 'Today')!.id
const shown = () => usePad.getState().padId

describe('a pad for Sort and one for the Pads tab', () => {
  let mem: ReturnType<typeof resetStore>
  let work = ''
  beforeEach(async () => {
    mem = resetStore('A\nB')
    await loadPad()
    setSortMode(false)
    work = cmdNewPad('Work')
    openPad(null)
  })

  it('starts on the same pad, then each side keeps its own', () => {
    openPad(today())
    setSortMode(true)
    expect(shown()).toBe(today())
    openPad(work)
    setSortMode(false)
    expect(shown()).toBe(today())
    openPad(null)
    setSortMode(true)
    expect(shown()).toBe(work)
    setSortMode(false)
    expect(shown()).toBeNull()
  })

  it('remembers each under its own key', async () => {
    openPad(today())
    setSortMode(true)
    openPad(work)
    expect(await mem.getMeta(PAD_KEY)).toBe(today())
    expect(await mem.getMeta(SORT_PAD_KEY)).toBe(work)
    // After a reload, Sort opens on its own pad again.
    setSortMode(false)
    await loadPad()
    expect(shown()).toBe(today())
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
