import { describe, expect, it } from 'vitest'
import { linkKey, savedLinks } from './links'
import { idOf, pad, remove, testCtx } from '@hissypad/core'

describe('the links the pads hold', () => {
  it('knows a link whatever its trackers, fragment, www or last slash', () => {
    const key = linkKey('https://example.com/a?x=1&y=2')
    expect(linkKey('https://www.example.com/a/?y=2&x=1&utm_source=x#top')).toBe(key)
    expect(linkKey('https://example.com')).toBe(linkKey('https://www.example.com/'))
    expect(linkKey('https://example.com/b')).not.toBe(key)
  })

  it('has no key for what is no web page', () => {
    expect(linkKey('chrome://extensions')).toBeNull()
    expect(linkKey('just words')).toBeNull()
    expect(linkKey('')).toBeNull()
  })

  it('lists every link of a line once, a line under another too', () => {
    const rows = pad('A page https://example.com/a\n  see https://www.example.com/b/ and https://example.com/a#top\nno link here')
    expect(savedLinks(rows)).toEqual(['https://example.com/a', 'https://example.com/b'])
  })

  it('keeps an archived line\'s link and leaves a deleted line\'s out', () => {
    const ctx = testCtx()
    let rows = pad('kept https://example.com/kept\narchived https://example.com/archived\ndeleted https://example.com/deleted', ctx)
    const archived = idOf(rows, 'archived https://example.com/archived')
    const deleted = idOf(rows, 'deleted https://example.com/deleted')
    rows = remove(rows, ctx, [archived])
    rows = remove(rows, ctx, [deleted], true)
    expect(savedLinks(rows)).toEqual(['https://example.com/archived', 'https://example.com/kept'])
  })
})
