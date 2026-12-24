import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePad } from '@hissypad/state'
import type { NodeRow, Rows } from '@hissypad/core'
import { bindExtension, LINKS_ASK, LINKS_ASKED, LINKS_EVENT, LINKS_WAIT_MS } from './extension'

const row = (id: string, text: string) => ({ id, text, trashed: false, deletedAt: null }) as NodeRow
const table = (...texts: string[]): Rows => Object.fromEntries(texts.map((t, i) => [`r${i}`, row(`r${i}`, t)]))

describe('the list of links the Chrome extension is handed', () => {
  let said: string[]
  let off: () => void
  const hear = (e: Event) => { said.push((e as CustomEvent<string>).detail) }

  beforeEach(() => {
    vi.useFakeTimers()
    said = []
    window.addEventListener(LINKS_EVENT, hear)
    usePad.setState({ all: table('A page https://example.com/a'), load: 'ready', joining: false })
  })
  afterEach(() => {
    off()
    window.removeEventListener(LINKS_EVENT, hear)
    delete document.documentElement.dataset[LINKS_ASKED]
    vi.useRealTimers()
  })

  it('says nothing until an extension asks', () => {
    off = bindExtension()
    usePad.setState({ all: table('B https://example.com/b') })
    vi.advanceTimersByTime(LINKS_WAIT_MS * 2)
    expect(said).toEqual([])
  })

  it('answers the ask, then says the list again only when it changed', () => {
    off = bindExtension()
    window.dispatchEvent(new Event(LINKS_ASK))
    vi.advanceTimersByTime(0)
    expect(said.map((s) => JSON.parse(s))).toEqual([{ v: 1, keys: ['https://example.com/a'] }])
    // Words changed, the links did not.
    usePad.setState({ all: table('A page, renamed https://example.com/a') })
    vi.advanceTimersByTime(LINKS_WAIT_MS)
    expect(said).toHaveLength(1)
    usePad.setState({ all: table('A page https://example.com/a', 'B https://www.example.com/b/') })
    vi.advanceTimersByTime(LINKS_WAIT_MS)
    expect(JSON.parse(said[1]!)).toEqual({ v: 1, keys: ['https://example.com/a', 'https://example.com/b'] })
  })

  it('answers an extension that asked before the app started', () => {
    document.documentElement.dataset[LINKS_ASKED] = '1'
    off = bindExtension()
    vi.advanceTimersByTime(0)
    expect(said).toHaveLength(1)
  })

  it('waits for the rows, and for a sign-in\'s first sync', () => {
    usePad.setState({ load: 'loading' })
    document.documentElement.dataset[LINKS_ASKED] = '1'
    off = bindExtension()
    vi.advanceTimersByTime(LINKS_WAIT_MS)
    expect(said).toEqual([])
    usePad.setState({ load: 'ready', joining: true })
    vi.advanceTimersByTime(LINKS_WAIT_MS)
    expect(said).toEqual([])
    usePad.setState({ joining: false })
    vi.advanceTimersByTime(LINKS_WAIT_MS)
    expect(said).toHaveLength(1)
  })
})
