import { describe, expect, it } from 'vitest'
import { bookmarklet, captureBody, readShare } from './share'

describe('the capture page: what it was handed', () => {
  it('reads the bookmarklet\'s fragment', () => {
    expect(readShare('', '#url=https%3A%2F%2Fexample.com%2Fa%3Fx%3D1&title=A%20page&note=a%20quote'))
      .toEqual({ text: 'A page', url: 'https://example.com/a?x=1', note: 'a quote' })
  })

  it('reads the share target\'s query, where the link is often in the text', () => {
    expect(readShare('?title=A+page&text=https%3A%2F%2Fexample.com%2Fa', '')).toEqual({ text: 'A page https://example.com/a', url: '', note: '' })
    expect(readShare('?text=just+a+thought', '')).toEqual({ text: 'just a thought', url: '', note: '' })
    expect(readShare('?title=A+page&text=Some+words&url=https%3A%2F%2Fexample.com', '')).toEqual({ text: 'A page', url: 'https://example.com', note: '' })
  })

  it('has nothing to capture with neither words nor a link', () => {
    expect(readShare('', '')).toBeNull()
    expect(readShare('?note=alone', '#title=%20')).toBeNull()
  })

  it('sends only what there is', () => {
    expect(captureBody({ text: '', url: 'https://example.com', note: '' })).toEqual({ url: 'https://example.com' })
    expect(captureBody({ text: 'A', url: '', note: 'n' })).toEqual({ text: 'A', note: 'n' })
  })
})

describe('the bookmarklet', () => {
  // Run it against a made-up page and read what it opens back through readShare.
  function run(opens: boolean, selection = '') {
    const opened: string[] = []
    const location = { href: 'https://example.com/a?x=1&y=2#top' }
    const window = { getSelection: () => selection, open: (u: string) => { opened.push(u); return opens ? {} : null } }
    const code = bookmarklet('https://pad.test').replace(/^javascript:/, '')
    new Function('window', 'document', 'location', code)(window, { title: 'Tom & Jerry: "Ep. 1"' }, location)
    return { opened, location }
  }

  it('opens this site\'s capture page with the page, its title and the selection', () => {
    const { opened } = run(true, 'a quote')
    expect(opened).toHaveLength(1)
    const url = new URL(opened[0]!)
    expect(url.origin + url.pathname).toBe('https://pad.test/capture.html')
    expect(url.search).toBe('')
    expect(readShare('', url.hash)).toEqual({ text: 'Tom & Jerry: "Ep. 1"', url: 'https://example.com/a?x=1&y=2#top', note: 'a quote' })
  })

  it('goes there in the tab when no window opens', () => {
    const { location } = run(false)
    expect(location.href.startsWith('https://pad.test/capture.html#url=')).toBe(true)
  })
})
