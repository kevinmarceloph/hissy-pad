import { describe, expect, it } from 'vitest'
import { bookmarklet, captureBody, ownWindow, readShare } from './share'
import { captureUrl, SITE } from '../../../chrome/link.js'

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
    const sizes: string[] = []
    const location = { href: 'https://example.com/a?x=1&y=2#top' }
    const window = { getSelection: () => selection, open: (u: string, _name: string, features: string) => { opened.push(u); sizes.push(features); return opens ? {} : null } }
    const code = bookmarklet('https://pad.test').replace(/^javascript:/, '')
    new Function('window', 'document', 'location', code)(window, { title: 'Tom & Jerry: "Ep. 1"' }, location)
    return { opened, sizes, location }
  }

  it('opens this site\'s capture page with the page, its title and the selection', () => {
    const { opened, sizes } = run(true, 'a quote')
    expect(opened).toHaveLength(1)
    // As large as the card it goes on to.
    expect(sizes).toEqual(['width=560,height=720'])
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

describe('the Chrome extension', () => {
  it('opens the site\'s capture page with the same fragment, and says the window is its own', () => {
    const url = new URL(captureUrl(SITE, { url: 'https://example.com/a?x=1&y=2#top', title: 'Tom & Jerry: "Ep. 1"', note: 'a quote' }))
    expect(url.origin + url.pathname).toBe('https://hissypad.marcelo.ph/capture.html')
    expect(url.search).toBe('')
    expect(readShare('', url.hash)).toEqual({ text: 'Tom & Jerry: "Ep. 1"', url: 'https://example.com/a?x=1&y=2#top', note: 'a quote' })
    expect(ownWindow(url.hash)).toBe(true)
  })

  it('sends a link alone, and nothing for a page that is no web page', () => {
    expect(readShare('', new URL(captureUrl(SITE, { url: 'https://example.com/b' })).hash)).toEqual({ text: '', url: 'https://example.com/b', note: '' })
    expect(readShare('', new URL(captureUrl(SITE, { url: 'chrome://extensions', title: 'Extensions' })).hash)).toBeNull()
  })

  it('keeps a long selection to the note\'s length', () => {
    const got = readShare('', new URL(captureUrl(SITE, { url: 'https://example.com', note: 'x'.repeat(9000) })).hash)
    expect(got?.note).toHaveLength(5000)
  })

  it('the bookmarklet\'s fragment is not the extension\'s window', () => {
    expect(ownWindow('#url=https%3A%2F%2Fexample.com')).toBe(false)
  })
})
